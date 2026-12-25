'use strict';
/** เดินงานหนึ่งงานตั้งแต่เริ่มจนเบิกในโปรแกรมจริง (ประตูจำลอง ข้อมูลสมมติ) แล้วถ่ายภาพทุกหน้า · รัน: electron test/ui-walk.js */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  const K = await kit(boot, seed, process.env.SHOT_DIR), { js, until, shot, click, press, type, pick, wait } = K; let bad = 0;
  const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const act = "document.getElementById('act-main')";
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่าครั้งแรก'); await shot('setup');
    await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ'); await shot('login');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(300); await shot('home');
    K.click_n = K.field_n = K.scroll = 0;
    await click('#p-new'); await shot('new-blank');
    await K.take('กระดาษ'); await type('[data-ik="qty"]', '100'); await type('[data-ik="unit_price"]', '115'); await pick('#f-plan', 'วัสดุ'); await shot('new-filled');
    await type('#f-subject', 'กระดาษถ่ายเอกสาร');
    await click('#nw-make'); await until("!!document.getElementById('act-main')", 'แฟ้มงาน'); await shot('step1-first');
    ok(await js("document.getElementById('ed-h').textContent==='กระดาษถ่ายเอกสาร'"), 'ชื่องานตามที่กรอก');
    for (let i = 0; i < 3; i++) await pick(`input[data-cm="TOR"][data-i="${i}"]`, ['สมหญิง', 'วิชัย', 'มาลี'][i]);
    await shot('step1-tor'); await click('[data-act=nextrow]'); await type('#f-tor_order_no', '112'); await click('[data-act=nextrow]'); await shot('step1-text');
    await type('[data-sp="spec"]', 'ขนาด A4 ความหนา 80 แกรม'); await wait(300); await click('[data-act=nextrow]'); await wait(250); await shot('step1-ready');
    ok(await js(act + ".textContent.includes('จัดทำเอกสาร TOR 3\\u00a0แบบ')"), 'ปุ่มหลัก: จัดทำเอกสาร TOR');
    await click('#act-main'); await shot('step1-working'); await until(act + ".textContent.includes('ไปยังขั้นขอซื้อ')", 'เอกสารขั้น 1'); await wait(1100); await shot('step1-done');
    ok(await js("!document.querySelector('#notes .note')"), 'เปิดงานอยู่ ไม่มีการ์ดเด้งทับ');
    await click('#act-main'); await shot('step2'); await pick('#f-vendor', 'เครื่องเขียน'); await wait(300); await shot('step2-vendor');
    await click('#act-main'); await until("!!document.querySelector('.modal')", 'ถามก่อนออกเลข'); await shot('step2-ask'); await press('ออกเลขและจัดทำเอกสาร', '.modal button');
    await until(act + ".textContent.includes('ไปยังขั้นอนุมัติ')", 'ขั้น 2 เสร็จ'); await shot('step2-done'); ok(await js("document.querySelector('.numb').textContent.includes('20/2570')"), 'ได้เลขที่ขอซื้อ แสดงในแผง');
    await click('#act-main'); await shot('step3'); await click('[data-act=sametor]'); await wait(300); await click('[data-act=nextrow]'); await type('#f-egp_project_no', '69129000001'); await wait(300); await shot('step3-egp');
    await click('[data-top=dates]'); await shot('step3-dates'); K.click_n--; await js("document.getElementById('f-po_date-t').focus()"); await shot('calendar'); await js("document.activeElement.blur()");
    await click('#act-main'); await until("!!document.querySelector('.modal')", 'ถามก่อนออกเลข 3'); await press('ออกเลขและจัดทำเอกสาร', '.modal button'); await until(act + ".textContent.includes('ไปยังขั้นตรวจรับ')", 'ขั้น 3 เสร็จ');
    await click('#act-main'); await shot('step4'); await click('#act-main'); await until(act + ".textContent.includes('ไปยังขั้นเบิก')", 'ขั้น 4 เสร็จ');
    await click('#act-main'); await shot('step5'); await click('#act-main'); await until(act + ".textContent.includes('รวมเล่มทั้งชุด')", 'งานจบ'); await wait(1100); await shot('done');
    const S = K.sum(); console.log('SUM', JSON.stringify(S));
    ok(await js("document.getElementById('docs-cnt').textContent.includes('12 จาก 12')"), 'จบงานแล้วเอกสารครบ 12 แบบ');
    await click('#tab-docs'); await shot('docs-all');
    // กลับไปมาแล้วอยู่ที่เดิม
    await click('[data-step="1"]'); await click('[data-top=text]'); await js("document.querySelector('[data-sp=spec]').focus()");
    await click('#main-nav [data-view=wish]'); await wait(300); await shot('wish'); await click('#main-nav [data-view=proc]');
    ok(await js("!!document.querySelector('[data-tp=text].on [data-sp=spec]')"), 'ไปเมนูอื่นแล้วกลับมา เรื่องที่เปิดไว้ยังเปิดอยู่');
    await click('#main-nav [data-view=reg]'); await wait(200); await shot('reg-vendor'); await click('[data-t=plan]'); await wait(300); await shot('reg-plan'); await click('[data-t=brand]'); await wait(300); await shot('reg-brand');
    await click('#btn-settings'); await wait(400); await shot('settings'); await js("document.getElementById('adm').open=true;document.getElementById('adm').scrollIntoView()"); await shot('settings-admin');
    await click('#main-nav [data-view=proc]'); await click('#main-nav [data-view=proc]'); await wait(400); await shot('home-end');
    await click('#main-nav [data-view=wish]'); await wait(200); await click('[data-w=job]'); await wait(300); await shot('from-wish'); ok(await js("document.querySelector('.item-desc').value.includes('กระดาษ')&&!!document.querySelector('#plan-card')"), 'เริ่มงานจากคำขอ: ของและกิจกรรมตามมา');
    // ออฟไลน์: หน้าของคนทำงานไม่มีเรื่องอินเทอร์เน็ต
    K.st.offline = true; await click('#nw-back'); await js("document.getElementById('btn-sync').click()"); await wait(1200); await shot('offline-home');
    ok(await js("!/ออฟไลน์|อินเทอร์เน็ต|เซิร์ฟเวอร์/.test(document.body.innerText)"), 'ไม่มีอินเทอร์เน็ต: ไม่มีคำเรื่องอินเทอร์เน็ตบนจอ');
    for (const id of ['PR00001', 'PR00003']) { const t = Date.now(); await click(`tr[data-id="${id}"] .nm`); await until(`document.getElementById('act-main')&&window.ProcUI.isOpen('${id}')`, 'เปิดงานตอนไม่มีอินเทอร์เน็ต'); console.log('open', id, Date.now() - t, 'ms'); await click('#ed-back'); }
    ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail'); }
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
