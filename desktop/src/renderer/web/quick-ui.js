/* quick-ui.js — หน้า "ทางลัด": รายการเมนูแยกหมวด รายการที่ปักหมุดไว้ และช่องค้นหาที่หาได้ทั้งเมนู งาน ร้านค้า พัสดุ และกิจกรรม
 * ลูกศรขึ้นลงเลื่อน Enter เปิด · แสดงเฉพาะเมนูที่บัญชีนี้ใช้ได้ */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc;
  var Q = '', ROWS = [], AT = -1, DOCS = null;
  function U() { return window.ProcUI; }
  function admin() { return A.has('admin'); }
  function items() { return !(A.caps && A.caps.addItem === false); }
  function reg(t) { return function () { A.setView('reg'); window.RegUI.go(t); }; }
  function then(p, f) { return function () { p(); setTimeout(f, 60); }; }
  function focus(id) { return function () { var n = 0, t = setInterval(function () { var el = $(id); if (el && el.offsetParent) { el.focus(); if (el.select) el.select(); } if ((el && el.offsetParent) || ++n > 20) clearInterval(t); }, 50); }; }
  function running() { return U().jobs().filter(U().active).length; }
  function year() { return String(((A.S.ref || {}).config || {}).fiscal_year_current || ''); }
  function newItem() { A.setView('reg'); window.RegUI.go('item'); var n = 0, t = setInterval(function () { if ($('im-add')) $('im-add').click(); if ($('im-add') || ++n > 60) clearInterval(t); }, 50); }

  /** เมนู: รหัส ชื่อ คำอธิบาย คีย์ลัด คำสั่ง เงื่อนไขที่แสดง คำค้นเพิ่ม */
  var MENU = [
    ['งานจัดซื้อ', [
      ['new', 'สร้างงานจัดซื้อ', 'เริ่มจัดรายการพัสดุที่ขอซื้อ', 'Ctrl+N', function () { A.setView('proc'); U().newJob(); }, function () { return U().canNew(); }, 'เพิ่มงาน ใหม่'],
      ['run', 'งานที่กำลังดำเนินการ', function () { var n = running(); return n ? n + ' งาน' : 'ไม่มีงานค้าง'; }, 'Ctrl+1', function () { A.setView('proc'); U().home(); }, null, 'ค้าง รายการงาน'],
      ['find', 'ค้นหางานจัดซื้อ', 'ชื่องาน พัสดุ ร้านค้า หรือเลขที่', '', then(function () { A.setView('proc'); U().home(); }, focus('p-q'))],
      ['wish', 'คำขอจากครู', function () { var n = window.BrandUI.waitingCount(); return n ? 'รอจัดซื้อ ' + n + ' รายการ' : 'ไม่มีคำขอค้าง'; }, 'Ctrl+3', function () { A.setView('wish'); }, null, 'พัสดุที่ต้องการ']]],
    ['เอกสาร', [
      ['year', function () { return 'โฟลเดอร์เอกสารปีงบประมาณ ' + year(); }, 'เอกสารของทุกงานในปีนี้', '', function () { A.setView('doc'); window.DocUI.open('ปีงบประมาณ ' + year()); }, function () { return !!year(); }],
      ['docs', 'เอกสารทั้งหมด', 'ทุกปีงบประมาณ', 'Ctrl+2', function () { A.setView('doc'); window.DocUI.open(''); }],
      ['dfind', 'ค้นหาเอกสาร', 'ชื่อไฟล์ ชื่องาน หรือเลขที่', '', then(function () { A.setView('doc'); window.DocUI.open(''); }, focus('dx-q'))]]],
    ['ทะเบียน', [
      ['iadd', 'เพิ่มพัสดุ', 'ออกรหัสพัสดุใหม่ตามหมวด', '', newItem, function () { return items() && window.ItemUI.can(); }],
      ['price', 'ค้นหาราคาพัสดุ', 'ราคาล่าสุด ราคาเฉลี่ย และราคากลาง', '', then(reg('item'), focus('im-q')), items, 'ทะเบียนพัสดุ'],
      ['vadd', 'เพิ่มร้านค้า', 'บันทึกผู้ขายรายใหม่', '', function () { reg('vendor')(); U().vendorForm(null, function () { window.RegUI.show(); }); }, function () { return window.RegUI.can('addVendor'); }, 'ผู้ขาย'],
      ['vend', 'ทะเบียนร้านค้า', 'ที่อยู่ โทรศัพท์ และงานที่เคยซื้อ', '', reg('vendor'), null, 'ผู้ขาย'],
      ['plan', 'กิจกรรมของแผนงาน', 'งบประมาณ ยอดใช้ และยอดคงเหลือ', '', reg('plan'), null, 'โครงการ งบ'],
      ['brand', 'ยี่ห้อและราคา', 'ใช้เทียบราคาก่อนซื้อ', '', reg('brand')]]],
    ['ระบบ', [
      ['bk', 'สำรองข้อมูลทันที', 'เก็บสำเนาข้อมูลไว้ในเครื่องนี้', '', function () { A.settingsDo('m-backup'); }, function () { return A.S.isLocal; }],
      ['tpl', 'ดึงแม่แบบเอกสารใหม่', 'ใช้เมื่อมีการปรับปรุงแม่แบบ ต้องมีอินเทอร์เน็ต', '', function () { A.settingsDo('d-refresh'); }],
      ['db', 'ฐานข้อมูล', 'ดู ค้นหา ส่งออก Excel และแก้ไขข้อมูล', '', function () { A.setView('db'); }, admin],
      ['upd', 'ตรวจสอบรุ่นใหม่', 'ต้องมีอินเทอร์เน็ต', '', function () { A.settingsDo('s-upd'); }, null, 'อัปเดต'],
      ['set', 'ตั้งค่า', 'ที่เก็บเอกสาร บัญชี และหน้าจอ', '', function () { A.settingsDo('d-open', false); }]]]
  ];
  function val(x) { return typeof x === 'function' ? x() : x; }
  function menu(m) { return { k: 'menu:' + m[0], n: val(m[1]), s: val(m[2]) || '', key: m[3], go: m[4], more: m[6] || '' }; }
  function menus() { return MENU.map(function (g) { return { g: g[0], rows: g[1].filter(function (m) { return !m[5] || m[5](); }).map(menu) }; }); }
  function entry(k, n, s) { return { k: k, n: n, s: s, key: '', go: function () { window.LinkUI.go(k); } }; }
  function jobRow(r) { var x = window.LinkUI.name('job:' + r.proc_id); return entry('job:' + r.proc_id, x.n, (U().docNo(r) ? 'เลขที่ ' + U().docNo(r) : 'ยังไม่มีเลขที่') + ' · ' + U().stage(r)); }
  function fileRow(f) { return { k: 'file:' + f.r, n: f.n, s: U().when(new Date(f.t + 7 * 3600e3).toISOString().slice(0, 16)), key: '', nopin: true, go: function () { window.api.docFs('open', { rel: f.r }).then(function (r) { if (!r.ok) A.toast(r.error.message, true); }); } }; }
  function pins(all) {
    return A.pins().map(function (p) {
      if (/^menu:/.test(p.k)) return all.filter(function (m) { return m.k === p.k; })[0] || null;
      var x = window.LinkUI.name(p.k); return entry(p.k, x ? x.n : p.n, x ? x.s : 'ไม่พบในทะเบียนแล้ว');
    }).filter(Boolean).concat(window.DocUI.pins().map(function (p) { return { k: 'dir:' + p.r, n: p.n, s: 'โฟลเดอร์เอกสาร', key: '', nopin: true, go: function () { A.setView('doc'); window.DocUI.open(p.r); } }; }));
  }
  function groups() {
    var g = menus(), all = g.reduce(function (a, x) { return a.concat(x.rows); }, []), w = Q.trim().toLowerCase().split(/\s+/).filter(String);
    if (!w.length) {
      var p = pins(all), rec = U().jobs().filter(function (r) { return r.status !== 'void'; }).slice().sort(function (a, b) { return String(a.updated_at) < String(b.updated_at) ? 1 : -1; }).slice(0, 5).map(jobRow);
      return [{ g: 'ปักหมุดไว้', rows: p, empty: 'กดรูปหมุดท้ายรายการที่ใช้บ่อย เพื่อเก็บไว้ในส่วนนี้' }, g[0]].concat(rec.length ? { g: 'งานล่าสุด', rows: rec } : [], g[1], DOCS && DOCS.length ? { g: 'เอกสารล่าสุด', rows: DOCS.map(fileRow) } : [], g[2], g[3]);
    }
    var hit = function (s) { s = String(s).toLowerCase(); return w.every(function (x) { return s.indexOf(x) >= 0; }); }, top = function (a, f) { return a.filter(f).slice(0, 8); };
    return [{ g: 'เมนู', rows: all.filter(function (m) { return hit([m.n, m.s, m.more].join(' ')); }) },
      { g: 'งานจัดซื้อ', rows: top(U().jobs(), function (r) { return hit([r.subject, U().docNo(r), r.vendor, r.items_text, r.activity_name].join(' ')); }).map(jobRow) },
      { g: 'พัสดุ', rows: top(A.rowsOf(A.S.ref && A.S.ref.items), function (r) { return hit(r.item_code + ' ' + r.item_name); }).map(function (r) { return entry('item:' + r.item_code, r.item_name, 'รหัส ' + r.item_code); }) },
      { g: 'ร้านค้า', rows: top(window.RegUI.vendors(), function (r) { return hit([r.vendor_name, r.branch, r.phone].join(' ')); }).map(function (r) { return entry('vendor:' + r.vendor_id, r.vendor_name + (r.branch ? ' สาขา ' + r.branch : ''), r.phone ? 'โทรศัพท์ ' + r.phone : ''); }) },
      { g: 'กิจกรรม', rows: top(window.PlanUI.choices(), function (r) { return hit([r.project_id, r.activity_name, r.project_name].join(' ')); }).map(function (r) { return entry('plan:' + r.project_id, r.activity_name, 'ปีงบประมาณ ' + r.fiscal_year); }) }].filter(function (x) { return x.rows.length; });
  }

  var PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/></svg>';
  function draw(keep) {
    var root = $('page-quick'), body = $('qk-b');
    if (!body) {
      root.innerHTML = '<div class="pg-in qk"><div class="p-head"><h2>ทางลัด</h2><input class="search" id="qk-q" type="search" placeholder="ค้นหาเมนู งาน ร้านค้า พัสดุ หรือกิจกรรม" aria-label="ค้นหาทางลัด" autocomplete="off" role="combobox" aria-controls="qk-b" aria-expanded="true"></div><div id="qk-b"></div></div>';
      body = $('qk-b'); $('qk-q').value = Q;
    }
    var g = groups(), old = keep && ROWS[AT] ? ROWS[AT].k : ''; ROWS = [];
    var h = g.map(function (x) {
      return '<section class="qk-g"><h3>' + x.g + '</h3><ul>' + (x.rows.length ? x.rows.map(function (r) {
        var i = ROWS.push(r) - 1, on = A.pinned(r.k);
        return '<li data-i="' + i + '" id="qk-' + i + '"><button type="button" class="qk-r"><span class="n">' + esc(r.n) + '</span><span class="s">' + esc(r.s) + '</span>' + (r.key ? '<kbd>' + r.key + '</kbd>' : '') + '</button>' + (r.nopin ? '<span class="pn"></span>' : '<button type="button" class="pn' + (on ? ' on' : '') + '" data-pin aria-pressed="' + on + '" title="' + (on ? 'เลิกปักหมุด' : 'ปักหมุดไว้บนสุด') + '" aria-label="' + (on ? 'เลิกปักหมุด ' : 'ปักหมุด ') + esc(r.n) + '">' + PIN + '</button>') + '</li>';
      }).join('') : '<li class="muted small e">' + (x.empty || '') + '</li>') + '</ul></section>';
    }).join('') || '<p class="muted">ไม่พบรายการที่ตรงกับคำค้น</p>';
    if (body.__h !== h) { body.__h = h; body.innerHTML = h; }
    AT = old ? ROWS.map(function (r) { return r.k; }).indexOf(old) : Q.trim() && ROWS.length ? 0 : -1; mark();
  }
  function mark(see) {
    Array.prototype.forEach.call($('qk-b').querySelectorAll('li.on'), function (e) { e.classList.remove('on'); });
    var el = AT >= 0 && $('qk-' + AT), q = $('qk-q'); if (el) { el.classList.add('on'); q.setAttribute('aria-activedescendant', el.id); if (see) el.scrollIntoView({ block: 'nearest' }); } else q.removeAttribute('aria-activedescendant');
  }
  function bind() {
    var root = $('page-quick'); if (root.__b) return; root.__b = 1;
    root.addEventListener('input', function (e) { if (e.target.id === 'qk-q') { Q = e.target.value; draw(); } });
    root.addEventListener('click', function (e) {
      var li = e.target.closest('li[data-i]'); if (!li) return; var r = ROWS[li.getAttribute('data-i')];
      if (e.target.closest('[data-pin]')) { A.pin(r.k, r.n); AT = -1; draw(); return; }
      r.go();
    });
    root.addEventListener('keydown', function (e) {
      if (e.target.id !== 'qk-q') return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (ROWS.length) { AT = (AT + (e.key === 'ArrowDown' ? 1 : AT < 0 ? 0 : -1) + ROWS.length) % ROWS.length; mark(true); } }
      else if (e.key === 'Enter' && ROWS[AT]) { e.preventDefault(); ROWS[AT].go(); }
      else if (e.key === 'Escape' && Q) { e.preventDefault(); Q = ''; $('qk-q').value = ''; draw(); }
    });
  }
  function show() {
    bind(); Q = ''; if ($('qk-q')) $('qk-q').value = ''; draw(); $('qk-q').focus({ preventScroll: true });
    window.api.docFs('recent', { n: 5 }).then(function (r) { if (r.ok && !Q) { DOCS = r.data; draw(true); } });
  }
  window.QuickUI = { show: show, reset: function () { DOCS = null; Q = ''; ROWS = []; $('page-quick').innerHTML = ''; } };
})();
