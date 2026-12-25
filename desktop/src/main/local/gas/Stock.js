/**
 * Stock.gs — บัญชีวัสดุ (รับ จ่าย คงเหลือ) และทะเบียนครุภัณฑ์
 *
 * ใช้ไฟล์เดียวกันทั้งเว็บและโปรแกรมในเครื่อง (เหมือน Items.gs) · ระเบียบกระทรวงการคลังฯ พ.ศ. 2560 ข้อ 203–205 และ 213
 * - ใบรับ (R) ใบเบิก (D) ยอดยกมา (O) ปรับยอด (A) = StockDoc · แต่ละบรรทัด = StockTxn (IN/OUT) · ยอดคงเหลือคำนวณจากบรรทัดเสมอ ไม่เก็บยอดซ้ำ
 * - จ่ายแบบเข้าก่อนออกก่อน: บรรทัด OUT ชี้ไปที่ล็อต IN (src_txn_id) ราคาที่จ่ายจึงเป็นราคาของล็อตนั้น
 * - ลบไม่ได้ มีแต่ "ยกเลิก" พร้อมเหตุผล เลขที่ที่ออกแล้วไม่นำกลับมาใช้
 * - ครุภัณฑ์ 1 แถว = 1 ชิ้น · ทุกการเปลี่ยนแปลงจดใน AssetLog · ค่าเสื่อมราคาคำนวณเมื่อเปิดดู ไม่เก็บลงตาราง
 */
var STOCK_WRITE = ['officer', 'head', 'admin'], STOCK_VOID = ['head', 'admin'];
var STOCK_TYPE = { R: 'ใบรับ', D: 'ใบเบิก', O: 'ยอดยกมา', A: 'ปรับยอด' };
var STOCK_PREFIX = { R: 'ร.', D: 'จ.', A: 'ป.' };
var STOCK_TABLES = ['StockSetting', 'StockDoc', 'StockTxn', 'StockItem', 'Item', 'Category', 'Procurement', 'ProcItem', 'Vendor', 'Personnel', 'Asset', 'AssetKind', 'AssetLog'];
var ASSET_STATUS = { use: 'ใช้งาน', broken: 'ชำรุด', repair: 'ส่งซ่อม', lost: 'สูญหาย', out: 'จำหน่ายแล้ว', void: 'ยกเลิกรายการ' };
/** อายุการใช้งาน (ปี) ตามตารางของ สพฐ. ใช้เป็นค่าเริ่มต้น แก้รายชิ้นได้ */
var ASSET_TYPES = [['ครุภัณฑ์สำนักงาน', 8], ['ครุภัณฑ์คอมพิวเตอร์', 3], ['ครุภัณฑ์การศึกษา', 2], ['ครุภัณฑ์โฆษณาและเผยแพร่', 5], ['ครุภัณฑ์ไฟฟ้าและวิทยุ', 5], ['ครุภัณฑ์งานบ้านงานครัว', 5],
  ['ครุภัณฑ์วิทยาศาสตร์และการแพทย์', 5], ['ครุภัณฑ์ยานพาหนะและขนส่ง', 5], ['ครุภัณฑ์กีฬา', 2], ['ครุภัณฑ์ดนตรี', 3], ['ครุภัณฑ์สนาม', 2], ['ครุภัณฑ์สำรวจ', 8],
  ['ครุภัณฑ์การเกษตร (เครื่องมือ)', 3], ['ครุภัณฑ์การเกษตร (เครื่องจักรกล)', 5], ['ครุภัณฑ์โรงงาน (เครื่องมือ)', 3], ['ครุภัณฑ์โรงงาน (เครื่องจักรกล)', 5], ['ครุภัณฑ์ก่อสร้าง (เครื่องมือ)', 3], ['ครุภัณฑ์ก่อสร้าง (เครื่องจักรกล)', 5], ['เครื่องกำเนิดไฟฟ้า', 20]];
var ASSET_WAYS = ['เฉพาะเจาะจง', 'คัดเลือก', 'ประกาศเชิญชวนทั่วไป', 'รับบริจาค', 'รับโอน', 'อื่น ๆ'];
var ASSET_FUNDS = ['เงินงบประมาณ', 'เงินนอกงบประมาณ', 'เงินบริจาค/เงินช่วยเหลือ', 'อื่น ๆ'];

