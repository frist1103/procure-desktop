/* tools.js — ทะเบียนกลางของเครื่องมือในโปรแกรม (ที่เดียวทั้งโปรแกรม)
 * หน้าแรก แถบที่อยู่ ช่องค้นหา ปุ่มลัด คลิกขวาที่ไอคอน และคู่มือ อ่านจากที่นี่ทั้งหมด: เพิ่มเครื่องมือ = Tools.add({...}) ครั้งเดียว ไอคอนขึ้นเอง
 *
 * Tools.add({
 *   id:'ledger',            รหัส ใช้เป็นชื่อหน้า (#page-ledger สร้างให้เอง) และชื่อในปุ่มลัด
 *   name:'ทะเบียนคุม',       ชื่อใต้ไอคอนและในแถบที่อยู่
 *   desc:'...',             คำอธิบายสั้น (ขึ้นเมื่อชี้ไอคอน และในผลค้นหา)
 *   icon:'<path .../>',     ภาพ SVG ภายในกรอบ 48 x 48
 *   order:50,               ลำดับบนหน้าแรก (น้อย = มาก่อน)
 *   code:'Digit5', key:'Ctrl+5',   ปุ่มลัด (ไม่มีก็ได้)
 *   show:function(){…},      ใครเห็นเครื่องมือนี้ (ไม่ใส่ = ทุกบัญชีที่เข้าใช้งานโปรแกรมได้)
 *   badge:function(){…},     ตัวเลขแดงมุมไอคอน (0 หรือว่าง = ไม่แสดง)
 *   page:{                  หน้าของเครื่องมือ (ไม่มี page = ใช้ open แทน)
 *     show:function(){},     เรียกทุกครั้งที่เปิดหน้า วาดลงใน #page-<id>
 *     place:function(){},    ตอนนี้อยู่ส่วนไหนของหน้า (ข้อความสั้น) ปุ่มย้อนกลับใช้จำ
 *     go:function(place){},  กลับไปส่วนนั้น
 *     crumbs:function(){},   ช่วงถัดไปของที่อยู่ [{ t:'ชื่อ', go:function(){}, menu:[{ t, go, on }] }]
 *     reset:function(){} },  ออกจากระบบ
 *   actions:[{ id, name, desc, go, show, key, more }],   คำสั่งย่อย: ค้นหาเจอ ปักหมุดได้ และขึ้นเมื่อคลิกขวาที่ไอคอน
 *   help:'<p>…</p>'          วิธีใช้ (ขึ้นในคู่มือและเมื่อกด F1 ในหน้านั้น)
 * }) */
