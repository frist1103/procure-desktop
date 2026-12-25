'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { convert } = require('../src/main/docgen/pdf');

const fake = (stdout, stderr, err) => (cmd, args, opt, cb) => { setImmediate(() => cb(err || null, stdout, stderr || '')); };
const jobs = [{ src: 'C:\\เอกสาร\\ก.docx', dst: 'C:\\เอกสาร\\ก.pdf' }, { src: 'C:\\เอกสาร\\ข.docx', dst: 'C:\\เอกสาร\\ข.pdf' }];

test('PDF: อ่านผลบรรทัดสุดท้ายแม้มีข้อความอื่นปน และจับคู่ด้วยลำดับ (ไม่พึ่งชื่อไฟล์ภาษาไทย)', async () => {
  const r = await convert(jobs, { platform: 'win32', execFile: fake('#< CLIXML\n{"results":[{"i":0,"ok":true},{"i":1,"ok":false,"error":"boom"}]}\n') });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.results[0].src, jobs[0].src); assert.strictEqual(r.results[0].ok, true);
  assert.strictEqual(r.error, 'Word จัดทำ PDF ไม่สำเร็จ'); assert.ok(r.detail.includes('boom'));
});

test('PDF: สคริปต์ล้ม → ข้อความสั้น รายละเอียดเก็บแยก; ไม่มี Word → แจ้งชัด', async () => {
  const r = await convert(jobs, { platform: 'win32', execFile: fake('', '<Objs>Argument: 1 should be PSReference</Objs>', Object.assign(new Error('Command failed: powershell.exe -EncodedCommand AAAA'), { code: 1 })) });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.error, 'Word จัดทำ PDF ไม่สำเร็จ');
  assert.ok(!/powershell|EncodedCommand/.test(r.error)); assert.ok(r.detail.includes('PSReference'));
  const n = await convert(jobs, { platform: 'win32', execFile: fake('{"error":"NO_WORD","detail":"class not registered"}') });
  assert.strictEqual(n.noWord, true); assert.strictEqual(n.error, 'ไม่พบ Microsoft Word ในเครื่องนี้');
  const ok = await convert(jobs, { platform: 'win32', execFile: fake('{"results":{"i":0,"ok":true}}') });
  assert.strictEqual(ok.results.length, 1);
});
