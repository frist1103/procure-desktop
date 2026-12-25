'use strict';
/** ดึงข้อมูลแผนงานเอง: ของใหม่และข้อความเข้าเลย งบ/สถานะรอยืนยัน ช่องว่างไม่ลบของเดิม */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createMock } = require('./mock-gateway'), { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
const rec = (code, o) => ({ src: 'แถว ' + code, state: 'new', errors: [], v: Object.assign({ activity_code: code, fiscal_year: 2570, project_name: 'โครงการตัวอย่าง', activity_name: 'กิจกรรม ' + code, admin_group: 'กลุ่มบริหารงานวิชาการ', budget_amount: 1000, fund_type: 'อุดหนุน', status: 'อนุมัติ', rationale: '', objectives: '' }, o) });
async function setup() {
  const m = createMock(); m.st.fullExport = true; m.st.planSheetUrl = 'https://docs.google.com/spreadsheets/d/AAAAAAAAAAAAAAAAAAAAAAAA';
  m.st.projects = [{ project_id: 'A-01', fiscal_year: 2570, project_name: 'โครงการตัวอย่าง', activity_name: 'กิจกรรม A-01', admin_group: 'กลุ่มบริหารงานวิชาการ', budget_amount: 1000, budget_source: 'อุดหนุน', rationale: 'เหตุผลเดิม' }];
  m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true };
  const url = await m.listen(); let t = Date.parse('2026-12-24T09:00:00+07:00'); const now = () => new Date(t); now.add = (x) => { t += x; };
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-ps-')), secretBox: box, allowLocal: true, now });
  await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login('admin1', 'Pass12345'); await c.migrateAll();
  return { m, c, now, P: () => c.local.planSync, row: (id) => c.main.rows('Project').find((p) => p.project_id === id), end: () => { c.shutdown(); m.close(); } };
}
test('ชีตเปลี่ยน: ของใหม่และข้อความเข้าเอง งบรอยืนยัน ไม่รับแล้วไม่ถามซ้ำ', async () => {
  const x = await setup();
  try {
    x.m.st.planSheet = [rec('A-01', { budget_amount: 1500, objectives: '1. เพื่อ ก\n2. เพื่อ ข' }), rec('B-02', { rationale: 'เหตุผลใหม่' }), Object.assign(rec('', {}), { state: 'error', errors: ['รหัสกิจกรรม: ยังไม่ได้กรอก'] })];
    await x.c.remote.tick(true);
    assert.strictEqual(x.row('B-02').rationale, 'เหตุผลใหม่'); assert.strictEqual(x.row('B-02').active, 'TRUE');
    assert.match(x.row('A-01').objectives, /เพื่อ ข/); assert.strictEqual(x.row('A-01').rationale, 'เหตุผลเดิม', 'ชีตเว้นว่าง ไม่ลบของเดิม');
    assert.strictEqual(Number(x.row('A-01').budget_amount), 1000, 'งบยังไม่เปลี่ยน');
    let o = await x.c.procCall('apiPlanOverview', []); assert.deepStrictEqual(o.sync.hold.map((h) => [h.key, h.from, h.to]), [['A-01|budget_amount', '1000', '1500']]); assert.strictEqual(o.sync.bad.length, 1); assert.strictEqual(x.c.getState().planHold, 1);
    assert.deepStrictEqual(o.sync.last, { new: 1, changed: 1, wait: 1 });
    // ภายใน 1 ชั่วโมงไม่ดึงซ้ำ
    const n = x.m.st.sheetReads; x.now.add(30 * 60e3); await x.c.remote.tick(); assert.strictEqual(x.m.st.sheetReads, n); x.now.add(31 * 60e3); await x.c.remote.tick(); assert.strictEqual(x.m.st.sheetReads, n + 1);
    // ไม่รับ → ไม่ถามซ้ำ จนกว่าแผนงานจะเปลี่ยนค่าอีก
    await x.c.procCall('apiPlanDecide', [['A-01|budget_amount'], false]); assert.strictEqual(x.c.getState().planHold, 0);
    await x.c.procCall('apiPlanSync', []); assert.strictEqual(x.c.getState().planHold, 0);
    x.m.st.planSheet[0].v.budget_amount = 1800; x.m.st.planSheet[0].v.status = 'ยกเลิก'; await x.c.procCall('apiPlanSync', []); assert.strictEqual(x.c.getState().planHold, 2);
    await x.c.procCall('apiPlanDecide', [['A-01|budget_amount'], true]); assert.strictEqual(Number(x.row('A-01').budget_amount), 1800); assert.strictEqual(x.row('A-01').active, 'TRUE', 'สถานะยังไม่ยืนยัน'); assert.strictEqual(x.c.getState().planHold, 1);
    await x.c.procCall('apiPlanDecide', [['A-01|status'], true]); assert.strictEqual(x.row('A-01').active, 'FALSE');
    x.m.st.planSheet = [rec('B-02', { budget_amount: 100 })];
    await x.c.procCall('apiProcSave', [{ plan_link: true, proc: { subject: 'กระดาษ', project_id: 'B-02' }, items: [{ description: 'กระดาษ', qty: 2, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [] }]);
    await x.c.procCall('apiPlanSync', []); o = await x.c.procCall('apiPlanOverview', []); assert.match(o.sync.hold[0].warns.join(), /งบน้อยกว่าที่ตั้งซื้อไว้แล้ว 240/);
    await assert.rejects(x.c.procCall('apiPlanDecide', [['A-01|status'], true]), /ถูกจัดการไปแล้ว/);
    assert.ok(Object.keys(x.c.main.pushDirty()).includes('Project'), 'รอส่งขึ้นเว็บ');
  } finally { x.end(); }
});
test('ดึงไม่ได้: บอกสาเหตุ ลองใหม่เร็วขึ้น ส่งสำเนาต่อได้ และปิดการดึงเองได้', async () => {
  const x = await setup();
  try {
    x.m.st.planSheet = null; assert.strictEqual(await x.c.remote.tick(true), true); let s = (await x.c.procCall('apiPlanOverview', [])).sync; assert.strictEqual(s.ok, false); assert.match(s.error, /เปิดชีตไม่ได้/);
    x.m.st.planSheet = [rec('C-03')]; x.now.add(11 * 60e3); await x.c.remote.tick(); assert.ok(x.row('C-03')); assert.strictEqual((await x.c.procCall('apiPlanOverview', [])).sync.ok, true);
    await x.c.procCall('apiPlanAuto', [false]); const n = x.m.st.sheetReads; x.now.add(3 * 3600e3); await x.c.remote.tick(); assert.strictEqual(x.m.st.sheetReads, n);
  } finally { x.end(); }
});
test('ข้อมูลทาง API: ของใหม่รับเอง ค่าที่ต้องยืนยันค้างไว้ แล้วปิดกล่องเมื่อยืนยันครบ', async () => {
  const x = await setup();
  try {
    const box1 = (id, r) => ({ inbox_id: id, project_id: r.v.activity_code, activity_name: r.v.activity_name, data_json: JSON.stringify({ v: r.v }), state: 'waiting', at: '2026-12-24 09:00:00', client: 'ระบบแผนงาน' });
    x.m.st.inbox = [box1('IN1', rec('D-04')), box1('IN2', rec('A-01', { budget_amount: 900, objectives: 'เพื่อ ค' }))]; x.m.st.planSheet = [];
    await x.c.remote.tick(true); const st = (id) => x.c.main.rows('ProjectInbox').find((r) => r.inbox_id === id).state;
    assert.ok(x.row('D-04')); assert.strictEqual(st('IN1'), 'accepted'); assert.strictEqual(st('IN2'), 'waiting'); assert.strictEqual(x.row('A-01').objectives, 'เพื่อ ค'); assert.strictEqual(x.c.getState().planHold, 1);
    await x.c.procCall('apiPlanDecide', [['A-01|budget_amount'], true]); assert.strictEqual(st('IN2'), 'accepted'); assert.strictEqual(Number(x.row('A-01').budget_amount), 900);
  } finally { x.end(); }
});
