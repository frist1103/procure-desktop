'use strict';
/** กรณีที่คนใช้จริงเจอ: พิมพ์แล้วสลับหน้าทันที ที่เลื่อนไว้ เปิดโปรแกรมใหม่ อินเทอร์เน็ตช้า ข้ามร้านค้า จอแคบ รุ่นออฟไลน์ */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  const K = await kit(boot, seed, process.env.SHOT_DIR), { js, until, shot, click, press, type, pick, wait } = K; let bad = 0;
  const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const ms = (c, u) => js(`(async()=>{const t=performance.now();${c};for(let i=0;i<400;i++){if(${u})break;await new Promise(r=>requestAnimationFrame(r))}return Math.round(performance.now()-t)})()`);
  const step = async (t, f) => { try { await f(); } catch (e) { bad++; console.log('FAIL ' + t + ': ' + e.message + ' ' + K.errs.join(' | ')); await shot('fail'); } };
  await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
  await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
  await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()"); await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(400);

  await step('ร่างค้าง', async () => {
    await click('#p-new'); ok(await js("!document.querySelector('.combo-list:not([hidden]) [data-i]')||getComputedStyle(document.querySelector('.combo-list')).display==='none'"), 'หน้าเริ่มงาน: ไม่มีรายการกางทับเอง');
    await shot('new'); await K.take('กระดาษ'); await type('[data-ik="qty"]', '7'); await type('[data-ik="unit_price"]', '10');
    await click('#main-nav [data-view=reg]'); await wait(150); await click('#main-nav [data-view=proc]'); ok(await js("document.querySelector('[data-ik=qty]')&&document.querySelector('[data-ik=qty]').value==='7'"), 'พิมพ์งานใหม่ค้าง ไปหน้าทะเบียนแล้วกลับ ของที่พิมพ์ยังอยู่');
    await click('#nw-back'); await click('#p-new'); ok(await js("document.querySelector('[data-ik=qty]').value==='7'"), 'กลับหน้างานแล้วเปิดใหม่ ของที่พิมพ์ยังอยู่');
    await type('#f-subject', 'งานร่างค้าง'); await click('#nw-make'); await until("!!document.getElementById('act-main')", 'แฟ้ม');
  });
  let id = '';
  await step('ปิดหน้าทันทีหลังพิมพ์', async () => {
    id = Object.keys(K.st.procs).sort().pop();
    await click('[data-top=what]'); await type('[data-ik="qty"]', '9'); await click('#ed-back'); await wait(900);
    ok(String(K.st.procs[id].items[0].qty) === '9', 'พิมพ์แล้วกดกลับทันที บันทึกครบ (' + K.st.procs[id].items[0].qty + ')');
    ok(await js(`document.querySelector('tr[data-id="${id}"]').innerText.includes('90.00')`), 'หน้าแรกเห็นยอดใหม่');
    await click(`tr[data-id="${id}"] .nm`); await until("!!document.getElementById('act-main')", 'แฟ้ม'); await click('[data-top=what]').catch(() => {}); await type('[data-ik="qty"]', '11').catch(async () => { await click('[data-top=what]'); await type('[data-ik="qty"]', '11'); });
    await click('#ed-back');
  });
  await step('เลื่อน', async () => {
    K.win.setContentSize(1366, 420); await wait(200);
    await js("document.getElementById('proc-list').scrollTop=150"); const a = await js("document.getElementById('proc-list').scrollTop");
    await js("document.querySelectorAll('#proc-list tr.p-card .nm')[3].click()"); await until("!!document.getElementById('act-main')", 'แฟ้ม'); await click('#ed-back'); ok(a > 0 && (await js("document.getElementById('proc-list').scrollTop")) === a, 'กลับหน้าแรก อยู่ตำแหน่งเดิม (' + a + ')');
    await click(`tr[data-id="${id}"] .nm`); await until("!!document.getElementById('act-main')", 'แฟ้ม'); await js("document.querySelector('.md').scrollTop=130"); const b = await js("document.querySelector('.md').scrollTop");
    await click('[data-step="2"]'); await click('[data-step="1"]'); ok(b > 0 && (await js("document.querySelector('.md').scrollTop")) === b, 'สลับขั้นแล้วกลับ อยู่ตำแหน่งเดิม (' + b + ')');
    await click('#main-nav [data-view=wish]'); await click('#main-nav [data-view=proc]'); ok((await js("document.querySelector('.md').scrollTop")) === b, 'สลับเมนูแล้วกลับ อยู่ตำแหน่งเดิม');
    K.win.setContentSize(1366, 700); await wait(200); await click('#ed-back');
  });
  await step('เร็ว', async () => {
    const T = {};
    T['เปิดงาน'] = await ms(`document.querySelector('tr[data-id="${id}"] .nm').click()`, "document.getElementById('act-main')");
    T['เปลี่ยนขั้น'] = await ms("document.querySelector('[data-step=\"2\"]').click()", "document.querySelector('[data-top=vendor]')");
    T['ไปคำขอ'] = await ms("document.querySelector('[data-view=wish]').click()", "document.querySelector('#page-wish [data-w=job]')");
    T['ไปทะเบียน'] = await ms("document.querySelector('[data-view=reg]').click()", "document.querySelector('#page-vendor table')");
    T['กลับงาน'] = await ms("document.querySelector('[data-view=proc]').click()", "!document.getElementById('page-proc').hidden");
    T['กลับหน้าแรก'] = await ms("document.getElementById('ed-back').click()", "document.querySelector('#proc-list tr.p-card').offsetParent");
    console.log('MS', JSON.stringify(T)); ok(Object.values(T).every((x) => x < 250), 'ทุกหน้าขึ้นภายใน 0.25 วินาที');
    ok(await js("!document.querySelector('.loading:not([hidden]),.busybar:not([hidden])')"), 'ไม่มีแถบโหลดค้าง');
  });
  await step('ข้ามร้านค้า', async () => { // PR00003 = ขั้น 3 (ดูตัวอย่างใน seed) · ล้างร้าน
    await click(`tr[data-id="${id}"] .nm`); await until("!!document.getElementById('act-main')", 'แฟ้ม'); await click('[data-step="3"]'); await shot('ahead');
    ok(await js("document.getElementById('act-main').textContent.includes('ให้เสร็จก่อน')||document.getElementById('act-main').textContent.includes('เหลืออีก')"), 'ข้ามไปยังขั้นหน้า ปุ่มหลักพากลับไปเรื่องที่ค้าง: ' + await js("document.getElementById('act-main').textContent"));
    await click('#act-main'); await shot('back-to-missing'); await click('#ed-back');
  });
  await step('จอแคบ', async () => {
    K.win.setContentSize(1000, 640); await wait(300); await shot('narrow-home'); await click(`tr[data-id="${id}"] .nm`); await until("!!document.getElementById('act-main')", 'แฟ้ม'); await shot('narrow-job'); await click('[data-top=what]').catch(() => {}); await shot('narrow-items');
    ok(await js("document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.md').scrollWidth<=document.querySelector('.md').clientWidth"), 'จอแคบ 1000 พิกเซล ไม่ล้นออกข้าง'); await click('#ed-back'); await click('#p-new'); await shot('narrow-new'); await click('#nw-back');
    for (const v of ['wish', 'reg']) { await click(`#main-nav [data-view=${v}]`); await wait(200); await shot('narrow-' + v); } await click('[data-t=brand]'); await shot('narrow-brand'); await click('#main-nav [data-view=proc]'); K.win.setContentSize(1366, 700);
  });
  await step('รุ่นออฟไลน์', async () => {
    // จำลองสถานะของรุ่นที่ข้อมูลอยู่ในเครื่อง (mode=local) ผ่านเหตุการณ์สถานะจริง
    const S = (await js("window.api.state()")).data; K.win.webContents.send('state', Object.assign({}, S, { mode: 'local', online: false, lastBackup: new Date().toISOString(), needRecoveryCode: true, error: 'net::ERR_INTERNET_DISCONNECTED' })); await wait(300); await shot('local-home');
    ok(await js("!/ERR_|ออฟไลน์|เซิร์ฟเวอร์/.test(document.body.innerText)&&document.getElementById('sv').textContent.includes('สำรองล่าสุด')"), 'รุ่นออฟไลน์: ไม่มีข้อความอินเทอร์เน็ต เห็นเวลาสำรอง');
    await click('#main-nav [data-view=reg]'); await wait(200); await shot('local-vendor'); await click('#btn-settings'); await wait(300); await shot('local-settings'); await click('#main-nav [data-view=proc]');
  });
  ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
  // ปิดโปรแกรมทันทีหลังพิมพ์: ต้องบันทึกก่อนแล้วจึงปิด
  await click(`tr[data-id="${id}"] .nm`); await until("!!document.getElementById('act-main')", 'แฟ้ม'); if (!(await js("!!document.querySelector('[data-ik=qty]')"))) await click('[data-top=what]');
  await type('[data-ik="qty"]', '12'); let closed = false; app.on('window-all-closed', () => {}); app.on('before-quit', (e) => { if (!closed) { closed = true; e.preventDefault(); } }); K.win.close();
  for (let i = 0; i < 80 && !closed; i++) await wait(50);
  ok(closed && String(K.st.procs[id].items[0].qty) === '12', 'พิมพ์แล้วปิดโปรแกรมทันที บันทึกก่อนปิด (' + K.st.procs[id].items[0].qty + ')');
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
