'use strict';
/** รุ่น 0.12: เครื่องเป็นเครื่องหลัก ทำงานประจำทั้งหมดในเครื่อง ไม่มีอินเทอร์เน็ตก็ใช้ได้ ส่งขึ้นเว็บเบื้องหลัง */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');

const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'procure-l12-'));
function clock(startIso) { let t = Date.parse(startIso); const f = () => new Date(t); f.add = (ms) => { t += ms; }; return f; }

const FULL = { proc: { subject: 'ซื้อกระดาษ', method: 'เฉพาะเจาะจง', request_date: '2026-12-23', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' },
  items: [{ description: 'กระดาษ A4', qty: 2, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [] };

async function migrated(opt) {
  opt = opt || {};
  const m = createMock();
  m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true };
  m.st.users.officer2 = { password: 'Office999', must_change: false, roles: ['officer'], fails: 0, active: true };
  const url = await m.listen(); const dir = opt.dir || tmp(); const now = clock('2026-12-23T09:00:00+07:00');
  const c = new Client({ dataDir: dir, secretBox: box, allowLocal: true, now });
  await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login('admin1', 'Pass12345');
  if (opt.beforeMigrate) await opt.beforeMigrate(c, m);
  const r = await c.migrateAll();
  return { m, c, dir, now, url, r };
}
const offline = (m) => { m.st.offline = true; };
const calls = (m) => m.st.log.length;

test('ย้ายข้อมูลแบบพาทำครั้งเดียว: งานที่รอส่งถูกส่งก่อน แล้วเครื่องเป็นเครื่องหลัก ใช้ต่อได้ไม่ต้องเข้าสู่ระบบใหม่', async () => {
  const { m, c, r } = await migrated({
    beforeMigrate: async (c, m) => {
      assert.strictEqual(c.getState().migrateOffer, true, 'ผู้ดูแลเห็นข้อเสนอให้ย้ายข้อมูล');
      offline(m);
      await c.procCall('apiProcSave', [{ proc: { subject: 'งานตอนอินเทอร์เน็ตขัดข้อง' }, items: [], specs: [], committees: [], quotes: [] }]);
      assert.strictEqual(c.proc.pendingIds().size, 1);
      m.st.offline = false;
    }
  });
  try {
    assert.ok(r.verify.ok);
    assert.ok(Object.values(m.st.procs).some((d) => d.proc.subject === 'งานตอนอินเทอร์เน็ตขัดข้อง'), 'งานที่รอส่งขึ้นเว็บก่อนย้าย ไม่หาย');
    assert.ok(m.st.claimed && m.st.claimed.device, 'เว็บรู้ว่าเครื่องนี้เป็นเครื่องหลัก');
    const s = c.getState();
    assert.strictEqual(s.mode, 'local');
    assert.strictEqual(s.screen, 'main');
    assert.strictEqual(s.user.username, 'admin1');
    assert.strictEqual(s.needRecoveryCode, true, 'ชวนสร้างรหัสกู้คืน');
    assert.ok(c.listProcs().some((p) => p.subject === 'งานตอนอินเทอร์เน็ตขัดข้อง'));
    await assert.rejects(c.migrateAll(), (e) => e.code === 'ALREADY', 'ย้ายทับซ้ำไม่ได้ (ข้อมูลในเครื่องใหม่กว่า)');
  } finally { c.shutdown(); m.close(); }
});

test('ไม่มีอินเทอร์เน็ต: บันทึก ยืนยันขั้น ออกเลขต่อจากเดิม ยกเลิก ประวัติ ผู้ขาย หน่วยงาน ยี่ห้อ ไม่เรียกเว็บเลย', async () => {
  const { m, c } = await migrated();
  try {
    offline(m);
    const before = calls(m);
    const saved = await c.procCall('apiProcSave', [FULL]);
    assert.ok(/^PR\d+$/.test(saved.proc_id));
    const res = await c.procCall('apiProcConfirm', [Object.assign({}, FULL, { proc: Object.assign({ proc_id: saved.proc_id }, FULL.proc), baseRev: saved.rev }), 2]);
    assert.strictEqual(res.confirmed, true, JSON.stringify(res.missing));
    assert.strictEqual(res.proc.proc_no, '19', 'ต่อจากเลขล่าสุดของเว็บ (18)');
    const res2 = await c.procCall('apiProcConfirm', [Object.assign({}, FULL, { proc: Object.assign({}, FULL.proc, { subject: 'งานที่สอง' }) }), 2]);
    assert.strictEqual(res2.proc.proc_no, '20');
    const v = await c.procCall('apiProcVoid', [res2.proc.proc_id, 'ทดสอบยกเลิก']);
    assert.strictEqual(v.status, 'void');
    const res3 = await c.procCall('apiProcConfirm', [Object.assign({}, FULL, { proc: Object.assign({}, FULL.proc, { subject: 'งานที่สาม' }) }), 2]);
    assert.strictEqual(res3.proc.proc_no, '21', 'เลขที่ยกเลิกไม่นำกลับมาใช้');
    const log = await c.procCall('apiProcLog', [saved.proc_id]);
    assert.ok(log.length >= 2 && log.some((l) => /ยืนยัน/.test(l.action)));
    const got = await c.procCall('apiProcGet', [saved.proc_id, {}]);
    assert.ok(got.log.length >= 2, 'ประวัติมากับงานเลย ไม่ต้องรอ');
    const vend = await c.procCall('apiProcSaveVendor', [{ vendor_name: 'ร้านใหม่ในเครื่อง' }]);
    assert.ok(vend.vendor_id);
    assert.ok(JSON.stringify(c.getRef().ref).includes('ร้านใหม่ในเครื่อง'), 'รายการเลือกผู้ขายเห็นทันที');
    const dept = await c.procCall('apiProcAddDepartment', [{ dept_name: 'งานใหม่ในเครื่อง' }]);
    assert.ok(dept.dept_id);
    const b = await c.procCall('apiBrandSave', [{ item_name: 'กระดาษ A4', brand: 'ยี่ห้อสมมติ', price: 120 }]);
    assert.strictEqual(b.result, 'new');
    const w = await c.procCall('apiWishSave', [{ item_name: 'ปากกา', qty: 3, brand: 'ยี่ห้อ', project_name: 'โครงการสมมติ' }]);
    assert.ok(w.wish_id);
    const all = await c.procCall('apiBrandAll', []);
    assert.strictEqual(all.brands.length, 1); assert.strictEqual(all.canWrite, true);
    await c.sync();
    assert.strictEqual(calls(m), before, 'ไม่มีคำขอไปเว็บระหว่างทำงาน');
    const s = c.getState();
    assert.strictEqual(s.online, null, 'ไม่มีสถานะออฟไลน์ให้เห็น');
    assert.strictEqual(s.error, '');
    assert.ok(s.savedAt && s.lastBackup, 'มีเวลาบันทึกและสำรองล่าสุด');
    assert.ok(s.pushWaiting > 0, 'ค้างส่งขึ้นเว็บไว้');
  } finally { c.shutdown(); m.close(); }
});

test('ปิดแล้วเปิดโปรแกรมตอนไม่มีอินเทอร์เน็ต · ออกแล้วเข้าสู่ระบบใหม่ · เปลี่ยนรหัส · ลืมรหัสใช้รหัสกู้คืน', async () => {
  const { m, c, dir, url, now } = await migrated();
  try {
    offline(m);
    const saved = await c.procCall('apiProcSave', [FULL]);
    const code = (await c.recoveryCodeNew()).code;
    assert.ok(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/.test(code));
    assert.strictEqual(c.getState().needRecoveryCode, false);
    c.shutdown();
    const c2 = new Client({ dataDir: dir, secretBox: box, allowLocal: true, now });
    const t0 = Date.now();
    await c2.start();
    const ms = Date.now() - t0;
    assert.strictEqual(c2.getState().screen, 'main', 'เปิดมาใช้งานได้');
    assert.ok(c2.listProcs().some((p) => p.proc_id === saved.proc_id));
    assert.ok(ms < 5000, 'เปิดโปรแกรมไม่รออินเทอร์เน็ต (' + ms + ' ms)');
    await c2.logout();
    await assert.rejects(c2.login('admin1', 'ผิดรหัส99'), (e) => e.code === 'BAD_LOGIN');
    await c2.login('admin1', 'Pass12345');
    assert.strictEqual(c2.getState().screen, 'main');
    await c2.changePassword('Pass12345', 'NewPass777');
    await c2.logout();
    await assert.rejects(c2.login('admin1', 'Pass12345'), (e) => e.code === 'BAD_LOGIN');
    const r = await c2.recoverPassword('admin1', code.toLowerCase(), 'Forgot8888');
    assert.strictEqual(r.screen, 'main');
    assert.ok(r.recovery_code && r.recovery_code !== code, 'ได้รหัสกู้คืนชุดใหม่');
    await c2.logout();
    await assert.rejects(c2.recoverPassword('admin1', code, 'Again9999'), (e) => e.code === 'BAD_LOGIN', 'รหัสกู้คืนใช้ได้ครั้งเดียว');
    await c2.login('admin1', 'Forgot8888');
    await c2.logout();
    await c2.login('officer2', 'Office999');
    assert.deepStrictEqual(c2.getState().user.roles, ['officer']);
    assert.strictEqual(url.length > 0, true);
    c2.shutdown();
  } finally { m.close(); }
});

test('ส่งขึ้นเว็บเบื้องหลัง: เชื่อมต่ออินเทอร์เน็ตแล้วส่งเอง รับของจากเว็บ (ครูแจ้งความต้องการ บัญชีใหม่ บทบาท) และเตือนเมื่อส่งไม่ได้นาน', async () => {
  const { m, c, now } = await migrated();
  try {
    offline(m);
    const saved = await c.procCall('apiProcSave', [FULL]);
    const r0 = await c.remote.tick();
    assert.strictEqual(r0, false, 'ไม่มีอินเทอร์เน็ต: รอบหน้าค่อยส่ง');
    assert.strictEqual(c.getState().error, '', 'ไม่ขึ้นข้อผิดพลาดบนหน้าจอ');
    m.st.offline = false;
    m.st.wishes = [{ wish_id: 'W00009', item_name: 'ไม้บรรทัด', qty: 5, brand: 'ยี่ห้อครู', state: 'open', created_by: 'teacher@example.com', updated_at: '2026-12-23 10:00:00' }];
    m.st.users.newbie = { password: 'Newbie123', must_change: true, roles: ['officer'], fails: 0, active: true };
    m.st.users.officer2.roles = ['officer', 'head'];
    assert.strictEqual(await c.remote.tick(true), true);
    const pushed = m.st.pushes[m.st.pushes.length - 1];
    assert.ok(pushed.Procurement && pushed.Procurement.mode === 'replace');
    const pc = pushed.Procurement.cols.indexOf('proc_id');
    assert.ok(pushed.Procurement.rows.some((r) => r[pc] === saved.proc_id), 'งานใหม่ขึ้นเว็บ');
    assert.ok(pushed.AppUsers === undefined || pushed.AppUsers.mode === 'cols');
    assert.strictEqual(c.getState().pushWaiting, 0);
    assert.ok(c.getState().lastPush);
    assert.ok(c.main.rows('OwnerWish').some((w) => w.wish_id === 'W00009'), 'ของที่ครูแจ้งบนเว็บเข้ามาในเครื่อง');
    assert.ok(c.main.rows('AppUsers').some((u) => u.username === 'newbie'), 'บัญชีที่สร้างบนเว็บใช้ในเครื่องได้');
    assert.strictEqual(c.main.rows('AppUsers').find((u) => u.username === 'officer2').roles, 'officer,head');
    const all = await c.procCall('apiBrandAll', []);
    assert.ok(all.wishes.some((w) => w.wish_id === 'W00009'));
    // ส่งไม่ได้นานเกิน 1 วัน → เตือน
    m.st.pushFail = 'server';
    await c.procCall('apiProcSave', [Object.assign({}, FULL, { proc: Object.assign({}, FULL.proc, { subject: 'งานใหม่อีกงาน' }) })]);
    await c.remote.tick();
    assert.strictEqual(c.getState().pushStale, false);
    now.add(25 * 3600e3);
    await c.remote.tick();
    assert.strictEqual(c.getState().pushStale, true, 'เตือนว่าส่งขึ้นเว็บไม่ได้เกิน 1 วัน');
    m.st.pushFail = '';
    await c.remote.tick();
    assert.strictEqual(c.getState().pushStale, false);
  } finally { c.shutdown(); m.close(); }
});

test('หลายร้อยงาน: เปิดหน้า เปิดงาน บันทึก ในเครื่องเร็ว', async () => {
  const { m, c } = await migrated({
    beforeMigrate: async (c, m) => {
      for (let i = 3; i <= 400; i++) {
        const id = 'PR' + String(i).padStart(5, '0');
        m.st.procs[id] = { proc: { proc_id: id, fiscal_year: '2570', proc_no: '', status: 'draft', subject: 'งานสมมติ ' + i, vendor_id: 'V1', total_amount: 100, updated_at: '2026-12-21 11:00:00', rev: 1 },
          items: [1, 2, 3].map((k) => ({ proc_id: id, line_no: k, description: 'ของ ' + k, qty: 1, unit: 'ชิ้น', unit_price: 10, amount: 10 })), specs: [], committees: [], quotes: [] };
      }
    }
  });
  try {
    offline(m);
    let t = Date.now(); const list = await c.procCall('apiProcList', ['', {}]); const tList = Date.now() - t;
    assert.ok(list.rows.length >= 400);
    t = Date.now(); await c.procCall('apiProcGet', ['PR00250', {}]); const tGet = Date.now() - t;
    t = Date.now(); await c.procCall('apiProcSave', [FULL]); const tSave = Date.now() - t;
    console.log('    เวลา (400 งาน): รายการ ' + tList + ' ms · เปิดงาน ' + tGet + ' ms · บันทึก ' + tSave + ' ms');
    assert.ok(tList < 1000 && tGet < 1000 && tSave < 2000);
  } finally { c.shutdown(); m.close(); }
});
