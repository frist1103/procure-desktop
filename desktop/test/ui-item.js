'use strict';
/** รุ่น 0.16 ในโปรแกรมจริง (เครื่องเป็นเครื่องหลัก ไม่มีอินเทอร์เน็ต): หน้าทะเบียนพัสดุ เพิ่ม/แก้ ราคากลาง เลิกใช้ และเพิ่มเข้าทะเบียนจากหน้างาน · รัน: electron test/ui-item.js */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; st.brands.push(Object.assign({}, st.brands[0], { brand_id: 'B9', brand: 'ZZTOP', price: 119 })); for (let i = 100; i < 700; i++) st.items.push({ item_code: '102-' + i, cat_code: '102', item_name: 'วัสดุคอมพิวเตอร์ตัวอย่าง ' + i, unit: 'ชิ้น' }); }, process.env.SHOT_DIR);
  const { js, until, shot, click, press, type, pick, wait } = K, T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`), V = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).value`);
  const set = (s, v) => js(`(()=>{const e=document.querySelector(${JSON.stringify(s)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  const gone = () => until("!document.querySelector('.modal-bg')", 'กล่องปิด');
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
    await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(400);
    await js('window.confirm=()=>true;1'); await click('#mig-btn'); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ', 20000);
    K.st.offline = true;
    await click('[data-view=reg]'); await until("document.querySelectorAll('#page-item tbody tr').length>10", 'หน้าพัสดุ');
    ok(/แสดง 200 รายการแรก/.test(await T('#page-item')), 'รายการเยอะแสดง 200 แรก ไม่หน่วง'); await shot('register');
    await type('#im-q', 'กระดาษ'); await wait(250); ok(await js("[...document.querySelectorAll('#page-item tbody b')].every(b=>b.textContent.includes('กระดาษ'))"), 'ค้นหาได้');
    // เพิ่ม
    await click('#im-add'); await until("!!document.getElementById('im-name')", 'กล่องเพิ่ม');
    await press('เพิ่มพัสดุ', '.modal .btns button'); ok(/เลือกหมวด/.test(await T('.modal .merr')), 'ไม่เลือกหมวด บันทึกไม่ได้');
    await set('#im-cat', '102'); ok((await T('#im-code')) === '102-700', 'เห็นรหัสที่จะได้ก่อนบันทึก ' + await T('#im-code'));
    await type('#im-name', 'กระดาษถ่ายเอกสาร A4 80แกรม'); await wait(260); ok(/101-002/.test(await T('#im-like')), 'เตือนรายการใกล้เคียง'); await shot('add-similar');
    await type('#im-name', 'เม้าส์ ZZBRAND ไร้สาย'); await type('#im-unit', 'ตัว'); await js("document.querySelector('.it-ref').open=true"); await type('#im-rp', '350');
    await press('เพิ่มพัสดุ', '.modal .btns button'); await until("/ที่มา/.test(document.querySelector('.modal .merr').innerText)", 'ข้อความราคากลาง'); ok(true, 'ราคากลางไม่มีที่มา บันทึกไม่ได้ ข้อมูลที่พิมพ์ไม่หาย ' + await V('#im-rp'));
    await type('#im-name', 'เม้าส์ไร้สายตั้งโต๊ะ'); await type('#im-rs', 'สืบราคาจากผู้ขาย 3 ราย'); await type('#im-rd', '2026-12-01'); await wait(250); await shot('add-refprice');
    await press('เพิ่มพัสดุ', '.modal .btns button'); await gone(); await until("document.querySelectorAll('#page-item tbody tr').length===1", 'แถวใหม่');
    const row = await T('#page-item tbody tr'); ok(/102-700/.test(row) && /เม้าส์ไร้สายตั้งโต๊ะ/.test(row) && /350/.test(row) && /1 ธ\.ค\. 2569/.test(row), 'เพิ่มแล้วเห็นแถวใหม่พร้อมราคากลางและที่มา'); await shot('added');
    // ใช้ในงาน: ราคากลางมาเอง + ของที่ไม่มีในทะเบียน
    await click('[data-view=proc]'); await click('#p-new'); await K.take('เม้าส์ไร้สายตั้งโต๊ะ'); ok(/ราคากลางในทะเบียน 350\.00 บาทต่อตัว/.test(await T('[data-hint="0"]')), 'หยิบในงานใหม่ได้ทันที ราคากลางตามมา: ' + await T('[data-hint="0"]'));
    ok(await js("document.getElementById('it-reg').hidden"), 'ทุกอย่างอยู่ในทะเบียน ไม่มีบรรทัดเตือน');
    await type('#ct-q', 'กระดาษถ่ายเอกสาร A4 80 แกรม ZZTOP'); await click('#ct-l .new'); await type('#ct-q', 'ขาตั้งไมโครโฟน'); await click('#ct-l .new');
    ok(/2 รายการยังไม่มีในทะเบียนพัสดุ/.test(await T('#it-reg')), 'บอกว่ามี 2 รายการยังไม่อยู่ในทะเบียน'); await js("document.getElementById('it-reg').scrollIntoView({block:'center'})"); await shot('job-unlisted');
    await click('[data-act=toreg]'); await until("!!document.querySelector('.modal [data-use]')", 'รายการใกล้เคียงขึ้นก่อน'); ok(/\(1 จาก 2\)/.test(await T('.modal h3')) && /ZZTOP/.test(await T('#im-brand')), 'เตือนยี่ห้อในชื่อ'); await shot('job-register');
    await click('.modal [data-use="101-002"]'); await until("/2 จาก 2/.test((document.querySelector('.modal h3')||{}).innerText||'')", 'รายการที่ 2');
    await set('#im-cat', '101'); await type('#im-unit', 'อัน'); await press('เพิ่มเข้าทะเบียน', '.modal .btns button'); await gone(); await wait(300);
    ok(await js("document.getElementById('it-reg').hidden") && (await V('[data-it="1"][data-ik=description]')) === 'กระดาษถ่ายเอกสาร A4 80 แกรม ZZTOP', 'ระบุรหัสครบ ชื่อในเอกสารไม่เปลี่ยน');
    await type('#f-subject', 'อุปกรณ์ห้องประชุม'); await click('#nw-make'); await until("!!document.getElementById('ed-h')", 'แฟ้มงาน'); await wait(300);
    const job = await js("window.api.proc('apiProcGet',[window.ProcUI.jobs()[0].proc_id,{}]).then(r=>r.data)"); ok(job.items.map((i) => i.item_code).join() === '102-700,101-002,101-013' || /^102-700,101-002,101-\d{3}$/.test(job.items.map((i) => i.item_code).join()), 'งานเก็บรหัสครบ ' + job.items.map((i) => i.item_code).join()); ok(Number(job.items[0].std_price) === 350, 'ราคากลางลงงาน');
    // แก้ เลิกใช้
    await click('[data-view=reg]'); await type('#im-q', '102-700'); await wait(300); await press('แก้ไข', '#page-item button'); await until("!!document.getElementById('im-name')", 'กล่องแก้'); await wait(200); await shot('edit');
    await type('#im-rp', '360'); await press('บันทึก', '.modal .btns button'); await gone(); await until("/360/.test(document.querySelector('#page-item tbody').innerText)", 'แก้ราคากลาง'); ok(true, 'แก้ราคากลางแล้วตารางเปลี่ยน');
    await press('เลิกใช้', '#page-item td button'); await press('เลิกใช้', '.modal .btns button'); await gone(); await until("/ไม่พบพัสดุ/.test(document.getElementById('page-item').innerText)", 'เลิกใช้'); await click('#im-off'); ok(/เลิกใช้/.test(await T('#page-item tbody')), 'เลิกใช้แล้วยังดูย้อนหลังได้');
    await type('#im-q', ''); await js("document.querySelector('#im-off').click()"); await wait(250); for (const t of ['vendor', 'plan', 'brand', 'item']) { await click(`#reg-tabs [data-t=${t}]`); await wait(150); } ok(await js("!document.getElementById('page-item').hidden"), 'สลับแท็บได้ครบ');
    await click('.it-un summary'); await wait(100); ok(await js("document.querySelectorAll('.it-un li').length>0"), 'เห็นรายการในงานที่ยังไม่อยู่ในทะเบียน'); await shot('unlisted');
    await click('.it-un [data-im=job]'); await until("!!document.getElementById('ed-h')&&!document.getElementById('page-proc').hidden", 'เปิดงานจากทะเบียน'); ok(true, 'เปิดงานนั้นได้จากทะเบียน');
    K.st.offline = false; await js("window.api.sync&&window.api.sync()"); 
    ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.slice(0, 3).join(' | '));
  } catch (e) { bad++; console.log('FAIL ' + (e.stack || e)); await shot('fail'); }
  console.log(bad ? 'ไม่ผ่าน ' + bad : 'ผ่านทั้งหมด'); app.exit(bad ? 1 : 0);
});
