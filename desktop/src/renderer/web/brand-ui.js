/* BrandUI — ฐานยี่ห้อและราคา · ของที่เจ้าของโครงการต้องการ · ตัวช่วยของหน้างานจัดซื้อ
 * ใช้ชุดเดียวกันทั้งเว็บ (BrandUI.html) และโปรแกรม (web/brand-ui.js) — เรียกผ่าน window.App เท่านั้น
 * ยี่ห้อเป็นข้อมูลของคนไปซื้อ ใช้เทียบราคา ไม่บังคับ และไม่ลงเอกสาร */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, run = A.run, toast = A.toast;
  var D = null, loading = null, hook = null;
  function U() { return window.ProcUI; }
  function money(n) { return window.PlanUI.money(n); }
  function nz(v) { return !(v === null || v === undefined || String(v).trim() === ''); }
  function num(v) { var n = Number(String(v === undefined || v === null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; }
  function norm(s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  var MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function thd(s) { var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Number(m[3]) + ' ' + MON[m[2] - 1] + ' ' + (Number(m[1]) + 543) : ''; }
  function per(r) { return money(r.price) + (r.unit ? ' / ' + r.unit : ''); }
  function join(a, sep) { return a.filter(nz).join(sep || ' · '); }
  function off(r) { return String(r.active).toUpperCase() === 'FALSE'; }

  function load() {
    if (loading) return loading;
    loading = run('apiBrandAll').then(function (d) { D = d; loading = null; if (hook) hook(); return d; }, function (e) { loading = null; throw e; });
    return loading;
  }

  // ================================================================ ตัวช่วยของหน้างานจัดซื้อ
  function sameItem(r, row) { return (nz(row.item_code) && String(r.item_code) === String(row.item_code)) || norm(r.item_name) === norm(row.description); }
  /** ราคาอ้างอิงของพัสดุนี้: จากฐาน + ที่เคยซื้อจริง (ไม่นับงานที่เปิดอยู่) เรียงถูกไปแพง */
  function refs(row, selfId) {
    if (!D || !row || !(nz(row.item_code) || nz(row.description))) return [];
    var base = D.brands.filter(function (r) { return !off(r) && sameItem(r, row); }).map(function (r) { return { r: r, from: 'ฐานราคา' }; });
    var sig = function (r) { return [norm(r.brand), norm(r.model), norm(r.unit), num(r.price)].join('|'); }, have = {};
    base.forEach(function (x) { have[sig(x.r)] = 1; });
    return base.concat(D.bought.filter(function (r) { return r.proc_id !== selfId && sameItem(r, row) && !have[sig(r)]; }).map(function (r) { return { r: r, from: 'งาน ' + r.job }; }))
      .sort(function (a, b) { return norm(a.r.unit) === norm(b.r.unit) ? num(a.r.price) - num(b.r.price) : norm(a.r.unit) < norm(b.r.unit) ? -1 : 1; });
  }
  function brandNames(row, selfId) { var s = {}, out = []; refs(row, selfId).forEach(function (x) { var k = norm(x.r.brand); if (!s[k]) { s[k] = 1; out.push(x.r.brand); } }); return out; }
  /** ยี่ห้อและราคาของแถวนี้ยังไม่อยู่ในฐาน → ปุ่มเก็บ */
  function keepHtml(row, i, canEdit) {
    if (!D || !canEdit || !D.canWrite || !nz(row.brand) || !nz(row.description) || !(num(row.unit_price) > 0)) return '';
    var known = D.brands.some(function (r) { return !off(r) && sameItem(r, row) && norm(r.brand) === norm(row.brand) && norm(join([r.model, r.spec])) === norm(row.model) && num(r.price) === num(row.unit_price) && norm(r.unit) === norm(row.unit); });
    return known ? '' : '<button type="button" class="btn small" data-brand-keep="' + i + '">บันทึกยี่ห้อและราคานี้ไว้ใช้ครั้งต่อไป</button>';
  }
  /** ย้ายชื่อยี่ห้อออกจากชื่อรายการ (ซึ่งลงเอกสาร) ไปไว้ช่องยี่ห้อ */
  function moveBrand(row, brand) {
    var body = String(brand).replace(/\s/g, '').split('').map(function (c) { return c.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }).join('\\s*');
    var t = String(row.description || '').replace(new RegExp('(ยี่ห้อ\\s*)?' + body, 'ig'), ' ').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
    if (t) { row.description = t; row.item_code = ''; }
    if (!nz(row.brand)) row.brand = brand;
  }
  /** ใช้ยี่ห้อจากรายการเทียบราคา: ราคาที่กรอกไว้แล้วไม่ถูกทับ */
  function applyRef(row, n, selfId) {
    var x = refs(row, selfId)[n]; if (!x) return '';
    var r = x.r; row.brand = r.brand; row.model = join([r.model, r.spec]);
    if (!nz(row.unit) && nz(r.unit)) row.unit = r.unit;
    if (norm(row.unit) !== norm(r.unit)) return 'ระบุยี่ห้อแล้ว ราคาอ้างอิงเป็นหน่วย "' + (r.unit || 'ไม่ระบุ') + '" จึงไม่ได้กรอกราคาให้';
    if (!nz(row.unit_price)) { row.unit_price = String(r.price); return 'ระบุยี่ห้อและราคาแล้ว แก้ไขได้'; }
    return num(row.unit_price) === num(r.price) ? 'ระบุยี่ห้อแล้ว' : 'ระบุยี่ห้อแล้ว ราคาที่กรอกไว้คงเดิม';
  }
  /** ราคาของยี่ห้อที่ระบุไว้ในแถว (หน่วยเดียวกัน) */
  function priceOf(row, selfId) {
    var hit = refs(row, selfId).filter(function (x) { return norm(x.r.brand) === norm(row.brand) && (!nz(row.unit) || norm(x.r.unit) === norm(row.unit)); });
    return hit.length ? hit[0].r : null;
  }
  function keepRow(row, vendor, date) {
    return run('apiBrandSave', { item_code: row.item_code, item_name: row.description, brand: row.brand, model: row.model, unit: row.unit, price: num(row.unit_price), vendor_id: vendor ? vendor.vendor_id : '',
      price_date: date && date <= today() ? date : today(), source: 'จากหน้างานจัดซื้อ' }).then(function (r) { return load().then(function () { return r; }); });
  }

  /** ความต้องการที่ยังรอ ของกิจกรรม/โครงการนี้ขึ้นก่อน · used = ที่ใส่ในงานที่เปิดอยู่แล้ว */
  function waiting(P, used) {
    if (!D) return [];
    var me = norm(String(P.project_name || '').replace(/^ที่\s*/, ''));
    return D.wishes.filter(function (w) { return w.state === 'waiting' && used.indexOf(w.wish_id) < 0; }).map(function (w) {
      return { w: w, mine: nz(w.project_id) ? String(w.project_id) === String(P.project_id || '') : !!me && norm(String(w.project_name).replace(/^(โครงการ|ที่)\s*/, '')) === me };
    }).sort(function (a, b) { return a.mine === b.mine ? 0 : a.mine ? -1 : 1; });
  }
  function wish(id) { return D && id ? D.wishes.filter(function (w) { return w.wish_id === id; })[0] || null : null; }
  function strictText(w) { return w.strict === 'only' ? 'ขอยี่ห้อนี้เท่านั้น' : 'ใช้ยี่ห้ออื่นที่เทียบเท่าได้'; }
  function wantHtml(id) {
    var w = wish(id); if (!w) return id ? '<div class="br-want">มาจากรายการที่เจ้าของโครงการแจ้งไว้ (' + esc(id) + ')</div>' : '';
    return '<div class="br-want"><b>' + esc(w.requester) + '</b> ยี่ห้อที่ขอ: ' + esc(join([w.brand, w.spec])) + ' · ' + strictText(w) + (w.wish_reason ? '<br>เหตุผล: ' + esc(w.wish_reason) : '') +
      (w.strict === 'only' ? '<br><b>การซื้อเจาะจงยี่ห้อ ต้องให้หัวหน้าเจ้าหน้าที่พัสดุตรวจสอบระเบียบและบันทึกเหตุผลก่อน</b>' : '') + '</div>';
  }
  /** กล่องเลือกความต้องการ → รายการของงาน */
  function pickWishes(P, used) {
    var list = waiting(P, used);
    return U().modal({ title: 'พัสดุที่เจ้าของโครงการต้องการ', wide: true,
      html: '<p class="muted small" style="margin:0 0 8px">ชื่อรายการเป็นชื่อกลางและปรากฏในเอกสาร ส่วนยี่ห้อ คุณลักษณะ และเหตุผล แสดงเฉพาะในข้อมูลประกอบการจัดซื้อ</p>' + ['1', ''].map(function (m) {
        var part = list.filter(function (x) { return x.mine === !!m; }); if (!part.length) return '';
        return '<b class="small">' + (m ? 'ของกิจกรรมนี้' : 'ของกิจกรรมหรือโครงการอื่น') + '</b>' + part.map(function (x) {
          var w = x.w; return '<label class="br-pick"><input type="checkbox" value="' + esc(w.wish_id) + '"' + (m ? ' checked' : '') + '><span><b>' + esc(w.item_name) + '</b> ' + esc(money(w.qty) + ' ' + w.unit) + '<br>' + esc(join([w.brand, w.spec])) + ' · ' + strictText(w) +
            '<br><span class="muted small">' + esc(join([w.requester, w.activity_name || w.project_name])) + '</span></span></label>';
        }).join('');
      }).join(''),
      buttons: [{ label: 'ยกเลิก', value: null }, { label: 'นำไปใช้ในรายการ', value: true, cls: 'primary' }],
      collect: function (bg) {
        var ids = Array.prototype.filter.call(bg.querySelectorAll('.br-pick input'), function (c) { return c.checked; }).map(function (c) { return c.value; });
        if (!ids.length) { toast('ยังไม่ได้เลือกรายการ', true); return false; }
        return ids;
      } }).then(function (ids) {
      return (ids || []).map(wishRow);
    });
  }
  /** คำขอ → รายการของงาน */
  function wishRow(id) {
        var w = wish(id); if (!w) return null;
        return { description: w.item_name, item_code: w.item_code || '', qty: String(w.qty), unit: w.unit, brand: w.brand, model: w.spec, buy_note: strictText(w) + (w.wish_reason ? ' เหตุผล: ' + w.wish_reason : ''), wish_id: id };
  }

  /** คำที่เป็นยี่ห้อในข้อความที่จะลงเอกสาร · texts = [[ชื่อช่อง, ข้อความ]] · ยี่ห้อภาษาไทยดูเฉพาะของรายการในงานนี้ (กันคำทั่วไป เช่น "ช้าง") */
  function leaks(items, texts, selfId) {
    var words = {}, add = function (b, all) { b = String(b || '').replace(/^ยี่ห้อ\s*/, '').trim(); if (b.length >= 2 && (!all || /^[\x20-\x7e]+$/.test(b))) words[norm(b)] = b; };
    items.forEach(function (i) { add(i.brand); refs(i, selfId).forEach(function (x) { add(x.r.brand); }); });
    if (D) { D.brands.forEach(function (r) { if (!off(r)) add(r.brand, true); }); D.bought.forEach(function (r) { add(r.brand, true); }); }
    var out = [], seen = {};
    Object.keys(words).forEach(function (k) {
      var body = k.replace(/\s/g, '').split('').map(function (c) { return c.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }).join('\\s*');
      var re = new RegExp(/^[\x20-\x7e]+$/.test(k) ? '(^|[^a-z0-9])' + body + '(?![a-z0-9])' : body, 'i');
      texts.forEach(function (t) { var key = t[0] + '|' + k; if (!seen[key] && re.test(String(t[1] || ''))) { seen[key] = 1; out.push({ where: t[0], brand: words[k] }); } });
    });
    return out;
  }
  function leakHtml(list, canEdit) {
    if (!list.length) return '';
    var by = {}; list.forEach(function (x) { (by[x.brand] = by[x.brand] || []).push(x.where); });
    return '<div class="banner warn" role="status"><b>มีชื่อยี่ห้อในข้อความที่จะปรากฏในเอกสาร</b><br>' + Object.keys(by).map(function (b) { return '"' + esc(b) + '" ในช่อง ' + esc(by[b].join(', ')) + (canEdit ? by[b].map(function (w) { var m = w.match(/^รายการที่ (\d+)$/); return m ? ' <button type="button" class="btn small" data-brand-move="' + (m[1] - 1) + ':' + esc(b) + '">ย้ายไปช่องยี่ห้อ' + (by[b].length > 1 ? ' รายการที่ ' + m[1] : '') + '</button>' : ''; }).join('') : ''); }).join('<br>') + '<br>เอกสารราชการไม่ควรระบุยี่ห้อ ให้ใช้ชื่อกลางแทน</div>';
  }

  // ================================================================ ฟอร์ม
  function fld(id, label, inner, cls, help) { return '<div class="fld ' + (cls || '') + '"><label for="' + id + '">' + label + '</label>' + (help ? '<span class="help' + (help === '&nbsp;' ? ' sp' : '') + '">' + help + '</span>' : '') + inner + '</div>'; }
  function inp(id, v, o) { o = o || {}; return '<input class="p-in' + (o.num ? ' num' : '') + '" id="' + id + '" value="' + esc(v) + '"' + (o.num ? ' inputmode="decimal"' : '') + (o.type ? ' type="' + o.type + '"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>'; }
  function area(id, v, ph) { return '<textarea class="p-in" id="' + id + '" rows="2" placeholder="' + esc(ph || '') + '">' + esc(v) + '</textarea>'; }
  /** ช่องพัสดุ: เลือกจากทะเบียน (ได้รหัส) หรือพิมพ์ชื่อกลางเอง · ST = ที่เก็บค่าที่เลือก */
  function bindItem(el, ST, onPick) {
    U().combo(el, { source: function () { return A.rowsOf(A.S.ref && A.S.ref.items); }, text: function (i) { return i.item_name; }, sub: function (i) { return join([i.item_code, i.unit]); },
      onPick: function (i) { el.value = i.item_name; ST.item_code = String(i.item_code); ST.description = i.item_name; if (onPick) onPick(i); }, empty: 'ไม่มีในทะเบียน ใช้ชื่อที่พิมพ์ได้' });
    el.addEventListener('input', function () { ST.item_code = ''; ST.description = el.value; });
  }
  function v(id) { var el = $(id); return el ? el.value.trim() : ''; }

  // ================================================================ หน้า "ยี่ห้อและราคา"
  var BQ = '', BOFF = false;
  function brandForm(r) {
    r = r || {}; var ST = { item_code: String(r.item_code || ''), description: r.item_name || '' }, vend = r.vendor_id || '';
    return U().modal({ title: r.brand_id ? 'แก้ไขยี่ห้อและราคา' : 'เพิ่มยี่ห้อและราคา', wide: true,
      html: '<div class="br-form">' + fld('bf-item', 'รายการพัสดุ', inp('bf-item', r.item_name || '', { ph: 'พิมพ์เพื่อค้นหาในทะเบียน' }), 'wide', 'ชื่อกลาง ไม่ระบุยี่ห้อ เช่น กระดาษ A4 80 แกรม') +
        fld('bf-brand', 'ยี่ห้อ', inp('bf-brand', r.brand || '')) + fld('bf-model', 'รุ่น', inp('bf-model', r.model || '')) + fld('bf-spec', 'คุณลักษณะ', area('bf-spec', r.spec || ''), 'wide') +
        fld('bf-price', 'ราคาต่อหน่วย (บาท)', inp('bf-price', r.price || '', { num: true }), 's4') + fld('bf-unit', 'หน่วย', inp('bf-unit', r.unit || ''), 's4') + fld('bf-date', 'วันที่ของราคา', inp('bf-date', r.price_date || today(), { type: 'date' }), 's4') +
        fld('bf-shop', 'ร้านค้า', inp('bf-shop', r.shop || '', { ph: 'เลือกจากทะเบียนผู้ขาย หรือพิมพ์ชื่อร้านค้า' })) + fld('bf-note', 'หมายเหตุ', inp('bf-note', r.note || '')) + '</div>',
      buttons: [{ label: 'ยกเลิก', value: null }, { label: 'บันทึก', value: true, cls: 'primary' }],
      onOpen: function (bg) {
        if (A.dates) A.dates.enhance(bg);
        bindItem($('bf-item'), ST, function (i) { if (!v('bf-unit')) $('bf-unit').value = i.unit || ''; });
        U().combo($('bf-shop'), { source: function () { return A.rowsOf(A.S.ref && A.S.ref.vendors); }, text: function (x) { return x.vendor_name + (x.branch ? ' สาขา ' + x.branch : ''); }, sub: function (x) { return join([x.vendor_id, x.province]); },
          onPick: function (x) { $('bf-shop').value = x.vendor_name + (x.branch ? ' สาขา ' + x.branch : ''); vend = x.vendor_id; }, hideEmpty: true });
        $('bf-shop').addEventListener('input', function () { vend = ''; });
      },
      collect: function () {
        return run('apiBrandSave', { brand_id: r.brand_id || '', item_code: ST.item_code, item_name: v('bf-item'), brand: v('bf-brand'), model: v('bf-model'), spec: v('bf-spec'), price: v('bf-price'), unit: v('bf-unit'), price_date: v('bf-date'),
          vendor_id: vend, shop: v('bf-shop'), note: v('bf-note'), source: r.source || '' });
      } }).then(function (x) {
      if (!x) return;
      toast(x.result === 'older' ? 'ฐานราคามีราคาที่ใหม่กว่าอยู่แล้ว (' + money(x.price) + ' บาท ' + thd(x.price_date) + ') จึงไม่เปลี่ยน' : x.result === 'new' ? 'เพิ่มเข้าฐานราคาแล้ว' : 'ปรับปรุงราคาแล้ว');
      return load().then(drawBrand);
    }).catch(function (e) { toast(e.message, true); });
  }
  function drawBrand() {
    var root = $('page-brand'); if (!root || !D) return;
    var q = norm(BQ), hit = function (r) { return !q || q.split(' ').every(function (w) { return norm(join([r.item_code, r.item_name, r.brand, r.model, r.spec, r.shop], ' ')).indexOf(w) >= 0; }); };
    var inBase = {}, sig = function (r) { return [norm(r.item_name), norm(r.brand), norm(r.model), norm(r.unit)].join('|'); };
    D.brands.forEach(function (r) { if (!off(r)) inBase[sig(r)] = 1; });
    var rows = D.brands.filter(function (r) { return (BOFF || !off(r)) && hit(r); }).map(function (r) { return { r: r }; })
      .concat(D.bought.map(function (r, i) { return { r: r, i: i, got: 1 }; }).filter(function (x) { return !inBase[sig(x.r)] && hit(x.r); }))
      .sort(function (a, b) { return norm(a.r.item_name) < norm(b.r.item_name) ? -1 : norm(a.r.item_name) > norm(b.r.item_name) ? 1 : num(a.r.price) - num(b.r.price); });
    var last = null;
    var html = (A.S.draftMode ? A.viewNote() : '') + '<div class="p-head"><h2>ยี่ห้อและราคา ' + rows.length + ' รายการ</h2><input class="search" id="br-q" type="search" placeholder="ค้นหาพัสดุ ยี่ห้อ หรือร้านค้า" aria-label="ค้นหายี่ห้อ" value="' + esc(BQ) + '"><label class="small"><input type="checkbox" id="br-off"' + (BOFF ? ' checked' : '') + '> แสดงที่เลิกใช้</label>' + (D.canWrite ? '<button class="btn primary" data-b="add">เพิ่มยี่ห้อและราคา</button>' : '') + '</div>' +
      '<p class="muted small br-note">ใช้เทียบราคาก่อนซื้อ ไม่กำหนดว่าต้องซื้อยี่ห้อใด และไม่ปรากฏในเอกสาร</p>' +
      (rows.length ? '<table class="jobs"><thead><tr><th>พัสดุ</th><th>ยี่ห้อ รุ่น คุณลักษณะ</th><th class="num">ราคา (บาท)</th><th>ร้านค้า</th><th>วันที่ของราคา</th><th></th></tr></thead><tbody>' + rows.slice(0, 500).map(function (x) {
        var r = x.r, first = norm(r.item_name) !== last; last = norm(r.item_name);
        return '<tr' + (off(r) ? ' class="br-off"' : '') + '><td>' + (first ? A.link('item', window.LinkUI.itemKey(r), r.item_name) + (r.item_code ? '<div class="muted small">' + esc(r.item_code) + '</div>' : '') : '') + '</td><td><b>' + esc(r.brand) + '</b> ' + esc(r.model || '') +
          (r.spec ? '<div class="muted small">' + esc(r.spec) + '</div>' : '') + (r.note ? '<div class="muted small">' + esc(r.note) + '</div>' : '') + '</td><td class="num">' + esc(per(r)) + '</td><td>' + (r.vendor_id ? A.link('vendor', r.vendor_id, r.shop) : esc(r.shop || '—')) + '</td><td>' + esc(thd(r.price_date)) +
          (x.got ? '<div class="muted small">จากงาน ' + esc(r.job) + '</div>' : '') + '</td><td class="br-act">' + (!D.canWrite ? '' : x.got ? '<button class="btn small" data-b="take" data-i="' + x.i + '">บันทึกเข้าฐานราคา</button>' :
          off(r) ? '<button class="btn small" data-b="on" data-id="' + esc(r.brand_id) + '">เปิดใช้อีกครั้ง</button>' : '<button class="btn small" data-b="edit" data-id="' + esc(r.brand_id) + '">แก้ไข</button><button class="btn small" data-b="off" data-id="' + esc(r.brand_id) + '">เลิกใช้</button>') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">' + (q ? 'ไม่พบ' : 'ยังไม่มียี่ห้อในฐานราคา' + (D.canWrite ? ' กด “เพิ่มยี่ห้อและราคา” เพื่อเริ่ม' : '')) + '</p>');
    keepFocus(root, html, 'br-q');
  }
  function keepFocus(root, html, id) {
    var a = document.activeElement, p = a && a.id === id ? a.selectionStart : -1, sc = root.scrollTop;
    root.innerHTML = html; root.scrollTop = sc;
    if (p >= 0 && $(id)) { $(id).focus(); try { $(id).setSelectionRange(p, p); } catch (e) { /* ไม่เป็นไร */ } }
  }
  function one(id) { return D.brands.filter(function (r) { return r.brand_id === id; })[0]; }

  // ================================================================ หน้า "ของที่ต้องการ"
  var W = null, WQ = '', WF = 'waiting', saving = false, FORM = false; // W = ฟอร์มที่กำลังกรอก
  function blankWish(w) { w = w || {}; return { wish_id: '', project_id: w.project_id || '', activity_name: w.activity_name || '', project_name: w.project_name || '', requester: w.requester || (D && !D.canWrite && D.me.name.indexOf('@') < 0 ? D.me.name : ''), item_code: '', description: '', qty: '1', unit: '', brand: '', spec: '', strict: 'any', wish_reason: '' }; }
  function readWish() {
    if (!$('wf-item')) return;
    W.project_name = W.project_id ? W.project_name : v('wf-plan'); W.requester = v('wf-req'); W.description = v('wf-item'); W.qty = v('wf-qty'); W.unit = v('wf-unit'); W.brand = v('wf-brand'); W.spec = v('wf-spec'); W.wish_reason = v('wf-reason');
    var s = document.querySelector('input[name=wf-strict]:checked'); W.strict = s ? s.value : 'any';
  }
  function wishRefs() {
    var list = refs({ item_code: W.item_code, description: W.description }).slice(0, 6);
    return list.length ? '<div class="h">ราคาอ้างอิงของพัสดุนี้ กด "เลือก" เพื่อระบุยี่ห้อและคุณลักษณะ</div>' + list.map(function (x, n) {
      return '<div class="r"><span><b>' + esc(x.r.brand) + '</b> ' + esc(join([x.r.model, x.r.spec])) + '</span><span class="pr">' + esc(per(x.r)) + '</span><span class="muted small">' + esc(join([x.r.shop, thd(x.r.price_date)])) + '</span><button type="button" class="btn small" data-w="ref" data-n="' + n + '">เลือก</button></div>';
    }).join('') : '';
  }
  function drawWish() {
    var root = $('page-wish'); if (!root || !D) return;
    if (!W) W = blankWish();
    var q = norm(WQ), rows = D.wishes.filter(function (w) { return (WF === 'all' || w.state === WF) && (!q || norm(join([w.wish_id, w.item_name, w.brand, w.spec, w.requester, w.activity_name, w.project_name], ' ')).indexOf(q) >= 0); });
    var ST = { waiting: ['รอดำเนินการ', 'warn'], in_job: ['อยู่ในงานแล้ว', 'ok'], cancelled: ['ยกเลิก', ''] }, PS = { draft: 'ร่าง', requested: 'ขอซื้อแล้ว', ordered: 'สั่งซื้อแล้ว', inspected: 'ตรวจรับแล้ว', issued: 'เบิกแล้ว' };
    var staff = D.isStaff, nWait = D.wishes.filter(function (w) { return w.state === 'waiting'; }).length;
    var ro = !!A.S.draftMode, html = window.InboxUI.html() + '<div class="p-head"><h2>' + (staff ? (nWait ? 'คำขอที่รอจัดซื้อ ' + nWait + ' รายการ' : 'ไม่มีคำขอค้าง') : 'รายการที่ฉันแจ้งไว้') + '</h2><input class="search" id="ws-q" type="search" placeholder="ค้นหาพัสดุ หรือชื่อผู้ขอ" aria-label="ค้นหาคำขอ" value="' + esc(WQ) + '"><select id="ws-f" aria-label="สถานะ">' +
      [['waiting', 'รอจัดซื้อ'], ['in_job', 'อยู่ในงานแล้ว'], ['all', 'ทั้งหมด']].map(function (f) { return '<option value="' + f[0] + '"' + (WF === f[0] ? ' selected' : '') + '>' + f[1] + '</option>'; }).join('') + '</select>' + (FORM || ro ? '' : '<button type="button" class="btn" data-w="open">' + (staff ? 'บันทึกคำขอแทนครู' : 'แจ้งพัสดุที่ต้องการ') + '</button>') + '</div>' + (ro ? A.viewNote() : '') +
      (FORM && !ro ? '<section class="card" id="wish-form"><h3>' + (W.wish_id ? 'แก้ไขคำขอ' : 'บันทึกคำขอใหม่') + '</h3><div class="br-form">' +
      fld('wf-plan', 'กิจกรรมหรือโครงการ', inp('wf-plan', W.project_id ? W.activity_name : W.project_name, { ph: 'พิมพ์เพื่อค้นหากิจกรรม' }), '', W.project_id ? 'รหัส ' + esc(W.project_id) : 'เลือกจากรายการ หากไม่มีให้พิมพ์ชื่อเอง') +
      fld('wf-req', 'เจ้าของโครงการ', inp('wf-req', W.requester, { ph: 'ชื่อ-สกุล' }), '', D.canWrite ? 'เจ้าหน้าที่กรอกแทนได้' : '&nbsp;') +
      fld('wf-item', 'รายการพัสดุ', inp('wf-item', W.description, { ph: 'พิมพ์เพื่อค้นหาในทะเบียน' }), '', 'ชื่อกลาง ไม่ระบุยี่ห้อ เนื่องจากชื่อนี้ปรากฏในเอกสาร') +
      fld('wf-qty', 'จำนวน', inp('wf-qty', W.qty, { num: true }), 's3', '&nbsp;') + fld('wf-unit', 'หน่วย', inp('wf-unit', W.unit), 's3', '&nbsp;') +
      '<div class="br-cmp" id="wf-refs">' + wishRefs() + '</div>' +
      fld('wf-brand', 'ยี่ห้อที่ต้องการ', inp('wf-brand', W.brand)) + fld('wf-spec', 'รุ่นหรือคุณลักษณะ', inp('wf-spec', W.spec, { ph: 'เช่น 80 แกรม สีขาว' })) +
      '<div class="fld wide"><span class="lb">หากไม่มียี่ห้อนี้</span><div class="radio-row">' + [['any', 'ใช้ยี่ห้ออื่นที่เทียบเท่าได้'], ['only', 'ต้องเป็นยี่ห้อนี้เท่านั้น']].map(function (o) {
        return '<label class="' + (W.strict === o[0] ? 'on' : '') + '"><input type="radio" name="wf-strict" value="' + o[0] + '"' + (W.strict === o[0] ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('') + '</div>' +
        '<span class="help" id="wf-only"' + (W.strict === 'only' ? '' : ' hidden') + '>ต้องระบุเหตุผล และหัวหน้าเจ้าหน้าที่พัสดุต้องตรวจสอบระเบียบก่อน</span></div>' +
      fld('wf-reason', 'เหตุผล', area('wf-reason', W.wish_reason, 'เช่น ใช้กับเครื่องพิมพ์รุ่นที่มีอยู่'), 'wide') + '</div>' +
      '<div class="actions"><button class="btn primary" data-w="save"' + (saving ? ' disabled' : '') + '>' + (saving ? 'กำลังบันทึก…' : W.wish_id ? 'บันทึก' : 'บันทึกคำขอ') + '</button>' + '<button class="btn" data-w="new">ปิด</button>' + '</div></section>' : '') +
      (rows.length ? '<table class="jobs"><thead><tr><th>พัสดุ</th><th>ผู้ขอ</th><th>รายละเอียดที่ต้องการ</th><th></th></tr></thead><tbody>' + rows.slice(0, 300).map(function (w) {
        return '<tr><td><b>' + A.link('item', window.LinkUI.itemKey(w), w.item_name) + '</b><div class="muted small">' + esc(money(w.qty) + ' ' + w.unit) + '</div></td><td>' + esc(w.requester) + '<div class="muted small">' + (w.project_id ? A.link('plan', w.project_id, w.activity_name || w.project_name) : esc(w.project_name)) + '</div></td><td>' + esc(join([w.brand, w.spec])) + '<div class="muted small">' + strictText(w) + (w.wish_reason ? ' · ' + esc(w.wish_reason) : '') + '</div></td>' +
          '<td class="end">' + (w.state !== 'waiting' ? '<span class="small muted">' + ST[w.state][0] + (w.job ? ' ' + esc((w.job.no ? 'เลขที่ ' + w.job.no : '') + ' ' + (PS[w.job.status] || '')) : '') + '</span>' : '') +
          (w.can_edit && !ro ? '<button type="button" class="btn small ghost" data-w="edit" data-id="' + esc(w.wish_id) + '">แก้ไข</button>' + (w.state === 'waiting' ? '<button type="button" class="btn small ghost" data-w="cancel" data-id="' + esc(w.wish_id) + '">ยกเลิก</button>' : '') : '') +
          (w.state === 'waiting' && D.canWrite !== false && staff && A.S.user && U().newFromWish ? '<button type="button" class="btn small" data-w="job" data-id="' + esc(w.wish_id) + '">สร้างงานจากคำขอนี้</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">' + (q || WF !== 'waiting' ? 'ไม่พบคำขอที่ตรงกัน' : 'คำขอใหม่จะแสดงที่นี่') + '</p>') + '<p class="muted small br-note">ยี่ห้อที่ขอใช้ประกอบการจัดซื้อ ไม่ปรากฏในเอกสาร</p>';
    keepFocus(root, html, 'ws-q');
    if (!FORM || ro) return;
    U().combo($('wf-plan'), { source: function () { return window.PlanUI.choices(); }, text: function (p) { return p.activity_name; }, sub: function (p) { return join([p.project_id, 'ปีงบประมาณ ' + p.fiscal_year, p.project_name]); }, extra: function (p) { return join([p.admin_group, p.owner_name], ' '); },
      onPick: function (p) {
        readWish(); W.project_id = String(p.project_id); W.activity_name = p.activity_name; W.project_name = p.project_name;
        if (!W.requester) { var o = p.owner_name || (A.rowsOf(A.S.ref.personnel).filter(function (x) { return x.person_id === p.owner_person_id; })[0] || {}).full_name; if (o) W.requester = o; }
        drawWish(); $('wf-item').focus();
      }, empty: 'ไม่พบกิจกรรมที่อนุมัติแล้ว พิมพ์ชื่อโครงการเองได้' });
    $('wf-plan').addEventListener('input', function () { W.project_id = ''; W.activity_name = ''; });
    bindItem($('wf-item'), W, function (i) { if (!v('wf-unit')) $('wf-unit').value = i.unit || ''; $('wf-refs').innerHTML = wishRefs(); });
    U().combo($('wf-brand'), { source: function () { return brandNames({ item_code: W.item_code, description: v('wf-item') }).map(function (b) { return { b: b }; }); }, text: function (x) { return x.b; }, onPick: function (x) { $('wf-brand').value = x.b; }, hideEmpty: true });
  }
  function saveWish() {
    readWish(); saving = true; drawWish();
    run('apiWishSave', { wish_id: W.wish_id, project_id: W.project_id, project_name: W.project_name, requester: W.requester, item_code: W.item_code, item_name: W.description, qty: W.qty, unit: W.unit, brand: W.brand, spec: W.spec, strict: W.strict, wish_reason: W.wish_reason })
      .then(function () { toast(W.wish_id ? 'บันทึกการแก้ไขแล้ว' : 'บันทึกคำขอแล้ว บันทึกรายการต่อไปได้'); W = blankWish(W); return load(); })
      .then(function () { saving = false; drawWish(); }).catch(function (e) { saving = false; drawWish(); toast(e.message, true); });
  }

  // ================================================================ ผูกเหตุการณ์
  function bind() {
    var b = $('page-brand'), w = $('page-wish'), t;
    if (b && !b.__br) {
      b.__br = 1;
      b.addEventListener('click', function (e) {
        var x = e.target.closest('[data-b]'); if (!x) return; var a = x.getAttribute('data-b'), id = x.getAttribute('data-id');
        if (a === 'add') brandForm(); else if (a === 'edit') brandForm(one(id));
        else if (a === 'take') { var g = D.bought[Number(x.getAttribute('data-i'))]; brandForm(Object.assign({}, g, { source: 'จากงาน ' + g.job })); }
        else if (a === 'off' || a === 'on') { x.disabled = true; run('apiBrandActive', id, a === 'on').then(load).then(function () { toast(a === 'on' ? 'เปิดใช้อีกครั้งแล้ว' : 'เลิกใช้แล้ว ข้อมูลยังอยู่ กดแสดงที่เลิกใช้เพื่อดู'); drawBrand(); }).catch(function (er) { x.disabled = false; toast(er.message, true); }); }
      });
      b.addEventListener('input', function (e) { if (e.target.id !== 'br-q') return; BQ = e.target.value; clearTimeout(t); t = setTimeout(drawBrand, 200); });
      b.addEventListener('change', function (e) { if (e.target.id === 'br-off') { BOFF = e.target.checked; drawBrand(); } });
    }
    if (w && !w.__br) {
      w.__br = 1;
      window.InboxUI.onChange(function () { if (FORM) readWish(); drawWish(); });
      w.addEventListener('click', function (e) {
        var ib = e.target.closest('[data-ib]'); if (ib && !ib.disabled) return void Promise.resolve(window.InboxUI.click(ib)).catch(function (er) { toast(er.message, true); });
        var x = e.target.closest('[data-w]'); if (!x || saving) return; var a = x.getAttribute('data-w'), id = x.getAttribute('data-id');
        if (a === 'save') saveWish();
        else if (a === 'open') { FORM = true; drawWish(); $('wf-plan').focus(); }
        else if (a === 'job') { window.App.setView('proc'); U().newFromWish(wish(id)); }
        else if (a === 'new') { FORM = false; W = blankWish(); drawWish(); }
        else if (a === 'ref') { readWish(); var r = refs({ item_code: W.item_code, description: W.description })[Number(x.getAttribute('data-n'))].r; W.brand = r.brand; W.spec = join([r.model, r.spec]); if (!W.unit) W.unit = r.unit; drawWish(); }
        else if (a === 'edit') { var s = wish(id); W = { wish_id: id, project_id: String(s.project_id || ''), activity_name: s.activity_name, project_name: s.project_name, requester: s.requester, item_code: String(s.item_code || ''), description: s.item_name, qty: String(s.qty), unit: s.unit, brand: s.brand, spec: s.spec, strict: s.strict, wish_reason: s.wish_reason }; FORM = true; drawWish(); $('wish-form').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
        else if (a === 'cancel') U().modal({ title: 'ยกเลิกรายการนี้?', html: '<p>' + esc(wish(id).item_name) + '</p>', buttons: [{ label: 'ไม่ยกเลิก', value: false }, { label: 'ยกเลิกรายการ', value: true, cls: 'danger' }] })
          .then(function (ok) { if (ok) return run('apiWishCancel', id).then(load).then(function () { toast('ยกเลิกรายการแล้ว'); drawWish(); }); }).catch(function (er) { toast(er.message, true); });
      });
      w.addEventListener('input', function (e) { if (e.target.id !== 'ws-q') return; if (FORM) readWish(); WQ = e.target.value; clearTimeout(t); t = setTimeout(drawWish, 250); });
      w.addEventListener('change', function (e) {
        if (e.target.id === 'ws-f') { if (FORM) readWish(); WF = e.target.value; drawWish(); }
        else if (e.target.name === 'wf-strict') { Array.prototype.forEach.call(w.querySelectorAll('.radio-row label'), function (l) { l.classList.toggle('on', l.contains(e.target)); }); $('wf-only').hidden = e.target.value !== 'only'; }
        else if (e.target.id === 'wf-item') $('wf-refs').innerHTML = wishRefs();
      });
    }
  }
  function show(which) {
    bind();
    var root = $(which === 'wish' ? 'page-wish' : 'page-brand'), draw = which === 'wish' ? drawWish : drawBrand;
    if (which === 'wish' && W) readWish();
    var had = D ? JSON.stringify(D) : ''; if (D && !root.innerHTML) draw(); else if (!D) setTimeout(function () { if (!D && !root.innerHTML) root.innerHTML = '<p class="muted">กำลังเปิดข้อมูล</p>'; }, 500);
    var L0 = which === 'wish' ? window.InboxUI.load().then(function () { if (D) drawWish(); }).catch(function () {}) : null; void L0;
    return load().then(function () { if (had && JSON.stringify(D) === had && root.innerHTML) return; if (which === 'wish' && W) readWish(); draw(); }).catch(function (e) { if (!D) root.innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; });
  }
  window.BrandUI = { thd: thd, show: show, load: load, ready: function () { return !!D; }, wishRow: wishRow, onLoad: function (f) { hook = f; }, waitingCount: function () { return window.InboxUI.count() + (D && D.isStaff ? D.wishes.filter(function (w) { return w.state === 'waiting'; }).length : 0); }, brandNames: brandNames, keepHtml: keepHtml, moveBrand: moveBrand, refs: refs, applyRef: applyRef, priceOf: priceOf, keepRow: keepRow, waiting: waiting, wantHtml: wantHtml, pickWishes: pickWishes, leaks: leaks, leakHtml: leakHtml };
})();
