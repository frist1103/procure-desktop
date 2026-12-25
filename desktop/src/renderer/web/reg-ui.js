/* reg-ui.js — หน้า "ทะเบียน": พัสดุ (ItemUI) · ร้านค้า · กิจกรรมของแผนงาน (PlanUI) · ยี่ห้อและราคา (BrandUI) */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc;
  var TAB = '', Q = '';
  var TABS = [['item', 'พัสดุ'], ['vendor', 'ร้านค้า'], ['plan', 'กิจกรรมของแผนงาน'], ['brand', 'ยี่ห้อและราคา']];
  function can(x) { return !(A.caps && A.caps[x] === false) && (A.has('officer') || A.has('head') || A.has('admin')); }
  function vendors() { return A.rowsOf(A.S.ref && A.S.ref.vendors).slice().sort(function (a, b) { return String(a.vendor_name).localeCompare(String(b.vendor_name), 'th'); }); }
  function draw() {
    var root = $('page-vendor'), q = Q.trim().toLowerCase(), all = vendors(), rows = all.filter(function (v) { return !q || [v.vendor_name, v.branch, v.province, v.phone, v.tax_id].join(' ').toLowerCase().indexOf(q) >= 0; });
    var html = '<div class="p-head"><h2>ร้านค้า ' + all.length + ' ราย</h2><input class="search" id="vd-q" type="search" placeholder="ค้นหาชื่อร้านค้า จังหวัด หรือเบอร์โทร" aria-label="ค้นหาร้านค้า" value="' + esc(Q) + '">' + (can('addVendor') ? '<button type="button" class="btn primary" id="vd-add">เพิ่มร้านค้า</button>' : '') + '</div>' +
      (rows.length ? '<table class="jobs"><thead><tr><th>ร้านค้า</th><th>ที่อยู่</th><th>โทรศัพท์</th><th>เลขผู้เสียภาษี</th><th></th></tr></thead><tbody>' + rows.slice(0, 400).map(function (v) {
        return '<tr><td><b>' + A.link('vendor', v.vendor_id, v.vendor_name) + '</b>' + (v.branch ? '<div class="muted small">สาขา ' + esc(v.branch) + '</div>' : '') + '</td><td>' + esc([v.address, v.subdistrict ? 'ต.' + v.subdistrict : '', v.district ? 'อ.' + v.district : '', v.province ? 'จ.' + v.province : '', v.postcode].filter(Boolean).join(' ') || '-') + '</td><td>' + esc(v.phone || '-') + '</td><td>' + esc(v.tax_id || '-') + '</td><td class="end">' + (can('addVendor') ? '<button type="button" class="btn small" data-v="' + esc(v.vendor_id) + '">แก้ไข</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">' + (q ? 'ไม่พบร้านค้านี้' : 'ยังไม่มีร้านค้าในทะเบียน') + '</p>');
    var a = document.activeElement, p = a && a.id === 'vd-q' ? a.selectionStart : -1, sc = root.scrollTop;
    root.innerHTML = html; root.scrollTop = sc; if (p >= 0) { $('vd-q').focus(); $('vd-q').setSelectionRange(p, p); }
  }
  var bound = false;
  function bind() {
    if (bound) return; bound = true;
    $('reg-tabs').innerHTML = TABS.map(function (t) { return '<button type="button" role="tab" data-t="' + t[0] + '">' + t[1] + (t[0] === 'plan' ? '<i id="plan-n" hidden></i>' : '') + '</button>'; }).join(''); badge();
    $('reg-tabs').onclick = function (e) { var b = e.target.closest('[data-t]'); if (b) go(b.getAttribute('data-t')); };
    var root = $('page-vendor'), t;
    root.addEventListener('input', function (e) { if (e.target.id !== 'vd-q') return; Q = e.target.value; clearTimeout(t); t = setTimeout(draw, 120); });
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return; var id = b.getAttribute('data-v');
      if (b.id === 'vd-add' || id) window.ProcUI.vendorForm(id ? vendors().filter(function (v) { return v.vendor_id === id; })[0] : null, draw);
    });
  }
  /** ไปแท็บที่ระบุ (จากปุ่มแท็บ ทางลัด หรือปุ่มย้อนกลับ) */
  function go(t) { if (t !== TAB && A.mark && !$('page-reg').hidden) A.mark(); TAB = t || TAB; show(); }
  function show() {
    bind();
    var items = !(A.caps && A.caps.addItem === false); // ทะเบียนพัสดุมีเมื่อเครื่องเป็นตัวหลัก
    $('reg-tabs').querySelector('[data-t=item]').hidden = !items;
    if (!TAB || (TAB === 'item' && !items)) TAB = items ? 'item' : 'vendor';
    TABS.forEach(function (t) { $('page-' + t[0]).hidden = t[0] !== TAB; });
    Array.prototype.forEach.call($('reg-tabs').children, function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-t') === TAB)); });
    if (TAB === 'item') window.ItemUI.show(); else if (TAB === 'plan') window.PlanUI.show(); else if (TAB === 'brand') window.BrandUI.show('brand'); else draw();
  }
  /** ข้อมูลที่แผนงานเปลี่ยนและรอยืนยัน: ตัวเลขที่เมนูและแท็บ */
  var HOLD = 0;
  function badge(n) { if (n !== undefined) { if (n === HOLD) return; HOLD = n; if (TAB === 'plan' && !$('page-reg').hidden) window.PlanUI.show(); } ['reg-n', 'plan-n'].forEach(function (id) { var el = $(id); if (el) { el.textContent = HOLD || ''; el.hidden = !HOLD; } }); if ($('reg-n')) $('reg-n').title = HOLD ? 'แผนงานเปลี่ยนข้อมูล ' + HOLD + ' รายการ รอยืนยัน' : ''; }
  window.RegUI = { show: show, go: go, tab: function () { return TAB; }, vendors: vendors, can: can, badge: badge };
})();
