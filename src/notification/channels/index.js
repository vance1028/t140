'use strict';

const inbox = require('./inbox');
const email = require('./email');
const sms = require('./sms');

const registry = new Map();

function register(channel) {
  if (!channel || !channel.name || typeof channel.deliver !== 'function') {
    throw new Error('invalid channel, must have { name, deliver }');
  }
  registry.set(channel.name, channel);
}

register(inbox);
register(email);
register(sms);

function getChannel(name) {
  return registry.get(name) || null;
}

function listChannels() {
  return Array.from(registry.values()).map((c) => ({ name: c.name }));
}

function hasChannel(name) {
  return registry.has(name);
}

module.exports = {
  register,
  getChannel,
  listChannels,
  hasChannel,
};
