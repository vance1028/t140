'use strict';

const store = require('../data/store');
const { EVENT_TYPES } = require('./templates');
const { enqueueEvent } = require('./enqueue');

function _apiaryCtx(apiary) {
  return {
    keeper: apiary && apiary.keeper ? apiary.keeper : null,
    apiaryId: apiary ? apiary.id : null,
    district: apiary ? apiary.district : null,
  };
}

function _today() {
  return new Date().toISOString().slice(0, 10);
}

function triggerHealthWarning({ apiaryId, hiveId, warningType, warningMessage }) {
  const apiary = store.getApiaryById(apiaryId);
  const hive = store.getHiveById(hiveId);
  if (!hive) return { skipped: true, reason: 'hive-not-found' };

  const apiaryName = apiary ? apiary.name : '';
  const keeper = apiary ? apiary.keeper : null;
  const vars = {
    apiaryName,
    apiaryCode: apiary ? apiary.code : '',
    hiveCode: hive.code,
    warningType: warningType || 'health',
    warningMessage: warningMessage || '出现健康异常',
    hiveId: hive.id,
    apiaryId: apiary ? apiary.id : null,
  };
  const ctx = {
    keeper,
    apiaryId: apiary ? apiary.id : null,
    role: 'admin',
  };
  const dedupeKey = `health:${hive.id}:${warningType || 'general'}:${_today()}`;
  return enqueueEvent(EVENT_TYPES.HEALTH_WARNING, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

function triggerInspectionDue({ hiveId, daysSince, lastInspectDate }) {
  const hive = store.getHiveById(hiveId);
  if (!hive) return { skipped: true, reason: 'hive-not-found' };
  const apiary = hive.apiaryId ? store.getApiaryById(hive.apiaryId) : null;
  const vars = {
    apiaryName: apiary ? apiary.name : '',
    apiaryCode: apiary ? apiary.code : '',
    hiveCode: hive.code,
    hiveId: hive.id,
    daysSince: daysSince || 0,
    lastInspectDate: lastInspectDate || '',
    apiaryId: apiary ? apiary.id : null,
  };
  const ctx = apiary ? _apiaryCtx(apiary) : {};
  const dedupeKey = `inspect-due:${hive.id}:${_today()}`;
  return enqueueEvent(EVENT_TYPES.INSPECTION_DUE, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

function triggerHarvestReady({ apiaryId, nectarName }) {
  const apiary = store.getApiaryById(apiaryId);
  if (!apiary) return { skipped: true, reason: 'apiary-not-found' };
  const vars = {
    apiaryName: apiary.name,
    apiaryCode: apiary.code,
    district: apiary.district,
    nectarName: nectarName || '蜜源',
    apiaryId: apiary.id,
  };
  const ctx = _apiaryCtx(apiary);
  const dedupeKey = `harvest-ready:${apiary.id}:${nectarName || 'default'}:${_today()}`;
  return enqueueEvent(EVENT_TYPES.HARVEST_READY, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

function triggerTransferWindow({ district, nectarName, startDate, daysLeft }) {
  const vars = {
    district,
    nectarName: nectarName || '蜜源',
    startDate: startDate || '',
    daysLeft: daysLeft != null ? daysLeft : 7,
  };
  const ctx = { role: 'admin', district };
  const apiaries = store.listApiaries({ district, status: 'active' });
  for (const a of apiaries) {
    if (a.keeper) {
      if (!ctx._apiaryIds) ctx._apiaryIds = [];
      ctx._apiaryIds.push(a.id);
    }
  }
  const dedupeKey = `transfer:${district}:${nectarName || 'default'}:${startDate || _today()}`;
  return enqueueEvent(EVENT_TYPES.TRANSFER_WINDOW, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

function triggerSettlementReady({ harvestBatchNo }) {
  const harvest = store.getHarvestByBatchNo(harvestBatchNo);
  if (!harvest) return { skipped: true, reason: 'harvest-not-found' };
  const apiary = harvest.apiaryId ? store.getApiaryById(harvest.apiaryId) : null;
  const vars = {
    batchNo: harvest.batchNo,
    product: harvest.product || 'honey',
    productLabel: harvest.product === 'royal_jelly' ? '蜂王浆'
      : harvest.product === 'honey' ? '蜂蜜'
      : harvest.product === 'wax' ? '蜂蜡' : harvest.product,
    quantityKg: harvest.quantityKg,
    harvestDate: harvest.harvestDate,
    note: harvest.note || '',
    apiaryId: harvest.apiaryId,
  };
  const ctx = { role: 'admin' };
  if (apiary) {
    ctx.keeper = apiary.keeper;
    ctx.apiaryId = apiary.id;
  }
  const dedupeKey = `settlement:${harvest.batchNo}`;
  return enqueueEvent(EVENT_TYPES.SETTLEMENT_READY, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

function triggerBroadcast({ title, content, fromUserId, targetRole }) {
  const vars = {
    title: title || '合作社公告',
    content: content || '',
    fromUserId: fromUserId || null,
  };
  const ctx = { role: targetRole || null };
  const dedupeKey = `broadcast:${fromUserId || 'sys'}:${_today()}:${JSON.stringify({ title, content }).length}`;
  return enqueueEvent(EVENT_TYPES.BROADCAST, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

function triggerWinterFeedLow({ hiveId, honeyFrames }) {
  const hive = store.getHiveById(hiveId);
  if (!hive) return { skipped: true, reason: 'hive-not-found' };
  const apiary = hive.apiaryId ? store.getApiaryById(hive.apiaryId) : null;
  const vars = {
    apiaryName: apiary ? apiary.name : '',
    apiaryCode: apiary ? apiary.code : '',
    hiveCode: hive.code,
    hiveId: hive.id,
    honeyFrames: honeyFrames || 0,
    apiaryId: apiary ? apiary.id : null,
  };
  const ctx = apiary ? Object.assign(_apiaryCtx(apiary), { role: 'admin' }) : { role: 'admin' };
  const dedupeKey = `winter-feed:${hive.id}:${_today()}`;
  return enqueueEvent(EVENT_TYPES.WINTER_FEED_LOW, {
    templateVars: vars,
    subscriptionCtx: ctx,
    dedupeKey,
  });
}

module.exports = {
  triggerHealthWarning,
  triggerInspectionDue,
  triggerHarvestReady,
  triggerTransferWindow,
  triggerSettlementReady,
  triggerBroadcast,
  triggerWinterFeedLow,
};
