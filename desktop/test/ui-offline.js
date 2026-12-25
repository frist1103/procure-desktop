'use strict';
/**
 * รุ่นที่เครื่องเป็นเครื่องหลัก (0.12) ในโปรแกรมจริง ข้อมูลสมมติทั้งหมด
 * ช่วง A: ตั้งค่า → เข้าสู่ระบบ (มีอินเทอร์เน็ต) → มีงานค้างส่ง → ย้ายข้อมูลลงเครื่องตามแถบนำทาง → ตัดอินเทอร์เน็ต → เดินงานใหม่จนครบ 12 เอกสาร
 * ช่วง B (เปิดโปรแกรมใหม่ ไม่มีอินเทอร์เน็ตเลย): เข้าหน้าแรกทันที · ออกจากระบบแล้วเข้าใหม่ · ออกรหัสกู้คืน · ลืมรหัสผ่าน
 * รัน: electron test/ui-offline.js  (ตัวเองเรียกช่วง B ต่อให้)
 */
process.env.PROCURE_MAIN = 'lib';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
const PHASE = process.env.OFF_PHASE || 'A';
const NET = /ออฟไลน์|อินเทอร์เน็ต|เซิร์ฟเวอร์|ERR_|net::|ติดต่อเว็บไม่ได้/;

