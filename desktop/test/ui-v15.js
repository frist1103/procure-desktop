'use strict';
/** เรื่องใหม่ของ 0.15 ในโปรแกรมจริง: ชื่องาน สีช่องที่ขาด ตารางไปซื้อ บัญชีรายการจัดซื้อ แยกรายการ/เป็นชุด กรรมการ คุณลักษณะ ภาพเคลื่อนไหว · รัน: electron test/ui-v15.js */
process.env.PROCURE_MAIN = 'lib';
const fs = require('fs'), path = require('path'), JSZip = require('jszip');
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
const xml = async (f) => { const z = await JSZip.loadAsync(fs.readFileSync(f)); let t = ''; for (const n of Object.keys(z.files)) if (/\.xml$/.test(n)) t += await z.file(n).async('string'); return t; };
app.whenReady().then(async () => {
  const seed2 = async (st) => { await seed(st); const { makeTemplate } = require('./fixtures/doc-assets'), b = await makeTemplate(['{{subject}} {{item_count}}', '{{po.no}} {{po.desc}} {{po.qty}} {{po.unit}} {{po.amount}}']); st.docAssets.templates.forEach((t) => { if (t.form_key === 'F01' || t.form_key === 'F10') t.b64 = b; }); };
  const K = await kit(boot, seed2, process.env.SHOT_DIR), { js, until, shot, click, type, pick, wait } = K; let bad = 0;
  const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const act = "document.getElementById('act-main')", T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`), V = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).value`), has = (s, c) => js(`!!(document.querySelector(${JSON.stringify(s)})||{classList:{contains(){}}}).classList.contains('${c}')`);
  const top = async (t) => { if (!(await js(`!!document.querySelector('[data-tp=${t}].on')`))) await click(`[data-top=${t}]`); await wait(200); };
  const key = (s, k) => js(`document.querySelector(${JSON.stringify(s)}).dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,cancelable:true}))`);
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
    await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(300);
    // ชื่องาน: ไม่ตั้งให้ ต้องกรอกก่อนสร้าง
    await click('#p-new'); ok(await has('#f-subject', 'need') && /ต้องกรอก/.test(await T('.q.two')), 'ชื่องานว่าง = กรอบแดงพร้อมคำว่าต้องกรอก');
    await K.take('กระดาษ'); await K.take('ปากกา'); ok(await V('#f-subject') === '', 'หยิบพัสดุแล้ว ชื่องานยังว่าง ไม่ตั้งให้');
    ok(/ยังไม่ได้ระบุราคาต่อหน่วย/.test(await T('#sec-items [data-miss="1"]')) && await has('[data-it="1"][data-ik=unit_price]', 'opt'), 'ราคายังไม่ระบุ = เหลือง บอกว่าขาดช่องไหน');
    await type('[data-it="0"][data-ik=qty]', '20'); await type('[data-it="0"][data-ik=unit_price]', '115'); await type('[data-it="1"][data-ik=qty]', '12'); await type('[data-it="1"][data-ik=unit_price]', '22');
    ok(!(await has('[data-it="1"][data-ik=unit_price]', 'opt')), 'ระบุแล้วสีหายทันที'); await shot('new-red');
    const n0 = Object.keys(K.st.procs).length; await click('#nw-make'); await wait(200); ok(Object.keys(K.st.procs).length === n0 && await js("document.activeElement.id==='f-subject'"), 'ไม่มีชื่องาน สร้างไม่ได้ และพาไปที่ช่อง');
    await type('#f-subject', 'วัสดุสำนักงาน'); ok(!(await has('#f-subject', 'need')) && (await T('[data-say]')) === 'เอกสารจะพิมพ์ว่า “ซื้อวัสดุสำนักงาน จำนวน 2 รายการ”', 'ประโยคที่จะพิมพ์จริง');
    // ตารางสำหรับไปซื้อ: ยี่ห้อจากฐาน Enter ลงแถวถัดไป
    await type('.bt [data-it="0"][data-ik=brand]', 'ยี่ห้อ ก'); await until("!!document.querySelector('.bt .combo-list [data-i]')", 'ฐานยี่ห้อ'); ok(/บาทต่อรีม/.test(await T('.bt .combo-list')), 'รายการยี่ห้อบอกราคาล่าสุด');
    await js("document.querySelector('.bt .combo-list [data-i]').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))"); await wait(100); ok(/80/.test(await V('.bt [data-it="0"][data-ik=model]')) && await V('[data-it="0"][data-ik=unit_price]') === '115', 'เลือกยี่ห้อแล้วได้คุณลักษณะ ราคาที่กรอกไว้ไม่เปลี่ยน');
    await js("document.querySelector('.bt [data-it=\"0\"][data-ik=buy_note]').focus()"); await type('.bt [data-it="0"][data-ik=buy_note]', 'หากหมดโทรถามก่อน'); await key('.bt [data-it="0"][data-ik=buy_note]', 'Enter'); ok(await js("document.activeElement.getAttribute('data-it')==='1'&&document.activeElement.getAttribute('data-ik')==='buy_note'"), 'Enter ลงช่องเดียวกันของแถวถัดไป');
    await type('.bt [data-it="1"][data-ik=brand]', 'ZZBRAND'); await type('.bt [data-it="1"][data-ik=model]', 'ZZMODEL-9'); await shot('buy-table'); await pick('#f-plan', 'วัสดุ');
    await click('#nw-make'); await until("!!document.getElementById('ed-h')", 'แฟ้มงาน'); await wait(400); const id = await js('window.ProcUI.jobs()[0].proc_id'), d = () => K.st.procs[id];
    ok(d().proc.item_mode === 'split' && d().proc.subject === 'วัสดุสำนักงาน' && d().items[1].brand === 'ZZBRAND', 'บันทึก: แยกทีละรายการเป็นค่าเริ่มต้น');
    // บัญชีรายการจัดซื้อ
    await click('#ed-rt [data-shop]'); await until("/PDF/.test(document.querySelector('.inn .sh').innerText)", 'บัญชีรายการจัดซื้อ', 9000); await shot('shop-done');
    const u = await js("decodeURIComponent(document.querySelector('.inn .sh a').href)"), sf = require('url').fileURLToPath(await js("document.querySelector('.inn .sh a').href")), sx = await xml(sf);
    ok(/\/ใช้ภายใน\/.*บัญชีรายการจัดซื้อ\.docx$/.test(u), 'เก็บในโฟลเดอร์ ใช้ภายใน'); ok(/ไม่ใช่เอกสารราชการ/.test(sx) && /ZZBRAND/.test(sx) && /ZZMODEL-9/.test(sx) && /หากหมดโทรถามก่อน/.test(sx), 'มียี่ห้อ รุ่น หมายเหตุ และบอกว่าไม่ใช่เอกสารราชการ');
    ok(/จัดทำแล้ว 0 จาก 12/.test(await T('#docs-cnt')), 'ไม่นับรวมในเอกสาร 12 แบบ');
    await top('buy'); await type('.bt [data-it="1"][data-ik=model]', 'ZZMODEL-10'); await wait(1500); ok(/ก่อนแก้ไขข้อมูล/.test(await T('.inn')), 'แก้รุ่นแล้วบอกว่าใบที่ทำไว้เก่ากว่าข้อมูล');
    // ช่องที่ขาดในหน้างาน
    await top('tor'); ok(await js("[...document.querySelectorAll('input[data-cm=TOR]')].every(e=>e.classList.contains('need'))") && /ต้องกรอก/.test(await T('.slot')), 'กรรมการว่าง = แดงพร้อมคำกำกับ'); await shot('need-tor');
    ok(await js("document.querySelector('[data-tp=order]').classList.contains('no')&&document.querySelector('[data-tp=order] .rh i').textContent==='!'"), 'หัวเรื่องที่ขาดใช้สีและเครื่องหมายเดียวกัน');
    for (let i = 0; i < 3; i++) await pick(`input[data-cm="TOR"][data-i="${i}"]`, ['วิชัย', 'สมหญิง', 'มาลี'][i]); ok(!(await js("!!document.querySelector('[data-tp=tor] .need')")), 'เลือกครบแล้วสีแดงหาย');
    await click('#act-main'); await wait(250); ok(await js("document.activeElement.classList.contains('need')"), 'กดปุ่มหลักตอนยังขาด พาไปช่องแดงแรก'); await type('#f-tor_order_no', '112');
    // คุณลักษณะจากชื่อรายการ
    await top('text'); await click('[data-act=specnames]'); await wait(200); ok(await js("[...document.querySelectorAll('[data-sp=spec]')].map(e=>e.value).join('|')") === d().items.map((i) => i.description).join('|'), 'เติมชื่อรายการเป็นคุณลักษณะ 2 บรรทัด'); await shot('spec-names');
    await click('[data-act=specnames]'); await wait(100); ok(await js("document.querySelectorAll('[data-sp=spec]').length===2"), 'กดซ้ำไม่ได้บรรทัดซ้ำ');
    // ยี่ห้อหลุดในชื่อรายการ → ย้ายให้
    await top('what'); await type('#sec-items [data-it="1"][data-ik=description]', 'ปากกาไวท์บอร์ด ZZBRAND สีดำ'); await wait(300); ok(/ชื่อยี่ห้อในข้อความที่จะปรากฏในเอกสาร/.test(await T('#brand-leak')), 'เตือนยี่ห้อในชื่อรายการ'); await shot('leak'); await click('[data-brand-move]'); await wait(200);
    ok(await V('#sec-items [data-it="1"][data-ik=description]') === 'ปากกาไวท์บอร์ด สีดำ', 'ย้ายยี่ห้อออกจากชื่อรายการ'); ok(!/ชื่อยี่ห้อ/.test(await T('#brand-leak')), 'คำเตือนหาย');
    // เอกสาร 12 แบบต้องไม่มียี่ห้อ
    await wait(900); await click('#act-main'); await until(act + ".textContent.includes('ไปยังขั้นขอซื้อ')", 'เอกสารขั้น 1'); await wait(300);
    const docs = await js("[...document.querySelectorAll('#ed-rt .doc-row a.btn')].filter(a=>a.textContent==='Word').map(a=>a.href)"); let leak = 0; for (const h of docs) if (/ZZBRAND|ZZMODEL|โทรถามก่อน/.test(await xml(new URL(h)))) leak++; ok(docs.length === 3 && !leak, 'เอกสารราชการไม่มียี่ห้อ รุ่น หรือหมายเหตุ');
    ok(/วัสดุสำนักงาน ๒|วัสดุสำนักงาน 2/.test((await xml(new URL(docs[0]))).replace(/<[^>]+>/g, '')), 'เอกสารนับ 2 รายการ');
    // ซื้อเป็นชุดเดียว
    await top('what'); ok(await js("!document.getElementById('f-lot').checked"), 'ไม่ติ๊กซื้อเป็นชุดมาให้'); await click('#f-lot'); await wait(200); ok(await js("!!document.getElementById('f-po_line_unit')") && /จำนวน 1 รายการ/.test(await T('[data-say]')), 'ติ๊กแล้วมีช่องชื่อชุด จำนวน หน่วย'); await shot('lot'); await wait(1200); ok(d().proc.item_mode === 'lot', 'บันทึกว่าซื้อเป็นชุด');
    await click('#f-lot'); await wait(1300); ok(d().proc.item_mode === 'split', 'เอาออกได้');
    // งานเก่า: ยังไม่มีใบสั่งซื้อ → แยก, มีแล้ว → คงเดิม
    K.st.procs.PR00001.proc.item_mode = 'set'; K.st.procs.PR00003.proc.item_mode = 'set'; ['PR00001', 'PR00003'].forEach((x) => { K.st.procs[x].proc.updated_at = '2026-12-24 08:30:00'; }); await js("window.api.sync({full:true})"); await wait(500);
    const m1 = await js("window.api.proc('apiProcGet',['PR00001',{}]).then(r=>[r.data.proc.status,r.data.proc.item_mode].join())").catch((e) => e.message), m3 = await js("window.api.proc('apiProcGet',['PR00003',{}]).then(r=>[r.data.proc.status,r.data.proc.item_mode].join())").catch((e) => e.message);
    ok([m1, m3].every((x) => (/requested|draft/.test(x) ? /split$/ : /lot$/).test(x)) && m1.split(',')[1] !== m3.split(',')[1], 'งานเก่า: ' + m1 + ' / ' + m3);
    // กรรมการ: ใช้ชุดเดิม
    await click('[data-step="3"]'); await top('ic'); ok(await js("(()=>{const b=document.querySelector('[data-act=sametor]').getBoundingClientRect(),i=document.querySelector('input[data-cm=INSPECT]').getBoundingClientRect();return b.bottom<i.top&&i.width<=442})()"), 'ปุ่มใช้รายชื่ออยู่เหนือช่องกรอก ช่องไม่ยาวเต็มจอ'); await shot('ic'); await click('[data-act=sametor]'); await wait(200); ok(/วิชัย/.test(await V('input[data-cm=INSPECT][data-i="0"]')), 'ใช้ชุดเดียวกับ TOR'); await top('egp'); await shot('egp-soft');
    ok(await has('#f-egp_contract_no', 'opt') && /ไม่บังคับ/.test(await T('#ed-body')), 'ช่องไม่บังคับ = เหลือง บอกว่าไม่บังคับ');
    await click('#ed-back'); await wait(300); await click('tr[data-id="PR00006"] .nm').catch(() => {}); await until("!!document.getElementById('ed-h')", 'งานอื่น'); await click('[data-step="1"]'); await top('tor'); await wait(500); ok(/งานล่าสุด “วัสดุสำนักงาน”/.test(await T('[data-last=TOR]')), 'บอกว่าชุดล่าสุดมาจากงานไหน เป็นใคร: ' + await T('[data-last=TOR]')); await shot('last-tor');
    // ภาพเคลื่อนไหว
    ok(await js("FX.on()"), 'ภาพเคลื่อนไหวเปิดอยู่'); await click('#btn-settings'); await wait(300); await shot('settings'); await click('#s-fx'); await wait(300); ok(!(await js("FX.on()")) && K.win && JSON.parse(fs.readFileSync(path.join(K.dir, 'settings.json'), 'utf8')).fx === false, 'ปิดได้ และจำไว้'); await click('#main-nav [data-view=doc]'); await wait(300);
    ok(await js("document.getAnimations().filter(a=>!/spin|busybar/.test(a.animationName||'')).length===0"), 'ปิดแล้วไม่มีการเคลื่อนไหว');
    ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail'); }
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
