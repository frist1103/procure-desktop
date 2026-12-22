'use strict';
/* app-shim.js — window.App แบบเดียวกับ Client.html ของเว็บ ให้ web/proc-ui.js ทำงานในโปรแกรมได้โดยไม่ต้องแก้
 * run('apiProc…') → main (ฐานข้อมูลในเครื่อง / ลิงก์ประตู) แทน google.script.run */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toastTimer = null;
  function toast(msg, bad) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, bad ? 6000 : 3000);
  }
  function rowsOf(t) { if (!t) return []; if (Array.isArray(t)) return t; return t.rows.map(function (r) { var o = {}; t.cols.forEach(function (c, i) { o[c] = r[i]; }); return o; }); }
  var S = { user: null, ref: null, appVersion: '', perf: {} };
  function has(role) { return !!(S.user && (S.user.roles || []).indexOf(role) >= 0); }
  function run(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    return window.api.proc(name, args).then(function (r) {
      if (!r.ok) { var e = new Error(r.error.message); e.code = r.error.code; throw e; }
      if (window.__afterProcCall) window.__afterProcCall(name);
      return r.data;
    });
  }
  // แคชของหน้าเว็บ: ในโปรแกรมข้อมูลอยู่ในฐานข้อมูลในเครื่องแล้ว จึงเก็บในหน่วยความจำพอ
  var mem = {};
  var idb = { get: function (k) { return Promise.resolve(mem[k]); }, set: function (k, v) { mem[k] = v; return Promise.resolve(); }, del: function (k) { delete mem[k]; return Promise.resolve(); } };
  var LOADS = {}, order = [], shownAt = 0, timer = null;
  function render() {
    var keys = order.filter(function (k) { return LOADS[k]; }); var ov = $('load-ov');
    if (!keys.length) { clearTimeout(timer); timer = null; var w = Math.max(0, 300 - (Date.now() - shownAt)); setTimeout(function () { if (!order.some(function (k) { return LOADS[k]; })) ov.hidden = true; }, w); return; }
    var top = LOADS[keys[keys.length - 1]]; $('lo-msg').textContent = top.msg || 'กำลังโหลดข้อมูล…'; $('lo-sub').textContent = top.sub || '';
    if (!ov.hidden || timer) return;
    var show = function () { timer = null; if (order.some(function (k) { return LOADS[k]; })) { ov.hidden = false; shownAt = Date.now(); } };
    if (keys.some(function (k) { return LOADS[k].now; })) show(); else timer = setTimeout(show, 200);
  }
  function loadShow(key, msg, opt) { opt = opt || {}; LOADS[key] = { msg: msg, sub: opt.sub, now: !!opt.now }; order = order.filter(function (k) { return k !== key; }); order.push(key); render(); }
  function loadHide(key) { if (LOADS[key]) { delete LOADS[key]; render(); } }
  function withLoad(key, msg, p, opt) { loadShow(key, msg, opt); return p.then(function (v) { loadHide(key); return v; }, function (e) { loadHide(key); throw e; }); }
  window.App = { $: $, esc: esc, run: run, toast: toast, rowsOf: rowsOf, has: has, S: S, idb: idb, go: function () {}, loadShow: loadShow, loadHide: loadHide,
    withLoad: withLoad, navToken: function () { return 0; }, isCurrent: function () { return true; }, resetCache: function () { mem = {}; } };
})();
