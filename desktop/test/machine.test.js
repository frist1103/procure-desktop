'use strict';
/** รุ่น 0.18: บัญชีที่เข้าได้เสมอ อัปเดตข้อมูล สร้างบัญชี หลายเครื่อง ร่าง สิทธิ์ออกเลข และส่งเอกสารขึ้น Drive (ข้อมูลสมมติทั้งหมด) */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createMock } = require('./mock-gateway'), { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'procure-18-'));
const JOB = (subject, id) => ({ proc: Object.assign({ subject, method: 'เฉพาะเจาะจง', request_date: '2026-12-24', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' }, id ? { proc_id: id } : {}), items: [{ description: 'กระดาษ A4', qty: 2, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [], cmte_flex: 1 });
const ROOT = { roles: ['admin', 'officer', 'head'], must_change: false, fails: 0, active: true };
async function web(opt) { const m = createMock(); m.v18(); m.st.fullExport = true; m.st.users = { admin1: Object.assign({ password: 'Pass12345', updated_at: '2026-12-20 08:00:00' }, ROOT), staff1: { password: 'Staff12345', roles: ['officer'], must_change: false, fails: 0, active: true, updated_at: '2026-12-20 08:00:00' } }; const url = await m.listen(); return { m, st: m.st, url }; }
async function pc(W, name, dir, opt) { const c = new Client(Object.assign({ dataDir: dir || tmp(), secretBox: box, allowLocal: true, docRoot: tmp() }, opt)); c.machine.kickMs = 1e6; c.machine.settle0 = 0; c.retryMs = 5; await c.start(); if (!c.settings.gatewayUrl) await c.saveSettings({ gatewayUrl: W.url, deviceName: name }); return c; }
const bg = async (...cs) => { for (const c of cs) { let p; do { p = c._bg; await p; } while (p !== c._bg); } };
const issue = async (c, s, id) => { const p = id ? { proc_id: id } : await c.procCall('apiProcSave', [JOB(s)]); const r = await c.procCall('apiProcConfirm', [JOB(s, p.proc_id), 2]); return r.proc; };
const sync = async (...cs) => { for (const c of cs) { c.machine._inAt = 0; await c.heartbeat(); await bg(c); } };
const done = async (W, ...cs) => { await bg(...cs); cs.forEach((c) => { try { c.shutdown(); } catch (e) { /* ปิดแล้ว */ } }); await W.m.close(); };
/** เครื่องพี่พัสดุเป็นเครื่องหลัก + เครื่องของผู้ดูแลที่ออกเลขได้ */
async function two() {
  const W = await web(); const a = await pc(W, 'เครื่องพัสดุ'); await a.login('admin1', 'Pass12345'); await bg(a); await a.migrateAll(); await bg(a); await a.logout(); await a.login('staff1', 'Staff12345'); await bg(a); await sync(a);
  const b = await pc(W, 'เครื่องผู้ดูแล'); await b.login('admin1', 'Pass12345'); await bg(b); W.st.devices[b.machine.id()].can = true; await sync(b); return { W, a, b };
}

test('บัญชีที่เข้าได้เสมอ: เข้าได้โดยไม่มีอินเทอร์เน็ต ผิดหลายครั้งให้รอ ไม่ล็อก ปิดจากเว็บไม่มีผล', async () => {
  const W = await web(); W.st.users['0990000001'] = Object.assign({ password: 'Always1234', updated_at: '2026-12-20 08:00:00' }, ROOT); W.st.kind['0990000001'] = 'always';
  let t = Date.parse('2026-12-25T09:00:00+07:00'); const c = await pc(W, 'โน้ตบุ๊ก', null, { now: () => new Date(t) });
  try {
    await c.login('staff1', 'Staff12345'); await bg(c); await c.logout(); W.st.offline = true;
    const s = await c.login('099-000 0001', 'Always1234'); await bg(c); assert.strictEqual(s.screen, 'main'); assert.deepStrictEqual(s.user.roles.includes('admin'), true); await c.logout();
    for (let i = 0; i < 4; i++) await assert.rejects(c.login('0990000001', 'wrong'), (e) => e.code === 'BAD_LOGIN');
    await assert.rejects(c.login('0990000001', 'wrong'), (e) => e.code === 'BAD_LOGIN'); await assert.rejects(c.login('0990000001', 'Always1234'), (e) => e.code === 'WAIT' && /5 วินาที/.test(e.message));
    for (let i = 0; i < 8; i++) { t += 61000; await assert.rejects(c.login('0990000001', 'wrong'), (e) => e.code === 'BAD_LOGIN'); }
    await assert.rejects(c.login('0990000001', 'Always1234'), (e) => e.code === 'WAIT' && /60 วินาที/.test(e.message)); t += 60000; await c.login('0990000001', 'Always1234'); await bg(c); await c.logout();
    W.st.offline = false; W.st.users['0990000001'].active = false; await c.updateData(); W.st.offline = true; await c.login('0990000001', 'Always1234'); await bg(c); await c.logout();
    // บัญชีทั่วไปยังล็อก 15 นาทีเหมือนเดิม
    for (let i = 0; i < 5; i++) await c.login('staff1', 'x').catch(() => {}); await assert.rejects(c.login('staff1', 'Staff12345'), (e) => e.code === 'LOCKED');
  } finally { await done(W, c); }
});

test('รหัสที่เปลี่ยนบนเว็บ: มีผลเมื่อเครื่องต่ออินเทอร์เน็ต รหัสเก่าจากเว็บไม่ทับรหัสที่ตั้งทีหลังในเครื่อง', async () => {
  const { W, a, b } = await two();
  try {
    await b.logout(); W.st.offline = true; W.st.users.admin1.password = 'NewWeb1234'; W.st.users.admin1.pw_at = W.st.users.admin1.updated_at = '2026-12-26 08:00:00';
    await b.login('admin1', 'Pass12345'); await bg(b); await b.logout(); // ไม่มีเน็ต: รหัสเดิมยังใช้ได้
    await assert.rejects(b.login('admin1', 'NewWeb1234'), (e) => e.code === 'BAD_LOGIN'); W.st.offline = false;
    const s = await b.login('admin1', 'NewWeb1234'); assert.strictEqual(s.screen, 'main', 'มีเน็ต: รหัสใหม่ใช้ได้ทันที'); await bg(b); await b.logout(); await assert.rejects(b.login('admin1', 'Pass12345'), (e) => e.code === 'BAD_LOGIN');
    // เครื่องหลัก: เปลี่ยนรหัสในเครื่องแล้วดึงข้อมูลจากเว็บซ้ำ รหัสใหม่ในเครื่องต้องอยู่
    await a.changePassword('Staff12345', 'LocalNew99'); await a.machine.update(); await a.logout(); await a.login('staff1', 'LocalNew99'); await bg(a);
    await a.logout(); await a.login('admin1', 'NewWeb1234'); assert.strictEqual(a.getState().screen, 'main', 'เครื่องหลักรับรหัสใหม่จากเว็บ');
  } finally { await done(W, a, b); }
});

test('เครื่องใหม่: ต้องต่ออินเทอร์เน็ตครั้งแรก · อัปเดตข้อมูลด้วยบัญชีที่กรอก · จากนั้นเข้าใช้และดูข้อมูลได้โดยไม่มีอินเทอร์เน็ต', async () => {
  const W = await web(); const c = await pc(W, 'เครื่องใหม่');
  try {
    W.st.offline = true; await assert.rejects(c.login('staff1', 'Staff12345'), (e) => e.code === 'FIRST_ONLINE'); W.st.offline = false;
    await assert.rejects(c.updateData(), (e) => e.code === 'NOT_ENROLLED'); assert.ok(!W.st.log.includes('device:account_new'));
    const r = await c.updateData('staff1', 'Staff12345'); assert.strictEqual(r.users, 2); assert.ok(c.getState().machine.updatedAt);
    W.st.offline = true; await c.login('admin1', 'Pass12345'); await bg(c); assert.strictEqual(c.getState().screen, 'main'); assert.ok(c.getRef().ref, 'มีข้อมูลอ้างอิงให้กรอกงาน');
    const p = await c.procCall('apiProcSave', [JOB('งานแรกตอนไม่มีเน็ต')]); assert.ok(/^L\d+$/.test(p.proc_id)); assert.strictEqual(c.getState().machine.drafts.wait, 1);
    c.shutdown(); const c2 = await pc(W, '', c.dataDir); assert.strictEqual(c2.getState().screen, 'main', 'เปิดใหม่ยังอยู่ในระบบ'); assert.ok(c2.getProc(p.proc_id)); c2.shutdown();
  } finally { await done(W); }
});

test('สร้างบัญชีจากหน้าเข้าสู่ระบบโดยไม่มีอินเทอร์เน็ต: ได้สิทธิ์เจ้าหน้าที่ ส่งขึ้นเว็บทีหลัง ชื่อซ้ำไม่ทับกัน', async () => {
  const { W, a, b } = await two();
  try {
    await b.logout(); W.st.offline = true;
    for (const [o, code] of [[{ username: 'a b', display_name: 'x', password: '12345678' }, 'BAD_NAME'], [{ username: 'staff1', display_name: 'x', password: '12345678' }, 'TAKEN'], [{ username: 'somchai', display_name: '', password: '12345678' }, 'EMPTY'], [{ username: 'somchai', display_name: 'ก', password: '1234' }, 'WEAK_PASSWORD']]) await assert.rejects(b.accountNew(o), (e) => e.code === code);
    await b.accountNew({ username: 'Somchai', display_name: 'สมชาย เครื่องสอง', password: 'Second1234', roles: 'admin' }); await bg(b); const s = await b.login('somchai', 'Second1234'); await bg(b); assert.deepStrictEqual(s.user.roles, ['officer'], 'ไม่ใช่ผู้ดูแล');
    const d = await b.procCall('apiProcSave', [JOB('ร่างของสมชาย')]);
    await a.logout(); await a.accountNew({ username: 'somchai', display_name: 'สมชาย เครื่องหลัก', password: 'First12345' }); await bg(a); await a.login('somchai', 'First12345'); await bg(a);
    W.st.offline = false; await sync(a); assert.strictEqual(W.st.users.somchai.display_name, 'สมชาย เครื่องหลัก'); assert.deepStrictEqual(W.st.users.somchai.roles, ['officer']);
    await sync(b); assert.strictEqual(b.getState().machine.rename, 'somchai-2', 'บอกให้เลือกชื่อใหม่'); assert.strictEqual(W.st.users.somchai.display_name, 'สมชาย เครื่องหลัก', 'บัญชีเดิมไม่ถูกทับ');
    await b.accountRename('somchai-2'); await bg(b); assert.ok(b.getProc(d.proc_id), 'งานร่างตามไปกับชื่อใหม่'); assert.strictEqual(W.st.users['somchai-2'].display_name, 'สมชาย เครื่องสอง');
    await sync(b, a); await b.logout(); await b.login('somchai-2', 'Second1234'); await bg(b); await b.logout(); await b.login('somchai', 'First12345'); await bg(b); // บัญชีของอีกคนมาถึงเครื่องนี้แล้ว
    // ผู้ดูแลปิดบัญชีบนเว็บ
    await b.logout(); W.st.users['somchai-2'].active = false; await b.updateData(); W.st.offline = true; await assert.rejects(b.login('somchai-2', 'Second1234'), (e) => e.code === 'BAD_LOGIN');
  } finally { await done(W, a, b); }
});

test('งานร่างจากโน้ตบุ๊ก: ออกเลขไม่ได้ ส่งถึงเครื่องหลักครั้งเดียว แก้แล้วส่งซ้ำได้ กลายเป็นงานจริงทั้งสองเครื่อง', async () => {
  const { W, a, b } = await two();
  try {
    W.st.offline = true; const p = await b.procCall('apiProcSave', [JOB('งานทำที่บ้าน')]); await assert.rejects(b.procCall('apiProcConfirm', [JOB('งานทำที่บ้าน', p.proc_id), 2]), (e) => e.code === 'NOT_MAIN_PC');
    await assert.rejects(b.procCall('apiProcSave', [JOB('แก้งานเครื่องหลัก', 'PR00001')]), (e) => e.code === 'NOT_MAIN_PC'); assert.strictEqual((await b.procCall('apiProcGet', ['PR00001', {}])).canEdit, false);
    W.st.offline = false; await sync(b); assert.strictEqual(Object.values(W.st.drafts).length, 1); assert.ok(!Object.values(W.st.drafts)[0].payload.proc.proc_id);
    W.st.dropTake = true; const n0 = a.main.rows('Procurement').length; await sync(a); await sync(a); assert.strictEqual(a.main.rows('Procurement').length, n0 + 1, 'เน็ตหลุดก่อนตอบรับ ไม่สร้างซ้ำ'); const j = a.main.rows('Procurement').find((x) => x.subject === 'งานทำที่บ้าน'); assert.strictEqual(j.proc_no, ''); assert.strictEqual(j.updated_by, 'app:admin1', 'ประวัติบอกว่าใครกรอก');
    assert.strictEqual(Object.values(W.st.drafts)[0].state, 'taken'); await sync(a, b); assert.ok(b.getProc(j.proc_id), 'โน้ตบุ๊กเห็นงานจริง'); assert.strictEqual(b.getProc(p.proc_id), null, 'ไม่มีร่างค้างซ้ำกับงานจริง'); assert.strictEqual((await b.procCall('apiProcGet', [p.proc_id, {}])).proc.proc_id, j.proc_id, 'หน้าจอที่เปิดค้างไว้ตามไปงานจริง');
    // แก้ระหว่างที่เครื่องหลักยังไม่รับ
    const q = await b.procCall('apiProcSave', [JOB('ร่างสอง')]); await sync(b); await b.procCall('apiProcSave', [JOB('ร่างสอง แก้แล้ว', q.proc_id)]); await sync(b); await sync(a); assert.ok(a.main.rows('Procurement').some((x) => x.subject === 'ร่างสอง แก้แล้ว')); assert.ok(!a.main.rows('Procurement').some((x) => x.subject === 'ร่างสอง'));
    // ส่งกลับให้แก้ และยกเลิกร่าง
    const r = await b.procCall('apiProcSave', [JOB('ร่างสาม')]); await sync(b); const did = b.machine.drafts()[r.proc_id].draft_id; W.st.drafts[did].state = 'returned'; W.st.drafts[did].reply = 'ขอใบเสนอราคา'; await sync(b); assert.strictEqual((await b.procCall('apiProcGet', [r.proc_id, {}])).draft.state, 'returned'); await b.procCall('apiProcVoid', [r.proc_id, 'ไม่ใช้']); assert.strictEqual(b.getProc(r.proc_id), null);
  } finally { await done(W, a, b); }
});

test('รับสิทธิ์ออกเลขแล้วคืน: เจ้าหน้าที่คืนและรับเองได้ เลขต่อกัน ไม่ซ้ำ และมีเครื่องเดียวที่ออกได้ทุกขณะ', async () => {
  const { W, a, b } = await two(); const nos = [];
  const cant = (c) => assert.rejects(issue(c, 'ต้องไม่ได้เลข'), (e) => /NOT_MAIN_PC|READ_ONLY/.test(e.code));
  try {
    nos.push((await issue(a, 'งานที่หนึ่ง')).proc_no); await cant(b); const d = (await b.procCall('apiProcSave', [JOB('ร่างก่อนรับสิทธิ์')])).proc_id;
    await b.machine.ask('ช่วยแก้งาน'); await sync(a); assert.strictEqual(a.getState().ask.name, 'เครื่องผู้ดูแล'); await a.machine.decline('ยังทำอยู่'); await b.machine.poll(); assert.match(b.getState().info, /ยังไม่ส่ง.*ยังทำอยู่/); assert.strictEqual(b.getState().machine.asked, 0);
    await b.machine.ask(''); await sync(a); await a.procCall('apiProcSave', [JOB('บันทึกก่อนส่ง')]); await a.handoverRelease(a.getState().ask.device_id); await bg(a);
    assert.strictEqual(a.isLocal(), false); assert.strictEqual(a.getState().screen, 'main', 'เครื่องเดิมใช้งานต่อได้ทันที'); await cant(a);
    await b.machine.poll(); await bg(b); assert.strictEqual(b.isLocal(), true); assert.strictEqual(W.st.claimed.device, b.machine.id()); nos.push((await issue(b, 'งานที่สอง')).proc_no); await cant(a); await sync(b); assert.ok(b.main.rows('Procurement').some((x) => x.subject === 'ร่างก่อนรับสิทธิ์')); assert.strictEqual(b.getProc(d), null);
    assert.strictEqual(b.machine.back().device_id, a.machine.id()); const e = (await a.procCall('apiProcSave', [JOB('ร่างของพี่พัสดุ')])).proc_id; await sync(a); await sync(b); await b.handoverRelease(b.machine.back().device_id); await bg(b); await cant(b);
    await sync(a); assert.strictEqual(a.isLocal(), true, 'คืนแล้วรับต่อเองโดยไม่ต้องใช้บัญชีผู้ดูแล'); nos.push((await issue(a, 'งานที่สาม')).proc_no); await sync(a); assert.strictEqual(a.getProc(e), null); assert.ok(a.main.rows('Procurement').some((x) => x.subject === 'ร่างของพี่พัสดุ'));
    assert.deepStrictEqual(nos.map(Number), [19, 20, 21]); const all = a.main.rows('Procurement').filter((x) => x.proc_no).map((x) => x.proc_no); assert.strictEqual(new Set(all).size, all.length);
    a.shutdown(); const a2 = await pc(W, '', a.dataDir); assert.strictEqual(a2.isLocal(), true); a2.shutdown();
  } finally { await done(W, b); }
});

test('เครื่องหลักไม่มีอินเทอร์เน็ต: ขอสิทธิ์ได้แต่ไม่ได้รับ เครื่องหลักออกเลขต่อได้', async () => {
  const { W, a, b } = await two(); try {
    await b.machine.ask(''); const f = a.fetch; a.fetch = async () => { throw new Error('ไม่มีเน็ต'); }; a.gw = null; a.remote.gw = null; a.remote.o.fetch = a.fetch; assert.strictEqual((await issue(a, 'ออกเลขออฟไลน์')).proc_no, '19');
    for (let i = 0; i < 3; i++) await b.machine.poll(); assert.strictEqual(b.isLocal(), false); await assert.rejects(b.migrateAll(), (e) => e.code === 'CLAIMED'); await assert.rejects(issue(b, 'x'), (e) => e.code === 'NOT_MAIN_PC');
    a.fetch = f; a.remote.o.fetch = f; a.remote.gw = null; await sync(a); await a.handoverRelease(b.machine.id()); await b.machine.poll(); await bg(b); assert.strictEqual((await issue(b, 'ต่อจากออฟไลน์')).proc_no, '20');
  } finally { await done(W, a, b); }
});

test('เครื่องหลักเสีย: ผู้ดูแลกรอกเลขจริง เครื่องใหม่ออกต่อ · เครื่องเดิมที่ยังเปิดได้หยุดเมื่อต่อเน็ต ส่งงานค้างมาพร้อมเลขเดิม และแจ้งเลขชน', async () => {
  const { W, a, b } = await two(); try {
    await issue(a, 'ส่งแล้ว'); await sync(a); const off = async () => { throw new Error('ไม่มีเน็ต'); }, f = a.fetch; a.remote.o.fetch = off; a.remote.gw = null;
    await issue(a, 'ค้างที่เครื่องเดิม หนึ่ง'); await issue(a, 'ค้างที่เครื่องเดิม สอง'); // 20 21 ยังไม่ถึงเว็บ
    await b.logout(); await b.login('staff1', 'Staff12345'); await bg(b); await assert.rejects(b.machine.brokenInfo('staff1', 'Staff12345'), (e) => e.code === 'FORBIDDEN');
    const i = await b.machine.brokenInfo('admin1', 'Pass12345'), P = i.series.find((x) => x.key === 'PROC'); assert.strictEqual(P.last_no, 19); assert.strictEqual(i.holder.name, 'เครื่องพัสดุ');
    const nums = (n) => i.series.map((x) => ({ key: x.key, year: x.year, web: x.last_no, last_no: x.key === 'PROC' ? n : x.last_no })); await assert.rejects(b.machine.replaceBroken(nums(18)), (e) => e.code === 'BAD_NO');
    await b.machine.replaceBroken(nums(20)); await bg(b); assert.strictEqual(b.isLocal(), true); // กรอกตามทะเบียน 20 (ลืม 21)
    assert.strictEqual((await issue(b, 'งานใหม่เครื่องใหม่')).proc_no, '21'); await sync(b); const log = b.main.rows('NumberLog').find((x) => Number(x.no) === 20 && x.series_key === 'PROC'); assert.match(log.note, /ยืนยันโดย admin1/);
    a.remote.o.fetch = f; a.remote.gw = null; await sync(a); await sync(a); assert.strictEqual(a.isLocal(), false); await assert.rejects(issue(a, 'x'), (e) => e.code === 'NOT_MAIN_PC'); const L = a.getState().machine.late; assert.strictEqual(L.sent.length, 2); assert.deepStrictEqual(L.clash.map((x) => x.text), ['เลขที่ 21/2570']);
    await sync(b); const q = (await b.procCall('apiMachine', ['late'])).list; assert.strictEqual(q.length, 2); assert.ok(!b.main.rows('Procurement').some((x) => /ค้างที่เครื่องเดิม/.test(x.subject)), 'รอคนตรวจ ไม่รับเอง'); const one = q.find((x) => /หนึ่ง/.test(x.title)), tw = q.find((x) => /สอง/.test(x.title)); assert.strictEqual(one.nos[0].used, ''); assert.strictEqual(tw.nos[0].used, 'งานใหม่เครื่องใหม่');
    const r1 = await b.procCall('apiMachine', ['late_take', { id: one.draft_id }]), r2 = await b.procCall('apiMachine', ['late_take', { id: tw.draft_id }]); assert.strictEqual(b.getProc(r1.proc_id).proc.proc_no, '20', 'ได้เลขเดิม'); assert.strictEqual(b.getProc(r2.proc_id).proc.proc_no, '', 'เลขชน: เข้าเป็นร่าง ไม่ใช้เลขซ้ำ');
    assert.strictEqual((await issue(b, 'ถัดไป')).proc_no, '22'); const all = b.main.rows('Procurement').filter((x) => x.proc_no).map((x) => x.proc_no); assert.strictEqual(new Set(all).size, all.length);
  } finally { await done(W, a, b); }
});

test('คัดลอกข้อมูลไปเครื่องอื่น หรือเปิดจากสำเนาเก่า: ไม่ออกเลขซ้ำ', async () => {
  const W = await web(); const a = await pc(W, 'เครื่องพัสดุ', null, { machineId: 'WIN-1' }); let c; try {
    await a.login('admin1', 'Pass12345'); await bg(a); await a.migrateAll(); await bg(a); const old = fs.readFileSync(a.main.save() || true ? a.main.file : a.main.file); assert.strictEqual((await issue(a, 'หนึ่ง')).proc_no, '19'); a.shutdown();
    const copy = tmp(); fs.cpSync(a.dataDir, copy, { recursive: true }); c = await pc(W, 'เครื่องคัดลอก', copy, { machineId: 'WIN-2' }); assert.strictEqual(c.isLocal(), false, 'เครื่องที่ได้จากการคัดลอกออกเลขไม่ได้'); assert.notStrictEqual(c.machine.id(), W.st.claimed.device);
    fs.writeFileSync(a.main ? a.main.file : path.join(a.dataDir, 'main', 'main.sqlite'), old); const a2 = await pc(W, '', a.dataDir, { machineId: 'WIN-1' }); assert.strictEqual(a2.isLocal(), true); assert.strictEqual((await issue(a2, 'หลังเปิดสำเนาเก่า')).proc_no, '20', 'ไม่ใช้เลข 19 ซ้ำ'); await bg(a2); a2.shutdown();
  } finally { await done(W, c); }
});

test('เอกสารที่ออกแล้วส่งขึ้น Drive เอง: ไม่ส่งซ้ำ ไฟล์ที่แก้ส่งใหม่ ไม่มีเน็ตรอไว้', async () => {
  const { W, a, b } = await two(); try {
    const dir = path.join(a.docs.root(), 'งาน'); fs.mkdirSync(dir, { recursive: true }); const w = path.join(dir, 'F01.docx'), p = path.join(dir, 'F01.pdf'); fs.writeFileSync(w, 'word'); fs.writeFileSync(p, 'pdf'); const j = await a.procCall('apiProcSave', [JOB('งานมีเอกสาร')]);
    a.store.set('docs_local', { [j.proc_id]: { _folder: dir, F01: { path: w, pdf_url: require('url').pathToFileURL(p).href }, SHOP: { path: w } } }); W.st.offline = true; await a.machine.uploads(); assert.strictEqual(W.st.files.length, 0); W.st.offline = false;
    await sync(a); await a.machine.uploads(); assert.deepStrictEqual(W.st.files.map((x) => x.form_key + x.ext).sort(), ['F01docx', 'F01pdf']); await sync(a); assert.strictEqual(W.st.files.length, 2); fs.writeFileSync(w, 'word แก้แล้ว'); await bg(a); await a.machine.uploads(); await a.machine.uploads(); assert.strictEqual(W.st.files.length, 3); assert.strictEqual(W.st.files[2].proc_id, j.proc_id); assert.ok(a.getState().machine.ups.last);
  } finally { await done(W, a, b); }
});

test('เครื่องที่ไม่ใช่เครื่องหลัก: ดูบัญชีวัสดุ ทะเบียนพัสดุ และฐานข้อมูลได้ บันทึกไม่ได้ · แจ้งเครื่องอื่นนับเป็นเครื่อง ไม่นับเครื่องนี้', async () => {
  const { W, a, b } = await two(); try {
    await a.procCall('apiStock', ['start', { start_date: '2026-10-01' }]).catch(() => {}); await sync(a); await b.updateData(); assert.ok(b.getState().machine.view.at);
    const r = await b.procCall('apiStock', ['all']); assert.ok(r); assert.ok(!r.canWrite); await assert.rejects(b.procCall('apiStock', ['item', {}]), (e) => e.code === 'NOT_MAIN_PC'); await assert.rejects(b.procCall('apiItemSave', [{}]), (e) => e.code === 'NOT_MAIN_PC'); assert.ok((await b.procCall('apiItemAll', [])));
    assert.ok((await b.viewCall('db', { op: 'tables', args: [{}] }))); await assert.rejects(b.viewCall('db', { op: 'edit', args: [{}] }), (e) => e.code === 'NOT_MAIN_PC');
    W.st.others = ['เครื่องผู้ดูแล', 'เครื่องผู้ดูแล', 'LAPTOP-1', 'LAPTOP-1', 'laptop-1'].map((device_name) => ({ device_name })); await b.sync(); assert.deepStrictEqual(b.getState().others, ['LAPTOP-1']); assert.strictEqual(b.getState().warning, '');
    // เครื่องหลักที่คืนสิทธิ์แล้วก็ยังเห็น
    await b.machine.ask(''); await sync(a); await a.handoverRelease(b.machine.id()); await bg(a); assert.ok((await a.procCall('apiStock', ['all'])));
  } finally { await done(W, a, b); }
});

test('เปลี่ยนเครื่องหลักบนอินเทอร์เน็ตที่ขาดทุกจังหวะ: กดซ้ำได้ จบที่มีเครื่องหลักเครื่องเดียว เลขต่อกัน งานครบ', async () => {
  const { W, a, b } = await two(); const nos = []; try {
    const n0 = a.main.rows('Procurement').length; nos.push((await issue(a, 'ก่อนย้าย')).proc_no);
    for (const f of ['push-before', 'push-after', 'release-after', 'release-error', 'claim-before', 'claim-after', 'claim-after3']) { // ไป-กลับ โดยขาดคนละจังหวะ
      const [x, y] = a.isLocal() ? [a, b] : [b, a]; await x.procCall('apiProcSave', [JOB('แก้ก่อนส่ง ' + f)]);
      await y.machine.ask(''); await sync(x); await x.procCall('apiProcSave', [JOB('แก้อีก ' + f)]); if (f === 'push-before') W.st.failPush = 'before'; if (f === 'push-after') W.st.failPush = 'after'; if (f === 'release-after') W.st.dropAfterRelease = true; W.st.errAfterRelease = f === 'release-error';
      let ok = false; try { await x.handoverRelease(y.machine.id()); ok = true; } catch (e) { assert.ok(/กด|เอง/.test(e.message), 'บอกขั้นถัดไป: ' + e.message); } if (!ok) { if (x.isLocal() && !x.main.meta('releasing', null)) { assert.ok((await issue(x, 'ยังออกเลขได้ ' + f)).proc_no); nos.push(x.main.rows('Procurement').slice(-1)[0].proc_no); } await x.handoverRelease(y.machine.id()); } await bg(x); assert.strictEqual(x.isLocal(), false, f);
      if (f === 'claim-before') W.st.failClaim = 'before'; if (/claim-after/.test(f)) W.st.failClaim = 'after'; if (f === 'claim-after3') { const off = y.fetch; let k = 0; y.gw.fetch = async (u, o) => { if (/"claim":true/.test(o.body) && k++ < 3) { await fetch(u, o); throw new Error('ขาด'); } return fetch(u, o); }; await assert.rejects(y.machine.poll(), (e) => /ลองอีกครั้ง/.test(e.message)); assert.ok(y.getState().machine.taking); y.gw.fetch = off || fetch; }
      await sync(y); await bg(y); assert.strictEqual(y.isLocal(), true, f + ' รับต่อได้เอง'); assert.strictEqual(W.st.claimed.device, y.machine.id()); await assert.rejects(issue(x, 'x'), (e) => e.code === 'NOT_MAIN_PC'); nos.push((await issue(y, 'หลังย้าย ' + f)).proc_no); await sync(y); const S = (c) => c.main.rows('Procurement').map((r) => r.subject + (r.proc_no ? '#' + r.proc_no : '')), sx = S(x), sy = S(y); assert.deepStrictEqual(sx.filter((q) => !sy.includes(q)), [], f + ' งานครบ'); if (process.env.DBG) console.log(f, sy.filter((q) => !sx.includes(q)));
    }
    assert.deepStrictEqual(nos.map(Number), nos.map((_x, i) => 19 + i), 'เลขต่อกันทุกเลข'); assert.ok(a.main.rows('Procurement').length > n0 + 12);
    // เครื่องที่ขอไว้ไม่มารับ: เครื่องเดิมเอากลับได้
    const x = a.isLocal() ? a : b, y = x === a ? b : a; await x.handoverRelease(y.machine.id()); await bg(x); await x.machine.take(); await bg(x); assert.strictEqual(x.isLocal(), true);
    // เครื่องหลักเสีย เน็ตขาดหลังเว็บให้สิทธิ์แล้ว: กดลองอีกครั้งไม่ปลดซ้ำ
    const i = await y.machine.brokenInfo('admin1', 'Pass12345'), N = i.series.map((s) => ({ key: s.key, year: s.year, web: s.last_no, last_no: s.last_no })); const g = y.machine._adm.g, real = g.fetch; let k = 0; g.fetch = async (u, o) => { const r = await fetch(u, o); if (/"claim":true/.test(o.body) && k++ < 3) throw new Error('ขาด'); return r; };
    await assert.rejects(y.machine.replaceBroken(N), (e) => /ลองอีกครั้ง/.test(e.message)); g.fetch = real; assert.strictEqual(W.st.claimed.device, y.machine.id()); await y.machine.replaceBroken(N); await bg(y); assert.strictEqual(y.isLocal(), true); assert.strictEqual(W.st.forces, 1); await sync(x); assert.strictEqual(x.isLocal(), false);
  } finally { await done(W, a, b); }
});
