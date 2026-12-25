'use strict';
/** ราคาและร้านค้าจากระบบเดิม: ตรวจก่อน สำรองก่อนเขียน รันซ้ำไม่ซ้ำแถว ใช้เฉพาะพัสดุที่ยังไม่มีราคา (ข้อมูลสมมติทั้งหมด) */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), JSZip = require('jszip');
const { createMock } = require('./mock-gateway'), { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };
const COL = (i) => String.fromCharCode(65 + i), X = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function xlsx(sheets) {
  const z = new JSZip(); z.file('xl/workbook.xml', '<workbook xmlns:r="r"><sheets>' + sheets.map((s, i) => `<sheet name="${s[0]}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', '<Relationships>' + sheets.map((_s, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '</Relationships>');
  sheets.forEach((s, i) => z.file(`xl/worksheets/sheet${i + 1}.xml`, '<worksheet><sheetData>' + s[1].map((r, y) => `<row r="${y + 1}">` + r.map((c, x) => (c === '' ? '' : typeof c === 'number' ? `<c r="${COL(x)}${y + 1}"><v>${c}</v></c>` : `<c r="${COL(x)}${y + 1}" t="inlineStr"><is><t>${X(c)}</t></is></c>`)).join('') + '</row>').join('') + '</sheetData></worksheet>'));
  return (await z.generateAsync({ type: 'nodebuffer' })).toString('base64');
}
const PH = ['รหัส', 'หมวด', 'รายการ', 'หน่วยนับ', 'ราคาล่าสุด', 'วันที่รับล่าสุด', 'ร้านค้าล่าสุด', 'ราคาเฉลี่ย', 'ต่ำสุด', 'สูงสุด', 'รับเข้า (ครั้ง)', 'ผลตรวจ'], KH = ['รหัส', 'รายการ', 'หน่วยนับ', 'ต่ำสุด', 'สูงสุด', 'ราคาล่าสุด', 'ใบรับที่ราคาต่างกัน (จำนวน × ราคา)', 'ราคาที่ถูกต้อง'];
const pr = (c, n, u, p, d, s, a, k, ok) => [c, 'วัสดุ', n, u, p, d, s, a, p, p, k, ok || 'นำเข้าได้'];
const book = (rows, fix, shops) => xlsx([['สรุป', [['x']]], ['ราคาจากระบบเดิม', [['ราคาจากระบบเดิม'], ['หมายเหตุ'], [''], PH].concat(rows)], ['ราคาที่ต้องตรวจ', [['t'], ['n'], [''], KH].concat(fix || [])], ['ร้านค้าที่ยังไม่มี', [['t'], ['n'], [''], ['ชื่อร้านค้า', 'ใบรับ (ใบ)']].concat((shops || []).map((s) => [s, 1]))]]);
let tick = 0;
async function start() {
  const m = createMock(); Object.assign(m.st, { fullExport: true, items: [['101-001', 'กระดาษ A4', 'รีม'], ['101-002', 'ปากกา', 'ด้าม'], ['101-003', 'หมึก', 'ขวด'], ['101-004', 'แฟ้ม', 'เล่ม']].map((i) => ({ item_code: i[0], cat_code: '101', item_name: i[1], unit: i[2] })) });
  m.st.users.a1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true };
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'oldp-')), secretBox: box, allowLocal: true, now: () => new Date(Date.parse('2026-12-25T09:00:00+07:00') + (tick += 1000)) });
  await c.start(); await c.saveSettings({ gatewayUrl: await m.listen() }); await c.login('a1', 'Pass12345'); await c.migrateAll(); m.st.offline = true;
  const obj = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((k, i) => [k, r[i]])));
  return { m, c, S: (...a) => c.procCall('apiStock', a), reg: async () => Object.fromEntries(obj((await c.procCall('apiItemAll', [])).items).map((i) => [i.item_code, i])), end: () => { c.shutdown(); m.close(); } };
}
const ROWS = [pr('101-001', 'กระดาษ A4', 'รีม', 120, '12/08/2569', 'ร้านเก่า', 118.5, 4), pr('101-002', 'ปากกา', 'ด้าม', 34.3406, '01/02/2568', 'ร้านเก่า', 34.34, 1), pr('101-003', 'หมึก', 'ขวด', 1560, '04/02/2569', 'ร้านเก่า', 900, 6, 'ตรวจก่อน'), pr('101-004', 'แฟ้ม', 'โหล', 60, '04/02/2569', 'ร้านเก่า', 60, 1), pr('999-001', 'ไม่มี', 'อัน', 5, '04/02/2569', 'x', 5, 1)];

test('ตรวจอย่างเดียวไม่เขียน · นำเข้าสำรองก่อน · ราคาผิดปกติเว้นไว้ · หน่วยไม่ตรงและรหัสที่ไม่มีไม่นำเข้า · ร้านค้าไม่ซ้ำ', async () => {
  const { c, S, reg, end } = await start();
  try {
    const b64 = await book(ROWS, [['101-003', 'หมึก', 'ขวด', 390, 1560, 1560, '', '']], ['ร้านใหม่ จำกัด', ' ร้านใหม่  จำกัด ']), n0 = c.main.rows('ItemBrand').length, v0 = c.main.rows('Vendor').length;
    const p = JSON.parse(JSON.stringify(await S('price_check', { b64, commit: true })));
    assert.deepStrictEqual([p.add, p.change, p.same, p.wait, p.bad.map((x) => x.code), Array.from(p.vendors)], [2, 0, 0, 1, ['101-004', '999-001'], ['ร้านใหม่ จำกัด']]); assert.strictEqual(c.main.rows('ItemBrand').length, n0, 'ตรวจไม่เขียน แม้ส่ง commit มา');
    const before = c.backups.list().length; await S('price_import', { b64 }); assert.ok(c.backups.list().some((b) => /before-old-price/.test(JSON.stringify(b))) && c.backups.list().length > before, 'สำรองก่อนเขียน');
    const r = await reg(); assert.deepStrictEqual([r['101-001'].last_price, r['101-001'].last_price_date, r['101-001'].last_price_from, r['101-001'].avg_price, r['101-001'].price_count], [120, '2026-08-12', 'ระบบเดิม ร้านเก่า', 118.5, 4]);
    assert.strictEqual(r['101-002'].last_price, 34.3406); assert.strictEqual(r['101-003'].last_price, ''); assert.strictEqual(r['101-004'].last_price, ''); assert.strictEqual(r['101-001'].ref_price, '', 'ไม่แตะราคากลาง'); assert.strictEqual(c.main.rows('Vendor').length, v0 + 1);
    assert.strictEqual((await c.procCall('apiBrandAll', [])).brands.length, n0, 'ไม่ปนในหน้ายี่ห้อและราคา');
  } finally { end(); }
});

test('รันซ้ำไม่เพิ่มแถว · กรอกราคาที่ถูกต้องแล้วนำเข้าอีกครั้งได้ · ยกเลิกแล้วนำเข้าใหม่ได้ · ไฟล์อื่นไม่รับ', async () => {
  const { c, S, reg, end } = await start();
  try {
    const b64 = await book(ROWS, [], ['ร้านใหม่ จำกัด']); await S('price_import', { b64 }); const n = c.main.rows('ItemBrand').length, v = c.main.rows('Vendor').length;
    const a = await S('price_import', { b64 }); assert.deepStrictEqual([a.add, a.change, a.same, a.vendors.length], [0, 0, 2, 0]); assert.deepStrictEqual([c.main.rows('ItemBrand').length, c.main.rows('Vendor').length], [n, v]);
    const f = await S('price_import', { b64: await book(ROWS, [['101-003', 'หมึก', 'ขวด', 390, 1560, 1560, '', 390]]) }); assert.deepStrictEqual([f.add, f.same, f.wait], [1, 2, 0]); assert.strictEqual((await reg())['101-003'].last_price, 390);
    assert.strictEqual((await S('price_undo')).removed, 3); assert.strictEqual((await reg())['101-001'].last_price, ''); const g = await S('price_import', { b64 }); assert.deepStrictEqual([g.add, g.change], [0, 2]); assert.strictEqual(c.main.rows('ItemBrand').length, n + 1); assert.strictEqual((await reg())['101-001'].last_price, 120);
    await assert.rejects(S('price_check', { b64: await xlsx([['อื่น', [['a']]]]) }), /ไม่ใช่ไฟล์เทียบข้อมูลพัสดุ/);
  } finally { end(); }
});

test('พัสดุที่มีราคาในโปรแกรมแล้วใช้ราคาในโปรแกรม ไม่ปนราคาเฉลี่ยกับระบบเดิม', async () => {
  const { c, S, reg, end } = await start();
  try {
    await c.procCall('apiBrandSave', [{ item_code: '101-001', brand: 'ยี่ห้อ ก', unit: 'รีม', price: '99', price_date: '2026-01-05' }]);
    const p = await S('price_check', { b64: await book(ROWS) }); assert.strictEqual(p.own, 1); await S('price_import', { b64: await book(ROWS) });
    const r = (await reg())['101-001']; assert.deepStrictEqual([r.last_price, r.last_price_date, r.avg_price], [99, '2026-01-05', ''], 'ราคาเดิมใหม่กว่าก็ไม่แทนราคาในโปรแกรม'); assert.strictEqual((await reg())['101-002'].last_price, 34.3406);
  } finally { end(); }
});
