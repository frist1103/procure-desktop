/* home-ui.js — หน้าแรก: ไอคอนของเครื่องมือทุกอย่าง (อ่านจาก tools.js) งานที่ต้องตาม รายการที่ปักหมุดไว้ งานล่าสุด
 * และช่องค้นหาที่หาได้ทั้งเครื่องมือ คำสั่ง งาน ร้านค้า พัสดุ และกิจกรรม · ลูกศรขึ้นลงเลื่อน Enter เปิด */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, T = window.Tools;
  var Q = '', ROWS = [], AT = -1, STUCK = [7, 14, 30, 0];
  function U() { return window.ProcUI; }
  function entry(k, n, s) { return { k: k, n: n, s: s, key: '', go: function () { window.LinkUI.go(k); } }; }
  function jobRow(r) { var x = window.LinkUI.name('job:' + r.proc_id); return entry('job:' + r.proc_id, x.n, (U().docNo(r) ? 'เลขที่ ' + U().docNo(r) : 'ยังไม่มีเลขที่') + ' · ' + U().stage(r)); }
  function toolRow(t) { return { k: 'tool:' + t.id, n: t.name, s: typeof t.desc === 'function' ? t.desc() : t.desc || '', key: t.key || '', nopin: true, ic: T.icon(t.id, 'sm1'), go: function () { T.open(t.id); }, more: t.more || '' }; }
  function acts() { return T.list().reduce(function (a, t) { return a.concat(T.actions(t)); }, []); }
  function pins() {
    var all = null;
    return A.pins().map(function (p) {
      if (/^menu:/.test(p.k)) { all = all || acts(); return all.filter(function (m) { return m.k === p.k; })[0] || null; }
      var x = window.LinkUI.name(p.k); return entry(p.k, x ? x.n : p.n, x ? x.s : 'ไม่พบในทะเบียนแล้ว');
    }).filter(Boolean).concat(window.DocUI.pins().map(function (p) { return { k: 'dir:' + p.r, n: p.n, s: 'โฟลเดอร์เอกสาร', key: '', nopin: true, go: function () { A.setView('doc'); window.DocUI.open(p.r); } }; }));
  }

  // ---------- งานที่ต้องตาม ----------
  function day0(s) { var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], m[2] - 1, +m[3]).getTime() : NaN; }
  function today() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function gap(s) { return Math.round((day0(s) - today()) / 864e5); }
  function stuck() { var v = A.pref('stuckDays'); return v === undefined ? 14 : v; }
  function inDays(n) { return n === 0 ? 'วันนี้' : n === 1 ? 'พรุ่งนี้' : n > 0 ? 'อีก ' + n + ' วัน' : 'เกินกำหนด ' + -n + ' วัน'; }
  /** งานที่ครบหรือใกล้ครบกำหนดส่งมอบ (7 วัน) งานที่ไม่มีความคืบหน้านาน และบันทึกที่ถึงกำหนด · เร่งที่สุดอยู่บน */
  function follow() {
    var st = stuck(), out = [];
    U().jobs().filter(U().active).forEach(function (r) {
      var o = U().info(r.proc_id) || {}, x = jobRow(r), d = o.due ? gap(o.due) : NaN, old = -gap(r.updated_at);
      if (d <= 7) { x.w = (d < 0 ? 'เกินกำหนดส่งมอบ ' + -d + ' วัน' : 'ครบกำหนดส่งมอบ' + (d ? 'อีก ' + d + ' วัน' : 'วันนี้')); x.lv = d < 0 ? 'bad' : d <= 3 ? 'warn' : 'info'; x.o = d; }
      else if (st && old >= st) { x.w = 'ค้างที่ขั้น' + (U().stepName(o.step) || 'ร่าง') + ' ' + old + ' วัน'; x.lv = 'mute'; x.o = 1000 - old; } else return;
      out.push(x);
    });
    (window.NoteUI ? window.NoteUI.due() : []).forEach(function (n) { var d = gap(n.due); out.push({ k: 'note:' + n.id, n: n.text.split('\n')[0].slice(0, 90), s: n.job ? (window.LinkUI.name('job:' + n.job) || {}).n || 'บันทึก' : 'บันทึก', w: d < 0 ? 'เลยกำหนด ' + -d + ' วัน' : 'กำหนด' + inDays(d), lv: d < 0 ? 'bad' : 'warn', o: d, nopin: true, go: function () { window.NoteUI.show1(n.id); } }); });
    return out.sort(function (a, b) { return a.o - b.o; });
  }

  // ---------- วาด ----------
  var PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/></svg>';
  function li(r) {
    var i = ROWS.push(r) - 1, on = !r.nopin && A.pinned(r.k);
    return '<li data-i="' + i + '" id="qk-' + i + '" data-key="' + (/^(job|vendor|item|plan):/.test(r.k) ? esc(r.k) : '') + '"><button type="button" class="qk-r">' + (r.ic || '') + '<span class="n">' + esc(r.n) + '</span><span class="s">' + (r.w ? '<b class="' + r.lv + '">' + esc(r.w) + '</b>' : '') + esc(r.s) + '</span>' + (r.key ? '<kbd>' + r.key + '</kbd>' : '') + '</button>' +
      (r.nopin ? '<span class="pn"></span>' : '<button type="button" class="pn' + (on ? ' on' : '') + '" data-pin aria-pressed="' + on + '" title="' + (on ? 'เลิกปักหมุด' : 'ปักหมุดในหน้าแรก') + '" aria-label="' + (on ? 'เลิกปักหมุด ' : 'ปักหมุด ') + esc(r.n) + '">' + PIN + '</button>') + '</li>';
  }
  function sec(h, rows, empty, x) { return '<section class="hm-s"><h3>' + h + (x || '') + '</h3>' + (rows.length ? '<ul>' + rows.map(li).join('') + '</ul>' : '<p class="muted small">' + empty + '</p>') + '</section>'; }
  function icons() {
    return '<div class="aps" role="navigation" aria-label="เครื่องมือ">' + T.list().map(function (t) { var n = T.badge(t), d = typeof t.desc === 'function' ? t.desc() : t.desc || ''; return '<button type="button" class="ap" data-tool="' + t.id + '" title="' + esc(d + (t.key ? ' (' + t.key + ')' : '')) + '">' + T.icon(t.id) + '<span>' + esc(t.name) + '</span>' + (n ? '<em aria-label="' + n + ' รายการ">' + (n > 99 ? '99+' : n) + '</em>' : '') + '</button>'; }).join('') + '</div>';
  }
  function results() {
    var w = Q.trim().toLowerCase().split(/\s+/).filter(String), hit = function (s) { s = String(s).toLowerCase(); return w.every(function (x) { return s.indexOf(x) >= 0; }); }, top = function (a, f) { return a.filter(f).slice(0, 8); };
    return [{ g: 'เครื่องมือ', rows: T.list().map(toolRow).filter(function (m) { return hit([m.n, m.s, m.more].join(' ')); }) },
      { g: 'คำสั่ง', rows: acts().filter(function (m) { return hit([m.n, m.s, m.more].join(' ')) && !T.list().some(function (t) { return t.name === m.n; }); }) },
      { g: 'งานจัดซื้อ', rows: top(U().jobs(), function (r) { return hit([r.subject, U().docNo(r), r.vendor, r.items_text, r.activity_name].join(' ')); }).map(jobRow) },
      { g: 'พัสดุ', rows: top(A.rowsOf(A.S.ref && A.S.ref.items), function (r) { return hit(r.item_code + ' ' + r.item_name); }).map(function (r) { return entry('item:' + r.item_code, r.item_name, 'รหัส ' + r.item_code); }) },
      { g: 'ร้านค้า', rows: top(window.RegUI.vendors(), function (r) { return hit([r.vendor_name, r.branch, r.phone].join(' ')); }).map(function (r) { return entry('vendor:' + r.vendor_id, r.vendor_name + (r.branch ? ' สาขา ' + r.branch : ''), r.phone ? 'โทรศัพท์ ' + r.phone : ''); }) },
      { g: 'กิจกรรม', rows: top(window.PlanUI.choices(), function (r) { return hit([r.project_id, r.activity_name, r.project_name].join(' ')); }).map(function (r) { return entry('plan:' + r.project_id, r.activity_name, 'ปีงบประมาณ ' + r.fiscal_year); }) },
      { g: 'บันทึก', rows: window.NoteUI ? top(window.NoteUI.all(), function (n) { return hit(n.text); }).map(function (n) { return { k: 'note:' + n.id, n: n.text.split('\n')[0].slice(0, 90), s: 'สมุดบันทึก', key: '', nopin: true, go: function () { window.NoteUI.show1(n.id); } }; }) : [] }].filter(function (x) { return x.rows.length; });
  }
  function draw(keep) {
    var root = $('page-home'), body = $('qk-b');
    if (!body) {
      root.innerHTML = '<div class="hm pg-in"><div class="hm-a"><input class="search" id="qk-q" type="search" placeholder="ค้นหาเครื่องมือ งาน ร้านค้า พัสดุ หรือกิจกรรม" aria-label="ค้นหาทั้งโปรแกรม" autocomplete="off" role="combobox" aria-controls="qk-b" aria-expanded="true"></div><div id="qk-b"></div></div>';
      body = $('qk-b'); $('qk-q').value = Q;
    }
    var old = keep && ROWS[AT] ? ROWS[AT].k : '', h; ROWS = [];
    if (Q.trim()) h = '<div class="hm-q">' + (results().map(function (x) { return sec(x.g, x.rows, ''); }).join('') || '<p class="muted">ไม่พบรายการที่ตรงกับคำค้น</p>') + '</div>';
    else {
      var f = follow(), rec = U().jobs().filter(function (r) { return r.status !== 'void'; }).slice().sort(function (a, b) { return String(a.updated_at) < String(b.updated_at) ? 1 : -1; }).slice(0, 5).map(jobRow), st = stuck();
      h = icons() + '<div class="hm-c"><div>' + sec('งานที่ต้องตาม' + (f.length ? ' <span>' + f.length + '</span>' : ''), f.slice(0, 8), 'ไม่มีงานที่ใกล้ครบกำหนดหรือค้างนาน', '<button type="button" class="lnk small" id="hm-st" aria-haspopup="menu">' + (st ? 'เตือนเมื่อค้างเกิน ' + st + ' วัน' : 'ไม่เตือนงานค้าง') + ' ▾</button>') + '</div><div>' +
        sec('ปักหมุดไว้', pins(), 'คลิกขวาที่งาน ร้านค้า พัสดุ หรือโฟลเดอร์ แล้วเลือกปักหมุด เพื่อเก็บไว้ในส่วนนี้') + sec('งานล่าสุด', rec, 'ยังไม่มีงานจัดซื้อ') + '</div></div>';
    }
    if (body.__h !== h) { body.__h = h; body.innerHTML = h; }
    AT = old ? ROWS.map(function (r) { return r.k; }).indexOf(old) : Q.trim() && ROWS.length ? 0 : -1; mark();
  }
  function mark(see) {
    Array.prototype.forEach.call($('qk-b').querySelectorAll('li.on'), function (e) { e.classList.remove('on'); });
    var el = AT >= 0 && $('qk-' + AT), q = $('qk-q'); if (el) { el.classList.add('on'); q.setAttribute('aria-activedescendant', el.id); if (see) el.scrollIntoView({ block: 'nearest' }); } else q.removeAttribute('aria-activedescendant');
  }
  function shown() { return !$('page-home').hidden && !!$('qk-b'); }
  function bind() {
    var root = $('page-home'); if (root.__b) return; root.__b = 1;
    root.addEventListener('input', function (e) { if (e.target.id === 'qk-q') { Q = e.target.value; draw(); } });
    root.addEventListener('click', function (e) {
      var ap = e.target.closest('[data-tool]'); if (ap) return T.open(ap.getAttribute('data-tool'));
      if (e.target.id === 'hm-st') return A.pop([{ h: 'เตือนเมื่องานไม่มีความคืบหน้าเกิน' }].concat(STUCK.map(function (n) { return { t: n ? n + ' วัน' : 'ไม่ต้องเตือน', on: stuck() === n, go: function () { A.pref('stuckDays', n); draw(true); } }; })), { el: e.target, keys: !e.detail });
      var l = e.target.closest('li[data-i]'); if (!l) return; var r = ROWS[l.getAttribute('data-i')];
      if (e.target.closest('[data-pin]')) { A.pin(r.k, r.n); AT = -1; draw(); return; }
      r.go();
    });
    root.addEventListener('keydown', function (e) {
      var ap = e.target.closest('.ap');
      if (ap && /^Arrow/.test(e.key)) { // ลูกศรเดินระหว่างไอคอนเหมือนบนหน้าจอ Windows
        var a = Array.prototype.slice.call(root.querySelectorAll('.ap')), i = a.indexOf(ap), w = a.filter(function (x) { return x.offsetTop === a[0].offsetTop; }).length, j = i + { ArrowRight: 1, ArrowLeft: -1, ArrowDown: w, ArrowUp: -w }[e.key];
        e.preventDefault(); if (a[j]) a[j].focus(); else if (e.key === 'ArrowUp') $('qk-q').focus(); return;
      }
      if (e.target.id !== 'qk-q') return;
      if (e.key === 'ArrowDown' && !Q.trim()) { e.preventDefault(); var f = root.querySelector('.ap'); if (f) f.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (ROWS.length) { AT = (AT + (e.key === 'ArrowDown' ? 1 : AT < 0 ? 0 : -1) + ROWS.length) % ROWS.length; mark(true); } }
      else if (e.key === 'Enter' && ROWS[AT]) { e.preventDefault(); ROWS[AT].go(); }
      else if (e.key === 'Escape' && Q) { e.preventDefault(); find(''); }
    });
  }
  function find(q) { Q = q; draw(); $('qk-q').value = Q; $('qk-q').focus(); }
  function show() { if (!U().meta()) return; bind(); Q = ''; if ($('qk-q')) $('qk-q').value = ''; draw(); $('qk-q').focus({ preventScroll: true }); if (window.NoteUI) window.NoteUI.load().then(function () { if (shown() && !Q) draw(true); }); }
  // คลิกขวาที่ไอคอน: เปิด และคำสั่งย่อยของเครื่องมือนั้น
  A.ctx(function (t) { var ap = t.closest('[data-tool]'); if (!ap) return null; var x = T.get(ap.getAttribute('data-tool')), a = T.actions(x).filter(function (m) { return m.n !== x.name; }); return [{ t: 'เปิด' + x.name, ic: 'open', go: function () { T.open(x.id); } }].concat(a.length ? '-' : [], a.map(function (m) { return { t: m.n, key: m.key, title: m.s, go: m.go }; })); });
  window.HomeUI = { show: show, find: find, focus: function () { if ($('qk-q')) { $('qk-q').focus(); $('qk-q').select(); } }, redraw: function () { if (shown()) draw(true); }, badges: function () { if (shown() && !Q) draw(true); }, follow: follow, gap: gap, inDays: inDays, reset: function () { Q = ''; ROWS = []; $('page-home').innerHTML = ''; } };
})();
