'use strict';
/** กรรมการเพิ่มลดได้ (คนเดียว หรือ 3 คนขึ้นไป): กติกา จำนวนแถวในเอกสาร และการดึงข้อมูลใหม่หลังอัปเดต */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const engine = require('../src/main/docgen/engine');
const { createMock } = require('./mock-gateway');
const { Client } = require('../src/main/client');

const g = engine.core();
const rows = (kind, n, skip) => Array.from({ length: n }, (_, i) => ({ kind, seq: i + 1, person_id: 'P' + (i + 1), role_label: g.committeeRole(kind, i + 1, n) })).filter((r) => r.seq !== skip);
const people = {}; for (let i = 1; i <= 15; i++) people['P' + i] = { prefix: 'นาย', first_name: 'คนที่' + i, last_name: 'ทดสอบ', position_title: 'ครู' };
const tr = (k, no, role) => '<w:tr><w:tc><w:p><w:r><w:t>{{' + k + '_no|' + no + '}}. {{' + k + '_first}} {{' + k + '_role|' + role + '}}</w:t></w:r></w:p></w:tc></w:tr>';
const xml = (k) => '<w:body><w:tbl>' + tr(k + '1', 1, 'ประธานกรรมการ') + tr(k + '2', 2, 'กรรมการ') + tr(k + '3', 3, 'กรรมการและเลขานุการ') + '</w:tbl></w:body>';
const fill = (n, kind) => {
  const ctx = g.buildDocContext({ proc: {}, items: [], specs: [], committees: rows(kind, n), quotes: [], people, signers: {}, config: {} });
  const out = g.docxFillXml(xml(kind === 'TOR' ? 'tor' : 'ic'), ctx, {});
  return (out.xml || out).split('</w:tr>').slice(0, -1).map((r) => r.replace(/<[^>]+>/g, '').trim());
};

test('แถวในเอกสารเท่าจำนวนกรรมการ เลขที่และหน้าที่ถูกต้อง', () => {
  const ar = (s) => s.replace(/[๐-๙]/g, (c) => '๐๑๒๓๔๕๖๗๘๙'.indexOf(c));
  assert.deepStrictEqual(fill(3, 'TOR').map(ar), ['1. นายคนที่1 ประธานกรรมการ', '2. นายคนที่2 กรรมการ', '3. นายคนที่3 กรรมการและเลขานุการ']);
  assert.deepStrictEqual(fill(1, 'INSPECT').map(ar), ['1. นายคนที่1 ผู้ตรวจรับพัสดุ']);
  assert.deepStrictEqual(fill(1, 'TOR').map(ar), ['1. นายคนที่1 ผู้กำหนด TOR']);
  assert.deepStrictEqual(fill(5, 'INSPECT').map(ar), ['1. นายคนที่1 ประธานกรรมการ', '2. นายคนที่2 กรรมการ', '3. นายคนที่3 กรรมการ', '4. นายคนที่4 กรรมการ', '5. นายคนที่5 กรรมการและเลขานุการ']);
  for (const n of [4, 7, 12, 15]) assert.strictEqual(fill(n, 'TOR').length, n);
});

test('ครบ/ไม่ครบ: 1 คน (ตั้งใจ) และ 3 คนขึ้นไปใช้ได้ เว้นช่องหรือ 2 คนไม่ผ่าน งานเดิม 3 คนเหมือนเดิม', () => {
  const c = engine.committeeComplete;
  for (const n of [1, 3, 4, 5, 9]) assert.ok(c('TOR', rows('TOR', n)), n + ' คน');
  assert.ok(!c('TOR', [])); assert.ok(!c('TOR', rows('TOR', 3, 2))); assert.ok(!c('TOR', rows('TOR', 5, 5))); assert.ok(!c('TOR', rows('TOR', 5, 3)));
  assert.ok(!c('TOR', [{ kind: 'TOR', seq: 1, person_id: 'P1', role_label: 'ประธานกรรมการ' }]), 'กรอกไปคนเดียวจาก 3');
  assert.ok(!c('TOR', rows('TOR', 3).slice(0, 2)));
  assert.ok(c('TOR', [1, 2, 3].map((n) => ({ kind: 'TOR', seq: n, person_id: 'P' + n, role_label: '' }))), 'ข้อมูลเดิมที่ไม่มีชื่อหน้าที่');
});

