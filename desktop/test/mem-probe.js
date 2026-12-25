'use strict';
/** หน่วยความจำของโปรแกรม (ทุกโปรเซสของ Electron รวมกัน) ข้อมูลสมมติ 400 งาน เครื่องเป็นเครื่องหลัก · รัน: electron test/mem-probe.js · ไม่รวม Word ที่เปิดจัดทำ PDF */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
if (process.env.MEM_GPU === 'off') app.disableHardwareAcceleration();
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
const mem = () => { const m = app.getAppMetrics(); const by = {}; let t = 0; m.forEach((p) => { const k = p.memory.workingSetSize; t += k; const n = p.type === 'Utility' ? 'U:' + (p.serviceName || p.name || '') : p.type; by[n] = (by[n] || 0) + Math.round(k / 1024); }); return { total: Math.round(t / 1024), by }; };
app.whenReady().then(async () => {
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; const ids = Object.keys(st.procs), act = ids.filter((i) => st.procs[i].proc.status !== 'issued'), done = ids.filter((i) => st.procs[i].proc.status === 'issued');
    for (let n = 100; n < 494; n++) { const src = st.procs[n < 156 ? act[n % act.length] : done[n % done.length]], id = 'PR00' + n, d = JSON.parse(JSON.stringify(src).split(src.proc.proc_id).join(id)); d.proc.subject += ' ชุดที่ ' + n; st.procs[id] = d; } }, '', null, {});
  const { js, until, wait, click } = K; const R = {};
  const settle = async () => { await wait(2500); await js('window.gc&&gc();1').catch(() => {}); await wait(500); return mem(); };
  try {
    R['เปิดโปรแกรม (ยังไม่เข้าสู่ระบบ)'] = await settle();
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 's'); await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'l');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=40", 'home', 20000);
    await js('window.confirm=()=>true;1'); await click('#btn-settings'); await js("document.getElementById('adm').open=true;1"); await until("!document.getElementById('m-migrate').classList.contains('hidden')", 'm');
    await click('#m-migrate'); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'mig', 30000); await click('#btn-settings');
    K.st.offline = true;
    R['หน้าแรก 400 งาน (เครื่องเป็นหลัก)'] = await settle(); const mu = process.memoryUsage(); R._main = { rss: mu.rss >> 20, heap: mu.heapUsed >> 20, ext: mu.external >> 20, ab: mu.arrayBuffers >> 20 };
    const ids = await js("[...document.querySelectorAll('#proc-list tr.p-card')].slice(0,15).map(r=>r.dataset.id)");
    for (const id of ids) { await click(`tr[data-id="${id}"] .nm`); await until(`document.getElementById('act-main')&&ProcUI.isOpen('${id}')`, 'open'); for (const s of [1, 2, 3]) await click(`[data-step="${s}"]`).catch(() => {}); await click('#ed-back'); }
    R['เปิดงาน 15 งาน สลับขั้น'] = await settle();
    const done = await js("[...document.querySelectorAll('#proc-list tr.p-card')].map(r=>r.dataset.id)");
    const t0 = Date.now();
    for (const id of done.slice(0, 3)) for (const w of [1, 2, 3, 4, 5]) await js(`window.api.proc('apiProcGenerate',[${JSON.stringify(id)},${w}]).then(r=>1)`);
    for (let i = 0; i < 200 && (await js('window.api.docActive().then(r=>r.data)')); i++) await wait(200);
    R['จัดทำเอกสารครบชุด 3 งาน (15 ครั้ง)'] = await settle(); R['_doc_ms'] = Date.now() - t0;
    console.log('MEM', JSON.stringify(R));
  } catch (e) { console.log('FAIL', e.message, K.errs.join('|')); }
  await K.m.close(); app.exit(0);
});
