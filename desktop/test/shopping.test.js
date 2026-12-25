'use strict';
/** 0.15: บัญชีรายการจัดซื้อ (เอกสารภายใน) · ยี่ห้อต้องไม่ถึงเอกสารราชการ · ใบสั่งซื้อแยกทีละรายการเป็นค่าเริ่มต้น */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { fileURLToPath } = require('url');
const JSZip = require('jszip');
const engine = require('../src/main/docgen/engine'), shopping = require('../src/main/docgen/shopping');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');
const { assets, makeTemplate } = require('./fixtures/doc-assets');
const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };
const allXml = async (buf) => { const z = await JSZip.loadAsync(buf); let t = ''; for (const n of Object.keys(z.files)) if (/\.(xml|rels)$/.test(n)) t += await z.file(n).async('string'); return t; };
const FORMS = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'F10', 'F11', 'F12'];
const items = (n) => Array.from({ length: n }, (_, i) => ({ line_no: i + 1, description: 'พัสดุตัวอย่างชื่อยาว <ขนาด> & สี "น้ำเงิน" แบบที่ ' + (i + 1), qty: i + 1, unit: 'ชิ้น', unit_price: 10.5, brand: 'XBRAND', model: 'XMODEL-' + i, buy_note: 'XNOTE' }));
const bundle = (over, n) => ({ proc: Object.assign({ proc_id: 'PR1', subject: 'วัสดุสำนักงาน', fiscal_year: 2570, status: 'draft' }, over), items: items(n || 3), specs: [], committees: [], quotes: [] });
const EMPTY = { people: [], signers: [], config: { number_style: 'arabic' } };

test('รูปแบบใบสั่งซื้อ: ว่างหรือค่าเดิมที่ยังไม่มีใบสั่งซื้อ = แยกทีละรายการ · มีใบสั่งซื้อแล้วคงเป็นชุด · ติ๊กเองเป็นชุดเสมอ', () => {
  const m = engine.itemMode;
  assert.strictEqual(m({ item_mode: '', status: 'ordered' }), 'split');
  assert.strictEqual(m({ item_mode: 'set', status: 'draft' }), 'split');
  assert.strictEqual(m({ item_mode: 'set', status: 'requested' }), 'split');
  assert.strictEqual(m({ item_mode: 'set', status: 'requested' }, { F10: {} }), 'lot');
  ['ordered', 'inspected', 'issued'].forEach((s) => assert.strictEqual(m({ item_mode: 'set', status: s }), 'lot'));
  assert.strictEqual(m({ item_mode: 'lot', status: 'draft' }), 'lot');
  assert.strictEqual(m({ item_mode: 'split', status: 'issued' }), 'split');
});

test('ข้อมูลที่เข้าเอกสาร 12 แบบ: แยกตามรายการ และไม่มียี่ห้อ รุ่น หมายเหตุอยู่เลย', () => {
  const ctx = (o, n) => engine.core().buildDocContext(engine.makeData(bundle(o, n), {}, EMPTY));
  const a = ctx({}, 40); assert.strictEqual(a.loops.po.length, 40); assert.strictEqual(a.loops.issue.length, 40); assert.strictEqual(a.item_count, '40');
  const b = ctx({ item_mode: 'lot', po_line_desc: 'ชุดเครื่องเขียน', po_line_qty: '2', po_line_unit: 'กล่อง' }, 3);
  assert.strictEqual(b.loops.po.length, 1); assert.strictEqual(b.loops.po[0].desc, 'ชุดเครื่องเขียน'); assert.strictEqual(b.loops.po[0].unit, 'กล่อง'); assert.strictEqual(b.item_count, '1');
  [a, b].forEach((x) => assert.doesNotMatch(JSON.stringify(x), /XBRAND|XMODEL|XNOTE/));
  const src = bundle({ item_mode: 'set' }); engine.makeData(src, {}, EMPTY); assert.strictEqual(src.proc.item_mode, 'set', 'ไม่แก้ไขข้อมูลในฐาน');
});

