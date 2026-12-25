/* ctx-ui.js — เมนูคลิกขวาทั้งโปรแกรม และเมนูที่กางจากปุ่ม
 * A.pop(รายการ, {x,y} หรือ {el:ปุ่ม}) เปิดเมนู · รายการ = { t:'ชื่อ', ic:'ไอคอน', key:'ปุ่มลัด', go:fn, on:เลือกอยู่, dis:กดไม่ได้, sub:[รายการย่อย] } หรือ '-' เส้นคั่น หรือ { h:'หัวข้อ' }
 * A.ctx(fn) ลงทะเบียนเมนูของหน้า: fn(จุดที่คลิก, เหตุการณ์) คืนรายการ หรือ null ถ้าไม่ใช่ของหน้านั้น */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, P = [], M = null, LAST = null;
  var IC = { cut: 'M6 4l12 14M18 4L6 18M8.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', copy: 'M8 8h11v12H8zM5 16V4h11', paste: 'M8 5H6v15h12V5h-2M9 3h6v4H9z', all: 'M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4M8 9h8M8 12h8M8 15h5', undo: 'M4 9h10a5 5 0 0 1 0 10H9M8 5L4 9l4 4', redo: 'M20 9H10a5 5 0 0 0 0 10h5M16 5l4 4-4 4',
    open: 'M4 6h6l2 2h8v10H4zM12 11v5M9.5 13.5L12 16l2.5-2.5', dir: 'M3 6h6l2 2h10v11H3z', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', row: 'M3 6h18v12H3zM3 10h18M9 6v12', find: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20', back: 'M15 5l-7 7 7 7', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', re: 'M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4.3h-4.3', help: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 16.5v.5',
    print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 16h4', out: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', job: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', win: 'M4 5h16v14H4zM4 9h16', view: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z', sort: 'M7 5v14M4 16l3 3 3-3M13 7h8M13 12h6M13 17h4', note: 'M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 12h5', add: 'M12 5v14M5 12h14', edit: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', clip: 'M8 12l6.5-6.5a3 3 0 0 1 4.3 4.3L10 18.5a5 5 0 0 1-7-7L11 3.5', time: 'M12 7v5l3.5 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', xls: 'M6 3h12v18H6zM9 8l6 8M15 8l-6 8' };
  A.ic = function (k) { return IC[k] ? '<svg class="xl" viewBox="0 0 24 24" aria-hidden="true"><path d="' + IC[k] + '"/></svg>' : '<i class="xl"></i>'; };

  function trim(a) { a = a.filter(Boolean); return a.filter(function (x, i) { return x !== '-' || (i > 0 && i < a.length - 1 && a[i + 1] !== '-'); }); }
  function build(items, x, y, up) {
    var el = document.createElement('div'); el.className = 'cm more-menu'; el.setAttribute('role', 'menu'); items = trim(items);
    el.innerHTML = items.map(function (o, i) {
      if (o === '-') return '<hr>'; if (o.h) return '<h5>' + esc(o.h) + '</h5>';
      return '<button type="button" role="menuitem" tabindex="-1" data-i="' + i + '"' + (o.dis ? ' disabled' : '') + (o.sub ? ' aria-haspopup="menu"' : '') + (o.on !== undefined ? ' aria-checked="' + !!o.on + '"' : '') + (o.title ? ' title="' + esc(o.title) + '"' : '') + '>' + (o.html || (o.on !== undefined ? '<i class="xl ck">' + (o.on ? '✓' : '') + '</i>' : A.ic(o.ic))) + '<span>' + esc(o.t) + (o.s ? '<small>' + esc(o.s) + '</small>' : '') + '</span>' + (o.key ? '<kbd>' + o.key + '</kbd>' : '') + (o.sub ? '<b>›</b>' : '') + '</button>';
    }).join('');
    document.body.appendChild(el); var w = el.offsetWidth, h = el.offsetHeight;
    if (x + w > innerWidth - 6) x = up ? up.left - w + 4 : innerWidth - w - 6; if (y + h > innerHeight - 6) y = Math.max(6, innerHeight - h - 6);
    el.style.left = Math.max(6, x) + 'px'; el.style.top = y + 'px';
    el.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); }); // ช่องที่กำลังพิมพ์ไม่เสียเคอร์เซอร์
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); e.stopPropagation(); });
    var o = { el: el, items: items, at: -1, sub: null, up: up };
    el.addEventListener('mousemove', function (e) { var b = e.target.closest('button'); if (b && Number(b.getAttribute('data-i')) !== o.at) hot(o, Number(b.getAttribute('data-i')), true); });
    el.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && !b.disabled) act(o, Number(b.getAttribute('data-i'))); });
    return o;
  }
  function btn(o, i) { return o.el.querySelector('[data-i="' + i + '"]'); }
  function hot(o, i, mouse) {
    if (o.sub) { o.sub.el.remove(); o.sub = null; }
    var was = btn(o, o.at); if (was) was.classList.remove('hot'); o.at = i; var b = btn(o, i); if (b) { b.classList.add('hot'); b.scrollIntoView({ block: 'nearest' }); }
    if (mouse && o.items[i] && o.items[i].sub) openSub(o, i);
  }
  function openSub(o, i) { var r = btn(o, i).getBoundingClientRect(); o.sub = build(o.items[i].sub, r.right - 3, r.top - 6, r); }
  function act(o, i) { var x = o.items[i]; if (!x || x.dis) return; if (x.sub) { hot(o, i); openSub(o, i); return; } close(); if (x.go) x.go(); }
  function top() { var o = M; while (o && o.sub) o = o.sub; return o; }
  function move(o, d) { var bs = Array.prototype.filter.call(o.el.querySelectorAll('button'), function (b) { return !b.disabled; }).map(function (b) { return Number(b.getAttribute('data-i')); }); if (!bs.length) return; var k = bs.indexOf(o.at); hot(o, bs[k < 0 ? (d > 0 ? 0 : bs.length - 1) : (k + d + bs.length) % bs.length]); }
  function close() { if (!M) return; var o = M; M = null; var b = o.btn; while (o) { o.el.remove(); o = o.sub; } if (b) b.setAttribute('aria-expanded', 'false'); }
  A.pop = function (items, at) {
    var same = M && at.el && M.btn === at.el; close(); if (same) return; items = trim(items); if (!items.length) return;
    var r = at.el && at.el.getBoundingClientRect(); M = build(items, r ? r.left : at.x, r ? r.bottom + 4 : at.y); M.btn = at.el || null; if (at.el) at.el.setAttribute('aria-expanded', 'true'); if (at.keys) move(M, 1);
  };
  A.unpop = close;
  document.addEventListener('mousedown', function (e) { if (M && !(M.btn && M.btn.contains(e.target))) close(); }, true);
  window.addEventListener('blur', close); window.addEventListener('resize', close);
  document.addEventListener('scroll', function (e) { if (M && !(e.target.closest && e.target.closest('.cm'))) close(); }, true);
  document.addEventListener('keydown', function (e) {
    if (!M) return; var o = top(), k = e.key;
    if (k === 'ArrowDown') move(o, 1); else if (k === 'ArrowUp') move(o, -1);
    else if (k === 'Enter' || k === ' ') { if (o.at >= 0) act(o, o.at); if (M && top() !== o) move(top(), 1); }
    else if (k === 'ArrowRight') { if (o.items[o.at] && o.items[o.at].sub) { openSub(o, o.at); move(o.sub, 1); } }
    else if (k === 'ArrowLeft') { var p = M; while (p.sub && p.sub !== o) p = p.sub; if (p !== o) { o.el.remove(); p.sub = null; } }
    else if (k === 'Escape' || k === 'Tab') { var b = M.btn; close(); if (b) b.focus(); }
    else { close(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  // ---------- คัดลอก ----------
  A.copy = function (t, msg) { return window.api.copyText(t).then(function () { A.toast(msg || 'คัดลอกแล้ว'); }); };
  function cellText(td) { var c = td.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll('button,.bars,[aria-hidden=true],kbd'), function (x) { if (!x.classList.contains('nm') && !x.classList.contains('srt')) x.remove(); }); Array.prototype.forEach.call(c.querySelectorAll('div,small,br'), function (x) { x.before(' '); }); return c.textContent.replace(/[▲▼]/g, '').replace(/\s+/g, ' ').trim(); }
  function rowText(tr) { return Array.prototype.map.call(tr.children, cellText).join('\t').replace(/\t+$/, ''); }
  function tableText(tb) { return Array.prototype.filter.call(tb.querySelectorAll('tr'), function (r) { return r.offsetParent; }).map(rowText).join('\n'); }
  /** คำสั่งคัดลอกของแถวในตาราง (วางใน Excel แล้วแยกช่องให้) */
  function tableItems(td) {
    var tr = td.closest('tr'), tb = td.closest('table'), t = cellText(td); if (!tr || !tb) return [];
    return [t && { t: 'คัดลอกข้อความในช่อง', ic: 'copy', go: function () { A.copy(t, 'คัดลอกข้อความในช่องแล้ว'); } }, { t: 'คัดลอกทั้งแถว', ic: 'row', go: function () { A.copy(rowText(tr), 'คัดลอกทั้งแถวแล้ว วางใน Excel ได้'); } }, { t: 'คัดลอกทั้งตาราง', ic: 'xls', go: function () { A.copy(tableText(tb), 'คัดลอกตารางที่แสดงอยู่แล้ว วางใน Excel ได้'); } }];
  }
  // ---------- รายการที่รู้จัก: งาน ร้านค้า พัสดุ กิจกรรม ----------
  function U() { return window.ProcUI; }
  A.keyMenu = function (key) {
    var i = key.indexOf(':'), k = key.slice(0, i), id = key.slice(i + 1), x = window.LinkUI.name(key); if (!x) return null;
    var cp = function (t, v) { return v ? { t: t, s: String(v).length < 34 ? String(v) : '', ic: 'copy', go: function () { A.copy(v); } } : null; }, a = [{ t: k === 'job' ? 'เปิดงาน' : 'เปิดข้อมูล', ic: 'open', go: function () { window.LinkUI.go(key); } }];
    if (k === 'job') {
      var r = U().jobs().filter(function (j) { return j.proc_id === id; })[0] || {};
      a.push({ t: 'เปิดโฟลเดอร์เอกสาร', ic: 'dir', go: function () { A.setView('doc'); window.DocUI.job(id); } }, window.AttUI && { t: 'แฟ้มแนบ', ic: 'clip', go: function () { window.AttUI.open(id); } }, window.NoteUI && { t: 'จดบันทึกของงานนี้', ic: 'note', go: function () { window.NoteUI.quick(id); } }, U().canNew() && r.status && { t: 'สร้างงานใหม่จากงานนี้', ic: 'add', go: function () { U().newLike(id); } }, '-', cp('คัดลอกชื่องาน', x.n), cp('คัดลอกเลขที่', U().docNo(r)), r.vendor && { t: 'ดูร้านค้า', s: r.vendor, ic: 'open', go: function () { window.LinkUI.go('vendor:' + r.vendor_id); } });
    } else {
      a.push('-', cp('คัดลอกชื่อ', x.n)); var o = {};
      if (k === 'vendor') { o = window.RegUI.vendors().filter(function (v) { return String(v.vendor_id) === id; })[0] || {}; a.push(cp('คัดลอกโทรศัพท์', o.phone), cp('คัดลอกเลขผู้เสียภาษี', o.tax_id), cp('คัดลอกที่อยู่', window.RegUI.addr(o))); }
      if (k === 'item' && !/^n=/.test(id)) a.push(cp('คัดลอกรหัสพัสดุ', id));
      if (k === 'plan') a.push(cp('คัดลอกรหัสกิจกรรม', id));
    }
    a.push('-', { t: A.pinned(key) ? 'เลิกปักหมุด' : 'ปักหมุดในหน้าแรก', ic: 'pin', go: function () { var on = A.pin(key); A.toast(on ? 'ปักหมุดในหน้าแรกแล้ว' : 'เลิกปักหมุดแล้ว'); if (window.HomeUI) window.HomeUI.redraw(); } });
    return a;
  };
  A.ctx = function (fn) { P.unshift(fn); };
  A.ctx(function (t) {
    var li = t.closest('[data-lk]') || t.closest('[data-key]'), tr = t.closest('tr'), td = t.closest('td,th'), key = li && (li.getAttribute('data-lk') || li.getAttribute('data-key'));
    if (!key && tr && tr.closest('#proc-list') && tr.getAttribute('data-id')) key = 'job:' + tr.getAttribute('data-id');
    if (!key && tr && !tr.closest('#proc-ed')) { var a = tr.querySelector('a[data-lk]'); if (a) key = a.getAttribute('data-lk'); }
    var m = key ? A.keyMenu(key) : null, c = td && td.closest('table') ? tableItems(td) : [];
    return m || c.length ? (m || []).concat('-', c) : null;
  });
  // ---------- ช่องพิมพ์ และข้อความที่ลากคลุม ----------
  function field(t) { var f = t.closest('input,textarea,[contenteditable=true]'); return f && !(f.tagName === 'INPUT' && /^(checkbox|radio|button|submit|range|file|color)$/.test(f.type)) ? f : null; }
  function fieldMenu(f) {
    f.focus(); var ro = f.readOnly || f.disabled, s = 0, e = 0, pw = f.type === 'password'; try { s = f.selectionStart; e = f.selectionEnd; } catch (x) { e = 1; } var sel = e > s, has = !!(f.value || f.textContent), ed = function (op) { return function () { f.focus(); window.api.edit(op); }; };
    return window.api.canPaste().then(function (p) {
      return [{ t: 'เลิกทำ', ic: 'undo', key: 'Ctrl+Z', dis: ro, go: ed('undo') }, { t: 'ทำซ้ำ', ic: 'redo', key: 'Ctrl+Y', dis: ro, go: ed('redo') }, '-', { t: 'ตัด', ic: 'cut', key: 'Ctrl+X', dis: ro || !sel || pw, go: ed('cut') }, { t: 'คัดลอก', ic: 'copy', key: 'Ctrl+C', dis: !sel || pw, go: ed('copy') }, { t: 'วาง', ic: 'paste', key: 'Ctrl+V', dis: ro || !(p && p.data), go: ed('paste') }, '-', { t: 'เลือกทั้งหมด', ic: 'all', key: 'Ctrl+A', dis: !has, go: ed('selectAll') }];
    });
  }
  function base() { return ['-', { t: 'ย้อนกลับ', ic: 'back', key: 'Alt+←', dis: !A.canBack(), go: A.back }, { t: 'หน้าแรก', ic: 'home', key: 'Ctrl+K', go: function () { A.setView('home'); } }, window.HelpUI && { t: 'วิธีใช้หน้านี้', ic: 'help', key: 'F1', go: function () { window.HelpUI.here(); } }]; }
  document.addEventListener('contextmenu', function (e) {
    var t = e.target; if (!t.closest) return; e.preventDefault(); var at = { x: e.clientX, y: e.clientY, keys: e.button === -1 || e.detail === 0 && !e.clientX }, f = field(t);
    if (f) { fieldMenu(f).then(function (m) { A.pop(m, at); }); return; }
    var s = String(getSelection()).trim(), a = [], main = document.body.classList.contains('in-main') && !document.querySelector('.modal-bg');
    if (s && getSelection().rangeCount && getSelection().getRangeAt(0).intersectsNode(t)) { a = [{ t: 'คัดลอกข้อความที่เลือก', ic: 'copy', key: 'Ctrl+C', go: function () { A.copy(s); } }]; if (main && s.length < 60 && s.indexOf('\n') < 0) a.push({ t: 'ค้นหาในโปรแกรม', s: s.length < 30 ? '“' + s + '”' : '', ic: 'find', go: function () { A.setView('home'); window.HomeUI.find(s); } }); }
    if (main) { for (var i = 0; i < P.length; i++) { var m = P[i](t, e); if (m) { a = a.concat(a.length ? '-' : [], m); break; } } a = a.concat(base()); }
    else if (!a.length) { var td = t.closest('td'); if (td) a = tableItems(td); }
    if (a.length) A.pop(a, at);
  });
})();
