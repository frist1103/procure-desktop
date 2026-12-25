'use strict';
/** รุ่น 0.11: ฐานหลักในเครื่อง + ย้ายข้อมูลทุกตาราง + สำรองในเครื่อง + กู้คืนเมื่อไฟล์เสีย */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');
const { Backups } = require('../src/main/backups');
const { MainDb } = require('../src/main/maindb');

const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'procure-local-'));

/** นาฬิกาเลื่อนได้: สำเนาแต่ละชุดมีชื่อไม่ซ้ำ และทดสอบ "วันละครั้ง" ได้ */
function clock(startIso) { let t = Date.parse(startIso); const f = () => new Date(t); f.add = (ms) => { t += ms; }; return f; }

async function ready(m, user, roles) {
  m.st.users[user] = { password: 'Pass12345', must_change: false, roles, fails: 0, active: true };
  const url = await m.listen(); const dir = tmp(); const now = clock('2026-12-23T09:00:00+07:00');
  const c = new Client({ dataDir: dir, secretBox: box, allowLocal: true, now });
  await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login(user, 'Pass12345');
  return { c, dir, now };
}

test('ย้ายข้อมูลทุกตาราง: ผู้ดูแลเท่านั้น เทียบจำนวนแถวครบ เลขล่าสุด และสำรองไว้', async () => {
  const m = createMock();
  const { c, dir, now } = await ready(m, 'admin1', ['admin']);
  try {
    let info = await c.mainInfo();
    assert.strictEqual(info.main.migrated, false);
    assert.strictEqual(info.canMigrate, true);
    const r = await c.migrateAll();
    assert.ok(r.verify.ok, 'จำนวนแถวตรงทุกตาราง');
    assert.strictEqual(r.main.tables.length, 10);
    assert.strictEqual(c.main.rows('Procurement').length, 2);
    assert.strictEqual(c.main.rows('ProcItem')[0].description, 'โดรน');
    assert.strictEqual(c.main.rows('Config').find((x) => x.key === 'school_name').value, 'โรงเรียนทดสอบ');
    assert.ok(c.main.rows('AppUsers').every((u) => u.pw_hash && u.pw_salt), 'มีค่าแฮชรหัสผ่าน (เข้าสู่ระบบในเครื่องได้) ไม่มีรหัสจริง');
    const n = r.main.numbering;
    assert.strictEqual(n.series[0].max_no, 18);
    assert.deepStrictEqual(n.warnings, []);
    assert.ok(r.backup && /-migrate$/.test(r.backup), 'สำรองหลังย้าย');
    assert.strictEqual(r.before, null, 'ครั้งแรกไม่มีของเดิมให้สำรองก่อน');
    const files = fs.readdirSync(path.join(dir, 'backups', r.backup));
    assert.ok(files.includes('main.sqlite') && files.some((f) => /^procure-.*\.sqlite$/.test(f)), 'สำรองทั้งฐานหลักและฐานงาน');
    assert.strictEqual(m.st.log.filter((a) => a === 'export_all').length, 1);

    // 0.12: ย้ายแล้วเครื่องเป็นเครื่องหลัก ย้ายทับซ้ำไม่ได้ (ข้อมูลในเครื่องใหม่กว่าเว็บ)
    now.add(60e3);
    await assert.rejects(c.migrateAll(), (e) => e.code === 'ALREADY');
    assert.strictEqual((await c.mainInfo()).canMigrate, false);
    // ตัวนับต่ำกว่าเลขที่ออกไปแล้ว → แจ้งเตือน (ตรวจที่ฐานหลักโดยตรง)
    const m2 = await MainDb.open(tmp());
    m2.importAll({ tables: { Counter: { cols: ['counter_key', 'fiscal_year', 'last_no'], rows: [['PROC', '2570', 18]] }, NumberLog: { cols: ['series_key', 'year', 'no', 'status'], rows: [['PROC', '2570', 20, 'used']] } } });
    assert.match(m2.numbering().warnings[0], /ตัวนับอยู่ที่ 18 แต่ออกเลขไปแล้วถึง 20/);
    m2.close();

    // เปิดโปรแกรมใหม่: ฐานหลักยังอยู่ (ไม่ต้องเชื่อมต่ออินเทอร์เน็ต)
    c.shutdown();
    const c2 = new Client({ dataDir: dir, secretBox: box, allowLocal: true });
    await c2.ensureMain();
    info = await c2.mainInfo();
    assert.strictEqual(info.main.migrated, true);
    assert.strictEqual(info.main.source.env, 'test');
    assert.strictEqual(info.backups.count, 2, 'ประจำวัน + หลังย้าย');
    c2.shutdown();
  } finally { await m.close(); }
});

