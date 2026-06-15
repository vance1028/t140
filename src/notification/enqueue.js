'use strict';

const crypto = require('crypto');

const store = require('../data/store');
const { isValidEventType } = require('./templates');
const { resolveRecipients } = require('./subscription');

function _stableHash(str) {
  return crypto.createHash('sha1').update(str, 'utf8').digest('hex').slice(0, 32);
}

function buildTaskIdempotencyKey(eventType, dedupeKey, dateBucket) {
  const bucket = dateBucket || new Date().toISOString().slice(0, 10);
  const raw = `${eventType}|${bucket}|${dedupeKey || ''}`;
  return `task:${_stableHash(raw)}`;
}

function buildDeliveryIdempotencyKey(taskId, userId, channel) {
  const raw = `${taskId}|${userId}|${channel}`;
  return `dlv:${_stableHash(raw)}`;
}

function enqueueEvent(eventType, { templateVars = {}, subscriptionCtx = {}, dedupeKey = null, maxAttempts = 5, dateBucket = null } = {}) {
  if (!isValidEventType(eventType)) {
    throw new Error(`invalid eventType: ${eventType}`);
  }

  const recipients = resolveRecipients(eventType, subscriptionCtx);
  if (!recipients.length) {
    return { skipped: true, reason: 'no-recipients' };
  }

  const effectiveDedupe = dedupeKey !== null && dedupeKey !== undefined
    ? String(dedupeKey)
    : _stableHash(JSON.stringify({ t: eventType, v: templateVars, c: subscriptionCtx }));
  const idempotencyKey = buildTaskIdempotencyKey(eventType, effectiveDedupe, dateBucket);

  let existing = store.getNotificationTaskByIdempotencyKey(idempotencyKey);
  if (existing) {
    return { skipped: true, reason: 'duplicate', task: existing, idempotencyKey };
  }

  const recipientIds = recipients.map((r) => r.userId);
  const enrichedVars = Object.assign({}, templateVars, {
    _recipients: recipients.map((r) => ({ userId: r.userId, channels: r.channels })),
  });

  try {
    const task = store.createNotificationTask({
      idempotencyKey,
      eventType,
      templateVars: enrichedVars,
      recipientIds,
      maxAttempts,
      status: 'pending',
    });
    return { skipped: false, task, idempotencyKey };
  } catch (err) {
    if (
      (err && String(err.message || err).indexOf('UNIQUE') >= 0) ||
      (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE')
    ) {
      existing = store.getNotificationTaskByIdempotencyKey(idempotencyKey);
      return { skipped: true, reason: 'duplicate-race', task: existing, idempotencyKey };
    }
    throw err;
  }
}

module.exports = {
  buildTaskIdempotencyKey,
  buildDeliveryIdempotencyKey,
  enqueueEvent,
};
