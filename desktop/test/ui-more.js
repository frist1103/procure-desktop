'use strict';
/** ส่วนที่เหลือของหน้าจอ: รหัสชั่วคราว บันทึกช้า/บันทึกไม่ได้ กรรมการยืดหยุ่น โครงการพิมพ์เอง จัดทำเอกสารแล้วไปหน้าอื่น เอกสารไม่สำเร็จ ยกเลิกงาน ยี่ห้อ คำขอ ผู้ดูแล อัปเดต */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  const K = await kit(boot, async (st) => { await seed(st); Object.values(st.procs).filter((d) => d.proc.status === 'draft').forEach((d) => Object.assign(d.proc, { tor_memo_date: '2026-12-21', tor_order_date: '2026-12-22', delivery_days: '15', price_validity_days: '15', warranty_years: '1', repair_days: '7', contract_sign_days: '7', price_source: 'ราคามาตรฐาน' })); st.procs.PR00003.committees = ['P1', 'P2', 'P3'].map((x, i) => ({ proc_id: 'PR00003', kind: 'TOR', seq: i + 1, person_id: x, role_label: 'กรรมการ' })); st.users.officer1.must_change = true; }, process.env.SHOT_DIR), { js, until, shot, click, press, type, pick, wait, st } = K; let bad = 0;
  const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const step = async (t, f) => { try { await f(); } catch (e) { bad++; console.log('FAIL ' + t + ': ' + e.message + ' ' + K.errs.join(' | ')); await shot('fail'); await js("document.querySelectorAll('.modal-bg').forEach(e=>e.remove())"); } };
  const T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{textContent:''}).textContent`);
  const open = async (id) => { if (await js("!document.getElementById('ed-back')||!document.getElementById('ed-back').offsetParent")) await click('#main-nav [data-view=proc]'); if (await js("!!document.getElementById('ed-back')&&!!document.getElementById('ed-back').offsetParent")) await click('#ed-back'); await click(`tr[data-id="${id}"] .nm`); await until(`document.getElementById('act-main')&&ProcUI.isOpen('${id}')`, 'เปิด ' + id); };
  await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
  await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
  await step('เข้าสู่ระบบ', async () => {
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='ผิดแน่นอน';document.getElementById('f-login').requestSubmit()"); await until("!document.getElementById('err').classList.contains('hidden')", 'บอกว่ารหัสผิด'); await shot('login-wrong');
    await js("document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()"); await until("!document.getElementById('v-must').classList.contains('hidden')", 'ตั้งรหัสใหม่'); await shot('must');
    await js("m=(i,v)=>document.getElementById(i).value=v;m('m-old','NewPass9999');m('m-new','Better12345');m('m-new2','Better12345');document.getElementById('f-must').requestSubmit()"); await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); ok(true, 'รหัสชั่วคราว ตั้งรหัสใหม่ แล้วเข้าหน้างาน'); await wait(300);
  });
  const id = await js("[...document.querySelectorAll('#proc-list tr.p-card')].find(r=>r.innerText.includes('ขั้นกำหนด TOR')).dataset.id"); const P = () => st.procs[id];
  await step('บันทึกช้า', async () => {
    await open(id); st.slow = { action: 'save', ms: 1200 }; await click('[data-top=order]'); await type('#f-tor_order_no', '1'); await wait(1000); await type('#f-tor_order_no', '12'); await wait(200); await type('#f-tor_order_no', '123');
    ok(await js("document.activeElement.id==='f-tor_order_no'&&document.activeElement.value==='123'"), 'พิมพ์ต่อระหว่างบันทึก เคอร์เซอร์และตัวอักษรไม่หาย'); await until("document.getElementById('sv').textContent.includes('บันทึก')", 'sv'); await wait(3800);
    ok(P().proc.tor_order_no === '123' && await js("document.getElementById('f-tor_order_no').value==='123'"), 'บันทึกช้า ได้ค่าล่าสุดครบ (' + P().proc.tor_order_no + ')'); st.slow = null;
  });
  await step('กรรมการ', async () => {
    await click('[data-top=tor]'); const roles = () => js("[...document.querySelectorAll('[data-tp=tor] .role')].map(e=>e.firstChild.textContent.replace('*','')).join('|')");
    await click('[data-cmadd=TOR]'); ok(await roles() === '1. ประธานกรรมการ|2. กรรมการ|3. กรรมการ|4. กรรมการและเลขานุการ', 'เพิ่มกรรมการเป็น 4 คน'); await shot('cm4'); await click('[data-cmrm=TOR]'); await click('[data-cmset=TOR][data-n="1"]'); ok(await roles() === '1. ผู้กำหนด TOR', 'แต่งตั้งผู้รับผิดชอบคนเดียว'); await pick('input[data-cm=TOR]', 'วิชัย'); await wait(1300);
    ok(P().committees.filter((c) => c.kind === 'TOR').length === 1, 'บันทึกผู้กำหนด TOR คนเดียว');
    await click('[data-cmset=TOR][data-n="3"]'); await click('[data-act=lastcm]'); await wait(500); ok(await js("[...document.querySelectorAll('input[data-cm=TOR]')].every(e=>e.value)"), 'ใช้ชุดเดียวกับงานก่อน เติมครบ 3 คน');
  });
  await step('โครงการพิมพ์เอง', async () => {
    await click('[data-top=money]'); await shot('money-manual'); await type('#f-project_name', 'โครงการพิมพ์เอง'); await js("document.activeElement.blur()"); await type('#f-admin_group', 'กลุ่มบริหารงบประมาณ'); await type('#f-responsible_unit', 'งานตัวอย่าง'); await type('#f-budget_source', 'เงินรายได้'); await type('#f-budget_year', '2570'); await type('#f-budget_amount', '5000'); await click('input[name=r-budget_type]'); await wait(1300);
    ok(P().proc.project_name === 'โครงการพิมพ์เอง' && P().proc.budget_source === 'เงินรายได้', 'งานนอกแผน พิมพ์โครงการเองได้');
    await pick('#f-plan', 'ค่าย'); await wait(300); await shot('plan-over'); if (await js("!!document.querySelector('.modal')")) await js("document.querySelector('.modal .btns .primary').click()"); await wait(1200); ok(!!P().proc.project_id, 'เลือกกิจกรรมทีหลังได้ ' + P().proc.project_name);
  });
  await step('ของหลายรายการ', async () => {
    await click('[data-top=what]'); if (!(await js("!!document.getElementById('ct-q')"))) await click('[data-act=cat]'); await type('#ct-q', 'ของที่ไม่อยู่ในทะเบียน'); await click('#ct-l .new'); await K.take('หมึก'); ok(await js("document.querySelectorAll('.itw').length>=2&&document.getElementById('ct-q').value==='หมึก'"), 'ในแฟ้มงานก็หยิบต่อเนื่องได้'); await click('.itw .tx'); await wait(1300);
    ok(P().items.some((i) => i.description === 'ของที่ไม่อยู่ในทะเบียน'), 'พิมพ์ชื่อพัสดุเองได้'); await js("document.querySelector('.itw').scrollIntoView()"); await shot('items-more');
  });
  await step('ข้อความ TOR', async () => { await click('[data-top=text]'); await type('[data-sp=spec]', 'คุณลักษณะตัวอย่าง'); await js("[...document.querySelectorAll('[data-sp=background],[data-sp=objective]')].forEach(e=>{e.value='ข้อความตัวอย่าง';e.dispatchEvent(new Event('input',{bubbles:true}))})"); await wait(300); console.log('ok    ปุ่มหลัก: ' + await T('#act-main') + ' · ' + await js("[...document.querySelectorAll('.rw.no .rh')].map(e=>e.innerText.replace(/\\n/g,' ')).join(' / ')")); await shot('before-gen'); });
  await step('จัดทำเอกสารแล้วไปหน้าอื่น', async () => {
    const t0 = Date.now(); await click('#act-main'); await js("var b=document.getElementById('act-main');b&&b.click()"); ok(Date.now() - t0 < 700, 'กดแล้วจอไม่ค้าง'); await click('#main-nav [data-view=wish]'); await until("document.getElementById('notes').innerText.includes('เอกสารพร้อมแล้ว')", 'การ์ด', 9000); await wait(200); await shot('note');
    ok(await js("document.querySelectorAll('#notes .note').length===1"), 'กดซ้ำไม่ทำซ้ำ มีการ์ดเดียว'); await click('#notes [data-a=files]'); await shot('note-files'); await click('#notes [data-a=go]'); await wait(400); ok(await js(`ProcUI.isOpen('${id}')&&!document.getElementById('page-proc').hidden&&/ไปยังขั้น/.test(document.getElementById('act-main').textContent)`), 'การ์ดพากลับไปที่งาน ขั้น 1 เสร็จ');
  });
  await step('แก้หลังจัดทำเอกสาร', async () => { await click('[data-top=order]'); await type('#f-tor_order_no', '124'); await wait(1300); ok((await T('#act-main')).includes('ใหม่'), 'แก้หลังจัดทำเอกสาร ปุ่มบอกให้จัดทำใหม่: ' + await T('#act-main')); await shot('edited-after-docs'); });
  await step('เอกสารไม่สำเร็จ', async () => {
    const f = require('fs'), w = f.renameSync; f.renameSync = () => { throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); };
    await click('#act-main'); await until("!!document.querySelector('#notes .note.bad')", 'การ์ดบอกว่าไม่สำเร็จ', 6000).catch((e) => { throw e; }).finally(() => { f.renameSync = w; }); await shot('doc-fail'); ok((await T('#act-main')).includes('ใหม่') && (await T('#notes .note.bad')).includes('ปิดไฟล์นั้น') && await js("!document.getElementById('act-main').disabled"), 'จัดทำเอกสารไม่สำเร็จ: บอกสาเหตุ และกดใหม่ได้ · ' + (await T('#notes .note.bad')).slice(0, 140)); await click('#notes [data-a=close]');
  });
  await step('ยี่ห้อ', async () => {
    await click('#main-nav [data-view=reg]'); await click('[data-t=brand]'); await wait(200); await press('เพิ่มยี่ห้อ'); await wait(200); await shot('brand-form'); await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))"); await wait(150); ok(await js("!document.querySelector('.modal')"), 'Esc ปิดกล่องยี่ห้อ');
    await click('[data-t=plan]'); await js("document.querySelectorAll('#page-plan details').forEach(d=>d.open=true)"); await wait(400); await shot('plan-open');
  });
  await step('คำขอ', async () => {
    await click('#main-nav [data-view=wish]'); await press('บันทึกคำขอแทนครู'); await wait(200); await shot('wish-form'); await js("var e=document.querySelector('#wish-form input');e.value='พิมพ์ค้าง';e.dispatchEvent(new Event('input',{bubbles:true}))"); await click('#main-nav [data-view=reg]'); await click('#main-nav [data-view=wish]'); await wait(200);
    ok(await js("document.querySelector('#wish-form input')&&document.querySelector('#wish-form input').value==='พิมพ์ค้าง'"), 'คำขอที่พิมพ์ค้าง ไปหน้าอื่นแล้วกลับ ยังอยู่'); await click('[data-w=new]');
  });
  await step('ยกเลิกงาน', async () => {
    await open(id); await click('#ed-more'); await shot('menu'); if (!(await js("!!document.getElementById('ed-void')"))) { console.log('ok    บัญชีนี้ยกเลิกงานไม่ได้ จึงไม่มีเมนู'); await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))"); return; }
    await click('#ed-void'); await wait(200); await shot('void'); await js("var t=document.querySelector('.modal textarea,.modal input');t.value='ทดลองยกเลิก';t.dispatchEvent(new Event('input',{bubbles:true}));[...document.querySelectorAll('.modal .btns button')].pop().click()"); await wait(900); ok(P().proc.status === 'void', 'ยกเลิกงานพร้อมเหตุผล'); await shot('voided');
  });
  await step('ไม่มีอินเทอร์เน็ต', async () => { // รุ่น 0.11: เก็บในเครื่องแล้วส่งทีหลัง หน้าจอไม่ฟ้อง
    const o = await js("[...document.querySelectorAll('#proc-list tr.p-card')].map(r=>r.dataset.id)[1]"); await open(o); st.offline = true; await click('[data-step="1"]'); await click('[data-top=order]'); const was = st.procs[o].proc.tor_order_no; await type('#f-tor_order_no', '777').catch(() => {}); await wait(2500); console.log('ok    ไม่มีอินเทอร์เน็ต มุมขวาบน: ' + await T('#sv')); await shot('offline-edit'); await click('#ed-back'); await click(`tr[data-id="${o}"] .nm`); await wait(400); ok(await js("!/ERR_|เซิร์ฟเวอร์|อินเทอร์เน็ต/.test(document.body.innerText)"), 'แก้งานตอนไม่มีอินเทอร์เน็ต ไม่มีข้อความเรื่องอินเทอร์เน็ต (ค่าเดิม ' + was + ')'); st.offline = false; await js("document.getElementById('btn-sync').click()"); await wait(1500); ok(st.procs[o].proc.tor_order_no === '777', 'มีอินเทอร์เน็ตแล้วส่งของที่ค้างให้เอง (' + st.procs[o].proc.tor_order_no + ')');
  });
  await step('ผู้ดูแล', async () => {
    st.users.officer1.roles.push('admin'); await js("document.getElementById('btn-sync').click()"); await wait(900); await click('#btn-settings'); await js("document.getElementById('adm').open=true;window.confirm=()=>true;1"); await until("!document.getElementById('m-migrate').classList.contains('hidden')", 'ปุ่มย้าย'); await click('#m-migrate'); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ'); ok(true, await T('#m-msg')); await js("document.getElementById('adm').scrollIntoView()"); await shot('admin-migrated');
    await click('#m-backup'); await until("document.getElementById('bk-msg').textContent==='สำรองแล้ว'", 'สำรอง'); ok(true, 'สำรองทันทีได้'); await click('#main-nav [data-view=proc]');
  });
  await step('อัปเดต', async () => {
    K.win.webContents.send('update', { status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED', current: '0.11.0' }); await wait(150); ok(await js("document.getElementById('upd').classList.contains('hidden')&&!/ERR_/.test(document.body.innerText)"), 'ตรวจสอบรุ่นใหม่ไม่ได้เพราะไม่มีอินเทอร์เน็ต: ไม่ฟ้องบนจอ');
    K.win.webContents.send('update', { status: 'ready', version: '9.9.9', percent: 100, current: '0.11.0' }); await wait(150); ok(await js("!document.getElementById('upd').classList.contains('hidden')"), 'พร้อมติดตั้งแล้วจึงขึ้นแถบ'); await shot('update-ready'); await click('#upd-later'); ok(await js("document.getElementById('upd').classList.contains('hidden')"), 'เลือกติดตั้งเมื่อปิดโปรแกรมได้');
  });
  ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
