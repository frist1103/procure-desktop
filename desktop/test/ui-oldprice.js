'use strict';
/** นำราคาจากระบบเดิม ผ่านหน้าจอจริง (ข้อมูลสมมติ) · SHOT_DIR=... electron test/ui-oldprice.js · OLD_FILE=ไฟล์ เพื่อลองไฟล์อื่น */
process.env.PROCURE_MAIN = 'lib';
const { app } = require('electron'), { kit } = require('./ui-kit'), { seed } = require('./ui-seed'), { boot } = require('../src/main/main'), JSZip = require('jszip');
const C = (i) => String.fromCharCode(65 + i), H = ['รหัส', 'รายการ', 'หน่วยนับ', 'ราคาล่าสุด', 'วันที่รับล่าสุด', 'ร้านค้าล่าสุด', 'ราคาเฉลี่ย', 'รับเข้า (ครั้ง)', 'ผลตรวจ'];
async function book(S) { const z = new JSZip(); z.file('xl/workbook.xml', '<workbook xmlns:r="r"><sheets>' + S.map((s, i) => `<sheet name="${s[0]}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'); z.file('xl/_rels/workbook.xml.rels', '<Relationships>' + S.map((_s, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '</Relationships>');
  S.forEach((s, i) => z.file(`xl/worksheets/sheet${i + 1}.xml`, '<worksheet><sheetData>' + s[1].map((r, y) => `<row r="${y + 1}">` + r.map((c, x) => (c === '' ? '' : typeof c === 'number' ? `<c r="${C(x)}${y + 1}"><v>${c}</v></c>` : `<c r="${C(x)}${y + 1}" t="inlineStr"><is><t>${c}</t></is></c>`)).join('') + '</row>').join('') + '</sheetData></worksheet>')); return (await z.generateAsync({ type: 'nodebuffer' })).toString('base64'); }
app.whenReady().then(async () => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  const K = await kit(boot, async (st) => { await seed(st); st.users.officer1.roles.push('admin'); st.fullExport = true; }, process.env.SHOT_DIR), { js, until, shot, press, click, wait } = K, J = JSON.stringify;
  try {
    await until("!document.getElementById('v-setup').classList.contains('hidden')", 'ตั้งค่า'); await js(`document.getElementById('s-url').value=${J(K.url)};document.getElementById('s-save').click()`); await until("!document.getElementById('v-login').classList.contains('hidden')", 'เข้าสู่ระบบ');
    await js("document.getElementById('l-user').value='officer1';document.getElementById('l-pass').value='NewPass9999';document.getElementById('f-login').requestSubmit()"); await until("document.body.classList.contains('in-main')", 'เข้าโปรแกรม'); await wait(700);
    await js('window.confirm=()=>true;1'); await js("window.App.settings&&window.App.settings();document.getElementById('mig-btn').click()"); await until("document.getElementById('m-msg').textContent.includes('ย้ายเสร็จ')", 'ย้ายเสร็จ', 20000); K.st.offline = true;
    const items = K.st.items.slice(0, 5), rows = items.map((i, n) => [i.item_code, i.item_name, i.unit, 45 + n * 30, '04/02/2569', 'ร้านเดิมสมมติ', 44.5 + n * 30, 3 + n, n === 4 ? 'ตรวจก่อน' : 'นำเข้าได้']);
    const b64 = await book([['ราคาจากระบบเดิม', [['ราคาจากระบบเดิม'], ['หมายเหตุ'], [''], H].concat(rows)], ['ร้านค้าที่ยังไม่มี', [['ร้าน'], ['n'], [''], ['ชื่อร้านค้า'], ['ร้านเดิมสมมติ']]]]);
    await click('[data-view=reg]'); await until("!!document.getElementById('im-old')", 'ปุ่มนำเข้าราคาเดิม'); await js(`window.__oldPriceFile=()=>Promise.resolve({name:'เทียบข้อมูลพัสดุ.xlsx',b64:${J(b64)}});1`);
    await click('#im-old'); await until("!!document.querySelector('.modal')", 'ผลตรวจ'); await wait(300); await shot('oldprice-check'); ok(/ราคาที่จะเพิ่ม/.test(await js("document.querySelector('.modal').innerText")) && /ร้านเดิมสมมติ/.test(await js("document.querySelector('.modal').innerText")), 'บอกสิ่งที่จะเพิ่มก่อนบันทึก');
    const main = await js("document.querySelector('.modal .btns .primary').innerText"); ok(/^นำเข้าราคา 4 รายการ และร้านค้า 1 ราย$/.test(main), 'ปุ่ม: ' + main); await click('.modal .btns .primary'); await until("!document.querySelector('.modal')", 'บันทึกแล้ว', 15000); await wait(700);
    ok((await js("(document.querySelector('#page-item table').innerText.match(/ระบบเดิม/g)||[]).length")) === 3 && /101-002[^]*?115/.test(await js("document.querySelector('#page-item tbody tr').innerText")), 'ราคาขึ้นในทะเบียน และพัสดุที่มีราคาอยู่แล้วคงราคาเดิม'); await shot('oldprice-done'); await wait(200);
    await click('#im-old'); await until("!!document.querySelector('.modal')", 'รอบสอง'); await wait(200); ok(/นำเข้าครบแล้ว/.test(await js("document.querySelector('.modal').innerText")), 'รอบสองไม่มีอะไรต้องบันทึก'); await click('.modal .btns .primary'); await wait(300);
    await js("window.App.setView('home')"); ok(!K.errs.length, 'ไม่มีข้อผิดพลาดในหน้าจอ ' + K.errs.slice(0, 3).join(' | '));
  } catch (e) { bad++; console.log('FAIL ' + (e.stack || e)); await shot('fail'); }
  console.log(bad ? 'ไม่ผ่าน ' + bad : 'ผ่านทั้งหมด'); app.exit(bad ? 1 : 0);
});
