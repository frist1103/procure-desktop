'use strict';
/* thdate.js — ช่องวันที่แบบไทย: แสดง "24 ธ.ค. 2569" พิมพ์ 24/12/2569 ได้ หรือเลือกจากปฏิทิน
 * ห่อ <input type="date"> เดิมไว้ (ค่ายังเป็น yyyy-mm-dd และส่ง input/change เหมือนเดิม) ไม่ขึ้นกับภาษาของ Windows */
(function () {
  var A = window.App;
  var MS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var MF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var DW = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  function p2(n) { return ('0' + n).slice(-2); }
  function iso(y, m, d) { return y + '-' + p2(m + 1) + '-' + p2(d); }
  function show(v) { var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return ''; var d = new Date(+m[1], +m[2] - 1, +m[3]); return DW[d.getDay()] + ' ' + d.getDate() + ' ' + MS[d.getMonth()] + ' ' + (d.getFullYear() + 543); }
  /** ข้อความที่พิมพ์ → yyyy-mm-dd · อ่านไม่ออกคืน null · ว่างคืน '' */
  function parse(s) {
    s = String(s || '').replace(/[๐-๙]/g, function (c) { return c.charCodeAt(0) - 0xE50; }).trim(); if (!s) return '';
    var m = s.match(/^(?:[ก-ฮ]+\.\s*)?(\d{1,2})\s*[\/\-. ]\s*(\d{1,2})\s*[\/\-. ]\s*(\d{4}|\d{2})$/), mo, d, y;
    if (m) { d = +m[1]; mo = +m[2] - 1; y = +m[3]; }
    else { m = s.match(/^(?:[ก-ฮ]+\.\s*)?(\d{1,2})\s*([ก-๙.]+)\s*(\d{4}|\d{2})$/); if (!m) return null; d = +m[1]; y = +m[3]; var k = m[2].replace(/\./g, ''); mo = -1; MS.forEach(function (x, i) { if (x.replace(/\./g, '') === k || MF[i] === m[2]) mo = i; }); }
    if (y < 100) y += 2500; if (y > 2400) y -= 543;
    var t = new Date(y, mo, d); return mo >= 0 && t.getMonth() === mo && t.getDate() === d && y > 1950 && y < 2150 ? iso(y, mo, d) : null;
  }
  var pop = null, cur = null; // cur = { el, txt, y, m }
  function close() { if (pop) { pop.remove(); pop = null; cur = null; } }
  function draw() {
    var f = new Date(cur.y, cur.m, 1).getDay(), n = new Date(cur.y, cur.m + 1, 0).getDate(), t = new Date(), today = iso(t.getFullYear(), t.getMonth(), t.getDate()), h = '';
    for (var i = 0; i < f; i++) h += '<span></span>';
    for (var d = 1; d <= n; d++) { var v = iso(cur.y, cur.m, d); h += '<button type="button" tabindex="-1" data-v="' + v + '" class="' + (v === cur.el.value ? 'on' : '') + (v === today ? ' td' : '') + '">' + d + '</button>'; }
    pop.innerHTML = '<div class="dp-h"><button type="button" tabindex="-1" data-n="-1" aria-label="เดือนก่อน">‹</button><b>' + MF[cur.m] + ' ' + (cur.y + 543) + '</b><button type="button" tabindex="-1" data-n="1" aria-label="เดือนถัดไป">›</button></div><div class="dp-g dp-w">' + DW.map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div><div class="dp-g">' + h + '</div><button type="button" tabindex="-1" class="dp-t" data-v="' + today + '">วันนี้</button>';
  }
  function open(el, txt) {
    close(); var m = String(el.value).match(/^(\d{4})-(\d{2})/), t = new Date();
    cur = { el: el, txt: txt, y: m ? +m[1] : t.getFullYear(), m: m ? +m[2] - 1 : t.getMonth() };
    pop = document.createElement('div'); pop.className = 'dp'; txt.parentNode.appendChild(pop); draw();
    var r = pop.getBoundingClientRect(); if (r.bottom > innerHeight - 8) pop.classList.add('up'); if (r.right > innerWidth - 8) pop.classList.add('rt0');
    pop.addEventListener('mousedown', function (e) {
      e.preventDefault(); var b = e.target.closest('button'); if (!b || !cur) return;
      if (b.dataset.n) { cur.m += +b.dataset.n; if (cur.m < 0) { cur.m = 11; cur.y--; } if (cur.m > 11) { cur.m = 0; cur.y++; } draw(); } else { var c = cur; close(); set(c.el, c.txt, b.dataset.v); }
    });
  }
  function set(el, txt, v) {
    txt.classList.remove('miss'); if (el.value === v) { txt.value = show(v); return; }
    el.value = v; txt.value = show(v);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function one(el) {
    if (el.__dt) return; var w = document.createElement('div'), txt = document.createElement('input');
    w.className = 'dt'; txt.className = 'p-in dt-in'; txt.placeholder = 'วัน/เดือน/ปี'; txt.autocomplete = 'off'; txt.disabled = el.disabled; txt.value = show(el.value);
    if (el.id) { txt.id = el.id + '-t'; var l = document.querySelector('label[for="' + el.id + '"]'); if (l) l.htmlFor = txt.id; }
    el.parentNode.insertBefore(w, el); w.appendChild(el); w.appendChild(txt); el.hidden = true; el.__dt = txt;
    var stop = function (e) { e.stopPropagation(); }; // ช่องที่เห็นไม่ใช่ช่องข้อมูล ไม่ให้ฟอร์มรับค่าจากช่องนี้
    txt.addEventListener('focus', function () { txt.select(); open(el, txt); });
    txt.addEventListener('click', function () { if (!pop) open(el, txt); });
    txt.addEventListener('input', function (e) { stop(e); var v = parse(txt.value); if (v && cur) { cur.y = +v.slice(0, 4); cur.m = +v.slice(5, 7) - 1; draw(); } });
    txt.addEventListener('change', function (e) { stop(e); var v = parse(txt.value); if (v === null) { txt.classList.add('miss'); A.toast('รูปแบบวันที่ไม่ถูกต้อง กรุณาพิมพ์ เช่น 24/12/2569', true); return; } set(el, txt, v); });
    txt.addEventListener('blur', close);
    txt.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop) { e.stopPropagation(); close(); } else if (e.key === 'Enter') { txt.dispatchEvent(new Event('change', { bubbles: true })); close(); } });
  }
  A.dates = { parse: parse, show: show,
    enhance: function (root) { Array.prototype.forEach.call(root.querySelectorAll('input[type=date]'), one); },
    sync: function (root) { Array.prototype.forEach.call(root.querySelectorAll('input[type=date]'), function (el) { if (el.__dt && document.activeElement !== el.__dt) el.__dt.value = show(el.value); }); } };
})();
