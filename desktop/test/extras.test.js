'use strict';
/** รุ่น 0.17: แฟ้มแนบ สมุดบันทึก สำเนาลงแฟลชไดรฟ์ รายงาน ชื่อที่แสดง และคำสั่งใหม่ของหน้าเอกสาร */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createMock } = require('./mock-gateway'), { Client } = require('../src/main/client'), { Attach, Notes, Pack, reportData, SET } = require('../src/main/extras'), { DocFs } = require('../src/main/docfs'), { MainDb } = require('../src/main/maindb');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() }, tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'px-' + (n || '')));
async function setup(o) {
  o = o || {}; const m = createMock(); m.st.fullExport = true; if (o.caps) m.st.caps = o.caps; m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer', 'head'], fails: 0, active: true, display_name: 'ครูหนึ่ง' };
  const url = await m.listen(), root = tmp('docs-'), c = new Client({ dataDir: tmp('data-'), secretBox: box, allowLocal: true });
  await c.start(); await c.saveSettings({ gatewayUrl: url, docRoot: root }); await c.login('admin1', 'Pass12345'); await c.migrateAll();
  const said = [], notes = new Notes(c), att = new Attach(c, { pickFiles: async () => [], tell: (t) => said.push(t) }), pack = new Pack(c, notes), id = c.store.allProcs()[0].proc.proc_id;
  return { m, c, root: c.docs.root(), notes, att, pack, id, said, end: () => { c.shutdown(); m.close(); } };
}
const file = (n, t) => { const f = path.join(tmp('src-'), n); fs.writeFileSync(f, t || n); return f; };

