/**
 * Brand.gs — ฐานยี่ห้อและราคา + ของที่เจ้าของโครงการต้องการ (รุ่น 0.6.0)
 *
 * หลัก: "รายการพัสดุ" เป็นชื่อกลาง (ลงเอกสาร) · "ยี่ห้อ" เป็นข้อมูลของคนไปซื้อ (ไม่ลงเอกสาร)
 * - ItemBrand  1 แถว = พัสดุ 1 รายการ + ยี่ห้อ + รุ่น + ร้าน พร้อมราคาและวันที่ของราคา ใช้เทียบราคา ไม่บังคับว่าต้องซื้อยี่ห้อนั้น
 * - OwnerWish  1 แถว = ของ 1 อย่างที่เจ้าของโครงการบอกไว้ก่อนซื้อ ครูทุกคนในโดเมนโรงเรียนแจ้งของตัวเองได้ เจ้าหน้าที่กรอกแทนได้
 * - ความต้องการถูกใช้ในงานไหน ดูจาก ProcItem.wish_id เสมอ (ยกเลิกงานหรือลบรายการ → กลับมารอเอง)
 */
var BRAND_WRITE = ['officer', 'head', 'admin'];
var WISH_MAX_WAITING = 200; // ต่อ 1 บัญชี กันส่งซ้ำไม่รู้จบ

/** ข้อความจากฟอร์ม: ตัดช่องว่าง จำกัดความยาว ไม่รับข้อความที่ชีตจะอ่านเป็นสูตร */
function brandText_(v, label, max, need) {
  var s = String(v === null || v === undefined ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff]/g, '').replace(/\r\n?/g, '\n').trim();
  if (need && !s) throw new Error('กรุณากรอก' + label);
  if (s.length > max) throw new Error(label + ' ยาวเกิน ' + max + ' ตัวอักษร');
  if (/^[=+@]/.test(s)) throw new Error(label + ' ห้ามขึ้นต้นด้วยเครื่องหมาย ' + s.charAt(0));
  return s;
}
function brandNumber_(v, label, need) {
  var s = String(v === null || v === undefined ? '' : v).replace(/,/g, '').trim();
  if (!s) { if (need) throw new Error('กรุณากรอก' + label); return ''; }
  if (!/^\d+(\.\d+)?$/.test(s) || Number(s) > 1e9) throw new Error(label + ' ต้องเป็นตัวเลขที่ไม่ติดลบ');
  return round2(Number(s));
}
/** พัสดุจากทะเบียน (มีรหัส) ใช้ชื่อในทะเบียนเสมอ · ไม่มีรหัส = ชื่อที่พิมพ์ */
function brandItem_(o) {
  var code = String(o.item_code || '').trim();
  if (code) {
    var it = readAll_('Item').filter(function (i) { return String(i.item_code) === code; })[0];
    if (!it) throw new Error('ไม่พบพัสดุรหัส ' + code + ' ในทะเบียน');
    return { item_code: code, item_name: String(it.item_name).trim(), unit: String(it.unit || '') };
  }
  return { item_code: '', item_name: brandText_(o.item_name, 'ชื่อรายการพัสดุ', 200, true), unit: '' };
}
/** คีย์เทียบพัสดุ: รหัส ถ้าไม่มีใช้ชื่อ (ตรรกะเดียวกับราคาล่าสุด) */
function brandItemKey_(r) { return String(r.item_code || '') ? 'C:' + r.item_code : 'N:' + procItemKey_(r.item_name); }
function brandOff_(r) { return String(r.active).toUpperCase() === 'FALSE'; }

// ------------------------------------------------------------------ อ่าน

/** ยี่ห้อที่เคยซื้อจริงจากงานในระบบ (ไม่นับงานยกเลิก) เก็บครั้งล่าสุดของแต่ละ พัสดุ+ยี่ห้อ+รุ่น — คำนวณสด ไม่ได้คัดลอกลงตาราง */
function brandBought_() {
  var procs = {}, vend = {}, last = {};
  readAll_('Vendor').forEach(function (v) { vend[v.vendor_id] = v.vendor_name + (v.branch ? ' สาขา ' + v.branch : ''); });
  readAll_('Procurement').forEach(function (p) { if (p.status !== 'void') procs[p.proc_id] = p; });
  readAll_('ProcItem').forEach(function (i) {
    var p = procs[i.proc_id];
    if (!p || !procNonEmpty_(i.brand) || !procNonEmpty_(i.description) || !(Number(i.unit_price) > 0)) return;
    var date = String(p.po_date || p.request_date || p.tor_memo_date || p.updated_at || '').substring(0, 10);
    var r = { item_code: String(i.item_code || ''), item_name: String(i.description), brand: String(i.brand), model: String(i.model || ''), unit: String(i.unit || ''), price: Number(i.unit_price),
      price_date: date, vendor_id: String(p.vendor_id || ''), shop: vend[p.vendor_id] || '', job: p.proc_no ? p.proc_no + '/' + p.fiscal_year : p.proc_id, proc_id: p.proc_id };
    var k = [brandItemKey_(r), procItemKey_(r.brand), procItemKey_(r.model), r.unit].join('|');
    if (!last[k] || r.price_date >= last[k].price_date) last[k] = r;
  });
  return Object.keys(last).map(function (k) { return last[k]; });
}

