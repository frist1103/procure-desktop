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
  // ยี่ห้อสมมุติของ "โดรน" (งาน PR00001) ไว้เทียบราคา (0.10)
  m.st.brands = [{ brand_id: 'B00001', item_code: '', item_name: 'โดรน', brand: 'ยี่ห้อสมมุติเอ', model: 'รุ่นทดสอบ', spec: '', unit: 'ลำ', price: 900, price_date: '2026-12-20', shop: 'ร้านทดสอบ', active: 'TRUE', source: 'กรอกเอง' }];
  // กิจกรรมสมมุติจากแผนงาน (0.9.0)
  m.st.projects = [{ project_id: 'TEST-A1', project_name: 'โครงการสมมุติหนึ่ง', activity_name: 'กิจกรรมสมมุติซื้อของ', fiscal_year: 2570, budget_amount: 50000, admin_group: 'วิชาการ', responsible_unit: 'งานทดสอบ', budget_source: 'เงินอุดหนุน', buy_month: '01/2570', rationale: 'เหตุผลสมมุติ', objectives: 'วัตถุประสงค์สมมุติ', owner_person_id: 'P1' }];
  Object.assign(m.st.procs.PR00001.proc, { reason: 'ใช้ในงานสอน', project_name: 'โครงการทดสอบ', admin_group: 'วิชาการ', budget_amount: 5000, tor_order_no: '12', budget_source: 'เงินบำรุง',
    delivery_days: 15, tor_memo_date: '2026-12-20', price_validity_days: 15, warranty_years: 1, repair_days: 7, budget_year: '2570', price_source: 'สืบราคาจากท้องตลาด', responsible_unit: 'งานพัสดุ' });
  m.st.procs.PR00001.specs = [{ proc_id: 'PR00001', section: 'background', seq: 1, text: 'ความเป็นมา' }, { proc_id: 'PR00001', section: 'objective', seq: 1, text: 'เพื่อใช้' }, { proc_id: 'PR00001', section: 'spec', seq: 1, text: 'คุณลักษณะ' }];
  m.st.procs.PR00001.committees = m.st.procs.PR00001.committees.concat([1, 2, 3].map((n) => ({ proc_id: 'PR00001', kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-e2e-'));
  const docRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-e2e-docs-'));
  const pdfCalls = [];
  const fakePdf = { convert: async (jobs) => { pdfCalls.push(jobs.length); await wait(800); jobs.forEach((j) => fs.writeFileSync(j.dst, 'PDF')); return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; } };
  const win = boot({ dataDir: dir, secretBox: box, allowLocal: true, docRoot, pdf: fakePdf });
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (cond, label) => { for (let i = 0; i < 50; i++) { if (await js(cond)) return; await wait(100); } throw new Error('รอไม่สำเร็จ: ' + label); };
  const shot = async (name) => { await wait(350); try { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(shotDir, name + '.png'), img.toPNG()); } catch (e) { console.log('(จับภาพหน้าจอไม่ได้ในเครื่องนี้: ' + e.message + ')'); } };
  win.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) console.log('[หน้าจอ] ' + msg); });
  const fail = []; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail.push(msg); };
  try {
    await new Promise((r) => win.webContents.once('did-finish-load', r));
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'หน้าตั้งค่า');
    ok(true, 'เปิดครั้งแรกขึ้นหน้าตั้งค่า');
    await js(`document.getElementById('s-url').value=${JSON.stringify(url)}; document.getElementById('s-save').click();`);
    await until("!document.getElementById('v-login').classList.contains('hidden')", 'หน้าเข้าสู่ระบบ');
    ok(await js("!document.getElementById('envbar').classList.contains('hidden')"), 'แถบระบบทดสอบขึ้น (env=test)');
    await js("document.getElementById('l-user').value='officer1'; document.getElementById('l-pass').value='Temp12345'; document.getElementById('f-login').requestSubmit();");
    await until("!document.getElementById('v-must').classList.contains('hidden')", 'หน้าเปลี่ยนรหัส');
    ok(true, 'รหัสชั่วคราว → บังคับเปลี่ยนรหัส');
    await js("m=(i,v)=>document.getElementById(i).value=v; m('m-old','Temp12345'); m('m-new','NewPass9999'); m('m-new2','NewPass9999'); document.getElementById('f-must').requestSubmit();");
    await until("!document.getElementById('v-main').classList.contains('hidden') && document.querySelectorAll('#proc-list .p-card').length===2", 'รายการงาน (หน้าเว็บ)');
    ok(await js("document.querySelectorAll('.ap').length>=8"), 'หน้าแรกเป็นไอคอนเครื่องมือ'); await js("App.setView('proc');1");
    ok(true, 'เปลี่ยนรหัสแล้ว ดึงข้อมูล และหน้างานจัดซื้อของเว็บแสดงรายการ 2 งาน');
    await js("document.querySelector('#proc-list .p-card[data-id=\"PR00001\"]').click()");
    await until("!!document.getElementById('ed-steps')", 'เปิดงานในฟอร์ม 5 ขั้น');
    ok(await js("document.getElementById('page-proc').innerText.includes('ขอซื้อแล้ว')"), 'งานที่ขอซื้อแล้วเปิดที่ขั้นถัดไปตามเว็บ');
    await js("document.querySelector('#ed-steps [data-step=\"1\"]').click()");
    await until("document.getElementById('f-subject') && document.getElementById('f-subject').value.includes('PR00001')", 'ไปยังขั้นที่ 1');
    ok(await js("!!document.getElementById('ed-steps') && !!document.getElementById('act-save')"), 'เปิดงานในฟอร์ม 5 ขั้นของเว็บได้');
    await wait(500); await shot('d2b-editor');
    // หน้าจอแบ่งสองฝั่ง + ปุ่มหลักปุ่มเดียว
    const q = (sel) => js(`(function(){var e=document.querySelector(${JSON.stringify(sel)}); return !!e && e.offsetParent !== null;})()`);
    const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const setVal = (id, v) => js(`(function(){var e=document.getElementById('${id}'); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    ok(await q('#proc-list .p-card') && await q('#ed-steps'), 'เห็นรายการงานและงานที่เปิดพร้อมกัน');
    ok(await js("document.querySelector('.p-card.on').dataset.id==='PR00001'"), 'รายการบอกว่ากำลังเปิดงานไหน');
    ok(await js("document.documentElement.scrollHeight<=innerHeight && document.documentElement.scrollWidth<=innerWidth"), 'ทั้งหน้าไม่ล้นจอ (แต่ละฝั่งเลื่อนเอง)');
    ok(await js("(function(){var b=document.getElementById('ed-act').getBoundingClientRect(); return b.bottom<=innerHeight+1 && b.top>0;})()"), 'แถบปุ่มล่างอยู่ในจอเสมอ');
    ok(await js("document.querySelectorAll('#proc-ed .btn.primary').length===1"), 'หน้างานมีปุ่มสีน้ำเงินปุ่มเดียว');
    ok(!(await q('#ed-void')) && !(await js("!!document.getElementById('ed-log')")), 'ปุ่มยกเลิกงานอยู่ในเมนู และซ่อนประวัติที่โปรแกรมยังทำไม่ได้');
    await click('#ed-more'); ok(await q('#ed-menu'), 'เมนูเพิ่มเติมเปิดได้'); await shot('ux-menu');
    await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))"); ok(!(await q('#ed-menu')), 'กด Esc ปิดเมนู');
    const keepPlace = await js("document.getElementById('f-project_name').value");
    await setVal('f-project_name', ''); await wait(450);
    ok(await js("!!document.getElementById('act-miss') && document.getElementById('act-miss').textContent.includes('(1)')") || (await js("!!document.getElementById('act-next')")), 'ปุ่มหลักตามสถานะข้อมูล');
    // เปลี่ยนงานทั้งที่ยังไม่บันทึก → ถามก่อน / ออกโดยไม่บันทึกแล้วเปิดกลับมา ต้องได้ค่าเดิม
    await click('.p-card[data-id="PR00002"]');
    await until("document.querySelector('.modal') && document.querySelector('.modal').innerText.includes('ยังไม่ได้บันทึก')", 'ถามก่อนเปลี่ยนงาน');
    ok(await js("document.getElementById('f-project_name') && document.querySelector('.p-card.on').dataset.id==='PR00001'"), 'เปลี่ยนงานตอนยังไม่บันทึก: ถามก่อน งานเดิมยังเปิดอยู่');
    await js("[...document.querySelectorAll('.modal .btn')].find(b=>b.textContent.includes('ออกโดยไม่บันทึก')).click()");
    await until("document.querySelector('.p-card.on') && document.querySelector('.p-card.on').dataset.id==='PR00002' && document.getElementById('ed-h').textContent.includes('PR00002')", 'เปลี่ยนไปงานที่สอง');
    await wait(400); await shot('ux-job2');
    ok(await js("['act-miss','act-confirm','act-next','act-prev'].some(i=>document.getElementById(i))"), 'งานร่าง: มีปุ่มบอกสิ่งที่ต้องทำต่อ');
    const missSel = await js("(function(){var b=document.getElementById('act-miss'); if(!b) return ''; b.click(); return 'y';})()");
    if (missSel) { await wait(300); ok(await js("!!document.activeElement.closest('#ed-body')"), 'ไปช่องที่ยังว่าง: เคอร์เซอร์ไปอยู่ที่ช่องนั้น'); }
    await click('.p-card[data-id="PR00001"]');
    await until("document.getElementById('ed-h').textContent.includes('PR00001')", 'กลับมางานแรก');
    await click('#ed-steps [data-step="1"]'); await wait(400);
    ok(await js(`document.getElementById('f-project_name').value===${JSON.stringify(keepPlace)}`), 'ออกโดยไม่บันทึก: เปิดกลับมาได้ค่าเดิม ไม่ติดค่าที่ทิ้งไปแล้ว');
    ok(await js("document.getElementById('act-state').textContent.indexOf('ยังไม่บันทึก')<0"), 'เปิดกลับมาแล้วไม่ขึ้นว่ามีการแก้ไข');
    // D2c + 0.7.2: จัดทำเอกสารขั้นที่ 1 เบื้องหลัง (กดซ้ำ 2 ครั้งติดกัน → ได้งานเดียว)
    const t0 = Date.now();
    await js("document.getElementById('act-gen').click(); document.getElementById('act-gen') && document.getElementById('act-gen').click();");
    await until("document.getElementById('act-gen') && document.getElementById('act-gen').disabled && document.getElementById('act-gen').textContent.includes('กำลังจัดทำเอกสาร')", 'ปุ่มขึ้นว่ากำลังทำ');
    ok(Date.now() - t0 < 1500, 'กดจัดทำเอกสารแล้วปุ่มขึ้น "กำลังจัดทำเอกสาร…" ทันที และกดซ้ำไม่ได้');
    ok(await js("document.getElementById('load-ov').hidden"), 'ไม่มีหน้ารอบังทั้งจอ ใช้งานต่อได้');
    await until("document.getElementById('notes').innerText.includes('ไฟล์ Word พร้อมแล้ว')", 'การ์ดมุมจอ: Word พร้อม');
    ok(await js("document.getElementById('notes').innerText.includes('กำลังจัดทำ PDF')"), 'การ์ดมุมขวาล่างบอกว่าได้ Word แล้ว กำลังจัดทำ PDF');
    await shot('d2c-word-ready');
    await until("document.getElementById('notes').innerText.includes('เอกสารพร้อมแล้ว')", 'การ์ดมุมจอ: เอกสารพร้อม');
    const fy = path.join(docRoot, 'ปีงบประมาณ 2570');
    const jobDir = fs.existsSync(fy) ? fs.readdirSync(fy).map((n) => path.join(fy, n))[0] : '';
    const torFiles = jobDir && fs.existsSync(path.join(jobDir, '1 กำหนด TOR')) ? fs.readdirSync(path.join(jobDir, '1 กำหนด TOR')) : [];
    ok(torFiles.filter((n) => /\.docx$/.test(n)).length === 3 && torFiles.filter((n) => /\.pdf$/.test(n)).length === 3, 'จัดทำเอกสารขั้น 1 ในเครื่อง ได้ Word 3 ไฟล์และ PDF 3 ไฟล์ (' + path.basename(jobDir || '-') + ')');
    ok(pdfCalls.length === 1 && !fs.existsSync(path.join(jobDir, '1 กำหนด TOR', 'ฉบับก่อนหน้า')), 'กดซ้ำแล้วจัดทำเอกสารชุดเดียว ไม่ซ้ำ');
    ok(await js("document.getElementById('notes').innerText.includes('ได้ไฟล์ Word และ PDF แล้ว')"), 'การ์ดบอกว่าได้ Word และ PDF');
    ok(await js("!document.getElementById('act-gen').disabled"), 'ปุ่มจัดทำเอกสารกลับมากดได้');
    await js("document.querySelector('#notes [data-a=\"files\"]').click()");
    ok(await js("document.querySelectorAll('#notes .nl a[href$=\".pdf\"]').length === 3"), 'กด "ดูเอกสาร" ที่การ์ดแล้วเห็นไฟล์พร้อมลิงก์ PDF');
    await shot('d2c-generated');
    await js("document.querySelector('#notes [data-a=\"up\"]').click(); var b=document.querySelector('#notes [data-a=\"up\"]'); if (b) b.click();");
    ok(await js("document.querySelector('#notes [data-a=\"up\"]').disabled"), 'ปุ่มส่งขึ้น Drive ขึ้นว่ากำลังส่งและกดซ้ำไม่ได้');
    await until("document.getElementById('notes').innerText.includes('ส่งขึ้น Drive แล้ว 3 ไฟล์')", 'ส่งขึ้น Drive');
    ok((m.st.uploads || []).length === 3 && m.st.uploads.every((x) => /\.pdf$/.test(x.file_name)), 'ส่งชุดเอกสารขึ้น Drive ของงาน (ส่ง PDF 3 ไฟล์ ไม่ซ้ำ)');
    ok(await js("document.querySelector('#notes .note').getBoundingClientRect().bottom <= document.getElementById('ed-act').getBoundingClientRect().top"), 'การ์ดมุมจอไม่บังแถบปุ่มล่าง');
    await click('.p-card[data-id="PR00002"]'); await until("document.getElementById('ed-h').textContent.includes('PR00002')", 'ไปงานอื่นระหว่างการ์ดยังอยู่');
    ok(await js("window.ProcUI.openJob('PR00001', 1)"), 'กด "ไปที่งาน" ที่การ์ดได้');
    await until("document.getElementById('ed-h').textContent.includes('PR00001') && !document.getElementById('ed-docs').hidden", 'การ์ดพาไปแท็บเอกสารของงานนั้น');
    ok(true, 'การ์ดพาไปแท็บเอกสารของงานนั้น');
    await click('#tab-docs');
    ok(await js("document.getElementById('page-proc').innerText.includes('ออกล่าสุด') && !!document.querySelector('#ed-docs a[href$=\".pdf\"]')"), 'แท็บเอกสารแสดงเอกสารที่ออกล่าสุดพร้อมลิงก์ PDF');
    await js("document.querySelector('#notes [data-a=\"close\"]').click()");
    ok(await js("!document.querySelector('#notes .note')"), 'กดปิดการ์ดได้');
    ok(await js("document.querySelectorAll('.doc-row').length===12 && document.getElementById('docs-cnt').textContent==='3/12'"), 'แท็บเอกสารมีครบ 12 แบบ และนับที่ออกแล้ว 3');
    await shot('ux-docs');
    await click('#tab-form');
    // แก้ชื่องานแล้วบันทึก (ออนไลน์)
    const typeSubject = (t) => js(`(function(){var e=document.getElementById('f-subject'); e.value=${JSON.stringify(t)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await typeSubject('งานทดสอบ PR00001 แก้จากโปรแกรม');
    await js("document.getElementById('act-save').click()");
    for (let i = 0; i < 50 && m.st.procs.PR00001.proc.subject !== 'งานทดสอบ PR00001 แก้จากโปรแกรม'; i++) await wait(100);
    ok(m.st.procs.PR00001.proc.subject === 'งานทดสอบ PR00001 แก้จากโปรแกรม', 'บันทึกจากโปรแกรมไปถึงเซิร์ฟเวอร์');
    // กดบันทึกแล้วสลับงานทันที: รอบันทึกเสร็จแล้วไปต่อเอง ไม่ถามและข้อมูลไม่หาย
    await typeSubject('บันทึกแล้วสลับทันที');
    await js("document.getElementById('act-save').click(); document.querySelector('.p-card[data-id=\"PR00002\"]').click()");
    await until("document.getElementById('ed-h').textContent.includes('PR00002')", 'สลับงานหลังบันทึก');
    ok(m.st.procs.PR00001.proc.subject === 'บันทึกแล้วสลับทันที' && !(await js("!!document.querySelector('.modal')")), 'บันทึกแล้วสลับงานทันที: ข้อมูลถึงเซิร์ฟเวอร์ก่อน ไม่ถามซ้ำ');
    ok(await js("document.querySelector('.p-card[data-id=\"PR00001\"] .t').textContent==='บันทึกแล้วสลับทันที'"), 'รายการด้านซ้ายเปลี่ยนชื่องานตาม');
    // จอเล็กสุดที่โปรแกรมยอมให้ย่อ และจอแคบกว่านั้น (ขยายตัวอักษร)
    win.setSize(960, 600); await wait(300);
    ok(await js("document.documentElement.scrollWidth<=innerWidth && document.getElementById('ed-act').getBoundingClientRect().bottom<=innerHeight+1"), 'จอเล็กสุด 960×600: ไม่ล้น แถบปุ่มยังเห็น');
    await shot('ux-small');
    win.webContents.setZoomFactor(1.25); await wait(300);
    ok(await q('#ed-back') && !(await q('#proc-list')), 'จอแคบ: เห็นทีละฝั่ง มีปุ่มกลับรายการ'); await shot('ux-narrow');
    await click('#ed-back'); ok(await q('#proc-list .p-card'), 'จอแคบ: กลับไปรายการได้');
    win.webContents.setZoomFactor(1); win.setSize(1280, 800); await wait(200);
    await click('.p-card[data-id="PR00001"]');
    await until("document.getElementById('ed-h') && document.getElementById('ed-h').textContent.includes('บันทึกแล้วสลับทันที')", 'เปิดงานแรกอีกครั้ง');
    await click('#ed-steps [data-step="1"]'); await wait(300);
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
    // ยืนยันขั้นที่ 3: ปุ่มหลักบอกว่ากำลังยืนยัน สลับงานไม่ได้ระหว่างนั้น เสร็จแล้วรายการซ้ายเปลี่ยนสถานะ
    await click('#ed-steps [data-step="3"]'); await wait(200);
    ok(await js("!!document.getElementById('act-miss')"), 'ขั้น 3 ข้อมูลยังไม่ครบ: ปุ่มหลักพาไปช่องที่ยังว่าง');
    await click('[data-act=sametor]'); await wait(100);
    for (const [k, v] of Object.entries({ result_date: '2026-12-22', inspect_order_date: '2026-12-22', announce_date: '2026-12-22', contract_notice_date: '2026-12-22', po_date: '2026-12-23', contract_sign_days: '7', egp_project_no: '69129000001' })) await setVal('f-' + k, v);
    await wait(450);
    let left = await js("(document.getElementById('act-miss')||{title:''}).title");
    if (/วันที่รายงานขอซื้อ/.test(left)) { await click('#ed-steps [data-step="2"]'); await wait(100); await setVal('f-request_date', '2026-12-21'); await click('#ed-steps [data-step="3"]'); await wait(450); left = await js("(document.getElementById('act-miss')||{title:''}).title"); }
    ok(await js("!!document.getElementById('act-confirm')"), 'กรอกครบ: ปุ่มหลักเปลี่ยนเป็นยืนยันสั่งซื้อ ' + left);
    await click('#act-confirm');
    ok(await js("(function(){var b=[...document.querySelectorAll('.modal .btn')].find(x=>x.textContent==='ยืนยัน'); b.click(); return new Promise(r=>setTimeout(()=>{var p=document.querySelector('#act-main button'); document.querySelector('.p-card[data-id=\"PR00002\"]').click(); r(p.disabled && p.textContent.includes('กำลังยืนยัน') || !!document.querySelector('.modal'));},0));})()"), 'กดยืนยันแล้วปุ่มหลักขึ้น "กำลังยืนยัน…" ทันที');
    await until("document.querySelector('.modal') && document.querySelector('.modal').innerText.includes('ได้เลขคำสั่งผู้ตรวจรับ')", 'ยืนยันขั้น 3');
    ok(m.st.procs.PR00001.proc.status === 'ordered' && await js("document.querySelector('.p-card.on').dataset.id==='PR00001' && document.querySelector('.p-card.on').innerText.includes('สั่งซื้อแล้ว')"), 'ยืนยันแล้วได้เลข งานเดิมยังเปิดอยู่ และรายการซ้ายเปลี่ยนสถานะ');
    await js("[...document.querySelectorAll('.modal .btn')].find(b=>b.textContent==='ภายหลัง').click()");
    // กรรมการเพิ่มลดได้: 3 → 4 → 3 → คนเดียว → บันทึก → เปิดใหม่ยังเป็นคนเดียว
    await click('#ed-steps [data-step="3"]'); await wait(200);
    const roles = () => js("[...document.querySelectorAll('#sec-ic3 .slot .role')].map(e=>e.textContent.replace('*','').trim())");
    ok((await roles()).length === 3, 'ผู้ตรวจรับปกติ 3 คน');
    await click('[data-cmadd="INSPECT"]'); await wait(100);
    ok((await roles()).join('|') === '1. ประธานกรรมการ|2. กรรมการ|3. กรรมการ|4. กรรมการและเลขานุการ' && await js("document.querySelector('#sec-ic3 input[data-i=\"2\"]').value===''"), 'เพิ่มกรรมการ: ช่องใหม่แทรกก่อนเลขานุการ');
    await shot('cmte-4');
    await click('[data-cmrm="INSPECT"][data-i="2"]'); await wait(100);
    ok((await roles()).length === 3 && !(await js("!!document.querySelector('[data-cmrm]')")), 'ลบแล้วกลับเป็น 3 คน และลบต่ำกว่า 3 ไม่ได้');
    await click('[data-cmset="INSPECT"]'); await wait(100);
    ok((await roles()).join('|') === '1. ผู้ตรวจรับพัสดุ', 'แต่งตั้งผู้รับผิดชอบคนเดียว');
    await shot('cmte-1');
    await js("document.getElementById('act-save').click()");
    for (let i = 0; i < 50 && m.st.procs.PR00001.committees.filter((c) => c.kind === 'INSPECT').length !== 1; i++) await wait(100);
    ok(m.st.procs.PR00001.committees.some((c) => c.kind === 'INSPECT' && c.role_label === 'ผู้ตรวจรับพัสดุ'), 'บันทึกผู้ตรวจรับคนเดียวถึงเซิร์ฟเวอร์');
    await click('.p-card[data-id="PR00002"]'); await until("document.getElementById('ed-h').textContent.includes('PR00002')", 'ไปงานอื่น');
    await click('.p-card[data-id="PR00001"]'); await until("document.querySelector('.p-card.on').dataset.id==='PR00001' && !document.getElementById('ed-h').textContent.includes('PR00002')", 'กลับมา');
    await click('#ed-steps [data-step="3"]'); await wait(200);
    ok((await roles()).length === 1, 'เปิดใหม่ยังเป็นคนเดียว');
    // 0.9.0 กิจกรรมจากแผนงาน: เมนูโครงการ, งานเดิมที่ไม่ผูกกิจกรรม/พิมพ์ชื่อโครงการเอง, เลือกกิจกรรมแล้วเติมข้อมูล+งบคงเหลือ
    await js("App.setView('reg');RegUI.go('plan');1");
    await until("!document.getElementById('page-plan').hidden && !!document.getElementById('page-plan').textContent.trim() && !document.querySelector('#page-plan .loading')", 'หน้าโครงการ');
    ok(await js("document.getElementById('page-proc').hidden && !document.querySelector('#page-plan .banner.bad')"), 'เมนู "โครงการ" เปิดหน้านำเข้ากิจกรรมได้');
    await shot('plan-page');
    await js("Tools.open('proc');1");
    await until("!document.getElementById('page-proc').hidden && document.getElementById('page-plan').hidden", 'กลับหน้างานจัดซื้อ');
    ok(true, 'กลับมาหน้างานจัดซื้อได้ งานเดิมยังเปิดอยู่');
    await click('.p-card[data-id="PR00002"]'); await until("document.getElementById('ed-h').textContent.includes('PR00002')", 'เปิดงาน PR00002');
    await click('#ed-steps [data-step="1"]'); await wait(300);
    ok(await js("!!document.getElementById('f-plan') && !!document.getElementById('f-project_name')"), 'งานเดิมที่ไม่มีรหัสโครงการ: มีช่องค้นหากิจกรรม และยังพิมพ์ชื่อโครงการเองได้');
    await js(`(function(){var e=document.getElementById('f-project_name'); e.value='โครงการพิมพ์เอง'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await click('#act-save');
    for (let i = 0; i < 50 && m.st.procs.PR00002.proc.project_name !== 'โครงการพิมพ์เอง'; i++) await wait(100);
    ok(m.st.procs.PR00002.proc.project_name === 'โครงการพิมพ์เอง' && !m.st.procs.PR00002.proc.project_id, 'บันทึกงานที่พิมพ์ชื่อโครงการเอง (ไม่ผูกกิจกรรม) ถึงเซิร์ฟเวอร์');
    await js(`(function(){var e=document.getElementById('f-plan'); e.focus(); e.value='สมมุติ'; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await until("!!document.querySelector('.combo-list [data-i]')", 'รายการกิจกรรม');
    ok(await js("document.querySelector('.combo-list').textContent.includes('คงเหลือ 50,000')"), 'รายการกิจกรรมบอกงบคงเหลือ');
    await js("document.querySelector('.combo-list [data-i]').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");
    await until("!!document.querySelector('.modal') && document.querySelector('.modal').textContent.includes('มีข้อมูลที่กรอกไว้แล้ว')", 'ถามก่อนทับชื่อโครงการที่พิมพ์เอง');
    ok(true, 'เลือกกิจกรรมแล้ว ถามก่อนทับชื่อโครงการที่พิมพ์ไว้');
    await js("[...document.querySelectorAll('.modal .btn')].find((b) => b.textContent.includes('ใช้ข้อมูลของกิจกรรม')).click()");
    await until("!!document.getElementById('plan-card') && document.getElementById('f-project_name').value.includes('สมมุติหนึ่ง')", 'เติมข้อมูลจากกิจกรรม');
    ok(await js("document.getElementById('f-responsible_unit').value==='งานทดสอบ'"), 'เลือกกิจกรรมแล้วเติมโครงการและหน่วยงานให้');
    ok(await js("!!document.querySelector('[data-plan-budget]') && document.querySelector('[data-plan-budget]').textContent.includes('คงเหลือ')"), 'การ์ดกิจกรรมแสดงงบคงเหลือ');
    await shot('plan-picked');
    await click('#act-save');
    for (let i = 0; i < 50 && m.st.procs.PR00002.proc.project_id !== 'TEST-A1'; i++) await wait(100);
    ok(m.st.procs.PR00002.proc.project_id === 'TEST-A1' && m.st.procs.PR00002.proc.activity_name === 'กิจกรรมสมมุติซื้อของ', 'บันทึกงานที่ผูกกิจกรรมถึงเซิร์ฟเวอร์');
    // 0.10 ฐานยี่ห้อ: เมนูยี่ห้อและราคา / ของที่ต้องการ, ราคาอ้างอิงในรายการพัสดุของงาน
    await js("App.setView('reg');RegUI.go('brand');1");
    await until("!document.getElementById('page-brand').hidden && document.getElementById('page-brand').textContent.includes('ยี่ห้อสมมุติเอ')", 'หน้ายี่ห้อและราคา');
    ok(await js("!document.querySelector('#page-brand .banner.bad')"), 'เมนู "ยี่ห้อและราคา" แสดงยี่ห้อในฐาน');
    await shot('brand-page');
    await js("Tools.open('wish');1");
    await until("!document.getElementById('page-wish').hidden && !!document.getElementById('page-wish').textContent.trim() && !document.querySelector('#page-wish .loading')", 'หน้าของที่ต้องการ');
    ok(await js("!document.querySelector('#page-wish .banner.bad')"), 'เมนู "ของที่ต้องการ" เปิดได้');
    await js("Tools.open('proc');1");
    await until("!document.getElementById('page-proc').hidden", 'กลับงานจัดซื้อ');
    await click('.p-card[data-id="PR00001"]'); await until("document.querySelector('.p-card.on') && document.querySelector('.p-card.on').dataset.id==='PR00001'", 'เปิด PR00001');
    let seenRef = false;
    for (const st of [1, 2]) {
      await click('#ed-steps [data-step="' + st + '"]'); await wait(400);
      if (await js("[...document.querySelectorAll('[data-brand-cmp]')].some((e) => e.textContent.includes('ยี่ห้อสมมุติเอ'))")) { seenRef = true; break; }
    }
    ok(seenRef, 'รายการพัสดุของงานแสดงราคาอ้างอิงจากฐานยี่ห้อ');
    await shot('brand-in-job');
    // รุ่น 0.11: ข้อมูลในเครื่อง (หน้าตั้งค่า) ผู้ไม่ใช่ผู้ดูแลไม่เห็นปุ่มย้าย, ผู้ดูแลย้ายแล้วเห็นผลเทียบ
    await js("App.settings('local');1");
    await until("document.getElementById('m-status').textContent.includes('สำเนาสำรอง')", 'ส่วนข้อมูลในเครื่อง');
    ok(await js("document.getElementById('m-migrate').classList.contains('hidden') && document.getElementById('m-status').textContent.includes('ยังไม่ได้ย้าย')"), 'ข้อมูลในเครื่อง: ยังไม่ย้าย และบัญชีเจ้าหน้าที่ไม่เห็นปุ่มย้าย');
    m.st.users.officer1.roles.push('admin');
    await js("App.setView('proc');1"); await js("document.getElementById('btn-sync').click()"); await wait(800);
    await js("App.settings('local');1");
    await until("!document.getElementById('m-migrate').classList.contains('hidden')", 'ปุ่มย้ายของผู้ดูแล');
    await js('window.confirm = () => true; 1');
    await click('#m-migrate');
    await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายข้อมูลเสร็จ');
    ok(await js("document.getElementById('m-msg').textContent.includes('ตรงกับเซิร์ฟเวอร์ทุกตาราง') && document.getElementById('m-status').textContent.includes('ย้ายข้อมูลลงเครื่องแล้ว') && document.querySelectorAll('#m-table table.mini tr').length > 7"), 'ผู้ดูแลย้ายข้อมูลทุกตาราง เห็นจำนวนแถวตรงกันและเลขล่าสุด');
    await shot('v011-local-data');
    await click('#m-backup');
    await until("document.getElementById('m-msg').textContent === 'สำรองแล้ว'", 'สำรองทันที');
    ok(true, 'กดสำรองทันทีได้');
    m.st.users.officer1.roles = m.st.users.officer1.roles.filter((r) => r !== 'admin');
    await js("App.setView('proc');1"); await wait(300);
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
    ok(await js("document.getElementById('err').textContent.includes('สั่งออก')"), 'ผู้ดูแลสั่งออก → กลับหน้าเข้าสู่ระบบพร้อมข้อความ');
    await shot('d2a-revoked');
  } catch (e) {
    fail.push(e.message); console.log('FAIL ' + e.message);
    try { console.log('err=' + await js("document.getElementById('err').textContent") + ' toast=' + await js("document.getElementById('toast').textContent")); console.log((await js("document.getElementById('page-proc').innerText")).slice(0, 600)); await shot('fail'); } catch (x) { /* */ }
  }
  await m.close();
  console.log(fail.length ? 'E2E FAILED: ' + fail.length : 'E2E PASSED');
  app.exit(fail.length ? 1 : 0);
});
