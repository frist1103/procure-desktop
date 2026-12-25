'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const JSZip = require('jszip');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');

const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };

const { assets } = require('./fixtures/doc-assets');
async function setup(withAssets, pdfOverride) {
  const m = createMock(); m.st.users.officer1.must_change = false;
  if (withAssets !== false) m.st.docAssets = await assets();
  const url = await m.listen();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-docs-'));
  const pdfCalls = [];
  const fakePdf = { convert: async (jobs) => { pdfCalls.push(jobs); jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF')); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; } };
  const events = [];
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-d-')), secretBox: box, allowLocal: true, docRoot: root, pdf: pdfOverride || fakePdf, onDocJob: (j) => events.push(j) });
  await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345');
  return { m, c, root, pdfCalls, events, call: (n, ...a) => c.procCall(n, a) };
}
const readDoc = async (file) => (await JSZip.loadAsync(fs.readFileSync(file))).file('word/document.xml').async('string');
const tor = () => ({
  proc: { proc_id: '', subject: 'ซื้อกระดาษ A4', reason: 'ใช้ในงานสอน', project_name: 'โครงการทดสอบ', admin_group: 'วิชาการ', budget_amount: 5000, tor_order_no: '12', budget_source: 'เงินบำรุง', delivery_days: 15,
    tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคาจากท้องตลาด', responsible_unit: 'งานพัสดุ' },
  items: [{ description: 'กระดาษ A4', qty: 10, unit: 'รีม', unit_price: 120 }],
  specs: [{ section: 'background', seq: 1, text: 'ความเป็นมา' }, { section: 'objective', seq: 1, text: 'เพื่อใช้' }, { section: 'spec', seq: 1, text: 'A4 80 แกรม' }],
  committees: [1, 2, 3].map((n) => ({ kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })), quotes: []
});

test('จัดทำเอกสารขั้น 1 ในเครื่อง: เติมข้อมูล ตั้งชื่อโฟลเดอร์/ไฟล์เหมือนเว็บ จัดทำ PDF และแสดงในแผงข้าง', async () => {
  const { m, c, root, pdfCalls, call } = await setup();
  try {
    const p = await call('apiProcSave', tor());
    const r = await call('apiProcGenerate', p.proc_id, 1);
    assert.deepStrictEqual(r.files.map((f) => f.form_key), ['F01', 'F02', 'F03']);
    const folder = path.join(root, 'ปีงบประมาณ 2570', 'ทดสอบ ร่าง ' + p.proc_id + ' ซื้อกระดาษ A4');
    const f1 = path.join(folder, '1 กำหนด TOR', 'ทดสอบ ร่าง ' + p.proc_id + ' F01 บันทึกขออนุมัติ TOR.docx');
    assert.ok(fs.existsSync(f1), 'มีไฟล์ F01');
    const x = await readDoc(f1);
    assert.ok(x.includes('เรื่อง กระดาษ A4'), 'ตัดคำว่า ซื้อ ซ้ำ เหมือนเว็บ');
    assert.ok(x.includes('ประธาน นายทดสอบ หนึ่ง'), 'ชื่อกรรมการจากข้อมูลบุคลากร');
    assert.ok(x.includes('TH SarabunPSK'), 'เลขอารบิก → เปลี่ยนฟอนต์เหมือนเว็บ');
    assert.strictEqual(r.pdfPending, true); assert.ok(/กำลังจัดทำ PDF/.test(r.note), 'คืนผลทันทีที่ได้ Word');
    await c.docs.idle();
    assert.strictEqual(pdfCalls[0].length, 3);
    const g = await call('apiProcGet', p.proc_id, {});
    assert.ok(g.docs.F01 && g.docs.F01.url.startsWith('file://')); assert.ok(g.folderUrl.startsWith('file://'));
    assert.ok(g.docs.F01.pdf_url.startsWith('file://'), 'PDF ที่ทำเบื้องหลังบันทึกลงงานแล้ว');
    // ส่งขึ้น Drive: ใช้ PDF หากมี
    const u = await call('apiProcUploadDocs', p.proc_id, ['F01', 'F02', 'F03']);
    assert.strictEqual(u.count, 3); assert.ok(m.st.uploads.every((x) => /\.pdf$/.test(x.file_name) && x.proc_id === p.proc_id));
    // ขั้น 2 ยังออกไม่ได้ (ไม่มีเลขขอซื้อ)
    await assert.rejects(call('apiProcGenerate', p.proc_id, 2), /ยังขาดข้อมูล.*เลขที่ขอซื้อ/);
  } finally { c.shutdown(); await m.close(); }
});

test('ได้เลขแล้วออกใหม่: เปลี่ยนชื่อโฟลเดอร์เป็นเลขงาน ฉบับเดิมย้ายไป "ฉบับก่อนหน้า" ใช้แม่แบบในเครื่องตอนออฟไลน์', async () => {
  const { m, c, root, call } = await setup();
  let closed = false;
  try {
    const p = await call('apiProcSave', tor());
    await call('apiProcGenerate', p.proc_id, 1);
    const j = tor(); j.proc.proc_id = p.proc_id; j.proc.request_date = '2026-12-22'; j.baseRev = p.rev;
    const ok = await call('apiProcConfirm', j, 2);
    assert.strictEqual(ok.confirmed, true);
    const r2 = await call('apiProcGenerate', p.proc_id, 2);
    const no = ('000' + ok.proc.proc_no).slice(-3) + '-2570';
    const folder = path.join(root, 'ปีงบประมาณ 2570', 'ทดสอบ ' + no + ' ซื้อกระดาษ A4');
    assert.ok(fs.existsSync(path.join(folder, '1 กำหนด TOR')), 'โฟลเดอร์ร่างเดิมถูกเปลี่ยนชื่อมาใช้ต่อ');
    const x = await readDoc(path.join(folder, '2 ขอซื้อ', 'ทดสอบ ' + no + ' F04 บันทึกรายงานขอซื้อ.docx'));
    assert.ok(x.includes('ที่ ' + ok.proc.proc_no + '/2570')); assert.ok(x.includes('1,200.00')); assert.ok(x.includes('หนึ่งพันสองร้อยบาทถ้วน'));
    assert.deepStrictEqual(r2.files[0].missing, ['nofield']);
    const calls = m.st.docAssetCalls;
    // ออฟไลน์: ใช้แม่แบบที่เก็บไว้ ออกซ้ำแล้วฉบับเดิมไป "ฉบับก่อนหน้า"
    await m.close(); closed = true;
    c.docs.store.get('doc_assets').at = 0; // บังคับให้ลองดึงใหม่ → ดึงไม่ได้ → ใช้ของเดิม
    const a = c.store.get('doc_assets'); a.at = 0; c.store.set('doc_assets', a);
    await call('apiProcGenerate', p.proc_id, 2);
    const prev = fs.readdirSync(path.join(folder, '2 ขอซื้อ', 'ฉบับก่อนหน้า'));
    assert.ok(prev.some((n) => /F04 บันทึกรายงานขอซื้อ \(ฉบับ .+\)\.docx$/.test(n)), 'มีฉบับก่อนหน้า');
    assert.strictEqual(m.st.docAssetCalls, calls);
  } finally { c.shutdown(); if (!closed) await m.close(); }
});

test('ส่งแม่แบบซ้ำเฉพาะที่เปลี่ยน และแจ้งชัดเมื่อประตูยังไม่มีคำสั่ง doc_assets', async () => {
  const { m, c, call } = await setup();
  try {
    await c.docs.refreshAssets();
    m.st.docAssets.templates[3].rev = 'r2';
    const before = JSON.stringify(c.store.get('doc_assets').templates.map((t) => t.b64.length));
    let sent = null; const orig = m.st.docAssets;
    const a = await c.docs.refreshAssets();
    assert.strictEqual(a.templates.filter((t) => t.b64).length, 5); assert.ok(before);
    m.st.docAssets = null;
    await assert.rejects(c.docs.refreshAssets(), /ยังไม่มีคำสั่งดึงแม่แบบ/);
    void sent; void orig;
  } finally { c.shutdown(); await m.close(); }
  const s2 = await setup(false);
  try {
    const p = await s2.call('apiProcSave', tor());
    await assert.rejects(s2.call('apiProcGenerate', p.proc_id, 1), /ยังไม่มีคำสั่งดึงแม่แบบ/);
  } finally { s2.c.shutdown(); await s2.m.close(); }
});

test('PDF ไม่สำเร็จ: ได้ Word ข้อความบนจอสั้น รายละเอียดอยู่ในไฟล์บันทึก', async () => {
  const badPdf = { convert: async () => ({ ok: false, results: [], error: 'Word จัดทำ PDF ไม่สำเร็จ', detail: 'RAW-POWERSHELL-DETAIL' }) };
  const { m, c, call, events } = await setup(true, badPdf);
  try {
    const p = await call('apiProcSave', tor());
    await call('apiProcGenerate', p.proc_id, 1);
    await c.docs.idle();
    const done = events.filter((e) => e.phase === 'done').pop();
    assert.ok(/^ได้ไฟล์ Word แล้ว แต่จัดทำ PDF ได้ 0 จาก 3 ไฟล์/.test(done.note)); assert.ok(!done.note.includes('RAW'));
    assert.ok(fs.readFileSync(c.docs.logFile(), 'utf8').includes('RAW-POWERSHELL-DETAIL'));
  } finally { c.shutdown(); await m.close(); }
});

test('จัดทำเอกสารเบื้องหลัง: กดซ้ำได้งานเดิม แจ้งขั้นตอนครบ ออกจากระบบระหว่างจัดทำ PDF ไม่พัง', async () => {
  let release; const gate = new Promise((res) => { release = res; });
  const calls = [];
  const slowPdf = { convert: async (jobs) => { calls.push(jobs); await gate; jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF')); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; } };
  const { m, c, call, events } = await setup(true, slowPdf);
  try {
    const p = await call('apiProcSave', tor());
    const [a, b] = await Promise.all([call('apiProcGenerate', p.proc_id, 1), call('apiProcGenerate', p.proc_id, 1)]);
    assert.strictEqual(a.jobId, b.jobId, 'กดซ้ำได้งานเดิม'); assert.strictEqual(b.again, true);
    assert.deepStrictEqual(events.map((e) => e.phase), ['working', 'word-ready'], 'แจ้งกำลังทำ แล้วได้ Word');
    assert.strictEqual(c.docs.active(), 1, 'ยังจัดทำ PDF อยู่');
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(calls.length, 1, 'จัดทำ PDF ครั้งเดียว');
    await c.logout(true);
    release(); await c.docs.idle();
    assert.strictEqual(events[events.length - 1].phase, 'done');
    assert.strictEqual(events[events.length - 1].files.filter((f) => f.pdf_url).length, 3);
    assert.strictEqual(c.docs.active(), 0);
    // ข้อมูลไม่ครบ → แจ้งล้มเหลวที่การ์ดเดียวกัน
    await c.login('officer1', 'Temp12345');
    await assert.rejects(call('apiProcGenerate', p.proc_id, 2), /ยังขาดข้อมูล/);
    assert.strictEqual(events[events.length - 1].phase, 'error');
  } finally { c.shutdown(); await m.close(); }
});
