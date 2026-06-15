'use strict';

const EVENT_TYPES = Object.freeze({
  HEALTH_WARNING: 'health.warning',
  INSPECTION_DUE: 'inspection.due',
  HARVEST_READY: 'harvest.ready',
  TRANSFER_WINDOW: 'transfer.window',
  SETTLEMENT_READY: 'settlement.ready',
  BROADCAST: 'broadcast',
  WINTER_FEED_LOW: 'winter.feed_low',
});

const EVENT_TYPE_LABELS = Object.freeze({
  [EVENT_TYPES.HEALTH_WARNING]: '健康预警',
  [EVENT_TYPES.INSPECTION_DUE]: '巡检到期',
  [EVENT_TYPES.HARVEST_READY]: '采收时机',
  [EVENT_TYPES.TRANSFER_WINDOW]: '转场窗口',
  [EVENT_TYPES.SETTLEMENT_READY]: '结算单生成',
  [EVENT_TYPES.BROADCAST]: '全社公告',
  [EVENT_TYPES.WINTER_FEED_LOW]: '越冬饲料不足',
});

const TEMPLATES = Object.freeze({
  [EVENT_TYPES.HEALTH_WARNING]: Object.freeze({
    title: '蜂群健康预警：{hiveCode}',
    content: '您名下 {apiaryName} 的 {hiveCode} 群{warningMessage}，请尽快处理。',
    priority: 'high',
  }),
  [EVENT_TYPES.INSPECTION_DUE]: Object.freeze({
    title: '巡检到期提醒：{hiveCode}',
    content: '{apiaryName} 的 {hiveCode} 距上次检查已超过 {daysSince} 天，建议尽快安排巡检。',
    priority: 'normal',
  }),
  [EVENT_TYPES.HARVEST_READY]: Object.freeze({
    title: '采收时机提醒：{apiaryName}',
    content: '{district} 地区 {nectarName} 花期正在流蜜，{apiaryName} 蜜储已达到采收条件，请适时安排采收。',
    priority: 'normal',
  }),
  [EVENT_TYPES.TRANSFER_WINDOW]: Object.freeze({
    title: '转场窗口临近：{district}',
    content: '{district} 的 {nectarName} 花期将于 {startDate} 开启，距离现在还有 {daysLeft} 天，请提前规划转场事宜。',
    priority: 'high',
  }),
  [EVENT_TYPES.SETTLEMENT_READY]: Object.freeze({
    title: '结算单已生成：{batchNo}',
    content: '采收批次 {batchNo}（{product} {quantityKg}kg）结算单已生成，请相关人员核对并办理结算。',
    priority: 'normal',
  }),
  [EVENT_TYPES.BROADCAST]: Object.freeze({
    title: '{title}',
    content: '{content}',
    priority: 'normal',
  }),
  [EVENT_TYPES.WINTER_FEED_LOW]: Object.freeze({
    title: '越冬饲料不足预警：{hiveCode}',
    content: '{apiaryName} 的 {hiveCode} 群当前蜜储仅 {honeyFrames} 框，距越冬期不足一个月，请尽快补饲。',
    priority: 'high',
  }),
});

function fill(str, vars) {
  if (!str) return '';
  return str.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, key) => {
    const v = vars && vars[key];
    return v === undefined || v === null ? '' : String(v);
  });
}

function render(eventType, vars) {
  const tpl = TEMPLATES[eventType];
  if (!tpl) {
    return {
      title: `[${eventType}] ${vars && vars.title ? vars.title : ''}`.trim(),
      content: vars && vars.content ? String(vars.content) : JSON.stringify(vars || {}),
      priority: 'normal',
    };
  }
  return {
    title: fill(tpl.title, vars),
    content: fill(tpl.content, vars),
    priority: tpl.priority,
  };
}

function listEventTypes() {
  return Object.entries(EVENT_TYPES).map(([k, v]) => ({
    key: k,
    value: v,
    label: EVENT_TYPE_LABELS[v],
  }));
}

function isValidEventType(v) {
  return Object.values(EVENT_TYPES).includes(v);
}

module.exports = {
  EVENT_TYPES,
  EVENT_TYPE_LABELS,
  TEMPLATES,
  render,
  fill,
  listEventTypes,
  isValidEventType,
};