test('แฟ้มแนบ: ไม่ทับชื่อซ้ำ มีสำเนา นำออกไม่ลบ นำกลับได้ และออกนอกโฟลเดอร์ไม่ได้', async () => {
  const x = await setup();
  try {
    assert.deepStrictEqual((await x.att.call('list', { id: x.id })).files, []);
    const a = file('ใบเสนอราคา.pdf', 'หนึ่ง'), b = file('ใบเสนอราคา.pdf', 'สอง');
    assert.strictEqual(await x.att.call('add', { id: x.id, kind: 'ใบเสนอราคา', paths: [a, b, path.dirname(a)] }), 2);
    let l = await x.att.call('list', { id: x.id }); assert.deepStrictEqual(l.files.map((f) => f.n).sort(), ['ใบเสนอราคา (2).pdf', 'ใบเสนอราคา.pdf']); assert.strictEqual(l.lost.length, 0);
    const dir = path.join(x.root, ...l.rel.split('/')); assert.strictEqual(fs.readFileSync(path.join(dir, 'ใบเสนอราคา', 'ใบเสนอราคา (2).pdf'), 'utf8'), 'สอง');
    await x.att.call('add', { id: x.id, kind: 'ไม่รู้จัก', paths: [a] }); l = await x.att.call('list', { id: x.id }); assert.ok(l.files.some((f) => f.kind === 'อื่น ๆ'));
    await x.att.call('remove', { id: x.id, p: 'ใบเสนอราคา/ใบเสนอราคา.pdf' }); l = await x.att.call('list', { id: x.id }); assert.strictEqual(l.files.length, 2); assert.strictEqual(l.lost.length, 0); assert.ok(fs.existsSync(path.join(dir, 'ฉบับก่อนหน้า', 'ใบเสนอราคา.pdf')));
    fs.rmSync(path.join(dir, 'ใบเสนอราคา'), { recursive: true }); l = await x.att.call('list', { id: x.id }); assert.strictEqual(l.lost.length, 1); assert.strictEqual(await x.att.call('restore', { id: x.id }), 1); assert.strictEqual((await x.att.call('list', { id: x.id })).lost.length, 0);
    await assert.rejects(x.att.call('remove', { id: x.id, p: '../../../x' }), /นอกแฟ้มแนบ/); await assert.rejects(x.att.call('add', { id: x.id, kind: 'อื่น ๆ', paths: [path.join(dir, 'ไม่มี.pdf')] }), /ไม่พบไฟล์/);
  } finally { x.end(); }
});
test('บันทึก: อยู่ในฐานหลัก สำรองไปด้วย ไม่ส่งขึ้นเว็บ และเปิดใหม่ยังอยู่', async () => {
  const x = await setup();
  try {
    const n = await x.notes.call('save', { text: ' โทรหาร้าน ', due: '2026-12-26', job: x.id }); assert.strictEqual(n.text, 'โทรหาร้าน'); assert.strictEqual(n.by, 'ครูหนึ่ง');
    const e = await x.notes.call('save', { id: n.id, text: 'โทรหาร้านแล้ว', due: 'ไม่ใช่วันที่' }); assert.strictEqual(e.job, x.id); assert.strictEqual(e.due, ''); assert.strictEqual(e.at, n.at);
    await assert.rejects(x.notes.call('save', { text: '  ' }), /ยังไม่มีข้อความ/); await x.notes.call('day', { d: '2027-01-15', off: true, n: 'วันหยุดของโรงเรียน' }); await assert.rejects(x.notes.call('day', { d: '15/1/70', off: true }), /วันที่ไม่ถูกต้อง/);
    const old = await x.notes.call('remove', { id: n.id }); assert.strictEqual((await x.notes.all()).notes.length, 0); await x.notes.call('put', { note: old }); assert.strictEqual((await x.notes.all()).notes[0].text, 'โทรหาร้านแล้ว');
    assert.ok(!x.c.main.tables().some((t) => /^_x_/.test(t.name)), 'ไม่ลงทะเบียนเป็นตารางที่ส่งขึ้นเว็บ'); x.c.main.save();
    const again = await MainDb.open(path.dirname(x.c.main.file || path.join(x.c.dataDir, 'main.sqlite'))); const s = again.db.exec('SELECT text FROM _x_notes'); assert.strictEqual(s[0].values[0][0], 'โทรหาร้านแล้ว'); again.close();
  } finally { x.end(); }
});
test('สำเนาลงแฟลชไดรฟ์แล้วนำเข้าเครื่องอื่น: เอกสาร แฟ้มแนบ บันทึก ครบ ไม่ทับของใหม่กว่า', async () => {
  const x = await setup(), y = await setup(), usb = tmp('usb-');
  try {
    await x.att.call('add', { id: x.id, kind: 'ภาพตรวจรับ', paths: [file('ภาพ.jpg', 'รูป')] }); await x.notes.call('save', { text: 'บันทึกจากเครื่องเดิม' }); await x.notes.call('day', { d: '2027-01-15', off: true, n: 'หยุด' });
    let r = await x.pack.out(usb); const set = path.join(usb, SET); assert.ok(r.copied >= 1); assert.strictEqual(r.to, set); assert.ok(fs.existsSync(path.join(set, 'ฐานข้อมูล', 'main.sqlite')));
    const all = fs.readFileSync(path.join(set, 'ข้อมูลเฉพาะเครื่อง.json'), 'utf8'); assert.ok(!/enc:|pw_|token|Pass12345/.test(all), 'ไม่มีข้อมูลลับในไฟล์ของสำเนา');
    r = await x.pack.out(set); assert.strictEqual(r.copied, 0, 'ครั้งที่สองไม่คัดลอกซ้ำ และเลือกโฟลเดอร์ของสำเนาโดยตรงได้'); assert.strictEqual(r.to, set);
    await assert.rejects(x.pack.out(x.root), /นอกโฟลเดอร์เอกสาร/); await assert.rejects(y.pack.into(tmp('ว่าง-')), /ไม่พบสำเนา/);
    const inn = await y.pack.into(usb); assert.ok(inn.copied >= 1); assert.strictEqual(inn.notes, 1); assert.strictEqual((await y.notes.all()).days.length, 1); assert.strictEqual((await y.att.call('list', { id: y.id })).files.length, 1);
    const n = (await y.notes.all()).notes[0]; await y.notes.call('save', { id: n.id, text: 'แก้ในเครื่องใหม่แล้ว' }); const l = await y.att.call('list', { id: y.id }), f = path.join(y.root, ...l.rel.split('/'), 'ภาพตรวจรับ', 'ภาพ.jpg'); fs.writeFileSync(f, 'ใหม่กว่า'); fs.utimesSync(f, new Date(), new Date(Date.now() + 6e4));
    assert.strictEqual((await y.pack.into(usb)).notes, 0); assert.strictEqual((await y.notes.all()).notes[0].text, 'แก้ในเครื่องใหม่แล้ว'); assert.strictEqual(fs.readFileSync(f, 'utf8'), 'ใหม่กว่า');
    // วันละครั้ง: ปิดไว้ไม่ทำ · เปิดแล้วทำเมื่อข้ามวันและไดรฟ์เดิมอยู่
    const next = new Date(Date.now() + 864e5); assert.strictEqual(await x.pack.auto(next), ''); await x.c.saveSettings({ packAuto: true }); assert.strictEqual(await x.pack.auto(new Date()), ''); assert.match(await x.pack.auto(next), /ทำสำเนาประจำวัน/); fs.rmSync(usb, { recursive: true }); assert.strictEqual(await x.pack.auto(next), ''); assert.ok(!fs.existsSync(usb), 'ไดรฟ์ไม่อยู่ ไม่สร้างโฟลเดอร์ใหม่');
  } finally { x.end(); y.end(); }
});
test('ชื่อที่แสดง: เว็บรุ่นเดิมไม่ได้รับและไม่เขียนทับชื่อในเครื่อง · เว็บรุ่นใหม่ได้รับ · เว็บแก้ภายหลังใช้ของเว็บ', async () => {
  const name = (c) => c.main.rows('AppUsers').find((u) => u.username === 'admin1').display_name;
  let x = await setup();
  try {
    await x.c.setDisplayName('  ครูหนึ่ง   ใหม่ '); assert.strictEqual(x.c.state.user.display_name, 'ครูหนึ่ง ใหม่'); await assert.rejects(x.c.setDisplayName(' '), /ยังไม่ได้ระบุชื่อ/);
    await x.c.remote.tick(true); await x.c.remote.tick(true); assert.strictEqual(name(x.c), 'ครูหนึ่ง ใหม่'); assert.ok(!(x.m.st.pushes || []).some((p) => p.AppUsers && p.AppUsers.cols.includes('display_name')), 'เว็บเดิมไม่รับชื่อ จึงไม่ส่งไป');
    if (x.m.st.web) delete x.m.st.web.AppUsers; x.m.st.users.admin1.display_name = 'แก้จากเว็บ'; await x.c.remote.tick(true); assert.strictEqual(name(x.c), 'แก้จากเว็บ');
  } finally { x.end(); }
  x = await setup({ caps: ['item_upsert', 'user_name'] });
  try { await x.c.remote.tick(true); await x.c.setDisplayName('ชื่อใหม่'); await x.c.remote.tick(true); const p = x.m.st.pushes.filter((t) => t.AppUsers).pop().AppUsers; assert.ok(p.cols.includes('display_name')); assert.ok(!p.cols.includes('roles') && !p.cols.includes('active'), 'สิทธิ์ไม่ส่งขึ้นเว็บ'); assert.strictEqual(p.rows.find((r) => r[p.cols.indexOf('username')] === 'admin1')[p.cols.indexOf('display_name')], 'ชื่อใหม่'); } finally { x.end(); }
});
test('หน้าเอกสาร: ส่งออกไม่ทับ พิมพ์เฉพาะไฟล์ที่พิมพ์ได้ และเปิดเป็น PDF ใช้ฉบับที่ใหม่พอ', async () => {
  const x = await setup(), to = tmp('ex-'), got = { print: [], open: [] };
  try {
    fs.mkdirSync(path.join(x.root, 'ก'), { recursive: true }); fs.writeFileSync(path.join(x.root, 'ก', 'a.docx'), 'x'); fs.writeFileSync(path.join(x.root, 'ก', 'b.exe'), 'x'); fs.writeFileSync(path.join(to, 'a.docx'), 'ของเดิม');
    const d = new DocFs(x.c, { openable: /\.(docx|pdf)$/i, pickDir: async () => to, reveal: () => {}, open: async (p) => { got.open.push(p); return ''; }, print: async (f) => { got.print.push(...f); } });
    assert.strictEqual(await d.export(['ก/a.docx', 'ก']), 2); assert.strictEqual(fs.readFileSync(path.join(to, 'a.docx'), 'utf8'), 'ของเดิม'); assert.ok(fs.existsSync(path.join(to, 'a (2).docx')) && fs.existsSync(path.join(to, 'ก', 'a.docx')));
    assert.strictEqual(await d.print(['ก/a.docx', 'ก/b.exe']), 1); await assert.rejects(d.print(['ก/b.exe']), /พิมพ์ได้/); await assert.rejects(d.export(['../../etc']));
    x.c.docs.pdf = { convert: async (l) => { l.forEach((p) => fs.writeFileSync(p.dst, 'pdf')); return { ok: true }; } }; assert.strictEqual((await d.pdf('ก/a.docx')).made, true); assert.strictEqual((await d.pdf('ก/a.docx')).made, false); assert.strictEqual(got.open.length, 2);
  } finally { x.end(); }
});
test('ข้อมูลรายงาน: ยอดและวันครบกำหนด', async () => {
  const x = await setup(); try { const r = reportData(x.c); assert.ok(r.length >= 1); assert.ok(r.every((j) => typeof j.amt === 'number' && j.d && 'due' in j.d)); } finally { x.end(); }
});

