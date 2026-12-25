'use strict';
/** หน้าเข้าสู่ระบบ 0.18: คำอธิบาย ลืมรหัส แสดงรหัส จำชื่อผู้ใช้ และรหัสชั่วคราวจากเว็บบนเครื่องหลัก */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron'); const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; st.users.officer1.must_change = true; }, process.env.SHOT_DIR);
  const { js, until, shot, wait } = K, vis = (s) => js(`!!document.querySelector('${s}').offsetParent`), val = (s) => js(`document.querySelector('${s}').value`), press = async (s) => { await js(`document.querySelector('${s}').click()`); await wait(80); };
  const login = async (u, p) => { await js(`${u ? `document.getElementById('l-user').value='${u}';` : ''}document.getElementById('l-pass').value='${p}';document.getElementById('f-login').requestSubmit()`); };
  const logout = async () => { await js("window.confirm=()=>true;App.setView('me');document.getElementById('btn-logout').click()"); await until("!document.getElementById('v-login').classList.contains('hidden')", 'ออก'); await wait(100); };
  const setNew = async (p) => { await until("!document.getElementById('v-must').classList.contains('hidden')", 'ตั้งรหัสใหม่'); await wait(80); ok(!(await vis('#m-old')) && await js("document.activeElement.id==='m-new'"), 'ไม่ต้องพิมพ์รหัสชั่วคราวซ้ำ'); await shot('must'); await js(`document.getElementById('m-new').value=document.getElementById('m-new2').value='${p}';document.getElementById('f-must').requestSubmit()`); await until("document.querySelectorAll('.ap').length>5&&!document.getElementById('v-main').classList.contains('hidden')", 'หน้าแรก'); };
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า'); await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ'); await wait(100);
    ok(await val('#l-user') === '' && await js("document.activeElement.id==='l-user'"), 'เครื่องใหม่: ช่องชื่อผู้ใช้ว่าง พร้อมพิมพ์'); await shot('login-new');
    await press('#l-forgot'); ok(await vis('#l-help') && !(await vis('#l-code')) && !(await vis('#f-rec')), 'เครื่องที่ยังไม่มีข้อมูล: บอกขั้นตอนรีเซ็ตในเว็บ ไม่มีรหัสกู้คืน'); await shot('forgot-new');
    await js("document.getElementById('l-pass').value='abc'"); await press('#l-show'); ok(await js("document.getElementById('l-pass').type") === 'text', 'แสดงรหัสผ่านได้'); await press('#l-show');
    await login('officer1', 'NewPass9999'); await setNew('Better12345');
    await js('window.confirm=()=>true;1'); await K.click('#mig-btn'); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ', 20000); await logout();
    ok(await val('#l-user') === 'officer1' && await js("document.activeElement.id==='l-pass'") && await val('#l-pass') === '' && !(await vis('#l-help')), 'ครั้งต่อไปเติมชื่อผู้ใช้ให้ เหลือกรอกรหัส'); await shot('login-again');
    await press('#l-forgot'); await press('#l-code'); ok(await vis('#f-rec') && await val('#r-user') === 'officer1', 'เครื่องหลัก: มีทางใช้รหัสกู้คืนด้วย'); await shot('forgot-main');
    ok(!(await vis('#f-login')), 'แบบฟอร์มรหัสกู้คืนแสดงแทนฟอร์มเข้าสู่ระบบ'); await press('#r-back'); ok(await vis('#f-login') && !(await vis('#f-rec')), 'กลับไปหน้าเข้าสู่ระบบได้'); await login('', 'ผิดแน่นอน'); await until("!document.getElementById('err').classList.contains('hidden')", 'แจ้งผิด'); await shot('wrong');
    Object.assign(K.st.users.officer1, { password: 'TempAbc234', must_change: true }); await login('', 'TempAbc234'); await setNew('Again98765'); ok(true, 'รีเซ็ตในเว็บแล้วเข้าเครื่องหลักด้วยรหัสชั่วคราวได้');
    await logout(); K.win.setContentSize(1024, 640); await press('#l-forgot'); await wait(100); ok(await js("(()=>{let e=document.getElementById('l-code');e.scrollIntoView({block:'end'});const r=e.getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=0&&document.documentElement.scrollWidth<=innerWidth})()"), 'จอเล็กเลื่อนถึงปุ่มล่างสุด'); await shot('narrow');
  } catch (e) { bad++; console.log('FAIL', e.message); await shot('fail'); }
  ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.slice(0, 5).join(' | ')); console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
