'use strict';
/** ปุ่มส่งต่อเครื่องหลักในโปรแกรมจริง (ข้อมูลสมมติ): เครื่องเดิมส่งต่อ → ดูได้อย่างเดียว → เครื่องใหม่ย้ายข้อมูลลงเครื่อง · รัน: electron test/ui-handover.js */
process.env.PROCURE_MAIN = 'lib';
const path = require('path'), { spawn } = require('child_process');
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
const PHASE = process.env.HO_PHASE || 'A';

app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; }, process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, 'handover-' + PHASE) : '', null, {});
  const { js, until, click, wait, shot } = K, T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`);
  const S = () => js('window.api.state().then(r=>r.data)');
  const url = PHASE === 'B' ? process.env.HO_URL : K.url;
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่าครั้งแรก');
    await js(`document.getElementById('s-url').value=${JSON.stringify(url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(300);
    await js('window.confirm=()=>true;1');
    await click('#btn-settings'); await js("document.getElementById('adm').open=true;1");
    await until("!document.getElementById('m-migrate').classList.contains('hidden')", 'ปุ่มย้าย');
    if (PHASE === 'B') {
      await click('#m-migrate'); await until("/ย้ายไม่สำเร็จ|ย้ายเสร็จ/.test(document.getElementById('m-msg').textContent)", 'ผลย้าย', 20000);
      ok(/เครื่องอื่นเป็นเครื่องหลัก/.test(await T('#m-msg')), 'เครื่องเดิมยังเป็นหลัก: เครื่องใหม่ย้ายไม่ได้ และบอกเหตุ');
      ok(await js("!document.getElementById('m-force').classList.contains('hidden')"), 'มีปุ่มปลดเครื่องเดิมที่เปิดไม่ได้'); await shot('claimed');
      process.stdout.write('READY\n');
      await until("false", 'รอเครื่องเดิมส่งต่อ', 1).catch(() => {});
      for (let i = 0; i < 200 && !require('fs').existsSync(process.env.HO_FLAG); i++) await wait(100);
      await js("document.getElementById('m-msg').textContent='';1"); await click('#m-migrate');
      await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จที่เครื่องใหม่', 20000); await shot('migrated-new');
      ok((await S()).mode === 'local', 'เครื่องใหม่เป็นเครื่องหลัก'); ok(/คัดลอกโฟลเดอร์เอกสาร/.test(await T('#m-msg')), 'บอกเรื่องไฟล์ Word/PDF ของเครื่องเดิม');
      ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
    } else {
      await click('#m-migrate'); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ', 20000);
      ok((await S()).mode === 'local', 'เครื่องเดิมเป็นเครื่องหลัก');
      const flag = path.join(K.dir, 'ho-flag');
      const child = spawn(process.execPath, process.argv.slice(1), { env: Object.assign({}, process.env, { HO_PHASE: 'B', HO_URL: K.url, HO_FLAG: flag }) });
      let out = ''; child.stdout.on('data', (d) => { out += d; }); const done = new Promise((r) => child.on('exit', r));
      for (let i = 0; i < 400 && !out.includes('READY'); i++) await wait(100);
      await click('#btn-settings'); await click('#btn-settings'); await js("document.getElementById('adm').open=true;1"); await wait(400);
      ok(await js("!document.getElementById('m-hand-box').hidden"), 'ผู้ดูแลเห็นปุ่มส่งต่อเครื่องหลัก'); await shot('hand-button');
      await click('#m-hand'); await until("!document.getElementById('v-login').classList.contains('hidden')", 'กลับหน้าเข้าสู่ระบบหลังส่งต่อ', 20000);
      ok(/ส่งต่อเครื่องหลักแล้ว/.test(await T('#l-notice')), 'หน้าเข้าสู่ระบบบอกว่าส่งต่อแล้ว'); await shot('handed');
      await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
      await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'เข้าดูข้อมูลหลังส่งต่อ');
      ok(/ดูข้อมูลได้อย่างเดียว/.test(await T('#stale')), 'แถบบอกว่าดูข้อมูลได้อย่างเดียว');
      const e = await js("window.api.proc('apiProcSave',[{proc:{subject:'x'},items:[],specs:[],committees:[],quotes:[]}]).then(r=>r.ok?'':r.error.code)");
      ok(e === 'READ_ONLY', 'บันทึกงานที่เครื่องเดิมไม่ได้ (' + e + ')');
      require('fs').writeFileSync(flag, '1'); await done;
      process.stdout.write(out.split('\n').filter((l) => /^(ok|FAIL|DONE)/.test(l)).join('\n') + '\n');
      if (child.exitCode) bad++;
      ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
    }
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail').catch(() => {}); }
  console.log('DONE', PHASE, bad); try { await K.m.close(); } catch (e) { /* ปิดแล้ว */ } app.exit(bad ? 1 : 0);
});
