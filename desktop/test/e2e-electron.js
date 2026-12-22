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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'procure-e2e-'));
  const win = boot({ dataDir: dir, secretBox: box, allowLocal: true });
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (cond, label) => { for (let i = 0; i < 50; i++) { if (await js(cond)) return; await wait(100); } throw new Error('รอไม่สำเร็จ: ' + label); };
  const shot = async (name) => { try { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(shotDir, name + '.png'), img.toPNG()); } catch (e) { console.log('(จับภาพหน้าจอไม่ได้ในเครื่องนี้: ' + e.message + ')'); } };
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
    await until("!document.getElementById('v-main').classList.contains('hidden') && document.querySelectorAll('.r').length===2", 'รายการงาน');
    ok(true, 'เปลี่ยนรหัสแล้ว ดึงข้อมูลและแสดงรายการ 2 งาน');
    await js("document.querySelector('.r[data-id=\"PR00001\"]').click()");
    await until("document.getElementById('detail').textContent.includes('โดรน')", 'รายละเอียดงาน');
    ok(await js("document.getElementById('detail').textContent.includes('ขอซื้อแล้ว') && document.getElementById('detail').textContent.includes('ครูทดสอบ หนึ่ง')"), 'เปิดงาน PR00001 เห็นสถานะ รายการพัสดุ และชื่อกรรมการ');
    ok(await js("document.getElementById('err').classList.contains('hidden')"), 'ไม่มีข้อผิดพลาดค้างบนจอ');
    await wait(500); await shot('d2a-main');
    await js("document.getElementById('q').value='ทดสอบ PR00002'; document.getElementById('q').dispatchEvent(new Event('input'))");
    await until("document.querySelectorAll('.r').length===1", 'ค้นหา');
    ok(true, 'ค้นหางานได้');
    m.st.offline = true;
    await js("document.getElementById('btn-sync').click()");
    await until("document.getElementById('net').textContent==='ออฟไลน์'", 'สถานะออฟไลน์');
    ok(await js("document.querySelectorAll('.r').length===1"), 'เน็ตหลุด: ขึ้นออฟไลน์ แต่ยังดูงานได้');
    m.st.offline = false;
    Object.values(m.st.sessions).forEach((s) => { s.revoked = true; });
    await js("document.getElementById('btn-sync').click()");
    await until("!document.getElementById('v-login').classList.contains('hidden')", 'ถูกสั่งออก');
    ok(await js("document.getElementById('err').textContent.includes('สั่งออก')"), 'ผู้ดูแลสั่งออก → กลับหน้าล็อกอินพร้อมข้อความ');
    await shot('d2a-revoked');
  } catch (e) { fail.push(e.message); console.log('FAIL ' + e.message); }
  await m.close();
  console.log(fail.length ? 'E2E FAILED: ' + fail.length : 'E2E PASSED');
  app.exit(fail.length ? 1 : 0);
});
