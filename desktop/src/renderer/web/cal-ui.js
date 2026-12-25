/* cal-ui.js — ปฏิทินงานพัสดุ: กำหนดส่งมอบ วันตรวจรับ วันเบิก วันที่ขอซื้อและสั่งซื้อ บันทึกที่ตั้งวันไว้ และวันหยุดราชการ
 * วันหยุดปี 2569-2570 อยู่ในไฟล์นี้ ปีอื่นใช้วันที่คงที่ทุกปี (วันพระใหญ่ต้องเพิ่มเอง) · เพิ่ม แก้ หรือเอาออกได้จากแผงขวา เก็บในเครื่องนี้ */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, D = [], Y = 0, M = 0, SEL = '', OFF = {};
  var MF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'], DW = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  var KIND = [['due', 'กำหนดส่งมอบ', 'k-due'], ['ins', 'ตรวจรับ', 'k-ins'], ['iss', 'เบิกพัสดุ', 'k-iss'], ['buy', 'ขอซื้อและสั่งซื้อ', 'k-buy'], ['note', 'บันทึก', 'k-note']];
  // วันหยุดราชการที่มีวันที่แน่นอนทุกปี [เดือน, วัน, ชื่อ]
  var FIX = [[1, 1, 'วันขึ้นปีใหม่'], [4, 6, 'วันจักรี'], [4, 13, 'วันสงกรานต์'], [4, 14, 'วันสงกรานต์'], [4, 15, 'วันสงกรานต์'], [5, 4, 'วันฉัตรมงคล'], [6, 3, 'วันเฉลิมพระชนมพรรษาพระบรมราชินี'], [7, 28, 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว'], [8, 12, 'วันแม่แห่งชาติ'], [10, 13, 'วันนวมินทรมหาราช'], [10, 23, 'วันปิยมหาราช'], [12, 5, 'วันพ่อแห่งชาติ'], [12, 10, 'วันรัฐธรรมนูญ'], [12, 31, 'วันสิ้นปี']];
  // วันพระใหญ่ วันหยุดพิเศษ และวันชดเชยของปีที่รู้แล้ว · ลงท้าย ? = คำนวณตามหลักวันชดเชย ยังไม่พบประกาศ
  var EXTRA = { 2026: { '01-02': 'วันหยุดพิเศษ', '03-03': 'วันมาฆบูชา', '05-31': 'วันวิสาขบูชา', '06-01': 'ชดเชยวันวิสาขบูชา', '07-29': 'วันอาสาฬหบูชา', '07-30': 'วันเข้าพรรษา', '12-07': 'ชดเชยวันพ่อแห่งชาติ' },
    2027: { '02-21': 'วันมาฆบูชา', '02-22': 'ชดเชยวันมาฆบูชา?', '05-20': 'วันวิสาขบูชา', '07-18': 'วันอาสาฬหบูชา', '07-19': 'วันเข้าพรรษา', '07-20': 'ชดเชยวันอาสาฬหบูชา?', '10-25': 'ชดเชยวันปิยมหาราช?', '12-06': 'ชดเชยวันพ่อแห่งชาติ?' } };
  function U() { return window.ProcUI; }
  function p2(n) { return ('0' + n).slice(-2); }
  function iso(y, m, d) { return y + '-' + p2(m + 1) + '-' + p2(d); }
  function today() { var t = new Date(); return iso(t.getFullYear(), t.getMonth(), t.getDate()); }
  /** วันหยุดของวันนั้น → { n ชื่อ, sure } หรือ null · ที่ผู้ใช้แก้เองมาก่อน */
  function holiday(k) {
    var u = window.NoteUI.days().filter(function (x) { return x.d === k; })[0]; if (u) return Number(u.off) ? { n: u.n || 'วันหยุด', sure: true, own: true } : null;
    var y = +k.slice(0, 4), md = k.slice(5), f = FIX.filter(function (x) { return p2(x[0]) + '-' + p2(x[1]) === md; })[0], e = (EXTRA[y] || {})[md], n = f ? f[2] : e; if (!n) return null;
    return { n: n.replace('?', ''), sure: !/\?$/.test(n) };
  }
  function events() {
    var E = {}, add = function (d, k, t, s, go, key, lv) { if (!d || OFF[k]) return; (E[d] = E[d] || []).push({ k: k, t: t, s: s, go: go, key: key, lv: lv }); };
    D.forEach(function (r) {
      if (r.st === 'void') return; var open = function () { A.openJob(r.id); }, n = r.n || 'งานที่ยังไม่มีชื่อ', key = 'job:' + r.id, late = r.st === 'ordered' && r.d.due && r.d.due < today();
      if (r.st === 'ordered') add(r.d.due, 'due', n, 'กำหนดส่งมอบ' + (r.v ? ' ' + r.v : '') + (late ? ' (เลยกำหนด)' : ''), open, key, late ? 'late' : '');
      if (r.st !== 'draft') { add(r.d.ins, 'ins', n, r.st === 'inspected' || r.st === 'issued' ? 'ตรวจรับแล้ว' : 'วันที่ตรวจรับ', open, key); if (r.st === 'inspected' || r.st === 'issued') add(r.d.iss, 'iss', n, 'เบิกพัสดุ', open, key); add(r.d.req, 'buy', n, 'รายงานขอซื้อ', open, key); if (r.st !== 'requested') add(r.d.po, 'buy', n, 'ใบสั่งซื้อ', open, key); }
    });
    window.NoteUI.all().forEach(function (n) { if (n.due && !n.done) add(n.due, 'note', n.text.split('\n')[0].slice(0, 80), 'บันทึก', function () { window.NoteUI.show1(n.id); }); });
    var ord = KIND.map(function (k) { return k[0]; }); Object.keys(E).forEach(function (d) { E[d].sort(function (a, b) { return ord.indexOf(a.k) - ord.indexOf(b.k); }); }); return E;
  }
  function cls(k) { return KIND.filter(function (x) { return x[0] === k; })[0][2]; }
  var EV = {};
  function draw() {
    var root = $('page-cal'); if (root.hidden) return; if (!Y) { var t = new Date(); Y = t.getFullYear(); M = t.getMonth(); SEL = today(); }
    EV = events(); if (!$('cl')) { root.innerHTML = '<div class="cl" id="cl"><div class="cl-m" id="cl-m"></div><aside class="cl-r" id="cl-r"></aside></div>'; bind(); }
    var f = new Date(Y, M, 1).getDay(), n = new Date(Y, M + 1, 0).getDate(), w = Math.ceil((f + n) / 7), td = today(), h = '';
    for (var i = 0; i < w * 7; i++) {
      var dt = new Date(Y, M, i - f + 1), k = iso(dt.getFullYear(), dt.getMonth(), dt.getDate()), hd = holiday(k), e = EV[k] || [], wk = i % 7 === 0 || i % 7 === 6, max = hd ? 2 : 3;
      h += '<div class="cd' + (dt.getMonth() !== M ? ' oth' : '') + (hd ? ' hol' : wk ? ' wk' : '') + (k === td ? ' td' : '') + (k === SEL ? ' on' : '') + '" data-d="' + k + '" role="gridcell" tabindex="' + (k === SEL ? 0 : -1) + '" aria-label="' + dt.getDate() + ' ' + MF[dt.getMonth()] + (hd ? ' ' + esc(hd.n) : '') + (e.length ? ' ' + e.length + ' รายการ' : '') + '"><span class="dn">' + dt.getDate() + '</span>' + (hd ? '<span class="hn">' + esc(hd.n) + '</span>' : '') + e.slice(0, e.length > max ? max - 1 : max).map(function (x) { return '<span class="ce ' + cls(x.k) + ' ' + (x.lv || '') + '" title="' + esc(x.t + ' · ' + x.s) + '">' + esc(x.t) + '</span>'; }).join('') + (e.length > max ? '<span class="cm1">อีก ' + (e.length - max + 1) + ' รายการ</span>' : '') + '</div>';
    }
    $('cl-m').innerHTML = '<div class="p-head"><button type="button" class="nb" data-mv="-1" title="เดือนก่อน (Page Up)" aria-label="เดือนก่อน"><svg class="xl" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><h2>' + MF[M] + ' ' + (Y + 543) + '</h2><button type="button" class="nb" data-mv="1" title="เดือนถัดไป (Page Down)" aria-label="เดือนถัดไป"><svg class="xl" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button><button type="button" class="btn small" data-mv="0">วันนี้</button><span class="sp"></span><div class="cl-k">' + KIND.map(function (x) { return '<button type="button" class="' + x[2] + '" data-kd="' + x[0] + '" aria-pressed="' + !OFF[x[0]] + '" title="แสดงหรือซ่อน"><i></i>' + x[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="cw">' + DW.map(function (d, j) { return '<span class="' + (j % 6 ? '' : 'wk') + '">' + d + '</span>'; }).join('') + '</div><div class="cg" role="grid" aria-label="ปฏิทิน" style="grid-template-rows:repeat(' + w + ',minmax(74px,1fr))">' + h + '</div>';
    side(); A.crumb();
  }
  function side() {
    var e = EV[SEL] || [], hd = holiday(SEL), own = window.NoteUI.days().some(function (x) { return x.d === SEL; }), d = new Date(+SEL.slice(0, 4), SEL.slice(5, 7) - 1, +SEL.slice(8)), g = window.HomeUI.gap(SEL), known = !!EXTRA[+SEL.slice(0, 4)];
    $('cl-r').innerHTML = '<h3>' + 'วัน' + DW[d.getDay()] + 'ที่ ' + d.getDate() + ' ' + MF[d.getMonth()] + ' ' + (d.getFullYear() + 543) + '</h3><p class="muted small">' + (g === 0 ? 'วันนี้' : g > 0 ? 'อีก ' + g + ' วัน' : 'ผ่านมา ' + -g + ' วัน') + '</p>' +
      (hd ? '<p class="cl-h">' + esc(hd.n) + (hd.sure ? '' : '<small>วันชดเชยตามหลักทั่วไป ตรวจกับประกาศก่อนใช้นับวัน</small>') + '</p>' : '') +
      (e.length ? '<ul>' + e.map(function (x, i) { return '<li data-key="' + (x.key || '') + '"><button type="button" data-ev="' + i + '"><i class="' + cls(x.k) + ' ' + (x.lv || '') + '"></i><span><b>' + esc(x.t) + '</b><small>' + esc(x.s) + '</small></span></button></li>'; }).join('') + '</ul>' : '<p class="muted">ไม่มีรายการในวันนี้</p>') +
      '<form id="cl-f"><textarea class="p-in" rows="2" id="cl-t" placeholder="จดเรื่องที่ต้องทำในวันนี้" aria-label="บันทึกของวันนี้"></textarea><button type="submit" class="btn small">เพิ่มบันทึก</button></form>' +
      '<div class="cl-o"><button type="button" class="lnk small" data-hd="' + (hd ? 'off' : 'on') + '">' + (hd ? 'วันนี้ไม่ใช่วันหยุด' : 'กำหนดเป็นวันหยุด…') + '</button>' + (own ? ' · <button type="button" class="lnk small" data-hd="reset">กลับเป็นค่าของโปรแกรม</button>' : '') + (known ? '' : '<p class="muted small">ปีนี้ยังไม่มีวันพระใหญ่และวันชดเชยในโปรแกรม เพิ่มเองได้เมื่อมีประกาศ</p>') + '</div>';
  }
  function pick(k, foc) { SEL = k; var y = +k.slice(0, 4), m = k.slice(5, 7) - 1; if (y !== Y || m !== M) { Y = y; M = m; } draw(); if (foc) { var c = $('cl').querySelector('.cd.on'); if (c) c.focus({ preventScroll: true }); } }
  function mv(n) { if (!n) { var t = new Date(); Y = t.getFullYear(); M = t.getMonth(); SEL = today(); } else { M += n; if (M < 0) { M = 11; Y--; } if (M > 11) { M = 0; Y++; } SEL = iso(Y, M, 1); if (today().slice(0, 7) === SEL.slice(0, 7)) SEL = today(); } draw(); }
  function setDay(off, n) { return window.NoteUI.api('day', { d: SEL, off: off, n: n || '' }).then(function () { return window.NoteUI.load(true); }).then(draw).catch(function (e) { A.toast(e.message, true); }); }
  function askDay() { U().modal({ title: 'กำหนดเป็นวันหยุด', html: '<label class="lb">ชื่อวันหยุด<input class="p-in" id="hd-n" placeholder="เช่น วันมาฆบูชา หรือ วันหยุดของโรงเรียน"></label>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'กำหนด', value: true, cls: 'primary' }], onOpen: function (b) { b.querySelector('#hd-n').focus(); }, collect: function (b) { return { n: b.querySelector('#hd-n').value.trim() || 'วันหยุด' }; } }).then(function (r) { if (r) setDay(true, r.n); }); }
  function bind() {
    var root = $('cl');
    root.addEventListener('click', function (e) {
      var m = e.target.closest('[data-mv]'), k = e.target.closest('[data-kd]'), d = e.target.closest('[data-d]'), v = e.target.closest('[data-ev]'), h = e.target.closest('[data-hd]');
      if (m) mv(+m.getAttribute('data-mv')); else if (k) { var x = k.getAttribute('data-kd'); if (OFF[x]) delete OFF[x]; else OFF[x] = 1; A.pref('calOff', OFF); draw(); } else if (d) pick(d.getAttribute('data-d'), true); else if (v) EV[SEL][+v.getAttribute('data-ev')].go();
      else if (h) { var o = h.getAttribute('data-hd'); if (o === 'on') askDay(); else setDay(o === 'off' ? false : null); }
    });
    root.addEventListener('submit', function (e) { e.preventDefault(); var t = $('cl-t').value; if (!t.trim()) return $('cl-t').focus(); window.NoteUI.api('save', { text: t, due: SEL }).then(function () { A.toast('เพิ่มบันทึกแล้ว'); return window.NoteUI.load(true); }).then(draw).catch(function (x) { A.toast(x.message, true); }); });
    root.addEventListener('keydown', function (e) {
      if (!e.target.closest('.cd')) return; var s = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (s) { e.preventDefault(); var d = new Date(+SEL.slice(0, 4), SEL.slice(5, 7) - 1, +SEL.slice(8) + s); pick(iso(d.getFullYear(), d.getMonth(), d.getDate()), true); } else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); mv(e.key === 'PageDown' ? 1 : -1); } else if (e.key === 'Enter' && (EV[SEL] || []).length) { e.preventDefault(); $('cl-r').querySelector('[data-ev]').focus(); }
    });
  }
  A.ctx(function (t) { var c = t.closest('#cl .cd'); if (!c) return null; var k = c.getAttribute('data-d'); pick(k); var hd = holiday(k); return [{ t: 'จดบันทึกของวันนี้', ic: 'note', go: function () { $('cl-t').focus(); } }, hd ? { t: 'วันนี้ไม่ใช่วันหยุด', ic: 'time', go: function () { setDay(false); } } : { t: 'กำหนดเป็นวันหยุด…', ic: 'time', go: askDay }, { t: 'คัดลอกวันที่', ic: 'copy', go: function () { A.copy(A.dates.show(k), 'คัดลอกวันที่แล้ว'); } }]; });
  window.CalUI = { holiday: holiday };
  window.Tools.add({ id: 'cal', name: 'ปฏิทินงานพัสดุ', order: 60, desc: 'กำหนดส่งมอบ ตรวจรับ และวันหยุดราชการ',
    icon: '<rect x="6" y="9" width="36" height="33" rx="4" fill="#fff" stroke="#9cc8ec" stroke-width="2"/><path d="M5 18v-6a4 4 0 0 1 4-4h30a4 4 0 0 1 4 4v6z" fill="#1369b8"/><path d="M15 4v8M33 4v8" stroke="#0d4f8e" stroke-width="3.4" stroke-linecap="round"/><path d="M12 23h5v5h-5zM21.500 23h5v5h-5zM12 32h5v5h-5z" fill="#9cc8ec"/><path d="M31 23h5v5h-5z" fill="#2f9a68"/><path d="M21.500 32h5v5h-5z" fill="#e0a43a"/>'.replace(/500/g, '5'),
    page: { show: function () { OFF = A.pref('calOff') || OFF; draw(); Promise.all([window.ReportUI.load().then(function (d) { D = d; }), window.NoteUI.load()]).then(draw).catch(function (e) { A.toast(e.message, true); }); }, place: function () { return Y ? Y + '-' + p2(M + 1) : ''; }, go: function (p) { if (/^\d{4}-\d{2}$/.test(p)) { Y = +p.slice(0, 4); M = p.slice(5) - 1; if (SEL.slice(0, 7) !== p) SEL = p + '-01'; draw(); } }, crumbs: function () { return Y ? [{ t: MF[M] + ' ' + (Y + 543) }] : []; }, box: function () { return null; }, reset: function () { D = []; Y = 0; SEL = ''; $('page-cal').innerHTML = ''; } },
    actions: [{ id: 'cal', name: 'ปฏิทินงานพัสดุ', desc: 'กำหนดส่งมอบ ตรวจรับ และวันหยุดราชการ', go: function () { A.setView('cal'); }, more: 'วันหยุด ส่งของ' }] });
})();
