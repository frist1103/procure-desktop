'use strict';
/** แบบพิมพ์: แถวเยอะและข้อความยาว ต้องได้จำนวนหน้า PDF เท่ากับจำนวนแผ่นที่โปรแกรมแบ่ง (ไม่ล้นหน้า) */
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  // แบ่งแผ่นในหน้าต่างจริง (วัดความสูงตัวอักษร) แล้วพิมพ์
  const blank = path.join(app.getPath('temp'), 'blank.html'); fs.writeFileSync(blank, '<!doctype html><meta charset=utf-8><body></body>'); const mk = new BrowserWindow({ show: false }); await mk.loadFile(blank); await mk.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '../src/renderer/web/ledger-paper.js'), 'utf8') + ';1');
  const LP = {}; ['card', 'person', 'doc', 'report', 'page'].forEach((f) => { LP[f] = (...a) => mk.webContents.executeJavaScript(`window.LedgerPaper.${f}(...${JSON.stringify(a)})`); });
  const org = { school: 'โรงเรียนสมมติวิทยาคาร ในพระอุปถัมภ์', area: 'สำนักงานเขตพื้นที่การศึกษามัธยมศึกษาสมมติ', officer: 'นายสมมติ หนึ่ง', head: 'นางสมมติ สอง' }, long = ['สอน', 'จัดกิจกรรมวันสำคัญของโรงเรียนและชุมชน ประจำภาคเรียนที่ 2', 'ห้างหุ้นส่วนจำกัด ตัวอย่างก๊อปปี้เซ็นเตอร์แอนด์ซัพพลาย สาขา 2'], names = ['ปากกา', 'กระดาษถ่ายเอกสาร A4 80 แกรม ชนิดหนาพิเศษสำหรับงานพิมพ์สองหน้า บรรจุ 500 แผ่น'];
  const R = Array.from({ length: 130 }, (_, i) => ({ date: '2026-11-10', party: long[i % 3], doc_no: 'จ.' + (100 + i) + '/70', price: 1200.5, in: i % 2 ? 10 : '', out: i % 2 ? '' : 10, left: 1000 + i, amount: 12005, note: long[(i * 7) % 3], name: names[i % 2], qty: 12, unit: 'แกลลอน', purpose: long[(i * 5) % 3], doc_id: 'x' }));
  const cases = await (async () => ({ 'บัญชีวัสดุ': [await LP.card({ item: { item_code: '101-001', item_name: names[1], cat_name: 'วัสดุสำนักงาน', unit: 'รีม' }, info: { spec_text: '', place: 'ห้องพัสดุ', min_qty: 5, max_qty: 50 }, fy: '2570', carry: { qty: 5, value: 500 }, rows: R, sum: { in: 650, out: 650, left: 5, value: 500 } }, org), true],
    'สรุปรายบุคคล': [await LP.person({ name: 'นางสาวสมมติ ชื่อยาวมากพอสมควร', position: 'ครูชำนาญการพิเศษ', fy: '2570', rows: R }, org), false], 'ใบเบิก': [await LP.doc({ type: 'D', doc_no: 'จ.001/70', date: '2026-12-01', party: 'นางสาวสมมติ', dept: 'วิทยาศาสตร์', purpose: long[1], lines: R.slice(0, 45) }, org), false],
    'รายงานคงเหลือ': [await LP.report('รายงานพัสดุคงเหลือ', '', [['รหัส', 9, 'c'], ['รายการ', 37, ''], ['หน่วยนับ', 9, 'c'], ['คงเหลือ', 10, 'n'], ['มูลค่า', 14, 'n'], ['ที่เก็บ', 21, '']], R.map((r) => ['101-001', r.name, r.unit, 5, 500, r.note]), org, false, ['', 'รวม', '', '', 5000, '']), false] }))();
  let bad = 0; const win = new BrowserWindow({ show: false });
  for (const k of Object.keys(cases)) { const f = path.join(app.getPath('temp'), 'paper.html'); fs.writeFileSync(f, await LP.page(cases[k][0], cases[k][1])); await win.loadFile(f); const b = await win.webContents.printToPDF({ pageSize: 'A4', landscape: cases[k][1], preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    const pages = (b.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, sheets = (cases[k][0].match(/<section class="sp /g) || []).length, ok = pages === sheets; if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + k + ' ' + pages + ' หน้า จาก ' + sheets + ' แผ่น'); if (process.env.SHOT_DIR) fs.writeFileSync(path.join(process.env.SHOT_DIR, 'paper-' + k + '.pdf'), b); }
  console.log(bad ? 'ไม่ผ่าน' : 'ผ่านทั้งหมด'); app.exit(bad ? 1 : 0);
});
