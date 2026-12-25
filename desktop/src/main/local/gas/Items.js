/**
 * Items.gs — ทะเบียนพัสดุ: เพิ่ม/แก้พัสดุ ออกรหัสตามหมวด ราคากลาง และราคาจากการจัดซื้อ (รุ่น 0.16)
 *
 * ใช้ไฟล์เดียวกันทั้งเว็บ (Items.gs) และโปรแกรมในเครื่อง (local/gas/Items.js) ตัวเลขจึงตรงกันทุกที่
 * - ชื่อพัสดุเป็นชื่อกลาง ไม่มียี่ห้อ (ลงเอกสารได้) · ยี่ห้ออยู่ใน ItemBrand
 * - ราคากลาง = ค่าที่เจ้าหน้าที่กรอกเอง พร้อมที่มาและวันที่ ระบบไม่คำนวณให้ และไม่เอาราคาเฉลี่ยมาแทน
 * - ราคาเฉลี่ย/ราคาล่าสุด นับเฉพาะงานที่ออกเลขที่ขอซื้อแล้ว (ไม่นับร่างและงานที่ยกเลิก) และไม่ปนกันข้ามหน่วยนับ
 * - รหัสเดิมไม่เปลี่ยน ไม่ลบแถว เลิกใช้ได้
 */
var ITEM_WRITE = ['officer', 'head', 'admin'];
var ITEM_COLS = ['item_code', 'cat_code', 'item_name', 'unit', 'note', 'active', 'ref_price', 'ref_price_source', 'ref_price_date', 'last_price', 'last_price_date', 'last_price_from', 'avg_price', 'price_unit', 'price_count', 'brands', 'updated_at'];

/** เว็บ: แก้ทะเบียนได้เฉพาะตอนที่เว็บเป็นตัวหลัก (ในโปรแกรมไม่มีฟังก์ชันนี้ จึงผ่านเสมอ) */
function itemMainOnly_() { if (typeof gwMainGuard_ === 'function') gwMainGuard_(); }
/** ราคาจากระบบบัญชีรับ-จ่ายเดิม: แถวใน ItemBrand ที่ไม่มียี่ห้อ ใช้เฉพาะพัสดุที่ยังไม่มีราคาในระบบนี้ */
var ITEM_OLD_SOURCE = 'ระบบบัญชีรับ-จ่ายเดิม';
function itemOldRow_(b) { return String(b.source || '') === ITEM_OLD_SOURCE; }
function itemOff_(r) { return String(r.active === undefined || r.active === null ? '' : r.active).toUpperCase() === 'FALSE'; }
function itemByCode_(code) { code = String(code || ''); return readAll_('Item').filter(function (i) { return String(i.item_code) === code; })[0] || null; }

// ------------------------------------------------------------------ ราคาจากงานจัดซื้อและฐานยี่ห้อ

/** งานที่นับเป็นราคาจัดซื้อ: ออกเลขที่ขอซื้อแล้ว และไม่ถูกยกเลิก */
function itemPriceJobs_() {
  var o = {};
  readAll_('Procurement').forEach(function (p) { if (p.status !== 'void' && p.status !== 'draft') o[p.proc_id] = p; });
  return o;
}
/** ราคาที่บันทึกไว้ทีละครั้ง จัดกลุ่มตามรหัสพัสดุ (ไม่มีรหัส = ตามชื่อ) */
function itemPriceIndex_() {
  var jobs = itemPriceJobs_(), idx = {};
  var put = function (k, r) { (idx[k] || (idx[k] = [])).push(r); };
  readAll_('ProcItem').forEach(function (i) {
    var p = jobs[i.proc_id], price = Number(i.unit_price);
    if (!p || !procNonEmpty_(i.description) || !(price > 0)) return;
    put(procNonEmpty_(i.item_code) ? 'C:' + i.item_code : 'N:' + procItemKey_(i.description), { buy: true, price: price, unit: String(i.unit || '').trim(), brand: String(i.brand || '').trim(),
      date: String(p.po_date || p.request_date || p.tor_memo_date || p.updated_at || '').substring(0, 10), from: 'จัดซื้อ ' + (p.proc_no ? p.proc_no + '/' + p.fiscal_year : p.proc_id), at: String(p.updated_at || '') });
  });
  readAll_('ItemBrand').forEach(function (b) {
    if (brandOff_(b) || !(Number(b.price) > 0)) return;
    if (itemOldRow_(b)) { var m = String(b.note || '').match(/ราคาเฉลี่ย ([\d.]+) จากการรับเข้า (\d+) ครั้ง/); put(brandItemKey_(b), { old: true, buy: false, price: Number(b.price), unit: String(b.unit || '').trim(), brand: '', date: String(b.price_date || '').substring(0, 10), from: 'ระบบเดิม' + (b.shop ? ' ' + b.shop : ''), avg: m ? Number(m[1]) : '', count: m ? Number(m[2]) : 0, at: String(b.updated_at || '') }); return; }
    put(brandItemKey_(b), { buy: false, price: Number(b.price), unit: String(b.unit || '').trim(), brand: String(b.brand || '').trim(), date: String(b.price_date || '').substring(0, 10), from: 'ราคายี่ห้อ ' + b.brand, at: String(b.updated_at || '') });
  });
  return idx;
}
/**
 * สรุปราคาของพัสดุ 1 รายการ ใช้หน่วยตามทะเบียนก่อน ถ้าไม่มีราคาในหน่วยนั้นใช้หน่วยของราคาล่าสุด
 * ล่าสุด = วันที่ใหม่สุดจากงานจัดซื้อหรือฐานยี่ห้อ · เฉลี่ย = เฉพาะงานจัดซื้อ (วันเดียวกันให้งานจัดซื้อมาก่อน)
 */
