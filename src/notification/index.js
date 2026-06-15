'use strict';

const templates = require('./templates');
const subscription = require('./subscription');
const channels = require('./channels');
const enqueue = require('./enqueue');
const dispatcher = require('./dispatcher');
const events = require('./events');
const scheduler = require('./scheduler');

let started = false;

function start(options = {}) {
  if (started) return { started: false, reason: 'already-started' };
  started = true;
  const dispatch = dispatcher.startPolling(
    options.dispatchIntervalMs || 3000,
    options.batchSize || 50
  );
  const sched = scheduler.startScheduler(
    options.schedulerIntervalMs || 60 * 60 * 1000
  );
  return { started: true, dispatch, sched };
}

function stop() {
  if (!started) return { stopped: false };
  started = false;
  dispatcher.stopPolling();
  scheduler.stopScheduler();
  return { stopped: true };
}

module.exports = {
  start,
  stop,
  templates,
  subscription,
  channels,
  enqueue,
  dispatcher,
  events,
  scheduler,
};
