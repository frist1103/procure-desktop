/**
 * Planning.gs — รับข้อมูลกิจกรรม/โครงการจากงานแผนงาน (รุ่น 0.5.0)
 *
 * เข้าได้ 3 ทาง: ไฟล์ Excel (.xlsx) · Google Sheet (ระบบไปอ่าน) · API (ระบบของแผนงานส่งเข้ากล่องรอตรวจ)
 * ทุกทางใช้ตัวตรวจเดียวกัน (planCheck_) และตัวบันทึกเดียวกัน (planApply_)
 * - 1 แถว = 1 กิจกรรม · จับคู่ด้วย "รหัสกิจกรรม" · จับคู่ช่องด้วยชื่อหัวตาราง ไม่ขึ้นกับลำดับคอลัมน์
 * - ช่องที่ไม่ได้ส่งมา = คงค่าเดิม · ช่องที่ส่งมาแต่ว่าง = ลบค่าเดิม (แสดงให้เห็นก่อนบันทึก)
 * - ไม่ลบกิจกรรมที่ไม่อยู่ในไฟล์ · งานจัดซื้อที่ทำไปแล้วเก็บสำเนาของตัวเอง ข้อมูลที่แก้ทีหลังไม่ย้อนไปเปลี่ยน
 */
var PLAN_STATUS = ['อนุมัติ', 'รออนุมัติ', 'ยกเลิก'];
var PLAN_FUNDS = ['อุดหนุน', 'กิจกรรมพัฒนาผู้เรียน', 'บำรุงการศึกษา', 'ระดมทรัพยากร'];
var PLAN_MAX = { rows: 2000, push: 300, waiting: 2000, bytes: 5 * 1024 * 1024, text: 10000, json: 45000 };
/** f = ชื่อใน API · th = หัวตาราง · col = คอลัมน์ในตาราง Project · t = ชนิด · req = ต้องมี */
var PLAN_FIELDS = [
  { f: 'activity_code', th: 'รหัสกิจกรรม', col: 'project_id', t: 'code', req: 1, alias: ['รหัส', 'project_id'] },
  { f: 'fiscal_year', th: 'ปีงบประมาณ', col: 'fiscal_year', t: 'year', req: 1, alias: ['ปีงบ'] },
  { f: 'project_name', th: 'ชื่อโครงการ', col: 'project_name', t: 'line', req: 1, alias: ['โครงการ'] },
  { f: 'activity_name', th: 'ชื่อกิจกรรม', col: 'activity_name', t: 'line', req: 1, alias: ['กิจกรรม'] },
  { f: 'admin_group', th: 'กลุ่มบริหารที่รับผิดชอบ', col: 'admin_group', t: 'group', req: 1, alias: ['กลุ่มบริหาร'] },
  { f: 'budget_amount', th: 'งบประมาณที่ได้รับ (บาท)', col: 'budget_amount', t: 'money', req: 1, alias: ['งบประมาณ', 'งบประมาณรวม', 'จำนวนเงิน'] },
  { f: 'fund_type', th: 'ประเภทงบประมาณ', col: 'budget_source', t: 'fund', req: 1, alias: ['แหล่งงบประมาณ', 'ประเภทงบ', 'budget_source'] },
  { f: 'status', th: 'สถานะโครงการ', col: 'plan_status', t: 'status', req: 1, alias: ['สถานะ', 'สถานะกิจกรรม'] },
  { f: 'responsible_unit', th: 'หน่วยงานรับผิดชอบ', col: 'responsible_unit', t: 'line', alias: ['หน่วยงานที่รับผิดชอบ', 'หน่วยงาน'] },
  { f: 'owner', th: 'ผู้รับผิดชอบหลัก', col: 'owner_name', t: 'line', alias: ['ผู้รับผิดชอบ', 'owner_name'] },
  { f: 'co_owners', th: 'ผู้รับผิดชอบร่วม', col: 'co_owners', t: 'names', alias: [] },
  { f: 'term', th: 'ภาคเรียน', col: 'term', t: 'term', alias: ['ภาคเรียนที่'] },
  { f: 'purchase_month', th: 'เดือนที่จัดซื้อ', col: 'buy_month', t: 'month', alias: ['buy_month'] },
  { f: 'event_month', th: 'เดือนที่จัดกิจกรรม', col: 'event_month', t: 'month', alias: [] },
  { f: 'rationale', th: 'หลักการและเหตุผล', col: 'rationale', t: 'text', alias: [] },
  { f: 'objectives', th: 'วัตถุประสงค์', col: 'objectives', t: 'text', alias: [] }
];
var PLAN_LINE_FIELDS = [
  { f: 'activity_code', th: 'รหัสกิจกรรม', alias: ['รหัส'] }, { f: 'no', th: 'ลำดับ', alias: ['ที่'] },
  { f: 'item', th: 'รายการหรือหมวด', alias: ['รายการ', 'หมวด'] },
  { f: 'amount', th: 'งบประมาณ (บาท)', alias: ['จำนวนเงิน', 'งบประมาณที่ได้รับ'] }, { f: 'note', th: 'หมายเหตุ', alias: [] }
];
var PLAN_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
var PLAN_MONTHS_SHORT = ['มค', 'กพ', 'มีค', 'เมย', 'พค', 'มิย', 'กค', 'สค', 'กย', 'ตค', 'พย', 'ธค'];

// ------------------------------------------------------------------ อ่านค่าให้เป็นมาตรฐาน (pure)