/** งานที่ใช้ความต้องการแต่ละรายการ (ไม่นับงานยกเลิก) */
function wishJobs_() {
  var procs = {}, out = {};
  readAll_('Procurement').forEach(function (p) { if (p.status !== 'void') procs[p.proc_id] = p; });
  readAll_('ProcItem').forEach(function (i) {
    var p = i.wish_id ? procs[i.proc_id] : null;
    if (p) out[i.wish_id] = { proc_id: p.proc_id, no: p.proc_no ? p.proc_no + '/' + p.fiscal_year : '', status: p.status };
  });
  return out;
}

/** ครูทั่วไปเห็นเฉพาะที่ตัวเองแจ้ง · เจ้าหน้าที่เห็นทั้งหมด */
function wishRows_(me) {
  var jobs = wishJobs_(), write = hasRole_(me, BRAND_WRITE);
  return readAll_('OwnerWish').filter(function (w) { return me.isStaff || w.created_by === me.email; }).map(function (w) {
    var o = procClean_(w); o.job = jobs[w.wish_id] || null;
    o.state = w.state === 'cancelled' ? 'cancelled' : o.job ? 'in_job' : 'waiting';
    o.can_edit = o.state !== 'cancelled' && (write || (w.created_by === me.email && o.state === 'waiting'));
    return o;
  }).sort(function (a, b) { return a.wish_id < b.wish_id ? 1 : -1; });
}

var BRAND_TABLES = ['ItemBrand', 'OwnerWish', 'Procurement', 'ProcItem', 'Vendor', 'Item', 'Users', 'Personnel', 'Config'];
/** ฐานยี่ห้อ + ที่เคยซื้อ + ความต้องการ (หน้าเว็บ/โปรแกรมโหลดครั้งเดียวใช้ทั้ง 3 หน้า) */
function apiBrandAll() {
  return api_(function () {
    prefetch_(BRAND_TABLES);
    var me = requireRole_(APP.ROLES);
    return { brands: readAll_('ItemBrand').filter(function (r) { return !itemOldRow_(r); }).map(function (r) { var o = procClean_(r); if (!me.isStaff) { delete o.created_by; delete o.updated_by; } return o; }), bought: brandBought_(), wishes: wishRows_(me), canWrite: hasRole_(me, BRAND_WRITE), isStaff: me.isStaff, me: { name: me.name, email: me.email } };
  });
}

// ------------------------------------------------------------------ ฐานยี่ห้อ

