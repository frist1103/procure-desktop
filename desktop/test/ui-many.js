'use strict';
/** งาน 400 งาน (ค้าง 60): หน้าแรก เปิดงาน ค้นหา ยังขึ้นทันทีไหม */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron'); const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  const K = await kit(boot, async (st) => { await seed(st); const ids = Object.keys(st.procs), act = ids.filter((i) => st.procs[i].proc.status !== 'issued'), done = ids.filter((i) => st.procs[i].proc.status === 'issued');
    for (let n = 100; n < 494; n++) { const src = st.procs[n < 156 ? act[n % act.length] : done[n % done.length]], id = 'PR00' + n, d = JSON.parse(JSON.stringify(src).split(src.proc.proc_id).join(id)); d.proc.subject += ' ชุดที่ ' + n; st.procs[id] = d; } }, process.env.SHOT_DIR);
  const { js, until, shot, wait } = K; const T = {};
  const ms = (c, u) => js(`(async()=>{const t=performance.now();${c};for(let i=0;i<1200;i++){if(${u})break;await new Promise(r=>requestAnimationFrame(r))}return Math.round(performance.now()-t)})()`);
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 's'); await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'l');
    T['เข้าสู่ระบบถึงหน้าแรก'] = await ms("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()", "document.querySelectorAll('#proc-list tr.p-card').length>=40"); await wait(1500); await shot('many');
    const id = await js("document.querySelectorAll('#proc-list tr.p-card')[20].dataset.id");
    T['เปิดงาน'] = await ms(`document.querySelector('tr[data-id="${id}"] .nm').click()`, `document.getElementById('act-main')&&ProcUI.isOpen('${id}')`);
    T['กลับหน้าแรก'] = await ms("document.getElementById('ed-back').click()", "document.querySelector('#proc-list tr.p-card').offsetParent");
    T['ค้นหา'] = await ms("var q=document.getElementById('p-q');q.value='ชุดที่ 480';q.dispatchEvent(new Event('input',{bubbles:true}))", "document.querySelectorAll('#proc-list tr.p-card').length===1");
    T['ไปทะเบียน'] = await ms("document.querySelector('[data-view=reg]').click()", "document.querySelector('#page-vendor table')"); T['กลับ'] = await ms("document.querySelector('[data-view=proc]').click()", "!document.getElementById('page-proc').hidden");
    T['งานในเครื่องสะดุดนานสุด'] = await js("(async()=>{document.querySelector('[data-view=proc]').click();let m=0,p=performance.now();for(let i=0;i<90;i++){await new Promise(r=>requestAnimationFrame(r));const n=performance.now();m=Math.max(m,n-p);p=n}return Math.round(m)})()");
    console.log('MS', JSON.stringify(T), K.errs.join('|'));
  } catch (e) { console.log('FAIL', e.message, K.errs.join('|')); }
  console.log('DONE'); await K.m.close(); app.exit(0);
});
