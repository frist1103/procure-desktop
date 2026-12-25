'use strict';
/** รุ่น 0.16: ทะเบียนพัสดุในโปรแกรม ออกรหัสตามหมวด ราคากลางที่คนกรอก ราคาเฉลี่ย/ล่าสุดไม่ปนหน่วย และส่งขึ้นเว็บเฉพาะแถวที่แก้ */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');
const { GasHost } = require('../src/main/local/gas-host');
const { makeExport } = require('./local-fixture');

const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
function clock(iso) { let t = Date.parse(iso); const f = () => new Date(t); f.add = (ms) => { t += ms; }; return f; }
const ITEMS = [{ item_code: '101-001', item_name: 'กระดาษ A4 80 แกรม', unit: 'รีม' }, { item_code: '101-007', item_name: 'ปากกาลูกลื่น', unit: 'ด้าม' }];
async function start(opt) {
  const m = createMock();
  Object.assign(m.st, { fullExport: true, items: ITEMS.map((i) => Object.assign({}, i)) }, opt || {});
  m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true };
  const url = await m.listen(), now = clock('2026-12-24T09:00:00+07:00');
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'item16-')), secretBox: box, allowLocal: true, now });
  await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login('admin1', 'Pass12345'); await c.migrateAll();
  return { m, c, now, end: () => { c.shutdown(); m.close(); } };
}
const rowsOf = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((k, i) => [k, r[i]])));
const reg = async (c) => rowsOf((await c.procCall('apiItemAll', [])).items);
const JOB = (items, x) => ({ proc: Object.assign({ subject: 'กระดาษ', method: 'เฉพาะเจาะจง', request_date: '2026-12-20', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' }, x), items, specs: [], committees: [], quotes: [] });

test('เพิ่มพัสดุใหม่ตอนไม่มีอินเทอร์เน็ต: รหัสต่อจากเลขสูงสุดของหมวด เลือกในงานได้ทันที ชื่อซ้ำไม่รับ', async () => {
  const { m, c, end } = await start();
  try {
    m.st.offline = true;
    const r = await c.procCall('apiItemSave', [{ cat_code: '101', item_name: '  แฟ้ม   สันกว้าง ', unit: 'เล่ม' }]);
    assert.strictEqual(r.item_code, '101-008', 'ต่อจากเลขสูงสุด ไม่เติมช่องว่าง 002-006'); assert.strictEqual(r.item_name, 'แฟ้ม สันกว้าง'); assert.strictEqual(r.result, 'new');
    assert.ok(rowsOf(c.getRef().ref.items && c.getRef().ref.items.cols ? c.getRef().ref.items : { cols: [], rows: [] }).some((i) => i.item_code === '101-008') || JSON.stringify(c.getRef().ref.items).includes('101-008'), 'รายการเลือกพัสดุเห็นทันที');
    await assert.rejects(c.procCall('apiItemSave', [{ cat_code: '101', item_name: 'แฟ้ม สันกว้าง', unit: 'เล่ม' }]), /101-008/);
    await assert.rejects(c.procCall('apiItemSave', [{ cat_code: '999', item_name: 'ของ', unit: 'อัน' }]), /หมวด/);
    await assert.rejects(c.procCall('apiItemSave', [{ cat_code: '101', item_name: 'ของ', unit: '' }]), /หน่วย/);
    await assert.rejects(c.procCall('apiItemSave', [{ cat_code: '101', item_name: '=1+1', unit: 'อัน' }]), /ห้ามขึ้นต้น/);
    assert.strictEqual((await reg(c)).length, 3, 'คำสั่งที่ไม่ผ่านไม่ทิ้งแถวไว้');
  } finally { end(); }
});

test('ราคากลาง: ต้องมีที่มาและวันที่ ไม่เอาราคาเฉลี่ยมาแทน แก้ชื่ออย่างเดียวราคากลางคงเดิม ล้างได้', async () => {
  const { c, end } = await start();
  try {
    await assert.rejects(c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษ A4 80 แกรม', unit: 'รีม', ref_price: '110' }]), /ที่มา/);
    await assert.rejects(c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษ A4 80 แกรม', unit: 'รีม', ref_price: '110', ref_price_source: 'สืบราคา 3 ร้าน' }]), /วันที่/);
    await assert.rejects(c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษ A4 80 แกรม', unit: 'รีม', ref_price: '110', ref_price_source: 'สืบราคา 3 ร้าน', ref_price_date: '2027-01-01' }]), /อนาคต/);
    await c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษ A4 80 แกรม', unit: 'รีม', ref_price: '110', ref_price_source: 'สืบราคา 3 ร้าน', ref_price_date: '2026-12-01' }]);
    await c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษ A4 หนา 80 แกรม', unit: 'รีม' }]);
    let i = (await reg(c)).find((x) => x.item_code === '101-001');
    assert.deepStrictEqual([i.item_name, i.ref_price, i.ref_price_source, i.ref_price_date, i.avg_price, i.last_price], ['กระดาษ A4 หนา 80 แกรม', 110, 'สืบราคา 3 ร้าน', '2026-12-01', '', '']);
    await c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษ A4 หนา 80 แกรม', unit: 'รีม', ref_price: '' }]);
    i = (await reg(c)).find((x) => x.item_code === '101-001');
    assert.strictEqual(i.ref_price, ''); assert.strictEqual(i.ref_price_source, '');
    const j = (await reg(c)).find((x) => x.item_code === '101-007'); assert.strictEqual(j.ref_price, '', 'ไม่มีคนกรอก = ว่าง');
  } finally { end(); }
});

test('ราคาเฉลี่ย/ล่าสุด: นับเมื่อออกเลขแล้ว ไม่ปนหน่วย ไม่นับยกเลิก รวมราคาจากฐานยี่ห้อเป็นราคาล่าสุด', async () => {
  const { c, end } = await start();
  try {
    const line = (price, unit, x) => Object.assign({ description: 'กระดาษถ่ายเอกสาร', item_code: '101-001', qty: 1, unit, unit_price: price }, x);
    const get = async () => (await reg(c)).find((x) => x.item_code === '101-001');
    await c.procCall('apiProcSave', [JOB([line(1, 'รีม')])]);
    assert.strictEqual((await get()).price_count, 0, 'ร่างไม่นับ');
    await c.procCall('apiProcConfirm', [JOB([line(100, 'รีม', { brand: 'ยี่ห้อ ก' })], { request_date: '2026-11-01' }), 2]);
    await c.procCall('apiProcConfirm', [JOB([line(120, 'รีม')], { request_date: '2026-12-10' }), 2]);
    const box5 = await c.procCall('apiProcConfirm', [JOB([line(600, 'กล่อง')], { request_date: '2026-12-20' }), 2]);
    assert.strictEqual(box5.confirmed, true, JSON.stringify(box5.missing));
    let i = await get();
    assert.deepStrictEqual([i.last_price, i.avg_price, i.price_unit, i.price_count, i.last_price_date], [120, 110, 'รีม', 2, '2026-12-10'], 'ราคากล่องไม่ถูกเฉลี่ยกับราคารีม');
    assert.ok(/^จัดซื้อ \d+\/2570$/.test(i.last_price_from), i.last_price_from);
    await c.procCall('apiBrandSave', [{ item_code: '101-001', brand: 'ยี่ห้อ ข', price: 105, unit: 'รีม', price_date: '2026-12-22' }]);
    i = await get();
    assert.deepStrictEqual([i.last_price, i.avg_price, i.last_price_from], [105, 110, 'ราคายี่ห้อ ยี่ห้อ ข'], 'ราคาที่พี่พัสดุระบุในฐานยี่ห้อเป็นราคาล่าสุด แต่ไม่ปนในค่าเฉลี่ยการจัดซื้อ');
    assert.deepStrictEqual(Array.from(i.brands), ['ยี่ห้อ ก', 'ยี่ห้อ ข']);
    // แก้ชื่อในทะเบียน → ชื่อในฐานยี่ห้อตาม แต่งานเดิมคงข้อความเดิม
    await c.procCall('apiItemSave', [{ item_code: '101-001', item_name: 'กระดาษถ่ายเอกสาร A4', unit: 'รีม' }]);
    assert.strictEqual((await c.procCall('apiBrandAll', [])).brands[0].item_name, 'กระดาษถ่ายเอกสาร A4');
    assert.strictEqual((await c.procCall('apiProcGet', [box5.proc.proc_id, {}])).items[0].description, 'กระดาษถ่ายเอกสาร');
  } finally { end(); }
});

test('เลิกใช้: หายจากรายการเลือก แต่อยู่ในทะเบียน กลับมาใช้ได้ · บัญชีดูอย่างเดียวแก้ไม่ได้', async () => {
  const { c, end } = await start();
  try {
    await c.procCall('apiItemActive', ['101-007', false]);
    assert.ok(!JSON.stringify(c.getRef().ref.items).includes('101-007')); assert.strictEqual((await reg(c)).find((x) => x.item_code === '101-007').active, 'FALSE');
    await c.procCall('apiItemActive', ['101-007', true]); assert.ok(JSON.stringify(c.getRef().ref.items).includes('101-007'));
    c.local.host.user.roles = ['viewer'];
    assert.strictEqual(c.local.host.api('apiItemSave', [{ cat_code: '101', item_name: 'x', unit: 'y' }]).ok, false);
  } finally { end(); }
});

test('ส่งขึ้นเว็บเฉพาะแถวที่แก้ · รับแถวใหม่และที่แก้ไขบนเว็บ · ไม่ล้างแถวในเครื่อง · รหัสชนกันไม่มีรายการหาย', async () => {
  const { m, c, end } = await start();
  try {
    await c.remote.tick(true);
    await c.procCall('apiItemSave', [{ cat_code: '101', item_name: 'แฟ้มสันกว้าง', unit: 'เล่ม' }]); // 101-008
    m.st.items.push({ item_code: '101-008', item_name: 'กรรไกร', unit: 'เล่ม', updated_at: '2026-12-24 09:00:00' }, { item_code: '101-020', item_name: 'ไม้บรรทัดเหล็ก', unit: 'อัน' }); // นำเข้าจากระบบเดิมบนเว็บ
    m.st.items[1].unit = 'แท่ง'; m.st.items[1].updated_at = '2026-12-24 10:00:00';
    assert.strictEqual(await c.remote.tick(), true, c.remote.st.error);
    const it = await reg(c), of = (n) => it.find((x) => x.item_name === n);
    assert.strictEqual(of('แฟ้มสันกว้าง').item_code, '101-008'); assert.strictEqual(of('กรรไกร').item_code, '101-021'); assert.ok(/101-008/.test(of('กรรไกร').note));
    assert.ok(of('ไม้บรรทัดเหล็ก')); assert.strictEqual(of('ปากกาลูกลื่น').unit, 'แท่ง'); assert.strictEqual(it.length, 5);
    const sent = m.st.pushes.filter((p) => p.Item).pop().Item;
    assert.strictEqual(sent.mode, 'upsert'); assert.deepStrictEqual(sent.rows.map((r) => r[sent.cols.indexOf('item_code')]).sort(), ['101-008', '101-021'], 'ส่งเฉพาะแถวที่แก้');
    assert.deepStrictEqual(c.main.itemWait(), {}); assert.strictEqual(c.getState().pushWaiting, 0);
    m.st.items = []; await c.remote.tick(true); assert.strictEqual((await reg(c)).length, 5, 'เว็บส่งมาไม่ครบ ในเครื่องไม่หาย');
    assert.strictEqual((await reg(c)).filter((x) => x.item_name === 'กรรไกร').length, 1);
  } finally { end(); }
});

test('เว็บรุ่นเก่ารับทะเบียนพัสดุไม่ได้: ตารางอื่นส่งตามปกติ พัสดุรอไว้ เว็บปรับรุ่นแล้วส่งเอง', async () => {
  const { m, c, end } = await start({ caps: [] });
  try {
    await c.procCall('apiItemSave', [{ cat_code: '101', item_name: 'แฟ้มสันกว้าง', unit: 'เล่ม' }]);
    await c.procCall('apiProcSaveVendor', [{ vendor_name: 'ร้านใหม่' }]);
    assert.strictEqual(await c.remote.tick(true), true, c.remote.st.error);
    assert.ok(m.st.pushes.some((p) => p.Vendor)); assert.ok(!m.st.pushes.some((p) => p.Item)); assert.ok(c.main.itemWait()['101-008']);
    await assert.rejects(c.handoverRelease(), /ส่งข้อมูลขึ้นเว็บไม่ครบ/, 'ส่งต่อเครื่องหลักไม่ได้ถ้าพัสดุยังไม่ขึ้นเว็บ');
    m.st.caps = ['item_upsert']; await c.remote.tick(true);
    assert.ok(m.st.pushes.some((p) => p.Item)); assert.deepStrictEqual(c.main.itemWait(), {});
  } finally { end(); }
});

test('ทะเบียน 2,000 รายการ งาน 1,000 งาน: เปิดหน้าทะเบียนไม่ถึงครึ่งวินาที', () => {
  const d = makeExport({ jobs: 1000 }), T = d.tables;
  for (let i = 1; i <= 2000; i++) T.Item.rows.push(T.Item.cols.map((c) => ({ item_code: '101-' + String(i).padStart(3, '0'), cat_code: '101', item_name: 'พัสดุ ' + i, unit: 'ชิ้น' }[c] || '')));
  const h = new GasHost({ load: (n) => (T[n] ? { cols: T[n].cols, rows: rowsOf(T[n]) } : null), now: () => Date.parse('2026-12-24T09:00:00+07:00'), env: 'test', props: { get: () => null, set: () => {} } });
  h.setUser({ username: 'officer1', roles: 'officer' }); h.api('apiItemAll', []);
  const t = Date.now(), r = h.api('apiItemAll', []); const ms = Date.now() - t;
  assert.ok(r.ok, r.error); assert.strictEqual(r.data.items.rows.length, 2002); assert.ok(ms < 500, ms + ' ms'); assert.strictEqual(r.data.unlisted.length, 4);
});

test('ประวัติการจัดซื้อของพัสดุ: รหัสตรงกัน หรือชื่อตรงกันเมื่อไม่มีรหัส และไฟล์ล่าสุดของหน้าทางลัด', async () => {
  const { c, end } = await start();
  try {
    const a = await c.procCall('apiProcSave', [JOB([{ item_code: '101-001', description: 'กระดาษ A4 80 แกรม', qty: 2, unit: 'รีม', unit_price: 120 }, { description: 'กระดาษ  A4 80 แกรม', qty: 1, unit: 'รีม', unit_price: 110, brand: 'ยี่ห้อ ก' }])]);
    await c.procCall('apiProcSave', [JOB([{ description: 'พู่กัน', qty: 1, unit: 'ด้าม', unit_price: 20 }])]);
    const h = await c.procCall('apiItemHistory', ['101-001', 'กระดาษ A4 80 แกรม']);
    assert.deepStrictEqual(h.map((r) => Number(r.unit_price)).sort(), [110, 120]); assert.strictEqual(h[0].proc_id, h[1].proc_id);
    assert.strictEqual((await c.procCall('apiItemHistory', ['', 'พู่กัน'])).length, 1);
    assert.strictEqual((await c.procCall('apiItemHistory', ['101-007', 'ปากกาลูกลื่น'])).length, 0);
    assert.ok(a);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-')); const { DocFs } = require('../src/main/docfs');
    const put = (r, t) => { const f = path.join(root, r); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); fs.utimesSync(f, t, t); };
    put('ปีงบประมาณ 2570/งาน ก/เก่า.docx', 1000); put('ปีงบประมาณ 2570/งาน ข/ใหม่.docx', 3000); put('ปีงบประมาณ 2570/งาน ข/กลาง.pdf', 2000);
    const d = new DocFs(Object.assign(Object.create(c), {}), {}); d.root = () => root;
    assert.deepStrictEqual((await d.call('recent', { n: 2 })).map((x) => x.n), ['ใหม่.docx', 'กลาง.pdf']);
  } finally { end(); }
});
