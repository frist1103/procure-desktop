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
