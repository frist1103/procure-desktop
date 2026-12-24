'use strict';
/** เรื่องใหม่ของ 0.14 ในโปรแกรมจริง: หยิบพัสดุต่อเนื่อง งานต้นแบบ โฟลเดอร์งาน หน้าเอกสาร แถบสถานะ ผู้เบิก เวลา และเครื่องที่ดูได้อย่างเดียว · รัน: electron test/ui-v14.js */
process.env.PROCURE_MAIN = 'lib';
const fs = require('fs'), path = require('path');
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  let hold = null, conv = 0;
  const pdf = async (jobs) => { conv++; if (hold) await hold.p; for (const j of jobs) { await new Promise((r) => setTimeout(r, 250)); fs.writeFileSync(j.dst, 'PDF'); } return { ok: true, results: jobs.map((j) => ({ src: j.src, ok: true })) }; };
  const K = await kit(boot, seed, process.env.SHOT_DIR, null, { pdf }), { js, until, shot, click, press, type, pick, wait } = K; let bad = 0;
  const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const act = "document.getElementById('act-main')", T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`), V = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).value`);
  const top = async (t) => { if (!(await js(`!!document.querySelector('[data-tp=${t}].on')`))) await click(`[data-top=${t}]`); };
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
    await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'ล็อกอิน');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(300);
    // รายการงาน: เวลา และเรียงตามหัวตาราง
    ok(/\d+ ธ\.ค\. 69 \d\d:\d\d/.test(await T('#proc-list tr.p-card .tm')), 'รายการงานบอกเวลาแก้ล่าสุดเป็น พ.ศ.');
    await click('[data-sort=created_at]'); const c1 = await js("[...document.querySelectorAll('#proc-list table')[0].querySelectorAll('tr.p-card td:nth-child(5)')].map(e=>e.innerText)"); await click('[data-sort=created_at]'); const c2 = await js("[...document.querySelectorAll('#proc-list table')[0].querySelectorAll('tr.p-card td:nth-child(5)')].map(e=>e.innerText)");
    ok(c1.length > 2 && c1.join() === c2.slice().reverse().join(), 'กดหัวตารางเรียงตามวันที่สร้าง กดซ้ำกลับด้าน'); await click('[data-sort=updated_at]');
    // หยิบของต่อเนื่อง
    await click('#p-new'); await type('#ct-q', 'กระดาษ'); await until("document.querySelectorAll('#ct-l [data-ci]').length>=5", 'ผลค้น');
    for (let i = 0; i < 4; i++) await click(`#ct-l [data-ci="${i}"]`);
    ok(await js("document.querySelectorAll('#sec-items .itw').length===4&&document.getElementById('ct-q').value==='กระดาษ'&&document.activeElement.id==='ct-q'"), 'หยิบ 4 อย่างติดกัน คำค้นอยู่ที่เดิม เคอร์เซอร์อยู่ช่องค้น');
    await click('#ct-l [data-ci="0"]'); ok(await V('[data-it="0"][data-ik=qty]') === '2', 'หยิบซ้ำ = จำนวน +1');
    await type('#ct-q', 'ปากกา'); await js("document.getElementById('ct-q').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));document.getElementById('ct-q').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))"); await wait(60);
    ok(/ไวท์บอร์ด/.test(await V('[data-it="4"][data-ik=description]')), 'ลูกศรลงแล้ว Enter ก็หยิบได้');
    await type('#ct-q', 'ค่าบริการติดตั้ง'); await click('#ct-l .new'); ok(await V('[data-it="5"][data-ik=description]') === 'ค่าบริการติดตั้ง', 'ของที่ไม่มีในทะเบียน เพิ่มเป็นชื่อใหม่ได้');
    const pr = ['120', '95', '85', '25', '22', '1500']; for (let i = 0; i < 6; i++) { await type(`[data-it="${i}"][data-ik=qty]`, String([20, 10, 5, 12, 24, 1][i])); await type(`[data-it="${i}"][data-ik=unit_price]`, pr[i]); if (i === 5) await type(`[data-it="${i}"][data-ik=unit]`, 'งาน'); }
    ok(/6 รายการ/.test(await T('#nw-n')) && /6,103\.00|6,/.test(await T('#nw-n')), 'ยอดรวมด้านล่าง ' + await T('#nw-n'));
    await click('#sec-items [data-itrm="3"]'); ok(await js("document.querySelectorAll('#sec-items .itw').length===5"), 'ลบรายการได้');
    await js("document.getElementById('ct-q').value='';document.getElementById('ct-q').dispatchEvent(new Event('input'))"); await type('#ct-q', 'กระดาษ'); await pick('#f-plan', 'ค่าย'); await js("document.getElementById('nw-r').scrollTop=0"); await shot('new-job'); await K.see('#nw-like');
    // งานต้นแบบ: ข้อความมา กรรมการไม่มา
    K.st.procs.PR00004.specs = [{ section: 'spec', line_no: 1, text: 'คุณลักษณะจากงานเก่า' }]; K.st.procs.PR00004.committees = [1, 2, 3].map((n) => ({ kind: 'TOR', seq: n, person_id: 'P' + n, role_label: 'กรรมการ' })); K.st.procs.PR00004.proc.delivery_days = '45'; K.st.procs.PR00004.proc.updated_at = '2026-12-24 08:00:00';
    await js("window.api.sync({full:true})"); await wait(300);
    await pick('#nw-like', 'กีฬา'); ok(/กรรมการ.*ต้องเลือกใหม่/.test(await js("document.querySelector('.like').parentNode.innerText.replace(/\\n/g,' ')")), 'บอกว่ากรรมการไม่คัดลอก'); await shot('new-like');
    await type('#f-subject', 'วัสดุสำนักงานค่ายวิชาการ'); await click('#nw-make'); await until("!!document.getElementById('ed-h')", 'แฟ้มงาน'); await wait(300);
    const id = await js("document.querySelector('#ed-h')&&Object.keys(1)&&window.ProcUI.jobs()[0].proc_id"); const d = K.st.procs[id];
    ok(d.specs.some((s) => /งานเก่า/.test(s.text)) && String(d.proc.delivery_days) === '45' && !d.committees.length, 'ต้นแบบ: ข้อความ TOR กับเงื่อนไขมา กรรมการว่าง');
    ok(!d.proc.requester_id, 'ยังไม่ตั้งผู้เบิกจากเจ้าของกิจกรรม');
    // โฟลเดอร์งาน: กดได้ตั้งแต่ยังไม่มีเอกสาร
    await click('#ed-folder'); await until('true', ''); await wait(200); const dir = K.opened[K.opened.length - 1] || ''; ok(dir.startsWith(K.docRoot) && fs.existsSync(dir), 'เปิดโฟลเดอร์งานได้ทันทีหลังสร้าง: ' + path.basename(dir));
    fs.writeFileSync(path.join(dir, 'ใบเสนอราคา ร้านตัวอย่าง.jpg'), 'x');
    await js("document.getElementById('ed-mid').scrollTop=0"); await shot('job-new');
    // ผู้เบิกตามประธาน TOR จนกว่าจะแก้เอง
    for (let i = 0; i < 3; i++) await pick(`input[data-cm="TOR"][data-i="${i}"]`, ['วิชัย', 'สมหญิง', 'มาลี'][i]);
    await click('[data-step="5"]'); await wait(150); await top('who');
    ok(/วิชัย/.test(await V('#f-requester')) && /ประธานกรรมการกำหนด TOR/.test(await T('#src-req')), 'ผู้เบิก = ประธานกรรมการกำหนด TOR'); ok(await V('#f-dept') === 'งานพัสดุ', 'กลุ่มงานมาจากกิจกรรม'); await shot('requester');
    await click('[data-step="1"]'); await top('tor'); await pick('input[data-cm="TOR"][data-i="0"]', 'อรทัย'); await click('[data-step="5"]'); await wait(150); await top('who');
    ok(/อรทัย/.test(await V('#f-requester')), 'เปลี่ยนประธาน ผู้เบิกเปลี่ยนตาม'); await press('ใช้เจ้าของโครงการ'); ok(/สมหญิง/.test(await V('#f-requester')), 'ทางลัดเลือกเจ้าของโครงการ');
    await click('[data-step="1"]'); await top('tor'); await pick('input[data-cm="TOR"][data-i="0"]', 'ประเสริฐ'); await wait(1300); ok(K.st.procs[id].proc.requester_id === 'P2', 'เลือกเองแล้ว เปลี่ยนประธานไม่ทับ');
    // ทำเอกสาร แก้ แล้วทำใหม่ระหว่าง PDF ยังไม่เสร็จ
    await top('order'); await type('#f-tor_order_no', '112'); await wait(450);
    hold = {}; hold.p = new Promise((r) => { hold.open = r; });
    await click('#act-main'); await until(act + ".textContent.includes('ไปขั้นขอซื้อ')", 'ทำเอกสารขั้น 1');
    ok(/กำลังทำ PDF/.test(await T('#ed-rt')), 'แผงขวาบอกว่ากำลังทำ PDF'); await until("document.getElementById('stat-t').textContent.includes('ทำ PDF')", 'แถบสถานะ'); await wait(2700); await shot('job-pdf'); ok(/วินาที/.test(await T('#stat-t')), 'แถบสถานะบอกเวลาที่ใช้: ' + await T('#stat-t'));
    await click('#stat-b'); await wait(300); ok(/กำลังทำ/.test(await T('#stat-log')) && /สร้างงาน/.test(await T('#stat-log')), 'กดดูบันทึกการทำงาน'); await shot('log'); await click('#stat-copy'); await wait(400); const cb = String(await require('electron').clipboard.readText()); ok(/รุ่น \d+\.\d+/.test(cb) && /ทำ Word/.test(cb) && /แรม/.test(cb), 'คัดลอกบันทึกได้: ' + cb.split('\n')[2]); await click('#stat-x');
    await top('what'); await type('#f-subject', 'กระดาษและอุปกรณ์สำนักงานค่ายวิชาการ'); await wait(1300);
    ok(await js(act + ".textContent.includes('ทำเอกสารขั้นนี้ใหม่')") && /ก่อนแก้ข้อมูล/.test(await T('#ed-rt')), 'บอกว่าเอกสารเก่ากว่าข้อมูล'); await shot('job-stale');
    await click('#act-main'); await until(act + ".textContent.includes('ไปขั้นขอซื้อ')", 'ทำใหม่ได้แม้ PDF เก่ายังไม่เสร็จ'); hold.open(); hold = null; await until("document.querySelectorAll('#ed-rt .doc-row a.btn').length>=6", 'PDF ครบ', 9000);
    const f1 = await js("decodeURIComponent(document.querySelector('#ed-rt a.btn').href)"); ok(/ค่ายวิชาการ/.test(f1), 'ลิงก์ชี้ไปที่ฉบับใหม่ในโฟลเดอร์ชื่อใหม่'); ok(!/ก่อนแก้ข้อมูล/.test(await T('#ed-rt')), 'คำเตือนหายไปหลังทำใหม่');
    await top('what'); await js("document.getElementById('ed-mid').scrollTop=0"); await shot('job-items'); ok(await js("document.getElementById('ed-hh').getBoundingClientRect().top<200"), 'เห็นว่าอยู่ขั้นไหนตลอด'); await click('[data-top=what]');
    // หน้าเอกสาร
    await click('#main-nav [data-view=doc]'); await until("/ไฟล์/.test(document.getElementById('dc-n').textContent)&&!!document.querySelector('.docs .jb')", 'หน้าเอกสาร'); await wait(300);
    await click('.docs .jb .nm'); await wait(100); ok(await js("document.querySelectorAll('.docs .on .fr').length===4"), 'กางงาน: เอกสาร 3 แบบ และไฟล์ที่วางเพิ่ม 1'); await shot('docs');
    await type('#dc-q', 'ใบเสนอราคา'); await wait(250); ok(await js("document.querySelectorAll('.docs .jb').length===1&&document.querySelectorAll('.docs .fr').length===1"), 'ค้นชื่อไฟล์ เจอไฟล์เลยไม่ต้องกาง'); await shot('docs-find');
    await js("document.querySelector('.docs .fr a').click()"); await wait(200); ok(/ใบเสนอราคา.*jpg$/.test(K.opened[K.opened.length - 1]), 'เปิดไฟล์ภาพได้');
    await type('#dc-q', 'ไวท์บอร์ด'); await wait(250); ok(await js("document.querySelectorAll('.docs .jb').length===1"), 'ค้นด้วยชื่อพัสดุ'); await type('#dc-q', ''); await js("document.getElementById('dc-t').value='F03';document.getElementById('dc-t').dispatchEvent(new Event('change'))"); await wait(100); ok(await js("document.querySelectorAll('.docs .fr').length===1&&document.querySelector('.docs .fr').innerText.includes('ขอบเขต')"), 'กรองตามชนิดเอกสาร');
    await click('.docs [data-fo]'); await wait(200); ok(fs.statSync(K.opened[K.opened.length - 1]).isDirectory(), 'เปิดโฟลเดอร์จากหน้าเอกสาร'); await click('#dc-root'); await wait(150); ok(K.opened[K.opened.length - 1] === K.docRoot, 'เปิดโฟลเดอร์เอกสารทั้งหมด');
    await click('.docs [data-jo]'); await until(`window.ProcUI.isOpen('${id}')`, 'เปิดงานจากหน้าเอกสาร'); ok(true, 'เปิดงานจากหน้าเอกสาร');
    // ไฟล์หาย: บอกเป็นคำธรรมดา
    fs.rmSync(new URL(await js("document.querySelector('#ed-rt a.btn').href"))); await js("document.querySelector('#ed-rt a.btn').click()"); await wait(250); ok(/ไม่พบไฟล์นี้แล้ว/.test(await T('#toast')), 'ไฟล์ถูกลบไปแล้ว บอกให้รู้');
    // e-GP: คำ
    await click('[data-step="3"]'); await top('egp'); ok(/ชื่องานที่ลงไว้ใน e-GP/.test(await T('#ed-body')) && /ใบสั่งซื้อข้อ 2/.test(await T('#ed-body')), 'คำอธิบายช่อง e-GP'); await shot('egp');
    // เครื่องที่ส่งต่อแล้ว: ดูได้อย่างเดียว
    const rev = K.st.procs[id].proc.rev; await js("App.S.readOnly=true;window.ProcUI.relock()"); await wait(200);
    ok(await js("!document.getElementById('act-main')&&[...document.querySelectorAll('#ed-body input')].every(i=>i.disabled)"), 'ดูได้อย่างเดียว: ไม่มีปุ่มออกเลข ช่องแก้ไม่ได้'); await shot('readonly'); await wait(1200); ok(K.st.procs[id].proc.rev === rev, 'ไม่บันทึกเอง');
    await click('#ed-back'); await wait(300); ok(await js("!document.getElementById('p-new')"), 'หน้าแรกไม่มีปุ่มสร้างงาน');
    // จอแคบ
    await js("App.S.readOnly=false;window.ProcUI.relock()"); K.win.setContentSize(1024, 640); await wait(300); await shot('narrow-home'); await js("window.ProcUI.openJob('" + id + "',1)"); await wait(500); await top('what'); await shot('narrow-job'); await click('#ed-back'); await wait(200); await click('#p-new'); await K.take('กระดาษ'); await shot('narrow-new'); ok(await js("document.querySelector('.nw2').scrollWidth<=document.querySelector('.nw2').clientWidth+1&&document.getElementById('sec-items').scrollWidth<=document.getElementById('sec-items').clientWidth+1"), 'จอแคบไม่ล้น');
    ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail'); }
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