test('บัญชีรายการจัดซื้อ: มียี่ห้อ รุ่น หมายเหตุ บอกว่าไม่ใช่เอกสารราชการ และ XML ไม่เสียเพราะอักขระพิเศษ', async () => {
  const c = shopping.content(engine.makeData(Object.assign(bundle({ project_id: 'A1' }, 40)), {}, EMPTY), { projects: [{ project_id: 'A1', owner_name: 'ครูตัวอย่าง' }], wishes: [] });
  assert.strictEqual(c.items.length, 40); assert.strictEqual(c.who, 'ครูตัวอย่าง');
  const x = await allXml(await shopping.build(c, '2026-12-24'));
  assert.match(x, /เอกสารใช้ภายใน ไม่ใช่เอกสารราชการ/); assert.match(x, /XBRAND/); assert.match(x, /XMODEL-39/); assert.match(x, /XNOTE/); assert.match(x, /<w:tblHeader\/>/);
  assert.match(x, /&lt;ขนาด&gt; &amp; สี &quot;น้ำเงิน&quot;/); assert.doesNotMatch(x, /<ขนาด>/);
  assert.notStrictEqual(shopping.sig(c), shopping.sig(Object.assign({}, c, { phone: '1' })));
});

test('ทำจากโปรแกรม: เก็บใน "ใช้ภายใน" ไม่ปนกับ 12 แบบหรือชุดรวม ไม่ส่งขึ้น Drive และรู้ว่าเก่ากว่าข้อมูล', async () => {
  const m = createMock(); m.st.users.officer1.must_change = false;
  const step = { F01: 1, F02: 1, F03: 1, F04: 2, F05: 2, F06: 3, F07: 3, F08: 3, F09: 3, F10: 3, F11: 4, F12: 5 }, body = await makeTemplate(['{{subject}} {{po.no}} {{po.desc}} {{line.desc}} {{issue.desc}}']);
  m.st.docAssets = Object.assign({}, await assets(), { templates: FORMS.map((k) => ({ form_key: k, form_name: 'แบบ ' + k, step: step[k], rev: 'r1', b64: body })) });
  const url = await m.listen(), root = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-s-')), dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-d-'));
  const c = new Client({ dataDir, secretBox: box, allowLocal: true, docRoot: root, pdf: { convert: async (jobs) => { jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF')); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; } } });
  const call = (n, ...a) => c.procCall(n, a);
  try {
    await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345');
    const j = { proc: { proc_id: '', subject: 'วัสดุสำนักงาน', reason: 'ใช้สอน', project_name: 'ทดสอบ', admin_group: 'วิชาการ', budget_source: 'อุดหนุน', budget_amount: 1200, tor_order_no: '1', delivery_days: 15, tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคา', responsible_unit: 'งานพัสดุ' },
      items: items(3), specs: ['background', 'objective', 'spec'].map((s) => ({ section: s, line_no: 1, text: 'ก' })), committees: [1, 2, 3].map((n) => ({ kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })), quotes: [] };
    const p = await call('apiProcSave', j), r = await call('apiProcGenerate', p.proc_id, 'shop'); await c.docs.idle();
    const f = fileURLToPath(r.files[0].url); assert.strictEqual(path.basename(path.dirname(f)), 'ใช้ภายใน'); assert.match(path.basename(f), /บัญชีรายการจัดซื้อ\.docx$/); assert.ok(fs.existsSync(f.replace(/docx$/, 'pdf')), 'มี PDF ด้วย');
    assert.match(await allXml(fs.readFileSync(f)), /XBRAND/);
    await call('apiProcGenerate', p.proc_id, 'all'); await c.docs.idle();
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const official = walk(root).filter((x) => /\.docx$/.test(x) && !/ใช้ภายใน/.test(x)); assert.ok(official.length >= 4 && official.some((x) => /ชุดรวม/.test(x)));
    for (const x of official) assert.doesNotMatch(await allXml(fs.readFileSync(x)), /XBRAND|XMODEL|XNOTE/, path.basename(x));
    let g = await call('apiProcGet', p.proc_id); assert.strictEqual(g.docs.SHOP.stale, false); assert.strictEqual(g.docs.F01.stale, false);
    const e = JSON.parse(JSON.stringify(j)); e.proc.proc_id = p.proc_id; e.baseRev = g.proc.rev; e.items[0].brand = 'YBRAND'; await call('apiProcSave', e);
    g = await call('apiProcGet', p.proc_id); assert.strictEqual(g.docs.SHOP.stale, true, 'เปลี่ยนยี่ห้อ ใบไปซื้อเก่ากว่าข้อมูล'); assert.strictEqual(g.docs.F01.stale, false, 'เปลี่ยนยี่ห้อ เอกสารราชการไม่ต้องจัดทำใหม่');
    await assert.rejects(call('apiProcUploadDocs', p.proc_id, ['SHOP']), /ไม่พบไฟล์/);
  } finally { c.shutdown(); await m.close(); }
});