function itemPriceOf_(idx, code, name, unit) {
  var all = (code ? idx['C:' + code] || [] : []).concat(idx['N:' + procItemKey_(name)] || []);
  if (!all.length) return null;
  var now = all.filter(function (r) { return !r.old; }); if (now.length) all = now;
  var newest = function (a) { return a.reduce(function (m, r) { return !m || r.date > m.date || (r.date === m.date && (r.buy || !m.buy)) ? r : m; }, null); };
  var u = procItemKey_(unit), same = all.filter(function (r) { return u && procItemKey_(r.unit) === u; });
  if (!same.length) { u = procItemKey_(newest(all).unit); same = all.filter(function (r) { return procItemKey_(r.unit) === u; }); }
  var last = newest(same), buys = same.filter(function (r) { return r.buy; }), brands = [];
  all.forEach(function (r) { if (r.brand && brands.indexOf(r.brand) < 0) brands.push(r.brand); });
  return { last_price: last.price, last_price_date: last.date, last_price_from: last.from, price_unit: last.unit || String(unit || ''),
    avg_price: last.old ? last.avg : buys.length ? round2(buys.reduce(function (s, r) { return s + r.price; }, 0) / buys.length) : '', price_count: last.old ? last.count : buys.length, brands: brands,
    at: all.reduce(function (m, r) { return r.at > m ? r.at : m; }, '') };
}
/** ทะเบียนพัสดุทั้งหมดพร้อมราคา (ใช้ทั้งหน้าทะเบียน ชีตข้อมูลกลาง และ API) เรียงตามรหัส */
function itemRegister_() {
  prefetch_(['Item', 'Procurement', 'ProcItem', 'ItemBrand']);
  var idx = itemPriceIndex_();
  return readAll_('Item').map(function (i) {
    var s = itemPriceOf_(idx, String(i.item_code), i.item_name, i.unit) || {}, has = Number(i.ref_price) > 0, upd = String(i.updated_at || '');
    return { item_code: String(i.item_code), cat_code: String(i.cat_code || ''), item_name: String(i.item_name || ''), unit: String(i.unit || ''), note: String(i.note || ''), active: itemOff_(i) ? 'FALSE' : 'TRUE',
      ref_price: has ? Number(i.ref_price) : '', ref_price_source: has ? String(i.ref_price_source || '') : '', ref_price_date: has ? String(i.ref_price_date || '') : '',
      last_price: s.last_price || '', last_price_date: s.last_price_date || '', last_price_from: s.last_price_from || '', avg_price: s.avg_price || '', price_unit: s.price_unit || '', price_count: s.price_count || 0,
      brands: s.brands || [], updated_at: s.at && s.at > upd ? s.at : upd };
  }).sort(function (a, b) { return a.item_code < b.item_code ? -1 : a.item_code > b.item_code ? 1 : 0; });
}
/** พัสดุในงานจัดซื้อที่ยังไม่มีรหัสและชื่อไม่ตรงกับทะเบียน (ไม่นับงานยกเลิก และรายการที่ไม่ต้องลงคลัง เช่น ค่าบริการ) */
function itemUnlisted_() {
  var names = {}, jobs = {}, out = {};
  readAll_('Item').forEach(function (i) { names[procItemKey_(i.item_name)] = 1; });
  readAll_('Procurement').forEach(function (p) { if (p.status !== 'void') jobs[p.proc_id] = p; });
  readAll_('ProcItem').forEach(function (i) {
    if (!jobs[i.proc_id] || procNonEmpty_(i.item_code) || !procNonEmpty_(i.description) || String(i.post_to_ledger).toUpperCase() === 'N') return;
    var k = procItemKey_(i.description), p = jobs[i.proc_id];
    if (!names[k]) out[k] = { item_name: String(i.description), unit: String(i.unit || ''), proc_id: p.proc_id, job: p.proc_no ? 'เลขที่ ' + p.proc_no + '/' + p.fiscal_year : 'งานร่าง', subject: String(p.subject || '') };
  });
  return Object.keys(out).map(function (k) { return out[k]; });
}

function apiItemAll() {
  return api_(function () {
    var me = requireRole_(APP.ROLES);
    prefetch_(['Item', 'Category', 'Procurement', 'ProcItem', 'ItemBrand']);
    return { items: compact_(itemRegister_(), ITEM_COLS), unlisted: itemUnlisted_(), canWrite: hasRole_(me, ITEM_WRITE) };
  });
}

