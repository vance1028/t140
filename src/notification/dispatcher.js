'use strict';

const store = require('../data/store');
const { render } = require('./templates');
const channels = require('./channels');
const { buildDeliveryIdempotencyKey } = require('./enqueue');

const BACKOFF_SECONDS = [15, 60, 300, 900, 3600];

function _addSeconds(baseStr, seconds) {
  const base = baseStr ? new Date(baseStr.replace(' ', 'T') + 'Z') : new Date();
  const t = Math.floor(base.getTime() / 1000) + seconds;
  return new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

function _backoffWithJitter(attempt) {
  const idx = Math.min(Math.max(0, attempt - 1), BACKOFF_SECONDS.length - 1);
  const base = BACKOFF_SECONDS[idx];
  const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(base * 0.2)));
  return base + jitter;
}

function _extractRecipientChannels(task) {
  const vars = task.templateVars || {};
  const list = vars._recipients || [];
  const map = new Map();
  for (const r of list) {
    if (r && r.userId && Array.isArray(r.channels)) {
      map.set(Number(r.userId), r.channels);
    }
  }
  return map;
}

function _getPublicTemplateVars(taskTemplateVars) {
  const out = {};
  for (const [k, v] of Object.entries(taskTemplateVars || {})) {
    if (k !== '_recipients') out[k] = v;
  }
  return out;
}

function processTask(task) {
  const result = {
    taskId: task.id,
    eventType: task.eventType,
    totalDeliveries: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    notificationIds: [],
    errors: [],
  };

  const recipientChannels = _extractRecipientChannels(task);
  if (!recipientChannels.size) {
    store.updateNotificationTaskStatus(task.id, {
      status: 'succeeded',
      attempts: task.attempts + 1,
      processedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      lastError: null,
    });
    result.skipped = 0;
    return result;
  }

  const publicVars = _getPublicTemplateVars(task.templateVars);
  const { title, content } = render(task.eventType, publicVars);
  const context = Object.assign({}, publicVars, { _taskId: task.id });

  const newAttempts = task.attempts + 1;
  let anyFailed = false;
  let anyPending = false;

  for (const [userId, userChannels] of recipientChannels.entries()) {
    for (const channel of userChannels) {
      if (!channels.hasChannel(channel)) {
        result.skipped++;
        result.errors.push(`user=${userId} unknown channel=${channel}`);
        continue;
      }
      result.totalDeliveries++;

      const dlvKey = buildDeliveryIdempotencyKey(task.id, userId, channel);
      const delivery = store.upsertDelivery({
        taskId: task.id,
        idempotencyKey: dlvKey,
        userId,
        channel,
        status: 'pending',
      });

      if (delivery.status === 'succeeded') {
        result.succeeded++;
        if (delivery.notificationId) result.notificationIds.push(delivery.notificationId);
        continue;
      }

      const dlvAttempts = delivery.attempts + 1;
      try {
        const channelImpl = channels.getChannel(channel);
        const channelResult = channelImpl.deliver({
          userId, eventType: task.eventType, title, content, context,
        });
        const updateFields = {
          status: 'succeeded',
          attempts: dlvAttempts,
          deliveredAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
          lastError: null,
        };
        if (channelResult && channelResult.notificationId) {
          updateFields.notificationId = channelResult.notificationId;
          result.notificationIds.push(channelResult.notificationId);
        }
        store.updateDelivery(delivery.id, updateFields);
        result.succeeded++;
      } catch (err) {
        const errMsg = String(err && err.message ? err.message : err).slice(0, 500);
        store.updateDelivery(delivery.id, {
          status: 'failed',
          attempts: dlvAttempts,
          lastError: errMsg,
        });
        result.failed++;
        result.errors.push(`user=${userId} channel=${channel}: ${errMsg}`);
        anyFailed = true;
      }
    }
  }

  if (!anyFailed && !anyPending) {
    store.updateNotificationTaskStatus(task.id, {
      status: 'succeeded',
      attempts: newAttempts,
      processedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      lastError: null,
    });
    return result;
  }

  const reachedMax = newAttempts >= task.maxAttempts;
  if (reachedMax) {
    store.updateNotificationTaskStatus(task.id, {
      status: 'dead_letter',
      attempts: newAttempts,
      processedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      lastError: result.errors.slice(0, 3).join('; '),
    });
  } else {
    const delaySeconds = _backoffWithJitter(newAttempts);
    store.updateNotificationTaskStatus(task.id, {
      status: 'retry',
      attempts: newAttempts,
      nextAttemptAt: _addSeconds(null, delaySeconds),
      lastError: result.errors.slice(0, 3).join('; '),
    });
  }

  return result;
}

function runBatch(batchSize = 50) {
  const tasks = store.listPendingNotificationTasks(batchSize);
  const results = [];
  for (const task of tasks) {
    try {
      results.push(processTask(task));
    } catch (err) {
      const errMsg = String(err && err.message ? err.message : err).slice(0, 500);
      const newAttempts = task.attempts + 1;
      if (newAttempts >= task.maxAttempts) {
        store.updateNotificationTaskStatus(task.id, {
          status: 'dead_letter',
          attempts: newAttempts,
          processedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
          lastError: `panic: ${errMsg}`,
        });
      } else {
        const delaySeconds = _backoffWithJitter(newAttempts);
        store.updateNotificationTaskStatus(task.id, {
          status: 'retry',
          attempts: newAttempts,
          nextAttemptAt: _addSeconds(null, delaySeconds),
          lastError: `panic: ${errMsg}`,
        });
      }
      results.push({ taskId: task.id, eventType: task.eventType, panic: true, error: errMsg });
    }
  }
  return {
    batchSize,
    picked: tasks.length,
    results,
  };
}

let timerRef = null;

function startPolling(intervalMs = 3000, batchSize = 50) {
  if (timerRef) return { started: false, reason: 'already-running' };
  timerRef = setInterval(() => {
    try {
      runBatch(batchSize);
    } catch (e) {
      console.error('[NOTIFICATION-DISPATCHER] polling error:', e);
    }
  }, intervalMs);
  if (timerRef.unref && typeof timerRef.unref === 'function') timerRef.unref();
  return { started: true, intervalMs, batchSize };
}

function stopPolling() {
  if (!timerRef) return { stopped: false };
  clearInterval(timerRef);
  timerRef = null;
  return { stopped: true };
}

module.exports = {
  BACKOFF_SECONDS,
  processTask,
  runBatch,
  startPolling,
  stopPolling,
};
