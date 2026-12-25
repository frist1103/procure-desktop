/* item-ui.js — ทะเบียนพัสดุ: หน้า "พัสดุ" ในทะเบียน และกล่องเพิ่มพัสดุที่ใช้ร่วมกับหน้างานจัดซื้อ
 * ชื่อพัสดุเป็นชื่อกลาง (ลงเอกสาร) ยี่ห้ออยู่ที่หน้ายี่ห้อและราคา · ราคากลางเป็นค่าที่คนกรอกพร้อมที่มา ไม่ใช่ค่าที่ระบบคำนวณ */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, run = A.run, toast = A.toast;
  var D = null, Q = '', C = '', OFF = false, UNL = false, NOREF = false, MAX = 200;
  function U() { return window.ProcUI; }
  function nz(v) { return !(v === null || v === undefined || String(v).trim() === ''); }
  function norm(s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function money(n) { return window.PlanUI.money(n); }
  function thd(s) { return window.BrandUI.thd(s); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function can() { return !(A.caps && A.caps.addItem === false) && !A.S.readOnly && (A.has('officer') || A.has('head') || A.has('admin')); }
  function cats() { return A.rowsOf(A.S.ref && A.S.ref.categories); }
  function catName(c) { return (cats().filter(function (x) { return String(x.cat_code) === String(c); })[0] || {}).cat_name || c; }
  function refItems() { return A.rowsOf(A.S.ref && A.S.ref.items); }

  function load() { return run('apiItemAll').then(function (d) { D = { items: A.rowsOf(d.items), unlisted: d.unlisted, canWrite: d.canWrite }; return D; }); }

  // ================================================================ หารายการที่ใกล้เคียง (กันเพิ่มซ้ำ)
  function grams(s) { s = norm(s).replace(/[\s().,\-*\/"']/g, ''); var o = {}, n = 0; for (var i = 0; i < s.length - 1; i++) { var g = s.substr(i, 2); if (!o[g]) { o[g] = 1; n++; } } return { s: s, o: o, n: n }; }
  /** รายการในทะเบียนที่ชื่อใกล้เคียง เรียงจากใกล้ที่สุด */
  function similar(name, max, skip) {
    var a = grams(name); if (a.s.length < 3) return [];
    return refItems().map(function (it) {
      if (skip && String(it.item_code) === String(skip)) return null;
      var b = grams(it.item_name), hit = 0; Object.keys(a.o).forEach(function (g) { if (b.o[g]) hit++; });
      var s = b.s === a.s ? 2 : (2 * hit) / (a.n + b.n || 1);
      if (s < 1 && b.s.length >= 4 && a.s.length >= 4 && (b.s.indexOf(a.s) >= 0 || a.s.indexOf(b.s) >= 0)) s += .3;
      return s >= .5 ? { it: it, s: s } : null;
    }).filter(Boolean).sort(function (x, y) { return y.s - x.s; }).slice(0, max || 4).map(function (x) { return x.it; });
  }
  function nextCode(cat) {
    var m = 0; (D ? D.items : refItems()).forEach(function (i) { var c = String(i.item_code); if (c.indexOf(cat + '-') === 0) m = Math.max(m, Number(c.slice(cat.length + 1)) || 0); });
    return cat + '-' + ('00' + (m + 1)).slice(-Math.max(3, String(m + 1).length));
  }

  // ================================================================ กล่องเพิ่ม/แก้
  function fld(id, label, inner, cls, help) { return '<div class="fld ' + (cls || '') + '"><label for="' + id + '">' + label + '</label>' + inner + (help ? '<span class="help">' + help + '</span>' : '') + '</div>'; }
  function inp(id, v, o) { o = o || {}; return '<input class="p-in' + (o.num ? ' num' : '') + '" id="' + id + '" value="' + esc(v) + '"' + (o.num ? ' inputmode="decimal"' : '') + (o.type ? ' type="' + o.type + '"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>'; }
  function val(id) { var el = $(id); return el ? el.value.trim() : ''; }
  /**
   * o: { item } = แก้ · { job: { name, unit, no, of } } = เพิ่มจากรายการในงาน (มีปุ่ม "ใช้รายการนี้" กับรายการที่มีอยู่แล้ว)
   * คืน แถวที่บันทึก | { link: แถวในทะเบียน } | 'skip' | null
   */
  function form(o) {
    o = o || {}; var i = o.item || o.item0 || {}, J = o.job, isNew = !o.item, link = null, t;
    var units = {}; refItems().forEach(function (x) { if (nz(x.unit)) units[x.unit] = (units[x.unit] || 0) + 1; });
    var unitList = Object.keys(units).sort(function (a, b) { return units[b] - units[a]; }).map(function (u) { return { u: u }; });
    var html = (J ? '<p class="it-from">ชื่อที่ระบุในงาน <b>' + esc(J.name) + '</b> <span class="muted">ข้อความในเอกสารของงานนี้คงเดิม</span></p>' : '') +
      '<div class="br-form">' +
      (isNew ? fld('im-cat', 'หมวดพัสดุ', '<select class="p-in" id="im-cat"><option value="">เลือกหมวด</option>' + cats().map(function (c) { return '<option value="' + esc(c.cat_code) + '">' + esc(c.cat_code + ' ' + c.cat_name) + '</option>'; }).join('') + '</select>') +
        '<div class="fld"><span class="lb">รหัสพัสดุ</span><output class="it-code" id="im-code">ระบบกำหนดให้เมื่อเลือกหมวด</output></div>'
        : '<div class="fld"><span class="lb">รหัสพัสดุ</span><output class="it-code">' + esc(i.item_code) + '</output></div><div class="fld"><span class="lb">หมวดพัสดุ</span><output class="it-code">' + esc(catName(i.cat_code)) + '</output></div>') +
      fld('im-name', 'ชื่อพัสดุ', inp('im-name', J ? J.name : i.item_name || '', { ph: 'เช่น กระดาษถ่ายเอกสาร A4 80 แกรม' }), 'it-n', 'ใช้ชื่อกลางสำหรับเอกสารราชการ ไม่ระบุยี่ห้อ') +
      fld('im-unit', 'หน่วยนับ', inp('im-unit', J ? J.unit || '' : i.unit || '', { ph: 'เช่น รีม' }), 'it-u') +
      '<div class="fld wide" id="im-brand" hidden></div><div class="fld wide" id="im-like" hidden></div></div>' +
      '<details class="it-ref"' + (nz(i.ref_price) || o.ref ? ' open' : '') + '><summary>ราคากลาง <span class="muted">' + (nz(i.ref_price) ? '' : 'ระบุภายหลังได้') + '</span></summary><div class="br-form">' +
      fld('im-rp', 'ราคากลางต่อหน่วย (บาท)', inp('im-rp', nz(i.ref_price) ? i.ref_price : '', { num: true })) + fld('im-rd', 'วันที่ของราคา', inp('im-rd', i.ref_price_date || '', { type: 'date' })) +
      fld('im-rs', 'ที่มาของราคากลาง', inp('im-rs', i.ref_price_source || '', { ph: 'เช่น สืบราคาจากผู้ขาย 3 ราย หรือเกณฑ์ราคากลางของกระทรวง' }), 'wide') + '</div>' +
      (!isNew ? '<p class="muted small">' + (nz(i.avg_price) ? (/^ระบบเดิม/.test(i.last_price_from) ? 'ราคาเฉลี่ยจากระบบเดิม ' : 'ราคาเฉลี่ยจากการจัดซื้อ ') + money(i.avg_price) + ' บาทต่อ' + esc(i.price_unit) + ' จาก ' + i.price_count + ' ครั้ง ใช้ประกอบการพิจารณาเท่านั้น' : 'ยังไม่มีราคาจากการจัดซื้อให้เทียบ') + '</p>' : '') + '</details>' +
      '<div class="br-form">' + fld('im-note', 'หมายเหตุ', inp('im-note', i.note || ''), 'wide') + '</div>';
    var btns = J ? [{ label: J.of > 1 && J.no < J.of ? 'ข้ามรายการนี้' : 'ยังไม่เพิ่ม', value: null }, { label: 'เพิ่มเข้าทะเบียน', value: true, cls: 'primary' }] : [{ label: 'ยกเลิก', value: null }, { label: isNew ? 'เพิ่มพัสดุ' : 'บันทึก', value: true, cls: 'primary' }];
    var check = function () {
      var n = val('im-name'), b = n && window.BrandUI.leaks([], [['ชื่อ', n]]), box = $('im-brand'), like = $('im-like'); if (!box) return;
      box.hidden = !(b && b.length); box.innerHTML = b && b.length ? '<div class="banner warn">มีชื่อยี่ห้อ “' + esc(b.map(function (x) { return x.brand; }).join('” “')) + '” ในชื่อพัสดุ ควรใช้ชื่อกลาง เนื่องจากชื่อนี้ปรากฏในเอกสารราชการ</div>' : '';
      var l = isNew || norm(n) !== norm(i.item_name) ? similar(n, 4, i.item_code) : [];
      like.hidden = !l.length;
      like.innerHTML = l.length ? '<span class="lb">รายการใกล้เคียงในทะเบียน' + (J ? ' หากเป็นพัสดุเดียวกัน ให้ใช้รายการเดิม' : '') + '</span><ul class="it-like">' + l.map(function (x) {
        return '<li><span class="c">' + esc(x.item_code) + '</span><span class="n">' + esc(x.item_name) + '</span><span class="muted">' + esc(x.unit) + '</span>' + (J ? '<button type="button" class="btn small" data-use="' + esc(x.item_code) + '">ใช้รายการนี้</button>' : '') + '</li>';
      }).join('') + '</ul>' : '';
    };
    return U().modal({ title: J ? 'เพิ่มเข้าทะเบียนพัสดุ' + (J.of > 1 ? ' (' + J.no + ' จาก ' + J.of + ')' : '') : isNew ? 'เพิ่มพัสดุ' : 'แก้ไขข้อมูลพัสดุ', wide: true, html: html, buttons: btns,
      onOpen: function (bg) {
        if (A.dates) A.dates.enhance(bg);
        U().combo($('im-unit'), { source: function () { return unitList; }, text: function (x) { return x.u; }, onPick: function (x) { $('im-unit').value = x.u; }, hideEmpty: true });
        if (isNew) { if (J && J.cat) $('im-cat').value = J.cat; else if (C) $('im-cat').value = C; var cc = function () { $('im-code').textContent = $('im-cat').value ? nextCode($('im-cat').value) : 'ระบบกำหนดให้เมื่อเลือกหมวด'; }; $('im-cat').onchange = cc; cc(); }
        ['input', 'change'].forEach(function (k) { bg.addEventListener(k, function () { U().modalErr(bg, ''); }); }); // แก้แล้ว ข้อความเตือนหาย
        $('im-name').addEventListener('input', function () { clearTimeout(t); t = setTimeout(check, 180); });
        bg.addEventListener('click', function (e) { var b = e.target.closest('[data-use]'); if (!b) return; link = refItems().filter(function (x) { return String(x.item_code) === b.getAttribute('data-use'); })[0]; bg.querySelector('.btns .primary').click(); });
        check();
      },
      collect: function (bg) {
        if (link) return { link: link };
        if (isNew && !val('im-cat')) { U().modalErr(bg, 'กรุณาเลือกหมวดพัสดุ'); $('im-cat').focus(); return false; }
        return run('apiItemSave', { item_code: i.item_code || '', cat_code: val('im-cat'), item_name: val('im-name'), unit: val('im-unit'), note: val('im-note'), ref_price: val('im-rp'), ref_price_source: val('im-rs'), ref_price_date: $('im-rd').value })
          .then(function (r) { return A.refresh().then(function () { if (D) load().catch(function () {}); return r; }); });
      } });
  }

  // ================================================================ หน้า "พัสดุ"
  function draw() {
    var root = $('page-item'); if (!root || !D) return;
    var w = norm(Q).split(' ').filter(String), rows = D.items.filter(function (r) {
      if (!OFF && r.active === 'FALSE') return false; if (C && String(r.cat_code) !== C) return false; if (NOREF && nz(r.ref_price)) return false;
      var h = norm(r.item_code + ' ' + r.item_name + ' ' + (r.brands || []).join(' ')); return w.every(function (x) { return h.indexOf(x) >= 0; });
    });
    var used = {}; D.items.forEach(function (r) { used[r.cat_code] = 1; });
    var sub = function (s) { return s ? '<div class="muted small">' + esc(s) + '</div>' : ''; };
    var price = function (n, u, r) { return nz(n) ? money(n) + (norm(u) !== norm(r.unit) && nz(u) ? '<span class="muted small"> ต่อ' + esc(u) + '</span>' : '') : '<span class="muted">-</span>'; };
    var html = '<div class="p-head"><h2>ทะเบียนพัสดุ ' + rows.length.toLocaleString('en-US') + ' รายการ</h2><input class="search" id="im-q" type="search" placeholder="ค้นหาชื่อ รหัส หรือยี่ห้อ" aria-label="ค้นหาพัสดุ" value="' + esc(Q) + '">' +
      '<select id="im-c" aria-label="หมวดพัสดุ"><option value="">ทุกหมวด</option>' + cats().filter(function (c) { return used[c.cat_code]; }).map(function (c) { return '<option value="' + esc(c.cat_code) + '"' + (String(c.cat_code) === C ? ' selected' : '') + '>' + esc(c.cat_code + ' ' + c.cat_name) + '</option>'; }).join('') + '</select>' +
      '<label class="small"><input type="checkbox" id="im-nr"' + (NOREF ? ' checked' : '') + '> ยังไม่มีราคากลาง</label><label class="small"><input type="checkbox" id="im-off"' + (OFF ? ' checked' : '') + '> แสดงที่เลิกใช้</label>' +
      (can() ? '<button type="button" class="btn" id="im-old">นำเข้าราคาเดิม</button><button type="button" class="btn primary" id="im-add">เพิ่มพัสดุ</button>' : '') + '</div>' +
      (D.unlisted.length ? '<details class="it-un"' + (UNL ? ' open' : '') + '><summary>มี ' + D.unlisted.length + ' รายการในงานจัดซื้อที่ยังไม่มีในทะเบียน</summary><ul class="it-like">' + D.unlisted.map(function (x, n) {
        return '<li><span class="n">' + esc(x.item_name) + '<small class="muted">' + esc([x.job, x.subject].filter(Boolean).join(' · ')) + '</small></span><button type="button" class="btn small ghost" data-im="job" data-c="' + esc(x.proc_id) + '">เปิดงาน</button>' + (can() ? '<button type="button" class="btn small" data-im="reg" data-c="' + n + '">เพิ่มเข้าทะเบียน</button>' : '') + '</li>';
      }).join('') + '</ul></details>' : '') +
      (rows.length ? '<table class="jobs it-t"><thead><tr><th class="c1">รหัส</th><th>ชื่อพัสดุ</th><th class="u">หน่วยนับ</th><th class="num" title="ราคาล่าสุดจากงานจัดซื้อที่ออกเลขแล้ว หรือจากฐานยี่ห้อและราคา">ราคาล่าสุด</th><th class="num" title="เฉลี่ยจากงานจัดซื้อที่ออกเลขแล้ว">ราคาเฉลี่ย</th><th class="num">ราคากลาง</th><th class="end"></th></tr></thead><tbody>' + rows.slice(0, MAX).map(function (r) {
        return '<tr' + (r.active === 'FALSE' ? ' class="br-off"' : '') + '><td>' + esc(r.item_code) + '</td><td><b>' + A.link('item', r.item_code, r.item_name) + '</b>' + (r.active === 'FALSE' ? ' (เลิกใช้)' : '') + sub([catName(r.cat_code), (r.brands || []).length ? 'ยี่ห้อ ' + r.brands.slice(0, 3).join(', ') + (r.brands.length > 3 ? ' และอีก ' + (r.brands.length - 3) : '') : ''].filter(Boolean).join(' · ')) + '</td><td>' + esc(r.unit) + '</td>' +
          '<td class="num">' + price(r.last_price, r.price_unit, r) + sub(nz(r.last_price) ? thd(r.last_price_date) + (/^ระบบเดิม/.test(r.last_price_from) ? ' · ระบบเดิม' : '') : '') + '</td><td class="num">' + price(r.avg_price, r.price_unit, r) + sub(r.price_count ? 'จาก ' + r.price_count + ' ครั้ง' : '') + '</td>' +
          '<td class="num">' + (nz(r.ref_price) ? '<b>' + money(r.ref_price) + '</b>' + '<div class="muted small it-src" title="' + esc(r.ref_price_source) + '">' + esc(r.ref_price_source) + '</div>' + sub(thd(r.ref_price_date)) : '<span class="muted">-</span>') + '</td><td class="end">' +
          (!can() ? '' : r.active === 'FALSE' ? '<button type="button" class="btn small" data-im="on" data-c="' + esc(r.item_code) + '">เปิดใช้อีกครั้ง</button>' : '<button type="button" class="btn small" data-im="edit" data-c="' + esc(r.item_code) + '">แก้ไข</button> <button type="button" class="btn small ghost" data-im="off" data-c="' + esc(r.item_code) + '">เลิกใช้</button>') + '</td></tr>';
      }).join('') + '</tbody></table>' + (rows.length > MAX ? '<p class="muted small br-note">แสดง ' + MAX + ' รายการแรก ค้นหาหรือเลือกหมวดเพื่อดูรายการอื่น</p>' : '') : '<p class="muted">ไม่พบพัสดุที่ค้นหา</p>');
    var a = document.activeElement, id = a && a.id, p = id === 'im-q' ? a.selectionStart : -1, sc = root.scrollTop;
    root.innerHTML = (A.S.isLocal ? '' : A.viewNote()) + html; root.scrollTop = sc; if (p >= 0) { $('im-q').focus(); $('im-q').setSelectionRange(p, p); } else if (/^im-(c|nr|off)$/.test(id || '') && $(id)) $(id).focus();
  }
  function one(c) { return D.items.filter(function (r) { return String(r.item_code) === String(c); })[0]; }
  function say(r) { toast(r.result === 'new' ? 'เพิ่มพัสดุแล้ว รหัส ' + r.item_code : 'บันทึก ' + r.item_code + ' แล้ว'); }
  var bound = false;
  function bind() {
    if (bound) return; bound = true; var root = $('page-item'), t;
    root.addEventListener('input', function (e) { if (e.target.id === 'im-q') { Q = e.target.value; clearTimeout(t); t = setTimeout(draw, 120); } });
    root.addEventListener('change', function (e) { var x = e.target; if (x.id === 'im-c') C = x.value; else if (x.id === 'im-nr') NOREF = x.checked; else if (x.id === 'im-off') OFF = x.checked; else return; draw(); });
    root.addEventListener('toggle', function (e) { if (e.target.classList.contains('it-un')) UNL = e.target.open; }, true);
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return; var k = b.getAttribute('data-im'), c = b.getAttribute('data-c');
      if (b.id === 'im-add') form({}).then(function (r) { if (!r || !r.item_code) return; say(r); Q = r.item_code; C = ''; NOREF = false; return load().then(draw); }).catch(bad);
      else if (b.id === 'im-old') window.OldPriceUI.open().then(function (ok) { if (ok) return load().then(draw); }).catch(bad);
      else if (k === 'edit') form({ item: one(c) }).then(function (r) { if (!r || !r.item_code) return; say(r); return load().then(draw); }).catch(bad);
      else if (k === 'off') U().modal({ title: 'เลิกใช้พัสดุนี้?', html: '<p><b>' + esc(c + ' ' + one(c).item_name) + '</b></p><p class="muted">พัสดุนี้จะไม่แสดงให้เลือกในงานใหม่ ข้อมูลงานเดิมและรหัสยังคงอยู่ และเปิดใช้อีกครั้งได้</p>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'เลิกใช้', value: true, cls: 'primary' }] }).then(function (ok) { if (ok) return active(c, false); });
      else if (k === 'on') active(c, true);
      else if (k === 'job') A.openJob(c);
      else if (k === 'reg') form({ item0: D.unlisted[Number(c)] }).then(function (r) { if (!r || !r.item_code) return; say(r); return load().then(draw); }).catch(bad);
    });
  }
  function bad(e) { toast(e.message, true); }
  function active(c, on) { return run('apiItemActive', c, on).then(function () { toast(on ? 'เปิดใช้ ' + c + ' แล้ว' : 'เลิกใช้ ' + c + ' แล้ว'); return A.refresh(); }).then(load).then(draw).catch(bad); }
  function show() {
    bind(); if (D) draw(); // ของเดิมขึ้นก่อน แล้วค่อยเปลี่ยนเป็นราคาล่าสุด
    load().then(draw).catch(bad);
  }
  /** พัสดุในทะเบียนที่ตรงกับรายการของงาน (รหัส หรือชื่อตรงกัน) */
  function match(row) { return refItems().filter(function (i) { return nz(row.item_code) ? String(i.item_code) === String(row.item_code) : norm(i.item_name) === norm(row.description); })[0] || null; }
  /** แถวในทะเบียนพร้อมราคาล่าสุด (หน้าข้อมูลพัสดุ) · แก้ไข/เพิ่มจากหน้าอื่น */
  function get(code) { return load().then(function () { return one(code) || null; }); }
  function edit(code) { return get(code).then(function (r) { return r && form({ item: r }); }).then(function (r) { if (r && r.item_code) { say(r); draw(); } return r; }); }
  window.ItemUI = { get: get, edit: edit, catName: catName, add: function () { $('im-add') && $('im-add').click(); }, show: show, form: form, similar: similar, match: match, can: can, reset: function () { D = null; Q = ''; C = ''; } };
})();
