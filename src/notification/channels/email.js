'use strict';

const store = require('../../data/store');

const CHANNEL_NAME = 'email';

function deliver({ userId, eventType, title, content, context }) {
  const user = store.getUserById(userId);
  if (!user) {
    throw new Error(`user ${userId} not found`);
  }
  const recipient = `${user.username}@beecoop.example`;
  console.log(`[EMAIL-MOCK] To: ${recipient} | Subject: ${title} | Body: ${content.slice(0, 60)}...`);
  return {
    success: true,
    mock: true,
    recipient,
    channel: CHANNEL_NAME,
    eventType,
  };
}

module.exports = {
  name: CHANNEL_NAME,
  deliver,
};
