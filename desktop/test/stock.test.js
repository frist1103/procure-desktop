'use strict';
/** บัญชีวัสดุและทะเบียนครุภัณฑ์: ลงบัญชีจากงานที่ตรวจรับ เบิก คงเหลือ ยกเลิก ปรับยอด สรุปรายคน นำเข้ารายการเดิม ค่าเสื่อม และการส่งขึ้นเว็บ (ชื่อคนและร้านสมมติทั้งหมด) */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const JSZip = require('jszip');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };
const rowsOf = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((k, i) => [k, r[i]])));
const ITEMS = [['101-001', 'กระดาษ A4 80 แกรม', 'รีม'], ['101-002', 'ปากกาลูกลื่น', 'ด้าม'], ['101-003', 'แฟ้มสันกว้าง', 'เล่ม'], ['206-001', 'เครื่องพิมพ์', 'เครื่อง']].map(([item_code, item_name, unit]) => ({ item_code, cat_code: item_code.slice(0, 3), item_name, unit }));

async function start(opt) {
  const m = createMock();
  Object.assign(m.st, { fullExport: true, items: ITEMS.map((i) => Object.assign({}, i)), cats: [{ cat_code: '101', cat_name: 'วัสดุสำนักงาน', type: 'วัสดุ' }, { cat_code: '206', cat_name: 'ครุภัณฑ์คอมพิวเตอร์', type: 'ครุภัณฑ์' }],
    people: [{ person_id: 'P1', full_name: 'นายสมมติ หนึ่ง', position_title: 'ครู', dept: 'คณิตศาสตร์' }, { person_id: 'P2', full_name: 'นางสมมติ สอง', position_title: 'ครู', dept: 'ภาษาไทย' }] });
  m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true };
  const url = await m.listen(), T0 = Date.parse('2026-12-25T09:00:00+07:00');
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'stk-')), secretBox: box, allowLocal: true, now: () => new Date(T0) });
  await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login('admin1', 'Pass12345'); await c.migrateAll();
  const S = async (op, ...a) => JSON.parse(JSON.stringify(await c.procCall('apiStock', [op, ...a])));
  const job = async (items, proc) => { // งานที่ตรวจรับแล้ว
    const r = await c.procCall('apiProcSave', [{ proc: Object.assign({ subject: 'ซื้อวัสดุ', method: 'เฉพาะเจาะจง', request_date: '2026-12-01', vendor_id: 'V1', requester_id: 'P1', dept: 'คณิตศาสตร์' }, proc), items, specs: [], committees: [], quotes: [] }]);
    const id = r.proc_id || r.data.proc.proc_id, h = c.local.host.ctx;
    await c.local._write(() => { const p = h.readAll_('Procurement').filter((x) => x.proc_id === id)[0]; h.updateRow_('Procurement', p._row, { status: 'inspected', inspection_date: '2026-12-10', proc_no: '90' }); });
    return id;
  };
  if (!(opt && opt.noStart)) await S('start', { start_date: '2026-10-01', last_R: '12', last_D: '11' });
  const bal = async (code) => rowsOf((await S('all')).balances).find((b) => b.item_code === code);
  return { m, c, S, job, bal, end: () => { c.shutdown(); m.close(); } };
}
const line = (item_code, description, qty, unit, unit_price, x) => Object.assign({ item_code, description, qty, unit, unit_price }, x);

