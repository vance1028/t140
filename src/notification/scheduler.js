'use strict';

const store = require('../data/store');
const events = require('./events');

const INSPECTION_THRESHOLD_DAYS = 14;
const HONEY_FLOW_WARN_DAYS = 14;
const WINTER_FEED_WARN_DAYS = 30;
const WINTER_FEED_THRESHOLD_FRAMES = 3;
const WINTER_START_MONTH = 10;

function _daysBetween(date1Str, date2Str) {
  const d1 = new Date(date1Str + 'T00:00:00Z');
  const d2 = new Date(date2Str + 'T00:00:00Z');
  return Math.floor((d2.getTime() - d1.getTime()) / 86400000);
}

function _todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function _daysUntilWinter() {
  const now = new Date();
  const year = now.getMonth() + 1 >= WINTER_START_MONTH ? now.getFullYear() + 1 : now.getFullYear();
  const winterStart = new Date(Date.UTC(year, WINTER_START_MONTH - 1, 1));
  return Math.ceil((winterStart.getTime() - now.getTime()) / 86400000);
}

function _hiveLastInspection(hiveId) {
  const all = store.listInspections({ hiveId });
  return all.length ? all[0] : null;
}

function scanInspectionDue(options = {}) {
  const thresholdDays = options.thresholdDays || INSPECTION_THRESHOLD_DAYS;
  const triggered = [];
  const hives = store.listHives({ status: 'active' });
  const today = _todayISO();
  for (const hive of hives) {
    const last = _hiveLastInspection(hive.id);
    const lastDate = last ? last.inspectDate : hive.installedAt;
    if (!lastDate) continue;
    const days = _daysBetween(lastDate, today);
    if (days >= thresholdDays) {
      const r = events.triggerInspectionDue({
        hiveId: hive.id,
        daysSince: days,
        lastInspectDate: lastDate,
      });
      triggered.push(Object.assign({ hiveId: hive.id, hiveCode: hive.code, daysSince: days }, r));
    }
  }
  return {
    name: 'inspection-due',
    thresholdDays,
    scanned: hives.length,
    triggered,
  };
}

function scanHoneyFlow(options = {}) {
  const daysAhead = options.daysAhead || HONEY_FLOW_WARN_DAYS;
  const triggered = [];
  const today = _todayISO();
  const windows = store.listUpcomingHoneyFlowWindows(daysAhead, today);
  for (const w of windows) {
    const daysLeft = _daysBetween(today, w.startDate);
    if (daysLeft >= 0 && daysLeft <= daysAhead) {
      const r1 = events.triggerTransferWindow({
        district: w.district,
        nectarName: w.nectarName,
        startDate: w.startDate,
        daysLeft,
      });
      triggered.push(Object.assign({
        district: w.district, nectarName: w.nectarName, startDate: w.startDate, daysLeft, kind: 'transfer' }, r1));
    }
    if (daysLeft <= 0 && _daysBetween(today, w.endDate) >= 0) {
      const apiaries = store.listApiaries({ district: w.district, status: 'active' });
      for (const a of apiaries) {
        const r2 = events.triggerHarvestReady({
          apiaryId: a.id,
          nectarName: w.nectarName,
        });
        triggered.push(Object.assign({
          district: w.district, nectarName: w.nectarName, apiaryId: a.id, kind: 'harvest' }, r2));
      }
    }
  }
  return {
    name: 'honey-flow',
    daysAhead,
    scanned: windows.length,
    triggered,
  };
}

function scanWinterFeed(options = {}) {
  const warnDays = options.warnDays || WINTER_FEED_WARN_DAYS;
  const minFrames = options.minFrames || WINTER_FEED_THRESHOLD_FRAMES;
  const triggered = [];
  const daysUntilWinter = _daysUntilWinter();
  if (daysUntilWinter > warnDays) {
    return { name: 'winter-feed', skipped: true, reason: 'not-in-winter-window', daysUntilWinter };
  }
  const hives = store.listHives({ status: 'active' });
  for (const hive of hives) {
    const last = _hiveLastInspection(hive.id);
    const honeyFrames = last && last.honeyFrames != null ? last.honeyFrames : (hive.frameCount ? Math.floor(hive.frameCount * 0.2) : 0);
    if (honeyFrames < minFrames) {
      const r = events.triggerWinterFeedLow({ hiveId: hive.id, honeyFrames });
      triggered.push(Object.assign({ hiveId: hive.id, hiveCode: hive.code, honeyFrames, daysUntilWinter }, r));
    }
  }
  return {
    name: 'winter-feed',
    daysUntilWinter,
    warnDays,
    minFrames,
    scanned: hives.length,
    triggered,
  };
}

function runAllScans(opts = {}) {
  return [
    scanInspectionDue(opts.inspection || {}),
    scanHoneyFlow(opts.honeyFlow || {}),
    scanWinterFeed(opts.winterFeed || {}),
  ];
}

let timerRef = null;

function startScheduler(intervalMs = 60 * 60 * 1000) {
  if (timerRef) return { started: false, reason: 'already-running' };
  runAllScans();
  timerRef = setInterval(() => {
    try {
      runAllScans();
    } catch (e) {
      console.error('[NOTIFICATION-SCHEDULER] scan error:', e);
    }
  }, intervalMs);
  if (timerRef.unref && typeof timerRef.unref === 'function') timerRef.unref();
  return { started: true, intervalMs };
}

function stopScheduler() {
  if (!timerRef) return { stopped: false };
  clearInterval(timerRef);
  timerRef = null;
  return { stopped: true };
}

module.exports = {
  INSPECTION_THRESHOLD_DAYS,
  HONEY_FLOW_WARN_DAYS,
  WINTER_FEED_WARN_DAYS,
  WINTER_FEED_THRESHOLD_FRAMES,
  scanInspectionDue,
  scanHoneyFlow,
  scanWinterFeed,
  runAllScans,
  startScheduler,
  stopScheduler,
};