(function () {
  'use strict';
  var A = window.App, $ = A.$, L = [];
  function val(x, d) { return typeof x === 'function' ? x() : x === undefined ? d : x; }
  function U() { return window.ProcUI; }
  function staff() { return A.has('admin') || A.has('officer') || A.has('head') || A.has('finance'); }
  var css = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat(css);
  var T = window.Tools = {
    add: function (t) {
      L = L.filter(function (x) { return x.id !== t.id; }).concat(t).sort(function (a, b) { return (a.order || 99) - (b.order || 99); });
      // ภาพไอคอนเป็นพื้นหลังที่เบราว์เซอร์เก็บไว้ครั้งเดียว ใช้ซ้ำได้ทุกขนาด
      css.insertRule('.ti-' + t.id + '{background-image:url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">' + (t.icon || '<rect x="8" y="8" width="32" height="32" rx="4" fill="#9cc8ec"/>') + '</svg>') + '")}');
      if (t.page && !$('page-' + t.id)) { var s = document.createElement('section'); s.id = 'page-' + t.id; s.className = 'page pg'; s.hidden = true; $('v-main').appendChild(s); }
      return t;
    },
    icon: function (id, cls) { return '<i class="ti ti-' + id + (cls ? ' ' + cls : '') + '" aria-hidden="true"></i>'; },
    all: function () { return L.slice(); },
    /** เครื่องมือที่บัญชีนี้ใช้ได้ */
    list: function () { return L.filter(function (t) { return t.show ? t.show() : staff(); }); },
    get: function (id) { return L.filter(function (t) { return t.id === id; })[0] || null; },
    can: function (id) { return T.list().some(function (t) { return t.id === id; }); },
    badge: function (t) { return Number(val(t.badge, 0)) || 0; },
    open: function (id) { var t = T.get(id); if (!t) return; if (t.open) t.open(); else A.setView(id); },
    /** คำสั่งย่อยของทุกเครื่องมือ (ช่องค้นหาและรายการที่ปักหมุด) */
    actions: function (t) { return (t.actions || []).filter(function (a) { return !a.show || a.show(); }).map(function (a) { return { id: a.id, k: 'menu:' + a.id, n: val(a.name), s: val(a.desc, ''), key: a.key || '', go: a.go, more: a.more || '', tool: t.id }; }); }
  };

  // ---------- ตัวช่วยของคำสั่งย่อย ----------
  function reg(t) { return function () { A.setView('reg'); window.RegUI.go(t); }; }
  function focus(id) { var n = 0, t = setInterval(function () { var el = $(id); if (el && el.offsetParent) { el.focus(); if (el.select) el.select(); } if ((el && el.offsetParent) || ++n > 20) clearInterval(t); }, 50); }
  function then(p, id) { return function () { p(); setTimeout(function () { focus(id); }, 60); }; }
  function items() { return !(A.caps && A.caps.addItem === false) || !!A.S.view; }
  function year() { return String(((A.S.ref || {}).config || {}).fiscal_year_current || ''); }
  function newItem() { A.setView('reg'); window.RegUI.go('item'); var n = 0, t = setInterval(function () { if ($('im-add')) $('im-add').click(); if ($('im-add') || ++n > 60) clearInterval(t); }, 50); }
  function proc() { A.setView('proc'); U().home(); }
  function docs(rel) { return function () { A.setView('doc'); window.DocUI.open(val(rel)); }; }

  // ---------- เครื่องมือของโปรแกรม ----------
  T.add({ id: 'proc', name: 'งานจัดซื้อ', order: 10, code: 'Digit1', key: 'Ctrl+1', desc: function () { var n = U().jobs().filter(U().active).length; return n ? 'กำลังดำเนินการ ' + n + ' งาน' : 'ไม่มีงานค้าง'; },
    icon: '<rect x="8" y="7" width="32" height="37" rx="4" fill="#1369b8"/><rect x="12" y="12" width="24" height="28" rx="1.5" fill="#fff"/><rect x="17" y="3.5" width="14" height="8" rx="2.5" fill="#e9b44c"/><path d="M16 20l2.5 2.5 4-4.5M16 30l2.5 2.5 4-4.5" fill="none" stroke="#2f9a68" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 21h7M26 31h7" stroke="#9cc8ec" stroke-width="2.6" stroke-linecap="round"/>',
    page: { show: function () { U().refresh(); }, place: function () { return U().place(); }, go: function (s) { return U().goPlace(s); }, front: function () { U().home(); },
      crumbs: function () { return U().crumbs(); }, box: function (s) { return s === 'home' ? $('proc-list') : null; } },
    actions: [
      { id: 'new', name: 'สร้างงานจัดซื้อ', desc: 'เริ่มจัดรายการพัสดุที่ขอซื้อ', key: 'Ctrl+N', go: function () { A.setView('proc'); U().newJob(); }, show: function () { return U().canNew(); }, more: 'เพิ่มงาน ใหม่' },
      { id: 'like', name: 'สร้างงานจากงานเดิม', desc: 'ใช้พัสดุ กรรมการ และร้านค้าของงานที่เคยทำ', go: function () { U().newLike(); }, show: function () { return U().canNew(); }, more: 'คัดลอก ซื้อซ้ำ' },
      { id: 'run', name: 'งานที่กำลังดำเนินการ', desc: 'รายการงานที่ยังไม่เสร็จสิ้น', key: 'Ctrl+1', go: proc, more: 'ค้าง รายการงาน' },
      { id: 'find', name: 'ค้นหางานจัดซื้อ', desc: 'ชื่องาน พัสดุ ร้านค้า หรือเลขที่', go: then(proc, 'p-q') }] });

  T.add({ id: 'doc', name: 'เอกสาร', order: 20, code: 'Digit2', key: 'Ctrl+2', desc: 'โฟลเดอร์เอกสารของทุกงาน',
    icon: '<path d="M4 12a3 3 0 0 1 3-3h11l4.5 5H41a3 3 0 0 1 3 3v21a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#e0a43a"/><rect x="12" y="13" width="24" height="17" rx="1.5" fill="#fff" stroke="#c9d6e2"/><path d="M16 18h16M16 22h11" stroke="#9cc8ec" stroke-width="2"/><path d="M4 24h40v14a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#fbd577"/>',
    page: { show: function () { window.DocUI.show(); }, place: function () { return window.DocUI.place(); }, go: function (s, o) { return window.DocUI.goPlace(s, o); }, keep: function () { return window.DocUI.keep(); },
      front: function () { window.DocUI.open(''); }, crumbs: function () { return window.DocUI.crumbs(); }, menu: function () { return window.DocUI.menu(); }, path: function () { return window.DocUI.path(); }, goText: function (t) { return window.DocUI.goText(t); }, box: function () { return null; }, back: function () { return window.DocUI.backSearch(); } },
    actions: [
      { id: 'year', name: function () { return 'โฟลเดอร์เอกสารปีงบประมาณ ' + year(); }, desc: 'เอกสารของทุกงานในปีนี้', go: docs(function () { return 'ปีงบประมาณ ' + year(); }), show: function () { return !!year(); } },
      { id: 'docs', name: 'เอกสารทั้งหมด', desc: 'ทุกปีงบประมาณ', key: 'Ctrl+2', go: docs('') },
      { id: 'dfind', name: 'ค้นหาเอกสาร', desc: 'ชื่อไฟล์ ชื่องาน หรือเลขที่', go: then(docs(''), 'dx-q') }] });

  T.add({ id: 'wish', name: 'คำขอจากครู', order: 30, code: 'Digit3', key: 'Ctrl+3', desc: function () { var n = window.BrandUI.waitingCount(); return n ? 'รอจัดซื้อ ' + n + ' รายการ' : 'ไม่มีคำขอค้าง'; }, badge: function () { return window.BrandUI.waitingCount(); },
    icon: '<path d="M8 6h32a3 3 0 0 1 3 3v22a3 3 0 0 1-3 3H22l-9 9v-9H8a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z" fill="#4d97d6"/><path d="M13 15h22M13 21h22M13 27h13" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>',
    page: { show: function () { window.BrandUI.show('wish'); } },
    actions: [{ id: 'wish', name: 'คำขอจากครู', desc: 'รายการพัสดุที่เจ้าของโครงการแจ้งไว้', key: 'Ctrl+3', go: function () { A.setView('wish'); }, more: 'พัสดุที่ต้องการ' }] });

  T.add({ id: 'reg', name: 'ทะเบียน', order: 40, code: 'Digit4', key: 'Ctrl+4', desc: 'พัสดุ ร้านค้า กิจกรรม และราคา', badge: function () { return window.RegUI.hold(); },
    icon: '<rect x="7" y="5" width="34" height="38" rx="3" fill="#0d4f8e"/><path d="M12 5h26a3 3 0 0 1 3 3v29H14a2 2 0 0 0-2 2z" fill="#1369b8"/><rect x="18" y="12" width="17" height="10" rx="1.5" fill="#fff"/><path d="M21 15.5h11M21 18.5h7" stroke="#9cc8ec" stroke-width="1.8"/><path d="M12 39a2 2 0 0 1 2-2h27v3a3 3 0 0 1-3 3H14a2 2 0 0 1-2-2z" fill="#dceefb"/><path d="M41 12h3v6h-3zM41 21h3v6h-3z" fill="#e9b44c"/>',
    page: { show: function () { window.RegUI.show(); }, place: function () { return window.RegUI.tab(); }, go: function (s) { window.RegUI.go(s); }, crumbs: function () { return window.RegUI.crumbs(); }, box: function (s) { return $('page-' + s); } },
    actions: [
      { id: 'iadd', name: 'เพิ่มพัสดุ', desc: 'ออกรหัสพัสดุใหม่ตามหมวด', go: newItem, show: function () { return items() && window.ItemUI.can(); } },
      { id: 'price', name: 'ค้นหาราคาพัสดุ', desc: 'ราคาล่าสุด ราคาเฉลี่ย และราคากลาง', go: then(reg('item'), 'im-q'), show: items, more: 'ทะเบียนพัสดุ' },
      { id: 'vadd', name: 'เพิ่มร้านค้า', desc: 'บันทึกผู้ขายรายใหม่', go: function () { reg('vendor')(); U().vendorForm(null, function () { window.RegUI.show(); }); }, show: function () { return window.RegUI.can('addVendor'); }, more: 'ผู้ขาย' },
      { id: 'vend', name: 'ทะเบียนร้านค้า', desc: 'ที่อยู่ โทรศัพท์ และงานที่เคยซื้อ', go: reg('vendor'), more: 'ผู้ขาย' },
      { id: 'plan', name: 'กิจกรรมของแผนงาน', desc: 'งบประมาณ ยอดใช้ และยอดคงเหลือ', go: reg('plan'), more: 'โครงการ งบ' },
      { id: 'brand', name: 'ยี่ห้อและราคา', desc: 'ใช้เทียบราคาก่อนซื้อ', go: reg('brand') }] });

  // เครื่องมือ รายงาน ปฏิทิน เครื่องคิดภาษี สมุดบันทึก และคู่มือ ลงทะเบียนจากไฟล์ของตัวเอง (order 50-90)

  T.add({ id: 'db', name: 'ฐานข้อมูล', order: 94, desc: 'ดู ค้นหา ส่งออก Excel และแก้ไขข้อมูล', show: function () { return A.has('admin'); },
    icon: '<path d="M7 11v26c0 3.9 7.6 7 17 7s17-3.1 17-7V11z" fill="#1369b8"/><path d="M7 24c0 3.9 7.6 7 17 7s17-3.1 17-7M7 34c0 3.9 7.6 7 17 7s17-3.1 17-7" fill="none" stroke="#9cc8ec" stroke-width="2"/><ellipse cx="24" cy="11" rx="17" ry="7" fill="#9cc8ec"/><ellipse cx="24" cy="11" rx="11" ry="3.8" fill="#dceefb"/>',
    page: { show: function () { window.DbUI.show(); }, place: function () { return window.DbUI.place(); }, go: function (s) { return window.DbUI.goPlace(s); }, crumbs: function () { return window.DbUI.crumbs(); }, box: function () { return $('db-g'); } },
    actions: [{ id: 'db', name: 'ฐานข้อมูล', desc: 'ดู ค้นหา ส่งออก Excel และแก้ไขข้อมูล', go: function () { A.setView('db'); } }] });

  T.add({ id: 'set', name: 'ตั้งค่า', order: 98, desc: 'ที่เก็บเอกสาร การสำรองข้อมูล และหน้าจอ', show: function () { return true; }, open: function () { A.settings(); },
    icon: '<path d="M20.8 4h6.4l1 5.2 3.9 1.6 4.4-2.9 4.5 4.5-2.9 4.4 1.6 3.9 5.3 1v6.5l-5.3 1-1.6 3.9 2.9 4.4-4.5 4.5-4.4-2.9-3.9 1.6-1 5.3h-6.4l-1-5.3-3.9-1.6-4.4 2.9L7 37.5l2.9-4.4-1.6-3.9-5.3-1v-6.5l5.3-1 1.6-3.9L7 12.4l4.5-4.5 4.4 2.9 3.9-1.6z" fill="#6f8aa5"/><circle cx="24" cy="25" r="8.5" fill="#fff"/><circle cx="24" cy="25" r="4.5" fill="#9cc8ec"/>',
    actions: [
      { id: 'bk', name: 'สำรองข้อมูลทันที', desc: 'เก็บสำเนาข้อมูลไว้ในเครื่องนี้', go: function () { A.settingsDo('m-backup'); }, show: function () { return A.S.isLocal; } },
      { id: 'pack', name: 'สำเนาลงแฟลชไดรฟ์', desc: 'เอกสาร แฟ้มแนบ และข้อมูล ไปไว้ในไดรฟ์อื่น', go: function () { A.settingsDo('pk-go', false); }, show: function () { return A.S.isLocal; }, more: 'ย้ายเครื่อง สำรอง usb' },
      { id: 'tpl', name: 'ดึงแม่แบบเอกสารใหม่', desc: 'ใช้เมื่อมีการปรับปรุงแม่แบบ ต้องมีอินเทอร์เน็ต', go: function () { A.settingsDo('d-refresh'); } },
      { id: 'upd', name: 'ตรวจสอบรุ่นใหม่', desc: 'ต้องมีอินเทอร์เน็ต', go: function () { A.settingsDo('s-upd'); }, more: 'อัปเดต' },
      { id: 'set', name: 'ตั้งค่า', desc: 'ที่เก็บเอกสาร การสำรองข้อมูล และหน้าจอ', go: function () { A.settings(); } }] });

  // หน้าที่ไม่ได้อยู่บนหน้าแรกแต่มีที่อยู่ของตัวเอง
  T.extra = {
    info: { t: function () { return ''; }, page: { show: function (o) { window.LinkUI.show(o && o.key, o && o.top); }, place: function () { return window.LinkUI.cur(); }, crumbs: function () { return window.LinkUI.crumbs(); } } },
    me: { t: function () { return 'บัญชีของฉัน'; }, page: { show: function () { A.drawMe(); } } }
  };
})();