// ------------------------------------------------------------------ ตัวช่วย
function stockQty_(v, what, zero) {
  var s = toArabicDigits(String(v === undefined || v === null ? '' : v)).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s) || (!zero && !(Number(s) > 0))) throw new Error(what + 'ต้องเป็นตัวเลขที่มากกว่า 0 (ทศนิยมไม่เกิน 3 ตำแหน่ง)');
  return Number(s);
}
function stockMoney_(v, what) {
  var s = toArabicDigits(String(v === undefined || v === null ? '' : v)).replace(/,/g, '').trim();
  if (s === '') return 0;
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(what + 'ต้องเป็นตัวเลข');
  return Number(s);
}
function stockR_(n) { return Math.round((Number(n) + 1e-9) * 1000) / 1000; }
function stockDate_(v, what) {
  var d = String(v || '').substring(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('กรุณาระบุ' + what);
  if (d > todayIso_()) throw new Error(what + 'เป็นวันในอนาคต');
  return d;
}
function thaiShort_(iso) { var p = String(iso).split('-'); return Number(p[2]) + '/' + Number(p[1]) + '/' + (Number(p[0]) + 543); }
function stockText_(v, what, max, must) { return brandText_(v, what, max, must); }
function stockSet_() { var o = {}; readAll_('StockSetting').forEach(function (r) { o[String(r.key)] = String(r.value === null || r.value === undefined ? '' : r.value); }); return o; }
function stockPut_(key, value) {
  var r = readAll_('StockSetting').filter(function (x) { return x.key === key; })[0], p = { key: key, value: String(value), updated_by: currentEmail_(), updated_at: nowStamp_() };
  if (r) updateRow_('StockSetting', r._row, p); else appendRows_('StockSetting', [p]);
}
function stockStart_() {
  var s = stockSet_().start_date;
  if (!s) throw new Error('ยังไม่ได้กำหนดวันเริ่มบัญชี กรุณากำหนดที่หน้าบัญชีวัสดุก่อน');
  return s;
}
function stockLive_() { var o = {}; readAll_('StockDoc').forEach(function (d) { if (d.status !== 'void') o[d.doc_id] = d; }); return o; }
function stockId_(table, field, prefix, digits) {
  var max = 0, rows = readAll_(table);
  for (var i = 0; i < rows.length; i++) { var n = Number(String(rows[i][field]).substring(prefix.length)); if (n > max) max = n; }
  return function () { max++; var s = String(max); while (s.length < digits) s = '0' + s; return prefix + s; };
}
function stockPerson_(id) { return readAll_('Personnel').filter(function (p) { return String(p.person_id) === String(id); })[0] || null; }
function stockVendor_(id) { var v = readAll_('Vendor').filter(function (x) { return String(x.vendor_id) === String(id); })[0]; return v ? v.vendor_name + (v.branch ? ' สาขา ' + v.branch : '') : ''; }

/** เลขที่ถัดไปของใบรับ/ใบเบิก/ปรับยอด ในปีงบประมาณของวันที่เอกสาร: ต่อจากเลขสูงสุดที่ออกแล้ว (รวมที่ยกเลิก) หรือเลขล่าสุดที่กรอกไว้ตอนเริ่มบัญชี */
function stockNextNo_(type, isoDate) {
  var fy = String(fiscalYearBE(isoDate)), max = Number(stockSet_()['last_' + type + '_' + fy] || 0);
  readAll_('StockDoc').forEach(function (d) { if (d.doc_type === type && String(d.fiscal_year) === fy) { var m = String(d.doc_no).match(/(\d+)\//); if (m) max = Math.max(max, Number(m[1])); } });
  return STOCK_PREFIX[type] + ('00' + (max + 1)).slice(-Math.max(3, String(max + 1).length)) + '/' + fy.slice(-2);
}

/** ล็อตรับเข้าทั้งหมดพร้อมจำนวนที่เหลือ { รหัสพัสดุ: [ล็อต เรียงตามวันที่รับ] } */
function stockLots_() {
  var live = stockLive_(), by = {}, out = {};
  readAll_('StockTxn').forEach(function (t) {
    var d = live[t.doc_id]; if (!d || d.origin === 'old' || t.asset === 'Y' || t.direction !== 'IN') return; // รายการเดิมมีไว้ดูย้อนหลัง ไม่นับเป็นยอดคงเหลือ
    var l = { id: t.txn_id, doc: d, date: String(d.doc_date), qty: Number(t.qty), left: Number(t.qty), price: Number(t.unit_price) || 0, amount: Number(t.amount) || 0, worth: Number(t.amount) || 0 };
    by[l.id] = l; (out[t.item_code] || (out[t.item_code] = [])).push(l);
  });
  readAll_('StockTxn').forEach(function (t) {
    if (t.direction !== 'OUT' || !live[t.doc_id]) return; var l = by[t.src_txn_id]; if (l) { l.left = stockR_(l.left - Number(t.qty)); l.worth = round2(l.worth - Number(t.amount)); }
  });
  Object.keys(out).forEach(function (c) { out[c].sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.doc.doc_type === 'O' ? -1 : b.doc.doc_type === 'O' ? 1 : (a.id < b.id ? -1 : 1)); }); });
  return out;
}
/** ตัดล็อตตามจำนวนที่จ่าย (เข้าก่อนออกก่อน เฉพาะล็อตที่รับไม่เกินวันที่จ่าย) → [{ lot, qty, amount }] */
function stockTake_(lots, qty, isoDate, name, unit) {
  var need = qty, out = [], have = 0;
  (lots || []).forEach(function (l) { if (l.left > 0 && l.date <= isoDate) have = stockR_(have + l.left); });
  if (have < qty) {
    var later = (lots || []).filter(function (l) { return l.left > 0 && l.date > isoDate; })[0];
    throw new Error('“' + name + '” มีคงเหลือ ณ วันที่จ่าย ' + have + ' ' + unit + ' แต่ขอเบิก ' + qty + ' ' + unit + (later ? ' (มีของที่รับหลังวันที่จ่าย กรุณาตรวจวันที่)' : ''));
  }
  (lots || []).forEach(function (l) {
    if (need <= 0 || !(l.left > 0) || l.date > isoDate) return;
    var q = Math.min(need, l.left), rest = stockR_(l.left - q), amt = rest === 0 ? l.worth : round2(q * l.price); // จ่ายหมดล็อต: ใช้มูลค่าที่เหลือ ไม่ให้เศษสตางค์ค้าง
    out.push({ lot: l, qty: q, amount: amt }); l.left = rest; l.worth = round2(l.worth - amt); need = stockR_(need - q);
  });
  return out;
}

/** สร้างหัวเอกสาร 1 ใบ คืน { id, no } */
function stockHead_(o) {
  var id = stockId_('StockDoc', 'doc_id', 'S', 6)(), no = o.type === 'O' ? 'ยอดยกมา' : stockNextNo_(o.type, o.date);
  appendRows_('StockDoc', [{ doc_id: id, doc_no: no, doc_type: o.type, doc_date: o.date, fiscal_year: String(fiscalYearBE(o.date)), party_type: o.party_type || '', party_ref: o.party_ref || '', party_name: o.party_name || '',
    dept: o.dept || '', purpose: o.purpose || '', ref_text: o.ref_text || '', proc_id: o.proc_id || '', link_doc_id: o.link || '', status: 'posted', created_by: currentEmail_(), created_at: nowStamp_() }]);
  return { id: id, no: no };
}
function stockLines_(docId, rows) {
  var next = stockId_('StockTxn', 'txn_id', 'T', 7), n = 0;
  appendRows_('StockTxn', rows.map(function (r) { n++; r.txn_id = next(); r.doc_id = docId; r.line_no = n; return r; }));
  return rows;
}
function stockItemMap_() { var o = {}; readAll_('Item').forEach(function (i) { o[String(i.item_code)] = i; }); return o; }
function stockItemOf_(map, code, name) {
  var i = map[String(code || '')];
  if (!i) throw new Error('“' + (name || code || 'รายการที่ไม่มีชื่อ') + '” ยังไม่มีรหัสในทะเบียนพัสดุ กรุณาเพิ่มเข้าทะเบียนก่อนลงบัญชี');
  return i;
}
function stockInLine_(it, qty, price, amount, note, procLine) {
  return { item_code: String(it.item_code), item_name: String(it.item_name), unit: String(it.unit || ''), direction: 'IN', qty: qty, unit_price: price, amount: amount, src_txn_id: '', asset: 'N', proc_line: procLine || '', note: note || '' };
}
/** บรรทัดจ่ายของพัสดุ 1 รายการ (แยกตามล็อต) */
function stockOutLines_(lots, it, qty, isoDate, note) {
  return stockTake_(lots[String(it.item_code)], qty, isoDate, it.item_name, it.unit).map(function (x) {
    return { item_code: String(it.item_code), item_name: String(it.item_name), unit: String(it.unit || ''), direction: 'OUT', qty: x.qty, unit_price: x.lot.price, amount: x.amount, src_txn_id: x.lot.id, asset: 'N', proc_line: '', note: note || '' };
  });
}

// ------------------------------------------------------------------ อ่าน
/** งานจัดซื้อที่ตรวจรับแล้วแต่ยังไม่ลงบัญชี (ตั้งแต่วันเริ่มบัญชี) */
function stockQueue_(start) {
  var done = {}, live = stockLive_(), lines = {};
  Object.keys(live).forEach(function (k) { if (live[k].doc_type === 'R' && live[k].proc_id) done[live[k].proc_id] = 1; });
  readAll_('ProcItem').forEach(function (i) { if (procNonEmpty_(i.description) && String(i.post_to_ledger).toUpperCase() !== 'N') (lines[i.proc_id] || (lines[i.proc_id] = [])).push(i); });
  return readAll_('Procurement').filter(function (p) {
    return (p.status === 'inspected' || p.status === 'issued') && !done[p.proc_id] && lines[p.proc_id] && String(p.inspection_date || '').substring(0, 10) >= start;
  }).map(function (p) {
    var L = lines[p.proc_id];
    return { proc_id: p.proc_id, no: p.proc_no ? p.proc_no + '/' + p.fiscal_year : '', subject: String(p.subject || ''), vendor: stockVendor_(p.vendor_id), date: String(p.inspection_date || '').substring(0, 10), status: p.status,
      count: L.length, assets: L.filter(function (i) { return i.is_asset === 'Y'; }).length, amount: round2(L.reduce(function (s, i) { return s + Number(i.amount || 0); }, 0)) };
  }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}
/** ยอดคงเหลือทุกรายการที่เคยเคลื่อนไหว หรือกำหนดจำนวนอย่างต่ำไว้ */
function stockBalances_() {
  var lots = stockLots_(), items = stockItemMap_(), info = {}, live = stockLive_(), last = {};
  readAll_('StockItem').forEach(function (s) { info[String(s.item_code)] = s; });
  readAll_('StockTxn').forEach(function (t) { var d = live[t.doc_id]; if (d && d.origin !== 'old' && t.asset !== 'Y' && !(last[t.item_code] > d.doc_date)) last[t.item_code] = d.doc_date; });
  var codes = {}; Object.keys(lots).forEach(function (c) { codes[c] = 1; }); Object.keys(info).forEach(function (c) { if (procNonEmpty_(info[c].min_qty)) codes[c] = 1; });
  return Object.keys(codes).map(function (c) {
    var i = items[c] || {}, s = info[c] || {}, L = lots[c] || [], q = 0, v = 0;
    L.forEach(function (l) { q = stockR_(q + l.left); v = round2(v + l.worth); });
    var min = procNonEmpty_(s.min_qty) ? Number(s.min_qty) : '';
    return { item_code: c, item_name: String(i.item_name || c), cat_code: String(i.cat_code || ''), unit: String(i.unit || ''), qty: q, value: v, min_qty: min, max_qty: procNonEmpty_(s.max_qty) ? Number(s.max_qty) : '',
      place: String(s.place || ''), spec_text: String(s.spec_text || ''), last_date: last[c] || '', low: min !== '' && q <= min ? 'Y' : '' };
  }).sort(function (a, b) { return a.item_code < b.item_code ? -1 : 1; });
}
var STOCK_BAL_COLS = ['item_code', 'item_name', 'cat_code', 'unit', 'qty', 'value', 'min_qty', 'max_qty', 'place', 'spec_text', 'last_date', 'low'];

function apiStockAll() {
  return api_(function () {
    var me = requireRole_(APP.STAFF_ROLES), S = stockSet_(), fy = String(fiscalYearBE(todayIso_())), start = S.start_date || '';
    var years = {}; years[fy] = 1; readAll_('StockDoc').forEach(function (d) { years[String(d.fiscal_year)] = 1; });
    return { start: start, suggest: (Number(fy) - 544) + '-10-01', fy: fy, years: Object.keys(years).sort().reverse(), next: { R: stockNextNo_('R', todayIso_()), D: stockNextNo_('D', todayIso_()) },
      balances: compact_(start ? stockBalances_() : [], STOCK_BAL_COLS), queue: start ? stockQueue_(start) : [], history: readAll_('StockDoc').filter(function (d) { return d.origin === 'old' && d.status !== 'void'; }).length, canWrite: hasRole_(me, STOCK_WRITE), canVoid: hasRole_(me, STOCK_VOID) };
  });
}

/** บัญชีวัสดุของพัสดุ 1 รายการใน 1 ปีงบประมาณ (ยกยอดจากปีก่อน) */
/** ดัชนีครั้งเดียว ใช้ซ้ำเมื่อเปิดหลายรายการ */
function stockIndex_() {
  var X = { items: stockItemMap_(), live: stockLive_(), by: {}, info: {}, cats: {}, start: stockSet_().start_date || '' };
  readAll_('StockTxn').forEach(function (t) { var d = X.live[t.doc_id]; if (d && t.asset !== 'Y') (X.by[t.item_code] || (X.by[t.item_code] = [])).push({ t: t, d: d }); });
  readAll_('StockItem').forEach(function (s) { X.info[String(s.item_code)] = s; }); readAll_('Category').forEach(function (c) { X.cats[String(c.cat_code)] = String(c.cat_name || ''); });
  return X;
}
function stockCard_(code, fy, X) {
  X = X || stockIndex_(); var i = X.items[String(code)], s = X.info[String(code)] || {}, old = X.start && Number(fy) < fiscalYearBE(X.start), rows = (X.by[String(code)] || []).filter(function (r) { return (r.d.origin === 'old') === !!old; }); // ปีก่อนเริ่มบัญชี = รายการเดิม · ตั้งแต่ปีที่เริ่ม = บัญชีของโปรแกรม ไม่ยกยอดข้ามกัน
  if (!i) throw new Error('ไม่พบพัสดุรหัส ' + code);
  var rank = { O: 0, R: 1, A: 2, D: 3 };
  rows.sort(function (a, b) { return a.d.doc_date < b.d.doc_date ? -1 : a.d.doc_date > b.d.doc_date ? 1 : (rank[a.d.doc_type] - rank[b.d.doc_type]) || (a.t.txn_id < b.t.txn_id ? -1 : 1); });
  var bal = 0, val = 0, out = [], carry = null, inQ = 0, outQ = 0;
  rows.forEach(function (x) {
    var y = Number(x.d.fiscal_year), q = Number(x.t.qty), a = Number(x.t.amount), sign = x.t.direction === 'IN' ? 1 : -1;
    if (y > Number(fy)) return;
    if (y < Number(fy)) { bal = stockR_(bal + sign * q); val = round2(val + sign * a); return; }
    if (!carry) carry = { qty: bal, value: val };
    bal = stockR_(bal + sign * q); val = round2(val + sign * a);
    if (sign > 0) inQ = stockR_(inQ + q); else outQ = stockR_(outQ + q);
    var p = out[out.length - 1];
    if (sign < 0 && p && p.doc_id === x.d.doc_id && p.out !== '' && p.price === Number(x.t.unit_price)) { p.out = stockR_(p.out + q); p.amount = round2(p.amount + a); p.left = bal; return; }
    out.push({ doc_id: x.d.doc_id, who: x.d.doc_type === 'D' ? stockWho_(x.d) : '', date: x.d.doc_date, party: x.d.doc_type === 'O' ? 'ยอดยกมาเมื่อเริ่มบัญชี' : x.d.party_name || STOCK_TYPE[x.d.doc_type], doc_no: x.d.doc_type === 'O' ? '' : x.d.doc_no, price: Number(x.t.unit_price), 'in': sign > 0 ? q : '', out: sign < 0 ? q : '', left: bal, amount: a, note: String(x.t.note || (x.d.doc_type === 'R' && x.d.proc_id ? '' : x.d.purpose) || '') });
  });
  if (!carry) carry = { qty: bal, value: val };
  return { item: { item_code: String(i.item_code), item_name: String(i.item_name), unit: String(i.unit || ''), cat_code: String(i.cat_code || ''), cat_name: X.cats[String(i.cat_code)] || '' },
    info: { spec_text: String(s.spec_text || ''), place: String(s.place || ''), min_qty: procNonEmpty_(s.min_qty) ? Number(s.min_qty) : '', max_qty: procNonEmpty_(s.max_qty) ? Number(s.max_qty) : '' },
    fy: String(fy), carry: carry, rows: out, sum: { 'in': inQ, out: outQ, left: bal, value: val } };
}
function apiStockCard(code, fy) { return api_(function () { requireRole_(APP.STAFF_ROLES); return stockCard_(code, fy || fiscalYearBE(todayIso_())); }); }

/** ทุกรายการที่มีการเคลื่อนไหวในปีงบประมาณ (cat ว่าง = ทุกหมวด) ใช้พิมพ์เป็นชุด */
function apiStockCards(fy, cat) {
  return api_(function () {
    requireRole_(APP.STAFF_ROLES); var X = stockIndex_();
    return Object.keys(X.by).filter(function (c) { return X.items[c] && (!cat || String(X.items[c].cat_code) === String(cat)) && X.by[c].some(function (r) { return String(r.d.fiscal_year) === String(fy); }); }).sort().map(function (c) { return stockCard_(c, fy, X); });
  });
}

function stockDocOut_(d, sums) {
  var s = sums[d.doc_id] || { n: 0, a: 0 };
  return { doc_id: d.doc_id, doc_no: d.doc_no, type: d.doc_type, type_name: STOCK_TYPE[d.doc_type], date: d.doc_date, fy: String(d.fiscal_year), party: d.party_name, dept: d.dept, purpose: d.purpose, ref_text: d.ref_text, proc_id: d.proc_id, link_doc_id: d.link_doc_id,
    origin: d.origin, status: d.status, void_reason: d.void_reason, by: d.created_by, at: d.created_at, count: s.n, amount: s.a };
}
function stockSums_() {
  var o = {}, seen = {};
  readAll_('StockTxn').forEach(function (t) { var s = o[t.doc_id] || (o[t.doc_id] = { n: 0, a: 0 }), k = t.doc_id + '|' + (t.asset === 'Y' ? 'A' + t.line_no : t.item_code); if (!seen[k]) { seen[k] = 1; s.n++; } s.a = round2(s.a + Number(t.amount || 0)); });
  return o;
}
function apiStockDocs(fy) {
  return api_(function () {
    requireRole_(APP.STAFF_ROLES); var sums = stockSums_();
    return readAll_('StockDoc').filter(function (d) { return !(d.origin === 'old' && d.status === 'void'); }).filter(function (d) { return !fy || String(d.fiscal_year) === String(fy); }).map(function (d) { return stockDocOut_(d, sums); }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.doc_id < b.doc_id ? 1 : -1); });
  });
}
function stockDoc_(id) {
  var d = readAll_('StockDoc').filter(function (x) { return x.doc_id === id; })[0]; if (!d) throw new Error('ไม่พบเอกสารนี้ในบัญชี');
  var o = stockDocOut_(d, stockSums_()), lines = [];
  readAll_('StockTxn').forEach(function (t) {
    if (t.doc_id !== id) return; var p = lines[lines.length - 1], q = Number(t.qty), a = Number(t.amount);
    if (p && p.item_code === String(t.item_code) && t.asset !== 'Y' && p.asset !== 'Y' && p.price === Number(t.unit_price) && p.direction === t.direction) { p.qty = stockR_(p.qty + q); p.amount = round2(p.amount + a); return; }
    lines.push({ item_code: String(t.item_code), name: String(t.item_name), unit: String(t.unit), qty: q, price: Number(t.unit_price), amount: a, asset: t.asset, direction: t.direction, note: String(t.note || '') });
  });
  o.lines = lines; o.party_type = d.party_type; o.party_ref = d.party_ref;
  o.assets = readAll_('Asset').filter(function (a) { return a.doc_id === (d.doc_type === 'D' ? d.link_doc_id : id) && a.doc_id; }).map(function (a) { return { asset_id: a.asset_id, asset_no: a.asset_no, name: a.asset_name }; });
  o.linked = readAll_('StockDoc').filter(function (x) { return x.status !== 'void' && (x.link_doc_id === id || x.doc_id === d.link_doc_id); }).map(function (x) { return { doc_id: x.doc_id, doc_no: x.doc_no, type: x.doc_type }; });
  return o;
}
function apiStockDoc(id) { return api_(function () { requireRole_(APP.STAFF_ROLES); return stockDoc_(id); }); }

// ------------------------------------------------------------------ เริ่มบัญชี ยอดยกมา
/** วันเริ่มบัญชี และเลขล่าสุดของใบรับ/ใบเบิกที่ใช้ไปแล้วในสมุดเดิม · เปลี่ยนวันได้จนกว่าจะมีใบรับหรือใบเบิก */
function apiStockStart(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var d = stockDate_(o.start_date, 'วันเริ่มบัญชี'), cur = stockSet_().start_date || '', live = stockLive_();
      var used = Object.keys(live).map(function (k) { return live[k]; });
      if (cur && cur !== d) {
        if (used.some(function (x) { return x.doc_type !== 'O'; })) throw new Error('มีใบรับหรือใบเบิกในบัญชีแล้ว จึงเปลี่ยนวันเริ่มบัญชีไม่ได้');
        used.forEach(function (x) { updateRow_('StockDoc', x._row, { doc_date: d, fiscal_year: String(fiscalYearBE(d)) }); });
      }
      stockPut_('start_date', d);
      var fy = String(fiscalYearBE(todayIso_()));
      ['R', 'D'].forEach(function (t) { var v = o['last_' + t]; if (v === undefined || v === null || String(v).trim() === '') return; var n = toArabicDigits(String(v)).trim(); if (!/^\d{1,5}$/.test(n)) throw new Error('เลขล่าสุดต้องเป็นตัวเลข'); stockPut_('last_' + t + '_' + fy, Number(n)); });
      return { start: d };
    });
  });
}
/** ยอดยกมา: lines [{ item_code, qty, unit_price }] · จำนวน 0 = เอาออก · รายการที่จ่ายจากยอดยกมาไปแล้วแก้ไม่ได้ */
function apiStockOpening(lines) {
  return api_(function () {
    requireRole_(STOCK_WRITE);
    return withLock_(function () {
      var start = stockStart_(), items = stockItemMap_(), live = stockLive_(), doc = Object.keys(live).map(function (k) { return live[k]; }).filter(function (d) { return d.doc_type === 'O'; })[0], used = {}, add = [], seen = {};
      readAll_('StockTxn').forEach(function (t) { if (t.direction === 'OUT' && live[t.doc_id]) used[t.src_txn_id] = 1; });
      if (!(lines || []).length) throw new Error('ยังไม่มีรายการยอดยกมา');
      if (!doc) { var h = stockHead_({ type: 'O', date: start, party_name: 'ยอดยกมาเมื่อเริ่มบัญชี' }); doc = readAll_('StockDoc').filter(function (d) { return d.doc_id === h.id; })[0]; }
      var mine = {}, table = readAll_('StockTxn'), n = 0;
      table.forEach(function (t) { if (t.doc_id === doc.doc_id) { mine[t.item_code] = t; n = Math.max(n, Number(t.line_no)); } });
      var next = stockId_('StockTxn', 'txn_id', 'T', 7), saved = 0;
      lines.forEach(function (l) {
        var it = stockItemOf_(items, l.item_code, l.name), c = String(it.item_code); if (seen[c]) throw new Error('“' + it.item_name + '” ซ้ำกันในรายการ'); seen[c] = 1;
        var q = stockQty_(l.qty, 'จำนวนของ “' + it.item_name + '” ', true), p = stockMoney_(l.unit_price, 'ราคาต่อหน่วยของ “' + it.item_name + '” '), old = mine[c];
        if (old && used[old.txn_id]) { if (Number(old.qty) === q && Number(old.unit_price) === p) return; throw new Error('“' + it.item_name + '” มีการจ่ายจากยอดยกมาแล้ว จึงแก้ไขไม่ได้ ให้ใช้การปรับยอดแทน'); }
        if (old) { updateRow_('StockTxn', old._row, { qty: q, unit_price: p, amount: round2(q * p), item_name: it.item_name, unit: it.unit }); saved++; return; }
        if (!q) return;
        var r = stockInLine_(it, q, p, round2(q * p), ''); r.txn_id = next(); r.doc_id = doc.doc_id; r.line_no = ++n; add.push(r); saved++;
      });
      if (add.length) appendRows_('StockTxn', add);
      return { saved: saved };
    });
  });
}
function apiStockOpeningGet() {
  return api_(function () {
    requireRole_(APP.STAFF_ROLES); var live = stockLive_(), used = {};
    readAll_('StockTxn').forEach(function (t) { if (t.direction === 'OUT' && live[t.doc_id]) used[t.src_txn_id] = 1; });
    return readAll_('StockTxn').filter(function (t) { var d = live[t.doc_id]; return d && d.doc_type === 'O' && Number(t.qty) > 0; }).map(function (t) { return { item_code: String(t.item_code), name: t.item_name, unit: t.unit, qty: Number(t.qty), unit_price: Number(t.unit_price), locked: !!used[t.txn_id] }; });
  });
}

