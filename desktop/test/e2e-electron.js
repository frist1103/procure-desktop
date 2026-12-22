'use strict';
/**
 * ชุดทดสอบหน้าจอจริงใน Electron กับประตูจำลอง (ไม่ใช่ส่วนของโปรแกรมที่ติดตั้ง)
 * รัน: PROCURE_MAIN=lib electron test/e2e-electron.js   (บน Linux ใช้ xvfb-run)
 */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createMock } = require('./mock-gateway');
const { boot } = require('../src/main/main');

const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };
const shotDir = process.env.SHOT_DIR || os.tmpdir();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const m = createMock(); const url = await m.listen();
  m.st.docAssets = await require('./fixtures/doc-assets').assets();
  Object.assign(m.st.procs.PR00001.proc, { reason: 'ใช้ในงานสอน', project_name: 'โครงการทดสอบ', admin_group: 'วิชาการ', budget_amount: 5000, tor_order_no: '12', budget_source: 'เงินบำรุง',
    delivery_days: 15, tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคาจากท้องตลาด', responsible_unit: 'งานพัสดุ' });
  m.st.procs.PR00001.specs = [{ proc_id: 'PR00001', section: 'background', seq: 1, text: 'ความเป็นมา' }, { proc_id: 'PR00001', section: 'objective', seq: 1, text: 'เพื่อใช้' }, { proc_id: 'PR00001', section: 'spec', seq: 1, text: 'สเปก' }];
  m.st.procs.PR00001.committees = m.st.procs.PR00001.committees.concat([1, 2, 3].map((n) => ({ proc_id: 'PR00001', kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-e2e-'));
  const docRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-e2e-docs-'));
  const pdfCalls = [];
  const fakePdf = { convert: async (jobs) => { pdfCalls.push(jobs.length); await wait(800); jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF')); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; } };
  const win = boot({ dataDir: dir, secretBox: box, allowLocal: true, docRoot, pdf: fakePdf });
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (cond, label) => { for (let i = 0; i < 50; i++) { if (await js(cond)) return; await wait(100); } throw new Error('รอไม่สำเร็จ: ' + label); };
  const shot = async (name) => { try { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(shotDir, name + '.png'), img.toPNG()); } catch (e) { console.log('(จับภาพหน้าจอไม่ได้ในเครื่องนี้: ' + e.message + ')'); } };
  win.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) console.log('[หน้าจอ] ' + msg); });
  const fail = []; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail.push(msg); };
  try {
    await new Promise((r) => win.webContents.once('did-finish-load', r));
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'หน้าตั้งค่า');
    ok(true, 'เปิดครั้งแรกขึ้นหน้าตั้งค่า');
    await js(`document.getElementById('s-url').value=${JSON.stringify(url)}; document.getElementById('s-save').click();`);
    await until("!document.getElementById('v-login').classList.contains('hidden')", 'หน้าล็อกอิน');
    ok(await js("!document.getElementById('envbar').classList.contains('hidden')"), 'แถบสนามทดสอบขึ้น (env=test)');
    await js("document.getElementById('l-user').value='officer1'; document.getElementById('l-pass').value='Temp12345'; document.getElementById('f-login').requestSubmit();");
    await until("!document.getElementById('v-must').classList.contains('hidden')", 'หน้าเปลี่ยนรหัส');
    ok(true, 'รหัสชั่วคราว → บังคับเปลี่ยนรหัส');
    await js("m=(i,v)=>document.getElementById(i).value=v; m('m-old','Temp12345'); m('m-new','NewPass9999'); m('m-new2','NewPass9999'); document.getElementById('f-must').requestSubmit();");
    await until("!document.getElementById('v-main').classList.contains('hidden') && document.querySelectorAll('#proc-list .p-card').length===2", 'รายการงาน (หน้าเว็บ)');
    ok(true, 'เปลี่ยนรหัสแล้ว ดึงข้อมูล และหน้างานจัดซื้อของเว็บแสดงรายการ 2 งาน');
    await js("document.querySelector('#proc-list .p-card[data-id=\"PR00001\"]').click()");
    await until("!!document.getElementById('ed-steps')", 'เปิดงานในฟอร์ม 5 ขั้น');
    ok(await js("document.getElementById('page-proc').innerText.includes('ขอซื้อแล้ว')"), 'งานที่ขอซื้อแล้วเปิดที่ขั้นถัดไปตามเว็บ');
    await js("document.querySelector('#ed-steps [data-step=\"1\"]').click()");
    await until("document.getElementById('f-subject') && document.getElementById('f-subject').value.includes('PR00001')", 'ไปขั้นที่ 1');
    ok(await js("!!document.getElementById('ed-steps') && !!document.getElementById('act-save')"), 'เปิดงานในฟอร์ม 5 ขั้นของเว็บได้');
    await wait(500); await shot('d2b-editor');
    // D2c + 0.7.2: ออกเอกสารขั้นที่ 1 เบื้องหลัง (กดซ้ำ 2 ครั้งติดกัน → ได้งานเดียว)
    const t0 = Date.now();
    await js("document.getElementById('act-gen').click(); document.getElementById('act-gen') && document.getElementById('act-gen').click();");
    await until("document.getElementById('act-gen') && document.getElementById('act-gen').disabled && document.getElementById('act-gen').textContent.includes('กำลังทำเอกสาร')", 'ปุ่มขึ้นว่ากำลังทำ');
    ok(Date.now() - t0 < 1500, 'กดออกเอกสารแล้วปุ่มขึ้น "กำลังทำเอกสาร…" ทันที และกดซ้ำไม่ได้');
    ok(await js("document.getElementById('load-ov').hidden"), 'ไม่มีหน้ารอบังทั้งจอ ใช้งานต่อได้');
    await until("document.getElementById('notes').innerText.includes('ไฟล์ Word พร้อมแล้ว')", 'การ์ดมุมจอ: Word พร้อม');
    ok(await js("document.getElementById('notes').innerText.includes('กำลังทำ PDF')"), 'การ์ดมุมขวาล่างบอกว่าได้ Word แล้ว กำลังทำ PDF');
    await shot('d2c-word-ready');
    await until("document.getElementById('notes').innerText.includes('เอกสารพร้อมแล้ว')", 'การ์ดมุมจอ: เอกสารพร้อม');
    const fy = path.join(docRoot, 'ปีงบประมาณ 2570');
    const jobDir = fs.existsSync(fy) ? fs.readdirSync(fy).map((n) => path.join(fy, n))[0] : '';
    const torFiles = jobDir && fs.existsSync(path.join(jobDir, '1 กำหนด TOR')) ? fs.readdirSync(path.join(jobDir, '1 กำหนด TOR')) : [];
    ok(torFiles.filter((n) => /\.docx$/.test(n)).length === 3 && torFiles.filter((n) => /\.pdf$/.test(n)).length === 3, 'ออกเอกสารขั้น 1 ในเครื่อง ได้ Word 3 ไฟล์และ PDF 3 ไฟล์ (' + path.basename(jobDir || '-') + ')');
    ok(pdfCalls.length === 1 && !fs.existsSync(path.join(jobDir, '1 กำหนด TOR', 'ฉบับก่อนหน้า')), 'กดซ้ำแล้วทำเอกสารชุดเดียว ไม่ซ้ำ');
    ok(await js("document.getElementById('notes').innerText.includes('ได้ไฟล์ Word และ PDF แล้ว')"), 'การ์ดบอกว่าได้ Word และ PDF');
    ok(await js("!document.getElementById('act-gen').disabled"), 'ปุ่มออกเอกสารกลับมากดได้');
    await js("document.querySelector('#notes [data-a=\"files\"]').click()");
    ok(await js("document.querySelectorAll('#notes .nl a[href$=\".pdf\"]').length === 3"), 'กด "ดูเอกสาร" ที่การ์ดแล้วเห็นไฟล์พร้อมลิงก์ PDF');
    await shot('d2c-generated');
    await js("document.querySelector('#notes [data-a=\"up\"]').click(); var b=document.querySelector('#notes [data-a=\"up\"]'); if (b) b.click();");
    ok(await js("document.querySelector('#notes [data-a=\"up\"]').disabled"), 'ปุ่มส่งขึ้น Drive ขึ้นว่ากำลังส่งและกดซ้ำไม่ได้');
    await until("document.getElementById('notes').innerText.includes('ส่งขึ้น Drive แล้ว 3 ไฟล์')", 'ส่งขึ้น Drive');
    ok((m.st.uploads || []).length === 3 && m.st.uploads.every((x) => /\.pdf$/.test(x.file_name)), 'ส่งชุดเอกสารขึ้น Drive ของงาน (ส่ง PDF 3 ไฟล์ ไม่ซ้ำ)');
    ok(await js("document.getElementById('page-proc').innerText.includes('ออกล่าสุด') && !!document.querySelector('#ed-side a[href$=\".pdf\"]')"), 'แผงข้างแสดงเอกสารที่ออกล่าสุดพร้อมลิงก์ PDF');
    await js("document.querySelector('#notes [data-a=\"close\"]').click()");
    ok(await js("!document.querySelector('#notes .note')"), 'กดปิดการ์ดได้');
    // แก้ชื่องานแล้วบันทึก (ออนไลน์)
    const typeSubject = (t) => js(`(function(){var e=document.getElementById('f-subject'); e.value=${JSON.stringify(t)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await typeSubject('งานทดสอบ PR00001 แก้จากโปรแกรม');
    await js("document.getElementById('act-save').click()");
    for (let i = 0; i < 50 && m.st.procs.PR00001.proc.subject !== 'งานทดสอบ PR00001 แก้จากโปรแกรม'; i++) await wait(100);
    ok(m.st.procs.PR00001.proc.subject === 'งานทดสอบ PR00001 แก้จากโปรแกรม', 'บันทึกจากโปรแกรมไปถึงเซิร์ฟเวอร์');
    // ออฟไลน์: บันทึกแล้วเข้าคิว
    m.st.offline = true;
    await typeSubject('แก้ตอนออฟไลน์');
    await js("document.getElementById('act-save').click()");
    await until("!document.getElementById('pending').classList.contains('hidden')", 'แถบยังไม่ส่ง');
    ok(m.st.procs.PR00001.proc.subject !== 'แก้ตอนออฟไลน์', 'ออฟไลน์: ยังไม่ถึงเซิร์ฟเวอร์ และขึ้น "ยังไม่ส่ง"');
    await shot('d2b-offline');
    m.st.offline = false;
    await js("document.getElementById('btn-sync').click()");
    await until("document.getElementById('pending').classList.contains('hidden')", 'ส่งคิวแล้ว');
    ok(m.st.procs.PR00001.proc.subject === 'แก้ตอนออฟไลน์', 'กลับมาออนไลน์: กดดึงข้อมูลแล้วส่งงานที่ค้างขึ้นเซิร์ฟเวอร์');
    ok(await js("document.getElementById('err').classList.contains('hidden')"), 'ไม่มีข้อผิดพลาดค้างบนจอ');
    // อัปเดต: ดาวน์โหลดเบื้องหลัง → เด้งถาม → ไว้ทีหลัง = แถบ "ติดตั้งตอนปิดโปรแกรม"
    win.webContents.send('update', { status: 'downloading', version: '9.9.9', percent: 40, current: '0.6.2' });
    await until("document.getElementById('upd-msg').textContent.includes('เบื้องหลัง')", 'แถบดาวน์โหลดเบื้องหลัง');
    win.webContents.send('update', { status: 'ready', version: '9.9.9', percent: 100, current: '0.6.2' });
    await until("!document.getElementById('upd-modal').classList.contains('hidden')", 'เด้งถามติดตั้ง');
    await shot('d2b-update-ask');
    await js("document.getElementById('upd-m-later').click()");
    win.webContents.send('update', { status: 'ready', version: '9.9.9', percent: 100, current: '0.6.2' });
    await until("document.getElementById('upd-modal').classList.contains('hidden') && document.getElementById('upd-msg').textContent.includes('ตอนปิดโปรแกรม')", 'แถบติดตั้งตอนปิด');
    ok(true, 'อัปเดต: ดาวน์โหลดเบื้องหลัง เด้งถาม และเลือกไว้ทีหลังได้ (ไม่ถามซ้ำ)');
    m.st.offline = false;
    Object.values(m.st.sessions).forEach((s) => { s.revoked = true; });
    await js("document.getElementById('btn-sync').click()");
    await until("!document.getElementById('v-login').classList.contains('hidden')", 'ถูกสั่งออก');
    ok(await js("document.getElementById('err').textContent.includes('สั่งออก')"), 'ผู้ดูแลสั่งออก → กลับหน้าล็อกอินพร้อมข้อความ');
    await shot('d2a-revoked');
  } catch (e) {
    fail.push(e.message); console.log('FAIL ' + e.message);
    try { console.log('err=' + await js("document.getElementById('err').textContent") + ' toast=' + await js("document.getElementById('toast').textContent")); console.log((await js("document.getElementById('page-proc').innerText")).slice(0, 600)); await shot('fail'); } catch (x) { /* */ }
  }
  await m.close();
  console.log(fail.length ? 'E2E FAILED: ' + fail.length : 'E2E PASSED');
  app.exit(fail.length ? 1 : 0);
});
