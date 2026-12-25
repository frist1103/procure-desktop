'use strict';
/** เดินทุกหน้าของโปรแกรมตามบทบาทและชนิดของเครื่อง แล้วหาจุดผิดที่ตรวจด้วยโปรแกรมได้ (ข้อมูลสมมติ)
 * AUD=main|other|new  ROLE=admin|officer  SIZE=1366x740 */
process.env.PROCURE_MAIN = 'lib';
const fs = require('fs'), os = require('os'), path = require('path'), { app } = require('electron');
const { Machine } = require('../src/main/machine'); Machine.prototype.kickMs = 300;
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main'), { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() }, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aud-'));
const AUD = process.env.AUD || 'other', ROLE = process.env.ROLE || 'admin', SIZE = (process.env.SIZE || '1366x740').split('x').map(Number);
const DATA = async (call) => {
  await call('apiStock', ['start', { start_date: '2026-10-01', last_R: '4', last_D: '3' }]);
  const J = { proc: { subject: 'วัสดุสำนักงานไตรมาส 1', method: 'เฉพาะเจาะจง', request_date: '2026-12-01', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' }, items: [{ description: 'กระดาษถ่ายเอกสาร A4 80 แกรม', item_code: '101-002', qty: 20, unit: 'รีม', unit_price: 115, post_to_ledger: 'Y' }], specs: [], committees: [], quotes: [] };
  await call('apiProcSave', [J]);
  await call('apiStock', ['opening', [{ item_code: '101-002', qty: 12, unit_price: 110 }, { item_code: '101-010', qty: 4, unit_price: 2200 }]]).catch((e) => console.log('open opening', e.message));
  await call('apiStock', ['issue', { date: '2026-12-10', person_id: 'P1', dept: 'กลุ่มบริหารงานวิชาการ', purpose: 'จัดการเรียนการสอน', lines: [{ item_code: '101-002', qty: 3 }] }]).catch((e) => console.log('open issue', e.message));
  await call('apiStock', ['asset_add', { asset_name: 'เครื่องคอมพิวเตอร์โน้ตบุ๊ก', kind_name: 'เครื่องคอมพิวเตอร์', first_no: '1', type_name: 'ครุภัณฑ์คอมพิวเตอร์', life: '3', qty: '2', acquire_date: '2026-10-15', price: '21000', unit: 'เครื่อง', way: 'เฉพาะเจาะจง', fund: '', dept: 'กลุ่มบริหารงานวิชาการ', place: 'ห้องคอมพิวเตอร์ 1', holder_name: 'วิชัย ขยันยิ่ง', serials: [] }]).catch((e) => console.log('open asset', e.message));
};
app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); }, process.env.SHOT_DIR || '', SIZE, { beforeLoad: async (k) => { k.m.v18(); const st = k.st; st.fullExport = true; Object.assign(st.users, { officer1: Object.assign(st.users.officer1, { roles: ['officer', 'head', 'admin'], display_name: 'กรวิชญ์ ผู้ดูแล', updated_at: '2026-12-20 08:00:00' }), staff1: { password: 'Staff12345', roles: ['officer'], must_change: false, fails: 0, active: true, display_name: 'สมศักดิ์ เจ้าหน้าที่', updated_at: '2026-12-20 08:00:00' } }); } });
  const { js, until, wait, shot } = K, st = K.st, set = (id, v) => js(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const login = async (u, p) => { await set('l-user', u); await set('l-pass', p); await js("document.getElementById('f-login').requestSubmit()"); await until("!!document.querySelector('.ap')||!document.getElementById('v-main').classList.contains('hidden')", 'หน้าแรก ' + u, 12000); await wait(500); };
  const logout = async () => { await js('window.api.logout().then(()=>1)'); await until("!document.getElementById('v-login').classList.contains('hidden')", 'ออก'); };
  const bg = async (c) => { let p; do { p = c._bg; await p; } while (p !== c._bg); };
  /** จุดผิดที่เครื่องตรวจได้: ล้นกรอบ ข้อความขาด ค่าว่างของโปรแกรมหลุดขึ้นจอ ปุ่มบันทึกในหน้าที่ดูได้อย่างเดียว */
  const check = async (name) => {
    await wait(350); const r = await js(`(()=>{const o=[],vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&!!e.offsetParent},root=document.body;
      if(document.documentElement.scrollWidth>innerWidth+1)o.push('หน้าล้นแนวนอน '+document.documentElement.scrollWidth);
      const t=root.innerText;(t.match(/undefined|NaN|\\[object|Invalid Date|null(?=\\s|$)/g)||[]).forEach(x=>o.push('ข้อความหลุด '+x));
      document.querySelectorAll('main .page:not([hidden]) *, #v-setup:not(.hidden) *').forEach(e=>{if(!vis(e))return;const s=getComputedStyle(e);if(/BUTTON|H2|H3|TH/.test(e.tagName)&&e.scrollWidth>e.clientWidth+2&&s.overflowX!=='visible'&&!e.title&&e.innerText.trim())o.push('ข้อความขาด <'+e.tagName+'> '+e.innerText.trim().slice(0,40));const p=e.getBoundingClientRect();if(/BUTTON|INPUT|SELECT/.test(e.tagName)&&p.right>innerWidth+1&&!e.closest('#db-g'))o.push('หลุดขอบขวา '+(e.innerText||e.placeholder||e.id).slice(0,40))});
      if(!App.S.isLocal){document.querySelectorAll('main .page:not([hidden]) button').forEach(b=>{if(vis(b)&&!b.disabled&&/^(เพิ่ม|แก้ไข|บันทึก|ลบ|นำเข้า|รับเข้า|จ่าย|เบิก|เริ่มบัญชี|ลงบัญชี|ยกเลิก)/.test(b.innerText.trim())&&!/ล่าสุด|เพิ่มบันทึก/.test(b.innerText)&&!b.closest('#ed-steps,#page-note,#page-cal,#ct-l'))o.push('ปุ่มเขียนข้อมูล: '+b.innerText.trim().slice(0,40))})}
      return [...new Set(o)]})()`);
    r.forEach((x) => console.log('FAIL ' + name + ': ' + x)); bad += r.length; await shot(name);
  };
  let a = null;
  try {
    if (AUD !== 'main') { a = new Client({ dataDir: tmp(), secretBox: box, allowLocal: true, docRoot: tmp() }); await a.start(); await a.saveSettings({ gatewayUrl: K.url, deviceName: 'เครื่องพัสดุ' }); await a.login('officer1', 'NewPass9999'); await bg(a); await a.migrateAll(); await bg(a); await DATA((n, x) => a.procCall(n, x)); await a.remote.push(); await bg(a); }
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า'); await check('setup'); await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-device').value='โน้ตบุ๊กผู้ดูแล';document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ'); await check('login');
    if (AUD === 'new') { // เครื่องใหม่ที่ยังไม่เคยต่ออินเทอร์เน็ต: มีแต่บัญชีที่สร้างในเครื่อง
      st.offline = true; const r = await js("window.api.accountNew({username:'somchai',display_name:'สมชาย ตัวอย่าง',password:'Second1234'}).then(r=>JSON.stringify(r))"); console.log('open', r.slice(0, 160)); await set('l-user', 'somchai'); await set('l-pass', 'Second1234'); await js("document.getElementById('f-login').requestSubmit()"); await wait(1500); console.log('open screen', await js("window.api.state().then(r=>r.data.screen)"), await js("document.getElementById('err').innerText")); await check('new-login-offline');
      if (await js("window.api.state().then(r=>r.data.screen)") !== 'main') { st.offline = false; await set('l-user', 'staff1'); await set('l-pass', 'Staff12345'); await js("document.getElementById('l-update').click()"); await wait(1500); st.offline = true; await login('staff1', 'Staff12345'); }
    } else if (AUD === 'main') { await login('officer1', 'NewPass9999'); await js("window.api.machine('take').then(()=>1)"); await until("App.S.isLocal", 'เครื่องหลัก', 15000); await DATA((n, x) => js(`window.api.proc(${JSON.stringify(n)},${JSON.stringify(x)}).then(r=>{if(!r.ok)throw new Error(r.error.message);return 1})`)); await logout(); await login(...(ROLE === 'admin' ? ['officer1', 'NewPass9999'] : ['staff1', 'Staff12345'])); }
    else { await login(...(ROLE === 'admin' ? ['officer1', 'NewPass9999'] : ['staff1', 'Staff12345'])); await js("window.api.machine('view').then(()=>1)"); await wait(400); }
    await js("App.setView('home');1"); await check('home'); const tools = await js("Tools.list().map(t=>t.id)"); console.log('open tools', tools.join(' '), '|', (await js("document.getElementById('stat').innerText")).replace(/\s+/g, ' '), '|', (await js("document.getElementById('nt').innerText")).replace(/\s+/g, ' '));
    const go = async (n, code) => { await js(code + ';1').catch((e) => { bad++; console.log('FAIL ' + n + ' เปิดไม่ได้ ' + e.message); }); await wait(350); await check(n); };
    await go('proc', "App.setView('proc')"); const ids = await js("ProcUI.jobs().map(j=>[j.proc_id,j.status])"); const by = (s) => (ids.find((x) => x[1] === s) || [])[0];
    for (const s of ['requested', 'ordered', 'issued', 'draft']) if (by(s)) await go('job-' + s, `App.openJob('${by(s)}')`);
    if (by('requested')) { await go('job-docs', `App.openJob('${by('requested')}',true)`); await js("[...document.querySelectorAll('#ed-steps [data-tab]')].filter(b=>b.dataset.tab==='att')[0]?.click();1"); await check('job-att'); }
    await go('new-job', "App.setView('proc');ProcUI.canNew()&&ProcUI.newJob()"); await js('ProcUI.home();1');
    for (const t of tools.filter((x) => !['proc', 'set', 'reg', 'ledger'].includes(x))) await go(t, `Tools.open('${t}')`);
    for (const t of ['item', 'vendor', 'plan', 'brand']) await go('reg-' + t, `App.setView('reg');RegUI.go('${t}')`);
    if (tools.includes('ledger')) { await go('ledger', "Tools.open('ledger')"); const n = await js("document.querySelectorAll('#lg2-l .sm-i').length"); for (let i = 1; i < n; i++) await go('ledger-' + i, `document.querySelectorAll('#lg2-l .sm-i')[${i}].click()`); }
    if (tools.includes('asset')) await go('asset-one', "Tools.open('asset');setTimeout(()=>{const b=document.querySelector('#page-asset tbody tr button,#page-asset tbody tr a');b&&b.click()},200)");
    await go('info-vendor', "App.goInfo('vendor:V1')"); await go('info-item', "App.goInfo('item:101-002')"); await go('info-plan', "App.goInfo('plan:TEST-01')");
    await go('me', "App.setView('me')"); for (const s of await js("[...document.querySelectorAll('#set-r [data-sec]')].map(x=>x.dataset.sec)")) await go('set-' + s, `App.settings('${s}')`);
  } catch (e) { bad++; console.log('FAIL', e.message, e.stack.split('\n')[1]); await shot('fail').catch(() => {}); }
  ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.slice(0, 5).join(' | ')); console.log('DONE', bad); try { a.shutdown(); } catch (e) { /* ปิดแล้ว */ } await K.m.close(); app.exit(bad ? 1 : 0);
});
