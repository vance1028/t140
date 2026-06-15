'use strict';

const express = require('express');
const cors = require('cors');

const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const apiariesRouter = require('./routes/apiaries');
const hivesRouter = require('./routes/hives');
const harvestsRouter = require('./routes/harvests');
const notificationsRouter = require('./routes/notifications');
const notification = require('./notification');
const { sendError } = require('./utils/http');

/** 创建 Express 应用。数据库连接与种子由调用方准备。 */
function createApp({ enableNotification = process.env.NOTIFICATION_ENABLED !== 'false' } = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  if (enableNotification) {
    notification.start();
    app.set('notificationStarted', true);
  } else {
    app.set('notificationStarted', false);
  }

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: '中蜂蜂场养殖运营管理平台',
      notification: enableNotification ? 'enabled' : 'disabled',
      time: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/apiaries', apiariesRouter);
  app.use('/api/hives', hivesRouter);
  app.use('/api/harvests', harvestsRouter);
  app.use('/api/notifications', notificationsRouter);

  app.use((req, res) => sendError(res, 404, '接口不存在'));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return sendError(res, 400, '请求体不是合法的 JSON');
    }
    // eslint-disable-next-line no-console
    console.error(err);
    return sendError(res, 500, '服务器内部错误');
  });

  return app;
}

module.exports = { createApp };
