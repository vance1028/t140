'use strict';

// 测试使用内存库，必须在 require 任何用到 db 的模块之前设置。
process.env.DB_FILE = ':memory:';
process.env.JWT_SECRET = 'test-secret';
process.env.NOTIFICATION_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');

const { getDb, resetAll } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');

const app = createApp();

function beforeEachReset() {
  getDb();
  resetAll();
  seed();
}

async function loginAs(username, password) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  assert.strictEqual(res.status, 200, `登录失败: ${JSON.stringify(res.body)}`);
  return res.body.data.token;
}

test('健康检查无需鉴权', async () => {
  beforeEachReset();
  const res = await request(app).get('/api/health');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.status, 'ok');
});

test('登录：正确账号密码返回 token 和用户信息', async () => {
  beforeEachReset();
  const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'admin123' });
  assert.strictEqual(res.status, 200);
  assert.ok(res.body.data.token);
  assert.strictEqual(res.body.data.user.role, 'admin');
  assert.strictEqual(res.body.data.user.name, '系统管理员'); // 中文不乱码
});

test('登录：错误密码被拒', async () => {
  beforeEachReset();
  const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'wrong' });
  assert.strictEqual(res.status, 401);
});

test('未带令牌访问受保护接口返回 401', async () => {
  beforeEachReset();
  const res = await request(app).get('/api/apiaries');
  assert.strictEqual(res.status, 401);
});

test('GET /api/auth/me 返回当前用户', async () => {
  beforeEachReset();
  const token = await loginAs('keeper', 'keeper123');
  const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.username, 'keeper');
});

test('蜂场列表能读到种子数据，中文字段正确', async () => {
  beforeEachReset();
  const token = await loginAs('viewer', 'viewer123');
  const res = await request(app).get('/api/apiaries').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.length, 3);
  const names = res.body.data.map((a) => a.name);
  assert.ok(names.includes('阿坝高山中蜂场'), '中文蜂场名应正确返回');
});

test('operator 可新建蜂场并能再查到（含中文）', async () => {
  beforeEachReset();
  const token = await loginAs('keeper', 'keeper123');
  const create = await request(app)
    .post('/api/apiaries')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: 'FC-GZ-009', name: '甘孜高原中蜂示范场', location: '甘孜州康定折多山', district: '甘孜州', keeper: '王养蜂' });
  assert.strictEqual(create.status, 201, JSON.stringify(create.body));
  const id = create.body.data.id;
  const get = await request(app).get(`/api/apiaries/${id}`).set('Authorization', `Bearer ${token}`);
  assert.strictEqual(get.status, 200);
  assert.strictEqual(get.body.data.name, '甘孜高原中蜂示范场');
  assert.strictEqual(get.body.data.district, '甘孜州');
});

test('viewer 无权新建蜂场（403）', async () => {
  beforeEachReset();
  const token = await loginAs('viewer', 'viewer123');
  const res = await request(app)
    .post('/api/apiaries')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: 'FC-X-001', name: '测试', location: '某地', district: '某州' });
  assert.strictEqual(res.status, 403);
});

test('蜂场编号重复返回 409', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');
  const res = await request(app)
    .post('/api/apiaries')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: 'FC-ABA-001', name: '重复编号', location: '某地', district: '某州' });
  assert.strictEqual(res.status, 409);
});

test('蜂箱：列出某蜂场的蜂箱、新建蜂箱', async () => {
  beforeEachReset();
  const token = await loginAs('keeper', 'keeper123');
  const apiaries = (await request(app).get('/api/apiaries').set('Authorization', `Bearer ${token}`)).body.data;
  const a1 = apiaries.find((a) => a.code === 'FC-ABA-001');
  const list = await request(app).get(`/api/apiaries/${a1.id}/hives`).set('Authorization', `Bearer ${token}`);
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.body.data.length, 3);

  const create = await request(app)
    .post('/api/hives')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: 'XF-099', apiaryId: a1.id, queenYear: 2026, frameCount: 5, strength: 'medium' });
  assert.strictEqual(create.status, 201, JSON.stringify(create.body));
  assert.strictEqual(create.body.data.apiaryId, a1.id);
});

test('检查记录：为蜂箱登记并按蜂箱查询', async () => {
  beforeEachReset();
  const token = await loginAs('keeper', 'keeper123');
  const hives = (await request(app).get('/api/hives').set('Authorization', `Bearer ${token}`)).body.data;
  const hive = hives[0];
  const create = await request(app)
    .post(`/api/hives/${hive.id}/inspections`)
    .set('Authorization', `Bearer ${token}`)
    .send({ inspectDate: '2026-06-01', hasQueen: true, broodFrames: 4, honeyFrames: 2, disease: 'none', note: '群势良好' });
  assert.strictEqual(create.status, 201, JSON.stringify(create.body));
  assert.strictEqual(create.body.data.note, '群势良好');

  const list = await request(app).get(`/api/hives/${hive.id}/inspections`).set('Authorization', `Bearer ${token}`);
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.length >= 1);
});

