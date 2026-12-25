'use strict';
/** เรื่องใหม่ของ 0.16 ในโปรแกรมจริง: หน้าเอกสารแบบ File Explorer · รัน: electron test/ui-v16.js */
process.env.PROCURE_MAIN = 'lib';
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main');
app.whenReady().then(async () => {
  const K = await kit(boot, seed, process.env.SHOT_DIR), { js, until, shot, click, type, wait, pick } = K; let bad = 0;
  const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const T = (s) => js(`(document.querySelector(${JSON.stringify(s)})||{}).innerText||''`);
  const key = (k, o) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:'${k}',bubbles:true,cancelable:true},${JSON.stringify(o || {})})))`);
  const names = () => js("[...document.querySelectorAll('#dx-m [data-i] b, #dx-m .gn')].map(e=>e.textContent)");
  const crumb = () => js("[...document.querySelectorAll('#addr-n .sg1')].slice(1).map(b=>b.title).join(' > ').replace(/^เอกสาร/,'เอกสารทั้งหมด')");
  const at = (n) => js(`(()=>{const e=[...document.querySelectorAll('#dx-m [data-i]')].find(x=>x.textContent.includes(${JSON.stringify(n)}));return e?e.id:''})()`);
  const mouse = (id, type, o) => js(`document.getElementById('${id}').dispatchEvent(new MouseEvent('${type}',Object.assign({bubbles:true,cancelable:true,button:0,clientX:600,clientY:300},${JSON.stringify(o || {})})))`);
  const dbl = async (n) => { const id = await at(n); if (!id) throw new Error('ไม่เห็น ' + n); await mouse(id, 'mousedown'); await mouse(id, 'dblclick'); await wait(250); };
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า');
    await js(`document.getElementById('s-url').value=${JSON.stringify(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()");
    await until("document.querySelectorAll('#proc-list tr.p-card').length>=5", 'หน้าแรก'); await wait(400);
    // ---- หน้าเอกสาร ----
    const jobs = await js("window.ProcUI.jobs().map(j=>[j.proc_id,j.subject])");
    for (const [id] of jobs.slice(0, 4)) await js(`window.api.jobFolder('${id}')`);
    const dir = K.opened[K.opened.length - 4]; K.opened.length = 0;
    const W = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x'.repeat(3000)); fs.utimesSync(path.join(dir, f), t, t); };
    ['1 กำหนด TOR/019-2570 F01 บันทึกขอแต่งตั้ง.docx', '1 กำหนด TOR/019-2570 F01 บันทึกขอแต่งตั้ง.pdf', '1 กำหนด TOR/019-2570 F03 ขอบเขตของงาน.docx', 'ใบเสนอราคา.jpg', 'ราคาเปรียบเทียบ.xlsx', 'โปรแกรม.exe', '~$ชั่วคราว.docx'].forEach((f, i) => W(f, new Date(Date.now() - i * 36e5)));
    await click('#main-nav [data-view=doc]'); await until("!!document.querySelector('#dx-m [data-i]')", 'หน้าเอกสาร'); await wait(250);
    ok(await crumb() === 'เอกสารทั้งหมด > ปีงบประมาณ 2570', 'เริ่มที่ปีงบประมาณปัจจุบัน: ' + await crumb());
    ok((await names()).length === 4 && /เลขที่ \d+\/2570/.test(await T('#dx-m')), 'โฟลเดอร์งานแสดงชื่องาน เลขที่ ร้าน และสถานะ'); await shot('docs-year');
    const first = jobs[0][1]; await mouse(await at(first), 'mousedown'); ok(await js("!document.querySelector('[data-c=open]').disabled&&!document.querySelector('[data-c=job]').disabled&&document.querySelectorAll('#dx-m [aria-selected=true]').length===1"), 'คลิกเดียว = เลือก ปุ่มคำสั่งใช้ได้'); ok(await crumb() === 'เอกสารทั้งหมด > ปีงบประมาณ 2570', 'คลิกเดียวไม่เปิด');
    await dbl(first); ok(/ › |019-2570|020-2570| /.test(await crumb()) && (await names()).includes('1 กำหนด TOR') && !(await names()).some((n) => /~\$/.test(n)), 'ดับเบิลคลิก = เปิดโฟลเดอร์ ไม่เห็นไฟล์ชั่วคราว'); await shot('docs-job');
    await dbl('ใบเสนอราคา.jpg'); ok(/ใบเสนอราคา\.jpg$/.test(K.opened[K.opened.length - 1]), 'ดับเบิลคลิกไฟล์ = เปิดด้วยโปรแกรมของเครื่อง');
    const n0 = K.opened.length; await dbl('โปรแกรม.exe'); ok(K.opened.length === n0 && /\.exe$/.test(K.revealed[0]), 'ไฟล์โปรแกรมไม่ถูกเปิด แสดงใน File Explorer แทน');
    // แป้นพิมพ์
    await js("document.getElementById('dx-m').focus()"); await key('Home'); await key('Enter'); await wait(250); ok(/1 กำหนด TOR$/.test(await crumb()), 'Home แล้ว Enter = เปิดโฟลเดอร์ย่อย'); await key('End'); await key('Home'); await key('ArrowDown'); ok(await js("[...document.querySelectorAll('#dx-m [data-i]')].findIndex(e=>e.getAttribute('aria-selected')==='true')===1"), 'ลูกศรเลื่อนที่เลือก');
    await key('ArrowDown', { shiftKey: true }); await key('c', { ctrlKey: true }); await wait(150); ok(K.clipped.length === 1 && K.clipped[0].length === 2 && path.isAbsolute(K.clipped[0][0]), 'Shift+ลูกศรเลือกหลายไฟล์ Ctrl+C คัดลอกไฟล์');
    await key('Backspace'); await wait(250); ok(!/1 กำหนด TOR$/.test(await crumb()) && await js("document.querySelector('#dx-m [aria-selected=true]').textContent.includes('1 กำหนด TOR')"), 'Backspace = ขึ้นหนึ่งระดับ และเลือกโฟลเดอร์ที่ออกมา');
    await key('ArrowLeft', { altKey: true }); await wait(250); ok(/1 กำหนด TOR$/.test(await crumb()), 'Alt+ซ้าย = ย้อนกลับ'); await key('ArrowRight', { altKey: true }); await wait(250); ok(!/1 กำหนด TOR$/.test(await crumb()), 'Alt+ขวา = ไปข้างหน้า');
    // แถบที่อยู่
    await js("App.editAddr()"); ok(await js("!document.getElementById('addr-i').hidden&&document.activeElement.id==='addr-i'") && (await js("document.getElementById('addr-i').value")) === dir, 'คลิกแถบที่อยู่ = พิมพ์ได้ เห็นที่อยู่เต็ม'); await shot('docs-address');
    const goText = async (t) => { await js("App.editAddr()"); await js(`document.getElementById('addr-i').value=${JSON.stringify(t)}`); await key('Enter'); await wait(300); };
    await key('Escape'); await goText('"' + path.join(K.docRoot, 'ปีงบประมาณ 2570') + '"'); ok(await crumb() === 'เอกสารทั้งหมด > ปีงบประมาณ 2570', 'วางที่อยู่เต็มที่มีเครื่องหมายคำพูดได้');
    await goText('18/2570'); ok(/018-2570|วัสดุทำความสะอาด/.test(await crumb()), 'พิมพ์เลขที่งาน ไปที่โฟลเดอร์งานเลย: ' + await crumb());
    await goText(path.join(dir, 'ใบเสนอราคา.jpg')); ok(await js("document.querySelector('#dx-m [aria-selected=true]').textContent.includes('ใบเสนอราคา')"), 'วางที่อยู่ของไฟล์ = เปิดโฟลเดอร์แล้วเลือกไฟล์นั้น');
    K.opened.length = 0; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'นอก-')); await goText(out); ok(K.opened[0] === out && /นอกโฟลเดอร์เอกสาร/.test(await T('#toast')), 'ที่อยู่นอกโฟลเดอร์เอกสาร เปิดใน File Explorer');
    await goText('ไม่มีที่นี่'); ok(/ไม่พบที่อยู่นี้/.test(await T('#toast')) && await js("!document.getElementById('addr-i').hidden"), 'พิมพ์ผิดบอกให้รู้ ข้อความที่พิมพ์ยังอยู่'); await key('Escape');
    const esc = await js("window.api.docFs('list',{rel:'../../'}).then(r=>r.error&&r.error.code)"); ok(esc === 'OUTSIDE', 'ออกนอกโฟลเดอร์เอกสารไม่ได้');
    // ค้นหา
    await js("document.querySelector('#dx-l [data-go=\"\"]').click()"); await wait(250); ok(await crumb() === 'เอกสารทั้งหมด', 'แผงซ้ายพาไปบนสุด'); await type('#dx-q', 'ใบเสนอราคา'); await wait(500); ok((await names()).join() === 'ใบเสนอราคา.jpg' && /ปีงบประมาณ 2570 ›/.test(await T('#dx-m')), 'ค้นชื่อไฟล์ เห็นที่อยู่ของไฟล์');
    await type('#dx-q', 'ร้านตัวอย่าง'); await wait(400); ok((await names()).length >= 2, 'ค้นด้วยชื่อร้านเจองาน'); await shot('docs-search');
    const none = jobs[4][1]; await type('#dx-q', none); await wait(400); ok(/ยังไม่มีเอกสาร/.test(await T('#dx-m')), 'งานที่ยังไม่มีเอกสารก็ค้นเจอ');
    await type('#dx-q', ''); await wait(300); await js("document.getElementById('dx-form').value='F03';document.getElementById('dx-form').dispatchEvent(new Event('change'))"); await wait(400); ok((await names()).length === 1 && /F03/.test((await names())[0]), 'แสดงเฉพาะเอกสารชนิดที่เลือก'); await js("document.getElementById('dx-form').value='';document.getElementById('dx-form').dispatchEvent(new Event('change'))"); await wait(200);
    // มุมมองไอคอน เมนูคลิกขวา ปักหมุด
    await js("document.querySelector('#dx-l [data-go=\"ปีงบประมาณ 2570\"]').click()"); await wait(300); await dbl(first); await click('.xv [data-v=icon]'); await wait(200); await shot('docs-icons'); ok(await js("document.querySelectorAll('.gi').length>=4"), 'มุมมองไอคอน');
    await mouse(await at('ใบเสนอราคา'), 'mousedown', { button: 2 }); await mouse(await at('ใบเสนอราคา'), 'contextmenu', { button: 2 }); ok(/เปิด[\s\S]*คัดลอกไฟล์[\s\S]*File Explorer/.test(await T('.cm')), 'คลิกขวามีคำสั่งครบ'); await shot('docs-menu');
    await js("[...document.querySelectorAll('.cm button')].filter(b=>b.innerText.trim().startsWith('คัดลอกที่อยู่'))[0].click()"); await wait(150); ok((await require('electron').clipboard.readText()) === path.join(dir, 'ใบเสนอราคา.jpg'), 'คัดลอกที่อยู่');
    await mouse('dx-m', 'mousedown'); await mouse('dx-m', 'contextmenu', { button: 2 }); await js("[...document.querySelectorAll('.cm button')].filter(b=>b.innerText.trim().startsWith('ปักหมุด'))[0].click()"); await wait(200); ok(/ปักหมุดไว้/.test(await T('#dx-l')) && JSON.parse(fs.readFileSync(path.join(K.dir, 'settings.json'), 'utf8')).docPrefs.pins.length === 1, 'ปักหมุดแล้วจำไว้ในเครื่อง'); await click('.xv [data-v=list]');
    // ไฟล์เปลี่ยนจาก Windows แล้วกลับมาที่โปรแกรม
    W('สแกนลงนาม.pdf', new Date()); await key('F5'); await wait(300); ok((await names()).includes('สแกนลงนาม.pdf'), 'F5 อ่านใหม่ เห็นไฟล์ที่เพิ่งวาง');
    await click('#main-nav [data-view=proc]'); await wait(150); await click('#main-nav [data-view=doc]'); await wait(300); ok(/โต๊ะทำงาน/.test(await crumb()), 'กลับมาหน้าเอกสารอยู่ที่เดิม');
    await js("document.querySelector('#dx [data-c=job]').click()"); await until(`window.ProcUI.isOpen('${jobs[0][0]}')`, 'ไปที่งาน'); ok(true, 'ไปที่งานจัดซื้อจากโฟลเดอร์');
    K.win.setContentSize(1024, 640); await click('#main-nav [data-view=doc]'); await wait(400); await shot('docs-narrow'); ok(await js("document.getElementById('dx').scrollWidth<=document.getElementById('dx').clientWidth+1&&document.querySelector('.dx-cmd').scrollWidth<=document.querySelector('.dx-cmd').clientWidth+1"), 'จอแคบไม่ล้น'); K.win.setContentSize(1366, 700);
    // ---- ความเป็นมาและวัตถุประสงค์จากแผนงาน ----
    const sp = (k) => js(`[...document.querySelectorAll('[data-sp=${k}]')].map(e=>e.value)`), src = (k) => T('#src-' + k), top = async (t) => { if (!(await js(`!!document.querySelector('[data-tp=${t}].on')`))) await click(`[data-top=${t}]`); await wait(250); };
    const paste = (s, t) => js(`(()=>{const e=document.querySelector(${JSON.stringify(s)});e.focus();const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(t)});const v=new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true});return e.dispatchEvent(v)})()`);
    await click('#main-nav [data-view=proc]'); if (await js("window.ProcUI.view()!=='home'")) await click('#ed-back'); await until("!!document.getElementById('p-new')", 'หน้าแรก'); await click('#p-new'); await K.take('กระดาษ'); await type('[data-it="0"][data-ik=unit_price]', '115'); await type('#f-subject', 'วัสดุค่ายวิชาการ'); await pick('#f-plan', 'ค่าย'); await click('#nw-make'); await until("!!document.getElementById('ed-h')", 'แฟ้มงาน'); await wait(300);
    await top('text'); ok((await sp('objective')).join('|') === 'เพื่อจัดหาวัสดุสำหรับค่ายวิชาการ|เพื่อให้นักเรียนได้ฝึกปฏิบัติ' && /ค่ายวิชาการทุกปี/.test((await sp('background'))[0]), 'ข้อความมาจากกิจกรรมที่เลือก แยกข้อและตัดเลขข้อแล้ว'); ok(/ข้อมูลจากแผนงาน/.test(await src('background')) && /ข้อมูลจากแผนงาน/.test(await src('objective')), 'บอกว่ามาจากแผนงาน'); await shot('text-plan');
    await type('[data-sp=objective][data-i="1"]', 'เพื่อให้นักเรียนได้ทดลองจริง'); ok(/ไม่ตรงกับข้อมูลของแผนงาน/.test(await src('objective')), 'แก้แล้วบอกว่าไม่ตรงกับแผนงาน'); await click('#src-objective [data-act=plantext]'); ok((await sp('objective'))[1] === 'เพื่อให้นักเรียนได้ฝึกปฏิบัติ', 'ดึงข้อความของแผนงานกลับมาได้'); await click('#src-objective [data-act=untext]'); ok((await sp('objective'))[1] === 'เพื่อให้นักเรียนได้ทดลองจริง', 'นำข้อความที่พิมพ์เองกลับมาได้'); await click('#src-objective [data-act=plantext]');
    // เปลี่ยนกิจกรรม: ข้อความของกิจกรรมเดิมไม่ค้าง
    await top('money'); await click('[data-act=planchange]'); await pick('#f-plan', 'วัสดุ'); await wait(300); ok(!(await js("!!document.querySelector('.modal')")), 'ไม่ได้แก้ไขเอง เปลี่ยนกิจกรรมได้'); await top('text'); ok((await sp('objective')).join('|') === 'เพื่อจัดหาวัสดุให้เพียงพอ' && (await sp('background')).join('|') === 'ใช้ในงานเอกสารของโรงเรียน', 'เปลี่ยนกิจกรรมแล้วข้อความเปลี่ยนตาม');
    await top('money'); await click('[data-act=planchange]'); await pick('#f-plan', 'ปรับปรุง'); await wait(300); await top('text'); ok((await sp('objective')).join('') === '' && /แผนงานยังไม่มีข้อความส่วนนี้/.test(await src('objective')), 'กิจกรรมที่แผนงานไม่ได้ให้ข้อความ: ช่องว่าง บอกให้พิมพ์หรือวาง'); await shot('text-none');
    const eat = await paste('[data-sp=objective]', '๑. เพื่อปรับปรุงห้องเรียน\r\n๒. เพื่อให้มีอุปกรณ์\r\nการเรียนเพียงพอ\r\nข้อ 3 เพื่อความปลอดภัย\r\n'); ok(eat === false && (await sp('objective')).join('|') === 'เพื่อปรับปรุงห้องเรียน|เพื่อให้มีอุปกรณ์การเรียนเพียงพอ|เพื่อความปลอดภัย' && /แยกเป็น 3 ข้อแล้ว/.test(await src('objective')), 'วางจากไฟล์: แยกข้อ ตัดเลขไทย ต่อบรรทัดที่ถูกตัด ' + (await sp('objective')).join('|')); await shot('text-paste');
    await click('#src-objective [data-act=join]'); ok((await sp('objective')).length === 1, 'รวมกลับเป็นข้อเดียวได้'); ok(await paste('[data-sp=background]', 'ข้อความบรรทัดเดียว') === true, 'วางบรรทัดเดียว ทำงานตามปกติ');
    await type('[data-sp=background]', 'เขียนเอง'); await top('money'); await click('[data-act=planchange]'); await pick('#f-plan', 'ค่าย'); await until("!!document.querySelector('.modal')", 'ถามก่อนทับ'); ok(/ความเป็นมา/.test(await T('.modal')) && /วัตถุประสงค์/.test(await T('.modal')), 'ข้อความที่พิมพ์เอง ถามก่อนทับ'); await shot('text-ask');
    await K.press('คงข้อมูลที่กรอกไว้', '.modal button'); await wait(300); await top('text'); ok((await sp('background')).join('') === 'เขียนเอง', 'เลือกเก็บ ข้อความเดิมอยู่');
    ok(await js("JSON.stringify(['2.1 เพื่อ ก\\n2.2 เพื่อ ข','1.5 เมตร\\nยาว','- ก\\n- ข','ก\\nข','2.1 เพื่อ ก','(1) ก\\n(2) ข'].map(window.ProcUI.textLines))") === '[["เพื่อ ก","เพื่อ ข"],["1.5 เมตร","ยาว"],["ก","ข"],["ก","ข"],["เพื่อ ก"],["ก","ข"]]', 'รูปแบบเลขข้ออื่น ๆ ' + await js("JSON.stringify(window.ProcUI.textLines('1.5 เมตร\\nยาว'))"));
    ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.join(' | '));
  } catch (e) { bad++; console.log('FAIL', e.message, K.errs.join(' | ')); await shot('fail'); }
  console.log('DONE', bad); await K.m.close(); app.exit(bad ? 1 : 0);
});
