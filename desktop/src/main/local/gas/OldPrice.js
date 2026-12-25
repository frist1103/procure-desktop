/**
 * OldPrice.js — นำราคาและร้านค้าจากระบบบัญชีรับ-จ่ายเดิมเข้าโปรแกรม (ทำครั้งเดียว รันซ้ำได้)
 * อ่านไฟล์ "เทียบข้อมูลพัสดุ ระบบเดิมกับโปรแกรม.xlsx" ที่ผู้ใช้เลือกเอง ไม่มีข้อมูลโรงเรียนในตัวโปรแกรม
 * - แผ่น "ราคาจากระบบเดิม" เฉพาะแถวที่ผลตรวจเป็น นำเข้าได้ · แผ่น "ราคาที่ต้องตรวจ" เฉพาะแถวที่กรอกราคาที่ถูกต้องแล้ว · แผ่น "ร้านค้าที่ยังไม่มี"
 * - เก็บใน ItemBrand โดยไม่มียี่ห้อ รหัสแถว OLD-<รหัสพัสดุ> จึงไม่ซ้ำเมื่อนำเข้าอีกครั้ง และติดไปกับการส่งขึ้นเว็บและการย้ายเครื่องตามปกติ
 * - ใช้แสดงเฉพาะพัสดุที่ยังไม่มีราคาในโปรแกรม (ดู itemPriceOf_ ใน Items.js) งานจัดซื้อและฐานยี่ห้อมาก่อนเสมอ
 */