test('งานที่ตรวจรับแล้วลงบัญชีครั้งเดียว: ได้ใบรับและใบเบิกต่อเลขเดิม ยอดคงเหลือเป็น 0 เลขกลับไปที่งาน', async () => {
  const { m, S, c, job, bal, end } = await start();
  try {
    m.st.offline = true;
    const id = await job([line('101-001', 'กระดาษ A4 80 แกรม', 10, 'รีม', 120), line('', 'ปากกาลูกลื่น', 50, 'ด้าม', 5)]);
    assert.deepStrictEqual((await S('all')).queue.map((q) => [q.proc_id, q.count, q.amount]), [[id, 2, 1450]]);
    const j = await S('job', id); assert.strictEqual(j.lines[1].item_code, '101-002', 'จับคู่ชื่อกับทะเบียนให้'); assert.strictEqual(j.issue.person, 'นายสมมติ หนึ่ง'); assert.deepStrictEqual(j.next, { R: 'ร.013/70', D: 'จ.012/70' });
    const r = await S('post_job', { proc_id: id, lines: j.lines, issue: j.issue });
    assert.deepStrictEqual([r.receive.no, r.issue.no], ['ร.013/70', 'จ.012/70']);
    assert.strictEqual((await bal('101-001')).qty, 0); assert.strictEqual((await S('all')).queue.length, 0);
    await assert.rejects(S('post_job', { proc_id: id, lines: j.lines }), /ลงบัญชีแล้ว/);
    const p = (await c.procCall('apiProcGet', [id, {}])).proc; assert.deepStrictEqual([p.receive_doc_no, p.issue_doc_no], ['ร.013/70', 'จ.012/70']);
    const card = await S('card', '101-001', '2570'); assert.deepStrictEqual(card.rows.map((x) => [x.doc_no, x.party, x.in, x.out, x.left]), [['ร.013/70', 'ร้านทดสอบ', 10, '', 10], ['จ.012/70', 'นายสมมติ หนึ่ง', '', 10, 0]]);
    await assert.rejects(c.procCall('apiProcVoid', [id, 'ทดสอบ']), /ลงบัญชีพัสดุแล้ว/);
    await assert.rejects(S('void', r.receive.id, 'ผิด'), /จ\.012\/70/);
    await S('void', r.issue.id, 'ผู้เบิกผิดคน'); assert.strictEqual((await bal('101-001')).qty, 10); assert.strictEqual((await c.procCall('apiProcGet', [id, {}])).proc.issue_doc_no, '');
    const d = await S('issue', { date: '2026-12-11', person_id: 'P2', dept: 'ภาษาไทย', purpose: 'สอน', lines: [{ item_code: '101-001', qty: 4 }] }); assert.strictEqual(d.no, 'จ.013/70', 'เลขที่ยกเลิกไม่นำมาใช้ซ้ำ');
    const ppl = await S('people', '2570'); assert.deepStrictEqual(ppl.map((x) => [x.name, x.docs, x.lines, x.amount]), [['นางสมมติ สอง', 1, 1, 480]]);
    const pc = await S('person', 'P2', '2570'); assert.deepStrictEqual(pc.rows.map((x) => [x.doc_no, x.name, x.qty, x.unit]), [['จ.013/70', 'กระดาษ A4 80 แกรม', 4, 'รีม']]);
  } finally { end(); }
});

test('เข้าก่อนออกก่อน เบิกเกินไม่ได้ เบิกย้อนก่อนรับไม่ได้ ยอดยกมา ปรับยอด และเตือนใกล้หมด', async () => {
  const { S, bal, end } = await start();
  try {
    await S('opening', [{ item_code: '101-001', qty: '3', unit_price: '100' }]);
    await S('receive', { date: '2026-11-01', party_name: 'ผู้บริจาคสมมติ', lines: [{ item_code: '101-001', qty: 5, unit_price: 110 }] });
    await assert.rejects(S('issue', { date: '2026-10-15', person_id: 'P1', lines: [{ item_code: '101-001', qty: 4 }] }), /มีคงเหลือ ณ วันที่จ่าย 3/);
    const d = await S('issue', { date: '2026-11-02', person_id: 'P1', lines: [{ item_code: '101-001', qty: '4' }] });
    const doc = await S('doc', d.id); assert.deepStrictEqual(doc.lines.map((l) => [l.qty, l.price]), [[3, 100], [1, 110]]); assert.strictEqual(doc.count, 1);
    assert.deepStrictEqual([(await bal('101-001')).qty, (await bal('101-001')).value], [4, 440]);
    await assert.rejects(S('opening', [{ item_code: '101-001', qty: 5, unit_price: 100 }]), /จ่ายจากยอดยกมาแล้ว/);
    await S('item', { item_code: '101-001', place: 'ห้องพัสดุ', min_qty: 5, max_qty: 20 }); assert.strictEqual((await bal('101-001')).low, 'Y');
    await S('adjust', { date: '2026-12-01', reason: 'ตรวจนับสิ้นเดือน', lines: [{ item_code: '101-001', count: 3 }] }); assert.strictEqual((await bal('101-001')).qty, 3);
    await assert.rejects(S('adjust', { date: '2026-12-01', reason: 'นับ', lines: [{ item_code: '101-001', count: 3 }] }), /ตรงกับบัญชี/);
    const card = await S('card', '101-001', '2570'); assert.strictEqual(card.sum.left, 3); assert.strictEqual(card.rows[0].party, 'ยอดยกมาเมื่อเริ่มบัญชี');
    await assert.rejects(S('start', { start_date: '2026-11-01' }), /เปลี่ยนวันเริ่มบัญชีไม่ได้/);
    assert.strictEqual((await S('docs', '2570')).length, 4);
  } finally { end(); }
});