// ------------------------------------------------------------------ ลงบัญชีจากงานจัดซื้อที่ตรวจรับแล้ว
/** ข้อเสนอการลงบัญชีของงาน (หน้าจอเปิดมาแล้วตรวจอย่างเดียว ส่วนใหญ่ไม่ต้องกรอก) */
function apiStockJob(procId) {
  return api_(function () {
    requireRole_(APP.STAFF_ROLES); var start = stockStart_(), items = stockItemMap_(), d = procLoad_(procId), p = d.proc, names = {}, cats = {};
    readAll_('Category').forEach(function (c) { cats[String(c.cat_code)] = String(c.cat_name); });
    readAll_('Item').forEach(function (i) { if (!itemOff_(i)) names[procItemKey_(i.item_name)] = i; });
    var date = String(p.inspection_date || '').substring(0, 10), issue = String(p.issue_date || '').substring(0, 10) || date, who = stockPerson_(p.requester_id);
    return { proc_id: p.proc_id, no: p.proc_no ? p.proc_no + '/' + p.fiscal_year : '', subject: p.subject, vendor: stockVendor_(p.vendor_id), date: date, before: date < start,
      next: { R: stockNextNo_('R', date), D: stockNextNo_('D', issue) }, done: readAll_('StockDoc').filter(function (x) { return x.proc_id === procId && x.status !== 'void'; }).map(function (x) { return { doc_id: x.doc_id, doc_no: x.doc_no, type: x.doc_type }; }),
      issue: { on: p.status === 'issued' || !!who, date: issue < date ? date : issue, person_id: who ? who.person_id : '', person: who ? who.full_name : '', dept: String(p.dept || p.responsible_unit || ''), purpose: String(p.activity_name || p.project_name || p.subject || '') },
      lines: d.items.filter(function (i) { return procNonEmpty_(i.description); }).map(function (i) {
        var it = items[String(i.item_code || '')] || names[procItemKey_(i.description)] || null, asset = i.is_asset === 'Y', kind = asset ? assetGuess_(i, it, cats) : null;
        return { line_no: Number(i.line_no), name: String(i.description), qty: Number(i.qty), unit: String(i.unit || ''), unit_price: Number(i.unit_price), amount: Number(i.amount), dest: String(i.post_to_ledger).toUpperCase() === 'N' ? 'none' : asset ? 'asset' : 'stock',
          item_code: it ? String(it.item_code) : '', item_name: it ? String(it.item_name) : '', item_unit: it ? String(it.unit || '') : '', brand: String(i.brand || ''), model: String(i.model || ''), kind: kind };
      }) };
  });
}
/**
 * ลงบัญชีงาน: o = { proc_id, date, lines: [{ line_no, dest: stock|asset|none, item_code, qty (หน่วยของบัญชี), kind_name, type_name, life, first_no, place, brand, model, serials:[] }],
 *   issue: { on, date, person_id, dept, purpose } }
 * ได้ใบรับ ร. (และใบเบิก จ. เมื่อจ่ายให้ผู้เบิกทันที) ครุภัณฑ์เข้าทะเบียนรายชิ้น และเลขที่กลับไปอยู่ในงาน (ลงใบเบิกพัสดุ F12)
 */
