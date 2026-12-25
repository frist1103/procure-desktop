'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');

const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };
async function setup() {
  const m = createMock(); m.st.users.officer1.must_change = false; const url = await m.listen();
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-p-')), secretBox: box, allowLocal: true });
  await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345');
  return { m, c, call: (n, ...a) => c.procCall(n, a) };
}
const newJob = (extra) => ({ proc: Object.assign({ proc_id: '', subject: 'ซื้อกระดาษ A4' }, extra || {}), items: [{ description: 'กระดาษ A4', qty: 10, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [] });

test('หน้างานจัดซื้อ: meta, รายการ, เปิดงาน, ราคาล่าสุด จากข้อมูลในเครื่อง', async () => {
  const { m, c, call } = await setup();
  try {
    assert.strictEqual((await call('apiProcMeta')).steps.length, 5);
    const l = await call('apiProcList', '', { meta: true });
    assert.ok(l.canCreate); assert.strictEqual(l.rows.length, 2); assert.ok(l.meta.rules.F04);
    const g = await call('apiProcGet', 'PR00001', { hist: true });
    assert.strictEqual(g.vendor.vendor_name, 'ร้านทดสอบ'); assert.ok(g.canEdit); assert.strictEqual(g.canVoid, false);
    assert.strictEqual(g.hist['N:โดรน'].price, 1000);
    await assert.rejects(call('apiProcGenerate', 'PR00001', 2), /ยังขาดข้อมูล|ดึงแม่แบบ|โฟลเดอร์เก็บเอกสาร/);
  } finally { c.shutdown(); await m.close(); }
});

test('ออนไลน์: สร้างงาน บันทึกซ้ำ ยืนยันขั้น 2 ได้เลขจากเซิร์ฟเวอร์', async () => {
  const { m, c, call } = await setup();
  try {
    const p1 = await call('apiProcSave', newJob());
    assert.strictEqual(p1.proc_id, 'PR00003'); assert.strictEqual(p1.rev, 1);
    const p2 = await call('apiProcSave', Object.assign(newJob({ proc_id: p1.proc_id, subject: 'ซื้อกระดาษ A4 สีขาว' }), { baseRev: p1.rev }));
    assert.strictEqual(p2.rev, 2);
    const miss = await call('apiProcConfirm', Object.assign(newJob({ proc_id: p1.proc_id }), { baseRev: 2 }), 2);
    assert.strictEqual(miss.confirmed, false); assert.ok(miss.missing.includes('วันที่รายงานขอซื้อ'));
    const ok = await call('apiProcConfirm', Object.assign(newJob({ proc_id: p1.proc_id, request_date: '2026-12-22' }), { baseRev: miss.proc.rev }), 2);
    assert.strictEqual(ok.confirmed, true); assert.strictEqual(ok.proc.proc_no, '19');
    assert.strictEqual((await call('apiProcGet', p1.proc_id, {})).proc.proc_no, '19', 'ฉบับในเครื่องได้เลขด้วย');
    await assert.rejects(call('apiProcSave', Object.assign(newJob({ proc_id: p1.proc_id }), { baseRev: 1 })), /ผู้ใช้อื่น/);
  } finally { c.shutdown(); await m.close(); }
});

test('ออฟไลน์: บันทึกงานใหม่และยืนยันขั้น → รอส่ง/รอออกเลข → ออนไลน์แล้วส่งเองและได้เลข', async () => {
  const { m, c, call } = await setup();
  try {
    m.st.offline = true;
    const p1 = await call('apiProcSave', newJob({ request_date: '2026-12-22' }));
    assert.match(p1.proc_id, /^L\d+$/); assert.strictEqual(c.state.pending, 1);
    const p2 = await call('apiProcSave', Object.assign(newJob({ proc_id: p1.proc_id, request_date: '2026-12-22', subject: 'แก้ตอนออฟไลน์' }), { baseRev: p1.rev }));
    assert.strictEqual(c.state.pending, 1, 'บันทึกซ้ำงานเดิมรวมเป็นรายการเดียว');
    const cf = await call('apiProcConfirm', Object.assign(newJob({ proc_id: p2.proc_id, request_date: '2026-12-22', subject: 'แก้ตอนออฟไลน์' }), { baseRev: p2.rev }), 2);
    assert.strictEqual(cf.confirmed, false); assert.ok(cf.queued); assert.match(cf.missing[0], /รอออกเลข/);
    assert.strictEqual(c.state.pending, 2);
    assert.ok((await call('apiProcList', '')).rows.some((r) => r.subject.startsWith('⏳ แก้ตอนออฟไลน์')));
    m.st.offline = false;
    await c.sync();
    assert.strictEqual(c.state.pending, 0); assert.strictEqual(c.state.outboxErrors.length, 0);
    const done = (await call('apiProcList', '')).rows.find((r) => r.subject === 'แก้ตอนออฟไลน์');
    assert.ok(done && done.proc_id === 'PR00003' && done.proc_no === '19' && done.status === 'requested', JSON.stringify(done));
    assert.ok(!(await call('apiProcList', '')).rows.some((r) => /^L\d+$/.test(r.proc_id)), 'ไม่มีรหัสชั่วคราวค้าง');
    assert.strictEqual((await call('apiProcGet', p1.proc_id, {})).proc.proc_id, 'PR00003', 'รหัสชั่วคราวยังเปิดงานได้');
    // หน้าจอที่ยังเปิดงานค้างไว้ (ถือรหัสชั่วคราวและรุ่นเดิม) บันทึกต่อได้ ไม่ชนกับรุ่นที่เครื่องนี้ส่งเอง
    const again = await call('apiProcSave', Object.assign(newJob({ proc_id: p1.proc_id, request_date: '2026-12-22', subject: 'แก้ไขต่อหลังส่งคิว' }), { baseRev: cf.proc.rev }));
    assert.strictEqual(again.proc_id, 'PR00003'); assert.strictEqual(m.st.procs.PR00003.proc.subject, 'แก้ไขต่อหลังส่งคิว');
    // แต่ถ้ามีคนอื่นแก้ไขต่อ ยังกันเขียนทับได้
    m.st.procs.PR00003.proc.rev += 3;
    await assert.rejects(call('apiProcSave', Object.assign(newJob({ proc_id: 'PR00003' }), { baseRev: again.rev })), /ผู้ใช้อื่น/);
  } finally { c.shutdown(); await m.close(); }
});

test('ส่งคิวไม่ได้ (มีคนแก้ก่อน) → แจ้งบนจอ แล้วทิ้งรายการได้', async () => {
  const { m, c, call } = await setup();
  try {
    m.st.offline = true;
    await call('apiProcSave', Object.assign(newJob({ proc_id: 'PR00002', subject: 'แก้ในเครื่อง' }), { baseRev: 1 }));
    m.st.offline = false;
    m.st.procs.PR00002.proc.rev = 5; // มีคนแก้บนเว็บระหว่างนั้น
    await c.sync();
    assert.strictEqual(c.state.outboxErrors.length, 1); assert.match(c.state.outboxErrors[0].error, /ผู้ใช้อื่น/);
    assert.strictEqual((await call('apiProcGet', 'PR00002', {})).proc.subject, 'แก้ในเครื่อง', 'ฉบับในเครื่องยังอยู่จนกว่าจะเลือกทิ้ง');
    await c.discardErrors();
    assert.strictEqual(c.state.outboxErrors.length, 0);
    assert.strictEqual((await call('apiProcGet', 'PR00002', {})).proc.subject, 'งานทดสอบ PR00002');
  } finally { c.shutdown(); await m.close(); }
});

test('ยกเลิกงาน: เฉพาะหัวหน้า/ผู้ดูแล', async () => {
  const { m, c, call } = await setup();
  try {
    await assert.rejects(call('apiProcVoid', 'PR00002', 'ทดสอบ'), /หัวหน้า/);
    m.st.users.officer1.roles = ['head'];
    await c.sync();
    const p = await call('apiProcVoid', 'PR00002', 'ทดสอบ');
    assert.strictEqual(p.status, 'void');
    assert.strictEqual((await call('apiProcGet', 'PR00002', {})).proc.status, 'void');
  } finally { c.shutdown(); await m.close(); }
});