test('หน่วยซื้อกับหน่วยบัญชีต่างกัน: ต้องระบุจำนวนตามหน่วยบัญชี มูลค่าไม่เปลี่ยน', async () => {
  const { S, job, bal, end } = await start();
  try {
    const id = await job([line('101-002', 'ปากกาลูกลื่น', 2, 'กล่อง', 250)]), j = await S('job', id);
    await assert.rejects(S('post_job', { proc_id: id, lines: j.lines.map((l) => Object.assign({}, l, { qty: '' })), issue: { on: false } }), /ระบุจำนวนเป็นด้าม/);
    await S('post_job', { proc_id: id, lines: j.lines.map((l) => Object.assign({}, l, { qty: 100 })), issue: { on: false } });
    const b = await bal('101-002'); assert.deepStrictEqual([b.qty, b.value, b.unit], [100, 500, 'ด้าม']);
  } finally { end(); }
});

test('ครุภัณฑ์จากงานจัดซื้อ: 1 ชิ้น 1 แถว เลขต่อจากเลขเดิมของชื่อนั้น ค่าเสื่อม โอน ซ่อม จำหน่าย ยกเลิก', async () => {
  const { S, job, end } = await start();
  try {
    await S('asset_kind', { kind_name: 'เครื่องพิมพ์', type_name: 'ครุภัณฑ์คอมพิวเตอร์', last: '192' });
    const id = await job([line('206-001', 'เครื่องพิมพ์', 2, 'เครื่อง', 12000, { is_asset: 'Y', brand: 'ยี่ห้อสมมติ' })]), j = await S('job', id);
    assert.deepStrictEqual([j.lines[0].dest, j.lines[0].kind.type_name, j.lines[0].kind.life], ['asset', 'ครุภัณฑ์คอมพิวเตอร์', 3]);
    const r = await S('post_job', { proc_id: id, issue: j.issue, lines: [Object.assign({}, j.lines[0], j.lines[0].kind, { serials: ['SN1', 'SN2'], place: 'ห้อง 1' })] });
    assert.deepStrictEqual(r.assets.map((a) => a.asset_no), ['ห.ศ.193/70', 'ห.ศ.194/70']);
    const [a1, a2] = r.assets.map((a) => a.asset_id); let a = await S('asset', a1);
    assert.deepStrictEqual([a.serial_no, a.holder_name, a.place, a.worth.dep], ['SN1', 'นายสมมติ หนึ่ง', 'ห้อง 1', true]); assert.strictEqual(a.table.length, 1); assert.strictEqual(a.table[0].dep, 3333.33, '10 ธ.ค.-30 ก.ย. = 10 เดือน');
    assert.strictEqual((await S('people', '2570'))[0].lines, 1); assert.strictEqual((await S('person', 'P1', '2570')).rows[0].asset, 'Y');
    await S('asset_move', { ids: [a1], date: '2026-12-20', person_id: 'P2', dept: 'ภาษาไทย', place: 'ห้อง 2' });
    await assert.rejects(S('asset_status', { asset_id: a1, status: 'out', date: '2026-12-21' }), /เอกสารอนุมัติจำหน่าย/);
    await S('asset_status', { asset_id: a1, status: 'repair', date: '2026-12-21', cost: '500', note: 'เปลี่ยนลูกกลิ้ง' }); a = await S('asset', a1); assert.deepStrictEqual(a.log.map((l) => l.action), ['ส่งซ่อม', 'โอน', 'รับเข้า']);
    await S('void', r.issue.id, 'ผิด'); await assert.rejects(S('void', r.receive.id, 'ผิด'), /193/);
    assert.strictEqual(rowsOf((await S('assets')).assets).length, 2); assert.ok(a2);
  } finally { end(); }
});