function apiStockPostJob(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var start = stockStart_(), d = procLoad_(o.proc_id), p = d.proc, live = stockLive_(), items = stockItemMap_(), src = {};
      if (p.status !== 'inspected' && p.status !== 'issued') throw new Error('งานนี้ยังไม่ได้ยืนยันตรวจรับ');
      Object.keys(live).forEach(function (k) { if (live[k].proc_id === p.proc_id && live[k].doc_type === 'R') throw new Error('งานนี้ลงบัญชีแล้ว เลขที่ ' + live[k].doc_no); });
      var date = stockDate_(o.date || p.inspection_date, 'วันที่รับ'); if (date < start) throw new Error('วันที่รับก่อนวันเริ่มบัญชี');
      d.items.forEach(function (i) { src[Number(i.line_no)] = i; });
      var rows = [], units = [], I = o.issue || {}, outs = [];
      (o.lines || []).forEach(function (l) {
        var i = src[Number(l.line_no)]; if (!i || l.dest === 'none') return;
        if (l.dest === 'asset') {
          var q = Number(i.qty); if (!(q >= 1) || q % 1) throw new Error('“' + i.description + '” เป็นครุภัณฑ์ จำนวนต้องเป็นจำนวนเต็ม');
          units.push({ l: l, i: i, q: q });
          rows.push({ item_code: String(i.item_code || ''), item_name: String(i.description), unit: String(i.unit || ''), direction: 'IN', qty: q, unit_price: Number(i.unit_price), amount: Number(i.amount), src_txn_id: '', asset: 'Y', proc_line: Number(i.line_no), note: '' });
          return;
        }
        var it = stockItemOf_(items, l.item_code || i.item_code, i.description), qty = stockQty_(l.qty === undefined || l.qty === '' ? i.qty : l.qty, 'จำนวนของ “' + i.description + '” '), amt = Number(i.amount);
        if (procItemKey_(it.unit) !== procItemKey_(i.unit) && (l.qty === undefined || l.qty === '')) throw new Error('“' + i.description + '” ซื้อเป็น' + i.unit + ' แต่บัญชีนับเป็น' + it.unit + ' กรุณาระบุจำนวนเป็น' + it.unit);
        rows.push(stockInLine_(it, qty, Math.round(amt / qty * 10000) / 10000, amt, procItemKey_(it.unit) !== procItemKey_(i.unit) ? 'รับ ' + i.qty + ' ' + i.unit : '', Number(i.line_no)));
        outs.push({ it: it, qty: qty });
      });
      if (!rows.length) throw new Error('ไม่มีรายการที่ต้องลงบัญชี');
      var who = null, idate = '';
      if (I.on) { who = stockPerson_(I.person_id); if (!who) throw new Error('กรุณาเลือกผู้เบิก'); idate = stockDate_(I.date, 'วันที่เบิก'); if (idate < date) throw new Error('วันที่เบิกก่อนวันที่รับ'); }
      var ref = p.proc_no ? 'ใบสั่งซื้อ ' + p.proc_no + '/' + p.fiscal_year : String(p.proc_id);
      var R = stockHead_({ type: 'R', date: date, party_type: 'vendor', party_ref: p.vendor_id, party_name: stockVendor_(p.vendor_id), ref_text: ref, purpose: String(p.subject || ''), proc_id: p.proc_id });
      stockLines_(R.id, rows);
      var made = []; units.forEach(function (u) { made = made.concat(assetMake_(u.l, u.i, u.q, { date: date, doc: R, ref: ref, proc: p, who: who, dept: I.on ? I.dept : '' })); });
      var D = null;
      if (I.on) {
        D = stockHead_({ type: 'D', date: idate, party_type: 'person', party_ref: who.person_id, party_name: who.full_name, dept: stockText_(I.dept, 'กลุ่มงาน', 200), purpose: stockText_(I.purpose, 'ใช้ในงาน', 300), ref_text: ref, proc_id: p.proc_id, link: R.id });
        var lots = stockLots_(), L = []; outs.forEach(function (x) { L = L.concat(stockOutLines_(lots, x.it, x.qty, idate, '')); });
        rows.forEach(function (r) { if (r.asset === 'Y') L.push({ item_code: r.item_code, item_name: r.item_name, unit: r.unit, direction: 'OUT', qty: r.qty, unit_price: r.unit_price, amount: r.amount, src_txn_id: r.txn_id, asset: 'Y', proc_line: r.proc_line, note: '' }); });
        stockLines_(D.id, L);
      }
      var row = readAll_('Procurement').filter(function (x) { return x.proc_id === p.proc_id; })[0], patch = { receive_doc_no: R.no, updated_by: currentEmail_(), updated_at: nowStamp_(), rev: Number(row.rev || 0) + 1 };
      if (D) patch.issue_doc_no = D.no;
      updateRow_('Procurement', row._row, patch);
      procLog_(p.proc_id, 'ลงบัญชีพัสดุ', p.status, p.status, 'ใบรับ ' + R.no + (D ? ' ใบเบิก ' + D.no : '') + (made.length ? ' ครุภัณฑ์ ' + made.length + ' ชิ้น' : ''));
      return { receive: R, issue: D, assets: made };
    });
  });
}

// ------------------------------------------------------------------ รับเข้า เบิกจ่าย ปรับยอด ยกเลิก
/** รับเข้าที่ไม่ได้มาจากงานจัดซื้อ เช่น บริจาค รับโอน */
function apiStockReceive(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var date = stockDate_(o.date, 'วันที่รับ'), items = stockItemMap_(); if (date < stockStart_()) throw new Error('วันที่รับก่อนวันเริ่มบัญชี');
      var from = stockText_(o.party_name, 'รับจาก', 200, true), rows = (o.lines || []).map(function (l) { var it = stockItemOf_(items, l.item_code, l.name), q = stockQty_(l.qty, 'จำนวนของ “' + it.item_name + '” '), p = stockMoney_(l.unit_price, 'ราคาต่อหน่วยของ “' + it.item_name + '” '); return stockInLine_(it, q, p, round2(q * p), ''); });
      if (!rows.length) throw new Error('ยังไม่ได้เลือกพัสดุ');
      var h = stockHead_({ type: 'R', date: date, party_type: o.party_ref ? 'vendor' : 'other', party_ref: o.party_ref, party_name: from, ref_text: stockText_(o.ref_text, 'เอกสารอ้างอิง', 200), purpose: stockText_(o.purpose, 'หมายเหตุ', 300) });
      stockLines_(h.id, rows); return h;
    });
  });
}
function apiStockIssue(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var date = stockDate_(o.date, 'วันที่เบิก'), who = stockPerson_(o.person_id), items = stockItemMap_(), lots = stockLots_(), rows = [], seen = {}; stockStart_();
      if (!who) throw new Error('กรุณาเลือกผู้เบิก');
      (o.lines || []).forEach(function (l) { var it = stockItemOf_(items, l.item_code, l.name); if (seen[it.item_code]) throw new Error('“' + it.item_name + '” ซ้ำกันในใบเบิก'); seen[it.item_code] = 1; rows = rows.concat(stockOutLines_(lots, it, stockQty_(l.qty, 'จำนวนของ “' + it.item_name + '” '), date, stockText_(l.note, 'หมายเหตุ', 200))); });
      if (!rows.length) throw new Error('ยังไม่ได้เลือกพัสดุ');
      var h = stockHead_({ type: 'D', date: date, party_type: 'person', party_ref: who.person_id, party_name: who.full_name, dept: stockText_(o.dept, 'กลุ่มงาน', 200), purpose: stockText_(o.purpose, 'ใช้ในงาน', 300) });
      stockLines_(h.id, rows); return h;
    });
  });
}
/** ปรับยอดหลังตรวจนับ: lines [{ item_code, count }] = จำนวนที่นับได้จริง · ส่วนต่างลงเป็นรับหรือจ่ายในใบปรับยอดใบเดียว */
function apiStockAdjust(o) {
  return api_(function () {
    requireRole_(STOCK_VOID); o = o || {};
    return withLock_(function () {
      var date = stockDate_(o.date, 'วันที่ตรวจนับ'), why = stockText_(o.reason, 'เหตุผลที่ปรับยอด', 300, true), items = stockItemMap_(), lots = stockLots_(), rows = []; if (date < stockStart_()) throw new Error('วันที่ตรวจนับก่อนวันเริ่มบัญชี');
      (o.lines || []).forEach(function (l) {
        var it = stockItemOf_(items, l.item_code), n = stockQty_(l.count, 'จำนวนที่นับได้ของ “' + it.item_name + '” ', true), L = lots[String(it.item_code)] || [], have = stockR_(L.reduce(function (s, x) { return s + x.left; }, 0)), diff = stockR_(n - have);
        if (diff > 0) { var p = L.length ? L[L.length - 1].price : 0; rows.push(stockInLine_(it, diff, p, round2(diff * p), 'นับได้ ' + n + ' ในบัญชี ' + have)); }
        if (diff < 0) rows = rows.concat(stockOutLines_(lots, it, -diff, date, 'นับได้ ' + n + ' ในบัญชี ' + have));
      });
      if (!rows.length) throw new Error('จำนวนที่นับได้ตรงกับบัญชีทุกรายการ ไม่ต้องปรับยอด');
      var h = stockHead_({ type: 'A', date: date, party_name: 'ปรับยอดจากการตรวจนับ', purpose: why });
      stockLines_(h.id, rows); return h;
    });
  });
}
/** ยกเลิกเอกสาร: ใบรับที่จ่ายของออกไปแล้วต้องยกเลิกใบเบิกก่อน · ใบรับที่มีครุภัณฑ์: รายการในทะเบียนถูกยกเลิกตาม (ถ้ายังไม่เคยโอนหรือซ่อม) */
function apiStockVoid(id, reason) {
  return api_(function () {
    requireRole_(STOCK_VOID); var why = stockText_(reason, 'เหตุผลที่ยกเลิก', 300, true);
    return withLock_(function () {
      var live = stockLive_(), d = live[id]; if (!d) throw new Error('ไม่พบเอกสารนี้ หรือยกเลิกไปแล้ว');
      if (d.doc_type === 'O') throw new Error('ยอดยกมาแก้ไขได้ที่หน้ายอดยกมา');
      var mine = {}, block = {};
      readAll_('StockTxn').forEach(function (t) { if (t.doc_id === id) mine[t.txn_id] = 1; });
      readAll_('StockTxn').forEach(function (t) { if (t.direction === 'OUT' && mine[t.src_txn_id] && live[t.doc_id] && t.doc_id !== id) block[live[t.doc_id].doc_no] = 1; });
      if (Object.keys(block).length) throw new Error('มีการจ่ายพัสดุจากใบนี้แล้ว กรุณายกเลิก ' + Object.keys(block).slice(0, 5).join(', ') + ' ก่อน');
      var now = nowStamp_(), me = currentEmail_();
      if (d.doc_type === 'R') {
        var as = readAll_('Asset').filter(function (a) { return a.doc_id === id && a.status !== 'void'; }), log = readAll_('AssetLog');
        var busy = as.filter(function (a) { return a.status !== 'use' || log.some(function (l) { return l.asset_id === a.asset_id && l.action !== 'รับเข้า' && l.action !== 'แก้ไข'; }); })[0];
        if (busy) throw new Error('ครุภัณฑ์ ' + busy.asset_no + ' มีประวัติโอนหรือซ่อมแล้ว จึงยกเลิกใบรับนี้ไม่ได้');
        as.forEach(function (a) { updateRow_('Asset', a._row, { status: 'void', updated_by: me, updated_at: now }); assetLog_(a.asset_id, 'ยกเลิกรายการ', todayIso_(), '', '', '', d.doc_no, why); });
      }
      updateRow_('StockDoc', d._row, { status: 'void', void_reason: why, void_by: me, void_at: now });
      if (d.proc_id) {
        var p = readAll_('Procurement').filter(function (x) { return x.proc_id === d.proc_id; })[0], f = d.doc_type === 'R' ? 'receive_doc_no' : 'issue_doc_no', patch = { updated_by: me, updated_at: now, rev: Number((p || {}).rev || 0) + 1 };
        if (p) { if (p[f] === d.doc_no) patch[f] = ''; updateRow_('Procurement', p._row, patch); procLog_(p.proc_id, 'ยกเลิก' + STOCK_TYPE[d.doc_type], p.status, p.status, d.doc_no + ' ' + why); }
      }
      return { doc_id: id };
    });
  });
}
/** งานที่ลงบัญชีแล้ว ยกเลิกไม่ได้จนกว่าจะยกเลิกใบรับ/ใบเบิกก่อน (เรียกก่อน apiProcVoid) */
function stockGuardVoid_(procId) {
  var n = []; readAll_('StockDoc').forEach(function (d) { if (d.proc_id === procId && d.status !== 'void') n.push(d.doc_no); });
  if (n.length) throw new Error('งานนี้ลงบัญชีพัสดุแล้ว (' + n.join(', ') + ') กรุณายกเลิกที่หน้าบัญชีวัสดุก่อน จึงยกเลิกงานได้');
}
/** ข้อมูลหัวบัญชีวัสดุ: ขนาดหรือลักษณะ ที่เก็บ จำนวนอย่างสูง/ต่ำ */
function apiStockItemSave(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var it = stockItemOf_(stockItemMap_(), o.item_code), n = function (k, w) { return procNonEmpty_(o[k]) ? stockQty_(o[k], w, true) : ''; };
      var r = { item_code: String(it.item_code), spec_text: stockText_(o.spec_text, 'ขนาดหรือลักษณะ', 200), place: stockText_(o.place, 'ที่เก็บ', 120), min_qty: n('min_qty', 'จำนวนอย่างต่ำ'), max_qty: n('max_qty', 'จำนวนอย่างสูง'), updated_by: currentEmail_(), updated_at: nowStamp_() };
      if (r.min_qty !== '' && r.max_qty !== '' && r.max_qty < r.min_qty) throw new Error('จำนวนอย่างสูงต้องไม่น้อยกว่าจำนวนอย่างต่ำ');
      upsert_('StockItem', 'item_code', r); return r;
    });
  });
}

