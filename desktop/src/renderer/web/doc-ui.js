/* doc-ui.js — หน้า "เอกสาร" แบบ File Explorer: คำสั่งด้านบน แผงโฟลเดอร์ซ้าย รายการไฟล์ขวา · ที่อยู่และปุ่มย้อนกลับใช้ของแถบบนสุด (app.js)
 * คลิก = เลือก · ดับเบิลคลิกหรือ Enter = เปิด · คลิกขวา = คำสั่ง · ใช้แป้นพิมพ์เหมือน Windows (ลูกศร Backspace Alt+ลูกศร F5 Ctrl+C Ctrl+F)
 * อ่านโฟลเดอร์จริงทีละโฟลเดอร์ผ่าน window.api.docFs (src/main/docfs.js) เก็บไว้แค่โฟลเดอร์ที่เปิดอยู่ */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, FX = window.FX;
  var CUR = null, SEL = {}, LEAD = '', Q = '', FORM = '', HITS = null, SORT = {}, VIEW = 'list', PINS = null, seq = 0, GOING = 0, ROWS = [], YEARS = [], LOADED = false, qT = null, typed = '', typedT = null;
  function U() { return window.ProcUI; }
  function api(op, a) { return window.api.docFs(op, a || {}).then(function (r) { if (!r.ok) { var e = new Error(r.error.message); e.code = r.error.code; throw e; } return r.data; }); }
  function bad(e) { A.toast(e.message, true); }

  // ---------- ข้อมูลที่ใช้แสดง ----------
  var KIND = { docx: ['เอกสาร Word', 'w'], doc: ['เอกสาร Word', 'w'], rtf: ['เอกสารข้อความ', 'w'], pdf: ['เอกสาร PDF', 'p'], xlsx: ['สมุดงาน Excel', 'x'], xls: ['สมุดงาน Excel', 'x'], csv: ['ตารางข้อมูล CSV', 'x'], pptx: ['งานนำเสนอ', 'g'], ppt: ['งานนำเสนอ', 'g'], jpg: ['รูปภาพ', 'i'], jpeg: ['รูปภาพ', 'i'], png: ['รูปภาพ', 'i'], gif: ['รูปภาพ', 'i'], webp: ['รูปภาพ', 'i'], heic: ['รูปภาพ', 'i'], bmp: ['รูปภาพ', 'i'], tif: ['รูปภาพ', 'i'], tiff: ['รูปภาพ', 'i'], txt: ['ไฟล์ข้อความ', 'g'], zip: ['ไฟล์บีบอัด', 'g'] };
  function ext(n) { var m = n.match(/\.([^.]+)$/); return m ? m[1].toLowerCase() : ''; }
  function job(id) { return id ? U().jobs().filter(function (r) { return r.proc_id === id; })[0] || null : null; }
  function jname(j) { return String(j.subject || '').replace(/^⏳ /, '') || 'งานที่ยังไม่มีชื่อ'; }
  function isYear(r) { return /^ปีงบประมาณ [^/]+$/.test(r); }
  /** รายการดิบ → สิ่งที่แสดง */
  function row(o) {
    var j = o.d || o.none ? job(o.id) : null, m = U().meta(), k = ext(o.n);
    var x = { r: o.none ? 'job:' + o.id : o.r, d: !!o.d, none: !!o.none, n: j ? jname(j) : o.n, file: o.n, id: o.id || '', t: o.t || 0, s: o.s, ic: o.none ? 'n' : o.d ? (o.id ? 'j' : 'f') : (KIND[k] || [0, 'g'])[1], sub: '', st: '' };
    x.kind = o.none ? 'ยังไม่มีเอกสาร' : o.d ? (o.id ? 'โฟลเดอร์งาน' : 'โฟลเดอร์') : (KIND[k] || ['ไฟล์ ' + k.toUpperCase()])[0];
    if (j) { x.no = U().docNo(j); x.sub = [x.no ? 'เลขที่ ' + x.no : 'ยังไม่มีเลขที่', j.vendor].filter(Boolean).join(' · '); x.st = (m && m.status[j.status]) || ''; }
    else if (o.d && isYear(o.r)) x.sub = (o.c || 0) + ' งาน';
    if (HITS && !o.none) x.at = o.r.indexOf('/') < 0 ? 'เอกสารทั้งหมด' : o.r.slice(0, o.r.lastIndexOf('/')).split('/').join(' › ');
    return x;
  }
  function when(ms) { return ms ? U().when(new Date(ms + 7 * 3600e3).toISOString().slice(0, 16)) : ''; }
  function size(n) { return n === undefined ? '' : n < 1024 ? n + ' ไบต์' : n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }
  /** โฟลเดอร์ปี: งานที่เพิ่งแก้ขึ้นก่อน · ที่อื่น: เรียงตามชื่อเหมือน Windows */
  function sortKey() { return HITS ? 'q' : isYear(CUR.rel) ? 'y' : 'n'; }
  function sorting() { return SORT[sortKey()] || (HITS ? { k: 'n', d: 1 } : isYear(CUR.rel) ? { k: 't', d: -1 } : CUR.rel ? { k: 'n', d: 1 } : { k: 'n', d: -1 }); }
  function build() {
    var s = sorting(), v = { n: function (x) { return x.file || x.n; }, t: function (x) { return x.t; }, k: function (x) { return x.kind; }, s: function (x) { return x.s || 0; }, st: function (x) { var m = U().meta(), j = job(x.id); return j && m ? m.statusOrder.indexOf(j.status) : -1; } }[s.k];
    ROWS = (HITS ? HITS.items : CUR.items).map(row).sort(function (a, b) {
      if (a.d !== b.d || a.none !== b.none) return (a.none ? 2 : a.d ? 0 : 1) - (b.none ? 2 : b.d ? 0 : 1);
      var p = v(a), q = v(b), c = typeof p === 'number' ? p - q : String(p).localeCompare(String(q), 'th', { numeric: true });
      return (c || String(a.file).localeCompare(String(b.file), 'th', { numeric: true })) * s.d;
    });
  }

  // ---------- ไอคอน (วาดเอง) ----------
  var IC = {
    f: '<path d="M2 5.5A1.5 1.5 0 0 1 3.5 4H9l2 2.2h9.5A1.5 1.5 0 0 1 22 7.7V18.5A1.5 1.5 0 0 1 20.5 20h-17A1.5 1.5 0 0 1 2 18.5z" fill="#e9b44c"/><path d="M2 9h20v9.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5z" fill="#fbd577"/>',
    page: '<path d="M5 2h9.5L20 7.5V21a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" fill="#fff" stroke="#9fb0c1"/><path d="M14.5 2v5.5H20" fill="#e8eef4" stroke="#9fb0c1"/>'
  };
  function tag(t, c) { return IC.page + '<rect x="1.5" y="11" width="15" height="8" rx="1.5" fill="' + c + '"/><text x="9" y="17.2" font-size="6.2" font-weight="700" fill="#fff" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif">' + t + '</text>'; }
  IC.w = tag('W', '#1f5fae'); IC.p = tag('PDF', '#b8302a'); IC.x = tag('X', '#1f7a4d'); IC.g = IC.page + '<path d="M7.5 11h9M7.5 14h9M7.5 17h6" stroke="#9fb0c1"/>';
  IC.i = IC.page + '<circle cx="9" cy="12" r="1.5" fill="#e9b44c"/><path d="M6 19l4-4.5 2.5 2.5 2-2 3.5 4z" fill="#5f9fd8"/>';
  IC.j = IC.f + '<rect x="6" y="11.5" width="12" height="1.5" rx=".7" fill="#b98420"/><rect x="6" y="14.5" width="8" height="1.5" rx=".7" fill="#b98420"/>';
  IC.n = '<path d="M2 5.5A1.5 1.5 0 0 1 3.5 4H9l2 2.2h9.5A1.5 1.5 0 0 1 22 7.7V18.5A1.5 1.5 0 0 1 20.5 20h-17A1.5 1.5 0 0 1 2 18.5z" fill="none" stroke="#9fb0c1" stroke-dasharray="2.5 2"/>';
  /* ไอคอนไฟล์เป็นภาพพื้นหลังที่เบราว์เซอร์เก็บไว้ครั้งเดียว: รายการหลายร้อยแถวเลื่อนไม่หน่วงบนเครื่องที่ไม่มีการ์ดจอ */
  (function () { var c = new CSSStyleSheet(); c.replaceSync(Object.keys(IC).map(function (k) { return '.xi-' + k + '{background-image:url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + IC[k] + '</svg>') + '")}'; }).join('')); document.adoptedStyleSheets = document.adoptedStyleSheets.concat(c); })();
  function icon(k) { return '<i class="xi xi-' + k + '" aria-hidden="true"></i>'; }
  var LN = { back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7', up: 'M12 20V5M5.5 11.5L12 5l6.5 6.5', re: 'M19.5 12a7.5 7.5 0 1 1-2.300-5.400M19.5 3.5v4.300h-4.300', open: 'M4 6h6l2 2h8v10H4zM12 11v5M9.5 13.5L12 16l2.5-2.5', copy: 'M8 8h11v12H8zM5 16V4h11', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', win: 'M4 5h16v14H4zM4 9h16', job: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', time: 'M12 7v5l3.5 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z' };
  function line(k) { return '<svg class="xl" viewBox="0 0 24 24" aria-hidden="true"><path d="' + LN[k] + '"/></svg>'; }

  // ---------- วาด ----------
  var CMDS = [['open', 'open', 'เปิด'], ['copy', 'copy', 'คัดลอกไฟล์'], ['out', 'out', 'ส่งออกไปที่อื่น'], ['print', 'print', 'พิมพ์'], ['job', 'job', 'ไปที่งานจัดซื้อ']];
  function frame() {
    var root = $('page-doc'); if ($('dx')) return;
    var nb = function (id, ic, t) { return '<button type="button" class="xn" id="' + id + '" title="' + t + '" aria-label="' + t + '">' + line(ic) + '</button>'; };
    root.innerHTML = '<div class="dx" id="dx"><div class="dx-cmd" role="toolbar" aria-label="คำสั่ง">' + nb('dx-up', 'up', 'ขึ้นหนึ่งระดับ (Alt+ลูกศรขึ้น)') + nb('dx-re', 're', 'อ่านใหม่ (F5)') + '<i class="vl"></i>' + CMDS.map(function (c) { return '<button type="button" class="xc" data-c="' + c[0] + '" title="' + c[2] + '">' + A.ic(c[1]) + '<span>' + c[2] + '</span></button>'; }).join('') +
      '<span class="sp"></span><select id="dx-form" aria-label="ชนิดเอกสาร" title="แสดงเฉพาะเอกสารชนิดนี้"></select><div class="xv" role="group" aria-label="มุมมอง"><button type="button" data-v="list">รายละเอียด</button><button type="button" data-v="icon">ไอคอน</button></div>' +
      '<input class="dx-q" id="dx-q" type="search" aria-label="ค้นหาเอกสาร" autocomplete="off"></div>' +
      '<div class="dx-b"><nav class="dx-l" id="dx-l" aria-label="โฟลเดอร์"></nav><div class="dx-m" id="dx-m" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="รายการในโฟลเดอร์"></div></div><div class="dx-s" id="dx-s" role="status"></div></div>';
    bind();
  }
  function crumbs() { var parts = CUR.rel.split('/').filter(String); $('dx-up').disabled = !CUR.rel; $('dx-q').placeholder = 'ค้นหาใน ' + (parts[parts.length - 1] || 'เอกสารทั้งหมด'); A.crumb(); }
  function pins() { if (!PINS) PINS = ((window.__docPrefs && window.__docPrefs()) || {}).pins || []; return PINS; }
  function side() {
    var on = function (r) { return CUR.rel === r && !HITS; }, it = function (r, ic, n, x) { return { t: n, ic: ic, on: on(r), at: 'data-go="' + esc(r) + '"', x: x }; };
    var rec = U().jobs().filter(function (j) { return j.status !== 'void'; }).slice(0, 6);
    A.side($('dx-l'), 'doc', [{ id: 'all', h: 'ปีงบประมาณ', items: [it('', line('home'), 'เอกสารทั้งหมด')].concat(YEARS.map(function (y) { return it(y.r, icon('f'), y.n); })) },
      { id: 'pin', h: 'ปักหมุดไว้', items: pins().map(function (p) { return it(p.r, icon('f'), p.n, '<button type="button" class="px" data-unpin="' + esc(p.r) + '" title="เลิกปักหมุด" aria-label="เลิกปักหมุด ' + esc(p.n) + '">×</button>'); }) },
      { id: 'rec', h: 'งานล่าสุด', items: rec.map(function (j) { return { t: jname(j), sub: U().docNo(j) ? 'เลขที่ ' + U().docNo(j) : 'ยังไม่มีเลขที่', ic: icon('j'), at: 'data-gojob="' + esc(j.proc_id) + '"' }; }) }]);
  }
  function cols() { return HITS ? [['n', 'ชื่อ'], ['', 'ที่อยู่', 'at'], ['t', 'วันที่แก้ไข', 'tm'], ['k', 'ประเภท', 'kd'], ['s', 'ขนาด', 'sz']] : isYear(CUR.rel) ? [['n', 'ชื่อ'], ['st', 'สถานะงาน', 'kd'], ['t', 'วันที่แก้ไข', 'tm'], ['k', 'ประเภท', 'kd']] : [['n', 'ชื่อ'], ['t', 'วันที่แก้ไข', 'tm'], ['k', 'ประเภท', 'kd'], ['s', 'ขนาด', 'sz']]; }
  function draw(keep) {
    if (!CUR || !$('dx')) return; build(); crumbs(); side(); forms();
    var m = $('dx-m'), top = keep ? m.scrollTop : 0, s = sorting(), c = cols(), h = '';
    Object.keys(SEL).forEach(function (r) { if (!ROWS.some(function (x) { return x.r === r; })) delete SEL[r]; });
    if (!ROWS.length) h = '<p class="dx-e">' + (HITS ? 'ไม่พบรายการที่ตรงกับการค้นหา' : CUR.rel ? 'โฟลเดอร์นี้ว่าง' : '' + (A.S.draftMode ? 'ไม่มีไฟล์เอกสารในเครื่องนี้ เอกสารของงานจัดทำและเก็บอยู่ที่เครื่องหลัก' : 'ยังไม่มีเอกสาร เอกสารที่จัดทำจากหน้างานจัดซื้อจะแสดงที่นี่') + '') + '</p>';
    else if (VIEW === 'icon') h = '<div class="dx-g">' + ROWS.map(function (x, i) { return '<div class="gi" role="option" id="dxr' + i + '" data-i="' + i + '" aria-selected="' + !!SEL[x.r] + '" title="' + esc(x.file) + '">' + icon(x.ic) + '<span class="gn">' + esc(x.n) + '</span>' + (x.sub ? '<small>' + esc(x.no ? 'เลขที่ ' + x.no : x.sub) + '</small>' : '') + '</div>'; }).join('') + '</div>';
    else h = '<div class="dx-t c' + (HITS ? 5 : isYear(CUR.rel) ? 'y' : 4) + '"><div class="xr dh">' + c.map(function (x) { return '<span class="' + (x[2] || '') + '">' + (x[0] ? '<button type="button" data-sort="' + x[0] + '"' + (s.k === x[0] ? ' class="on" aria-label="' + x[1] + (s.d > 0 ? ' เรียงจากน้อยไปมาก' : ' เรียงจากมากไปน้อย') + '"' : '') + '>' + x[1] + (s.k === x[0] ? '<i aria-hidden="true">' + (s.d > 0 ? '▲' : '▼') + '</i>' : '') + '</button>' : x[1]) + '</span>'; }).join('') + '</div>' +
      ROWS.map(function (x, i) {
        return (i % 20 ? '' : (i ? '</div>' : '') + '<div class="bk">') + '<div class="xr" role="option" id="dxr' + i + '" data-i="' + i + '" aria-selected="' + !!SEL[x.r] + '" title="' + esc(x.file) + '"><span class="nm1">' + icon(x.ic) + '<span><b>' + esc(x.n) + '</b>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span></span>' +
          c.slice(1).map(function (k) { return '<span class="' + k[2] + '">' + esc(k[2] === 'at' ? x.at || '' : k[0] === 't' ? when(x.t) : k[0] === 'k' ? x.kind : k[0] === 'st' ? x.st : size(x.s)) + '</span>'; }).join('') + '</div>';
      }).join('') + '</div></div>';
    if (HITS && HITS.more) h += '<p class="dx-e">มีอีก ' + HITS.more + ' รายการ พิมพ์คำค้นเพิ่มเพื่อให้แคบลง</p>';
    m.innerHTML = h; m.scrollTop = top; mark();
  }
  function forms() {
    var m = U().meta(), fk = m ? m.steps.reduce(function (a, s) { return a.concat(s.forms); }, []) : [], el = $('dx-form');
    var h = '<option value="">เอกสารทุกชนิด</option>' + fk.map(function (f) { return '<option value="' + f + '">' + esc(U().formName(f)) + '</option>'; }).join('') + '<option value="ALL">เอกสารรวมเล่ม</option><option value="other">ไฟล์ที่เพิ่มเอง</option>';
    if (el.__h !== h) { el.__h = h; el.innerHTML = h; } el.value = FORM;
    Array.prototype.forEach.call(document.querySelectorAll('#dx .xv button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === VIEW)); });
  }
  function picked() { return ROWS.filter(function (x) { return SEL[x.r]; }); }
  /** งานที่เกี่ยวข้องกับสิ่งที่เลือก หรือโฟลเดอร์ที่เปิดอยู่ */
  function jobOf() { var p = picked(); var id = p.length ? p[0].id || (!HITS && CUR.job) : !HITS && CUR.job; return id && job(id) ? id : ''; }
  function can(c) { var p = picked(), real = p.filter(function (x) { return !x.none; }); var allReal = real.length > 0 && real.length === p.length; return { open: p.length === 1, copy: allReal, out: allReal, print: allReal && p.every(function (x) { return !x.d && /^[wpxig]$/.test(x.ic) && PRINT.test(x.file); }), pdf: p.length === 1 && p[0].ic === 'w' && /\.docx?$/i.test(p[0].file), name: real.length === 1, path: real.length === 1 || (!p.length && !HITS), win: real.length === 1 || (!p.length && !HITS), job: !!jobOf(), pin: p.length === 1 ? p[0].d : !p.length && !HITS && !!CUR.rel }[c]; }
  var PRINT = /\.(docx?|pdf|xlsx?|jpe?g|png|txt)$/i;
  function mark() {
    var m = $('dx-m'), p = picked(), li = -1;
    Array.prototype.forEach.call(m.querySelectorAll('[data-i]'), function (e) { var x = ROWS[e.getAttribute('data-i')], on = !!SEL[x.r]; if (x.r === LEAD) li = e.getAttribute('data-i'); if ((e.getAttribute('aria-selected') === 'true') !== on) e.setAttribute('aria-selected', String(on)); e.classList.toggle('lead', x.r === LEAD); });
    if (li >= 0) m.setAttribute('aria-activedescendant', 'dxr' + li); else m.removeAttribute('aria-activedescendant');
    Array.prototype.forEach.call(document.querySelectorAll('#dx [data-c]'), function (b) { b.disabled = !can(b.getAttribute('data-c')); });
    var sum = p.reduce(function (n, x) { return n + (x.s || 0); }, 0);
    $('dx-s').textContent = (HITS ? 'พบ ' : '') + ROWS.length + (HITS && HITS.more ? ' รายการแรก' : ' รายการ') + (p.length ? ' · เลือก ' + p.length + ' รายการ' + (sum ? ' ' + size(sum) : '') : '');
  }

  // ---------- ไปที่ต่าง ๆ ----------
  /** เปิดโฟลเดอร์: อ่านเสร็จแล้วค่อยเปลี่ยนจอ ของเดิมยังอยู่ระหว่างรอ · back = กลับมาจากปุ่มย้อนกลับ { sel, lead, top } */
  function go(rel, o) {
    o = o || {}; var my = ++seq, end = function () { if (GOING === my) GOING = 0; }; if (!o.stay) GOING = my; if (!o.stay && !o.back && CUR && LOADED && !$('page-doc').hidden) A.mark();
    return api('list', { rel: rel }).then(function (d) { end(); return d; }, function (e) { end(); throw e; }).then(function (d) {
      if (my !== seq || !$('dx')) return;
      var was = CUR ? CUR.rel : ''; CUR = d; HITS = null; if (!o.stay) { Q = ''; FORM = ''; $('dx-q').value = ''; }
      if (!d.rel) YEARS = d.items.filter(function (x) { return x.d; }).sort(function (a, b) { return a.n < b.n ? 1 : -1; });
      if (!o.stay) { SEL = {}; LEAD = ''; if (o.pick) { SEL[o.pick] = 1; LEAD = o.pick; } else if (o.back) { (o.back.sel || []).forEach(function (r) { SEL[r] = 1; }); LEAD = o.back.lead || ''; } }
      draw(o.stay); if (o.back && o.back.top) $('dx-m').scrollTop = o.back.top; if (o.pick) reveal();
      if (!o.stay) { FX.enter($('dx-m').firstElementChild, d.rel.length > was.length ? 'right' : 'left'); if (o.focus !== false) $('dx-m').focus({ preventScroll: true }); }
    });
  }
  function to(rel, o) { return go(rel, o).catch(function (e) { if (e.code === 'NOT_FOUND') pins().some(function (p) { return p.r === rel; }) && unpin(rel); bad(e); }); }
  function up() { if (CUR.rel) to(CUR.rel.split('/').slice(0, -1).join('/'), { pick: CUR.rel }); }
  function goJob(id) {
    var j = job(id); if (!j) return;
    return api('search', { q: id, rel: '' }).then(function (d) { var f = d.items.filter(function (x) { return x.d && x.id === id; })[0]; if (f) return to(f.r); A.toast('งานนี้ยังไม่มีเอกสาร จัดทำได้จากหน้างานจัดซื้อ'); }).catch(bad);
  }
  function find() {
    var my = ++seq; if (!Q.trim() && !FORM) { HITS = null; SEL = {}; draw(); return; }
    api('search', { q: Q, rel: CUR.rel, form: FORM }).then(function (d) { if (my !== seq || !$('dx')) return; HITS = d; SEL = {}; LEAD = ''; draw(); }).catch(bad);
  }
  function clearQ() { Q = ''; FORM = ''; $('dx-q').value = ''; find(); }
  function reload() { if (!CUR || GOING) return Promise.resolve(); var at = seq; return api('dirty').then(function () { if (at !== seq) return; if (HITS) { find(); return; } return go(CUR.rel, { stay: true }); }).catch(function (e) { if (e.code === 'NOT_FOUND' && CUR.rel) return to(''); bad(e); }); }

  /** พิมพ์ที่อยู่ในแถบบนสุด */
  function goText(t) {
    return api('go', { text: t, from: CUR ? CUR.rel : '' }).then(function (r) { if (r.outside) { A.toast('ที่อยู่นี้อยู่นอกโฟลเดอร์เอกสารของโปรแกรม จึงเปิดใน File Explorer ให้แล้ว'); return; } return go(r.rel, r.file ? { pick: (r.rel ? r.rel + '/' : '') + r.file } : {}); });
  }

  // ---------- คำสั่ง ----------
  function openRow(x) { if (x.none) return A.openJob(x.id); if (x.d) return to(x.r); api('open', { rel: x.r }).then(function (r) { if (r.revealed) A.toast('ไฟล์ชนิดนี้เปิดจากโปรแกรมไม่ได้ จึงแสดงใน File Explorer ให้แล้ว'); }).catch(bad); }
  function unpin(r) { PINS = pins().filter(function (p) { return p.r !== r; }); window.__docPrefs({ pins: PINS }); side(); }
  function cmd(c) {
    if (!can(c)) return; var p = picked(), x = p[0], rel = x ? x.r : CUR.rel;
    if (c === 'open') openRow(x);
    else if (c === 'copy') api('copy', { rels: p.map(function (y) { return y.r; }) }).then(function (n) { A.toast('คัดลอก ' + n + ' รายการแล้ว นำไปวางในโฟลเดอร์หรืออีเมลได้'); }).catch(bad);
    else if (c === 'out') api('export', { rels: p.map(function (y) { return y.r; }) }).then(function (n) { if (n) A.toast('ส่งออก ' + n + ' รายการแล้ว'); }).catch(bad);
    else if (c === 'print') api('print', { rels: p.map(function (y) { return y.r; }) }).then(function (n) { A.toast('ส่ง ' + n + ' ไฟล์ไปที่เครื่องพิมพ์หลักของ Windows แล้ว'); }).catch(bad);
    else if (c === 'pdf') { A.toast('กำลังเปิดเป็น PDF'); api('pdf', { rel: rel }).then(function (r) { if (r.made) reload(); }).catch(bad); }
    else if (c === 'name') A.copy(x.file.replace(/\.[^.]+$/, ''), 'คัดลอกชื่อแล้ว');
    else if (c === 'path') { var sep = CUR.root.indexOf('\\') >= 0 ? '\\' : '/'; window.api.copyText([CUR.root.replace(/[\\/]+$/, '')].concat(rel ? rel.split('/') : []).join(sep)).then(function () { A.toast('คัดลอกที่อยู่แล้ว'); }); }
    else if (c === 'win') api('reveal', { rel: rel }).catch(bad);
    else if (c === 'job') A.openJob(jobOf());
    else if (c === 'pin') { if (pins().some(function (y) { return y.r === rel; })) return unpin(rel); PINS = pins().concat({ r: rel, n: x ? x.n : CUR.rel.split('/').pop() }).slice(-12); window.__docPrefs({ pins: PINS }); side(); }
  }
  /** เมนูคลิกขวา: บนไฟล์หรือโฟลเดอร์ = คำสั่งของสิ่งที่เลือก · ที่ว่าง = คำสั่งของโฟลเดอร์ที่เปิดอยู่ */
  function menu() {
    var p = picked(), rel = p.length ? p[0].r : CUR.rel, pinned = pins().some(function (y) { return y.r === rel; }), jid = jobOf(), c = function (k, ic, t, key) { return can(k) && { t: t, ic: ic, key: key, go: function () { cmd(k); $('dx-m').focus({ preventScroll: true }); } }; };
    var pin = c('pin', 'pin', pinned ? 'เลิกปักหมุด' : 'ปักหมุดไว้ทางซ้าย'), tail = [c('path', 'link', 'คัดลอกที่อยู่'), c('win', 'win', 'เปิดใน File Explorer'), pin, '-', c('job', 'job', 'ไปที่งานจัดซื้อ')];
    if (p.length) return [c('open', 'open', 'เปิด', 'Enter'), c('pdf', 'pdf', 'เปิดเป็น PDF'), c('print', 'print', 'พิมพ์'), '-', c('copy', 'copy', 'คัดลอก' + (p.length > 1 ? ' ' + p.length + ' รายการ' : p[0].d ? 'ทั้งโฟลเดอร์' : 'ไฟล์'), 'Ctrl+C'), c('name', 'row', 'คัดลอกชื่อ'), c('out', 'out', 'ส่งออกไปที่อื่น…'), '-'].concat(tail);
    var s = sorting(), st = function (k) { return function () { SORT[sortKey()] = { k: k, d: s.k === k ? -s.d : k === 't' || k === 's' ? -1 : 1 }; draw(); }; };
    return [{ t: 'มุมมอง', ic: 'view', sub: [['list', 'รายละเอียด'], ['icon', 'ไอคอน']].map(function (v) { return { t: v[1], on: VIEW === v[0], go: function () { view(v[0]); } }; }) },
      { t: 'เรียงตาม', ic: 'sort', sub: cols().filter(function (k) { return k[0]; }).map(function (k) { return { t: k[1] + (s.k === k[0] ? (s.d > 0 ? ' (น้อยไปมาก)' : ' (มากไปน้อย)') : ''), on: s.k === k[0], go: st(k[0]) }; }) },
      { t: 'เลือกทั้งหมด', ic: 'all', key: 'Ctrl+A', dis: !ROWS.length, go: all }, { t: 'อ่านใหม่', ic: 're', key: 'F5', go: reload }, '-',
      !HITS && CUR.rel && { t: 'คัดลอกทั้งโฟลเดอร์', ic: 'copy', go: function () { api('copy', { rels: [CUR.rel] }).then(function () { A.toast('คัดลอกทั้งโฟลเดอร์แล้ว นำไปวางที่อื่นได้'); }).catch(bad); } }, !HITS && CUR.rel && { t: 'ส่งออกทั้งโฟลเดอร์ไปที่อื่น…', ic: 'out', go: function () { api('export', { rels: [CUR.rel] }).then(function (n) { if (n) A.toast('ส่งออกแล้ว'); }).catch(bad); } },
      jid && { t: 'จัดทำเอกสารใหม่', ic: 'job', go: function () { A.openJob(jid, true); } }, jid && window.AttUI && { t: 'เพิ่มไฟล์ในแฟ้มแนบ…', ic: 'clip', go: function () { window.AttUI.open(jid); } }, '-'].concat(tail);
  }
  A.ctx(function (t) { if (!t.closest('#page-doc') || !CUR) return null; var l = t.closest('[data-gojob]'); if (l) return A.keyMenu('job:' + l.getAttribute('data-gojob')); if (!t.closest('#dx-m') || t.closest('.dh')) return null; return menu(); });
  function all() { ROWS.forEach(function (x) { if (!x.none) SEL[x.r] = 1; }); mark(); $('dx-m').focus({ preventScroll: true }); }
  function view(v) { VIEW = v; window.__docPrefs({ view: v }); draw(true); reveal(); }

  // ---------- เลือก ----------
  function reveal() { var i = ROWS.map(function (x) { return x.r; }).indexOf(LEAD), el = $('dxr' + i); if (el) { var m = $('dx-m'), a = el.getBoundingClientRect(), b = m.getBoundingClientRect(), hd = VIEW === 'list' ? 38 : 0; if (a.top < b.top + hd) m.scrollTop -= b.top + hd - a.top; else if (a.bottom > b.bottom) m.scrollTop += a.bottom - b.bottom; } }
  var ANCHOR = -1;
  function pick(i, e) {
    var x = ROWS[i]; if (!x) return;
    if (e && e.shiftKey && ANCHOR >= 0) { SEL = {}; for (var k = Math.min(ANCHOR, i); k <= Math.max(ANCHOR, i); k++) SEL[ROWS[k].r] = 1; }
    else if (e && (e.ctrlKey || e.metaKey) && e.type !== 'keydown') { if (SEL[x.r]) delete SEL[x.r]; else SEL[x.r] = 1; ANCHOR = i; }
    else { SEL = {}; SEL[x.r] = 1; ANCHOR = i; }
    LEAD = x.r; mark(); reveal();
  }
  function keys(e) {
    var i = ROWS.map(function (x) { return x.r; }).indexOf(LEAD), n = ROWS.length, w = 1, j = null;
    if (VIEW === 'icon' && n) { var g = $('dx-m').querySelector('.dx-g'); w = Math.max(1, Math.floor(g.clientWidth / (g.firstChild.offsetWidth + 6))); }
    var page = Math.max(1, Math.floor($('dx-m').clientHeight / 46));
    if (e.altKey) return;
    if (e.key === 'ArrowDown') j = i < 0 ? 0 : i + w; else if (e.key === 'ArrowUp') j = i < 0 ? 0 : i - w; else if (VIEW === 'icon' && e.key === 'ArrowRight') j = i + 1; else if (VIEW === 'icon' && e.key === 'ArrowLeft') j = i - 1;
    else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = n - 1; else if (e.key === 'PageDown') j = Math.min(n - 1, i + page); else if (e.key === 'PageUp') j = Math.max(0, i - page);
    if (j !== null) { e.preventDefault(); if (j >= 0 && j < n) pick(j, e); return; }
    if (e.key === 'Enter') { e.preventDefault(); cmd('open'); }
    else if (e.key === 'Backspace') { e.preventDefault(); if (HITS) clearQ(); else up(); }
    else if (e.key === 'Escape' && (HITS || picked().length)) { e.stopPropagation(); if (picked().length) { SEL = {}; mark(); } else clearQ(); }
    else if ((e.ctrlKey || e.metaKey) && /^[cแ]$/i.test(e.key)) { if (String(getSelection())) return; e.preventDefault(); cmd('copy'); }
    else if ((e.ctrlKey || e.metaKey) && /^[aฟ]$/i.test(e.key)) { e.preventDefault(); all(); }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); var el = $('dxr' + i), r = (el || $('dx-m')).getBoundingClientRect(); A.pop(menu(), { x: r.left + 60, y: r.top + 24, keys: true }); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { // พิมพ์ตัวอักษรขึ้นต้น กระโดดไปที่ชื่อนั้น
      clearTimeout(typedT); typed += e.key.toLowerCase(); typedT = setTimeout(function () { typed = ''; }, 800); if (e.key === ' ') e.preventDefault();
      var from = typed.length > 1 ? Math.max(0, i) : i + 1; for (var k = 0; k < n; k++) { var x = ROWS[(from + k) % n]; if (x.n.toLowerCase().indexOf(typed) === 0 || x.file.toLowerCase().indexOf(typed) === 0 || String(x.no || '').indexOf(typed) === 0) { pick((from + k) % n); break; } }
    }
  }
  function bind() {
    var root = $('dx'), m = $('dx-m');
    $('dx-up').onclick = up; $('dx-re').onclick = reload;
    root.addEventListener('click', function (e) {
      var g = e.target.closest('[data-go]'), j = e.target.closest('[data-gojob]'), c = e.target.closest('[data-c]'), v = e.target.closest('[data-v]'), s = e.target.closest('[data-sort]'), u = e.target.closest('[data-unpin]');
      if (u) return unpin(u.getAttribute('data-unpin')); if (g) return to(g.getAttribute('data-go')); if (j) return goJob(j.getAttribute('data-gojob')); if (c) return cmd(c.getAttribute('data-c'));
      if (v) return view(v.getAttribute('data-v'));
      if (s) { var k = s.getAttribute('data-sort'), o = sorting(); SORT[sortKey()] = { k: k, d: o.k === k ? -o.d : k === 't' || k === 's' ? -1 : 1 }; draw(); }
    });
    $('dx-q').oninput = function () { Q = this.value; clearTimeout(qT); qT = setTimeout(find, 180); };
    $('dx-q').onkeydown = function (e) { if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); m.focus(); if (!picked().length) pick(0); } else if (e.key === 'Escape') { e.preventDefault(); clearQ(); m.focus(); } };
    $('dx-form').onchange = function () { FORM = this.value; find(); };
    m.onmousedown = function (e) { var r = e.target.closest('[data-i]'); if (r && e.button === 0) pick(Number(r.getAttribute('data-i')), e); else if (r && e.button === 2) { var x = ROWS[r.getAttribute('data-i')]; if (!SEL[x.r]) pick(Number(r.getAttribute('data-i'))); } else if (!r && !e.target.closest('button')) { SEL = {}; mark(); } if (e.shiftKey) e.preventDefault(); };
    m.ondblclick = function (e) { var r = e.target.closest('[data-i]'); if (r && !e.ctrlKey && !e.shiftKey) openRow(ROWS[r.getAttribute('data-i')]); };
    m.onkeydown = keys; m.onfocus = function () { if (ROWS.length && !LEAD && !picked().length) { LEAD = ROWS[0].r; mark(); } };
  }
  function shown() { return $('page-doc') && !$('page-doc').hidden && !document.querySelector('.modal-bg') && document.body.classList.contains('in-main') && !$('v-main').classList.contains('hidden'); }
  document.addEventListener('keydown', function (e) {
    if (!shown() || !CUR) return; var c = e.ctrlKey || e.metaKey;
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); up(); }
    else if (e.key === 'F5') { e.preventDefault(); e.stopImmediatePropagation(); reload(); }
    else if (c && /^[feดำ]$/i.test(e.key)) { e.preventDefault(); $('dx-q').focus(); $('dx-q').select(); }
    else if ((c && /^[lส]$/i.test(e.key)) || (e.altKey && /^[dก]$/i.test(e.key)) || e.key === 'F4') { e.preventDefault(); e.stopImmediatePropagation(); A.editAddr(); }
  }, true);
  window.addEventListener('focus', function () { if (shown() && A.S.user) reload(); }); // อาจมีคนวางหรือลบไฟล์จาก Windows

  /** เปิดหน้านี้: ครั้งแรกเริ่มที่โฟลเดอร์บนสุด (มีปีเดียวเข้าไปเลย) ครั้งต่อไปอยู่ที่เดิม */
  var READY = null, WANT = false;
  function ready() { return READY || (READY = go('', { focus: false }).then(function () { LOADED = true; })); }
  function show() {
    frame(); if (LOADED) return reload(); var pr = (window.__docPrefs && window.__docPrefs()) || {}; VIEW = pr.view === 'icon' ? 'icon' : 'list';
    return ready().then(function () { if (WANT) return; var y = String(((A.S.ref || {}).config || {}).fiscal_year_current || ''), f = YEARS.filter(function (x) { return x.n === 'ปีงบประมาณ ' + y; })[0]; if (f && !Q) return go(f.r, { focus: false }); }).catch(bad);
  }
  /** เปิดหน้านี้ที่โฟลเดอร์ที่ระบุ (จากหน้าแรก ปุ่มย้อนกลับ หรือแถบที่อยู่) */
  function open(rel, o) { WANT = true; frame(); return ready().then(function () { return go(rel, o).catch(function (e) { if (e.code !== 'NOT_FOUND') throw e; A.toast('ยังไม่มีโฟลเดอร์นี้ จึงเปิดเอกสารทั้งหมด'); return go(''); }); }).catch(bad); }
  window.DocUI = { show: show, open: open, pins: pins, job: function (id) { WANT = true; frame(); return ready().then(function () { return goJob(id); }); }, dirty: function () { if (CUR && shown()) reload(); },
    // แถบที่อยู่และปุ่มย้อนกลับ
    place: function () { return CUR ? CUR.rel : ''; }, keep: function () { return { sel: Object.keys(SEL), lead: LEAD, top: $('dx-m') ? $('dx-m').scrollTop : 0 }; }, goPlace: function (r, p) { if (CUR && CUR.rel === r && !HITS && LOADED) return reload(); return open(r, { back: (p && p.x) || {} }); },
    path: function () { return CUR ? CUR.path : ''; }, goText: function (t) { WANT = true; frame(); return ready().then(function () { return goText(t); }); }, backSearch: function () { if (!HITS) return false; clearQ(); return true; },
    crumbs: function () { if (!CUR) return []; var r = '', a = CUR.rel.split('/').filter(String).map(function (p) { r += (r ? '/' : '') + p; var x = r, j = p; return { t: j, go: function () { to(x); } }; }); if (HITS) a.push({ t: 'ผลการค้นหา' }); return a; },
    menu: function () { return YEARS.map(function (y) { return { t: y.n, on: !!CUR && CUR.rel.split('/')[0] === y.r, go: function () { A.setView('doc'); open(y.r); } }; }); },
    reset: function () { CUR = null; HITS = null; SEL = {}; PINS = null; LOADED = false; READY = null; WANT = false; SORT = {}; YEARS = []; $('page-doc').innerHTML = ''; } };
})();