function planArabic_(s) { return String(s).replace(/[๐-๙]/g, function (c) { return '๐๑๒๓๔๕๖๗๘๙'.indexOf(c); }); }
/** ชื่อหัวตาราง → คีย์เทียบ (ไม่สนช่องว่าง วงเล็บ ดอกจัน ตัวพิมพ์) */
function planKey_(s) {
  return String(s === null || s === undefined ? '' : s).replace(/\([^)]*\)/g, '').replace(/[\s\u200b\ufeff*:：_]+/g, '').replace(/ํา/g, 'ำ').toLowerCase();
}
function planFieldMap_(fields) {
  var m = {};
  fields.forEach(function (d) { [d.f, d.th].concat(d.alias).forEach(function (a) { m[planKey_(a)] = d; }); });
  return m;
}
function planCodeKey_(c) { return String(c || '').toUpperCase(); }
function planBlank_(v) { return v === null || v === undefined || (typeof v === 'string' && !v.replace(/[\s\u200b\ufeff]+/g, '')); }
/** ค่าดิบ 1 ช่อง → { v, err, warn } · ค่าที่เป็นมาตรฐานแล้วส่งเข้ามาซ้ำได้ผลเท่าเดิม */
function planValue_(d, raw) {
  if (planBlank_(raw)) return { v: '' };
  var date = raw && typeof raw === 'object' && raw.y ? raw : null;
  if (!date && typeof raw === 'object') return { v: '', err: 'รูปแบบไม่ถูกต้อง' };
  var s = date ? '' : String(raw).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff]/g, '').trim();
  var one = s.replace(/\s+/g, ' ');
  if (!date && /^[=+@]/.test(s)) return { v: '', err: 'ห้ามขึ้นต้นด้วยเครื่องหมาย ' + s.charAt(0) };
  var be = function (y) { y = Number(y); return y > 1900 && y < 2200 ? y + 543 : y; }; // ค.ศ. → พ.ศ.
  var m, n;
  switch (d.t) {
    case 'code':
      if (date) return { v: '', err: 'โปรแกรมตารางแปลงรหัสเป็นวันที่ ให้ตั้งช่องนี้เป็น "ข้อความ" แล้วพิมพ์รหัสใหม่' };
      one = planArabic_(one).replace(/[‐-―−]/g, '-').replace(/\s*-\s*/g, '-');
      return one.length > 40 ? { v: '', err: 'ยาวเกิน 40 ตัวอักษร' } : { v: one };
    case 'year':
      n = Number(planArabic_(one).replace(/^พ\.?ศ\.?\s*/, ''));
      if (date || !(be(n) >= 2500 && be(n) <= 2700) || n % 1) return { v: '', err: 'ต้องเป็นปี พ.ศ. 4 หลัก เช่น 2570' };
      return { v: be(n), warn: be(n) !== n ? 'แปลงจาก ค.ศ. ' + n : '' };
    case 'money':
      m = planArabic_(one).replace(/,/g, '').replace(/\s*(บาท|฿)\s*$/, '');
      if (date || !/^\d+(\.\d+)?$/.test(m)) return { v: '', err: 'ต้องเป็นตัวเลขที่ไม่ติดลบ' };
      n = round2(Number(m));
      return { v: n, warn: n === 0 ? 'เป็น 0 บาท' : '' };
    case 'status':
      m = { 'อนุมัติแล้ว': 'อนุมัติ', 'รอการอนุมัติ': 'รออนุมัติ', approved: 'อนุมัติ', pending: 'รออนุมัติ', cancelled: 'ยกเลิก' }[one] || one;
      return PLAN_STATUS.indexOf(m) < 0 ? { v: '', err: 'ต้องเป็น ' + PLAN_STATUS.join(' / ') } : { v: m };
    case 'fund':
      if (/ระบุ/.test(one)) return { v: '', err: 'ให้ใส่ชื่อประเภทงบจริงแทนคำว่า "ระบุ"' };
      m = one.replace(/^(เงิน|งบ)\s*/, '');
      return PLAN_FUNDS.indexOf(m) >= 0 ? { v: m } : { v: one, warn: 'ไม่อยู่ใน 4 ประเภทหลัก ระบบเก็บตามที่พิมพ์' };
    case 'term':
      m = date ? [0, date.m, date.y] : planArabic_(one).match(/^(\d)\s*\/\s*(\d{4})$/);
      if (!m || Number(m[1]) < 1 || Number(m[1]) > 3) return { v: '', warn: 'อ่านไม่ได้ ("' + one.substring(0, 20) + '") จะเว้นว่างไว้ ใช้แบบ 2/2569' };
      return { v: Number(m[1]) + '/' + be(m[2]) };
    case 'month':
      m = date ? [0, date.m, date.y] : planArabic_(one).match(/^(\d{1,2})\s*[\/\-]\s*(\d{4})$/);
      if (!m && (m = planArabic_(one).match(/^([ก-๙.\s]+?)\s*(?:พ\.?ศ\.?\s*)?(\d{4})$/))) {
        var nm = m[1].replace(/[.\s]/g, ''), ix = PLAN_MONTHS.indexOf(nm); if (ix < 0) ix = PLAN_MONTHS_SHORT.indexOf(nm);
        m = [0, ix + 1, m[2]];
      }
      if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return { v: '', warn: 'อ่านไม่ได้ ("' + one.substring(0, 20) + '") จะเว้นว่างไว้ ใช้แบบ 02/2570' };
      return { v: ('0' + Number(m[1])).slice(-2) + '/' + be(m[2]) };
    case 'names':
      return { v: s.split(/[;\n,]+/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(String).join('; ') };
    case 'text':
      return s.length > PLAN_MAX.text ? { v: '', err: 'ยาวเกิน ' + PLAN_MAX.text + ' ตัวอักษร' } : { v: s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n') };
    default: // line, group
      return date || one.length > 500 ? { v: '', err: date ? 'ต้องเป็นข้อความ' : 'ยาวเกิน 500 ตัวอักษร' } : { v: one };
  }
}

/** ชื่อคน → คีย์เทียบ: ตัดคำนำหน้าและช่องว่าง */
function planNameKey_(s, keepTitle) {
  s = String(s || '').trim();
  if (!keepTitle) s = s.replace(/^(ว่าที่\s*)?(ร\.?ต\.?ต?\.?|ร\.?ท\.?|ร\.?อ\.?|ร้อยตรี|ร้อยโท|ร้อยเอก|พันตรี)\s*(หญิง)?\s*/, function (x) { return /\.|ร้อย|พันตรี|ว่าที่/.test(x) ? '' : x; })
    .replace(/^(นางสาว|น\.\s*ส\.|นาย|นาง|ดร\.)\s*/, '');
  return s.replace(/[\s.]+/g, '');
}
/** หาคนในทะเบียนบุคลากร → { id, hint } */
function planPeople_(personnel) {
  var by = {}, first = {};
  var add = function (o, k, p) { if (k) (o[k] = o[k] || []).push(p); };
  personnel.forEach(function (p) {
    add(by, planNameKey_(String(p.first_name || '') + String(p.last_name || ''), true) || planNameKey_(p.full_name), p);
    add(first, planNameKey_(p.first_name, true), p);
  });
  return function (name) {
    var hit = by[planNameKey_(name)] || by[planNameKey_(name, true)] || [];
    if (hit.length === 1) return { id: String(hit[0].person_id) };
    if (hit.length) return { id: '', hint: 'ชื่อซ้ำกันในทะเบียนบุคลากร' };
    var f = String(name).trim().split(/\s+/); f = f.slice(0, -1).join(' ') || f[0];
    var near = first[planNameKey_(f)] || [];
    return { id: '', hint: near.length === 1 ? 'ไม่พบในทะเบียนบุคลากร ใกล้เคียงคือ "' + near[0].full_name + '"' : 'ไม่พบในทะเบียนบุคลากร' };
  };
}

// ------------------------------------------------------------------ ตาราง (Excel / Google Sheet) → รายการ

/** sheets = [{ name, rows:[[ค่า…]] }] · ค่าวันที่ = {y,m,d} → { records:[{src, v, lines}], notes } */
function planFromSheets_(sheets) {
  var notes = [], recs = [], lineRows = [], found = false, skipped = 0;
  var maps = [planFieldMap_(PLAN_FIELDS), planFieldMap_(PLAN_LINE_FIELDS)];
  sheets.forEach(function (sh) {
    var head = -1, cols = null, isLine = false;
    for (var r = 0; r < Math.min(sh.rows.length, 20) && head < 0; r++) {
      [1, 0].forEach(function (k) {
        if (head >= 0) return;
        var got = {}, list = (sh.rows[r] || []).map(function (c) { return typeof c === 'string' ? maps[k][planKey_(c)] || null : null; });
        list.forEach(function (d) { if (d) got[d.f] = (got[d.f] || 0) + 1; });
        if (!got.activity_code || (k ? !got.item : !(got.activity_name || got.project_name || got.budget_amount || got.status))) return;
        var dup = Object.keys(got).filter(function (f) { return got[f] > 1; });
        if (dup.length) throw new Error('ชีต "' + sh.name + '" มีหัวตารางซ้ำกัน: ' + dup.map(function (f) { return PLAN_FIELDS.concat(PLAN_LINE_FIELDS).filter(function (d) { return d.f === f; })[0].th; }).join(', '));
        head = r; cols = list; isLine = !!k;
      });
    }
    if (head < 0) return;
    if (!isLine) {
      found = true;
      var extra = sh.rows[head].filter(function (c, i) { return !cols[i] && !planBlank_(c); });
      if (extra.length) notes.push('ชีต "' + sh.name + '": ข้ามคอลัมน์ที่ระบบไม่ใช้ ' + extra.map(function (c) { return '"' + String(c).substring(0, 30) + '"'; }).join(', '));
      var miss = PLAN_FIELDS.filter(function (d) { return d.req && cols.indexOf(d) < 0; }).map(function (d) { return d.th; });
      if (miss.length) notes.push('ชีต "' + sh.name + '": ไม่มีคอลัมน์ ' + miss.join(', ') + ' (ใช้ได้เฉพาะกิจกรรมที่มีในระบบแล้ว)');
    }
    sh.rows.slice(head + 1).forEach(function (row, i) {
      var v = {}, any = false, sample = false;
      cols.forEach(function (d, c) {
        if (!d) return;
        var x = row[c]; v[d.f] = x === undefined || x === null ? '' : x;
        if (!planBlank_(x) && d.f !== 'no') any = true;
        if (typeof x === 'string' && /\(\s*(สมมุติ|สมมติ|ตัวอย่าง)\s*\)/.test(x)) sample = true;
      });
      if (!any) return;
      if (sample) { skipped++; return; }
      (isLine ? lineRows : recs).push({ src: (sheets.length > 1 ? sh.name + ' ' : '') + 'แถว ' + (head + i + 2), v: v });
    });
  });
  if (!found) throw new Error('ไม่พบตารางกิจกรรม ต้องมีแถวหัวตารางที่มี "รหัสกิจกรรม" และ "ชื่อกิจกรรม" ภายใน 20 แถวแรก');
  if (recs.length > PLAN_MAX.rows) throw new Error('มีเกิน ' + PLAN_MAX.rows + ' กิจกรรม ให้แบ่งไฟล์');
  if (skipped) notes.push('ข้ามแถวตัวอย่างที่เขียนว่า (สมมุติ) หรือ (ตัวอย่าง) ' + skipped + ' แถว');
  // งบย่อย: เข้าไปอยู่กับกิจกรรมของตัวเอง
  var by = {}, code = PLAN_FIELDS[0];
  recs.forEach(function (r) { var k = planCodeKey_(planValue_(code, r.v.activity_code).v); if (k) by[k] = r; });
  lineRows.forEach(function (l) {
    var c = planValue_(code, l.v.activity_code).v, r = by[planCodeKey_(c)];
    if (!r) { r = { src: l.src, v: { activity_code: l.v.activity_code } }; recs.push(r); if (c) by[planCodeKey_(c)] = r; }
    (r.lines = r.lines || []).push({ item: l.v.item, amount: l.v.amount, note: l.v.note, src: l.src });
  });
  return { records: recs, notes: notes };
}

/** .xlsx (blob หรือไฟล์ย่อยที่แตกแล้ว) → sheets */
function planReadXlsx_(blob) {
  var files = {};
  try { Utilities.unzip(blob.setContentType('application/zip')).forEach(function (b) { files[b.getName()] = b; }); } catch (e) { files = {}; }
  if (!files['xl/workbook.xml']) throw new Error('เปิดไฟล์นี้ไม่ได้ ต้องเป็นไฟล์ Excel แบบ .xlsx ที่ไม่ใส่รหัสผ่าน (ไฟล์ .xls ให้เปิดแล้วบันทึกเป็น .xlsx)');
  return planParseXlsx_(function (n) { return files[n] ? files[n].getDataAsString('UTF-8') : ''; });
}
function planXml_(s) {
  return String(s).replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(Number(d)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/_x000D_/g, '');
}
function planParseXlsx_(read) {
  var clean = function (n) { return read(n).replace(/<(\/?)[A-Za-z0-9]+:/g, '<$1'); }; // ตัดคำนำหน้า namespace
  var attr = function (tag, a) { var m = tag.match(new RegExp('(?:^|[\\s:])' + a + '="([^"]*)"')); return m ? planXml_(m[1]) : ''; };
  var texts = function (x) { return (x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(function (t) { return planXml_(t.replace(/<[^>]+>/g, '')); }).join(''); };
  var wb = clean('xl/workbook.xml'), rels = {};
  (clean('xl/_rels/workbook.xml.rels').match(/<Relationship\s[^>]*>/g) || []).forEach(function (t) { rels[attr(t, 'Id')] = attr(t, 'Target'); });
  var shared = (clean('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map(texts);
  // รูปแบบช่องที่เป็นวันที่
  var st = clean('xl/styles.xml'), fmt = {};
  (st.match(/<numFmt\s[^>]*>/g) || []).forEach(function (t) { fmt[attr(t, 'numFmtId')] = attr(t, 'formatCode').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); });
  var isDate = ((st.match(/<cellXfs[\s\S]*?<\/cellXfs>/) || [''])[0].match(/<xf[\s>][^>]*>/g) || []).map(function (t) {
    var id = Number(attr(t, 'numFmtId')); return fmt[id] !== undefined ? /[ymdb]/i.test(fmt[id].replace(/general/i, '')) : (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
  });
  var base = /date1904="(1|true)"/.test(wb) ? 24107 : 25569;
  var colNo = function (r) { var n = 0; for (var i = 0; i < r.length; i++) { var c = r.charCodeAt(i) - 64; if (c < 1 || c > 26) break; n = n * 26 + c; } return n - 1; };
  return (wb.match(/<sheet\s[^>]*>/g) || []).filter(function (t) { return !/state="(hidden|veryHidden)"/.test(t); }).map(function (t) {
    var target = rels[attr(t, 'id')] || '', xml = clean(target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target), rows = [], next = 0;
    (xml.match(/<row[\s>][\s\S]*?<\/row>/g) || []).forEach(function (rx) {
      var rn = Number(attr(rx.substring(0, rx.indexOf('>') + 1), 'r')) || next + 1; next = rn;
      if (rn > PLAN_MAX.rows + 50) return;
      var row = [], ci = 0;
      (rx.match(/<c(?:\s[^>]*)?\/>|<c(?:\s[^>]*)?>[\s\S]*?<\/c>/g) || []).forEach(function (cx) {
        var tag = cx.substring(0, cx.indexOf('>') + 1), ref = attr(tag, 'r'), c = ref ? colNo(ref) : ci, ty = attr(tag, 't'); ci = c + 1;
        if (c > 100) return;
        var v = (cx.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/) || [])[1];
        if (ty === 'inlineStr') row[c] = texts(cx);
        else if (v === undefined || ty === 'e') row[c] = '';
        else if (ty === 's') row[c] = shared[Number(v)] || '';
        else if (ty === 'str' || ty === 'b' || ty === 'd') row[c] = planXml_(v);
        else if (isDate[Number(attr(tag, 's') || 0)]) { var dt = new Date((Math.floor(Number(v)) - base) * 86400000); row[c] = { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }; }
        else row[c] = Number(v);
      });
      for (var i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
      while (rows.length < rn - 1) rows.push([]);
      rows[rn - 1] = row;
    });
    return { name: attr(t, 'name'), rows: rows };
  });
}

function planSheetId_(url) { var m = String(url || '').match(/^https:\/\/(?:docs|drive)\.google\.com\/(?:spreadsheets|file)\/(?:u\/\d+\/)?d\/([\w-]{20,})/); return m ? m[1] : ''; }
/** Google Sheet ของแผนงาน (หรือไฟล์ .xlsx ที่อยู่ใน Drive) → sheets */
function planReadSheet_(url) {
  var id = planSheetId_(url);
  if (!id) throw new Error('ยังไม่ได้ตั้งลิงก์ Google Sheet ของแผนงาน (ผู้ดูแลระบบตั้งได้ในหน้านี้)');
  if (id === APP.DB_ID || id === APP.REAL.DB_ID) throw new Error('ลิงก์นี้เป็นฐานข้อมูลของระบบพัสดุเอง');
  var file, ss;
  try { file = DriveApp.getFileById(id); } catch (e) {
    throw new Error('เปิดไฟล์ของแผนงานไม่ได้ ให้เจ้าของไฟล์แชร์แบบ "ผู้มีสิทธิ์อ่าน" ให้ ' + planReader_() + ' แล้วลองใหม่');
  }
  if (file.getMimeType() === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return { name: file.getName(), sheets: planReadXlsx_(file.getBlob()) };
  if (file.getMimeType() !== 'application/vnd.google-apps.spreadsheet') throw new Error('ลิงก์นี้ไม่ใช่ Google Sheet');
  ss = SpreadsheetApp.openById(id);
  var tz = ss.getSpreadsheetTimeZone() || APP.TZ;
  return { name: ss.getName(), sheets: ss.getSheets().filter(function (s) { return !s.isSheetHidden(); }).slice(0, 30).map(function (s) {
    var lr = Math.min(s.getLastRow(), PLAN_MAX.rows + 50), lc = Math.min(s.getLastColumn(), 100);
    return { name: s.getName(), rows: lr && lc ? s.getRange(1, 1, lr, lc).getValues().map(function (r) {
      return r.map(function (v) {
        if (!(v instanceof Date)) return v;
        var p = Utilities.formatDate(v, tz, 'yyyy-MM-dd').split('-'); return { y: Number(p[0]), m: Number(p[1]), d: Number(p[2]) };
      });
    }) : [] };
  }) };
}
/** บัญชีที่เว็บนี้ใช้เปิดไฟล์ (คนที่ deploy) */
function planReader_() { try { return Session.getEffectiveUser().getEmail() || 'บัญชีที่ติดตั้งระบบ'; } catch (e) { return 'บัญชีที่ติดตั้งระบบ'; } }

// ------------------------------------------------------------------ ตัวตรวจ (ใช้ทุกทาง)

/** ยอดที่ใช้ของแต่ละกิจกรรม: ไม่นับงานยกเลิก · ร่างนับด้วย · งานที่ยังไม่มียอดรวมใช้วงเงินที่กรอก */
function planUsed_() {
  var u = {};
  readAll_('Procurement').forEach(function (p) {
    if (!p.project_id || p.status === 'void') return;
    var k = String(p.project_id), a = u[k] || (u[k] = { amount: 0, jobs: 0 });
    a.amount = round2(a.amount + (Number(p.total_amount) || Number(p.budget_amount) || 0)); a.jobs++;
  });
  return u;
}

/** records = [{ src, v:{ชื่อช่อง: ค่า}, lines }] → [{ src, code, name, state, errors, warns, changes, v, lines }] ไม่เขียนอะไร */
function planCheck_(records) {
  prefetch_(['Project', 'ProjectBudget', 'Personnel', 'Department', 'Procurement']);
  var cur = {}, curLines = {}, seen = {}, used = planUsed_(), who = planPeople_(readAll_('Personnel'));
  readAll_('Project').forEach(function (p) { cur[planCodeKey_(p.project_id)] = p; });
  readAll_('ProjectBudget').forEach(function (l) { var k = planCodeKey_(l.project_id); (curLines[k] = curLines[k] || []).push(l); });
  var groups = readAll_('Department').filter(function (d) { return d.dept_type === 'กลุ่มบริหาร'; }).map(function (d) { return String(d.dept_name); });
  var short = function (s) { return String(s).replace(/^(กลุ่ม|ฝ่าย)?(บริหาร)?(งาน)?/, '').replace(/\s/g, ''); };
  var txt = function (v) { return v === null || v === undefined ? '' : String(v); };
  var out = records.map(function (r) {
    var o = { src: txt(r.src), inbox_id: r.inbox_id, code: '', name: '', state: '', errors: [], warns: [], changes: [], v: {}, lines: null, db: {} };
    PLAN_FIELDS.forEach(function (d) {
      if (!r.v || !Object.prototype.hasOwnProperty.call(r.v, d.f)) return;
      var x = planValue_(d, r.v[d.f]);
      if (d.t === 'group' && x.v && groups.indexOf(x.v) < 0) {
        var g = groups.filter(function (n) { return short(n) === short(x.v); });
        if (g.length === 1) x.v = g[0]; else x.warn = 'ไม่ตรงกับกลุ่มบริหารในทะเบียน ("' + x.v + '")';
      }
      if (x.err) o.errors.push(d.th + ': ' + x.err);
      if (x.warn) o.warns.push(d.th + ': ' + x.warn);
      if (!x.err) { o.v[d.f] = x.v; o.db[d.col] = x.v; }
      else o.v[d.f] = null; // แจ้งผิดแล้ว ไม่ต้องแจ้งซ้ำว่าไม่ได้กรอก
    });
    o.code = txt(o.v.activity_code);
    var key = planCodeKey_(o.code), c = o.code ? cur[key] : null;
    if (c) { o.code = o.v.activity_code = o.db.project_id = String(c.project_id); }
    if (key) (seen[key] = seen[key] || []).push(o);
    o.name = txt(o.v.activity_name) || (c ? txt(c.activity_name) : '');
    PLAN_FIELDS.forEach(function (d) {
      if (d.req && o.v[d.f] !== null && (Object.prototype.hasOwnProperty.call(o.v, d.f) ? o.v[d.f] === '' : !c || !txt(c[d.col]))) o.errors.push(d.th + ': ยังไม่ได้กรอก');
    });
    if (o.v.owner) { var w = who(o.v.owner); if (w.hint) o.warns.push('ผู้รับผิดชอบหลัก "' + o.v.owner + '": ' + w.hint); o.db.owner_person_id = w.id; } else if (o.v.owner === '') o.db.owner_person_id = '';
    if (o.v.co_owners !== undefined && o.v.co_owners !== null) {
      o.db.co_owner_ids = o.v.co_owners.split('; ').filter(String).map(function (n) { var w = who(n); if (w.hint) o.warns.push('ผู้รับผิดชอบร่วม "' + n + '": ' + w.hint); return w.id; }).filter(String).join(',');
    }
    // งบย่อย
    if (r.lines) {
      o.lines = [];
      r.lines.slice(0, 200).forEach(function (l, i) {
        var at = 'งบย่อย' + (l.src ? ' ' + l.src : ' รายการที่ ' + (i + 1)), it = planValue_({ t: 'line' }, l.item), am = planValue_({ t: 'money' }, l.amount), nt = planValue_({ t: 'line' }, l.note);
        if (it.err || !it.v) o.errors.push(at + ': ' + (it.err || 'ไม่มีชื่อรายการ'));
        else if (am.err || am.v === '') o.errors.push(at + ': งบประมาณ ' + (am.err || 'ยังไม่ได้กรอก'));
        else o.lines.push({ item: it.v, amount: am.v, note: nt.err ? '' : txt(nt.v) });
      });
    }
    var budget = Number(o.db.budget_amount !== undefined ? o.db.budget_amount : c ? c.budget_amount : 0) || 0, us = c ? used[String(c.project_id)] : null;
    var ls = o.lines || (curLines[key] || []), sum = round2(ls.reduce(function (s, l) { return s + (Number(l.amount) || 0); }, 0));
    if (ls.length && sum > budget) o.warns.push('งบย่อยรวม ' + formatMoney(sum) + ' มากกว่างบกิจกรรม ' + formatMoney(budget));
    if (us && budget < us.amount) o.warns.push('งบน้อยกว่าที่ตั้งซื้อไว้แล้ว ' + formatMoney(us.amount) + ' บาท (' + us.jobs + ' งาน)');
    var stt = o.db.plan_status || (c ? txt(c.plan_status) : '');
    if (us && stt !== 'อนุมัติ') o.warns.push('มีงานจัดซื้อที่ใช้กิจกรรมนี้อยู่แล้ว ' + us.jobs + ' งาน');
    if (c) {
      PLAN_FIELDS.forEach(function (d) {
        if (d.col !== 'project_id' && o.db[d.col] !== undefined && txt(o.db[d.col]) !== txt(c[d.col])) o.changes.push({ label: d.th, from: txt(c[d.col]), to: txt(o.db[d.col]) });
      });
      var sig = function (a) { return a.map(function (l) { return [txt(l.item), Number(l.amount), txt(l.line_note === undefined ? l.note : l.line_note)].join('|'); }).join('\n'); };
      if (o.lines && sig(o.lines) !== sig(curLines[key] || [])) o.changes.push({ label: 'งบย่อย', from: (curLines[key] || []).length + ' รายการ', to: o.lines.length + ' รายการ' });
      // ทะเบียนบุคลากรเพิ่งมีชื่อนี้: ถือว่าเปลี่ยน จะได้ผูกชื่อให้
      ['owner_person_id', 'co_owner_ids'].forEach(function (k) { if (!o.changes.length && o.db[k] !== undefined && txt(o.db[k]) !== txt(c[k])) o.changes.push({ label: 'จับคู่ชื่อกับทะเบียนบุคลากร', from: txt(c[k]), to: txt(o.db[k]) }); });
    }
    o.budget = budget; o.status = stt; o.isNew = !c;
    if (JSON.stringify([o.v, o.lines]).length > PLAN_MAX.json) o.errors.push('ข้อมูลรวมยาวเกินไป ให้ย่อหลักการและเหตุผลหรือวัตถุประสงค์');
    return o;
  });
  Object.keys(seen).forEach(function (k) { if (seen[k].length > 1) seen[k].forEach(function (o) { o.errors.push('รหัสกิจกรรม ' + o.code + ' ซ้ำกัน ' + seen[k].length + ' แถว'); }); });
  out.forEach(function (o) { o.state = o.errors.length ? 'error' : o.isNew ? 'new' : o.changes.length ? 'changed' : 'same'; });
  return out;
}
function planCount_(rows) { var n = { 'new': 0, changed: 0, same: 0, error: 0 }; rows.forEach(function (r) { n[r.state]++; }); return n; }

// ------------------------------------------------------------------ ตัวบันทึก (ใช้ทุกทาง) — เรียกใน withLock_

function planApply_(records, source, by, title) {
  var rows = planCheck_(records), now = nowStamp_(), add = [], addLines = [], bad = [], log = readAll_('ImportLog');
  rows.forEach(function (o) {
    if (o.state === 'error') { bad.push({ src: o.src, code: o.code, errors: o.errors }); return; }
    if (o.state === 'same') return;
    var row = {}; Object.keys(o.db).forEach(function (k) { row[k] = o.db[k]; });
    row.active = o.status === 'อนุมัติ' ? 'TRUE' : 'FALSE'; // เลือกในหน้าจัดซื้อได้เฉพาะที่อนุมัติ (โปรแกรมรุ่นเก่าก็ใช้ช่องนี้)
    row.source = source; row.updated_at = now; row.updated_by = by;
    var ls = o.lines ? o.lines.map(function (l, i) { return { line_no: i + 1, item: l.item, amount: l.amount, line_note: l.note }; }) : null;
    if (o.isNew) {
      add.push(row);
      if (ls) ls.forEach(function (l) { l.project_id = o.code; addLines.push(l); });
    } else {
      updateRow_('Project', readAll_('Project').filter(function (p) { return String(p.project_id) === o.code; })[0]._row, row);
      if (ls) replaceChildRows_('ProjectBudget', 'project_id', o.code, ls);
    }
  });
  appendRows_('Project', add); appendRows_('ProjectBudget', addLines);
  var n = planCount_(rows);
  if (n['new'] + n.changed) {
    appendRows_('ImportLog', [{ run_id: nextCode_(log, 'run_id', 'IMP-', 4), at: now, by_email: by, source: ('แผนงาน ' + source + ': ' + title).substring(0, 200), target: 'Project',
      rows: n['new'] + n.changed, note: JSON.stringify(n) }]);
    bumpDataVersion_();
  }
  return { count: n, rejected: bad };
}

// ------------------------------------------------------------------ คำสั่งของหน้าเว็บและโปรแกรม

var PLAN_WRITE = ['officer', 'head', 'admin'];

function planPreview_(from, title, d) {
  var rows = planCheck_(d.records), codes = {}, years = {};
  rows.forEach(function (o) { codes[planCodeKey_(o.code)] = 1; if (o.v.fiscal_year) years[o.v.fiscal_year] = 1; delete o.db; });
  var notes = d.notes || [];
  if (from !== 'api') {
    var rest = readAll_('Project').filter(function (p) { return years[p.fiscal_year] && !codes[planCodeKey_(p.project_id)]; });
    if (rest.length) notes.push('มีในระบบแต่ไม่อยู่ในไฟล์นี้ ' + rest.length + ' กิจกรรม ระบบคงไว้ตามเดิม: ' + rest.slice(0, 5).map(function (p) { return p.project_id; }).join(', ') + (rest.length > 5 ? ' …' : ''));
  }
  return { from: from, title: title, rows: rows, count: planCount_(rows), notes: notes };
}
/** อัปโหลด Excel → ดูก่อน (ยังไม่บันทึก) */
function apiPlanFile(o) {
  return api_(function () {
    requireRole_(PLAN_WRITE);
    var name = String(o && o.name || '').substring(0, 120), b64 = String(o && o.b64 || '');
    if (!b64 || b64.length > PLAN_MAX.bytes * 4 / 3 + 10) throw new Error('ไม่มีไฟล์ หรือไฟล์ใหญ่เกิน 5 MB');
    return planPreview_('excel', name, planFromSheets_(planReadXlsx_(Utilities.newBlob(Utilities.base64Decode(b64), 'application/zip', 'plan.zip'))));
  });
}
/** ดึงจาก Google Sheet ที่ผู้ดูแลตั้งไว้ → ดูก่อน */
function apiPlanSheet() {
  return api_(function () {
    requireRole_(PLAN_WRITE);
    var s = planReadSheet_(readConfig_().plan_sheet_url);
    return planPreview_('sheet', s.name, planFromSheets_(s.sheets));
  });
}
function apiPlanSetSheet(url) {
  return api_(function () {
    requireRole_(['admin']);
    url = String(url || '').trim();
    if (url && !planSheetId_(url)) throw new Error('ลิงก์ไม่ถูกต้อง ต้องเป็นลิงก์ Google Sheet ที่ขึ้นต้นด้วย https://docs.google.com/spreadsheets/d/');
    var name = url ? planReadSheet_(url).name : ''; // ลองเปิดก่อน ถ้าเปิดไม่ได้จะไม่บันทึก
    return withLock_(function () { writeConfig_('plan_sheet_url', url ? url.replace(/[?#].*$/, '') : '', 'Google Sheet ของงานแผนงาน'); return { url: url, name: name }; });
  });
}
function planWaiting_() { return readAll_('ProjectInbox').filter(function (r) { return r.state === 'waiting'; }); }
function planInboxRecord_(r) { var j = JSON.parse(r.data_json); return { src: 'ส่งมา ' + String(r.at).substring(0, 16), inbox_id: String(r.inbox_id), v: j.v, lines: j.lines || undefined }; }
/** กล่องรอตรวจ (ส่งมาทาง API) → ดูก่อน */
function apiPlanInbox() {
  return api_(function () {
    requireRole_(PLAN_WRITE);
    prefetch_(['ProjectInbox']);
    var w = planWaiting_();
    return planPreview_('api', w.length ? String(w[w.length - 1].client) : '', { records: w.map(planInboxRecord_) });
  });
}
/** บันทึกรายการที่ดูแล้ว: { from, title, records:[{src, v, lines}] } หรือ { from:'api', ids:[] } (ใช้ข้อมูลที่เก็บในกล่อง ไม่ใช้ที่หน้าจอส่งมา) */
function apiPlanApply(o) {
  return api_(function () {
    var me = requireRole_(PLAN_WRITE), from = String(o && o.from || '');
    if (['excel', 'sheet', 'api'].indexOf(from) < 0) throw new Error('ไม่รู้จักที่มาของข้อมูล');
    return withLock_(function () {
      prefetch_(['Project', 'ProjectBudget', 'Personnel', 'Department', 'Procurement', 'ImportLog', 'ProjectInbox']);
      if (from !== 'api') {
        var recs = (o.records || []).slice(0, PLAN_MAX.rows);
        if (!recs.length) throw new Error('ยังไม่ได้เลือกกิจกรรม');
        return planApply_(recs, from, me.email, String(o.title || '').substring(0, 120));
      }
      var ids = (o.ids || []).map(String), box = planWaiting_().filter(function (r) { return ids.indexOf(String(r.inbox_id)) >= 0; });
      if (!box.length) throw new Error('รายการนี้ถูกจัดการไปแล้ว หรือแผนงานส่งฉบับใหม่มาแทน กดดูใหม่อีกครั้ง');
      var res = planApply_(box.map(planInboxRecord_), 'api', me.email, String(box[0].client));
      var badCodes = res.rejected.map(function (x) { return x.code; });
      box.forEach(function (r) { if (badCodes.indexOf(String(r.project_id)) < 0) updateRow_('ProjectInbox', r._row, { state: 'accepted', done_by: me.email, done_at: nowStamp_() }); });
      res.gone = ids.length - box.length;
      return res;
    });
  });
}
function apiPlanReject(ids, reason) {
  return api_(function () {
    var me = requireRole_(PLAN_WRITE);
    ids = (ids || []).map(String);
    return withLock_(function () {
      var box = planWaiting_().filter(function (r) { return ids.indexOf(String(r.inbox_id)) >= 0; });
      box.forEach(function (r) { updateRow_('ProjectInbox', r._row, { state: 'rejected', done_by: me.email, done_at: nowStamp_(), note: String(reason || '').replace(/^[=+@]+/, '').substring(0, 300) }); });
      return { rejected: box.length };
    });
  });
}
/** ทะเบียนกิจกรรมทั้งหมด + ยอดที่ใช้ */
function apiPlanOverview() {
  return api_(function () {
    var me = requireRole_(APP.STAFF_ROLES);
    prefetch_(['Project', 'ProjectBudget', 'Procurement', 'ProjectInbox', 'ImportLog', 'Config']);
    var used = planUsed_(), lines = {};
    readAll_('ProjectBudget').forEach(function (l) { (lines[l.project_id] = lines[l.project_id] || []).push({ item: l.item, amount: l.amount, note: l.line_note }); });
    return {
      rows: readAll_('Project').map(function (p) { var o = procClean_(p), u = used[String(p.project_id)] || { amount: 0, jobs: 0 }; o.used = u.amount; o.jobs = u.jobs; o.lines = lines[p.project_id] || []; return o; }),
      waiting: planWaiting_().length, sheetUrl: readConfig_().plan_sheet_url || '', reader: planReader_(), exportUrl: planExportUrl_(readConfig_().plan_export_id), exportAt: PropertiesService.getScriptProperties().getProperty('PLAN_EXPORT_AT') || '', unlinked: planOutUnlinked_(), canImport: hasRole_(me, PLAN_WRITE), canSet: hasRole_(me, ['admin']),
      logs: readAll_('ImportLog').filter(function (l) { return l.target === 'Project'; }).slice(-5).reverse().map(function (l) { return { at: l.at, by: l.by_email, source: l.source, rows: l.rows }; })
    };
  });
}

/** ประตูที่ 2 (โปรแกรม .exe): action "plan" — เรียกฟังก์ชันเดียวกับเว็บ สิทธิ์ตามบัญชีโปรแกรม */
function planGateway_(req) {
  var fn = { overview: apiPlanOverview, file: apiPlanFile, sheet: apiPlanSheet, inbox: apiPlanInbox, apply: apiPlanApply, reject: apiPlanReject, set_sheet: apiPlanSetSheet, 'export': apiPlanExport }[String(req.op || '')];
  if (!fn) throw gwErr_('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง plan "' + req.op + '"');
  return gwUnwrap_(fn.apply(null, (req.args || []).slice(0, 2)));
}

// ------------------------------------------------------------------ ประตูที่ 3 (API): แผนงานส่งข้อมูลเข้ากล่องรอตรวจ

/**
 * { key, resource:"projects", action:"push"|"check"|"status", rows:[{ activity_code, …, budget_lines:[{item, amount, note}] }], codes:[…] }
 * push = ตรวจแล้วเก็บเข้ากล่อง (ยังไม่เข้าทะเบียนจนกว่างานพัสดุกดรับ) · check = ตรวจอย่างเดียว · status = ดูว่ารหัสที่ส่งไปถึงไหนแล้ว
 */
function planPush_(req, client, log) {
  var act = String(req.action || 'push'), now = nowStamp_();
  if (['push', 'check', 'status'].indexOf(act) < 0) throw gwErr_('BAD_OPTION', 'action ต้องเป็น push, check หรือ status');
  log.action = 'projects:' + act;
  if (act === 'status') {
    prefetch_(['ProjectInbox']);
    var want = (req.codes || []).map(function (c) { return planCodeKey_(planValue_(PLAN_FIELDS[0], c).v); }), last = {};
    readAll_('ProjectInbox').forEach(function (r) { var k = planCodeKey_(r.project_id); if (String(r.client).indexOf(client.client_id + ' ') === 0 && (!want.length || want.indexOf(k) >= 0)) last[k] = r; });
    var st = Object.keys(last).map(function (k) { var r = last[k]; return { activity_code: String(r.project_id), state: r.state, sent_at: r.at, done_at: r.done_at || null, note: r.note || '' }; });
    log.rows = st.length;
    return { resource: 'projects', count: st.length, rows: st };
  }
  if (!Array.isArray(req.rows) || !req.rows.length) throw gwErr_('BAD_ROWS', 'ต้องส่ง rows เป็นรายการกิจกรรมอย่างน้อย 1 รายการ');
  if (req.rows.length > PLAN_MAX.push) throw gwErr_('TOO_MANY', 'ส่งได้ครั้งละไม่เกิน ' + PLAN_MAX.push + ' กิจกรรม ให้แบ่งส่ง');
  var map = planFieldMap_(PLAN_FIELDS), ignored = {};
  var recs = req.rows.map(function (r, i) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw gwErr_('BAD_ROWS', 'rows ลำดับที่ ' + (i + 1) + ' ไม่ใช่วัตถุ JSON');
    var o = { src: String(i + 1), v: {} };
    Object.keys(r).forEach(function (k) {
      if (k === 'budget_lines') { if (!Array.isArray(r[k])) throw gwErr_('BAD_ROWS', 'budget_lines ลำดับที่ ' + (i + 1) + ' ต้องเป็นรายการ'); o.lines = r[k].map(function (l) { l = l || {}; return { item: l.item, amount: l.amount, note: l.note }; }); return; }
      var d = map[planKey_(k)], x = r[k];
      if (!d) { ignored[k.substring(0, 40)] = 1; return; }
      o.v[d.f] = Array.isArray(x) && (d.t === 'names' || d.t === 'text') ? x.join('\n') : x === null || x === undefined ? '' : x;
    });
    return o;
  });
  log.rows = recs.length;
  var work = function () {
    prefetch_(['Project', 'ProjectBudget', 'Personnel', 'Department', 'Procurement', 'ProjectInbox']);
    // รหัสเดียวกันที่ยังรอตรวจ: ฉบับใหม่แทนฉบับเก่า โดยคงช่องที่ครั้งนี้ไม่ได้ส่ง
    var old = {}; planWaiting_().forEach(function (r) { old[planCodeKey_(r.project_id)] = r; });
    recs.forEach(function (o) {
      var w = old[planCodeKey_(planValue_(PLAN_FIELDS[0], o.v.activity_code).v)]; if (!w) return;
      var j = JSON.parse(w.data_json), v = j.v; Object.keys(o.v).forEach(function (k) { v[k] = o.v[k]; }); o.v = v; if (!o.lines && j.lines) o.lines = j.lines;
    });
    var rows = planCheck_(recs), no = {}, json = function (o) { return JSON.stringify({ v: o.v, lines: o.lines || undefined }); };
    // ข้อมูลชุดเดิมที่งานพัสดุเคยไม่รับ: ไม่เอากลับเข้ากล่องอีก (ระบบแผนงานอาจตั้งส่งซ้ำทุกคืน)
    readAll_('ProjectInbox').forEach(function (r) { no[planCodeKey_(r.project_id)] = r.state === 'rejected' ? r.data_json : ''; });
    rows.forEach(function (o) { if ((o.state === 'new' || o.state === 'changed') && no[planCodeKey_(o.code)] === json(o)) { o.state = 'same'; o.warns.push('งานพัสดุเคยไม่รับข้อมูลชุดนี้ แก้ข้อมูลแล้วส่งใหม่'); } });
    var n = planCount_(rows), ready = rows.filter(function (o) { return o.state === 'new' || o.state === 'changed'; });
    var res = { resource: 'projects', action: act, received: rows.length, queued: 0, unchanged: n.same, rejected: n.error, batch_id: null, ignored_fields: Object.keys(ignored),
      rows: rows.map(function (o) { return { row: Number(o.src), activity_code: o.code, result: { 'new': 'new', changed: 'changed', same: 'unchanged', error: 'error' }[o.state], errors: o.errors, warnings: o.warns }; }) };
    if (act === 'check') return res;
    var gone = rows.filter(function (o) { return o.state !== 'error' && old[planCodeKey_(o.code)]; }).map(function (o) { return old[planCodeKey_(o.code)]; });
    if (Object.keys(old).length - gone.length + ready.length > PLAN_MAX.waiting) throw gwErr_('INBOX_FULL', 'กล่องรอตรวจเต็ม ให้งานพัสดุตรวจรายการเดิมก่อน');
    gone.forEach(function (r) { updateRow_('ProjectInbox', r._row, { state: 'replaced', done_at: now }); });
    if (ready.length) {
      var id = Number(nextCode_(readAll_('ProjectInbox'), 'inbox_id', 'B', 6).substring(1));
      res.batch_id = 'B' + ('00000' + id).slice(-6);
      appendRows_('ProjectInbox', ready.map(function (o, i) {
        return { inbox_id: 'B' + ('00000' + (id + i)).slice(-6), batch_id: res.batch_id, at: now, client: client.client_id + ' ' + client.name, project_id: o.code, activity_name: o.name,
          data_json: json(o), state: 'waiting' };
      }));
      res.queued = ready.length;
    }
    return res;
  };
  return act === 'check' ? work() : withLock_(work);
}

/** ติดตั้งรุ่น 0.5.0 (กด Run ครั้งเดียวก่อน Deploy ทำซ้ำได้): สำรองฐานข้อมูล → เพิ่มตาราง/คอลัมน์ ไม่แตะข้อมูลเดิม */
function setupPlanning() {
  envGuard_();
  var log = ['สภาพแวดล้อม: ' + (APP.ENV === 'test' ? 'สนามทดสอบ' : 'ระบบจริง') + ' · รุ่น ' + APP.VERSION];
  weeklyBackup(); log.push('สำรองฐานข้อมูลแล้ว');
  log = log.concat(ensureSchema_());
  bumpDataVersion_();
  Logger.log(log.join('\n'));
  return log;
}