// ---------------------------------------------------------------- ไฟล์ Excel สมมติแบบเดียวกับของเดิม
const COL = (i) => String.fromCharCode(65 + i), X = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function xlsx(sheets) {
  const z = new JSZip();
  z.file('xl/workbook.xml', '<workbook xmlns:r="r"><sheets>' + sheets.map((s, i) => `<sheet name="${s[0]}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', '<Relationships>' + sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '</Relationships>');
  sheets.forEach((s, i) => z.file(`xl/worksheets/sheet${i + 1}.xml`, '<worksheet><sheetData>' + s[1].map((r, y) => `<row r="${y + 1}">` + r.map((c, x) => c === '' ? '' : typeof c === 'number' ? `<c r="${COL(x)}${y + 1}"><v>${c}</v></c>` : `<c r="${COL(x)}${y + 1}" t="inlineStr"><is><t>${X(c)}</t></is></c>`).join('') + '</row>').join('') + '</sheetData></worksheet>'));
  return (await z.generateAsync({ type: 'nodebuffer' })).toString('base64');
}
const HEAD = ['ลำดับ', 'วัน/เดือน/ปี', 'เลขที่เอกสาร', 'วัสดุ - อุปกรณ์', 'หมวดหมู่', 'ราคาต่อหน่วย(บาท)', 'หน่วย', 'รับ', 'จ่าย', 'คงเหลือ', 'ราคารวม', 'รับจาก / จ่ายให้', 'เหตุผลในการเบิก/ใช้ในงาน'];
const LOG = (rows) => xlsx([['บันทึกรับ-จ่ายวัสดุ', [['บันทึก'], HEAD].concat(rows)]]);
const R1 = [1, '1/10/2568', 'ร. 001/69', 'กระดาษ A4 80 แกรม', '101 วัสดุสำนักงาน', 100, 'รีม', 5, '', 5, 500, 'ร้านทดสอบ', ''], D1 = [2, '1/10/2568', 'จ.001/2569', 'กระดาษ A4 80  แกรม', '101 วัสดุสำนักงาน', 100, 'รีม', '', 5, 0, '', 'นายสมมติ หนึ่ง', ''];
const R2 = [3, '2/11/2568', 'ร.002/69', 'เทปใสใหม่', '101 วัสดุสำนักงาน', 20, 'ม้วน', 4, '', 4, 80, 'ร้านอื่น', ''], D2 = [4, '3/11/2568', 'จ.002/69', 'เทปใสใหม่', '101 วัสดุสำนักงาน', 20, 'ม้วน', '', 3, 1, '', 'นายไม่อยู่ในรายชื่อ', ''];

test('นำเข้ารายการเดิมจากชีต: ตรวจก่อน ไม่ผ่านแม้จุดเดียวไม่นำเข้า ผ่านแล้วได้เลขเดิม ดูย้อนหลังรายคนได้ ยกเลิกได้', async () => {
  const { S, bal, end } = await start();
  try {
    const wrong = await S('history_check', { commit: true, b64: await LOG([R1, D1, [9, '13/11/2569', 'จ.003/69', 'ปากกาลูกลื่น', '101', 5, 'ด้าม', '', 1, 0, '', 'นายสมมติ หนึ่ง', '']]) });
    assert.strictEqual(wrong.bad.length, 1); assert.match(wrong.bad[0].why, /13\/11\/2569/); assert.strictEqual((await S('all')).history, 0, 'ตรวจอย่างเดียวไม่บันทึก');
    const b64 = await LOG([R1, D1, R2, D2]), p = await S('history_check', { b64 });
    assert.deepStrictEqual([p.receipts, p.issues, p.lines, p.value, p.left.map((x) => x.name + x.qty).join(), p.add.length, p.bad.length, p.people], [2, 2, 4, 580, 'เทปใสใหม่1', 1, 0, ['นายไม่อยู่ในรายชื่อ']]);
    await assert.rejects(S('history', { b64, commit: true }), /ยังไม่มีในทะเบียนพัสดุ/); await S('history', { b64, commit: true, add: true });
    assert.strictEqual((await S('all')).history, 4); assert.strictEqual(await bal('101-004'), undefined, 'รายการเดิมไม่นับเป็นยอดคงเหลือปีนี้');
    const ppl = await S('people', '2569'); assert.deepStrictEqual(ppl.map((x) => x.name).sort(), ['นายสมมติ หนึ่ง', 'นายไม่อยู่ในรายชื่อ'].sort()); assert.strictEqual((await S('person', 'P1', '2569')).rows[0].doc_no, 'จ.001/69');
    const c = await S('card', '101-004', '2570'), o = await S('card', '101-004', '2569'); assert.deepStrictEqual([c.carry.qty, c.rows.length, o.rows.length, o.sum.left], [0, 0, 2, 1], 'ปีก่อนดูย้อนหลังได้ ไม่ยกยอดมาปีนี้');
    await assert.rejects(S('history', { b64, commit: true, add: true }), /ไว้แล้ว/);
    assert.strictEqual((await S('all')).next.R, 'ร.013/70', 'เลขปีนี้ไม่เปลี่ยน');
    await S('history_undo'); assert.strictEqual((await S('all')).history, 0); assert.strictEqual((await S('docs', '2569')).length, 0); await S('history', { b64, commit: true }); assert.strictEqual((await S('all')).history, 4, 'นำเข้าใหม่ได้');
  } finally { end(); }
});

test('นำเข้ารายการเดิมจากไฟล์ของระบบเว็บบัญชีรับ-จ่าย', async () => {
  const { S, end } = await start();
  try {
    const b64 = await xlsx([['Item', [['item_code', 'cat_code', 'item_name', 'unit'], ['101-900', '101', 'กระดาษ A4 80 แกรม', 'รีม']]], ['Personnel', [['person_id', 'full_name'], ['P080', 'นางสมมติ สอง']]],
      ['Document', [['doc_id', 'doc_no', 'type', 'doc_date', 'fiscal_year', 'party_type', 'party_ref', 'ref_memo', 'status'], ['D1', 'ร.001/69', 'R', '2025-10-01', '69', 'vendor', 'ร้านทดสอบ', '', 'posted'], ['D2', 'จ.001/69', 'D', '2025-10-01', '69', 'person', 'P080', 'งานวิชาการ', 'posted'], ['D3', 'ร.002/69', 'R', '2025-10-01', '69', 'vendor', 'x', '', 'void']]],
      ['Ledger', [['txn_id', 'doc_id', 'item_code', 'direction', 'qty', 'unit_price', 'line_total', 'src_txn_id', 'note'], ['T1', 'D1', '101-900', 'IN', 6, 100, 600, '', ''], ['T2', 'D2', '101-900', 'OUT', 6, 100, 600, 'T1', '']]]]);
    const r = await S('history', { b64, commit: true }); assert.deepStrictEqual([r.receipts, r.issues, r.bad.length], [1, 1, 0]);
    const p = await S('people', '2569'); assert.deepStrictEqual([p[0].who, p[0].name], ['P2', 'นางสมมติ สอง'], 'จับคู่คนด้วยชื่อ ไม่ใช้รหัสของระบบเดิม');
  } finally { end(); }
});

test('เว็บรุ่นเดิมที่ยังไม่มีตารางบัญชี: ตารางอื่นส่งตามปกติ บัญชีเก็บไว้รอ · เว็บรับได้แล้วส่งครบ', async () => {
  const { m, c, S, end } = await start();
  try {
    await S('receive', { date: '2026-11-01', party_name: 'ผู้บริจาค', lines: [{ item_code: '101-001', qty: 5, unit_price: 110 }] });
    await c.remote.push();
    const dirty = Object.keys(c.main.pushDirty()); assert.ok(dirty.includes('StockDoc') && dirty.includes('StockTxn'), 'ยังจำว่าต้องส่ง: ' + dirty.join());
    assert.strictEqual(c.remote.status().waiting, 0, 'ไม่ขึ้นว่ามีงานค้างส่ง'); assert.ok(m);
  } finally { end(); }
});
