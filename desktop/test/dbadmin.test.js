'use strict';
/** หน้าฐานข้อมูลของผู้ดูแล: ค้นหา แบ่งหน้า แก้ทีละช่องพร้อมสำรองและประวัติ ย้อนกลับ ส่งออก Excel */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), JSZip = require('jszip');
const { createMock } = require('./mock-gateway'), { Client } = require('../src/main/client'), { SECRET, T, EDIT } = require('../src/main/dbadmin'), S = require('../src/main/local/schema.json');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
async function setup(roles) {
  const m = createMock(); m.st.fullExport = true; m.st.items = Array.from({ length: 120 }, (_x, i) => ({ item_code: '101-' + String(i + 1).padStart(3, '0'), item_name: 'พัสดุ ' + (i + 1), unit: 'ชิ้น' }));
  m.st.projects = [{ project_id: 'A-01', fiscal_year: 2570, project_name: 'โครงการ', activity_name: 'กิจกรรม', budget_amount: 1000, budget_source: 'อุดหนุน' }];
  m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true }; m.st.users.officer2 = { password: 'Office999', must_change: false, roles: ['officer'], fails: 0, active: true };
  const url = await m.listen(), c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-db-')), secretBox: box, allowLocal: true });
  await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login('admin1', 'Pass12345'); await c.migrateAll();
  await c.procCall('apiProcSave', [{ proc: { subject: 'กระดาษ' }, items: [{ description: 'กระดาษ A4', qty: 2, unit: 'รีม', unit_price: 120 }, { description: 'ปากกา', qty: 1, unit: 'ด้าม', unit_price: 10 }], specs: [], committees: [], quotes: [] }]); const p = c.main.rows('Procurement').find((r) => r.subject === 'กระดาษ').proc_id;
  return { m, c, p, db: async (op, a) => (await c._gateway().call('db', { op, args: [a || {}] })).data, end: () => { c.shutdown(); m.close(); } };
}
test('ทุกคอลัมน์ลับไม่ออกจากหน้าฐานข้อมูล และช่องที่แก้ไขได้มีอยู่จริง', () => {
  ['pw_hash', 'pw_salt', 'pw_iter', 'token_hash', 'key_hash', 'key_hint'].forEach((c) => assert.ok(SECRET.test(c), c));
  Object.keys(EDIT).forEach((t) => { assert.strictEqual(T[t][2], 'edit'); Object.keys(EDIT[t]).forEach((c) => { assert.ok(S.SCHEMA[t].includes(c), t + '.' + c); assert.ok(!T[t][3].includes(c) && (c === 'tax_id' || !/_id$|_code$|^status$|^rev$|^proc_no$/.test(c)), t + '.' + c + ' เป็นรหัส'); }); });
  Object.keys(T).forEach((t) => T[t][3].forEach((k) => assert.ok(S.SCHEMA[t].includes(k), t + '.' + k)));
});
test('ดู ค้นหา แบ่งหน้า เรียง และสิทธิ์', async () => {
  const x = await setup();
  try {
    const t = await x.db('tables'); assert.ok(t.groups.some((g) => g.tables.some((y) => y.name === 'Item' && y.rows === 120)));
    let r = await x.db('list', { table: 'Item' }); assert.strictEqual(r.total, 120); assert.strictEqual(r.rows.length, 50); assert.strictEqual(r.cols[0].k, 'item_code'); assert.strictEqual(r.cols[0].edit, '');
    r = await x.db('list', { table: 'Item', offset: 100 }); assert.strictEqual(r.rows.length, 20); r = await x.db('list', { table: 'Item', q: 'พัสดุ 12' }); assert.strictEqual(r.total, 3); r = await x.db('list', { table: 'Item', q: '%' }); assert.strictEqual(r.total, 0, 'อักขระพิเศษเป็นตัวอักษรธรรมดา');
    r = await x.db('list', { table: 'Item', sort: 'item_code', dir: -1 }); assert.strictEqual(r.rows[0][0], '101-120');
    r = await x.db('list', { table: 'AppUsers' }); assert.ok(!JSON.stringify(r).match(/pw_|enc:/)); assert.strictEqual(r.own, 'web');
    await assert.rejects(x.db('list', { table: '_meta' })); await assert.rejects(x.db('list', { table: 'AppSessions' }));
    await x.c.logout(); await x.c.login('officer2', 'Office999'); await assert.rejects(x.db('tables'), /เฉพาะผู้ดูแลระบบ/);
  } finally { x.end(); }
});
test('แก้: สำรองก่อน คิดเงินใหม่ ลงประวัติ ย้อนกลับได้ และกันค่าผิด', async () => {
  const x = await setup();
  try {
    const it = (n) => x.c.main.rows('ProcItem').find((r) => r.proc_id === x.p && Number(r.line_no) === n), pr = () => x.c.main.rows('Procurement').find((r) => r.proc_id === x.p), rev = Number(pr().rev), key = { proc_id: x.p, line_no: 1 };
    const e = (o) => x.db('edit', Object.assign({ table: 'ProcItem', key }, o)), bk = () => x.c.backups.list().filter((b) => b.reason === 'db-edit').length;
    await assert.rejects(e({ col: 'qty', val: 'สอง', old: 2 }), /ตัวเลข/); await assert.rejects(e({ col: 'qty', val: '', old: 2 }), /ต้องมีข้อมูล/); await assert.rejects(e({ col: 'proc_id', val: 'x', old: x.p }), /แก้จากหน้าฐานข้อมูลไม่ได้/); await assert.rejects(e({ col: 'qty', val: '3', old: 9 }), (y) => y.code === 'CHANGED');
    assert.strictEqual(bk(), 0, 'ค่าผิดไม่ทำสำเนา'); const r = await e({ col: 'qty', val: '๕', old: 2 }); assert.strictEqual(bk(), 1);
    assert.strictEqual(Number(it(1).qty), 5); assert.strictEqual(Number(it(1).amount), 600); assert.strictEqual(Number(pr().total_amount), 610); assert.ok(Number(pr().rev) > rev);
    assert.ok(x.c.main.rows('ProcLog').some((l) => l.proc_id === x.p && /ฐานข้อมูล/.test(l.note))); assert.ok(x.c.main.pushDirty().ProcItem && x.c.main.pushDirty().ImportLog);
    let h = await x.db('history'); assert.deepStrictEqual([h[0].from, h[0].to, h[0].by, h[0].col], [2, 5, 'admin1', 'จำนวน']);
    await x.db('undo', { id: r.id }); assert.strictEqual(Number(it(1).qty), 2); assert.strictEqual(Number(pr().total_amount), 250); await assert.rejects(x.db('undo', { id: r.id }), /ย้อนกลับรายการนี้ไปแล้ว/); h = await x.db('history'); assert.ok(h[0].undo && h[1].undone);
    await x.db('edit', { table: 'Item', key: { item_code: '101-001' }, col: 'ref_price_date', val: '24/12/2569', old: '' }); assert.strictEqual(x.c.main.rows('Item')[0].ref_price_date, '2026-12-24'); assert.ok(x.c.main.itemWait()['101-001']);
    await assert.rejects(x.db('edit', { table: 'Item', key: { item_code: '101-001' }, col: 'ref_price_date', val: '31/02/2569', old: '2026-12-24' }), /วันที่ไม่ถูกต้อง/); await assert.rejects(x.db('edit', { table: 'Personnel', key: { person_id: 'P1' }, col: 'full_name', val: 'x', old: '' }));
    await x.db('edit', { table: 'Project', key: { project_id: 'A-01' }, col: 'plan_status', val: 'ยกเลิก', old: x.c.main.rows('Project')[0].plan_status }); assert.strictEqual(x.c.main.rows('Project')[0].active, 'FALSE');
    x.c.local.backup = () => null; await assert.rejects(e({ col: 'qty', val: '7', old: 2 }), /สำรองข้อมูลไม่สำเร็จ/); assert.strictEqual(Number(it(1).qty), 2);
  } finally { x.end(); }
});
test('ส่งออก Excel: ตารางเดียวตามคำค้น และทุกตาราง ไม่มีรหัสผ่าน', async () => {
  const x = await setup();
  try {
    const a = await x.db('xlsx', { table: 'Item', q: 'พัสดุ 12' }); assert.strictEqual(a.rows, 3); const z = await JSZip.loadAsync(a.buf), t = await z.file('xl/worksheets/sheet1.xml').async('string'); assert.match(t, /รหัสพัสดุ/); assert.match(t, /101-120/);
    const b = await x.db('xlsx', { all: true }), y = await JSZip.loadAsync(b.buf); let all = ''; for (const n of Object.keys(y.files)) all += await y.file(n).async('string'); assert.ok(!/pw_hash|pw_salt/.test(all)); assert.match(await y.file('xl/workbook.xml').async('string'), /งานจัดซื้อ/);
    fs.writeFileSync(path.join(os.tmpdir(), 'dbx.xlsx'), b.buf);
  } finally { x.end(); }
});