// ------------------------------------------------------------------ เพิ่ม แก้ เลิกใช้

/** รหัสถัดไปของหมวด เช่น 101-813 (ต่อจากเลขสูงสุด ไม่เติมช่องว่าง เพราะเลขที่ขาดอาจเคยใช้ในบัญชีเดิม) */
function itemNextCode_(cat) { return nextCode_(readAll_('Item'), 'item_code', cat + '-', 3); }

/** ราคากลางจากฟอร์ม: ใส่ราคาต้องมีที่มาและวันที่ · เว้นราคาว่าง = ยังไม่มีราคากลาง */
function itemRefPrice_(o, me) {
  var price = brandNumber_(o.ref_price, 'ราคากลาง');
  if (price === '') return { ref_price: '', ref_price_source: '', ref_price_date: '', ref_price_by: '' };
  if (!(price > 0)) throw new Error('ราคากลางต้องมากกว่า 0');
  var src = brandText_(o.ref_price_source, 'ที่มาของราคากลาง', 300, true), d = String(o.ref_price_date || '').substring(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('กรุณาใส่วันที่ของราคากลาง');
  if (d > todayIso_()) throw new Error('วันที่ของราคากลางเป็นวันในอนาคต');
  return { ref_price: price, ref_price_source: src, ref_price_date: d, ref_price_by: me.email };
}

/**
 * เพิ่ม (ไม่มี item_code) หรือแก้ (มี item_code) · หมวดเปลี่ยนไม่ได้หลังออกรหัส
 * ชื่อซ้ำในหมวดเดียวกันไม่รับ · แก้ชื่อแล้วชื่อในฐานยี่ห้อเปลี่ยนตาม ส่วนเอกสารและงานเดิมคงข้อความเดิม
 */
function apiItemSave(o) {
  return api_(function () {
    var me = requireRole_(ITEM_WRITE); itemMainOnly_();
    o = o || {};
    return withLock_(function () {
      prefetch_(['Item', 'Category', 'ItemBrand']);
      var code = String(o.item_code || '').trim(), cur = code ? itemByCode_(code) : null, now = nowStamp_();
      if (code && !cur) throw new Error('ไม่พบพัสดุรหัส ' + code + ' ในทะเบียน');
      var cat = cur ? String(cur.cat_code) : String(o.cat_code || '').trim();
      if (!cur && !readAll_('Category').some(function (c) { return String(c.cat_code) === cat; })) throw new Error('กรุณาเลือกหมวดพัสดุ');
      var row = { item_name: brandText_(String(o.item_name || '').replace(/\s+/g, ' '), 'ชื่อพัสดุ', 200, true), unit: brandText_(o.unit, 'หน่วยนับ', 40, true), note: brandText_(o.note, 'หมายเหตุ', 500), updated_by: me.email, updated_at: now };
      var dup = readAll_('Item').filter(function (i) { return String(i.cat_code) === cat && String(i.item_code) !== code && procItemKey_(i.item_name) === procItemKey_(row.item_name); })[0];
      if (dup) throw new Error('มีพัสดุชื่อนี้ในหมวดเดียวกันแล้ว รหัส ' + dup.item_code + (itemOff_(dup) ? ' (เลิกใช้อยู่)' : ''));
      if (!cur || Object.prototype.hasOwnProperty.call(o, 'ref_price')) {
        var rp = itemRefPrice_(o, me);
        // ราคากลางไม่เปลี่ยน = คงชื่อผู้กรอกเดิมไว้
        if (!cur || Number(cur.ref_price || 0) !== Number(rp.ref_price || 0) || String(cur.ref_price_source || '') !== rp.ref_price_source || String(cur.ref_price_date || '') !== rp.ref_price_date) Object.keys(rp).forEach(function (k) { row[k] = rp[k]; });
      }
      if (cur) {
        updateRow_('Item', cur._row, row);
        readAll_('ItemBrand').filter(function (b) { return String(b.item_code) === code && String(b.item_name) !== row.item_name; }).forEach(function (b) { updateRow_('ItemBrand', b._row, { item_name: row.item_name }); });
      } else {
        code = itemNextCode_(cat);
        row.item_code = code; row.cat_code = cat; row.active = 'TRUE'; row.created_by = me.email; row.created_at = now;
        appendRows_('Item', [row]);
      }
      bumpDataVersion_();
      var r = procClean_(itemByCode_(code)); r.result = cur ? 'updated' : 'new';
      return r;
    });
  });
}

/** เลิกใช้/กลับมาใช้ (ไม่ลบแถว งานเดิมและรหัสยังอยู่ครบ) */
function apiItemActive(code, on) {
  return api_(function () {
    var me = requireRole_(ITEM_WRITE); itemMainOnly_();
    return withLock_(function () {
      var i = itemByCode_(code);
      if (!i) throw new Error('ไม่พบพัสดุรหัส ' + code);
      updateRow_('Item', i._row, { active: on ? 'TRUE' : 'FALSE', updated_by: me.email, updated_at: nowStamp_() });
      bumpDataVersion_();
      return { item_code: String(code), active: !!on };
    });
  });
}