// ------------------------------------------------------------------ ทะเบียนครุภัณฑ์
function assetLife_(type) { var t = ASSET_TYPES.filter(function (x) { return x[0] === type; })[0]; return t ? t[1] : ''; }
/** เดาประเภทและชื่อครุภัณฑ์จากหมวดของพัสดุ (คนลงบัญชีแก้ได้) */
function assetGuess_(i, it, cats) {
  var k = readAll_('AssetKind').filter(function (x) { return procItemKey_(x.kind_name) === procItemKey_(it ? it.item_name : i.description); })[0]; if (k) return { kind_name: k.kind_name, type_name: k.type_name, life: Number(k.life_years) || assetLife_(k.type_name) };
  var c = it ? cats[String(it.cat_code)] || '' : '', t = ASSET_TYPES.filter(function (x) { return x[0] === c; })[0];
  return { kind_name: String(it ? it.item_name : i.description), type_name: t ? t[0] : '', life: t ? t[1] : '' };
}
/** เลขครุภัณฑ์ของโรงเรียน ห.ศ.<ลำดับของชื่อครุภัณฑ์นั้น>/<ปีงบประมาณ 2 หลัก> ลำดับต่อเนื่องข้ามปี แยกตามชื่อครุภัณฑ์ */
function assetNo_(n, isoDate) { return 'ห.ศ.' + n + '/' + String(fiscalYearBE(isoDate)).slice(-2); }
function assetSeq_(no) { var m = String(no || '').match(/(\d+)\s*\/\s*\d+\s*$/); return m ? Number(m[1]) : 0; }
function assetLast_(kind) {
  var key = procItemKey_(kind), max = 0;
  readAll_('AssetKind').forEach(function (k) { if (procItemKey_(k.kind_name) === key) max = Math.max(max, Number(k.last_no) || 0); });
  readAll_('Asset').forEach(function (a) { if (procItemKey_(a.kind_name) === key) max = Math.max(max, assetSeq_(a.asset_no)); });
  return max;
}
function assetKind_(name, type, life) {
  var k = readAll_('AssetKind').filter(function (x) { return procItemKey_(x.kind_name) === procItemKey_(name); })[0], p = { type_name: type, life_years: life, updated_by: currentEmail_(), updated_at: nowStamp_() };
  if (k) { if (k.type_name !== type || Number(k.life_years) !== Number(life)) updateRow_('AssetKind', k._row, p); return k.kind_name; }
  p.kind_id = stockId_('AssetKind', 'kind_id', 'K', 4)(); p.kind_name = name; p.last_no = 0; appendRows_('AssetKind', [p]); return name;
}
function assetLog_(id, action, date, from, to, cost, ref, note) {
  appendRows_('AssetLog', [{ log_id: stockId_('AssetLog', 'log_id', 'AL', 7)(), asset_id: id, at: nowStamp_(), by: currentEmail_(), action: action, action_date: date, from_text: from || '', to_text: to || '', cost: cost === undefined ? '' : cost, doc_ref: ref || '', note: note || '' }]);
}
function assetHold_(a) { return [a.holder_name, a.dept, a.place].filter(procNonEmpty_).join(' · '); }
/** ตรวจข้อมูลกลางของครุภัณฑ์ที่กรอก */
function assetCore_(l, name) {
  var type = String(l.type_name || ''), life = procNonEmpty_(l.life) ? stockQty_(l.life, 'อายุการใช้งาน') : assetLife_(type);
  if (!assetLife_(type)) throw new Error('กรุณาเลือกประเภทครุภัณฑ์ของ “' + name + '”');
  return { kind_name: stockText_(l.kind_name || name, 'ชื่อครุภัณฑ์', 200, true).replace(/\s+/g, ' '), type_name: type, life_years: life, brand: stockText_(l.brand, 'ยี่ห้อ', 120), model: stockText_(l.model, 'รุ่น', 120), feature: stockText_(l.feature, 'ลักษณะ', 500) };
}
function assetMake_(l, i, q, x) {
  var c = assetCore_(l, i.description), next = stockId_('Asset', 'asset_id', 'AS', 6), out = [], sn = l.serials || [], first = procNonEmpty_(l.first_no) ? stockQty_(l.first_no, 'เลขเริ่มต้น') : assetLast_(c.kind_name) + 1, taken = {};
  if (q > 500) throw new Error('ครุภัณฑ์ลงทะเบียนได้ครั้งละไม่เกิน 500 ชิ้น');
  c.kind_name = assetKind_(c.kind_name, c.type_name, c.life_years);
  readAll_('Asset').forEach(function (a) { if (a.status !== 'void' && procItemKey_(a.kind_name) === procItemKey_(c.kind_name)) taken[a.asset_no] = 1; });
  for (var n = 0; n < q; n++) {
    var no = assetNo_(first + n, x.date); if (taken[no]) throw new Error('เลขครุภัณฑ์ ' + no + ' ของ “' + c.kind_name + '” มีในทะเบียนแล้ว');
    var P = x.proc || {}, a = { asset_id: next(), asset_no: no, item_code: String(i.item_code || ''), asset_name: String(i.description), kind_name: c.kind_name, type_name: c.type_name, brand: c.brand || String(i.brand || ''), model: c.model || String(i.model || ''), serial_no: stockText_(sn[n], 'หมายเลขเครื่อง', 120), feature: c.feature, unit: String(i.unit || ''),
      acquire_date: x.date, way: x.way || (P.proc_id ? String(P.method || 'เฉพาะเจาะจง') : ''), fund: x.fund || (/นอก/.test(String(P.budget_type)) ? 'เงินนอกงบประมาณ' : P.budget_type ? 'เงินงบประมาณ' : ''), price: Number(i.unit_price) || 0, life_years: c.life_years, vendor_name: x.vendor || (P.vendor_id ? stockVendor_(P.vendor_id) : ''), proc_id: P.proc_id || '', doc_id: x.doc ? x.doc.id : '', doc_no: x.doc ? x.doc.no : x.doc_no || '', ref_text: x.ref || '',
      place: stockText_(l.place, 'สถานที่ตั้ง', 200), holder_id: x.who ? x.who.person_id : '', holder_name: x.who ? x.who.full_name : x.holder || '', dept: stockText_(x.dept, 'หน่วยงาน', 200), status: 'use', status_date: x.date, warranty_until: '', note: '', created_by: currentEmail_(), created_at: nowStamp_(), updated_by: currentEmail_(), updated_at: nowStamp_() };
    appendRows_('Asset', [a]); assetLog_(a.asset_id, 'รับเข้า', x.date, '', assetHold_(a), '', a.doc_no, x.ref || ''); out.push({ asset_id: a.asset_id, asset_no: no, name: a.asset_name });
  }
  return out;
}
/** มูลค่าขั้นต่ำที่คิดค่าเสื่อมราคา ตามปีงบประมาณที่ได้มา (ต่ำกว่านี้ลงทะเบียนอย่างเดียว) */
function assetFloor_(isoDate) { var fy = isoDate ? fiscalYearBE(isoDate) : 0; return fy >= 2563 ? 10000 : fy >= 2546 ? 5000 : fy >= 2540 ? 30000 : Infinity; }
/** จำนวนเดือนที่คิดค่าเสื่อมถึงสิ้นเดือนของ asOf: ได้มาวันที่ 1–15 นับเดือนนั้น วันที่ 16 เป็นต้นไปเริ่มเดือนถัดไป */
function assetMonths_(isoDate, asOf) {
  var y = Number(isoDate.substring(0, 4)), m = Number(isoDate.substring(5, 7)), d = Number(isoDate.substring(8, 10)); if (d > 15) m++;
  return Math.max(0, (Number(asOf.substring(0, 4)) - y) * 12 + Number(asOf.substring(5, 7)) - m + 1);
}
function assetWorth_(a, asOf) {
  var price = Number(a.price) || 0, life = Number(a.life_years) || 0, d = String(a.acquire_date || '').substring(0, 10);
  if (!d || !life || price < assetFloor_(d)) return { dep: false, acc: 0, net: price };
  var acc = round2(Math.min(price - 1, price / life * assetMonths_(d, asOf) / 12)); // ครบอายุแล้วยังใช้งาน คงมูลค่าไว้ 1 บาท
  return { dep: true, acc: acc, net: round2(price - acc) };
}
/** ตารางค่าเสื่อมราคารายปีงบประมาณ ถึงปีงบประมาณ fy (คิด ณ 30 กันยายน) */
function assetTable_(a, fy) {
  var d = String(a.acquire_date || '').substring(0, 10), out = []; if (!d || !assetWorth_(a, d).dep) return out;
  for (var y = fiscalYearBE(d), prev = 0; y <= Number(fy) && out.length < 60; y++) { var w = assetWorth_(a, (y - 543) + '-09-30'); out.push({ fy: String(y), dep: round2(w.acc - prev), acc: w.acc, net: w.net }); prev = w.acc; if (w.net <= 1) break; }
  return out;
}
var ASSET_COLS = ['asset_id', 'asset_no', 'item_code', 'asset_name', 'kind_name', 'type_name', 'brand', 'model', 'serial_no', 'acquire_date', 'price', 'life_years', 'place', 'holder_id', 'holder_name', 'dept', 'status', 'doc_no', 'proc_id', 'dep', 'net'];
function apiAssetAll() {
  return api_(function () {
    var me = requireRole_(APP.STAFF_ROLES), today = todayIso_(), n = {};
    var rows = readAll_('Asset').filter(function (a) { return a.status !== 'void'; }).map(function (a) { var w = assetWorth_(a, today), o = {}; ASSET_COLS.forEach(function (c) { o[c] = a[c] === undefined ? '' : a[c]; }); o.dep = w.dep ? 'Y' : ''; o.net = w.net; n[procItemKey_(a.kind_name)] = (n[procItemKey_(a.kind_name)] || 0) + 1; return o; });
    return { assets: compact_(rows, ASSET_COLS), types: ASSET_TYPES, ways: ASSET_WAYS, funds: ASSET_FUNDS, status: ASSET_STATUS, canWrite: hasRole_(me, STOCK_WRITE),
      kinds: readAll_('AssetKind').map(function (k) { return { kind_name: k.kind_name, type_name: k.type_name, life: Number(k.life_years) || '', last: assetLast_(k.kind_name), count: n[procItemKey_(k.kind_name)] || 0 }; }).sort(function (a, b) { return a.kind_name < b.kind_name ? -1 : 1; }) };
  });
}
function assetRow_(id) { var a = readAll_('Asset').filter(function (x) { return x.asset_id === id; })[0]; if (!a) throw new Error('ไม่พบครุภัณฑ์รายการนี้'); return a; }
function assetFull_(id) {
  var a = procClean_(assetRow_(id)), today = todayIso_(), w = assetWorth_(a, today);
  a.status_name = ASSET_STATUS[a.status]; a.worth = w; a.floor = assetFloor_(String(a.acquire_date || '')) === Infinity ? '' : assetFloor_(String(a.acquire_date)); a.table = assetTable_(a, fiscalYearBE(today));
  a.log = readAll_('AssetLog').filter(function (l) { return l.asset_id === id; }).map(procClean_).sort(function (x, y) { return x.action_date < y.action_date ? 1 : x.action_date > y.action_date ? -1 : (x.log_id < y.log_id ? 1 : -1); });
  return a;
}
function apiAssetGet(id) { return api_(function () { requireRole_(APP.STAFF_ROLES); return assetFull_(id); }); }
/** เพิ่มครุภัณฑ์ที่ไม่ได้มาจากงานจัดซื้อในระบบ (ของเดิม บริจาค รับโอน) ได้ทีละหลายชิ้น */
function apiAssetAdd(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var name = stockText_(o.asset_name, 'รายการ', 300, true), q = stockQty_(o.qty || 1, 'จำนวน'), who = o.person_id ? stockPerson_(o.person_id) : null; if (q % 1) throw new Error('จำนวนต้องเป็นจำนวนเต็ม');
      if (ASSET_WAYS.indexOf(o.way) < 0) throw new Error('กรุณาเลือกวิธีการได้มา');
      return assetMake_(o, { description: name, unit: stockText_(o.unit, 'หน่วยนับ', 40), unit_price: stockMoney_(o.price, 'ราคาต่อหน่วย'), item_code: '' }, q,
        { date: stockDate_(o.acquire_date, 'วันที่ได้มา'), way: o.way, fund: ASSET_FUNDS.indexOf(o.fund) < 0 ? '' : o.fund, vendor: stockText_(o.vendor_name, 'ผู้ขายหรือผู้บริจาค', 200), doc_no: stockText_(o.doc_no, 'ที่เอกสาร', 80), who: who, holder: who ? '' : stockText_(o.holder_name, 'ผู้รับผิดชอบ', 200), dept: o.dept });
    });
  });
}
var ASSET_EDIT = { asset_name: ['รายการ', 300, true], brand: ['ยี่ห้อ', 120], model: ['รุ่น', 120], serial_no: ['หมายเลขเครื่อง', 120], feature: ['ลักษณะ', 500], unit: ['หน่วยนับ', 40], vendor_name: ['ผู้ขายหรือผู้บริจาค', 200], doc_no: ['ที่เอกสาร', 80], note: ['หมายเหตุ', 500], asset_no: ['เลขครุภัณฑ์', 60, true] };
function apiAssetEdit(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var a = assetRow_(o.asset_id), p = {}, diff = [];
      Object.keys(ASSET_EDIT).forEach(function (k) { if (o[k] !== undefined) p[k] = stockText_(o[k], ASSET_EDIT[k][0], ASSET_EDIT[k][1], ASSET_EDIT[k][2]); });
      if (o.price !== undefined && !a.proc_id) p.price = stockMoney_(o.price, 'ราคา');
      if (o.acquire_date !== undefined && !a.proc_id) p.acquire_date = stockDate_(o.acquire_date, 'วันที่ได้มา');
      if (o.type_name !== undefined) { if (!assetLife_(o.type_name)) throw new Error('กรุณาเลือกประเภทครุภัณฑ์'); p.type_name = o.type_name; }
      if (o.life !== undefined && procNonEmpty_(o.life)) p.life_years = stockQty_(o.life, 'อายุการใช้งาน');
      if (o.warranty_until !== undefined) p.warranty_until = String(o.warranty_until || '').substring(0, 10);
      if (p.asset_no && p.asset_no !== a.asset_no && readAll_('Asset').some(function (x) { return x.asset_id !== a.asset_id && x.status !== 'void' && x.asset_no === p.asset_no && procItemKey_(x.kind_name) === procItemKey_(a.kind_name); })) throw new Error('เลขครุภัณฑ์ ' + p.asset_no + ' ของ “' + a.kind_name + '” มีในทะเบียนแล้ว');
      Object.keys(p).forEach(function (k) { if (String(a[k]) !== String(p[k])) diff.push(((ASSET_EDIT[k] || [])[0] || { price: 'ราคา', acquire_date: 'วันที่ได้มา', type_name: 'ประเภท', life_years: 'อายุการใช้งาน', warranty_until: 'วันหมดประกัน' }[k]) + ' ' + (a[k] === '' ? '(ว่าง)' : a[k]) + ' เป็น ' + (p[k] === '' ? '(ว่าง)' : p[k])); });
      if (diff.length) { p.updated_by = currentEmail_(); p.updated_at = nowStamp_(); updateRow_('Asset', a._row, p); assetLog_(a.asset_id, 'แก้ไข', todayIso_(), '', '', '', '', diff.join(' · ').substring(0, 1000)); }
      return assetFull_(a.asset_id);
    });
  });
}
/** โอนหรือเปลี่ยนผู้รับผิดชอบ/ที่ตั้ง หลายชิ้นพร้อมกัน (ช่องที่ไม่ส่งมาคงเดิม) */
function apiAssetMove(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var date = stockDate_(o.date, 'วันที่โอน'), who = o.person_id ? stockPerson_(o.person_id) : null, n = 0; if (!(o.ids || []).length) throw new Error('ยังไม่ได้เลือกครุภัณฑ์');
      if (!who && !procNonEmpty_(o.place) && !procNonEmpty_(o.dept)) throw new Error('กรุณาระบุผู้รับผิดชอบใหม่ หน่วยงาน หรือที่ตั้งใหม่');
      o.ids.forEach(function (id) {
        var a = assetRow_(id); if (a.status === 'out' || a.status === 'void') throw new Error(a.asset_no + ' ' + ASSET_STATUS[a.status] + ' จึงโอนไม่ได้');
        var from = assetHold_(a), p = { updated_by: currentEmail_(), updated_at: nowStamp_() };
        if (who) { p.holder_id = who.person_id; p.holder_name = who.full_name; } if (procNonEmpty_(o.dept)) p.dept = stockText_(o.dept, 'หน่วยงาน', 200); if (procNonEmpty_(o.place)) p.place = stockText_(o.place, 'สถานที่ตั้ง', 200);
        updateRow_('Asset', a._row, p); assetLog_(id, 'โอน', date, from, assetHold_(assetRow_(id)), '', stockText_(o.ref_text, 'เอกสารอ้างอิง', 200), stockText_(o.note, 'หมายเหตุ', 500)); n++;
      });
      return { moved: n };
    });
  });
}
/** เปลี่ยนสถานะ: use ใช้งาน · broken ชำรุด · repair ส่งซ่อม · lost สูญหาย · out จำหน่ายแล้ว (ต้องมีเอกสารอนุมัติ) */
function apiAssetStatus(o) {
  return api_(function () {
    requireRole_(o && o.status === 'out' ? STOCK_VOID : STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var a = assetRow_(o.asset_id), date = stockDate_(o.date, 'วันที่'), st = String(o.status || ''), ref = stockText_(o.ref_text, 'เลขที่เอกสารอนุมัติจำหน่าย', 200, st === 'out');
      if (!ASSET_STATUS[st] || st === 'void') throw new Error('ไม่รู้จักสถานะนี้');
      if (a.status === 'out' || a.status === 'void') throw new Error('ครุภัณฑ์รายการนี้' + ASSET_STATUS[a.status]);
      updateRow_('Asset', a._row, { status: st, status_date: date, updated_by: currentEmail_(), updated_at: nowStamp_() });
      assetLog_(a.asset_id, st === 'use' && a.status === 'repair' ? 'ซ่อมเสร็จ' : ASSET_STATUS[st], date, ASSET_STATUS[a.status], ASSET_STATUS[st], procNonEmpty_(o.cost) ? stockMoney_(o.cost, 'ค่าใช้จ่าย') : '', ref, stockText_(o.note, 'รายละเอียด', 500));
      return assetFull_(a.asset_id);
    });
  });
}
/** เลขล่าสุดของชื่อครุภัณฑ์ที่ใช้ไปแล้วในทะเบียนเดิม (ให้เลขใหม่ต่อจากของจริง) */
function apiAssetKindSave(o) {
  return api_(function () {
    requireRole_(STOCK_WRITE); o = o || {};
    return withLock_(function () {
      var c = assetCore_(o, o.kind_name), n = toArabicDigits(String(o.last || 0)).trim(); if (!/^\d{1,6}$/.test(n)) throw new Error('เลขล่าสุดต้องเป็นตัวเลข');
      var name = assetKind_(c.kind_name, c.type_name, c.life_years), k = readAll_('AssetKind').filter(function (x) { return x.kind_name === name; })[0];
      updateRow_('AssetKind', k._row, { last_no: Number(n), updated_by: currentEmail_(), updated_at: nowStamp_() }); return { kind_name: name, last: assetLast_(name) };
    });
  });
}