test('采收批次：登记并按蜂场过滤', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');
  const apiaries = (await request(app).get('/api/apiaries').set('Authorization', `Bearer ${token}`)).body.data;
  const a1 = apiaries.find((a) => a.code === 'FC-ABA-001');
  const create = await request(app)
    .post('/api/harvests')
    .set('Authorization', `Bearer ${token}`)
    .send({ batchNo: 'HV-2026-9999', apiaryId: a1.id, harvestDate: '2026-06-10', product: 'honey', quantityKg: 12.3, note: '夏蜜' });
  assert.strictEqual(create.status, 201, JSON.stringify(create.body));
  const list = await request(app).get(`/api/harvests?apiaryId=${a1.id}`).set('Authorization', `Bearer ${token}`);
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((h) => h.batchNo === 'HV-2026-9999'));
});

test('删除蜂场需要 admin，operator 删除被拒 403', async () => {
  beforeEachReset();
  const token = await loginAs('keeper', 'keeper123');
  const apiaries = (await request(app).get('/api/apiaries').set('Authorization', `Bearer ${token}`)).body.data;
  const res = await request(app).delete(`/api/apiaries/${apiaries[0].id}`).set('Authorization', `Bearer ${token}`);
  assert.strictEqual(res.status, 403);
});

test('不存在的接口返回 404', async () => {
  beforeEachReset();
  const res = await request(app).get('/api/not-exist');
  assert.strictEqual(res.status, 404);
});

const notification = require('../src/notification');
const { EVENT_TYPES } = require('../src/notification/templates');
const store = require('../src/data/store');

test('通知中心：健康预警入队后 dispatcher 跑批能生成站内通知', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');

  const apiaries = (await request(app).get('/api/apiaries').set('Authorization', `Bearer ${token}`)).body.data;
  const a1 = apiaries.find((a) => a.code === 'FC-ABA-001');
  const hives = (await request(app).get(`/api/hives?apiaryId=${a1.id}`).set('Authorization', `Bearer ${token}`)).body.data;
  const targetHive = hives[0];

  const trigger = await request(app)
    .post('/api/notifications/trigger/health-warning')
    .set('Authorization', `Bearer ${token}`)
    .send({ apiaryId: a1.id, hiveId: targetHive.id, warningType: 'queenless', warningMessage: '测试失王预警' });
  assert.strictEqual(trigger.status, 202, JSON.stringify(trigger.body));
  assert.ok(!trigger.body.data.skipped || trigger.body.data.reason === 'duplicate');

  const run = await request(app)
    .post('/api/notifications/dispatcher/run')
    .set('Authorization', `Bearer ${token}`)
    .send({ batchSize: 50 });
  assert.strictEqual(run.status, 200);
  assert.ok(run.body.data.picked >= 1);

  const inbox = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(inbox.status, 200);
  assert.ok(Array.isArray(inbox.body.data.items));

  const keeperToken = await loginAs('keeper', 'keeper123');
  const keeperInbox = await request(app).get('/api/notifications').set('Authorization', `Bearer ${keeperToken}`);
  assert.strictEqual(keeperInbox.status, 200);
  const notifications = keeperInbox.body.data.items;
  assert.ok(notifications.length >= 1, `养蜂员王养蜂至少应收到1条通知，实际${notifications.length}条`);
  const hit = notifications.find((n) =>
    (n.title && n.title.indexOf(targetHive.code) >= 0) ||
    (n.content && (n.content.indexOf(targetHive.code) >= 0 || n.content.indexOf('王养蜂') >= 0))
  );
  assert.ok(hit, `至少应有一条通知渲染出目标蜂群变量（${targetHive.code}），实际通知：${JSON.stringify(notifications.map((n) => ({ t: n.title, c: n.content })))}`);
});