test('ย้ายข้อมูล: บัญชีไม่ใช่ผู้ดูแลกดไม่ได้ และเซิร์ฟเวอร์ปฏิเสธซ้ำ', async () => {
  const m = createMock();
  const { c } = await ready(m, 'off2', ['officer']);
  try {
    assert.strictEqual((await c.mainInfo()).canMigrate, false);
    await assert.rejects(c.migrateAll(), (e) => e.code === 'FORBIDDEN');
    c.state.user.roles = ['admin']; // หน้าจอถูกหลอกให้คิดว่าเป็นผู้ดูแล → เซิร์ฟเวอร์ยังปฏิเสธ
    await assert.rejects(c.migrateAll(), (e) => e.code === 'FORBIDDEN');
    assert.strictEqual((await c.mainInfo()).main.migrated, false);
    c.shutdown();
  } finally { await m.close(); }
});

test('ย้ายข้อมูล: จำนวนไม่ตรงแจ้งให้เห็น · เซิร์ฟเวอร์ล้มกลางทางของเดิมในเครื่องไม่เสีย', async () => {
  const m = createMock();
  const { c, now } = await ready(m, 'admin3', ['admin']);
  try {
    m.st.exportBadCount = 'Vendor';
    await assert.rejects(c.migrateAll(), (e) => e.code === 'VERIFY', 'จำนวนไม่ตรง → ไม่สลับมาใช้ในเครื่อง');
    assert.strictEqual(c.getState().mode, 'server');
    assert.deepStrictEqual(c.main.verify().tables.filter((t) => !t.ok).map((t) => t.name), ['Vendor']);
    delete m.st.exportBadCount;
    m.st.exportFail = 'ล้มกลางทาง';
    now.add(1000);
    await assert.rejects(c.migrateAll(), /ล้มกลางทาง/);
    assert.strictEqual(c.main.rows('Procurement').length, 2, 'ของเดิมยังอยู่');
    assert.strictEqual(c.getState().mode, 'server');
    delete m.st.exportFail;
    const r = await c.migrateAll();
    assert.ok(r.verify.ok, 'ย้ายใหม่ได้ (เครื่องเดิมขอเป็นเครื่องหลักซ้ำได้)');
    assert.strictEqual(c.getState().mode, 'local');
    c.shutdown();
  } finally { await m.close(); }
});

test('สำรองทุกครั้งที่บันทึกงาน · การดึงข้อมูลเบื้องหลังสำรองวันละครั้ง · เก็บ 30 ชุด', async () => {
  const m = createMock();
  const { c, dir, now } = await ready(m, 'off4', ['officer']);
  try {
    const first = c.backups.list();
    assert.strictEqual(first.length, 1, 'ดึงข้อมูลตอนเข้าสู่ระบบ = สำรองประจำวัน 1 ชุด');
    assert.strictEqual(first[0].reason, 'sync');
    now.add(1000); await c.sync();
    assert.strictEqual(c.backups.list().length, 1, 'วันเดียวกันไม่สำรองซ้ำ');
    const d = c.getProc('PR00002');
    for (let i = 0; i < 3; i++) {
      now.add(1000);
      await c.procCall('apiProcSave', [{ proc: Object.assign({}, d.proc, { subject: 'แก้ครั้งที่ ' + i }), items: d.items, specs: [], committees: [], quotes: [], baseRev: c.getProc('PR00002').proc.rev }]);
    }
    assert.strictEqual(c.backups.list().length, 1, 'บันทึกถี่ ๆ ภายใน 5 นาทีหลังสำรองล่าสุด: รวมไว้ ยังไม่สำรองซ้ำ');
    now.add(6 * 60000);
    await c.procCall('apiProcSave', [{ proc: Object.assign({}, d.proc, { subject: 'แก้หลัง 6 นาที' }), items: d.items, specs: [], committees: [], quotes: [], baseRev: c.getProc('PR00002').proc.rev }]);
    assert.strictEqual(c.backups.list()[0].reason, 'save', 'เกิน 5 นาทีแล้ว บันทึกครั้งถัดไปสำรองทันที');
    now.add(1000);
    await c.procCall('apiProcSave', [{ proc: Object.assign({}, d.proc, { subject: 'แก้อีก' }), items: d.items, specs: [], committees: [], quotes: [], baseRev: c.getProc('PR00002').proc.rev }]);
    assert.strictEqual(c.backups.list().length, 2);
    now.add(24 * 3600e3); await c.sync();
    assert.strictEqual(c.backups.list()[0].reason, 'sync', 'ข้ามวันแล้วสำรองประจำวันใหม่');
    for (let i = 0; i < 35; i++) { now.add(1000); c.backups.snapshot('manual'); }
    assert.strictEqual(c.backups.list().length, 30);
    assert.ok(!fs.readdirSync(path.join(dir, 'backups')).some((n) => n.startsWith('.tmp')), 'ไม่มีชุดค้างครึ่งทาง');
    now.add(1000); await c.procCall('apiProcSave', [{ proc: Object.assign({}, d.proc, { subject: 'แก้ก่อนปิด' }), items: d.items, specs: [], committees: [], quotes: [], baseRev: c.getProc('PR00002').proc.rev }]);
    const n = c.backups.list().length; c.shutdown();
    assert.strictEqual(fs.readdirSync(path.join(dir, 'backups')).filter((x) => !x.startsWith('.')).length >= n, true);
  } finally { await m.close(); }
});