test('บัญชีวัสดุมากับสำเนาลงแฟลชไดรฟ์: เครื่องใหม่ได้ครบ ของใหม่กว่าไม่ถูกทับ และย้ายข้อมูลจากเว็บซ้ำไม่ทำให้หาย', async () => {
  const x = await setup(), y = await setup(), usb = tmp('usb2-'), S = (c, op, ...a) => c.procCall('apiStock', [op, ...a]), docs = (c) => c.main.rows('StockDoc').length;
  try {
    await x.pack.out(usb); assert.strictEqual((await y.pack.into(usb)).stock, '', 'ยังไม่มีบัญชี ไม่ทำอะไร');
    await S(x.c, 'start', { start_date: '2026-10-01', last_R: '12', last_D: '11' }); x.c.main.markPush([]); const n = x.c.main.rows('StockSetting').length; assert.ok(n > 0);
    await x.pack.out(usb); let r = await y.pack.into(usb); assert.strictEqual(r.stock, 'in'); assert.strictEqual(y.c.main.rows('StockSetting').length, n); assert.strictEqual(docs(y.c), docs(x.c)); assert.deepStrictEqual((await S(y.c, 'all')).setting, (await S(x.c, 'all')).setting); assert.strictEqual((await y.pack.into(usb)).stock, 'same');
    await new Promise((z) => setTimeout(z, 1100)); await S(y.c, 'start', { start_date: '2026-10-01', last_R: '20', last_D: '11' }); assert.strictEqual((await y.pack.into(usb)).stock, 'older');
    const d = await y.c.remote.call('export_all', {}).catch(() => null); if (d) { const T = d.tables || (d.data && d.data.tables); if (T) { y.c.main.importAll({ tables: T, counts: {} }, { username: 'a', device: 'b', keep: require('../src/main/local/remote-link').STOCK_TABLES }); assert.strictEqual(y.c.main.rows('StockSetting').length, n, 'เว็บไม่มีตารางนี้ ของในเครื่องยังอยู่'); } else assert.fail('ไม่มีตาราง'); } else assert.fail('export_all ไม่ได้');
  } finally { x.end(); y.end(); }
});

