'use strict';
/* app-shim.js — window.App แบบเดียวกับ Client.html ของเว็บ ให้ web/proc-ui.js ทำงานในโปรแกรมได้โดยไม่ต้องแก้
 * run('apiProc…') → main (ฐานข้อมูลในเครื่อง / ลิงก์ประตู) แทน google.script.run */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toastTimer = null;
  function toast(msg, bad, ms) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, ms || (bad ? 6000 : 3000));
  }
  function rowsOf(t) { if (!t) return []; if (Array.isArray(t)) return t; return t.rows.map(function (r) { var o = {}; t.cols.forEach(function (c, i) { o[c] = r[i]; }); return o; }); }
  var S = { user: null, ref: null, appVersion: '', perf: {} };
  function has(role) { return !!(S.user && (S.user.roles || []).indexOf(role) >= 0); }
  // ทุกคำสั่ง: กดซ้ำคำสั่งเดิม (ชื่อ+ข้อมูลเหมือนกัน) ระหว่างที่ยังทำอยู่ → ได้ผลเดิม ไม่ส่งซ้ำ
  // และถ้าใช้เวลาเกิน 150 มิลลิวินาที แถบบาง ๆ บนสุดของจอจะวิ่ง ให้รู้ว่าโปรแกรมกำลังทำงาน (ไม่บังหน้าจอ)
  var inflight = {}, pending = 0, barTimer = null;
  function bar() {
    var el = $('busybar'); if (!el) return;
    if (pending > 0) { if (!barTimer && el.hidden) barTimer = setTimeout(function () { barTimer = null; if (pending > 0) el.hidden = false; }, 150); }
    else { clearTimeout(barTimer); barTimer = null; el.hidden = true; }
  }
  function run(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    var key = name + ':' + JSON.stringify(args);
    if (inflight[key]) return inflight[key];
    pending++; bar();
    var tick = window.StatUI ? window.StatUI.call(name) : null;
    var done = function () { delete inflight[key]; pending--; bar(); if (tick) tick(); };
    var p = window.api.proc(name, args).then(function (r) {
      done();
      if (!r.ok) { var e = new Error(r.error.message); e.code = r.error.code; throw e; }
      if (window.__afterProcCall) window.__afterProcCall(name);
      return r.data;
    }, function (e) { done(); throw e; });
    inflight[key] = p;
    return p;
  }
  // แคชของหน้าเว็บ: ในโปรแกรมข้อมูลอยู่ในฐานข้อมูลในเครื่องแล้ว จึงเก็บในหน่วยความจำพอ
  var mem = {};
  // เก็บเป็นข้อความ: ได้สำเนาใหม่ทุกครั้งเหมือน IndexedDB ของเว็บ (ไม่งั้นสิ่งที่แก้แล้วเลือก "ออกโดยไม่บันทึก" จะยังค้างอยู่ตอนเปิดงานเดิมอีกครั้ง)
  var idb = { get: function (k) { return Promise.resolve(mem[k] === undefined ? undefined : JSON.parse(mem[k])); }, set: function (k, v) { mem[k] = JSON.stringify(v); return Promise.resolve(); }, del: function (k) { delete mem[k]; return Promise.resolve(); } };
  var LOADS = {}, order = [], shownAt = 0, timer = null;
  function render() {
    var keys = order.filter(function (k) { return LOADS[k]; }); var ov = $('load-ov'); if (!ov) return;
    if (!keys.length) { clearTimeout(timer); timer = null; var w = Math.max(0, 300 - (Date.now() - shownAt)); setTimeout(function () { if (!order.some(function (k) { return LOADS[k]; })) ov.hidden = true; }, w); return; }
    var top = LOADS[keys[keys.length - 1]]; $('lo-msg').textContent = top.msg || 'กำลังโหลดข้อมูล…'; $('lo-sub').textContent = top.sub || '';
    if (!ov.hidden || timer) return;
    var show = function () { timer = null; if (order.some(function (k) { return LOADS[k]; })) { ov.hidden = false; shownAt = Date.now(); } };
    if (keys.some(function (k) { return LOADS[k].now; })) show(); else timer = setTimeout(show, 200);
  }
  function loadShow(key, msg, opt) { opt = opt || {}; LOADS[key] = { msg: msg, sub: opt.sub, now: !!opt.now }; order = order.filter(function (k) { return k !== key; }); order.push(key); render(); }
  function loadHide(key) { if (LOADS[key]) { delete LOADS[key]; render(); } }
  function withLoad(key, msg, p, opt) { loadShow(key, msg, opt); return p.then(function (v) { loadHide(key); return v; }, function (e) { loadHide(key); throw e; }); }
  /** บอกว่าหน้านี้ดูได้อย่างเดียว ข้อมูล ณ เวลาใด และแก้ไขได้ที่เครื่องใด */
  function viewText(ref) { var m = window.MainUI ? window.MainUI.data() : {}, at = ref ? m.updatedAt : (m.view || {}).at; return 'ดูได้อย่างเดียว' + (at ? ' ข้อมูล ณ ' + window.MainUI.when(at) : '') + ' แก้ไขได้ที่เครื่องหลัก' + (S.mainName ? ' (' + S.mainName + ')' : ''); }
  // split = รายการซ้าย งานขวา · caps = คำสั่งที่โปรแกรมยังทำไม่ได้ (ซ่อนปุ่ม)
  window.App = { split: true, caps: { log: false, addVendor: false, addDept: false }, $: $, esc: esc, viewText: function (r) { return esc(viewText(r)); }, viewNote: function (r) { return '<p class="vw-n">' + esc(viewText(r)) + '</p>'; }, run: run, busyBar: function (d) { pending += d; bar(); }, toast: toast, rowsOf: rowsOf, has: has, S: S, idb: idb, go: function () {}, loadShow: loadShow, loadHide: loadHide,
    withLoad: withLoad, navToken: function () { return 0; }, isCurrent: function () { return true; }, resetCache: function () { mem = {}; } };
})();