// ------------------------------------------------------------------ นำเข้าจาก Excel
var STOCK_HEADS = {
  opening: { item_code: /^รหัส/, name: /^(ชื่อ|รายการ|วัสดุ)/, unit: /^หน่วย/, qty: /^(จำนวน|คงเหลือ|ยอดยกมา)/, unit_price: /^ราคา/ },
  asset: { asset_no: /(รหัส|เลข).*ครุภัณฑ์/, kind_name: /^ชื่อครุภัณฑ์/, asset_name: /^(รายการ|ขนาด)/, type_name: /^ประเภท/, brand: /^ยี่ห้อ/, model: /^รุ่น/, serial_no: /^(หมายเลขเครื่อง|S\/?N)/i, acquire_date: /^(วัน|ว\/ด\/ป)/, price: /^ราคา/, way: /^วิธี/, holder_name: /^ผู้รับผิดชอบ/, place: /^(ใช้ประจำ|สถานที่|ที่ตั้ง)/, dept: /^(หน่วยงาน|กลุ่มงาน)/, note: /^(หมายเหตุ|สภาพ)/ }
};
function stockCellDate_(v) {
  if (v && typeof v === 'object') { var y = v.y > 2400 ? v.y - 543 : v.y < 1980 ? v.y - 1900 + 2500 - 543 : v.y; return y + '-' + ('0' + v.m).slice(-2) + '-' + ('0' + v.d).slice(-2); } // ปี 1964 ใน Excel = พิมพ์ 64 ที่หมายถึง 2564
  var m = toArabicDigits(String(v || '')).trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/); if (!m) return '';
  var yy = Number(m[3]); if (yy < 100) yy += 2500; if (yy > 2400) yy -= 543; if (Number(m[2]) > 12 || Number(m[1]) > 31) return '';
  return yy + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}