test('ไฟล์ฐานเสีย: เปิดจากสำเนาล่าสุดที่อ่านได้ และเก็บไฟล์เสียไว้', async () => {
  const m = createMock();
  const { c, dir, now } = await ready(m, 'admin5', ['admin']);
  try {
    await c.migrateAll();
    const mainFile = c.main.file, storeFile = c.store.file;
    c.shutdown();
    fs.writeFileSync(mainFile, 'ไม่ใช่ไฟล์ฐานข้อมูล');
    fs.writeFileSync(storeFile, Buffer.alloc(4096, 7));
    now.add(1000);
    const c2 = new Client({ dataDir: dir, secretBox: box, allowLocal: true, now });
    await c2.start(); await c2.ensureMain();
    assert.strictEqual(c2.main.rows('Procurement').length, 2, 'ฐานหลักกลับมาจากสำเนา');
    assert.ok(c2.getProc('PR00001'), 'ฐานงานกลับมาจากสำเนา');
    assert.match(c2.state.warning, /เปิดจากสำเนาสำรองเมื่อ/);
    assert.ok(fs.readdirSync(path.dirname(mainFile)).some((f) => /^main\.sqlite\.broken-/.test(f)), 'เก็บไฟล์เสียไว้');
    c2.shutdown();
  } finally { await m.close(); }
});

test('ไฟล์ฐานหลักเสียและไม่มีสำเนา: เริ่มใหม่พร้อมแจ้ง', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'main'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'main', 'main.sqlite'), 'เสีย');
  const c = new Client({ dataDir: dir, secretBox: box, allowLocal: true });
  await c.start();
  assert.strictEqual((await c.mainInfo()).main.migrated, false);
  assert.match(c.state.warning, /ไม่มีสำเนาสำรองที่อ่านได้/);
  c.shutdown();
});

test('ฐานหลัก: ไม่รับชื่อตาราง/คอลัมน์แปลก และค่าหลายชนิด', async () => {
  const dir = tmp();
  const db = await MainDb.open(dir);
  assert.throws(() => db.importAll({ tables: { 'x;DROP': { cols: ['a'], rows: [] } } }), /ชื่อตาราง/);
  assert.throws(() => db.importAll({ tables: { T: { cols: ['a b'], rows: [] } } }), /ชื่อคอลัมน์/);
  const v = db.importAll({ tables: { T: { cols: ['a', 'b', 'c', 'd'], rows: [[true, null, 3.5, { x: 1 }]] } }, counts: { T: 1 } });
  assert.ok(v.ok);
  assert.deepStrictEqual(db.rows('T')[0], { a: 'TRUE', b: '', c: 3.5, d: '{"x":1}' });
  db.close();
  const b = new Backups(path.join(dir, 'bk'), () => [path.join(dir, 'none.sqlite')]);
  assert.strictEqual(b.snapshot('save'), null, 'ไม่มีไฟล์ให้สำรอง');
});
