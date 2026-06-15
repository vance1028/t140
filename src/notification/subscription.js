'use strict';

const store = require('../data/store');

const SCOPE_TYPES = Object.freeze({
  BROADCAST: 'broadcast',
  KEEPER: 'keeper',
  ROLE: 'role',
  APIARY: 'apiary',
});

function isValidScopeType(v) {
  return Object.values(SCOPE_TYPES).includes(v);
}

function _getAllUsersMap() {
  const users = store.listUsers();
  const map = new Map();
  for (const u of users) {
    if (u.active) map.set(u.id, u);
  }
  return map;
}

function _mergeChannels(userRecipients, userId, channels) {
  if (!channels || !channels.length) return;
  const existing = userRecipients.get(userId) || { userId, channels: new Set() };
  for (const c of channels) existing.channels.add(c);
  userRecipients.set(userId, existing);
}

function _addFromSubscriptions(subs, usersById, userRecipients) {
  for (const s of subs) {
    const u = usersById.get(s.userId);
    if (!u) continue;
    _mergeChannels(userRecipients, s.userId, s.channels);
  }
}

function _addByRole(roleSubs, usersById, userRecipients, targetRole) {
  for (const s of roleSubs) {
    if (targetRole && s.scopeValue !== targetRole) continue;
    for (const [uid, u] of usersById.entries()) {
      if (u.role === s.scopeValue) {
        _mergeChannels(userRecipients, uid, s.channels);
      }
    }
  }
}

function resolveRecipients(eventType, ctx = {}) {
  const usersById = _getAllUsersMap();
  const userRecipients = new Map();

  const broadcastSubs = store.findSubscriptionsByScope({
    scopeType: SCOPE_TYPES.BROADCAST, scopeValue: null, eventType,
  });
  _addFromSubscriptions(broadcastSubs, usersById, userRecipients);

  if (ctx.keeper) {
    const keeperSubs = store.findSubscriptionsByScope({
      scopeType: SCOPE_TYPES.KEEPER, scopeValue: ctx.keeper, eventType,
    });
    _addFromSubscriptions(keeperSubs, usersById, userRecipients);
  }

  if (ctx.apiaryId) {
    const apiarySubs = store.findSubscriptionsByScope({
      scopeType: SCOPE_TYPES.APIARY, scopeValue: String(ctx.apiaryId), eventType,
    });
    _addFromSubscriptions(apiarySubs, usersById, userRecipients);
  }

  const roleSubs = store.listSubscriptions({ eventType, enabled: true })
    .filter((s) => s.scopeType === SCOPE_TYPES.ROLE);
  if (roleSubs.length) {
    if (ctx.role) {
      _addByRole(roleSubs, usersById, userRecipients, ctx.role);
    } else {
      for (const s of roleSubs) {
        for (const [uid, u] of usersById.entries()) {
          if (u.role === s.scopeValue) {
            _mergeChannels(userRecipients, uid, s.channels);
          }
        }
      }
    }
  }

  const result = [];
  for (const r of userRecipients.values()) {
    result.push({ userId: r.userId, channels: Array.from(r.channels) });
  }
  return result;
}

function createDefaultSubscriptionsForUser(userId, userName, role) {
  const created = [];
  const { EVENT_TYPES } = require('./templates');

  const add = (scopeType, scopeValue, eventType, channels = ['inbox']) => {
    created.push(store.createSubscription({
      userId, scopeType, scopeValue, eventType, channels, enabled: true,
    }));
  };

  if (role === 'operator') {
    add(SCOPE_TYPES.KEEPER, userName, EVENT_TYPES.HEALTH_WARNING, ['inbox', 'email', 'sms']);
    add(SCOPE_TYPES.KEEPER, userName, EVENT_TYPES.INSPECTION_DUE, ['inbox', 'sms']);
    add(SCOPE_TYPES.KEEPER, userName, EVENT_TYPES.HARVEST_READY, ['inbox', 'email']);
    add(SCOPE_TYPES.KEEPER, userName, EVENT_TYPES.TRANSFER_WINDOW, ['inbox', 'email', 'sms']);
    add(SCOPE_TYPES.KEEPER, userName, EVENT_TYPES.WINTER_FEED_LOW, ['inbox', 'sms']);
  }

  if (role === 'admin') {
    add(SCOPE_TYPES.BROADCAST, null, EVENT_TYPES.BROADCAST, ['inbox']);
    add(SCOPE_TYPES.ROLE, 'admin', EVENT_TYPES.HEALTH_WARNING, ['inbox', 'email']);
    add(SCOPE_TYPES.ROLE, 'admin', EVENT_TYPES.SETTLEMENT_READY, ['inbox', 'email']);
    add(SCOPE_TYPES.ROLE, 'admin', EVENT_TYPES.TRANSFER_WINDOW, ['inbox', 'email']);
    add(SCOPE_TYPES.ROLE, 'admin', EVENT_TYPES.WINTER_FEED_LOW, ['inbox', 'email']);
  }

  add(SCOPE_TYPES.BROADCAST, null, EVENT_TYPES.BROADCAST, ['inbox']);
  add(SCOPE_TYPES.ROLE, role, EVENT_TYPES.SETTLEMENT_READY, ['inbox']);

  return created;
}

module.exports = {
  SCOPE_TYPES,
  isValidScopeType,
  resolveRecipients,
  createDefaultSubscriptionsForUser,
};
