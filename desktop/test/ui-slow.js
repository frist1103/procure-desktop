'use strict';
/** อินเทอร์เน็ตช้า: ทุกคำตอบของเว็บช้า SLOW มิลลิวินาที ขอเป็นเครื่องหลัก รับ แล้วส่งคืน จอต้องยังใช้ได้และบอกว่ากำลังทำอะไร
 * โปรแกรมที่เห็นคือโน้ตบุ๊กของผู้ดูแล · เครื่องพัสดุเป็นอีกเครื่องที่ทำงานเบื้องหลังในโปรเซสเดียวกัน (ข้อมูลสมมติทั้งหมด) */
process.env.PROCURE_MAIN = 'lib';
const path = require('path'), fs = require('fs'), os = require('os'), { app } = require('electron');
const { Machine } = require('../src/main/machine'); Machine.prototype.waitMs = 400; Machine.prototype.kickMs = 300; Machine.prototype.settle0 = 0;
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main'), { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() }, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'v18-'));
const JOB = (subject, id) => ({ proc: Object.assign({ subject, method: 'เฉพาะเจาะจง', request_date: '2026-12-24', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' }, id ? { proc_id: id } : {}), items: [{ description: 'กระดาษถ่ายเอกสาร A4 80 แกรม', qty: 2, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [] });
const PART = (process.env.PART || 'all');

app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); }, process.env.SHOT_DIR || '', [1366, 740], { beforeLoad: async (k) => { k.m.v18(); const st = k.st; st.fullExport = true; Object.assign(st.users, { officer1: Object.assign(st.users.officer1, { roles: ['officer', 'head', 'admin'], updated_at: '2026-12-20 08:00:00' }), staff1: { password: 'Staff12345', roles: ['officer'], fails: 0, active: true, display_name: 'สมศักดิ์ เจ้าหน้าที่', updated_at: '2026-12-20 08:00:00' } }); } });
  const { js, until, click, wait, shot, press, type } = K, st = K.st, T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`), vis = (s) => js(`(()=>{const e=document.querySelector(${JSON.stringify(s)});return !!e&&!!e.offsetParent})()`);
  const S = () => js('window.api.state().then(r=>r.data)'), set = (id, v) => js(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const login = async (u, p) => { await set('l-user', u); await set('l-pass', p); await js("document.getElementById('f-login').requestSubmit()"); await until("!!document.querySelector('.ap')", 'หน้าแรก ' + u); await wait(300); };
  const bg = async (c) => { let p; do { p = c._bg; await p; } while (p !== c._bg); };
  let a = null; const pump = async (c) => { c.machine._inAt = 0; await c.heartbeat(); await bg(c); }, sync = async () => { await js("window.api.sync({full:false,push:true}).then(()=>1)"); await wait(250); };
  const modal = () => T('.modal-bg .modal'), mbtn = (t) => K.press(t, '.modal-bg .btns button'), mgone = () => until("!document.querySelector('.modal-bg:not(.out)')||!document.querySelector('.modal-bg')", 'ปิดกล่อง');
  const local = () => { a.machine._inAt = 0; };
  try {
    // เครื่องพัสดุเป็นเครื่องหลักอยู่ก่อน
    a = new Client({ dataDir: tmp(), secretBox: box, allowLocal: true, docRoot: tmp() }); await a.start(); await a.saveSettings({ gatewayUrl: K.url, deviceName: 'เครื่องพัสดุ' }); await a.login('officer1', 'NewPass9999'); await bg(a); await a.migrateAll(); await bg(a);

    await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-device').value='โน้ตบุ๊กผู้ดูแล';document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ', 20000);
    await login('officer1', 'NewPass9999'); st.devices[(await S()).machine.id].can = true; await sync(); await wait(400);
    const MS = Number(process.env.SLOW || 5000), secs = (t) => ((Date.now() - t) / 1000).toFixed(1) + ' วินาที'; st.slow = { action: '*', ms: MS };
    let t = Date.now(); await js("App.settings('local');1"); await until("/เครื่องพัสดุ/.test(document.getElementById('mc').innerText)", 'หน้าเครื่องหลัก', 500); ok(true, 'หน้าเครื่องหลักขึ้นทันที ไม่รอเว็บ');
    await press('ขอเป็นเครื่องหลัก', '#mc button'); await wait(250); await mbtn('ส่งคำขอ'); await wait(300); ok(/mc-r busy/.test(await js("document.getElementById('mc').innerHTML")) && await js("[...document.querySelectorAll('#mc .row button')].every(b=>b.disabled)"), 'ระหว่างส่งคำขอ: บอกว่ากำลังทำ และปุ่มกดซ้ำไม่ได้'); await shot('asking');
    await until("/รอผู้ใช้เครื่องนั้นตอบ/.test(document.getElementById('mc').innerText)", 'ส่งคำขอแล้ว', 60000); console.log('open ส่งคำขอ', secs(t));
    t = Date.now(); await pump(a); await a.handoverRelease(a.getState().ask.device_id); await bg(a); console.log('open เครื่องเดิมส่งต่อ', secs(t));
    t = Date.now(); await until("/คือเครื่องนี้/.test(document.getElementById('mc').innerText)", 'ได้เป็นเครื่องหลัก', 90000); console.log('open เครื่องนี้รับ', secs(t)); ok((await S()).mode === 'local', 'รับครบบนอินเทอร์เน็ตช้า'); await shot('main-here');
    t = Date.now(); await js("App.setView('proc');ProcUI.newJob();1"); await until("!!document.getElementById('ct-q')&&!!document.getElementById('ct-q').offsetParent", 'หน้าสร้างงาน', 2000); await K.take('กระดาษ'); await type('#f-subject', 'งานบนเครื่องหลักใหม่'); await click('#nw-make'); await until("!!document.getElementById('ed-say')", 'สร้างงาน', 2500); ok(true, 'ทำงานต่อได้ทันทีโดยไม่รอเว็บ ' + secs(t));
    t = Date.now(); await js("App.settings('local');1"); await wait(300); await press('ส่งคืนให้', '#mc button'); await wait(300); await mbtn('ส่งคืน'); await until("/ใช้เวลาแล้ว/.test(document.getElementById('mc').innerText)", 'บอกเวลาที่ใช้ไป', 9000); ok(true, 'ระหว่างส่งคืน: บอกเวลาที่ใช้ไป'); await shot('giving');
    st.offline = true; await wait(1500); st.offline = false; // อินเทอร์เน็ตขาดกลางทาง
    await until("!/mc-r busy/.test(document.getElementById('mc').innerHTML)", 'จบรอบแรก', 90000); const r1 = await T('#mc .mc-r'); console.log('open ผลรอบแรก', secs(t), r1); await shot('giving-1'); { const x = await T('#mc'); ok((await S()).mode === 'local' || !/รับข้อมูลจากเว็บยังไม่ครบ/.test(x), 'ส่งคืนแล้ว หน้าจอไม่ชวนให้รับกลับโดยไม่ตั้งใจ'); }
    for (let i = 0; i < 3 && (await S()).mode === 'local'; i++) { const b = await js("(()=>{const b=document.querySelector('#mc .row button.primary');if(!b)return '';b.click();return b.textContent})()"); await wait(400); if (await js("!!document.querySelector('.modal-bg')")) await mbtn('ส่งคืน'); await wait(500); await until("!/mc-r busy/.test(document.getElementById('mc').innerHTML)", 'กดซ้ำ', 90000); console.log('open กดซ้ำ', b, '|', await T('#mc .mc-r')); }
    ok((await S()).mode !== 'local' && !(await S()).readOnly, 'ส่งคืนสำเร็จหลังอินเทอร์เน็ตขาด'); await shot('gave'); st.slow = null; await a.machine.poll(); await bg(a); ok(a.isLocal() && st.claimed.device === a.machine.id(), 'เครื่องพัสดุรับคืน มีเครื่องหลักเครื่องเดียว');
    ok(a.main.rows('Procurement').some((r) => r.subject === 'งานบนเครื่องหลักใหม่'), 'งานที่ทำระหว่างนั้นตามกลับมาครบ');
  } catch (e) { bad++; console.log('FAIL', e.message, e.stack.split('\n')[1]); console.log('open', await js("window.api.machine('take').then(r=>JSON.stringify(r).slice(0,300))"), JSON.stringify((await js('window.api.activityList().then(r=>r.data)')).slice?.(-3)).slice(0,900)); await shot('fail').catch(() => {}); }
  ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.slice(0, 5).join(' | ')); console.log('DONE', bad); try { a.shutdown(); } catch (e) { /* ปิดแล้ว */ } await K.m.close(); app.exit(bad ? 1 : 0);
});
