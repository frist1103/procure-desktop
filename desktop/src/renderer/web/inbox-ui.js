/* inbox-ui.js — ส่วนบนของหน้า "คำขอจากครู" ที่เครื่องหลัก: งานจากเครื่องอื่นที่ต้องให้คนตรวจ และคำขอซื้อที่ส่งจากเว็บ (0.18)
 * ข้อมูลมาจาก run('apiMachine', …) ซึ่งเครื่องหลักรับจากเว็บทุก 2 นาทีเมื่อมีอินเทอร์เน็ต */
(function () {
  'use strict';
  var A = window.App, esc = A.esc, run = A.run, toast = A.toast, D = { list: [], requests: [], at: '' }, busy = '', hook = null, sig = '';
  function U() { return window.ProcUI; }
  function on() { return !!A.S.isLocal && window.MainUI && window.MainUI.multi(); }
  function m2(n) { return U().money(Number(n) || 0); }
  function load() { if (!on()) { D = { list: [], requests: [], at: '' }; return Promise.resolve(D); } return run('apiMachine', 'late').then(function (d) { D = d; return d; }); }
  function sum(q) { return (q.items || []).reduce(function (s, i) { return s + (Number(i.qty) || 0) * (Number(i.price) || 0); }, 0); }
  function items(q) { var a = q.items || []; return a.slice(0, 3).map(function (i) { return i.item_name + ' ' + (i.qty || '') + ' ' + (i.unit || ''); }).join(', ') + (a.length > 3 ? ' และอีก ' + (a.length - 3) + ' รายการ' : ''); }
  function html() {
    if (!on()) return ''; var h = '', dis = busy ? ' disabled' : '';
    if (D.list.length) h += '<section class="pl-hold"><h3>งานจากเครื่องอื่นที่ต้องตรวจ ' + D.list.length + ' งาน</h3><p class="muted small">งานที่เครื่องหลักเดิมทำไว้ก่อนเปลี่ยนเครื่อง หรืองานร่างที่แก้ไขหลังเครื่องหลักรับไปแล้ว รับเข้าได้โดยไม่เขียนทับงานเดิม</p><table class="jobs"><thead><tr><th>งาน</th><th>เลขที่ออกไว้</th><th class="num">ยอดเงิน (บาท)</th><th></th></tr></thead><tbody>' + D.list.map(function (x) {
      return '<tr><td><b>' + esc(x.title) + '</b><div class="muted small">' + esc([x.by, U().when(x.at)].filter(Boolean).join(' · ')) + (x.error ? '<br>' + esc(x.error) : '') + '</div></td><td>' + (x.nos.length ? x.nos.map(function (n) { return '<div>' + esc(n.text) + (n.used ? ' <span class="st-bad">ใช้กับ “' + esc(n.used) + '” แล้ว จะออกเลขใหม่</span>' : ' <span class="muted">ใช้เลขเดิมได้</span>') + '</div>'; }).join('') : '<span class="muted">ยังไม่มี</span>') + '</td><td class="num">' + (x.total ? m2(x.total) : '') + '</td>' +
        '<td class="end"><button type="button" class="btn small" data-ib="take" data-id="' + esc(x.draft_id) + '"' + dis + '>รับเข้าเครื่องหลัก</button> <button type="button" class="btn small ghost" data-ib="ret" data-id="' + esc(x.draft_id) + '"' + dis + '>ส่งกลับ</button></td></tr>';
    }).join('') + '</tbody></table></section>';
    if (D.requests.length) h += '<section class="pl-hold"><h3>คำขอซื้อจากเว็บ ' + D.requests.length + ' คำขอ</h3><table class="jobs"><thead><tr><th>คำขอ</th><th>ผู้ขอ</th><th>พัสดุ</th><th class="num">ประมาณการ (บาท)</th><th></th></tr></thead><tbody>' + D.requests.map(function (q) {
      return '<tr><td><b>' + esc(q.title || q.req_id) + '</b><div class="muted small">' + esc([q.req_id, q.activity_name || q.project_name, q.need_date ? 'ต้องการภายใน ' + U().when(String(q.need_date).slice(0, 10), true).trim() : ''].filter(Boolean).join(' · ')) + (q.reason ? '<br>เหตุผล: ' + esc(q.reason) : '') + '</div></td><td>' + esc(q.requester) + '<div class="muted small">' + esc(q.dept || '') + '</div></td><td>' + esc(items(q)) + (q.note ? '<div class="muted small">' + esc(q.note) + '</div>' : '') + '</td><td class="num">' + (sum(q) ? m2(sum(q)) : '') + '</td>' +
        '<td class="end"><button type="button" class="btn small" data-ib="job" data-id="' + esc(q.req_id) + '"' + dis + '>สร้างงานจากคำขอนี้</button> <button type="button" class="btn small ghost" data-ib="back" data-id="' + esc(q.req_id) + '"' + dis + '>ส่งกลับ</button></td></tr>';
    }).join('') + '</tbody></table></section>';
    return h;
  }
  function why(t, h, label, fn) {
    return U().modal({ title: t, html: h + '<label class="mc-f">เหตุผลหรือสิ่งที่ต้องแก้ไข<textarea class="p-in" id="ib-r" maxlength="500"></textarea></label>', buttons: [{ label: 'ยกเลิก', value: false }, { label: label, value: true, cls: 'primary' }],
      collect: function (bg) { var r = bg.querySelector('#ib-r').value.trim(); if (!r) return Promise.reject(new Error('ระบุเหตุผลเพื่อให้ผู้ส่งทราบว่าต้องแก้ไขอะไร')); return fn(r).then(function () { return true; }); } })
      .then(function (ok) { if (ok) { toast('ส่งกลับแล้ว'); return again(); } });
  }
  function again() { return load().then(function () { if (hook) hook(); }); }
  function click(b) {
    var a = b.getAttribute('data-ib'), id = b.getAttribute('data-id'), x = D.list.filter(function (r) { return r.draft_id === id; })[0], q = D.requests.filter(function (r) { return r.req_id === id; })[0];
    if (a === 'take') { busy = id; hook(); return run('apiMachine', 'late_take', { id: id }).then(function (r) { busy = ''; toast('รับงานเข้าเครื่องหลักแล้ว รหัส ' + r.proc_id); return U().refresh().then(again); }, function (e) { busy = ''; toast(e.message, true); return again(); }); }
    if (a === 'ret') return why('ส่งงานนี้กลับ', '<p>' + esc(x.title) + '</p>', 'ส่งกลับ', function (r) { return run('apiMachine', 'late_return', { id: id, reply: r }); });
    if (a === 'back') return why('ส่งคำขอซื้อกลับ', '<p>' + esc(q.title || q.req_id) + ' ของ ' + esc(q.requester) + ' ผู้ขอจะเห็นข้อความนี้บนเว็บ</p>', 'ส่งกลับผู้ขอ', function (r) { return run('apiMachine', 'request_return', { id: id, reply: r }); });
    if (a === 'job') { A.setView('proc'); return U().newFromRequest(q); }
  }
  window.InboxUI = { html: html, click: click, load: load, onChange: function (f) { hook = f; },
    count: function () { var m = window.MainUI && window.MainUI.data ? window.MainUI.data() : {}; return on() ? (m.requests || 0) + (m.lateIn || 0) : 0; },
    /** มีงานหรือคำขอเข้ามาใหม่: หน้าที่เปิดอยู่และตัวเลขที่ไอคอนเปลี่ยนตาม */
    tick: function (m) { var s = (m.requests || 0) + '|' + (m.lateIn || 0); if (s === sig) return; sig = s; if (window.HomeUI) window.HomeUI.badges(); if (A.viewNow() === 'wish') again().catch(function () {}); } };
})();
