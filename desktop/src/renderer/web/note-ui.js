/* note-ui.js — สมุดบันทึก: จดเรื่องทั่วไปหรือผูกกับงาน ตั้งวันเตือนได้ (ขึ้นที่ "งานที่ต้องตาม" ในหน้าแรกและในปฏิทิน)
 * เก็บในฐานข้อมูลของเครื่องนี้ อยู่ในการสำรองทุกชุด ไม่ส่งขึ้นเว็บ ไม่พิมพ์ลงเอกสาร */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, N = [], DAYS = [], READY = null, F = 'open', Q = '', EDIT = '', HL = '', BOXES = [];
  function U() { return window.ProcUI; }
  function api(op, a) { return window.api.notes(op, a || {}).then(function (r) { if (!r.ok) throw new Error(r.error.message); return r.data; }); }
  function bad(e) { A.toast(e.message, true); }
  function load(force) { if (READY && !force) return READY; return READY = api('all').then(function (d) { N = d.notes; DAYS = d.days; draw(); U().sideNow(); }, function (e) { READY = null; bad(e); }); }
  function later() { return load(true); }
  function job(id) { return id ? window.LinkUI.name('job:' + id) : null; }
  function row(n, inJob) {
    if (EDIT === n.id) return '<li class="nt-e">' + form(n, inJob) + '</li>';
    var g = n.due ? window.HomeUI.gap(n.due) : 0, j = !inJob && job(n.job);
    return '<li class="nt' + (n.done ? ' off' : '') + (HL === n.id ? ' hl' : '') + '" data-n="' + n.id + '"><input type="checkbox" data-nt="done"' + (n.done ? ' checked' : '') + ' aria-label="เสร็จแล้ว" title="เสร็จแล้ว"><div><p>' + esc(n.text) + '</p><small>' +
      [n.due ? '<b class="' + (n.done ? '' : g < 0 ? 'bad' : g <= 3 ? 'warn' : '') + '">กำหนด ' + esc(A.dates.show(n.due)) + (n.done ? '' : ' (' + window.HomeUI.inDays(g) + ')') + '</b>' : '', j ? A.link('job', n.job, j.n) : '', esc(n.by), esc(U().when(new Date(new Date(n.upd).getTime() + 7 * 3600e3).toISOString().slice(0, 16)))].filter(Boolean).join(' · ') + '</small></div><button type="button" class="btn ghost small" data-nt="edit">แก้ไข</button><button type="button" class="btn ghost small" data-nt="remove">ลบ</button></li>';
  }
  function form(n, inJob) {
    n = n || {}; var j = job(n.job);
    return '<form class="nt-f" data-id="' + (n.id || '') + '" data-job="' + esc(inJob || n.job || '') + '"><textarea class="p-in" rows="2" placeholder="' + (inJob ? 'เช่น โทรถามวันส่งของกับร้าน' : 'จดเรื่องที่ต้องจำ') + '" aria-label="ข้อความ">' + esc(n.text || '') + '</textarea><div class="row"><label>วันที่ต้องทำ<input type="date" class="p-in" value="' + esc(n.due || '') + '"></label>' + (inJob ? '' : '<label class="g">งานที่เกี่ยวข้อง (ถ้ามี)<input class="p-in nt-j" value="' + esc(j ? j.n : '') + '" placeholder="ค้นหาชื่องานหรือเลขที่"></label>') + '<button type="submit" class="btn primary">' + (n.id ? 'บันทึก' : 'เพิ่มบันทึก') + '</button>' + (n.id ? '<button type="button" class="btn ghost" data-nt="cancel">ยกเลิก</button>' : '') + '</div></form>';
  }
  function bindForms(root) {
    A.dates.enhance(root);
    Array.prototype.forEach.call(root.querySelectorAll('.nt-j'), function (i) {
      var f = i.closest('form'); U().combo(i, { source: function () { return U().jobs().filter(function (r) { return r.status !== 'void'; }); }, text: function (r) { return String(r.subject || r.proc_id); }, sub: function (r) { return U().docNo(r) ? 'เลขที่ ' + U().docNo(r) : 'ยังไม่มีเลขที่'; }, onPick: function (r) { f.setAttribute('data-job', r.proc_id); i.value = r.subject || r.proc_id; }, empty: 'ไม่พบงานที่ตรงกับคำค้น' });
      i.addEventListener('input', function () { f.setAttribute('data-job', ''); });
    });
  }
  function sort(a) { return a.slice().sort(function (x, y) { return (x.done ? 1 : 0) - (y.done ? 1 : 0) || (x.done ? 0 : (x.due || '9999') < (y.due || '9999') ? -1 : (x.due || '9999') > (y.due || '9999') ? 1 : 0) || (x.upd < y.upd ? 1 : -1); }); }
  function put(el, h) { if (el.__h === h) return false; var a = document.activeElement; if (a && el.contains(a) && a.tagName === 'TEXTAREA' && a.value.trim()) return false; el.__h = h; el.innerHTML = h; bindForms(el); return true; }

  // ---------- หน้าสมุดบันทึก ----------
  function draw() {
    BOXES = BOXES.filter(function (b) { return document.body.contains(b.el); }); BOXES.forEach(function (b) { drawJob(b); });
    var root = $('page-note'); if (root.hidden && !root.innerHTML) return;
    if (!$('nt-l')) { root.innerHTML = '<div class="pg-in nt-p"><div class="p-head"><h2>สมุดบันทึก</h2><input class="search" id="nt-q" type="search" placeholder="ค้นหาในบันทึก" aria-label="ค้นหาในบันทึก"><div class="xv" role="group" aria-label="แสดง">' + [['open', 'ยังไม่เสร็จ'], ['done', 'เสร็จแล้ว'], ['all', 'ทั้งหมด']].map(function (x) { return '<button type="button" data-f="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div></div><div id="nt-new"></div><ul class="nts" id="nt-l"></ul></div>'; $('nt-new').innerHTML = form(); bindForms($('nt-new')); $('nt-q').oninput = function () { Q = this.value; draw(); }; }
    var w = Q.trim().toLowerCase(), a = sort(N.filter(function (n) { var j = job(n.job); return (F === 'all' || !!n.done === (F === 'done')) && (!w || (n.text + ' ' + (j ? j.n : '')).toLowerCase().indexOf(w) >= 0); }));
    Array.prototype.forEach.call(root.querySelectorAll('[data-f]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-f') === F)); });
    put($('nt-l'), a.length ? a.map(function (n) { return row(n); }).join('') : '<li class="muted">' + (w ? 'ไม่พบบันทึกที่ตรงกับคำค้น' : F === 'done' ? 'ยังไม่มีบันทึกที่เสร็จแล้ว' : 'ยังไม่มีบันทึก พิมพ์ในช่องด้านบนแล้วกดเพิ่มบันทึก') + '</li>');
    if (HL) { var h = root.querySelector('[data-n="' + HL + '"]'); if (h) h.scrollIntoView({ block: 'center' }); HL = ''; }
  }
  function ofJob(id) { return N.filter(function (n) { return n.job === id; }); }
  function drawJob(b) { if (!b.el.querySelector('.nt-new')) { b.el.__h = ''; b.el.innerHTML = '<div class="nt-new">' + form(null, b.id) + '</div><ul class="nts"></ul>'; bindForms(b.el.querySelector('.nt-new')); } var a = sort(ofJob(b.id)); put(b.el.querySelector('.nts'), a.map(function (n) { return row(n, b.id); }).join('') || '<li class="muted">ยังไม่มีบันทึกของงานนี้</li>'); }
  function jobBox(el, id) { BOXES = BOXES.filter(function (b) { return b.el !== el; }); var b = { el: el, id: id }; if (el.__job !== id) { el.innerHTML = ''; el.__job = id; } BOXES.push(b); drawJob(b); load(); }
  function save(f) {
    var t = f.querySelector('textarea'), id = f.getAttribute('data-id'), d = f.querySelector('input[type=date]').value; if (!t.value.trim()) { t.focus(); A.toast('ยังไม่มีข้อความ', true); return Promise.resolve(false); }
    return api('save', { id: id || undefined, text: t.value, due: d, job: f.getAttribute('data-job') || '' }).then(function () { EDIT = ''; if (!id) { var box = f.parentNode, j = f.getAttribute('data-job'); if (box.classList.contains('nt-new')) box.innerHTML = form(null, j); else if (box.id === 'nt-new') box.innerHTML = form(); bindForms(box); } return later(); }).then(function () { return true; }).catch(bad);
  }
  document.addEventListener('submit', function (e) { var f = e.target.closest('.nt-f'); if (f) { e.preventDefault(); save(f); } });
  document.addEventListener('keydown', function (e) { var f = e.target.closest && e.target.closest('.nt-f'); if (!f) return; if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); save(f); } else if (e.key === 'Escape' && EDIT) { e.stopPropagation(); EDIT = ''; redo(); } });
  function redo() { if ($('nt-l')) $('nt-l').__h = ''; BOXES.forEach(function (b) { var u = b.el.querySelector('.nts'); if (u) u.__h = ''; }); var a = document.activeElement; if (a) a.blur(); draw(); }
  document.addEventListener('click', function (e) {
    var fb = e.target.closest('#page-note [data-f]'); if (fb) { F = fb.getAttribute('data-f'); draw(); return; }
    var b = e.target.closest('[data-nt]'); if (!b) return; var op = b.getAttribute('data-nt'), li = b.closest('[data-n]'), id = li && li.getAttribute('data-n'), n = N.filter(function (x) { return x.id === id; })[0];
    if (op === 'cancel') { EDIT = ''; redo(); }
    else if (op === 'edit') { EDIT = id; redo(); var t = document.querySelector('.nt-e textarea'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
    else if (op === 'done') { api('done', { id: id, done: b.checked }).then(later).catch(bad); if (b.checked) undo('ทำเครื่องหมายว่าเสร็จแล้ว', n); }
    else if (op === 'remove') api('remove', { id: id }).then(function () { undo('ลบบันทึกแล้ว', n); return later(); }).catch(bad);
  });
  /** ข้อความแจ้งพร้อมปุ่มเลิกทำ */
  function undo(msg, n) { A.toast(msg); var t = $('toast'), b = document.createElement('button'); b.type = 'button'; b.className = 'lnk'; b.textContent = 'เลิกทำ'; b.onclick = function () { t.hidden = true; api('put', { note: n }).then(later).catch(bad); }; t.appendChild(b); }
  function quick(id) {
    var j = job(id); return U().modal({ title: 'จดบันทึกของงานนี้', html: '<p class="muted">' + esc(j ? j.n : '') + '</p><textarea class="p-in" id="nq-t" rows="4" placeholder="เช่น โทรถามวันส่งของกับร้าน"></textarea><label class="lb">วันที่ต้องทำ (ถ้ามี)<input type="date" class="p-in" id="nq-d"></label>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'บันทึก', value: true, cls: 'primary' }],
      onOpen: function (bg) { A.dates.enhance(bg); bg.querySelector('#nq-t').focus(); }, collect: function (bg) { var t = bg.querySelector('#nq-t').value; if (!t.trim()) { A.toast('ยังไม่มีข้อความ', true); return false; } return api('save', { text: t, due: bg.querySelector('#nq-d').value, job: id }).then(function () { return true; }); } }).then(function (ok) { if (ok) { A.toast('บันทึกแล้ว'); later(); } });
  }
  A.ctx(function (t) { var l = t.closest('.nt'); if (!l) return null; var n = N.filter(function (x) { return x.id === l.getAttribute('data-n'); })[0]; if (!n) return null; return [{ t: 'คัดลอกข้อความ', ic: 'copy', go: function () { A.copy(n.text); } }, { t: 'แก้ไข', ic: 'edit', go: function () { l.querySelector('[data-nt=edit]').click(); } }, { t: n.done ? 'ยังไม่เสร็จ' : 'เสร็จแล้ว', ic: 'all', go: function () { l.querySelector('[data-nt=done]').click(); } }, n.job && { t: 'เปิดงานที่เกี่ยวข้อง', ic: 'job', go: function () { A.openJob(n.job); } }]; });
  window.NoteUI = { load: load, all: function () { return N; }, ofJob: ofJob, jobBox: jobBox, quick: quick, days: function () { return DAYS; }, api: api,
    due: function () { return N.filter(function (n) { return n.due && !n.done && window.HomeUI.gap(n.due) <= 7; }); }, show1: function (id) { HL = id; F = 'all'; Q = ''; A.setView('note'); if ($('nt-q')) $('nt-q').value = ''; redo(); } };
  window.Tools.add({ id: 'note', name: 'สมุดบันทึก', order: 80, desc: function () { var n = N.filter(function (x) { return !x.done; }).length; return n ? 'ยังไม่เสร็จ ' + n + ' รายการ' : 'จดเรื่องที่ต้องจำ และตั้งวันเตือน'; },
    icon: '<rect x="9" y="5" width="31" height="38" rx="3" fill="#e0a43a"/><rect x="13" y="8" width="24" height="32" rx="1.5" fill="#fff"/><path d="M17 16h16M17 22h16M17 28h10" stroke="#9cc8ec" stroke-width="2.4" stroke-linecap="round"/><path d="M6 12h6M6 20h6M6 28h6M6 36h6" stroke="#6f8aa5" stroke-width="2.6" stroke-linecap="round"/><path d="M40.500 24.500l4 4L33 40l-5 1.200 1.200-5z" fill="#1369b8"/>'.replace(/500/g, '5').replace('1.200 1.200', '1.2 1.2'),
    page: { show: function () { draw(); load(); }, crumbs: function () { return []; }, reset: function () { N = []; DAYS = []; READY = null; BOXES = []; $('page-note').innerHTML = ''; window.AttUI.reset(); } },
    actions: [{ id: 'nadd', name: 'จดบันทึก', desc: 'เรื่องที่ต้องจำ หรือเรื่องที่ต้องทำตามวัน', go: function () { A.setView('note'); setTimeout(function () { document.querySelector('#nt-new textarea').focus(); }, 60); }, more: 'โน้ต memo' }] });
})();
