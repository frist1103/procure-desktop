'use strict';
/**
 * shopping.js — "ใบรายการไปซื้อ" กระดาษให้เจ้าหน้าที่พัสดุถือไปร้าน (เอกสารภายใน ไม่ใช่เอกสารราชการ)
 * ที่เดียวที่พิมพ์ยี่ห้อ รุ่น และหมายเหตุถึงคนไปซื้อ · แยกจากแม่แบบ 12 แบบทั้งหมด ไม่เข้าชุดรวมเล่ม ไม่ใช้ป้ายของแม่แบบ
 */
const crypto = require('crypto');
const JSZip = require('jszip');

const FOLDER = 'ใช้ภายใน', KEY = 'SHOP', TITLE = 'บัญชีรายการจัดซื้อ', NOTICE = 'เอกสารใช้ภายใน ไม่ใช่เอกสารราชการ';
const FONT = 'Leelawadee UI'; // มากับ Windows ทุกเครื่อง และเลขอารบิกไม่ถูกเปลี่ยนเป็นเลขไทย (รหัสรุ่นต้องอ่านตรง)
const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const s = (v) => (v === null || v === undefined ? '' : String(v).trim());
const n = (v) => { const x = Number(String(v === undefined || v === null ? '' : v).replace(/,/g, '')); return isNaN(x) ? 0 : x; };
const money = (v) => (Math.round((v + Number.EPSILON) * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const thDay = (iso) => { const m = s(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Number(m[3]) + ' ' + MON[m[2] - 1] + ' ' + (Number(m[1]) + 543) : ''; };

/** ข้อมูลที่จะพิมพ์ · data = ผลของ engine.makeData, extra = { projects, wishes } */
function content(data, extra) {
  const P = data.proc || {}, V = data.vendor || {}, x = extra || {}, name = (id) => { const p = (data.people || {})[id]; return p ? s(p.prefix) + s(p.first_name) + (s(p.last_name) ? ' ' + s(p.last_name) : '') : ''; };
  const pj = P.project_id ? (x.projects || []).find((p) => String(p.project_id) === String(P.project_id)) || {} : {};
  const chair = (data.committees || []).find((c) => c.kind === 'TOR' && Number(c.seq) === 1) || {};
  const items = (data.items || []).filter((i) => s(i.description)).sort((a, b) => n(a.line_no) - n(b.line_no)).map((i) => {
    const w = i.wish_id ? (x.wishes || []).find((k) => k.wish_id === i.wish_id) : null;
    return { name: s(i.description), brand: s(i.brand), model: s(i.model), qty: s(i.qty), unit: s(i.unit), price: n(i.unit_price) ? money(n(i.unit_price)) : '', note: [s(i.buy_note), w && s(w.requester) ? 'ผู้ขอ ' + s(w.requester) : ''].filter(Boolean).join(' · ') };
  });
  return {
    job: s(P.subject) || 'งานที่ยังไม่มีชื่อ', no: P.proc_no ? P.proc_no + '/' + P.fiscal_year : 'ยังไม่มีเลขที่',
    plan: s(P.activity_name) || s(P.project_name), who: s(pj.owner_name) || name(pj.owner_person_id) || name(P.requester_id) || name(chair.person_id),
    vendor: V.vendor_name ? s(V.vendor_name) + (s(V.branch) ? ' สาขา ' + s(V.branch) : '') : '', phone: s(V.phone), place: [s(V.address), V.subdistrict ? 'ต.' + s(V.subdistrict) : '', V.district ? 'อ.' + s(V.district) : ''].filter(Boolean).join(' '),
    items, total: money((data.items || []).reduce((t, i) => t + n(i.qty) * n(i.unit_price), 0))
  };
}
/** ลายนิ้วมือ: ข้อมูลที่พิมพ์เปลี่ยนไหม */
const sig = (c) => crypto.createHash('sha1').update(JSON.stringify(c)).digest('hex').slice(0, 16);

const rPr = (o) => '<w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '" w:eastAsia="' + FONT + '"/>' + (o.b ? '<w:b/><w:bCs/>' : '') + (o.c ? '<w:color w:val="' + o.c + '"/>' : '') + '<w:sz w:val="' + (o.z || 20) + '"/><w:szCs w:val="' + (o.z || 20) + '"/><w:lang w:bidi="th-TH"/></w:rPr>';
const run = (t, o) => '<w:r>' + rPr(o || {}) + String(t === null || t === undefined ? '' : t).split('\n').map((x, i) => (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + esc(x).replace(/^$/, '') + '</w:t>').join('') + '</w:r>';
const par = (inner, o) => { o = o || {}; return '<w:p><w:pPr>' + (o.keep ? '<w:keepNext/><w:keepLines/>' : '') + (o.tabs || '') + '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after || 0) + '"/>' + (o.jc ? '<w:jc w:val="' + o.jc + '"/>' : '') + '</w:pPr>' + inner + '</w:p>'; };
const cell = (w, inner, o) => '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + ((o && o.fill) ? '<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>' : '') + '<w:vAlign w:val="center"/></w:tcPr>' + inner + '</w:tc>';
const label = (t, v, w) => cell(w, par(run(t + ' ', { c: '555555', z: 18 }) + run(v || '........................................', { b: !!v })));

const COLS = [['ที่', 480, 'center'], ['รายการ', 3700], ['ยี่ห้อ', 1700], ['รุ่นหรือคุณลักษณะ', 2400], ['จำนวน', 820, 'right'], ['หน่วย', 850, 'center'], ['ราคาประมาณการ\nต่อหน่วย', 1250, 'right'], ['หมายเหตุ', 2098], ['ซื้อแล้ว', 800, 'center'], ['ราคาจริง\nต่อหน่วย', 1300]];
const WIDTH = COLS.reduce((t, c) => t + c[1], 0);
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const field = (f) => '<w:r>' + rPr({ z: 18 }) + '<w:fldChar w:fldCharType="begin"/></w:r><w:r>' + rPr({ z: 18 }) + '<w:instrText xml:space="preserve"> ' + f + ' </w:instrText></w:r><w:r>' + rPr({ z: 18 }) + '<w:fldChar w:fldCharType="separate"/></w:r>' + run('1', { z: 18 }) + '<w:r>' + rPr({ z: 18 }) + '<w:fldChar w:fldCharType="end"/></w:r>';
const table = (cols, border, rows) => '<w:tbl><w:tblPr><w:tblW w:w="' + WIDTH + '" w:type="dxa"/>' + (border ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => '<w:' + k + ' w:val="single" w:sz="4" w:space="0" w:color="8A97A6"/>').join('') + '</w:tblBorders>' : '') +
  '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + cols.map((w) => '<w:gridCol w:w="' + w + '"/>').join('') + '</w:tblGrid>' + rows + '</w:tbl>';

/** สร้างไฟล์ Word (A4 แนวนอน หัวตารางซ้ำทุกหน้า แถวไม่ขาดครึ่ง) · today = yyyy-mm-dd */
async function build(c, today) {
  const row = (cells, head) => '<w:tr><w:trPr><w:cantSplit/>' + (head ? '<w:tblHeader/>' : '<w:trHeight w:val="480" w:hRule="atLeast"/>') + '</w:trPr>' + cells + '</w:tr>';
  const head = row(COLS.map((k) => cell(k[1], par(run(k[0], { b: 1, z: 18 }), { jc: 'center' }), { fill: 'E8F1F9' })).join(''), true);
  const body = c.items.map((i, x) => row([String(x + 1), i.name, i.brand, i.model, i.qty, i.unit, i.price, i.note, '☐', ''].map((v, k) => cell(COLS[k][1], par(run(v, { b: k === 1 || k === 2, z: k === 8 ? 26 : 20 }), { jc: COLS[k][2] }))).join(''))).join('');
  const L = Math.round(WIDTH * 0.6), R = WIDTH - L;
  const info = table([L, R], false, '<w:tr>' + label('งาน', c.job, L) + label('เลขที่', c.no, R) + '</w:tr><w:tr>' + label('ใช้ในกิจกรรม', c.plan, L) + label('ผู้ต้องการ', c.who, R) + '</w:tr><w:tr>' + label('ร้านค้า', [c.vendor, c.place].filter(Boolean).join(' '), L) + label('โทร', c.phone, R) + '</w:tr>');
  const dots = '......................................';
  const doc = XML + '<w:document ' + NS + '><w:body>' + par(run(TITLE, { b: 1, z: 32 }), { after: 60 }) + info + par('', { after: 60 }) + table(COLS.map((k) => k[1]), true, head + body) +
    par(run('รวม ' + c.items.length + ' รายการ ยอดประมาณการ ', {}) + run(c.total + ' บาท', { b: 1 }) + run('     จ่ายจริง ' + dots + ' บาท', {}), { before: 160, after: 200, jc: 'right', keep: 1 }) +
    par(run('ผู้จัดซื้อ ' + dots + '     วันที่ ' + dots, {}), { jc: 'right', keep: 1 }) +
    '<w:sectPr><w:headerReference w:type="default" r:id="rId1"/><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1000" w:right="720" w:bottom="800" w:left="720" w:header="450" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const tabs = '<w:tabs><w:tab w:val="right" w:pos="' + WIDTH + '"/></w:tabs>';
  const header = XML + '<w:hdr ' + NS + '>' + par(run(NOTICE, { b: 1, c: 'B8261B' }) + '<w:r><w:tab/></w:r>' + run('พิมพ์เมื่อ ' + thDay(today), { z: 18, c: '555555' }), { tabs }) + '</w:hdr>';
  const footer = XML + '<w:ftr ' + NS + '>' + par(run(c.job.slice(0, 90), { z: 18, c: '555555' }) + '<w:r><w:tab/></w:r>' + run('หน้า ', { z: 18 }) + field('PAGE') + run(' จาก ', { z: 18 }) + field('NUMPAGES'), { tabs }) + '</w:ftr>';
  const z = new JSZip(), R0 = 'http://schemas.openxmlformats.org/', rel = (id, t, target) => '<Relationship Id="' + id + '" Type="' + R0 + 'officeDocument/2006/relationships/' + t + '" Target="' + target + '"/>', ct = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  z.file('[Content_Types].xml', XML + '<Types xmlns="' + R0 + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="' + ct + 'document.main+xml"/><Override PartName="/word/header1.xml" ContentType="' + ct + 'header+xml"/><Override PartName="/word/footer1.xml" ContentType="' + ct + 'footer+xml"/></Types>');
  z.file('_rels/.rels', XML + '<Relationships xmlns="' + R0 + 'package/2006/relationships">' + rel('rId1', 'officeDocument', 'word/document.xml') + '</Relationships>');
  z.file('word/_rels/document.xml.rels', XML + '<Relationships xmlns="' + R0 + 'package/2006/relationships">' + rel('rId1', 'header', 'header1.xml') + rel('rId2', 'footer', 'footer1.xml') + '</Relationships>');
  z.file('word/document.xml', doc); z.file('word/header1.xml', header); z.file('word/footer1.xml', footer);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
module.exports = { FOLDER, KEY, TITLE, NOTICE, content, sig, build };