app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const shotDir = process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, 'offline-' + PHASE) : '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const opt = PHASE === 'B' ? { dir: process.env.OFF_DIR, docRoot: process.env.OFF_DOC } : {};
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; if (PHASE === 'B') st.offline = true; }, shotDir, null, opt);
  const { js, until, shot, click, press, type, pick, wait } = K, act = "document.getElementById('act-main')", T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`);
  const S = () => js('window.api.state().then(r=>r.data)');
  try {
    if (PHASE === 'A') {
      await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่าครั้งแรก');
      await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
      await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
      await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(500);
      // งานที่แก้ตอนอินเทอร์เน็ตขัดข้อง (ค้างส่ง) ต้องไม่หายเมื่อย้าย
      const o = await js("[...document.querySelectorAll('#proc-list tr.p-card')].map(r=>r.dataset.id)[1]");
      K.st.offline = true; await click(`tr[data-id="${o}"] .nm`); await until(act, 'เปิดงาน'); await click('[data-step="1"]'); await click('[data-top=order]'); await type('#f-tor_order_no', '555'); await wait(2000); await click('#ed-back');
      ok((await S()).pending >= 1, 'งานแก้ตอนอินเทอร์เน็ตขัดข้องรอส่งอยู่ ' + (await S()).pending);
      K.st.offline = false; await js("document.getElementById('btn-sync').click()"); await wait(1500);
      ok(K.st.procs[o].proc.tor_order_no === '555', 'มีอินเทอร์เน็ตแล้วส่งงานค้างก่อนย้าย');
      ok(await js("!document.getElementById('mig').classList.contains('hidden')"), 'ผู้ดูแลเห็นแถบนำย้ายข้อมูลลงเครื่อง'); await shot('guide');
      await js('window.confirm=()=>true;1'); await click('#mig-btn');
      await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ', 20000); ok(true, await T('#m-msg')); await shot('migrated');
      let s = await S(); ok(s.mode === 'local', 'โหมดเครื่องเป็นเครื่องหลัก (' + s.mode + ')'); ok(!!K.st.claimed, 'เว็บรับรู้ว่าเครื่องนี้เป็นเครื่องหลัก');
      await js("App.setView('proc');1");
      // ตัดอินเทอร์เน็ตตลอดจากนี้
      K.st.offline = true;
      const t0 = Date.now(); await click('#p-new'); console.log('MS งานใหม่', Date.now() - t0);
      await K.take('กระดาษ'); await type('[data-ik="qty"]', '100'); await type('[data-ik="unit_price"]', '115'); await pick('#f-plan', 'วัสดุ');
      await type('#f-subject', 'กระดาษถ่ายเอกสาร'); await click('#nw-make'); await until(act, 'แฟ้มงาน');
      for (let i = 0; i < 3; i++) await pick(`input[data-cm="TOR"][data-i="${i}"]`, ['สมหญิง', 'วิชัย', 'มาลี'][i]);
      await click('[data-act=nextrow]'); await type('#f-tor_order_no', '112'); await click('[data-act=nextrow]');
      await type('[data-sp="spec"]', 'ขนาด A4 ความหนา 80 แกรม'); await wait(300); await click('[data-act=nextrow]'); await wait(250);
      await click('#act-main'); await until(act + ".textContent.includes('ไปยังขั้นขอซื้อ')", 'เอกสารขั้น 1', 15000); await wait(1100);
      await click('#act-main'); await pick('#f-vendor', 'เครื่องเขียน'); await wait(300);
      await click('#act-main'); await until("!!document.querySelector('.modal')", 'ถามก่อนออกเลข');
      const ask = await T('.modal'); ok(/20\/2570/.test(ask), 'กล่องออกเลขบอกเลขที่จะออก: ' + ask.split('\n')[0]); await shot('ask-no');
      await press('ออกเลขและจัดทำเอกสาร', '.modal button');
      await until(act + ".textContent.includes('ไปยังขั้นอนุมัติ')", 'ขั้น 2 เสร็จ', 15000); ok(await js("document.querySelector('.numb').textContent.includes('20/2570')"), 'ออกเลขที่ขอซื้อในเครื่อง 20/2570');
      await click('#act-main'); await click('[data-act=sametor]'); await wait(300); await click('[data-act=nextrow]'); await type('#f-egp_project_no', '69129000001'); await wait(300);
      await click('#act-main'); await until("!!document.querySelector('.modal')", 'ถามก่อนออกเลข 3'); await press('ออกเลขและจัดทำเอกสาร', '.modal button'); await until(act + ".textContent.includes('ไปยังขั้นตรวจรับ')", 'ขั้น 3 เสร็จ', 15000);
      await click('#act-main'); await click('#act-main'); await until(act + ".textContent.includes('ไปยังขั้นเบิก')", 'ขั้น 4 เสร็จ', 15000);
      await click('#act-main'); await click('#act-main'); await until(act + ".textContent.includes('รวมเล่มทั้งชุด')", 'งานจบ', 15000); await wait(1100); await shot('done');
      ok(await js("document.getElementById('docs-cnt').textContent.includes('12 จาก 12')"), 'ไม่มีอินเทอร์เน็ตตลอด: เอกสารครบ 12 แบบ');
      const id = await js("window.ProcUI.current&&window.ProcUI.current()||''").catch(() => '');
      ok(!NET.test(await js('document.body.innerText')), 'ไม่มีคำเรื่องอินเทอร์เน็ตบนจอ');
      ok(/บันทึกในเครื่องแล้ว/.test(await T('#sv')), 'มุมขวาบน: ' + await T('#sv'));
      s = await S(); ok(s.pushWaiting, 'มีงานรอส่งสำเนาขึ้นเว็บ (ส่งเองเมื่อมีอินเทอร์เน็ต)'); ok(!!s.lastBackup, 'มีสำเนาสำรองล่าสุด');
      // ทะเบียน: เพิ่มร้านค้าตอนไม่มีอินเทอร์เน็ต
      await click('#ed-back'); const n = await js("document.querySelectorAll('#proc-list tr.p-card').length");
      ok(n >= 7, 'หน้าแรกมีงานใหม่ (' + n + ' งาน)');
      ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
      // เชื่อมต่ออินเทอร์เน็ตแล้วสำเนาขึ้นเว็บเอง
      K.st.offline = false; await js("window.api.sync({full:false,push:true}).then(()=>1)"); await wait(1500);
      ok((K.st.pushes || []).length > 0, 'มีอินเทอร์เน็ตแล้วส่งสำเนาขึ้นเว็บ (' + (K.st.pushes || []).length + ' ครั้ง)');
      K.st.offline = true;
      await K.m.close(); K.win.destroy();
      const r = spawnSync(process.execPath, process.argv.slice(1), { env: Object.assign({}, process.env, { OFF_PHASE: 'B', OFF_DIR: K.dir, OFF_DOC: K.docRoot }), encoding: 'utf8', timeout: 180000 });
      process.stdout.write((r.stdout || '').split('\n').filter((l) => /^(ok|FAIL|MS|DONE)/.test(l)).join('\n') + '\n');
      if (r.status !== 0) bad++;
    } else {
      const t0 = Date.now();
      await until("document.querySelectorAll('#proc-list tr.p-card').length>=7", 'เปิดโปรแกรมไม่มีอินเทอร์เน็ต ถึงหน้าแรก', 10000);
      console.log('MS เปิดโปรแกรมถึงหน้าแรก (ไม่มีอินเทอร์เน็ต)', Date.now() - t0); await shot('restart');
      ok(!NET.test(await js('document.body.innerText')), 'เปิดใหม่ไม่มีอินเทอร์เน็ต: ไม่มีคำเรื่องอินเทอร์เน็ต');
      // ออกจากระบบแล้วเข้าใหม่ ไม่มีอินเทอร์เน็ต
      await js("window.confirm=()=>true;1"); await click('#btn-settings'); await click('#btn-logout'); await until("!document.getElementById('v-login').classList.contains('hidden')", 'หน้าเข้าสู่ระบบ');
      ok(await js("!document.getElementById('l-forgot').hidden"), 'หน้าเข้าสู่ระบบมีลืมรหัสผ่าน');
      await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
      await until("document.querySelectorAll('#proc-list tr.p-card').length>=7", 'เข้าสู่ระบบในเครื่อง'); ok(true, 'เข้าสู่ระบบในเครื่องโดยไม่มีอินเทอร์เน็ต');
      // ออกรหัสกู้คืน
      await js("App.setView('me');1"); await wait(300);
      ok(await js("!document.getElementById('rec-need').hidden"), 'เตือนให้ออกรหัสกู้คืน');
      await click('#btn-rec'); await until("!!document.querySelector('.modal .code')", 'รหัสกู้คืน'); const code = (await T('.modal .code')).trim(); await shot('recovery');
      ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code), 'ได้รหัสกู้คืน 16 ตัว'); await press('จดบันทึกแล้ว', '.modal button'); await wait(200);
      ok(await js("document.getElementById('rec-need').hidden"), 'ออกรหัสแล้วเตือนหาย');
      // เปลี่ยนรหัสผ่าน
      await click('#btn-pass'); await type('#c-old', 'NewPass9999'); await type('#c-new', 'Another8888'); await type('#c-new2', 'Another8888'); await js("document.getElementById('f-pass').requestSubmit()"); await wait(800);
      ok(await js("document.getElementById('f-pass').hidden"), 'เปลี่ยนรหัสผ่านในเครื่องได้');
      // ลืมรหัสผ่าน
      await click('#btn-logout'); await until("!document.getElementById('v-login').classList.contains('hidden')", 'หน้าเข้าสู่ระบบ 2');
      await js("document.getElementById('l-user').value='officer1'"); await click('#l-forgot'); await click('#l-code');
      await type('#r-code', code.toLowerCase()); await type('#r-new', 'Recovered777'); await type('#r-new2', 'Recovered777'); await js("document.getElementById('f-rec').requestSubmit()");
      await until("document.querySelectorAll('#proc-list tr.p-card').length>=7", 'กู้รหัสแล้วเข้าได้'); ok(true, 'ลืมรหัสผ่าน: ใช้รหัสกู้คืนตั้งรหัสใหม่และเข้าระบบได้');
      const s = await S(); ok(s.mode === 'local' && s.online === null, 'ยังทำงานในเครื่อง');
      ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
    }
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail').catch(() => {}); }
  console.log('DONE', PHASE, bad); try { await K.m.close(); } catch (e) { /* ปิดแล้ว */ } app.exit(bad ? 1 : 0);
});