/** เพิ่ม/แก้ · พัสดุ+ยี่ห้อ+รุ่น+ร้าน ซ้ำกับแถวที่มี = อัปเดตราคาแถวนั้น (ราคาที่เก่ากว่าไม่ทับราคาใหม่กว่า) */
function apiBrandSave(o) {
  return api_(function () {
    var me = requireRole_(BRAND_WRITE);
    o = o || {};
    return withLock_(function () {
      prefetch_(['ItemBrand', 'Item', 'Vendor']);
      var it = brandItem_(o), all = readAll_('ItemBrand'), now = nowStamp_();
      var row = { item_code: it.item_code, item_name: it.item_name, brand: brandText_(o.brand, 'ยี่ห้อ', 100, true), model: brandText_(o.model, 'รุ่น', 150), spec: brandText_(o.spec, 'สเปก', 1000),
        unit: brandText_(o.unit, 'หน่วย', 40) || it.unit, price: brandNumber_(o.price, 'ราคา', true), price_date: String(o.price_date || '').substring(0, 10) || todayIso_(),
        vendor_id: String(o.vendor_id || ''), shop: brandText_(o.shop, 'ร้าน', 200), note: brandText_(o.note, 'หมายเหตุ', 500), source: brandText_(o.source, 'ที่มา', 100) || 'กรอกเอง', active: 'TRUE' };
      if (!(row.price > 0)) throw new Error('ราคาต้องมากกว่า 0');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.price_date)) throw new Error('วันที่ของราคาไม่ถูกต้อง');
      if (row.price_date > todayIso_()) throw new Error('วันที่ของราคาเป็นวันในอนาคต');
      if (row.vendor_id) {
        var v = readAll_('Vendor').filter(function (x) { return x.vendor_id === row.vendor_id; })[0];
        if (!v) throw new Error('ไม่พบผู้ขาย ' + row.vendor_id);
        row.shop = v.vendor_name + (v.branch ? ' สาขา ' + v.branch : '');
      }
      row.updated_by = me.email; row.updated_at = now;
      var key = function (r) { return [brandItemKey_(r), procItemKey_(r.brand), procItemKey_(r.model), procItemKey_(r.shop), procItemKey_(r.unit)].join('|'); };
      var same = all.filter(function (r) { return key(r) === key(row) && String(r.brand_id) !== String(o.brand_id || ''); })[0];
      var cur = o.brand_id ? all.filter(function (r) { return r.brand_id === o.brand_id; })[0] : null;
      if (o.brand_id && !cur) throw new Error('ไม่พบรายการยี่ห้อ ' + o.brand_id);
      if (cur && same) throw new Error('ซ้ำกับ ' + same.brand_id + ' (' + same.brand + ' ' + (same.shop || 'ไม่ระบุร้าน') + ') ให้แก้รายการนั้นแทน');
      if (cur) { updateRow_('ItemBrand', cur._row, row); row.brand_id = cur.brand_id; row.result = 'updated'; return row; }
      if (same) {
        if (!brandOff_(same) && String(same.price_date) > row.price_date) return { brand_id: same.brand_id, result: 'older', price: same.price, price_date: same.price_date };
        ['spec', 'note'].forEach(function (k) { if (!row[k]) delete row[k]; }); // ช่องที่ไม่ได้กรอกรอบนี้ คงของเดิม
        updateRow_('ItemBrand', same._row, row); row.brand_id = same.brand_id; row.result = 'updated'; return row;
      }
      row.brand_id = nextCode_(all, 'brand_id', 'B', 5); row.created_by = me.email; row.created_at = now;
      appendRows_('ItemBrand', [row]);
      row.result = 'new';
      return row;
    });
  });
}
/** เลิกใช้/กลับมาใช้ (ไม่ลบแถว) */
function apiBrandActive(id, on) {
  return api_(function () {
    var me = requireRole_(BRAND_WRITE);
    return withLock_(function () {
      var r = readAll_('ItemBrand').filter(function (x) { return x.brand_id === id; })[0];
      if (!r) throw new Error('ไม่พบรายการยี่ห้อ ' + id);
      updateRow_('ItemBrand', r._row, { active: on ? 'TRUE' : 'FALSE', updated_by: me.email, updated_at: nowStamp_() });
      return { brand_id: id, active: !!on };
    });
  });
}

// ------------------------------------------------------------------ ของที่เจ้าของโครงการต้องการ

