'use strict';
/** กิจกรรมจากแผนงาน: คำสั่งหน้า "โครงการ" ไปที่ประตู, ข้อความตอนออฟไลน์/เซิร์ฟเวอร์รุ่นเก่า, รายการงานมีข้อมูลคิดงบ */
const test = require('node:test');
const assert = require('node:assert');
const { ProcApi } = require('../src/main/proc-api');
const { GatewayError } = require('../src/main/gateway');

function make(reply) {
  const calls = []; let synced = 0;
  const jobs = [{ proc: { proc_id: 'PR1', fiscal_year: 2570, status: 'draft', project_id: 'A-01', activity_name: 'กิจกรรมสมมุติ', total_amount: 100, budget_amount: '' } }];
  const store = { get: (k, d) => d, set() {}, allProcs: () => jobs, outboxList: () => [] };
  const c = { store, state: { user: { roles: ['officer'] } }, _gateway: () => ({ call: async (a, d) => { calls.push([a, d]); return reply(a, d); } }), _guard: (f) => f(), sync: async () => { synced++; } };
  return { api: new ProcApi(c), calls, synced: () => synced };
}

test('ทุกคำสั่งของหน้าโครงการไปที่คำสั่ง plan และดึงข้อมูลใหม่หลังบันทึกเท่านั้น', async () => {
  const m = make(async () => ({ data: { ok: 1 } }));
  for (const [n, op] of [['Overview', 'overview'], ['File', 'file'], ['Sheet', 'sheet'], ['SetSheet', 'set_sheet'], ['Inbox', 'inbox'], ['Reject', 'reject']]) {
    assert.deepStrictEqual(await m.api.call('apiPlan' + n, ['x']), { ok: 1 });
    assert.deepStrictEqual(m.calls.pop(), ['plan', { op, args: ['x'] }]);
  }
  assert.strictEqual(m.synced(), 0);
  await m.api.call('apiPlanApply', [{ from: 'excel' }]);
  assert.strictEqual(m.synced(), 1);
});
test('ออฟไลน์และเซิร์ฟเวอร์รุ่นเก่าได้ข้อความที่บอกว่าต้องทำอะไร', async () => {
  const off = make(async () => { const e = new GatewayError('OFFLINE', 'x'); throw e; });
  await assert.rejects(off.api.call('apiPlanOverview', []), /ต้องเชื่อมต่ออินเทอร์เน็ต/);
  const old = make(async () => { throw new GatewayError('UNKNOWN_ACTION', 'x'); });
  await assert.rejects(old.api.call('apiPlanOverview', []), /ยังไม่รับข้อมูลจากแผนงาน/);
});
test('รายการงานส่งรหัสกิจกรรมและยอดให้หน้าจอคิดงบคงเหลือ', async () => {
  const r = (await make(async () => ({})).api.call('apiProcList', [''])).rows[0];
  assert.strictEqual(r.project_id, 'A-01'); assert.strictEqual(r.total_amount, 100); assert.ok('budget_amount' in r);
});
