'use strict';
/** 0.14: จัดทำเอกสารใหม่ต้องได้ฉบับใหม่ทุกครั้ง · ไฟล์เปิดค้าง · โฟลเดอร์เปลี่ยนชื่อ · รู้ว่าฉบับไหนเก่ากว่าข้อมูล · รายการไฟล์หน้าเอกสาร · บันทึกการทำงาน */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { fileURLToPath } = require('url');
const JSZip = require('jszip');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');
const { assets } = require('./fixtures/doc-assets');
const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };
const P = (u) => fileURLToPath(u);
const readDoc = async (u) => (await JSZip.loadAsync(fs.readFileSync(P(u)))).file('word/document.xml').async('string');
const tor = (over, item) => ({
  proc: Object.assign({ proc_id: '', subject: 'ซื้อกระดาษ A4', reason: 'ใช้ในงานสอน', project_name: 'โครงการทดสอบ', admin_group: 'วิชาการ', budget_amount: 5000, tor_order_no: '12', budget_source: 'เงินบำรุง', delivery_days: 15,
    tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคาจากท้องตลาด', responsible_unit: 'งานพัสดุ' }, over || {}),
  items: [{ description: item || 'กระดาษ A4', qty: 10, unit: 'รีม', unit_price: 120 }],
  specs: [{ section: 'background', seq: 1, text: 'ความเป็นมา' }, { section: 'objective', seq: 1, text: 'เพื่อใช้' }, { section: 'spec', seq: 1, text: 'A4 80 แกรม' }],
  committees: [1, 2, 3].map((n) => ({ kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })), quotes: []
});
async function setup(convert) {
  const m = createMock(); m.st.users.officer1.must_change = false; m.st.docAssets = await assets();
  const url = await m.listen(), root = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-docs-')), events = [], calls = [], act = [], dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-d-'));
  const ok = async (jobs) => { jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF ' + fs.statSync(j.src).size)); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; };
  const c = new Client({ dataDir, secretBox: box, allowLocal: true, docRoot: root, pdf: { convert: (jobs) => { calls.push(jobs); return (convert || ok)(jobs, calls.length, ok); } }, onDocJob: (j) => events.push(JSON.parse(JSON.stringify(j))), onActivity: (a) => act.push(a) });
  await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345');
  const call = (n, ...a) => c.procCall(n, a);
  const edit = async (p, over, item) => { const j = tor(over, item); j.proc.proc_id = p.proc_id; j.baseRev = p.rev; return call('apiProcSave', j); };
  return { m, c, root, events, calls, act, call, edit, dataDir, end: async () => { c.shutdown(); await m.close(); } };
}

test('แก้ไขข้อมูลแล้วจัดทำใหม่ระหว่างที่ PDF ชุดเดิมยังทำอยู่: ได้ฉบับใหม่ทันที และผลของชุดเก่าไม่มาทับ', async () => {
  let open; const gate = new Promise((r) => { open = r; });
  const x = await setup(async (jobs, n, ok) => { if (n === 1) await gate; return ok(jobs); });
  try {
    let p = await x.call('apiProcSave', tor());
    await x.call('apiProcGenerate', p.proc_id, 1);
    p = await x.edit(p, { subject: 'ซื้อกระดาษสีชมพู' }, 'กระดาษสีชมพู');
    const r2 = await x.call('apiProcGenerate', p.proc_id, 1);
    assert.ok(!r2.again, 'ต้องเป็นชุดใหม่');
    assert.match(await readDoc(r2.files[0].url), /ชมพู/, 'ได้ข้อมูลใหม่ทันทีแม้ PDF เก่ายังไม่เสร็จ');
    const same = await x.call('apiProcGenerate', p.proc_id, 1);
    assert.strictEqual(same.again, true, 'ข้อมูลเหมือนเดิม กดซ้ำได้ชุดเดิม');
    open(); await x.c.docs.idle();
    assert.deepStrictEqual(x.events.map((e) => e.phase), ['working', 'word-ready', 'working', 'word-ready', 'dropped', 'done']);
    const d = await x.call('apiProcGet', p.proc_id);
    for (const f of ['F01', 'F02', 'F03']) { if (f !== 'F02') assert.match(await readDoc(d.docs[f].url), /ชมพู/, f + ' เป็นฉบับใหม่'); assert.ok(d.docs[f].pdf_url && fs.existsSync(P(d.docs[f].pdf_url)), f + ' มี PDF'); assert.strictEqual(d.docs[f].stale, false); }
    // แก้หลังทุกอย่างเสร็จ
    p = await x.edit(p, { subject: 'ซื้อกระดาษสีฟ้า' }, 'กระดาษสีฟ้า');
    const r3 = await x.call('apiProcGenerate', p.proc_id, 1);
    assert.match(await readDoc(r3.files[0].url), /สีฟ้า/); await x.c.docs.idle();
    assert.strictEqual(x.c.docs.active(), 0);
  } finally { await x.end(); }
});

test('ทำขั้นเดียวแล้วทำทั้งชุดต่อทันที: PDF ของขั้นไม่ทับลิงก์ของชุดใหม่ และไม่ทำซ้ำ', async () => {
  let open; const gate = new Promise((r) => { open = r; });
  const x = await setup(async (jobs, n, ok) => { if (n === 1) await gate; return ok(jobs); });
  try {
    const p = await x.call('apiProcSave', tor());
    await x.call('apiProcGenerate', p.proc_id, 1);
    const all = await x.call('apiProcGenerate', p.proc_id, 'all');
    open(); await x.c.docs.idle();
    const d = await x.call('apiProcGet', p.proc_id);
    assert.strictEqual(d.docs.F01.url, all.docs.F01.url); assert.ok(d.docs.F01.pdf_url);
  } finally { await x.end(); }
});

test('Word หรือ PDF ฉบับเก่าเปิดค้างอยู่ (ย้ายไม่ได้): ได้ฉบับใหม่เป็นอีกชื่อ แล้วรอบหน้ากลับมาใช้ชื่อเดิม', async () => {
  const x = await setup(); const real = fs.renameSync; let lock = [];
  fs.renameSync = (a, b) => { if (lock.some((f) => f === a)) { const e = new Error('EBUSY: resource busy or locked'); e.code = 'EBUSY'; throw e; } return real(a, b); };
  try {
    let p = await x.call('apiProcSave', tor());
    const r1 = await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    const d1 = await x.call('apiProcGet', p.proc_id);
    lock = [P(d1.docs.F02.url), P(d1.docs.F01.pdf_url)];
    p = await x.edit(p, { tor_order_no: '777' });
    const r2 = await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    assert.match(r2.files[1].name, /ฉบับใหม่ \d{4}/); assert.match(await readDoc(r2.files[1].url), /777/);
    const d2 = await x.call('apiProcGet', p.proc_id);
    assert.ok(['F01', 'F02', 'F03'].every((f) => d2.docs[f].pdf_url && fs.existsSync(P(d2.docs[f].pdf_url))), 'PDF ครบทุกแบบ แม้ไฟล์เดิมเปิดค้างอยู่');
    assert.match(path.basename(P(d2.docs.F01.pdf_url)), /ฉบับใหม่/);
    assert.match(x.events[x.events.length - 1].note, /เปิดค้างอยู่/);
    lock = [];
    p = await x.edit(p, {});
    const r3 = await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    assert.strictEqual(r3.files[0].name, r1.files[0].name);
    const dir = path.dirname(P(r3.files[0].url)), left = fs.readdirSync(dir).filter((n) => /F0[12]/.test(n));
    assert.deepStrictEqual(left.filter((n) => /ฉบับใหม่/.test(n)), [], 'ไฟล์ชื่อสำรองถูกเก็บเข้าฉบับก่อนหน้า');
  } finally { fs.renameSync = real; await x.end(); }
});

test('แก้ชื่องานแล้วทำแค่ขั้นเดียว: โฟลเดอร์เปลี่ยนชื่อ เอกสารขั้นอื่นยังเปิดได้ · โฟลเดอร์ถูกใช้อยู่ก็ยังทำได้', async () => {
  const x = await setup(); const real = fs.renameSync;
  try {
    let p = await x.call('apiProcSave', tor());
    await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    // ชื่อเปลี่ยนโดยไม่ได้ทำ F01-F03 ใหม่: กดเปิดโฟลเดอร์อย่างเดียวก็ย้ายชื่อโฟลเดอร์
    p = await x.edit(p, { subject: 'ซื้อกระดาษสีชมพู' });
    const dir = x.c.docs.jobFolder(p.proc_id); assert.match(dir, /สีชมพู/);
    let d = await x.call('apiProcGet', p.proc_id);
    assert.ok(['F01', 'F02', 'F03'].every((f) => fs.existsSync(P(d.docs[f].url)) && fs.existsSync(P(d.docs[f].pdf_url))));
    assert.strictEqual(d.docs.F01.stale, true, 'ชื่องานอยู่ในเอกสาร จึงบอกว่าเก่ากว่าข้อมูล');
    fs.renameSync = (a, b) => { if (a === dir) { const e = new Error('EPERM'); e.code = 'EPERM'; throw e; } return real(a, b); };
    p = await x.edit(p, { subject: 'ซื้อกระดาษสีฟ้า' });
    const r = await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    assert.strictEqual(P(r.folderUrl), dir); assert.match(await readDoc(r.files[0].url), /สีฟ้า/);
  } finally { fs.renameSync = real; await x.end(); }
});

test('รู้ว่าเอกสารแบบไหนเก่ากว่าข้อมูล แม้ปิดโปรแกรมแล้วเปิดใหม่ · แก้กลับค่าเดิมก็หายไป', async () => {
  const x = await setup();
  try {
    let p = await x.call('apiProcSave', tor());
    await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    let d = await x.call('apiProcGet', p.proc_id);
    assert.deepStrictEqual(['F01', 'F02', 'F03'].map((f) => d.docs[f].stale), [false, false, false]);
    p = await x.edit(p, { requester_id: 'P9' }); // ช่องของขั้นเบิก ไม่อยู่ในเอกสารขั้น TOR
    assert.deepStrictEqual(Object.values(await x.call('apiProcStale', p.proc_id)), [false, false, false]);
    p = await x.edit(p, { tor_order_no: '99' });
    x.c.shutdown();
    const c2 = new Client({ dataDir: x.dataDir, secretBox: box, allowLocal: true, docRoot: x.root }); await c2.start();
    d = await c2.procCall('apiProcGet', [p.proc_id]);
    assert.ok(['F01', 'F02', 'F03'].some((f) => d.docs[f].stale) && !['F01', 'F02', 'F03'].every((f) => d.docs[f].stale), 'เฉพาะแบบที่พิมพ์เลขคำสั่ง');
    const j = tor(); j.proc.proc_id = p.proc_id; j.baseRev = p.rev; await c2.procCall('apiProcSave', [j]);
    assert.ok(Object.values(await c2.procCall('apiProcStale', [p.proc_id])).every((v) => v === false));
    const log = c2.act.list(); assert.ok(log.some((a) => a.kind === 'word' && a.state === 'ok'), 'บันทึกการทำงานยังอยู่หลังเปิดใหม่');
    c2.shutdown();
  } finally { await x.m.close(); }
});

test('หน้าเอกสาร: เห็นเอกสารของระบบและไฟล์ที่คนวางเพิ่ม ไม่เห็นฉบับก่อนหน้า', async () => {
  const x = await setup();
  try {
    let p = await x.call('apiProcSave', tor());
    await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    p = await x.edit(p, {}, 'กระดาษสีชมพู'); await x.call('apiProcGenerate', p.proc_id, 1); await x.c.docs.idle();
    const dir = x.c.docs.jobFolder(p.proc_id);
    fs.writeFileSync(path.join(dir, 'ใบเสนอราคา.jpg'), 'x'); fs.mkdirSync(path.join(dir, 'สแกน')); fs.writeFileSync(path.join(dir, 'สแกน', 'ลงนามแล้ว.pdf'), 'x'); fs.writeFileSync(path.join(dir, '~$x.docx'), 'x');
    fs.mkdirSync(path.join(x.root, 'ปีงบประมาณ 2569', 'งานเก่าทำมือ'), { recursive: true }); fs.writeFileSync(path.join(x.root, 'ปีงบประมาณ 2569', 'งานเก่าทำมือ', 'a.xlsx'), 'x');
    const { DocFs } = require('../src/main/docfs'), opened = [], shown = [];
    const d = new DocFs(x.c, { open: async (q) => { opened.push(q); return ''; }, reveal: (q) => shown.push(q), clip: async () => {}, openable: /\.(docx|pdf|xlsx|jpg)$/i });
    const top = await d.list(''); assert.deepStrictEqual(top.items.map((y) => y.n).sort(), ['ปีงบประมาณ 2569', 'ปีงบประมาณ 2570']);
    const year = await d.list('ปีงบประมาณ 2570'), me = year.items.find((y) => y.id === p.proc_id); assert.ok(me, 'โฟลเดอร์งานรู้ว่าเป็นงานไหน');
    const inside = await d.list(me.r); assert.strictEqual(inside.job, p.proc_id); assert.ok(inside.items.some((y) => y.n === 'ใบเสนอราคา.jpg') && !inside.items.some((y) => /^~|^\.proc/.test(y.n)));
    const forms = (await d.search({ q: '', rel: '', form: 'F01' })).items; assert.deepStrictEqual(forms.map((y) => path.extname(y.n)).sort(), ['.docx', '.pdf'], 'ไม่นับฉบับก่อนหน้า');
    assert.deepStrictEqual((await d.search({ q: '', rel: '', form: 'other' })).items.map((y) => y.n).sort(), ['a.xlsx', 'ลงนามแล้ว.pdf', 'ใบเสนอราคา.jpg'].sort());
    assert.ok((await d.search({ q: 'ชมพู', rel: '' })).items.some((y) => y.r === me.r), 'ค้นด้วยชื่อพัสดุ');
    assert.deepStrictEqual(await d.go('"' + path.join(dir, 'ใบเสนอราคา.jpg') + '"', ''), { rel: me.r, file: 'ใบเสนอราคา.jpg' });
    assert.deepStrictEqual(await d.go('งานเก่าทำมือ', 'ปีงบประมาณ 2569'), { rel: 'ปีงบประมาณ 2569/งานเก่าทำมือ' });
    await assert.rejects(d.go('999/2570', ''), /ไม่พบงานเลขที่ 999/); await assert.rejects(d.list('../..'), (e) => e.code === 'OUTSIDE'); await assert.rejects(d.go('../../..', ''), (e) => e.code === 'NOT_FOUND');
    if (process.platform !== 'win32') { fs.symlinkSync(require('os').tmpdir(), path.join(dir, 'ทางลัด')); await assert.rejects(d.list(me.r + '/ทางลัด'), (e) => e.code === 'OUTSIDE', 'ทางลัดที่ชี้ออกนอกโฟลเดอร์'); fs.unlinkSync(path.join(dir, 'ทางลัด')); }
    await d.open(me.r + '/ใบเสนอราคา.jpg'); assert.strictEqual(opened.length, 1); fs.writeFileSync(path.join(dir, 'x.bat'), 'x'); await d.open(me.r + '/x.bat'); assert.ok(opened.length === 1 && shown.length === 1, 'ไฟล์ที่รันได้ไม่ถูกเปิด');
    fs.rmSync(path.join(dir, 'ใบเสนอราคา.jpg')); await assert.rejects(d.open(me.r + '/ใบเสนอราคา.jpg'), (e) => e.code === 'NOT_FOUND');
    const row = (await x.call('apiProcList', '', {})).rows[0]; assert.match(row.items_text, /ชมพู/); assert.ok('created_at' in row);
  } finally { await x.end(); }
});

test('บันทึกการทำงาน: เริ่ม จบ รวมเรื่องซ้ำ และบอกว่าค้างตรงไหนเมื่อโปรแกรมปิดกลางคัน', async () => {
  const { Activity } = require('../src/main/activity');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'act-')), 'logs', 'a.log'), seen = [];
  const a = new Activity({ file, onChange: (i) => seen.push(i.state) });
  await a.run('save', 'บันทึกงาน “ก”', async () => 1); await a.run('save', 'บันทึกงาน “ก”', async () => 1);
  await assert.rejects(a.run('push', 'ส่งสำเนา', async () => { throw new Error('ไม่มีอินเทอร์เน็ต'); }));
  a.start('sync', 'อ่าน', { quiet: true }).ok();
  a.start('pdf', 'จัดทำ PDF', { long: true, detail: 'กำลังเปิด Word' });
  assert.deepStrictEqual(a.list().map((i) => [i.title, i.state, i.n || 1]), [['บันทึกงาน “ก”', 'ok', 2], ['ส่งสำเนา', 'bad', 1], ['จัดทำ PDF', 'run', 1]]);
  const b = new Activity({ file });
  assert.deepStrictEqual(b.list().map((i) => i.state), ['ok', 'bad', 'cut']);
});