function oldPriceSheet_(sheets, name, need) {
  var s = sheets.filter(function (x) { return String(x.name).trim() === name; })[0]; if (!s) return null;
  var h = -1; s.rows.some(function (r, i) { var t = (r || []).map(function (c) { return String(c === null || c === undefined ? '' : c).trim(); }); if (need.every(function (n) { return t.indexOf(n) >= 0; })) { h = i; return true; } return i > 20; });
  if (h < 0) return null; var head = s.rows[h].map(function (c) { return String(c === null || c === undefined ? '' : c).trim(); });
  return s.rows.slice(h + 1).map(function (r, i) { var o = { _at: h + i + 2 }; head.forEach(function (k, j) { if (k) o[k] = r && r[j] !== undefined && r[j] !== null ? r[j] : ''; }); return o; }).filter(function (o) { return Object.keys(o).some(function (k) { return k !== '_at' && procNonEmpty_(o[k]); }); });
}
function oldPriceNum_(v) { var t = String(v === null || v === undefined ? '' : v).replace(/[,\s]/g, ''); return t !== '' && isFinite(Number(t)) ? Number(t) : NaN; }
/** ทศนิยม 4 ตำแหน่ง (ราคาน้ำมันต่อลิตรในระบบเดิมมี 4 ตำแหน่ง) */
function oldPriceR_(n) { return Math.round(n * 10000) / 10000; }
/** o = { b64, commit } · ไม่ใส่ commit = ตรวจอย่างเดียว */
function apiItemOldPrices(o) {
  return api_(function () {
    var me = requireRole_(ITEM_WRITE); itemMainOnly_(); o = o || {};
    return withLock_(function () {
      var max = PLAN_MAX.rows, sheets; try { PLAN_MAX.rows = 30000; sheets = planReadXlsx_(Utilities.newBlob(Utilities.base64Decode(o.b64))); } finally { PLAN_MAX.rows = max; }
      var P = oldPriceSheet_(sheets, 'ราคาจากระบบเดิม', ['รหัส', 'หน่วยนับ', 'ราคาล่าสุด', 'วันที่รับล่าสุด', 'ผลตรวจ']);
      if (!P) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์เทียบข้อมูลพัสดุ ไม่พบแผ่น "ราคาจากระบบเดิม"');
      var K = oldPriceSheet_(sheets, 'ราคาที่ต้องตรวจ', ['รหัส', 'ราคาที่ถูกต้อง']) || [], V = oldPriceSheet_(sheets, 'ร้านค้าที่ยังไม่มี', ['ชื่อร้านค้า']) || [];
      var items = {}, cur = {}, idx = itemPriceIndex_(), fixed = {}, seen = {}, bad = [], R = [], wait = 0, own = 0, same = 0, now = nowStamp_();
      readAll_('Item').forEach(function (i) { items[String(i.item_code)] = i; }); readAll_('ItemBrand').forEach(function (b) { if (itemOldRow_(b)) cur[String(b.item_code)] = b; });
      K.forEach(function (k) { if (procNonEmpty_(k['ราคาที่ถูกต้อง'])) fixed[String(k['รหัส']).trim()] = k; });
      P.forEach(function (p) {
        var code = String(p['รหัส']).trim(), it = items[code], f = fixed[code], ok = String(p['ผลตรวจ']).trim() === 'นำเข้าได้';
        var no = function (why) { bad.push({ at: p._at, code: code, name: String(p['รายการ'] || ''), why: why }); };
        if (!ok && !f) { wait++; return; }
        if (seen[code]) return no('รหัสซ้ำในไฟล์'); seen[code] = 1;
        if (!it) return no('ไม่มีรหัสนี้ในทะเบียนพัสดุ');
        if (procItemKey_(it.unit) !== procItemKey_(p['หน่วยนับ'])) return no('หน่วยนับในทะเบียนเป็น ' + (it.unit || 'ว่าง') + ' ในไฟล์เป็น ' + p['หน่วยนับ']);
        var price = oldPriceNum_(f ? f['ราคาที่ถูกต้อง'] : p['ราคาล่าสุด']), avg = f ? NaN : oldPriceNum_(p['ราคาเฉลี่ย']), n = f ? NaN : oldPriceNum_(p['รับเข้า (ครั้ง)']), d = stockCellDate_(p['วันที่รับล่าสุด']);
        if (!(price > 0)) return no('ราคาไม่ถูกต้อง'); if (!d || d > todayIso_()) return no('อ่านวันที่ไม่ได้');
        var row = { brand_id: 'OLD-' + code, item_code: code, item_name: String(it.item_name), brand: '', model: '', spec: '', unit: String(it.unit || ''), price: oldPriceR_(price), price_date: d, vendor_id: '', shop: String(p['ร้านค้าล่าสุด'] || '').replace(/\s+/g, ' ').trim().substring(0, 200),
          note: avg > 0 && n > 0 ? 'ราคาเฉลี่ย ' + round2(avg) + ' จากการรับเข้า ' + n + ' ครั้ง' : f ? 'แก้ราคาตามที่ตรวจแล้ว' : '', source: ITEM_OLD_SOURCE, active: 'TRUE' };
        if ((idx['C:' + code] || []).concat(idx['N:' + procItemKey_(it.item_name)] || []).some(function (x) { return !x.old; })) own++;
        var c = cur[code], diff = !c || ['price', 'price_date', 'shop', 'unit', 'note'].some(function (k) { return String(k === 'price' ? Number(c[k]) : c[k] === undefined || c[k] === null ? '' : c[k]) !== String(row[k]); }) || brandOff_(c);
        if (!diff) { same++; return; } R.push({ row: row, cur: c });
      });
      Object.keys(fixed).forEach(function (c) { if (!seen[c]) bad.push({ at: fixed[c]._at, code: c, name: String(fixed[c]['รายการ'] || ''), why: 'ไม่พบรหัสนี้ในแผ่นราคาจากระบบเดิม' }); });
      var all = readAll_('Vendor').slice(), have = {}, nv = []; all.forEach(function (v) { have[procItemKey_(v.vendor_name)] = 1; });
      V.forEach(function (v) { var n = String(v['ชื่อร้านค้า']).replace(/\s+/g, ' ').trim(), k = procItemKey_(n); if (!n || have[k]) return; have[k] = 1; nv.push(n); });
      var fresh = R.filter(function (x) { return !x.cur; }).length, out = { add: fresh, change: R.length - fresh, same: same, own: own, wait: wait, bad: bad, vendors: nv, sample: R.slice(0, 5).map(function (x) { return { code: x.row.item_code, name: x.row.item_name, unit: x.row.unit, price: x.row.price, date: x.row.price_date, shop: x.row.shop }; }) };
      if (!o.commit) return out;
      R.forEach(function (x) { x.row.updated_by = me.email; x.row.updated_at = now; if (x.cur) updateRow_('ItemBrand', x.cur._row, x.row); else { x.row.created_by = me.email; x.row.created_at = now; } });
      if (fresh) appendRows_('ItemBrand', R.filter(function (x) { return !x.cur; }).map(function (x) { return x.row; }));
      if (nv.length) appendRows_('Vendor', nv.map(function (n) { var id = nextCode_(all, 'vendor_id', 'V', 4), v = { vendor_id: id, vendor_name: n, branch: '', vendor_type: guessVendorType_(n), active: 'TRUE', legacy_name: n, note: 'นำเข้าจากระบบเดิม', updated_at: now }; all.push(v); return v; }));
      if (R.length || nv.length) bumpDataVersion_();
      return out;
    });
  });
}
/** เลิกใช้ราคาที่นำเข้าทั้งหมด (นำเข้าใหม่ได้) · ร้านค้าที่เพิ่มแล้วคงไว้ */
function apiItemOldPricesUndo() {
  return api_(function () {
    var me = requireRole_(ITEM_WRITE); itemMainOnly_();
    return withLock_(function () { var n = 0, now = nowStamp_(); readAll_('ItemBrand').forEach(function (b) { if (!itemOldRow_(b) || brandOff_(b)) return; updateRow_('ItemBrand', b._row, { active: 'FALSE', updated_by: me.email, updated_at: now }); n++; }); if (n) bumpDataVersion_(); return { removed: n }; });
  });
}