/** อ่านไฟล์ Excel ที่กรอกตามแบบ → แถวที่ใช้ได้ และแถวที่ต้องแก้พร้อมเหตุผล (ยังไม่บันทึก) */
function apiStockFile(kind, b64) {
  return api_(function () {
    requireRole_(STOCK_WRITE); var H = STOCK_HEADS[kind]; if (!H) throw new Error('ไม่รู้จักชนิดไฟล์');
    var sheets = planReadXlsx_(Utilities.newBlob(Utilities.base64Decode(b64))), good = [], bad = [], items = stockItemMap_(), byName = {}, have = {}, kinds = {};
    Object.keys(items).forEach(function (c) { byName[procItemKey_(items[c].item_name)] = items[c]; });
    readAll_('AssetKind').forEach(function (k) { kinds[procItemKey_(k.kind_name)] = k; });
    readAll_('Asset').forEach(function (a) { if (a.status !== 'void') have[procItemKey_(a.kind_name) + '|' + String(a.asset_no).replace(/\s/g, '')] = 1; });
    var must = kind === 'opening' ? 'qty' : 'asset_no', found = false;
    sheets.forEach(function (s) {
      var at = null;
      s.rows.forEach(function (row, y) {
        var map = {}; row.forEach(function (c, x) { if (typeof c !== 'string') return; var t = c.trim(); Object.keys(H).some(function (k) { if (map[k] === undefined && H[k].test(t)) { map[k] = x; return true; } return false; }); });
        if (map[must] !== undefined && Object.keys(map).length >= 3) { at = map; found = true; return; }
        if (!at || !row.some(function (c) { return procNonEmpty_(c); })) return;
        var g = function (k) { var v = at[k] === undefined ? '' : row[at[k]]; return v === undefined || v === null ? '' : v; }, txt = function (k) { var v = g(k); return typeof v === 'object' ? '' : String(v).replace(/\s+/g, ' ').trim(); }, where = (sheets.length > 1 ? s.name + ' ' : '') + 'แถว ' + (y + 1), why = '';
        if (kind === 'opening') {
          var it = items[txt('item_code')] || byName[procItemKey_(txt('name'))]; if (!txt('item_code') && !txt('name')) return;
          var q = Number(txt('qty').replace(/,/g, '')), p = Number(txt('unit_price').replace(/,/g, '') || 0);
          if (!it) why = 'ไม่พบในทะเบียนพัสดุ'; else if (!(q >= 0) || txt('qty') === '') why = 'จำนวนไม่ใช่ตัวเลข'; else if (!(p >= 0)) why = 'ราคาไม่ใช่ตัวเลข';
          if (why) bad.push({ where: where, name: txt('name') || txt('item_code'), why: why }); else if (q > 0) good.push({ item_code: String(it.item_code), name: it.item_name, unit: it.unit, qty: q, unit_price: p });
          return;
        }
        var no = txt('asset_no').replace(/\s/g, ''), name = txt('asset_name') || txt('kind_name'); if (!no && !name) return;
        var kn = txt('kind_name') || name, k = kinds[procItemKey_(kn)], type = txt('type_name'), t = ASSET_TYPES.filter(function (x) { return x[0] === type || x[0] === 'ครุภัณฑ์' + type; })[0], tn = t ? t[0] : k ? k.type_name : '', date = stockCellDate_(g('acquire_date')), key = procItemKey_(kn) + '|' + no;
        if (!no) why = 'ไม่มีเลขครุภัณฑ์'; else if (!name) why = 'ไม่มีชื่อรายการ'; else if (have[key]) why = 'เลข ' + no + ' ของ “' + kn + '” ซ้ำ'; else if (!tn) why = 'ไม่ระบุประเภทครุภัณฑ์'; else if (txt('price') && !(Number(txt('price').replace(/,/g, '')) >= 0)) why = 'ราคาไม่ใช่ตัวเลข';
        if (why) { bad.push({ where: where, name: [no, name].filter(Boolean).join(' '), why: why }); return; }
        have[key] = 1; good.push({ asset_no: no, kind_name: kn, asset_name: name, type_name: tn, brand: txt('brand'), model: txt('model'), serial_no: txt('serial_no'), acquire_date: date, price: Number(txt('price').replace(/,/g, '')) || 0, way: txt('way'), holder_name: txt('holder_name'), place: txt('place'), dept: txt('dept'), note: txt('note') });
      });
    });
    if (!found) throw new Error('ไม่พบหัวตารางในไฟล์นี้ กรุณาใช้ไฟล์แบบที่ดาวน์โหลดจากหน้านี้');
    return { good: good, bad: bad };
  });
}
/** บันทึกครุภัณฑ์เดิมที่ตรวจแล้ว (เลขครุภัณฑ์คงเดิม) */
function apiAssetImport(rows) {
  return api_(function () {
    requireRole_(STOCK_WRITE); if (!(rows || []).length) throw new Error('ไม่มีรายการให้นำเข้า');
    return withLock_(function () {
      var next = stockId_('Asset', 'asset_id', 'AS', 6), lid = stockId_('AssetLog', 'log_id', 'AL', 7), now = nowStamp_(), me = currentEmail_(), ppl = {}, A = [], L = [], have = {}, today = todayIso_(), last = {};
      readAll_('Personnel').forEach(function (p) { ppl[procItemKey_(p.full_name)] = p; });
      readAll_('Asset').forEach(function (a) { if (a.status !== 'void') have[procItemKey_(a.kind_name) + '|' + String(a.asset_no).replace(/\s/g, '')] = 1; });
      rows.forEach(function (r) {
        var c = assetCore_(r, r.asset_name), no = stockText_(r.asset_no, 'เลขครุภัณฑ์', 60, true).replace(/\s/g, ''), key = procItemKey_(c.kind_name) + '|' + no, w = ppl[procItemKey_(r.holder_name)]; if (have[key]) throw new Error('เลข ' + no + ' ของ “' + c.kind_name + '” ซ้ำ'); have[key] = 1;
        if (!last[c.kind_name]) last[c.kind_name] = assetKind_(c.kind_name, c.type_name, c.life_years);
        var a = { asset_id: next(), asset_no: no, item_code: '', asset_name: stockText_(r.asset_name, 'รายการ', 300, true), kind_name: last[c.kind_name], type_name: c.type_name, brand: c.brand, model: c.model, serial_no: stockText_(r.serial_no, 'หมายเลขเครื่อง', 120), feature: c.feature, unit: '', acquire_date: r.acquire_date ? stockDate_(r.acquire_date, 'วันที่ได้มา') : '', way: stockText_(r.way, 'วิธีการได้มา', 80), fund: '', price: stockMoney_(r.price, 'ราคา'), life_years: c.life_years,
          vendor_name: '', proc_id: '', doc_id: '', doc_no: '', ref_text: 'นำเข้าจากทะเบียนเดิม', place: stockText_(r.place, 'สถานที่ตั้ง', 200), holder_id: w ? w.person_id : '', holder_name: w ? w.full_name : stockText_(r.holder_name, 'ผู้รับผิดชอบ', 200), dept: stockText_(r.dept, 'หน่วยงาน', 200), status: 'use', status_date: '', warranty_until: '', note: stockText_(r.note, 'หมายเหตุ', 500), created_by: me, created_at: now, updated_by: me, updated_at: now };
        A.push(a); L.push({ log_id: lid(), asset_id: a.asset_id, at: now, by: me, action: 'นำเข้า', action_date: today, from_text: '', to_text: assetHold_(a), cost: '', doc_ref: '', note: 'จากทะเบียนเดิม' });
      });
      appendRows_('Asset', A); appendRows_('AssetLog', L); return { added: A.length };
    });
  });
}

// ------------------------------------------------------------------ สรุปการเบิกรายบุคคล
function stockWho_(d) { return procNonEmpty_(d.party_ref) ? String(d.party_ref) : 'n:' + procItemKey_(d.party_name); }
/** ใครเบิกอะไรไปบ้าง: รายชื่อผู้เบิกในปีงบประมาณ (fy ว่าง = ทุกปี) */
function apiStockPeople(fy) {
  return api_(function () {
    requireRole_(APP.STAFF_ROLES); var live = stockLive_(), ppl = {}, o = {}, seen = {}; readAll_('Personnel').forEach(function (p) { ppl[String(p.person_id)] = p; });
    Object.keys(live).forEach(function (k) {
      var d = live[k]; if (d.doc_type !== 'D' || (fy && String(d.fiscal_year) !== String(fy))) return;
      var w = stockWho_(d), p = ppl[String(d.party_ref)] || {}, r = o[w] || (o[w] = { who: w, name: String(p.full_name || d.party_name), position: String(p.position_title || p.position || ''), dept: String(p.dept || d.dept || ''), docs: 0, lines: 0, amount: 0, last: '' });
      r.docs++; if (d.doc_date > r.last) r.last = d.doc_date;
    });
    readAll_('StockTxn').forEach(function (t) { var d = live[t.doc_id]; if (!d || d.doc_type !== 'D') return; var r = o[stockWho_(d)], k = t.doc_id + '|' + (t.asset === 'Y' ? 'A' + t.line_no : t.item_code); if (!r || (fy && String(d.fiscal_year) !== String(fy))) return; if (!seen[k]) { seen[k] = 1; r.lines++; } r.amount = round2(r.amount + Number(t.amount || 0)); });
    return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  });
}
function stockPersonCard_(who, fy) {
  var live = stockLive_(), rows = [], at = {}, head = null;
  Object.keys(live).forEach(function (k) { var d = live[k]; if (d.doc_type === 'D' && stockWho_(d) === who && (!fy || String(d.fiscal_year) === String(fy))) { at[k] = d; if (!head || d.doc_date > head.doc_date) head = d; } });
  if (!head) throw new Error('ไม่พบการเบิกของบุคคลนี้ในปีงบประมาณที่เลือก');
  readAll_('StockTxn').forEach(function (t) {
    var d = at[t.doc_id]; if (!d) return; var k = t.doc_id + '|' + (t.asset === 'Y' ? 'A' + t.line_no : t.item_code), r = rows[k];
    if (r) { r.qty = stockR_(r.qty + Number(t.qty)); r.amount = round2(r.amount + Number(t.amount)); return; }
    r = rows[k] = { doc_id: t.doc_id, date: d.doc_date, doc_no: d.doc_no, item_code: String(t.item_code), name: String(t.item_name), qty: Number(t.qty), unit: String(t.unit), amount: Number(t.amount), asset: t.asset, note: String(t.note || ''), purpose: String(d.purpose || '') }; rows.push(r);
  });
  var p = stockPerson_(head.party_ref) || {}, list = rows.slice(); list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.doc_no < b.doc_no ? -1 : a.doc_no > b.doc_no ? 1 : 0; });
  return { who: who, name: String(p.full_name || head.party_name), position: String(p.position_title || p.position || ''), dept: String(p.dept || head.dept || ''), fy: String(fy || ''), rows: list };
}
function apiStockPersonCard(who, fy) { return api_(function () { requireRole_(APP.STAFF_ROLES); return stockPersonCard_(String(who), fy); }); }

