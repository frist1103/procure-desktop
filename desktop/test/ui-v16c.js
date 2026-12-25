'use strict';
/** 0.16 ลิงก์ข้ามหน้า (ร้านค้า พัสดุ กิจกรรม) ปุ่มย้อนกลับ และหน้าทางลัด */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; }, process.env.SHOT_DIR);
  const { js, until, shot, click, type, pick, wait } = K, T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`), J = JSON.stringify;
  const lk = (t, root) => js(`(()=>{const a=[...document.querySelectorAll(${J((root || '') + ' a.lk')})].filter(e=>e.offsetParent&&e.textContent.includes(${J(t)}))[0];if(!a)return '';a.click();return a.dataset.lk})()`);
  const key = (o) => js(`document.dispatchEvent(new KeyboardEvent('keydown',Object.assign({bubbles:true,cancelable:true},${J(o)})))`);
  const info = async (t, l) => { await until(`!document.getElementById('page-info').hidden&&document.getElementById('page-info').innerText.includes(${J(t)})`, l || t); await wait(80); };
  const back = async () => { await click('#nav-back'); await wait(250); };
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
    await js(`document.getElementById('s-url').value=${J(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
    ok(await js("document.getElementById('nav-back').classList.contains('hidden')"), 'หน้าเข้าสู่ระบบไม่มีปุ่มย้อนกลับ');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(400);
    ok(await js("!document.getElementById('nav-back').disabled&&document.getElementById('nav-fwd').disabled"), 'ย้อนกลับไปหน้าแรกได้');
    await js('window.confirm=()=>true;1'); await click('#mig-btn'); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ', 20000); await wait(300);
    // งานใหม่ที่มีร้าน กิจกรรม และพัสดุจากทะเบียน
    await click('[data-view=proc]'); await click('#p-new'); await K.take('กระดาษ'); await pick('#f-plan', 'ค่ายวิชาการ'); await type('#f-subject', 'วัสดุค่ายวิชาการ'); await type('[data-ik=unit_price]', '120'); await click('#nw-make'); await until("ProcUI.view()==='job'", 'งานใหม่'); await wait(900);
    const id = await js("ProcUI.place().slice(4)");
    await js(`App.run('apiProcGet','${id}',{log:false}).then(d=>App.run('apiProcSave',{proc:Object.assign({},d.proc,{vendor_id:'V1'}),items:d.items,specs:d.specs,committees:[],quotes:[],cmte_flex:1,plan_link:1,baseRev:String(d.proc.rev||'0')}))`).catch((e) => console.log('save', e.message));
    await click('[data-view=proc]'); await wait(200); await js('ProcUI.home()'); await wait(700);
    ok(/ร้านตัวอย่างเครื่องเขียน/.test(await T(`#proc-list tr[data-id="${id}"] a.lk`)), 'ชื่อร้านค้าในรายการงานเป็นลิงก์'); await shot('list');
    // ---- ร้านค้า → กิจกรรม → งาน → ย้อนกลับ ----
    await js("document.getElementById('proc-list').scrollTop=60"); const t0 = await js("document.getElementById('proc-list').scrollTop");
    await lk('ร้านตัวอย่างเครื่องเขียน', '#proc-list'); await info('งานจัดซื้อจากร้านค้านี้'); ok(await js("ProcUI.view()==='home'") && /วัสดุค่ายวิชาการ/.test(await T('#page-info')) && /ยอดรวม/.test(await T('.lk-f')), 'กดชื่อร้านค้า เห็นงานทุกงานของร้าน ไม่ใช่เปิดงาน'); await shot('vendor');
    ok(await js("/ทะเบียน/.test(document.getElementById('addr-n').innerText)"), 'เมนูบอกว่าอยู่ในทะเบียน');
    await lk('ค่ายวิชาการ', '#page-info td:nth-child(2)'); await info('งานจัดซื้อของกิจกรรมนี้'); ok(/งบประมาณ/.test(await T('.lk-b')) && /คงเหลือ/.test(await T('.lk-b')) && /วัสดุค่ายวิชาการ/.test(await T('#page-info table')), 'กดชื่อกิจกรรม เห็นงบและงานจัดซื้อของกิจกรรม'); await shot('plan');
    await lk('วัสดุค่ายวิชาการ', '#page-info'); await until("!document.getElementById('page-proc').hidden&&ProcUI.view()==='job'", 'เปิดงาน'); await wait(300);
    await back(); ok(/งานจัดซื้อของกิจกรรมนี้/.test(await T('#page-info')) && !(await js("document.getElementById('page-info').hidden")), 'ย้อนกลับจากงาน ไปหน้ากิจกรรม');
    await back(); ok(/งานจัดซื้อจากร้านค้านี้/.test(await T('#page-info')), 'ย้อนกลับอีกครั้ง ไปหน้าร้านค้า');
    await back(); await wait(300); ok(await js("!document.getElementById('page-proc').hidden&&ProcUI.view()==='home'") && await js("document.getElementById('proc-list').scrollTop") === t0, 'ย้อนกลับถึงรายการงาน อยู่ตำแหน่งเดิม ' + t0);
    // ---- พัสดุ ----
    await click('[data-view=reg]'); await click('#reg-tabs [data-t=item]'); await until("!!document.querySelector('.it-t')", 'ทะเบียนพัสดุ'); await type('#im-q', 'A4'); await wait(300);
    await lk('กระดาษถ่ายเอกสาร A4', '.it-t'); await info('ประวัติการจัดซื้อ'); ok(/ราคาเฉลี่ย|หน่วยนับ/.test(await T('.lk-f')) && /วัสดุค่ายวิชาการ/.test(await T('#page-info table')) && /120/.test(await T('#page-info table')), 'กดชื่อพัสดุ เห็นประวัติราคาและงานที่ซื้อ'); await wait(300); await shot('item');
    ok(/ยี่ห้อ ก/.test(await T('#page-info')), 'เห็นราคาอ้างอิงแต่ละยี่ห้อ');
    await key({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }); await wait(300); ok(await js("!document.getElementById('page-item').hidden&&!document.getElementById('page-reg').hidden&&document.getElementById('im-q').value==='A4'"), 'Alt+ลูกศรซ้าย กลับทะเบียน คำค้นเดิมยังอยู่');
    await click('#reg-tabs [data-t=vendor]'); await wait(200); await back(); ok(await js("!document.getElementById('page-item').hidden"), 'ย้อนกลับระหว่างแท็บของทะเบียนได้');
    // ---- จากในงาน ----
    await js(`App.openJob('${id}')`); await until("ProcUI.view()==='job'", 'งาน'); await wait(300); await js("[...document.querySelectorAll('#ed-mid .rh')].filter(e=>/แหล่งงบ/.test(e.textContent))[0].click()"); await wait(300);
    ok(await js("!!document.querySelector('#plan-card a.lk')"), 'ชื่อกิจกรรมในงานเป็นลิงก์'); await shot('job'); await lk('ค่ายวิชาการ', '#plan-card'); await info('งานจัดซื้อของกิจกรรมนี้'); await back();
    ok(await js("ProcUI.view()==='job'&&!document.getElementById('page-proc').hidden&&!!document.querySelector('#plan-card')"), 'กลับมาที่งานเดิม หัวข้อเดิม');
    await js("document.getElementById('btn-settings').click()"); await wait(200); await click('[data-view=wish]'); await wait(200); await back(); ok(await js("!document.getElementById('v-setup').classList.contains('hidden')"), 'ย้อนกลับไปหน้าตั้งค่าได้'); await click('[data-view=proc]');
    // ---- ทางลัด ----
    await key({ key: 'า', code: 'KeyK', ctrlKey: true }); await until("!document.getElementById('page-home').hidden&&document.querySelectorAll('.ap').length>8", 'ทางลัด'); await wait(500);
    ok(await js("document.activeElement.id==='qk-q'"), 'Ctrl+K เปิดทางลัดได้แม้แป้นเป็นภาษาไทย และพร้อมพิมพ์ค้นหา'); const q0 = await T('#page-home');
    ok(['งานจัดซื้อ', 'งานล่าสุด', 'เอกสาร', 'ทะเบียน', 'งานที่ต้องตาม', 'ปักหมุดไว้'].every((x) => q0.includes(x)), 'หน้าแรกมีเครื่องมือ งานที่ต้องตาม ที่ปักหมุด และงานล่าสุด'); const hasDb = () => js("[...document.querySelectorAll('.ap span')].some(e=>e.textContent==='ฐานข้อมูล')"); ok(await hasDb(), 'ผู้ดูแลเห็นเมนูฐานข้อมูล'); await shot('quick'); await js("window.__r=App.S.user.roles;App.S.user.roles=['officer'];HomeUI.show()"); await wait(100); ok(!(await hasDb()), 'เจ้าหน้าที่ไม่เห็นเมนูฐานข้อมูล'); await js("App.S.user.roles=window.__r;HomeUI.show()"); await wait(100);
    await type('#qk-q', 'ค้นหาราคา'); await wait(150); await js("[...document.querySelectorAll('#qk-b li')].filter(l=>/ค้นหาราคาพัสดุ/.test(l.innerText))[0].querySelector('[data-pin]').click()"); await wait(150);
    await type('#qk-q', 'ร้านตัวอย่างไอ'); await wait(150); ok(/ร้านค้า/.test(await T('#qk-b')) && /ไอที/.test(await T('#qk-b')), 'ค้นหาร้านค้าจากทางลัดได้'); await js("[...document.querySelectorAll('.hm-s')].filter(g=>g.querySelector('h3').textContent==='ร้านค้า')[0].querySelector('.pn').click()"); await wait(150);
    await type('#qk-q', 'ค่าย'); await wait(150); ok(/วัสดุค่ายวิชาการ/.test(await T('#qk-b')) && /กิจกรรม/.test(await T('#qk-b')), 'ค้นหางานและกิจกรรมพร้อมกันได้'); await shot('quick-search');
    await js("document.getElementById('qk-q').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));document.getElementById('qk-q').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));document.getElementById('qk-q').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))"); await until("document.getElementById('page-home').hidden", 'Enter เปิด'); await wait(300); ok(await js("ProcUI.view()==='job'"), 'ลูกศรแล้ว Enter เปิดรายการที่เลือก');
    await back(); const p0 = await js("[...document.querySelectorAll('.hm-s')].filter(g=>/ปักหมุด/.test(g.querySelector('h3').textContent))[0].innerText"); ok(/ค้นหาราคาพัสดุ/.test(p0) && /ไอที/.test(p0), 'รายการที่ปักหมุดอยู่ในหน้าแรก'); await shot('quick-pins');
    await js("[...document.querySelectorAll('.qk-r')].filter(l=>/^ค้นหาราคาพัสดุ/.test(l.innerText))[0].click()"); await until("document.activeElement&&document.activeElement.id==='im-q'", 'ช่องค้นหาพัสดุพร้อมพิมพ์'); ok(true, 'ค้นหาราคาพัสดุ: ไปที่ช่องค้นหาทันที');
    await key({ key: 'k', code: 'KeyK', ctrlKey: true }); await wait(200); await type('#qk-q', 'สำรองข้อมูลทันที'); await wait(150); await js("[...document.querySelectorAll('.qk-r')].filter(l=>/^สำรองข้อมูลทันที/.test(l.innerText))[0].click()"); await until("/สำรองแล้ว/.test(document.getElementById('bk-msg').textContent)", 'สำรอง'); ok(true, 'สำรองข้อมูลจากทางลัด เห็นผลที่หน้าตั้งค่า');
    await key({ key: 'k', code: 'KeyK', ctrlKey: true }); await wait(200); await type('#qk-q', 'เพิ่มร้านค้า'); await wait(150); await js("[...document.querySelectorAll('.qk-r')].filter(l=>/^เพิ่มร้านค้า/.test(l.innerText))[0].click()"); await until("!!document.querySelector('.modal-bg [data-vf=vendor_name]')", 'กล่องเพิ่มร้าน'); ok(true, 'เพิ่มร้านค้าจากทางลัด'); await js("document.querySelector('.modal-bg .btns .btn').click()"); await wait(200);
    await key({ key: 'k', code: 'KeyK', ctrlKey: true }); await wait(200); await type('#qk-q', 'เพิ่มพัสดุ'); await wait(150); await js("[...document.querySelectorAll('.qk-r')].filter(l=>/^เพิ่มพัสดุ/.test(l.innerText))[0].click()"); await until("!!document.getElementById('im-name')", 'กล่องเพิ่มพัสดุ'); ok(true, 'เพิ่มพัสดุจากทางลัด'); await js("document.querySelector('.modal-bg .btns .btn').click()"); await wait(200);
    await key({ key: 'k', code: 'KeyK', ctrlKey: true }); await wait(200); await type('#qk-q', 'โฟลเดอร์เอกสารปี'); await wait(150); await js("[...document.querySelectorAll('.qk-r')].filter(l=>/^โฟลเดอร์เอกสารปี/.test(l.innerText))[0].click()"); await wait(600); ok(await js("!document.getElementById('page-doc').hidden"), 'เปิดโฟลเดอร์ปีงบประมาณ'); await shot('doc');
    await key({ key: 'n', code: 'KeyN', ctrlKey: true }); await until("ProcUI.view()==='new'", 'สร้างงานใหม่'); ok(true, 'Ctrl+N สร้างงานจัดซื้อ'); await back(); ok(await js("!document.getElementById('page-doc').hidden"), 'ย้อนกลับจากงานใหม่ไปหน้าเอกสาร');
    K.win.setContentSize(1024, 640); await wait(200); await key({ key: 'k', code: 'KeyK', ctrlKey: true }); await wait(300); await shot('narrow'); ok(await js("document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.shell-top').scrollWidth<=innerWidth"), 'จอกว้าง 1024 ไม่ล้น');
    ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.slice(0, 3).join(' | '));
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail'); }
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