test('อัปเดตโปรแกรมแล้วดึงทุกงานใหม่ 1 รอบ (ฉบับที่ตัดที่นั่งไว้สำหรับรุ่นเก่าต้องถูกแทน)', async () => {
  const m = createMock(); m.st.users.officer1.must_change = false; const url = await m.listen();
  const box = { encrypt: (s) => s, decrypt: (s) => s };
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-c-')), secretBox: box, allowLocal: true });
  try {
    await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345'); await c.sync();
    m.st.procs.PR00002.committees = rows('TOR', 5);               // เวลาแก้ (updated_at) ไม่เปลี่ยน
    c.store.set('last_server_time', '2026-12-22 08:59:00');
    await c.sync(); assert.strictEqual(c.getProc('PR00002').committees.length, 0, 'ปกติดึงเฉพาะงานที่แก้');
    c.store.set('pull_cmte_flex', 0);
    await c.sync(); assert.strictEqual(c.getProc('PR00002').committees.length, 5);
  } finally { c.shutdown(); await m.close(); }
});

test('ทั้งเส้นทางในโปรแกรม: บันทึกผู้กำหนด TOR 1, 3 และ 5 คน แล้วจัดทำเอกสาร ได้แถวตามจำนวนคน', async () => {
  const JSZip = require('jszip');
  const { assets, makeTemplate } = require('./fixtures/doc-assets');
  const m = createMock(); m.st.users.officer1.must_change = false;
  const a = await assets();
  for (let i = 4; i <= 5; i++) a.people.push({ person_id: 'P' + i, prefix: 'นาย', first_name: 'คนที่' + i, last_name: 'ทดสอบ', position_title: 'ครู' });
  // F01 มีตารางกรรมการ 3 แถวแบบแม่แบบจริง (สร้างเอง ไม่ใช่แม่แบบโรงเรียน)
  const z = await JSZip.loadAsync(Buffer.from(await makeTemplate(['x']), 'base64'));
  const doc = (await z.file('word/document.xml').async('string')).replace('<w:p><w:r><w:rPr><w:rFonts w:ascii="TH SarabunIT๙"/></w:rPr><w:t xml:space="preserve">x</w:t></w:r></w:p>', '<w:tbl>' + tr('tor1', 1, 'ประธานกรรมการ') + tr('tor2', 2, 'กรรมการ') + tr('tor3', 3, 'กรรมการและเลขานุการ') + '</w:tbl>');
  z.file('word/document.xml', doc);
  a.templates[0].b64 = (await z.generateAsync({ type: 'nodebuffer' })).toString('base64');
  m.st.docAssets = a;
  const url = await m.listen();
  const box = { encrypt: (s) => s, decrypt: (s) => s };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-cm-'));
  const c = new Client({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'procure-c-')), secretBox: box, allowLocal: true, docRoot: root, pdf: { convert: async () => ({ ok: true, results: [] }) } });
  const call = (n, ...x) => c.procCall(n, x);
  const ar = (s) => s.replace(/[๐-๙]/g, (ch) => '๐๑๒๓๔๕๖๗๘๙'.indexOf(ch));
  try {
    await c.saveSettings({ gatewayUrl: url }); await c.login('officer1', 'Temp12345');
    for (const n of [1, 3, 5]) {
      const pl = { proc: { proc_id: '', subject: 'ซื้อของ ' + n + ' คน', reason: 'ใช้', project_name: 'โครงการ', admin_group: 'วิชาการ', budget_amount: 5000, tor_order_no: '1', budget_source: 'เงินบำรุง', delivery_days: 15,
        tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคา', responsible_unit: 'งานพัสดุ' },
        items: [{ description: 'ของ', qty: 1, unit: 'ชิ้น', unit_price: 100 }],
        specs: [{ section: 'background', seq: 1, text: 'ก' }, { section: 'objective', seq: 1, text: 'ข' }, { section: 'spec', seq: 1, text: 'ค' }],
        committees: rows('TOR', n), quotes: [], cmte_flex: 1 };
      const p = await call('apiProcSave', pl);
      const srv = Object.values(m.st.procs).find((x) => x.proc.subject === pl.proc.subject);
      assert.strictEqual(srv.committees.length, n, n + ' คน: ถึงเซิร์ฟเวอร์ครบ');
      assert.strictEqual(c.getProc(p.proc_id).committees.filter((x) => x.kind === 'TOR').length, n, n + ' คน: เปิดงานในเครื่องได้ครบ');
      const r = await call('apiProcGenerate', p.proc_id, 1);
      await c.docs.idle();
      const f01 = r.files.find((f) => f.form_key === 'F01');
      const zx = await JSZip.loadAsync(fs.readFileSync(require('url').fileURLToPath(f01.url)));
      const got = (await zx.file('word/document.xml').async('string')).split('</w:tr>').slice(0, -1).map((x) => ar(x.replace(/<[^>]+>/g, '').trim()));
      assert.strictEqual(got.length, n, n + ' คน: แถวในเอกสาร ' + got.length);
      if (n === 1) assert.ok(/ผู้กำหนด TOR$/.test(got[0]), got[0]);
      else { assert.ok(/ประธานกรรมการ$/.test(got[0])); assert.ok(/กรรมการและเลขานุการ$/.test(got[n - 1])); }
    }
  } finally { c.shutdown(); await m.close(); }
});