test('ส่งต่อเครื่องหลักเมื่อมีบัญชีวัสดุ: ต้องทำสำเนาลงแฟลชไดรฟ์ให้เป็นปัจจุบันก่อน แล้วเครื่องใหม่นำเข้าได้', async () => {
  const x = await setup(), usb = tmp('usb3-');
  try {
    await x.c.procCall('apiStock', ['start', { start_date: '2026-10-01', last_R: '12', last_D: '11' }]);
    await assert.rejects(x.c.handoverRelease(), /ทำสำเนาลงแฟลชไดรฟ์ก่อน/); assert.ok(!x.c._readOnlyErr(), 'ยังทำงานต่อได้');
    await x.pack.out(usb); const r = await x.c.handoverRelease(); assert.ok(r.released || r.ok !== false);
    const c = new Client({ dataDir: tmp('new-'), secretBox: box, allowLocal: true }); await c.start(); await c.saveSettings({ gatewayUrl: x.c.settings.gatewayUrl, docRoot: tmp('nd-') }); await c.login('admin1', 'Pass12345'); await c.migrateAll();
    const p = new Pack(c, new Notes(c)); assert.strictEqual((await p.into(usb)).stock, 'in'); assert.ok(c.main.rows('StockSetting').length > 0); c.shutdown();
  } finally { x.end(); }
});