// ------------------------------------------------------------------ นำเข้ารายการรับจ่ายปีก่อนจากระบบเดิม (ทำครั้งเดียว เป็นขั้นแยก)
/** แถวแรกของชีตเป็นหัวตาราง → แถวข้อมูลเป็นวัตถุ */
function stockTable_(sheets, name) {
  var s = sheets.filter(function (x) { return x.name === name; })[0]; if (!s || !s.rows.length) return null;
  return s.rows.slice(1).filter(function (r) { return r && r.some(function (c) { return procNonEmpty_(c); }); }).map(function (r) { var o = {}; s.rows[0].forEach(function (h, i) { o[String(h).trim()] = r[i] === undefined || r[i] === null ? '' : r[i]; }); return o; });
}
/** เลขที่เอกสารเดิมเขียนหลายแบบ (ร. 001/69, ร.003/2569) → แบบเดียว */
function stockOldNo_(v) { var m = toArabicDigits(String(v || '')).replace(/\s/g, '').match(/^(ร|จ)\.?0*(\d+)\/(?:25)?(\d{2})$/); return m ? { type: m[1] === 'ร' ? 'R' : 'D', no: (m[1] === 'ร' ? 'ร.' : 'จ.') + ('00' + m[2]).slice(-Math.max(3, m[2].length)) + '/' + m[3], fy: 2500 + Number(m[3]) } : null; }
/** อ่านไฟล์เดิม 2 แบบ: สมุดบันทึกรับ-จ่ายในชีต (ต.ค. 2568 เป็นต้นมา) หรือไฟล์ของระบบบัญชีรับ-จ่ายบนเว็บ (Document + Ledger) */
function stockOldDocs_(sheets) {
  var docs = [], by = {}, bad = [], num = function (v) { return Number(toArabicDigits(String(v === undefined || v === null ? '' : v)).replace(/,/g, '')) || 0; }, txt = function (v) { return v && typeof v === 'object' ? '' : String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var D = stockTable_(sheets, 'Document'), G = stockTable_(sheets, 'Ledger');
  if (D && G) {
    var names = {}, ppl = {}; (stockTable_(sheets, 'Item') || []).forEach(function (i) { names[txt(i.item_code)] = i; }); (stockTable_(sheets, 'Personnel') || []).forEach(function (p) { ppl[txt(p.person_id)] = txt(p.full_name) || [txt(p.prefix) + txt(p.first_name), txt(p.last_name)].join(' ').trim(); });
    D.forEach(function (d) {
      var n = stockOldNo_(d.doc_no), x; if (txt(d.status) === 'void') return;
      if (!n) { bad.push({ where: txt(d.doc_id), name: txt(d.doc_no), why: 'อ่านเลขที่เอกสารไม่ได้' }); return; }
      x = by[txt(d.doc_id)] = { no: n.no, type: n.type, fy: n.fy, date: stockCellDate_(d.doc_date) || String(d.doc_date).substring(0, 10), party: txt(d.party_type) === 'person' ? ppl[txt(d.party_ref)] || txt(d.party_ref) : txt(d.party_ref), purpose: txt(d.ref_memo), where: txt(d.doc_no), lines: [] }; docs.push(x);
    });
    G.forEach(function (t) { var x = by[txt(t.doc_id)], i = names[txt(t.item_code)] || {}; if (x) x.lines.push({ name: txt(i.item_name) || txt(t.item_code), unit: txt(i.unit), cat: txt(i.cat_code) || txt(t.item_code).split('-')[0], qty: num(t.qty), price: num(t.unit_price), amount: num(t.line_total) || round2(num(t.qty) * num(t.unit_price)), note: txt(t.note) }); });
    return { from: 'ระบบบัญชีรับ-จ่ายพัสดุ (เว็บ)', docs: docs, bad: bad };
  }
  sheets.forEach(function (s) {
    var at = null;
    s.rows.forEach(function (row, y) {
      if (!at) {
        var m = {}; row.forEach(function (c, x) { var t = String(c || '').trim(); if (/^วัน/.test(t)) m.date = x; else if (/^เลขที่/.test(t)) m.no = x; else if (/^วัสดุ/.test(t)) m.name = x; else if (/^หมวด/.test(t)) m.cat = x; else if (/^ราคาต่อหน่วย/.test(t)) m.price = x; else if (/^หน่วย/.test(t)) m.unit = x; else if (t === 'รับ') m.qin = x; else if (t === 'จ่าย') m.qout = x; else if (/^รับจาก/.test(t)) m.party = x; else if (/^เหตุผล/.test(t)) m.why = x; });
        if (m.no !== undefined && m.qin !== undefined && m.qout !== undefined && m.name !== undefined && m.date !== undefined) at = m; return;
      }
      var no = txt(row[at.no]), name = txt(row[at.name]), n = stockOldNo_(no), w = 'แถว ' + (y + 1); if (!name) return;
      if (!n) { bad.push({ where: w, name: no + ' ' + name, why: 'อ่านเลขที่เอกสารไม่ได้' }); return; }
      var date = stockCellDate_(row[at.date]), party = txt(row[at.party]), x = by[n.no], q = num(n.type === 'R' ? row[at.qin] : row[at.qout]), pr = num(row[at.price]);
      if (!q) { bad.push({ where: w, name: no + ' ' + name, why: n.type === 'R' ? 'ใบรับแต่ไม่มีจำนวนในช่องรับ' : 'ใบเบิกแต่ไม่มีจำนวนในช่องจ่าย' }); return; }
      if (!x) { x = by[n.no] = { no: n.no, type: n.type, fy: n.fy, date: date, party: party, purpose: '', where: w, lines: [] }; docs.push(x); }
      if (date !== x.date) bad.push({ where: w, name: n.no + ' ' + name, why: 'วันที่ไม่ตรงกับแถวอื่นของเลขที่เดียวกัน' });
      else if (procItemKey_(party) !== procItemKey_(x.party)) bad.push({ where: w, name: n.no + ' ' + name, why: 'ชื่อผู้ขายหรือผู้เบิกไม่ตรงกับแถวอื่นของเลขที่เดียวกัน' });
      if (!x.purpose) x.purpose = txt(row[at.why]);
      x.lines.push({ name: name, unit: txt(row[at.unit]), cat: txt(row[at.cat]).match(/^\d+/) ? txt(row[at.cat]).match(/^\d+/)[0] : '', qty: q, price: pr, amount: round2(q * pr), note: '' });
    });
  });
  if (!docs.length) throw new Error('ไม่พบรายการรับจ่ายในไฟล์นี้ ต้องเป็นไฟล์ Excel ของชีตบันทึกรับ-จ่ายวัสดุ หรือของระบบบัญชีรับ-จ่ายพัสดุเดิม');
  return { from: 'ชีตบันทึกรับ-จ่ายวัสดุ', docs: docs, bad: bad };
}
/**
 * ตรวจ (commit ว่าง) หรือนำเข้า (commit: true) รายการรับจ่ายก่อนวันเริ่มบัญชี · เก็บเลขที่เดิม
 * ใช้ดูย้อนหลังเท่านั้น: ไม่รวมในยอดคงเหลือ ของที่เหลือจริงให้กรอกเป็นยอดยกมา · ไม่ผ่านแม้แถวเดียว = ไม่นำเข้าทั้งไฟล์ (ให้แก้ในสำเนาแล้วเลือกใหม่) · พัสดุที่ไม่มีในทะเบียนเพิ่มให้เมื่อ add: true
 */
function apiStockHistory(o) {
  return api_(function () {
    requireRole_(STOCK_VOID); o = o || {};
    return withLock_(function () {
      var start = stockStart_(), max = PLAN_MAX.rows, sheets; try { PLAN_MAX.rows = 30000; sheets = planReadXlsx_(Utilities.newBlob(Utilities.base64Decode(o.b64))); } finally { PLAN_MAX.rows = max; }
      var r = stockOldDocs_(sheets), bad = r.bad, names = {}, ppl = {}, ven = {}, cats = {}, add = {}, have = {}, fys = {}, lots = {}, used = {}, S = { R: 0, D: 0 }, nl = 0, value = 0, noPerson = {}, units = {};
      readAll_('Item').forEach(function (i) { var k = procItemKey_(i.item_name); if (!names[k] || itemOff_(names[k])) names[k] = i; }); readAll_('Personnel').forEach(function (p) { ppl[procItemKey_(p.full_name)] = p; });
      readAll_('Vendor').forEach(function (v) { ven[procItemKey_(v.vendor_name)] = v; }); readAll_('Category').forEach(function (c) { cats[String(c.cat_code)] = c; });
      readAll_('StockDoc').forEach(function (d) { if (d.origin === 'old' && d.status !== 'void') have[String(d.fiscal_year)] = 1; if (d.status !== 'void') used[d.doc_no] = 1; });
      r.docs.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.type !== b.type ? (a.type === 'R' ? -1 : 1) : a.no < b.no ? -1 : 1; });
      r.docs.forEach(function (d) {
        var no = function (why, n) { bad.push({ where: d.where, name: d.no + (n ? ' ' + n : ''), why: why }); };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return no('อ่านวันที่ไม่ได้');
        if (d.date >= start) return no('วันที่ ' + thaiShort_(d.date) + ' ไม่ก่อนวันเริ่มบัญชี');
        if (Number(fiscalYearBE(d.date)) !== d.fy) return no('วันที่ ' + thaiShort_(d.date) + ' ไม่อยู่ในปีงบประมาณ ' + d.fy + ' ของเลขที่เอกสาร');
        if (used[d.no] && !have[d.fy]) return no('เลขที่นี้มีในบัญชีแล้ว'); used[d.no] = 1; fys[d.fy] = (fys[d.fy] || 0) + 1; S[d.type]++;
        if (d.type === 'D' && !ppl[procItemKey_(d.party)]) noPerson[d.party] = 1;
        d.lines.forEach(function (l) {
          var k = procItemKey_(l.name), it = names[k]; nl++; l.key = k; if (d.type === 'R') value = round2(value + l.amount);
          if (!it && !add[k]) add[k] = { name: l.name, unit: l.unit, cat: cats[l.cat] ? l.cat : '' };
          if (it && l.unit && procItemKey_(it.unit) !== procItemKey_(l.unit)) units[it.item_name] = l.unit + ' / ' + it.unit;
          var L = lots[k] || (lots[k] = []);
          if (d.type === 'R') { L.push({ ref: l, no: d.no.substring(2), date: d.date, left: l.qty, price: l.price }); return; }
          // จ่ายจากใบรับเลขคู่กันหรือราคาเดียวกันก่อน แล้วจึงเข้าก่อนออกก่อน
          var need = l.qty; l.take = [];
          [function (x) { return x.no === d.no.substring(2) && x.price === l.price; }, function (x) { return x.price === l.price; }, function () { return true; }].forEach(function (ok) { L.forEach(function (x) { if (need <= 0 || !(x.left > 0) || !ok(x)) return; var q = Math.min(need, x.left); l.take.push({ lot: x, qty: q }); x.left = stockR_(x.left - q); need = stockR_(need - q); }); });
          if (need > 0) no('จ่ายมากกว่าที่รับไว้ ' + need + ' ' + l.unit, l.name);
        });
      });
      var dup = Object.keys(fys).filter(function (y) { return have[y]; }), left = Object.keys(lots).filter(function (k) { return lots[k].some(function (x) { return x.left > 0; }); }), adds = Object.keys(add).map(function (k) { return add[k]; });
      var out = { from: r.from, years: Object.keys(fys).sort(), receipts: S.R, issues: S.D, lines: nl, value: value, left: left.map(function (k) { return { name: names[k] ? String(names[k].item_name) : add[k].name, qty: stockR_(lots[k].reduce(function (s, x) { return s + x.left; }, 0)), unit: names[k] ? String(names[k].unit || '') : add[k].unit }; }), add: adds, bad: bad, people: Object.keys(noPerson), units: Object.keys(units).map(function (n) { return n + ' (' + units[n] + ')'; }), dup: dup };
      if (!o.commit) return out;
      if (dup.length) throw new Error('นำเข้ารายการของปีงบประมาณ ' + dup.join(', ') + ' ไว้แล้ว กรุณายกเลิกการนำเข้าเดิมก่อน');
      if (bad.length) throw new Error('ยังมี ' + bad.length + ' จุดที่ต้องแก้ในไฟล์ก่อนนำเข้า');
      if (adds.length && !o.add) throw new Error('มีพัสดุ ' + adds.length + ' รายการที่ยังไม่มีในทะเบียนพัสดุ');
      var me = currentEmail_(), now = nowStamp_();
      if (adds.length) {
        var pool = readAll_('Item').slice(), fresh = [];
        Object.keys(add).forEach(function (k) { var a = add[k], c = a.cat || String((readAll_('Category')[0] || {}).cat_code || '101'), code = nextCode_(pool, 'item_code', c + '-', 3), i = { item_code: code, cat_code: c, item_name: a.name, unit: a.unit, active: 'TRUE' }; pool.push(i); fresh.push(i); names[k] = i; });
        appendRows_('Item', fresh);
      }
      var did = stockId_('StockDoc', 'doc_id', 'S', 6), tid = stockId_('StockTxn', 'txn_id', 'T', 7), DD = [], TT = [];
      r.docs.forEach(function (d) {
        var id = did(), p = d.type === 'D' ? ppl[procItemKey_(d.party)] : ven[procItemKey_(d.party)], n = 0;
        DD.push({ doc_id: id, doc_no: d.no, doc_type: d.type, doc_date: d.date, fiscal_year: String(d.fy), party_type: d.type === 'D' ? 'person' : 'vendor', party_ref: p ? (d.type === 'D' ? p.person_id : p.vendor_id) : '', party_name: d.party, dept: d.type === 'D' && p ? String(p.dept || '') : '', purpose: d.purpose, ref_text: '', proc_id: '', link_doc_id: '', origin: 'old', status: 'posted', created_by: me, created_at: now });
        d.lines.forEach(function (l) {
          var it = names[l.key], b = { doc_id: id, item_code: String(it.item_code), item_name: l.name, unit: l.unit || String(it.unit || ''), unit_price: l.price, src_txn_id: '', asset: 'N', proc_line: '', note: l.note };
          var put = function (x) { var o2 = {}; Object.keys(b).forEach(function (k) { o2[k] = b[k]; }); Object.keys(x).forEach(function (k) { o2[k] = x[k]; }); o2.txn_id = tid(); o2.line_no = ++n; TT.push(o2); return o2.txn_id; };
          if (d.type === 'R') { l.id = put({ direction: 'IN', qty: l.qty, amount: l.amount }); return; }
          l.take.forEach(function (x) { put({ direction: 'OUT', qty: x.qty, unit_price: x.lot.price, amount: round2(x.qty * x.lot.price), src_txn_id: x.lot.ref.id }); });
        });
      });
      appendRows_('StockDoc', DD); appendRows_('StockTxn', TT); return out;
    });
  });
}
/** ยกเลิกการนำเข้าทั้งหมด */
function apiStockHistoryUndo() {
  return api_(function () {
    requireRole_(STOCK_VOID);
    return withLock_(function () {
      var old = {}, live = stockLive_(), n = 0, now = nowStamp_(), me = currentEmail_();
      Object.keys(live).forEach(function (k) { if (live[k].origin === 'old') old[k] = live[k]; }); if (!Object.keys(old).length) throw new Error('ไม่มีรายการที่นำเข้าไว้');
      Object.keys(old).forEach(function (k) { updateRow_('StockDoc', old[k]._row, { status: 'void', void_reason: 'ยกเลิกการนำเข้ารายการเดิม', void_by: me, void_at: now }); n++; });
      return { removed: n };
    });
  });
}
