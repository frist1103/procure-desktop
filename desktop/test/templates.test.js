'use strict';
/** แม่แบบก่อนจัดทำเอกสาร: ออนไลน์ตรวจของใหม่ก่อนทุกครั้ง · ช้า/ออฟไลน์ใช้ของในเครื่องและบอกวันที่ · หลังอัปเดตโปรแกรมดึงใหม่ 1 รอบ */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const JSZip = require('jszip');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');
const { assets, makeTemplate } = require('./fixtures/doc-assets');

const box = { encrypt: (s) => s, decrypt: (s) => s };
const tor = () => ({
  proc: { proc_id: '', subject: 'ซื้อกระดาษ A4', reason: 'ใช้ในงานสอน', project_name: 'โครงการทดสอบ', admin_group: 'วิชาการ', budget_amount: 5000, tor_order_no: '12', budget_source: 'เงินบำรุง', delivery_days: 15,
    tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคาจากท้องตลาด', responsible_unit: 'งานพัสดุ' },
  items: [{ description: 'กระดาษ A4', qty: 10, unit: 'รีม', unit_price: 120 }],
  specs: [{ section: 'background', seq: 1, text: 'ความเป็นมา' }, { section: 'objective', seq: 1, text: 'เพื่อใช้' }, { section: 'spec', seq: 1, text: 'A4 80 แกรม' }],
  committees: [1, 2, 3].map((n) => ({ kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })), quotes: []
});
async function setup(opt) {
  const m = createMock(); m.st.users.officer1.must_change = false; m.st.docAssets = await assets();
  const url = await m.listen();
  const events = [];
  const c = new Client(Object.assign({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-t-')), secretBox: box, allowLocal: true, docRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-tdoc-')),
    pdf: { convert: async (jobs) => { jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF')); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; } }, onDocJob: (j) => events.push(j) }, opt || {}));
  await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345');
  return { m, c, events, call: (n, ...a) => c.procCall(n, a) };
}
const f01Text = async (r) => (await JSZip.loadAsync(fs.readFileSync(require('url').fileURLToPath(r.files.find((f) => f.form_key === 'F01').url)))).file('word/document.xml').async('string');
const newF01 = async (m, text) => { const t = m.st.docAssets.templates[0]; t.rev = 'r' + Date.now(); t.b64 = await makeTemplate([text]); };
const lastDone = (events) => events.filter((e) => e.phase === 'done').pop();

test('ออนไลน์: แก้แม่แบบที่เซิร์ฟเวอร์แล้ว จัดทำเอกสารครั้งถัดไปได้แม่แบบใหม่ทันที (แม้ของในเครื่องยังไม่เก่า)', async () => {
  const { m, c, events, call } = await setup();
  try {
    const p = await call('apiProcSave', tor());
    await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    await newF01(m, 'แม่แบบฉบับแก้ใหม่ {{subject}}');
    const calls = m.st.docAssetCalls;
    const r = await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    assert.ok((await f01Text(r)).includes('แม่แบบฉบับแก้ใหม่'), 'ใช้แม่แบบใหม่');
    assert.strictEqual(m.st.docAssetCalls, calls + 1, 'ถามเซิร์ฟเวอร์ 1 ครั้งก่อนออก');
    assert.ok(!/ใช้แม่แบบในเครื่อง/.test(lastDone(events).note), 'ไม่มีคำเตือนแม่แบบเก่า');
  } finally { c.shutdown(); await m.close(); }
});

test('เซิร์ฟเวอร์ช้า: ใช้แม่แบบในเครื่องและบอกวันที่บนการ์ด ดึงต่อเบื้องหลัง ชุดถัดไปได้ของใหม่', async () => {
  const { m, c, events, call } = await setup({ templateWait: 80 });
  try {
    const p = await call('apiProcSave', tor());
    await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    await newF01(m, 'แม่แบบฉบับแก้ใหม่ {{subject}}');
    m.st.slow = { action: 'doc_assets', ms: 400 };
    const r = await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    assert.ok(!(await f01Text(r)).includes('แม่แบบฉบับแก้ใหม่'), 'ครั้งนี้ใช้ของในเครื่อง');
    assert.match(lastDone(events).note, /เซิร์ฟเวอร์ตอบช้า จึงใช้แม่แบบในเครื่อง \(ดึงไว้ \d{1,2}\/\d{1,2}\/25\d\d \d\d:\d\d\)/);
    assert.match(r.note, /ใช้แม่แบบในเครื่อง/, 'ผลที่คืนตอนได้ Word ก็บอกด้วย');
    await new Promise((res) => setTimeout(res, 500));
    m.st.slow = null;
    const r2 = await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    assert.ok((await f01Text(r2)).includes('แม่แบบฉบับแก้ใหม่'), 'ชุดถัดไปได้แม่แบบใหม่');
  } finally { c.shutdown(); await m.close(); }
});

test('ออฟไลน์: ออกด้วยแม่แบบในเครื่องได้ และการ์ดบอกว่าออฟไลน์ พร้อมวันที่ของแม่แบบ', async () => {
  const { m, c, events, call } = await setup();
  try {
    const p = await call('apiProcSave', tor());
    await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    m.st.offline = true;
    const r = await call('apiProcGenerate', p.proc_id, 1); await c.docs.idle();
    assert.strictEqual(r.files.length, 3);
    assert.match(lastDone(events).note, /ตรวจแม่แบบใหม่ไม่ได้ \(ออฟไลน์\) จึงใช้แม่แบบในเครื่อง \(ดึงไว้ /);
  } finally { c.shutdown(); await m.close(); }
});

test('อัปเดตโปรแกรมแล้ว: ดึงแม่แบบใหม่ 1 รอบหลังดึงข้อมูล รุ่นเดิมไม่ดึงซ้ำ', async () => {
  const { m, c } = await setup({ appVersion: '9.9.9' });
  try {
    await c.sync(); await new Promise((r) => setTimeout(r, 100));
    assert.strictEqual(c.store.get('doc_assets_app', ''), '9.9.9');
    const n = m.st.docAssetCalls;
    assert.ok(n >= 1, 'ดึงแม่แบบหลังอัปเดต');
    await c.sync(); await new Promise((r) => setTimeout(r, 100));
    assert.strictEqual(m.st.docAssetCalls, n, 'รุ่นเดิมไม่ดึงซ้ำ');
    c.docs.appVersion = '9.9.10';
    await c.sync(); await new Promise((r) => setTimeout(r, 100));
    assert.strictEqual(m.st.docAssetCalls, n + 1, 'รุ่นใหม่ดึงอีก 1 รอบ');
  } finally { c.shutdown(); await m.close(); }
});
