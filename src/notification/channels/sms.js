'use strict';

const store = require('../../data/store');

const CHANNEL_NAME = 'sms';

function deliver({ userId, eventType, title, content, context }) {
  const user = store.getUserById(userId);
  if (!user) {
    throw new Error(`user ${userId} not found`);
  }
  const phone = `138${String(10000000 + ((user.id * 2654435761) >>> 0) % 90000000)}`;
  const text = `【中蜂合作社】${title} - ${content}`.slice(0, 140);
  console.log(`[SMS-MOCK] To: ${phone} | Content: ${text}`);
  return {
    success: true,
    mock: true,
    phone,
    channel: CHANNEL_NAME,
    eventType,
  };
}

module.exports = {
  name: CHANNEL_NAME,
  deliver,
};