function apiWishSave(o) {
  return api_(function () {
    var me = requireRole_(APP.ROLES), write = hasRole_(me, BRAND_WRITE);
    o = o || {};
    return withLock_(function () {
      prefetch_(['OwnerWish', 'Project', 'Item', 'Procurement', 'ProcItem']);
      var all = readAll_('OwnerWish'), now = nowStamp_(), cur = null;
      if (o.wish_id) {
        cur = all.filter(function (w) { return w.wish_id === o.wish_id; })[0];
        if (!cur || (!write && cur.created_by !== me.email)) throw new Error('ไม่พบรายการ ' + o.wish_id);
        if (cur.state === 'cancelled') throw new Error('รายการนี้ยกเลิกไปแล้ว');
        if (!write && wishJobs_()[cur.wish_id]) throw new Error('งานพัสดุรับรายการนี้ไปทำแล้ว ถ้าจะเปลี่ยนให้แจ้งเจ้าหน้าที่พัสดุ');
      } else if (!write && all.filter(function (w) { return w.created_by === me.email && w.state !== 'cancelled'; }).length >= WISH_MAX_WAITING) throw new Error('แจ้งไว้เกิน ' + WISH_MAX_WAITING + ' รายการแล้ว');
      var it = brandItem_(o);
      var row = { item_code: it.item_code, item_name: it.item_name, qty: brandNumber_(o.qty, 'จำนวน', true), unit: brandText_(o.unit, 'หน่วย', 40) || it.unit, brand: brandText_(o.brand, 'ยี่ห้อ', 100),
        spec: brandText_(o.spec, 'รุ่น/สเปก', 1000), strict: o.strict === 'only' ? 'only' : 'any', wish_reason: brandText_(o.wish_reason, 'เหตุผล', 1000), requester: brandText_(o.requester, 'ชื่อเจ้าของโครงการ', 150) || me.name };
      if (!(row.qty > 0)) throw new Error('จำนวนต้องมากกว่า 0');
      if (!row.brand && !row.spec) throw new Error('กรุณาบอกยี่ห้อ หรือรุ่น/สเปกที่ต้องการ อย่างน้อย 1 อย่าง');
      if (row.strict === 'only' && !row.brand) throw new Error('เลือก "ต้องยี่ห้อนี้" แล้ว กรุณากรอกยี่ห้อ');
      if (row.strict === 'only' && !row.wish_reason) throw new Error('เลือก "ต้องยี่ห้อนี้" แล้ว กรุณาบอกเหตุผล');
      var pid = String(o.project_id || '').trim();
      row.project_id = pid; row.activity_name = ''; row.project_name = '';
      if (pid && cur && String(cur.project_id) === pid) { row.activity_name = cur.activity_name; row.project_name = cur.project_name; } // กิจกรรมเดิม ไม่ตรวจซ้ำ
      else if (pid) {
        var p = readAll_('Project').filter(function (x) { return String(x.project_id) === pid; })[0];
        if (!p || String(p.active).toUpperCase() === 'FALSE') throw new Error('กิจกรรม ' + pid + ' ยังใช้จัดซื้อไม่ได้ เลือกกิจกรรมใหม่');
        row.activity_name = String(p.activity_name || ''); row.project_name = String(p.project_name || '');
      } else row.project_name = brandText_(o.project_name, 'ชื่อโครงการหรือกิจกรรม', 300, true);
      row.updated_by = me.email; row.updated_at = now;
      if (cur) { updateRow_('OwnerWish', cur._row, row); row.wish_id = cur.wish_id; return row; }
      row.wish_id = nextCode_(all, 'wish_id', 'W', 5); row.state = 'open'; row.created_by = me.email; row.created_at = now;
      appendRows_('OwnerWish', [row]);
      return row;
    });
  });
}
function apiWishCancel(id) {
  return api_(function () {
    var me = requireRole_(APP.ROLES), write = hasRole_(me, BRAND_WRITE);
    return withLock_(function () {
      prefetch_(['OwnerWish', 'Procurement', 'ProcItem']);
      var w = readAll_('OwnerWish').filter(function (x) { return x.wish_id === id; })[0];
      if (!w || (!write && w.created_by !== me.email)) throw new Error('ไม่พบรายการ ' + id);
      var j = wishJobs_()[id];
      if (j) throw new Error('รายการนี้อยู่ในงาน ' + (j.no || j.proc_id) + ' แล้ว ต้องเอาออกจากงานนั้นก่อน');
      updateRow_('OwnerWish', w._row, { state: 'cancelled', updated_by: me.email, updated_at: nowStamp_() });
      return { wish_id: id };
    });
  });
}

/**
 * รายการของงานตอนบันทึก: รับ wish_id เฉพาะที่มีอยู่จริง
 * โปรแกรมรุ่นก่อน 0.10.0 ไม่ส่ง wish_id เลย → คงของเดิมไว้ตามชื่อรายการ
 */
function wishKeep_(items, sent, curItems) {
  if (!sent.length) return;
  var knows = sent.some(function (i) { return Object.prototype.hasOwnProperty.call(i, 'wish_id'); });
  if (knows) {
    if (!items.some(function (i) { return i.wish_id; })) return;
    var ok = {}; readAll_('OwnerWish').forEach(function (w) { ok[w.wish_id] = 1; });
    items.forEach(function (i) { if (!ok[i.wish_id]) i.wish_id = ''; });
    return;
  }
  var pool = (curItems || []).filter(function (i) { return i.wish_id; });
  items.forEach(function (i) {
    for (var n = 0; n < pool.length; n++) if (procItemKey_(pool[n].description) === procItemKey_(i.description)) { i.wish_id = pool.splice(n, 1)[0].wish_id; return; }
  });
}

/** ประตูที่ 2 (โปรแกรม .exe): action "brand" */
function brandGateway_(req) {
  var fn = { all: apiBrandAll, save: apiBrandSave, active: apiBrandActive, wish_save: apiWishSave, wish_cancel: apiWishCancel }[String(req.op || '')];
  if (!fn) throw gwErr_('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง brand "' + req.op + '"');
  return gwUnwrap_(fn.apply(null, (req.args || []).slice(0, 2)));
}

/** ติดตั้งรุ่น 0.6.0 (กด Run ครั้งเดียวก่อน Deploy ทำซ้ำได้): สำรองฐานข้อมูล → เพิ่มตาราง/คอลัมน์ ไม่แตะข้อมูลเดิม */
function setupBrands() { return setupPlanning(); }
