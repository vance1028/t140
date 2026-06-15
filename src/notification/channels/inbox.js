'use strict';

const store = require('../../data/store');

const CHANNEL_NAME = 'inbox';

function deliver({ userId, eventType, title, content, context }) {
  const notification = store.createNotification({
    userId,
    type: eventType,
    title,
    content,
    context,
    readStatus: 'unread',
  });
  return {
    success: true,
    notificationId: notification.id,
  };
}

module.exports = {
  name: CHANNEL_NAME,
  deliver,
};
