/* calc-ui.js — เครื่องคิดภาษี: แยก VAT 7% หัก ณ ที่จ่าย และอ่านจำนวนเงินเป็นตัวอักษร · คิดเป็นสตางค์ ไม่มีเศษคลาดเคลื่อน */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, V = { a: '', m: 'in', w: '0' }, ROWS = [];
  function U() { return window.ProcUI; }
  function parse(s) { s = String(s).replace(/[๐-๙]/g, function (c) { return c.charCodeAt(0) - 0xE50; }).replace(/[,\s฿]|บาท/g, ''); return /^\d{0,11}(\.\d{0,4})?$/.test(s) && /\d/.test(s) ? Math.round(Number(s) * 100) : NaN; }
  /** จำนวนเต็มเป็นสตางค์ · m: in = รวม VAT แล้ว, ex = ยังไม่รวม, no = ไม่มี VAT */
  function calc(a, m, w) { var base = m === 'in' ? Math.round(a * 100 / 107) : a, vat = m === 'in' ? a - base : m === 'ex' ? Math.round(a * 7 / 100) : 0, wt = Math.round(base * Number(w) / 100); return { base: base, vat: vat, total: base + vat, wt: wt, pay: base + vat - wt }; }
  function f(n) { return U().money(n / 100); }
  function out() {
    var a = parse(V.a), el = $('cc-o'); if (isNaN(a)) { ROWS = []; el.innerHTML = '<p class="muted">' + (V.a.trim() ? 'ตรวจจำนวนเงิน กรอกได้เฉพาะตัวเลขและจุดทศนิยม' : 'กรอกจำนวนเงินเพื่อดูผล') + '</p>'; return; }
    var r = calc(a, V.m, V.w);
    ROWS = [['มูลค่าก่อน VAT', r.base], V.m !== 'no' && ['VAT 7%', r.vat], ['รวมทั้งสิ้น', r.total, 1], V.w !== '0' && ['หัก ณ ที่จ่าย ' + V.w + '%', r.wt], V.w !== '0' && ['จ่ายสุทธิ', r.pay, 1]].filter(Boolean);
    el.innerHTML = '<table class="cc-t"><tbody>' + ROWS.map(function (x, i) { return '<tr class="' + (x[2] ? 'big' : '') + '"><th>' + x[0] + '</th><td class="num">' + f(x[1]) + '</td><td>บาท</td><td><button type="button" class="btn ghost small" data-cp="' + i + '">คัดลอก</button></td></tr>' + (x[2] ? '<tr class="tx"><td colspan="3">' + esc(U().bahtText(x[1] / 100)) + '</td><td><button type="button" class="btn ghost small" data-ct="' + i + '">คัดลอก</button></td></tr>' : ''); }).join('') + '</tbody></table>' + (V.w !== '0' ? '<p class="muted small">หัก ณ ที่จ่ายคิดจากมูลค่าก่อน VAT อัตราที่ใช้ขึ้นกับประเภทผู้ขายและยอดที่จ่าย ตรวจกับงานการเงินก่อนใช้</p>' : '');
  }
  function show() {
    var root = $('page-calc'); if ($('cc-a')) { $('cc-a').focus(); $('cc-a').select(); return; }
    var opt = function (n, l) { return '<div class="xv" role="group" aria-label="' + n[1] + '">' + l.map(function (x) { return '<button type="button" data-o="' + n[0] + ':' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>'; };
    root.innerHTML = '<div class="pg-in cc"><h2>เครื่องคิดภาษี</h2><div class="cc-g"><label for="cc-a">จำนวนเงิน (บาท)</label><div class="cc-r"><input class="p-in" id="cc-a" inputmode="decimal" autocomplete="off" placeholder="0.00"><span class="muted">หรือใช้ยอดจากงาน</span><input class="p-in" id="cc-j" placeholder="ค้นหาชื่องานหรือเลขที่" aria-label="ใช้ยอดจากงาน"></div>' +
      '<span>จำนวนนี้</span>' + opt(['m', 'ภาษีมูลค่าเพิ่ม'], [['in', 'รวม VAT แล้ว'], ['ex', 'ยังไม่รวม VAT'], ['no', 'ร้านไม่ได้จด VAT']]) + '<span>หัก ณ ที่จ่าย</span>' + opt(['w', 'หัก ณ ที่จ่าย'], [['0', 'ไม่หัก'], ['1', '1%'], ['2', '2%'], ['3', '3%'], ['5', '5%']]) + '</div><div id="cc-o" aria-live="polite"></div></div>';
    $('cc-a').value = V.a; $('cc-a').oninput = function () { V.a = this.value; out(); }; marks(); out();
    root.onclick = function (e) {
      var o = e.target.closest('[data-o]'), c = e.target.closest('[data-cp]'), t = e.target.closest('[data-ct]');
      if (o) { var x = o.getAttribute('data-o').split(':'); V[x[0]] = x[1]; marks(); out(); } else if (c) A.copy(f(ROWS[c.getAttribute('data-cp')][1]), 'คัดลอกจำนวนเงินแล้ว'); else if (t) A.copy(U().bahtText(ROWS[t.getAttribute('data-ct')][1] / 100), 'คัดลอกตัวอักษรแล้ว');
    };
    U().combo($('cc-j'), { source: function () { return U().jobs().filter(function (r) { return r.status !== 'void' && Number(r.total_amount) > 0; }); }, text: function (r) { return String(r.subject || r.proc_id); }, sub: function (r) { return (U().docNo(r) ? 'เลขที่ ' + U().docNo(r) + ' · ' : '') + U().money(r.total_amount) + ' บาท'; }, onPick: function (r) { V.a = U().money(r.total_amount); $('cc-a').value = V.a; $('cc-j').value = r.subject || ''; out(); }, empty: 'ไม่พบงานที่ตรงกับคำค้น' });
    $('cc-a').focus();
  }
  function marks() { Array.prototype.forEach.call($('page-calc').querySelectorAll('[data-o]'), function (b) { var x = b.getAttribute('data-o').split(':'); b.setAttribute('aria-pressed', String(V[x[0]] === x[1])); }); }
  window.CalcUI = { calc: calc, parse: parse };
  window.Tools.add({ id: 'calc', name: 'เครื่องคิดภาษี', order: 70, desc: 'แยก VAT หัก ณ ที่จ่าย และจำนวนเงินเป็นตัวอักษร',
    icon: '<rect x="9" y="4" width="30" height="40" rx="4" fill="#0d4f8e"/><rect x="13" y="9" width="22" height="9" rx="1.5" fill="#dceefb"/><g fill="#9cc8ec"><rect x="13" y="22" width="6" height="5" rx="1"/><rect x="21" y="22" width="6" height="5" rx="1"/><rect x="13" y="29" width="6" height="5" rx="1"/><rect x="21" y="29" width="6" height="5" rx="1"/><rect x="13" y="36" width="6" height="5" rx="1"/><rect x="21" y="36" width="6" height="5" rx="1"/></g><rect x="29" y="22" width="6" height="5" rx="1" fill="#e0a43a"/><rect x="29" y="29" width="6" height="12" rx="1" fill="#e0a43a"/>',
    page: { show: show, reset: function () { V = { a: '', m: 'in', w: '0' }; $('page-calc').innerHTML = ''; } },
    actions: [{ id: 'calc', name: 'อ่านจำนวนเงินเป็นตัวอักษร', desc: 'เครื่องคิดภาษี', go: function () { A.setView('calc'); }, more: 'vat ภาษี บาทถ้วน' }] });
})();