test('通知中心：订阅列表、创建、更新、删除流', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');

  const meta = await request(app).get('/api/notifications/subscriptions/meta').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(meta.status, 200);
  assert.ok(meta.body.data.eventTypes.some((e) => e.value === EVENT_TYPES.HEALTH_WARNING));
  assert.ok(meta.body.data.channels.some((c) => c.name === 'inbox'));

  const list = await request(app).get('/api/notifications/subscriptions').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(list.status, 200);
  assert.ok(Array.isArray(list.body.data));
  assert.ok(list.body.data.length >= 1, '种子数据默认应创建订阅');

  const create = await request(app)
    .post('/api/notifications/subscriptions')
    .set('Authorization', `Bearer ${token}`)
    .send({ scopeType: 'apiary', scopeValue: '1', eventType: EVENT_TYPES.HARVEST_READY, channels: ['inbox', 'email'] });
  assert.strictEqual(create.status, 201, JSON.stringify(create.body));
  assert.strictEqual(create.body.data.scopeType, 'apiary');

  const subId = create.body.data.id;
  const patch = await request(app)
    .patch(`/api/notifications/subscriptions/${subId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ enabled: false, channels: ['sms'] });
  assert.strictEqual(patch.status, 200);
  assert.strictEqual(patch.body.data.enabled, false);
  assert.deepStrictEqual(patch.body.data.channels, ['sms']);

  const del = await request(app)
    .delete(`/api/notifications/subscriptions/${subId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.body.data.deleted, true);

  const gone = await request(app)
    .delete(`/api/notifications/subscriptions/${subId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.strictEqual(gone.status, 404);
});

test('通知中心：入队幂等，同事件重复触发不会创建多任务', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');

  const apiaries = (await request(app).get('/api/apiaries').set('Authorization', `Bearer ${token}`)).body.data;
  const a1 = apiaries.find((a) => a.code === 'FC-ABA-001');
  const hives = (await request(app).get(`/api/hives?apiaryId=${a1.id}`).set('Authorization', `Bearer ${token}`)).body.data;
  const targetHive = hives[0];

  const tasksBefore = store.listPendingNotificationTasks(1000).length;
  const t1 = await request(app)
    .post('/api/notifications/trigger/health-warning')
    .set('Authorization', `Bearer ${token}`)
    .send({ apiaryId: a1.id, hiveId: targetHive.id, warningType: 'dedupe', warningMessage: 'dedupe-test' });
  const t2 = await request(app)
    .post('/api/notifications/trigger/health-warning')
    .set('Authorization', `Bearer ${token}`)
    .send({ apiaryId: a1.id, hiveId: targetHive.id, warningType: 'dedupe', warningMessage: 'dedupe-test' });
  const t3 = await request(app)
    .post('/api/notifications/trigger/health-warning')
    .set('Authorization', `Bearer ${token}`)
    .send({ apiaryId: a1.id, hiveId: targetHive.id, warningType: 'dedupe', warningMessage: 'dedupe-test' });

  assert.strictEqual(t1.status, 202);
  assert.strictEqual(t2.status, 202);
  assert.strictEqual(t3.status, 202);
  assert.strictEqual(t1.body.data.skipped, false, '首次应成功入队');
  assert.ok(t2.body.data.skipped, '第二次应跳过（幂等）');
  assert.ok(t3.body.data.skipped, '第三次应跳过（幂等）');

  const tasksAfter = store.listPendingNotificationTasks(1000).length;
  assert.strictEqual(tasksAfter - tasksBefore, 1, '同 bucket 同事件只应多出1条任务');
});

test('通知中心：标记单条已读、全部已读、未读计数', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');

  const trigger = await request(app)
    .post('/api/notifications/broadcast')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: '全社公告测试', content: '全部用户都应收到' });
  assert.strictEqual(trigger.status, 202);

  notification.dispatcher.runBatch(50);

  const unreadBefore = await request(app).get('/api/notifications/unread-count').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(unreadBefore.status, 200);
  assert.ok(unreadBefore.body.data.unread >= 1, `至少有1条未读，实际${unreadBefore.body.data.unread}`);

  const list = await request(app).get('/api/notifications?readStatus=unread').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(list.status, 200);
  const firstUnread = list.body.data.items[0];
  assert.ok(firstUnread);

  const readOne = await request(app)
    .post(`/api/notifications/${firstUnread.id}/read`)
    .set('Authorization', `Bearer ${token}`);
  assert.strictEqual(readOne.status, 200);
  assert.strictEqual(readOne.body.data.readStatus, 'read');

  const readAll = await request(app)
    .post('/api/notifications/read-all')
    .set('Authorization', `Bearer ${token}`);
  assert.strictEqual(readAll.status, 200);
  assert.ok(readAll.body.data.changed >= 0);

  const unreadAfter = await request(app).get('/api/notifications/unread-count').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(unreadAfter.body.data.unread, 0, '全部已读后应为0');
});

test('通知中心：定时扫描 run 接口返回三类扫描结果', async () => {
  beforeEachReset();
  const token = await loginAs('admin', 'admin123');

  const res = await request(app)
    .post('/api/notifications/scan/run')
    .set('Authorization', `Bearer ${token}`)
    .send({ inspection: { thresholdDays: 0 } });
  assert.strictEqual(res.status, 202);
  const names = res.body.data.map((r) => r.name);
  assert.ok(names.includes('inspection-due'));
  assert.ok(names.includes('honey-flow'));
  assert.ok(names.includes('winter-feed'));
});
