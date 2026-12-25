/* db-ui.js — หน้า "ฐานข้อมูล" ของผู้ดูแลระบบ: รายชื่อตารางซ้าย ข้อมูลขวา ค้นหา เรียง ส่งออก Excel และแก้ทีละช่องเมื่อเปิดการแก้ไข
 * อ่านทีละ 50 แถวผ่าน window.api.db (src/main/dbadmin.js) · คลิกช่อง = ดูข้อความเต็มด้านล่าง · ดับเบิลคลิกหรือ Enter = แก้ */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, toast = A.toast;
  var LIST = null, D = null, NAME = '', Q = '', SORT = '', DIR = 1, OFF = 0, EDIT = false, CELL = null, VIEW = 'data', HIS = null, ED = null, seq = 0;
  function api(op, a) { return window.api.db(op, a || {}).then(function (r) { if (!r.ok) { var e = new Error(r.error.message); e.code = r.error.code; throw e; } return r.data; }); }
  function bad(e) { toast(e.message, true); }
  function n0(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function show1(c, v) { if (v === null || v === undefined || v === '') return ''; if (c.date) { var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/); if (m) return m[3] + '/' + m[2] + '/' + (Number(m[1]) + 543) + m[4].slice(0, 6); }
    if (/^(status|from_status|to_status)$/.test(c.k)) { var st = (window.ProcUI.meta() || {}).status || {}; if (st[v]) return st[v]; }
    return String(v); }

  function frame() {
    if ($('db')) return;
    $('page-db').innerHTML = '<div class="db" id="db"><nav class="db-l" id="db-l" aria-label="ตารางข้อมูล"></nav><section class="db-r"><div class="db-h" id="db-h"></div><div class="db-g" id="db-g" tabindex="0"></div><div class="db-f" id="db-f"></div></section></div>';
    bind();
  }
  function left() {
    A.side($('db-l'), 'db', LIST.groups.map(function (g, i) { return { id: 'g' + i, h: g.name, items: g.tables.map(function (t) { return { t: t.label, n: n0(t.rows), on: t.name === NAME && VIEW === 'data', at: 'data-t="' + t.name + '"' }; }) }; })
      .concat({ id: 'his', h: 'การแก้ไข', items: [{ t: 'ประวัติการแก้ไข', on: VIEW === 'his', at: 'data-his' }] })); A.crumb();
  }
  function head() {
    var h;
    if (VIEW === 'his') h = '<div class="db-t"><h2>ประวัติการแก้ไข</h2><span class="muted small">เฉพาะที่แก้จากหน้าฐานข้อมูล 100 รายการล่าสุด</span></div>';
    else {
      var can = D && D.own === 'edit' && !A.S.readOnly && A.S.isLocal;
      h = '<div class="db-t"><h2>' + esc(D ? D.label : '') + '</h2><input class="search" id="db-q" type="search" placeholder="ค้นหาในตารางนี้" aria-label="ค้นหาในตารางนี้" value="' + esc(Q) + '"><span class="sp"></span>' +
        (can ? '<button type="button" class="btn" id="db-e" aria-pressed="' + EDIT + '">' + (EDIT ? 'ปิดการแก้ไข' : 'แก้ไขข้อมูล') + '</button>' : '') + '<button type="button" class="btn" id="db-x">ส่งออก Excel</button><button type="button" class="btn ghost" id="db-xa">ส่งออกทุกตาราง</button></div>' +
        (!A.S.isLocal ? '<p class="db-n">' + A.viewText() + '</p>' : D && D.note ? '<p class="db-n">' + esc(D.note) + '</p>' : EDIT && can ? '<p class="db-n on">เปิดการแก้ไขอยู่ ดับเบิลคลิกช่องพื้นขาวเพื่อแก้ ช่องสีเทาเป็นรหัสหรือค่าที่โปรแกรมคำนวณ แก้จากหน้านี้ไม่ได้ · โปรแกรมสำรองข้อมูลก่อนแก้ทุกครั้ง และย้อนกลับได้ที่ <button type="button" class="lnk" data-his>ประวัติการแก้ไข</button></p>' : '');
    }
    var a = document.activeElement, p = a && a.id === 'db-q' ? a.selectionStart : -1; $('db-h').innerHTML = h; if (p >= 0 && $('db-q')) { $('db-q').focus(); $('db-q').setSelectionRange(p, p); }
  }
  function grid(keep) {
    var g = $('db-g'), sl = keep ? g.scrollLeft : 0, st = keep ? g.scrollTop : 0; ED = null;
    $('db').classList.toggle('ed', EDIT && VIEW === 'data');
    if (VIEW === 'his') {
      g.innerHTML = !HIS.length ? '<p class="dx-e">ยังไม่มีการแก้ไขจากหน้านี้</p>' : '<table class="db-tb his"><thead><tr><th>เวลา</th><th>ผู้แก้</th><th>ข้อมูลที่แก้</th><th>ค่าเดิม</th><th>ค่าใหม่</th><th></th></tr></thead><tbody>' + HIS.map(function (x) {
        return '<tr><td>' + esc(window.ProcUI.when(String(x.at).slice(0, 16).replace(' ', 'T'))) + '</td><td>' + esc(x.by) + '</td><td><b>' + esc(x.col) + '</b> <span class="muted">' + esc(x.label + ' ' + x.key) + '</span></td><td title="' + esc(x.from) + '">' + esc(x.from === '' ? '(ว่าง)' : x.from) + '</td><td title="' + esc(x.to) + '">' + esc(x.to === '' ? '(ว่าง)' : x.to) + '</td><td>' + (x.undone ? '<span class="muted">ย้อนกลับแล้ว</span>' : A.S.readOnly ? '' : '<button type="button" class="btn small" data-undo="' + esc(x.id) + '">ย้อนกลับ</button>') + '</td></tr>';
      }).join('') + '</tbody></table>';
      $('db-f').innerHTML = ''; return;
    }
    var K = D.key.length;
    g.innerHTML = !D.rows.length ? '<p class="dx-e">' + (Q ? 'ไม่พบข้อมูลที่ตรงกับการค้นหา' : 'ตารางนี้ยังไม่มีข้อมูล') + '</p>' : '<table class="db-tb"><thead><tr>' + D.cols.map(function (c, i) {
      return '<th class="' + (c.num ? 'num ' : '') + (i < 1 ? 'fx' : '') + '" title="' + esc(c.k) + '"><button type="button" data-sort="' + c.k + '">' + esc(c.th) + (SORT === c.k ? '<i>' + (DIR > 0 ? '▲' : '▼') + '</i>' : '') + '</button></th>';
    }).join('') + '</tr></thead><tbody>' + D.rows.map(function (r, y) {
      return '<tr>' + D.cols.map(function (c, x) { var v = show1(c, r[x]); return '<td data-y="' + y + '" data-x="' + x + '" class="' + (c.num ? 'num ' : '') + (x < 1 ? 'fx ' : '') + (c.edit ? '' : 'lk') + '">' + esc(v.length > 80 ? v.slice(0, 80) + '…' : v) + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
    g.scrollLeft = sl; g.scrollTop = st; mark(); foot();
  }
  function td(y, x) { return $('db-g').querySelector('td[data-y="' + y + '"][data-x="' + x + '"]'); }
  function mark() { var o = $('db-g').querySelector('td.cur'); if (o) o.classList.remove('cur'); if (CELL) { var t = td(CELL.y, CELL.x); if (t) t.classList.add('cur'); else CELL = null; } }
  function foot() {
    var end = Math.min(D.total, D.offset + D.rows.length), c = CELL && D.cols[CELL.x], v = CELL ? show1(c, D.rows[CELL.y][CELL.x]) : '';
    $('db-f').innerHTML = '<div class="db-v">' + (c ? '<b>' + esc(c.th) + '</b> <span>' + (v === '' ? '<span class="muted">(ว่าง)</span>' : esc(v)) + '</span>' : '<span class="muted">คลิกช่องเพื่อดูข้อความเต็ม</span>') + '</div><div class="db-p"><span>' + (D.total ? n0(D.offset + 1) + '–' + n0(end) + ' จาก ' + n0(D.total) + ' แถว' : '0 แถว') + '</span><button type="button" class="btn small" data-pg="-1"' + (D.offset ? '' : ' disabled') + '>ก่อนหน้า</button><button type="button" class="btn small" data-pg="1"' + (end < D.total ? '' : ' disabled') + '>ถัดไป</button></div>';
  }
  function pick(y, x, scroll) { if (!D.rows.length) return; CELL = { y: Math.max(0, Math.min(D.rows.length - 1, y)), x: Math.max(0, Math.min(D.cols.length - 1, x)) }; mark(); foot(); if (scroll) { var t = td(CELL.y, CELL.x); if (t) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }

  function load(keep) {
    var my = ++seq;
    return api('list', { table: NAME, q: Q, sort: SORT, dir: DIR, offset: OFF }).then(function (d) { if (my !== seq) return; D = d; OFF = d.offset; if (!keep) CELL = null; if (D.own !== 'edit') EDIT = false; left(); head(); grid(keep); });
  }
  function open(name) { VIEW = 'data'; NAME = name; Q = ''; SORT = ''; DIR = 1; OFF = 0; EDIT = false; load().catch(bad); }
  function tables() { return api('tables').then(function (l) { LIST = l; }); }
  function history() { return api('history').then(function (h) { HIS = h; VIEW = 'his'; EDIT = false; left(); head(); grid(); }); }

  // ---------- แก้ทีละช่อง ----------
  function edit(y, x) {
    var c = D.cols[x], t = td(y, x); if (!t || ED) return;
    if (!EDIT) { if (D.own === 'edit' && !A.S.readOnly && A.S.isLocal) toast('กด “แก้ไขข้อมูล” ก่อน จึงจะแก้ไขได้'); return; }
    if (!c.edit) { toast('ช่อง “' + c.th + '” แก้จากหน้านี้ไม่ได้ เพราะเป็นรหัส สถานะ หรือค่าที่โปรแกรมคำนวณ'); return; }
    var v = show1(c, D.rows[y][x]), long = !Array.isArray(c.edit) && c.edit.charAt(0) === 't' && (v.length > 40 || /^(text|rationale|objectives|reason|note|spec|address)$/.test(c.k)), r = t.getBoundingClientRect(), g = $('db-g').getBoundingClientRect(), el;
    if (Array.isArray(c.edit)) { el = document.createElement('select'); el.innerHTML = (c.edit.indexOf(v) < 0 ? '<option value="' + esc(v) + '">' + esc(v || '(ว่าง)') + '</option>' : '') + c.edit.map(function (o) { return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join(''); }
    else { el = document.createElement(long ? 'textarea' : 'input'); el.value = v; }
    el.className = 'db-in'; el.setAttribute('aria-label', 'แก้ ' + c.th);
    var w = Math.min(g.width - 24, Math.max(r.width, long ? 420 : 160)); el.style.cssText = 'left:' + Math.max(8, Math.min(r.left - g.left, g.width - w - 14)) + 'px;top:' + Math.min(r.top - g.top, g.height - (long ? 130 : 44)) + 'px;width:' + w + 'px;' + (long ? 'height:120px' : '');
    ED = { el: el, y: y, x: x, was: v }; $('db-g').parentNode.insertBefore(el, $('db-g').nextSibling); el.style.top = (parseFloat(el.style.top) + $('db-g').offsetTop) + 'px'; el.focus(); if (el.select) el.select();
    el.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); done(); } else if (e.key === 'Enter' && !(long && e.shiftKey)) { e.preventDefault(); save(); } else if (e.key === 'Tab') { e.preventDefault(); save(); } };
    if (el.tagName === 'SELECT') el.onchange = save;
    el.onblur = function () { if (ED && ED.el === el && !ED.busy) { if (el.value !== ED.was) save(); else done(); } };
  }
  function done() { if (!ED) return; var el = ED.el; ED = null; el.remove(); $('db-g').focus({ preventScroll: true }); }
  function save() {
    var x = ED; if (!x || x.busy) return; if (x.el.value === x.was) return done();
    var c = D.cols[x.x], key = {}, row = D.rows[x.y]; D.key.forEach(function (k, i) { key[k] = row[i]; }); x.busy = true; x.el.classList.add('busy');
    api('edit', { table: NAME, key: key, col: c.k, val: x.el.value, old: row[x.x] }).then(function (r) {
      done(); if (!r.same) toast('แก้ “' + c.th + '” แล้ว ย้อนกลับได้ที่ประวัติการแก้ไข'); if (A.refresh) A.refresh(); return load(true);
    }).catch(function (e) { x.busy = false; x.el.classList.remove('busy'); bad(e); if (e.code === 'CHANGED') { done(); load(true); } else x.el.focus(); });
  }
  function out(all) {
    var b = $(all ? 'db-xa' : 'db-x'); b.disabled = true;
    api('xlsx', all ? { all: true } : { table: NAME, q: Q, sort: SORT, dir: DIR }).then(function (r) { toast('บันทึก “' + r.name + '” ไว้ในโฟลเดอร์ดาวน์โหลดแล้ว ' + n0(r.rows) + ' แถว'); }).catch(function (e) { toast(/EBUSY|EPERM|EACCES/.test(e.message) ? 'เขียนไฟล์ไม่ได้ ตรวจว่าโฟลเดอร์ดาวน์โหลดใช้งานได้ และปิดไฟล์ชื่อเดียวกันใน Excel' : e.message, true); }).then(function () { b.disabled = false; });
  }

  function bind() {
    var root = $('page-db'), t;
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'), c = e.target.closest('td[data-y]');
      if (c && !b) { $('db-g').focus({ preventScroll: true }); return pick(+c.getAttribute('data-y'), +c.getAttribute('data-x')); }
      if (!b || b.disabled) return;
      if (b.hasAttribute('data-t')) { A.mark(); open(b.getAttribute('data-t')); }
      else if (b.hasAttribute('data-his')) { A.mark(); history().catch(bad); }
      else if (b.hasAttribute('data-sort')) { var k = b.getAttribute('data-sort'); if (SORT === k) { if (DIR > 0) DIR = -1; else { SORT = ''; DIR = 1; } } else { SORT = k; DIR = 1; } OFF = 0; load().catch(bad); }
      else if (b.hasAttribute('data-pg')) { OFF += Number(b.getAttribute('data-pg')) * D.limit; load().then(function () { $('db-g').scrollTop = 0; }).catch(bad); }
      else if (b.hasAttribute('data-undo')) { b.disabled = true; api('undo', { id: b.getAttribute('data-undo') }).then(function () { toast('ย้อนกลับเป็นค่าเดิมแล้ว'); if (A.refresh) A.refresh(); return tables().then(history); }).catch(function (x) { b.disabled = false; bad(x); }); }
      else if (b.id === 'db-e') { EDIT = !EDIT; head(); $('db').classList.toggle('ed', EDIT); $('db-g').focus({ preventScroll: true }); }
      else if (b.id === 'db-x') out(false); else if (b.id === 'db-xa') out(true);
    });
    root.addEventListener('dblclick', function (e) { var c = e.target.closest('td[data-y]'); if (c) edit(+c.getAttribute('data-y'), +c.getAttribute('data-x')); });
    root.addEventListener('input', function (e) { if (e.target.id !== 'db-q') return; Q = e.target.value; clearTimeout(t); t = setTimeout(function () { OFF = 0; load().catch(bad); }, 220); });
    $('db-g').addEventListener('scroll', function () { if (ED && !ED.busy) done(); });
    $('db-g').addEventListener('keydown', function (e) {
      if (VIEW !== 'data' || !D || !D.rows.length) return; var c = CELL || { y: 0, x: 0 }, m = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (m) { e.preventDefault(); return CELL ? pick(c.y + m[0], c.x + m[1], true) : pick(0, 0, true); }
      if (e.key === 'Home') { e.preventDefault(); pick(c.y, 0, true); } else if (e.key === 'End') { e.preventDefault(); pick(c.y, D.cols.length - 1, true); }
      else if ((e.key === 'Enter' || e.key === 'F2') && CELL) { e.preventDefault(); edit(c.y, c.x); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && CELL && !String(window.getSelection())) { window.api.copyText(show1(D.cols[c.x], D.rows[c.y][c.x])); toast('คัดลอกข้อความในช่องแล้ว'); }
    });
  }
  function show() {
    if (!A.S.isLocal && !A.S.view) { $('page-db').innerHTML = '<p class="dx-e" style="padding:30px">เครื่องนี้ยังไม่มีสำเนาฐานข้อมูล เชื่อมต่ออินเทอร์เน็ตแล้วกด “อัปเดตข้อมูล” ที่ ตั้งค่า › เครื่องหลักและการออกเลข</p>'; return; }
    frame();
    tables().then(function () { if (VIEW === 'his') return history(); if (!NAME) NAME = 'Procurement'; return load(true); }).catch(bad);
  }
  function goPlace(p) { if (p === 'his') return history().catch(bad); var a = p.split('|'); if (!a[0] || a[0] === NAME && VIEW === 'data') return; VIEW = 'data'; NAME = a[0]; Q = ''; SORT = ''; DIR = 1; OFF = 0; EDIT = false; return load().catch(bad); }
  // คลิกขวาในตาราง: ช่อง แถว และตารางที่แสดงอยู่ (แถวใช้ข้อความเต็ม ไม่ใช่ที่ย่อไว้บนจอ)
  A.ctx(function (t) {
    var c = t.closest('#db-g td[data-y]'); if (!c || !D) return null; var y = +c.getAttribute('data-y'), x = +c.getAttribute('data-x'); pick(y, x);
    var row = function (r) { return D.cols.map(function (k, i) { return show1(k, r[i]).replace(/[\t\r\n]+/g, ' '); }).join('\t'); }, hd = D.cols.map(function (k) { return k.th; }).join('\t'), v = show1(D.cols[x], D.rows[y][x]);
    return [{ t: 'คัดลอกข้อความในช่อง', ic: 'copy', key: 'Ctrl+C', dis: v === '', go: function () { A.copy(v, 'คัดลอกข้อความในช่องแล้ว'); } }, { t: 'คัดลอกทั้งแถว', ic: 'row', go: function () { A.copy(hd + '\n' + row(D.rows[y]), 'คัดลอกแถวนี้พร้อมหัวตารางแล้ว วางใน Excel ได้'); } }, { t: 'คัดลอก ' + D.rows.length + ' แถวที่แสดง', ic: 'xls', go: function () { A.copy([hd].concat(D.rows.map(row)).join('\n'), 'คัดลอกแล้ว วางใน Excel ได้'); } }, '-',
      EDIT && D.cols[x].edit && { t: 'แก้ไขช่องนี้', ic: 'edit', key: 'Enter', go: function () { edit(y, x); } }, v !== '' && { t: 'ค้นหาข้อความนี้ในตาราง', ic: 'find', go: function () { Q = v.slice(0, 60); OFF = 0; load().then(head).catch(bad); } }, { t: 'ส่งออก Excel', ic: 'out', go: function () { out(false); } }];
  });
  window.DbUI = { show: show, place: function () { return VIEW === 'his' ? 'his' : NAME; }, goPlace: goPlace, crumbs: function () { return VIEW === 'his' ? [{ t: 'ประวัติการแก้ไข' }] : D && NAME ? [{ t: D.label }] : []; }, reset: function () { LIST = D = HIS = null; NAME = ''; EDIT = false; VIEW = 'data'; $('page-db').innerHTML = ''; } };
})();
