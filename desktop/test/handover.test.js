'use strict';
/** รุ่น 0.13: ส่งต่อเครื่องหลัก ข้อมูลไม่หาย เลขไม่ซ้ำ ไม่ต้องแก้ Config เอง (ข้อมูลสมมติทั้งหมด) */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');

const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'procure-ho-'));
const JOB = (subject) => ({ proc: { subject, method: 'เฉพาะเจาะจง', request_date: '2026-12-24', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' },
  items: [{ description: 'กระดาษ A4', qty: 2, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [] });

async function machine(m, url, dir) {
  const c = new Client({ dataDir: dir || tmp(), secretBox: box, allowLocal: true });
  await c.start(); if (!c.settings.gatewayUrl) await c.saveSettings({ gatewayUrl: url });
  return c;
}
async function setup() {
  const m = createMock();
  m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true };
  const url = await m.listen();
  const a = await machine(m, url); await a.login('admin1', 'Pass12345'); await a.migrateAll();
  return { m, url, a };
}
async function newJob(c, subject) {
  const p = await c.procCall('apiProcSave', [JOB(subject)]);
  const r = await c.procCall('apiProcConfirm', [Object.assign(JOB(subject), { proc: Object.assign(JOB(subject).proc, { proc_id: p.proc_id }) }), 2]);
  return r.proc;
}
const close = (...cs) => cs.forEach((c) => { try { c.shutdown(); } catch (e) { /* ปิดแล้ว */ } });

test('ส่งสำเนาไม่ครบหรืออินเทอร์เน็ตขัดข้อง: ไม่ส่งต่อ เครื่องเดิมยังเป็นเครื่องหลักและทำงานต่อได้', async () => {
  const { m, a } = await setup();
  try {
    await a.procCall('apiProcSave', [JOB('งานก่อนส่งต่อ')]);
    m.st.pushFail = 'SERVER';
    await assert.rejects(a.handoverRelease(), (e) => e.code === 'NOT_SENT');
    assert.strictEqual(a.isLocal(), true); assert.strictEqual(a.getState().readOnly, undefined);
    m.st.pushFail = ''; m.st.offline = true;
    await assert.rejects(a.handoverRelease(), (e) => e.code === 'NOT_SENT');
    await a.procCall('apiProcSave', [JOB('ยังบันทึกได้')]);
    assert.strictEqual(m.st.claimed.device, a.main.meta('claimed').device, 'เว็บยังถือว่าเครื่องเดิมเป็นหลัก');
  } finally { close(a); await m.close(); }
});

test('ส่งต่อแล้ว: เครื่องเดิมดูได้อย่างเดียวแม้เปิดใหม่หรือกู้ฐานเก่า · เครื่องใหม่รับต่อ เลขเดินต่อ แถวตรง รหัสผ่านล่าสุดใช้ได้ · ย้ายกลับได้', async () => {
  const { m, url, a } = await setup();
  const dirA = a.dataDir, dirB = tmp();
  let a2, b;
  try {
    const j1 = await newJob(a, 'งานเครื่องเดิม');
    await a.changePassword('Pass12345', 'Changed123');
    const nA = a.main.rows('Procurement').length;
    const r = await a.handoverRelease();
    assert.ok(r.released && 'docRoot' in r, 'ส่งต่อแล้ว และบอกโฟลเดอร์เอกสาร');
    assert.strictEqual(a.getState().screen, 'login'); assert.ok(/ส่งต่อเครื่องหลักแล้ว/.test(a.getState().notice));
    assert.strictEqual(m.st.claimed.device, '', 'เว็บไม่มีเครื่องหลัก แต่ยังไม่ออกเลขเอง');
    assert.ok(fs.existsSync(path.join(dirA, 'released.json')));
    a.shutdown();
    // เปิดใหม่ + จำลองกู้ฐานจากสำเนาก่อนส่งต่อ (ในฐานไม่มีเครื่องหมายส่งต่อแล้ว)
    a2 = await machine(m, url, dirA);
    a2.main.setMeta('released', null); a2.main.save();
    assert.strictEqual(a2.isLocal(), false, 'ยังล็อกอยู่เพราะไฟล์แยก released.json');
    assert.strictEqual(a2.getState().readOnly.state, 'released');
    await a2.login('admin1', 'Pass12345');
    await assert.rejects(a2.procCall('apiProcSave', [JOB('แอบบันทึกที่เครื่องเดิม')]), (e) => e.code === 'READ_ONLY');
    await assert.rejects(a2.procCall('apiProcConfirm', [JOB('แอบออกเลข'), 2]), (e) => e.code === 'READ_ONLY');
    // เครื่องใหม่รับต่อ
    b = await machine(m, url, dirB); await b.login('admin1', 'Pass12345');
    const rb = await b.migrateAll();
    assert.ok(rb.verify.ok); assert.strictEqual(b.isLocal(), true);
    assert.strictEqual(b.main.rows('Procurement').length, nA, 'จำนวนงานเท่ากับเครื่องเดิม');
    const j2 = await newJob(b, 'งานเครื่องใหม่');
    assert.strictEqual(Number(j2.proc_no), Number(j1.proc_no) + 1, 'เลขเดินต่อจากเครื่องเดิม ' + j1.proc_no + ' → ' + j2.proc_no);
    await b.logout(); await b.login('admin1', 'Changed123');
    assert.strictEqual(b.getState().screen, 'main', 'รหัสผ่านที่เปลี่ยนที่เครื่องเดิมใช้ที่เครื่องใหม่ได้');
    // ย้ายกลับเครื่องเดิม: เครื่องใหม่ส่งต่อก่อน แล้วเครื่องเดิมกดย้ายข้อมูลลงเครื่อง
    await assert.rejects(a2.migrateAll(), (e) => e.code === 'CLAIMED');
    await b.handoverRelease();
    const ra = await a2.migrateAll();
    assert.ok(ra.verify.ok); assert.strictEqual(a2.isLocal(), true); assert.strictEqual(a2.getState().readOnly, undefined);
    assert.ok(!fs.existsSync(path.join(dirA, 'released.json')));
    assert.ok(a2.listProcs({}).some((p) => p.subject === 'งานเครื่องใหม่'), 'งานที่ทำที่เครื่องใหม่ตามกลับมา');
    const j3 = await newJob(a2, 'งานหลังย้ายกลับ');
    assert.strictEqual(Number(j3.proc_no), Number(j2.proc_no) + 1);
  } finally { close(a, a2 || a, b || a); await m.close(); }
});

test('เครื่องเดิมเสีย: ผู้ดูแลปลดจากเครื่องใหม่ได้ และเมื่อเครื่องเดิมกลับมาเชื่อมต่ออินเทอร์เน็ต ล็อกตัวเองเป็นดูอย่างเดียว', async () => {
  const { m, url, a } = await setup();
  let b;
  try {
    b = await machine(m, url); await b.login('admin1', 'Pass12345');
    await assert.rejects(b.migrateAll(), (e) => e.code === 'CLAIMED');
    const f = await b.forceRelease(); assert.ok(f.forced);
    await b.migrateAll(); assert.strictEqual(b.isLocal(), true);
    // เครื่องเดิมยังไม่รู้ (ไม่มีอินเทอร์เน็ตตอนปลด) พอมีงานส่งขึ้นเว็บ เว็บตอบว่าไม่ใช่เครื่องหลัก
    await a.procCall('apiProcSave', [JOB('งานค้างที่เครื่องเดิม')]);
    await a.heartbeat();
    assert.strictEqual(a.isLocal(), false); assert.strictEqual(a.getState().screen, 'login');
    assert.ok(/ไม่ใช่เครื่องหลักแล้ว/.test(a.getState().notice));
    assert.strictEqual(m.st.claimed.device, b.main.meta('claimed').device, 'เครื่องเดิมไม่ไปแย่งสิทธิ์คืน');
  } finally { close(a, b || a); await m.close(); }
});

test('คำตอบหายกลางทางหลังเว็บปลดแล้ว: เครื่องเดิมหยุดบันทึกไว้ก่อน แล้วยืนยันเองเมื่อมีอินเทอร์เน็ต', async () => {
  const { m, a } = await setup();
  try {
    m.st.dropAfterRelease = 'offline';
    await assert.rejects(a.handoverRelease(), (e) => e.code === 'PENDING_RELEASE');
    assert.strictEqual(a.getState().readOnly.state, 'releasing');
    await assert.rejects(a.procCall('apiProcConfirm', [JOB('ออกเลขระหว่างรอ'), 2]), (e) => e.code === 'READ_ONLY');
    m.st.offline = false; await a.heartbeat();
    assert.strictEqual(a.getState().readOnly.state, 'released'); assert.strictEqual(a.getState().screen, 'login');
  } finally { close(a); await m.close(); }
});

test('เว็บปลดให้แล้วแต่ตอบเป็นข้อผิดพลาด (เหตุที่ส่งต่อติดปัญหาเมื่อ 25 ธ.ค.): ถามผู้ถือสิทธิ์ก่อนบอกผล เครื่องเดิมไม่ออกเลขต่อ เครื่องใหม่รับได้', async () => {
  const { m, url, a } = await setup(); let b;
  try {
    m.st.errAfterRelease = true; const r = await a.handoverRelease(); assert.ok(r.released, 'รู้ว่าส่งต่อสำเร็จแล้ว'); assert.strictEqual(a.isLocal(), false);
    b = await machine(m, url); await b.login('admin1', 'Pass12345'); await b.migrateAll(); assert.strictEqual(b.isLocal(), true); assert.strictEqual((await newJob(b, 'เครื่องใหม่')).proc_no, '19');
    const c = await machine(m, url); await c.login('admin1', 'Pass12345'); await c.forceRelease(); await c.migrateAll(); assert.strictEqual(c.isLocal(), true, 'ปลดเครื่องเสียแล้วเว็บตอบผิดพลาด: ย้ายต่อได้'); c.shutdown();
  } finally { close(a, b); await m.close(); }
});
