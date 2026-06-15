'use strict';

const express = require('express');
const { authRequired, requireRole } = require('../auth');
const { sendData, sendError, parseId } = require('../utils/http');
const store = require('../data/store');
const notification = require('../notification');
const { isValidEventType, listEventTypes } = require('../notification/templates');
const { SCOPE_TYPES, isValidScopeType } = require('../notification/subscription');
const channels = require('../notification/channels');

const router = express.Router();

router.use(authRequired);

/* ----------------------------- 站内通知 ----------------------------- */

router.get('/', (req, res) => {
  const readStatus = req.query.readStatus || '';
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const result = store.listNotifications({
    userId: req.user.id,
    readStatus: ['unread', 'read'].includes(readStatus) ? readStatus : '',
    limit, offset,
  });
  const unread = store.countUnreadNotifications(req.user.id);
  return sendData(res, 200, { items: result, totalUnread: unread });
});

router.get('/unread-count', (req, res) => {
  return sendData(res, 200, { unread: store.countUnreadNotifications(req.user.id) });
});

router.post('/:id/read', (req, res) => {
  let id;
  try { id = parseId(req.params.id); } catch (e) { return sendError(res, e.statusCode || 400, e.message); }
  const n = store.getNotificationById(id);
  if (!n) return sendError(res, 404, '通知不存在');
  if (n.userId !== req.user.id && req.user.role !== 'admin') {
    return sendError(res, 403, '无权操作他人通知');
  }
  return sendData(res, 200, store.markNotificationRead(id));
});

router.post('/read-all', (req, res) => {
  const changed = store.markAllNotificationsRead(req.user.id);
  return sendData(res, 200, { changed });
});

/* ----------------------------- 订阅管理 ----------------------------- */

router.get('/subscriptions/meta', (req, res) => {
  return sendData(res, 200, {
    eventTypes: listEventTypes(),
    scopeTypes: Object.entries(SCOPE_TYPES).map(([k, v]) => ({ key: k, value: v })),
    channels: channels.listChannels(),
  });
});

router.get('/subscriptions', (req, res) => {
  const userId = req.query.userId ? Number(req.query.userId) : req.user.id;
  if (userId !== req.user.id && req.user.role !== 'admin') {
    return sendError(res, 403, '无权查看他人订阅');
  }
  const eventType = req.query.eventType || '';
  const subs = store.listSubscriptions({
    userId,
    eventType: isValidEventType(eventType) ? eventType : '',
  });
  return sendData(res, 200, subs);
});

router.post('/subscriptions', (req, res) => {
  const b = req.body || {};
  const userId = Number(b.userId) || req.user.id;
  if (userId !== req.user.id && req.user.role !== 'admin') {
    return sendError(res, 403, '无权替他人创建订阅');
  }
  const scopeType = String(b.scopeType || '');
  const eventType = String(b.eventType || '');
  if (!isValidScopeType(scopeType)) return sendError(res, 400, '非法的 scopeType');
  if (!isValidEventType(eventType)) return sendError(res, 400, '非法的 eventType');
  const scopeValue = b.scopeValue != null ? String(b.scopeValue) : null;
  const channelsInput = Array.isArray(b.channels) && b.channels.length ? b.channels.filter((c) => channels.hasChannel(String(c))).map(String) : ['inbox'];
  if (!channelsInput.length) return sendError(res, 400, '没有可用渠道');
  const s = store.createSubscription({
    userId, scopeType, scopeValue, eventType,
    channels: channelsInput,
    enabled: b.enabled !== false,
  });
  return sendData(res, 201, s);
});

router.patch('/subscriptions/:id', (req, res) => {
  let id;
  try { id = parseId(req.params.id); } catch (e) { return sendError(res, e.statusCode || 400, e.message); }
  const s = store.getSubscriptionById(id);
  if (!s) return sendError(res, 404, '订阅不存在');
  if (s.userId !== req.user.id && req.user.role !== 'admin') {
    return sendError(res, 403, '无权修改他人订阅');
  }
  const b = req.body || {};
  const fields = {};
  if (b.enabled !== undefined) fields.enabled = !!b.enabled;
  if (Array.isArray(b.channels)) {
    const clean = b.channels.filter((c) => channels.hasChannel(String(c))).map(String);
    if (!clean.length) return sendError(res, 400, '没有可用渠道');
    fields.channels = clean;
  }
  return sendData(res, 200, store.updateSubscription(id, fields));
});

router.delete('/subscriptions/:id', (req, res) => {
  let id;
  try { id = parseId(req.params.id); } catch (e) { return sendError(res, e.statusCode || 400, e.message); }
  const s = store.getSubscriptionById(id);
  if (!s) return sendError(res, 404, '订阅不存在');
  if (s.userId !== req.user.id && req.user.role !== 'admin') {
    return sendError(res, 403, '无权删除他人订阅');
  }
  const ok = store.deleteSubscription(id);
  return sendData(res, 200, { deleted: ok });
});

/* ----------------------------- 手动触发（仅管理员） ----------------------------- */

router.post('/broadcast', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const content = String(b.content || '').trim();
  if (!title || !content) return sendError(res, 400, '标题和内容不能为空');
  const result = notification.events.triggerBroadcast({
    title, content, fromUserId: req.user.id, targetRole: b.targetRole || null,
  });
  return sendData(res, 202, result);
});

router.post('/scan/run', requireRole('admin'), (req, res) => {
  const result = notification.scheduler.runAllScans(req.body || {});
  return sendData(res, 202, result);
});

router.post('/dispatcher/run', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const batchSize = Math.min(Number(b.batchSize) || 50, 500);
  const result = notification.dispatcher.runBatch(batchSize);
  return sendData(res, 200, result);
});

router.get('/tasks/dead-letter', requireRole('admin'), (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  return sendData(res, 200, {
    total: store.countDeadLetterTasks(),
    items: store.listDeadLetterTasks(limit),
  });
});

router.post('/trigger/health-warning', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (!b.apiaryId || !b.hiveId) return sendError(res, 400, '缺少 apiaryId 或 hiveId');
  const r = notification.events.triggerHealthWarning({
    apiaryId: Number(b.apiaryId), hiveId: Number(b.hiveId),
    warningType: b.warningType, warningMessage: b.warningMessage,
  });
  return sendData(res, 202, r);
});

module.exports = router;
