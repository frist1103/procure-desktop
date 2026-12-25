/* oldprice-ui.js — นำราคาและร้านค้าจากระบบเดิมเข้าโปรแกรม: เลือกไฟล์ → ดูผลตรวจ → นำเข้า (โปรแกรมสำรองข้อมูลให้ก่อนบันทึก) */
(function () {
  'use strict';
  var A = window.App, esc = A.esc, run = function () { return A.run.apply(A, ['apiStock'].concat([].slice.call(arguments))); }, U = function () { return window.ProcUI; };
  function n0(n) { return Number(n).toLocaleString('en-US'); }
  function m(n) { return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 }); }
  function dmy(s) { var x = String(s).split('-'); return x[2] + '/' + x[1] + '/' + (Number(x[0]) + 543); }
  function pick() { if (window.__oldPriceFile) return window.__oldPriceFile(); return new Promise(function (ok) { var i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx'; i.oncancel = function () { ok(null); }; i.onchange = function () { var f = i.files[0]; if (!f) return ok(null); var r = new FileReader(); r.onload = function () { ok({ name: f.name, b64: String(r.result).split(',')[1] }); }; r.readAsDataURL(f); }; i.click(); }); }
  function rows(r) {
    var L = []; if (r.add) L.push(['ราคาที่จะเพิ่ม', n0(r.add) + ' รายการ']); if (r.change) L.push(['ราคาที่จะแก้ตามไฟล์', n0(r.change) + ' รายการ']); if (r.same) L.push(['นำเข้าไว้แล้ว ไม่เปลี่ยน', n0(r.same) + ' รายการ']);
    if (r.own) L.push(['มีราคาในโปรแกรมอยู่แล้ว', n0(r.own) + ' รายการ ยังแสดงราคาในโปรแกรมตามเดิม']); if (r.wait) L.push(['ราคาที่ต้องตรวจก่อน', n0(r.wait) + ' รายการ ไม่นำเข้า จนกว่าจะกรอกราคาที่ถูกต้องในไฟล์']); if (r.vendors.length) L.push(['ร้านค้าที่จะเพิ่ม', r.vendors.map(esc).join('<br>')]);
    return '<dl class="lg2-dl">' + L.map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl>' +
      (r.sample.length ? '<table class="jobs"><thead><tr><th>พัสดุ</th><th class="num">ราคาล่าสุด (บาท)</th><th>วันที่</th></tr></thead><tbody>' + r.sample.map(function (s) { return '<tr><td>' + esc(s.code + ' ' + s.name) + '<div class="muted small">' + esc(s.shop) + '</div></td><td class="num">' + m(s.price) + ' ต่อ' + esc(s.unit) + '</td><td>' + dmy(s.date) + '</td></tr>'; }).join('') + '</tbody></table><p class="muted small">ตัวอย่าง ' + r.sample.length + ' รายการแรก</p>' : '') +
      (r.bad.length ? '<h4>ไม่นำเข้า ' + n0(r.bad.length) + ' แถว</h4><ul class="small">' + r.bad.slice(0, 20).map(function (b) { return '<li>แถว ' + b.at + ' ' + esc(b.code + ' ' + b.name) + ': ' + esc(b.why) + '</li>'; }).join('') + (r.bad.length > 20 ? '<li>และอีก ' + n0(r.bad.length - 20) + ' แถว</li>' : '') + '</ul>' : '');
  }
  /** → true เมื่อนำเข้าแล้ว */
  function open() {
    return pick().then(function (f) {
      if (!f) return false;
      return run('price_check', { b64: f.b64 }).then(function (r) {
        var n = r.add + r.change, some = n || r.vendors.length, say = [n ? 'ราคา ' + n0(n) + ' รายการ' : '', r.vendors.length ? 'ร้านค้า ' + r.vendors.length + ' ราย' : ''].filter(Boolean).join(' และ');
        return U().modal({ title: 'นำราคาจากระบบเดิมเข้าโปรแกรม', wide: true, html: '<p class="muted">ไฟล์ ' + esc(f.name) + (some ? ' · โปรแกรมจะสำรองข้อมูลไว้ในเครื่องก่อนบันทึก' : '') + '</p>' + rows(r) + (some ? '' : '<p>ข้อมูลในไฟล์นำเข้าครบแล้ว ไม่มีรายการที่ต้องบันทึก</p>'), buttons: some ? [{ label: 'ยกเลิก', value: null }, { label: 'นำเข้า' + say, value: true, cls: 'primary' }] : [{ label: 'ปิด', value: null, cls: 'primary' }],
          collect: function () { return run('price_import', { b64: f.b64 }).then(function () { return true; }); } }).then(function (ok) { if (!ok) return false; A.toast('นำเข้า' + say + ' แล้ว'); return A.refresh().then(function () { return true; }); });
      });
    });
  }
  window.OldPriceUI = { open: open };
})();
