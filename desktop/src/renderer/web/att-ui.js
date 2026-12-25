/* att-ui.js — แฟ้มแนบของงาน: ใบเสนอราคา ใบส่งของ ภาพตรวจรับ เก็บเป็นไฟล์จริงในโฟลเดอร์ของงาน "แฟ้มแนบ" (src/main/extras.js)
 * ลากไฟล์มาวาง หรือกดเพิ่มไฟล์ · นำออก = ย้ายไป "ฉบับก่อนหน้า" ไม่ลบทิ้ง */
(function () {
  'use strict';
  var A = window.App, esc = A.esc, D = {}, BOX = null, ID = '', BUSY = {};
  function U() { return window.ProcUI; }
  function api(op, a) { return window.api.attach(op, a).then(function (r) { if (!r.ok) throw new Error(r.error.message); return r.data; }); }
  function bad(e) { A.toast(e.message, true); }
  function size(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }
  function when(ms) { return U().when(new Date(ms + 7 * 3600e3).toISOString().slice(0, 16)); }
  function xi(n) { var x = (n.match(/\.([^.]+)$/) || [])[1] || ''; return '<i class="xi xi-' + (/^docx?$/i.test(x) ? 'w' : /^pdf$/i.test(x) ? 'p' : /^(xlsx?|csv)$/i.test(x) ? 'x' : /^(jpe?g|png|gif|webp|heic|bmp|tiff?)$/i.test(x) ? 'i' : 'g') + '" aria-hidden="true"></i>'; }
  function load(id) { if (BUSY[id]) return BUSY[id]; return BUSY[id] = api('list', { id: id }).then(function (d) { D[id] = d; delete BUSY[id]; U().sideNow(); }, function (e) { delete BUSY[id]; D[id] = D[id] || { kinds: [], files: [], lost: [] }; bad(e); }); }
  function html(id) {
    var d = D[id], w = U().canWrite() && !A.S.readOnly && !A.S.draftMode;
    if (A.S.draftMode && !d.files.length) return '';
    return (d.lost.length ? '<div class="banner warn">มี ' + d.lost.length + ' ไฟล์หายไปจากโฟลเดอร์ของงาน แต่ยังมีสำเนาในเครื่อง<div class="acts"><button type="button" class="btn small" data-at="restore">นำสำเนากลับมา</button></div></div>' : '') + d.kinds.map(function (k) {
      var a = d.files.filter(function (f) { return f.kind === k; });
      return '<section class="at-k" data-kind="' + esc(k) + '"><h4><span>' + esc(k) + (a.length ? ' <small>' + a.length + ' ไฟล์</small>' : '') + '</span>' + (w ? '<button type="button" class="btn small" data-at="pick">เพิ่มไฟล์</button>' : '') + '</h4>' + (a.length ? a.map(function (f) { return '<div class="at-f" data-p="' + esc(f.p) + '">' + xi(f.n) + '<button type="button" class="nm" data-at="open" title="เปิดไฟล์นี้">' + esc(f.n) + '</button><span>' + when(f.t) + '</span><span class="z">' + size(f.s) + '</span></div>'; }).join('') : '<p class="muted small">' + (w ? 'ลากไฟล์มาวางที่นี่ได้' : 'ยังไม่มีไฟล์') + '</p>') + '</section>';
    }).join('') + (d.files.length ? '<p class="muted small">คลิกขวาที่ไฟล์เพื่อพิมพ์ คัดลอก หรือนำออก · <button type="button" class="lnk" data-at="dir">เปิดโฟลเดอร์แฟ้มแนบ</button></p>' : '');
  }
  function paint() { if (!BOX || !document.body.contains(BOX) || !D[ID] || !BOX.querySelector('[data-att="' + ID + '"]')) return; var el = BOX.querySelector('[data-att]'), h = html(ID); if (el.__h !== h) { el.__h = h; el.innerHTML = h; } }
  function rel(p) { return D[ID].rel + '/' + p; }
  function fs(op, a) { return window.api.docFs(op, a).then(function (r) { if (!r.ok) throw new Error(r.error.message); return r.data; }); }
  function again() { delete D[ID]; return load(ID).then(paint); }
  function add(kind, paths) { return api('add', { id: ID, kind: kind, paths: paths }).then(function (n) { if (n) A.toast('เพิ่ม ' + n + ' ไฟล์ใน' + kind + 'แล้ว'); return again(); }).catch(bad); }
  function act(op, el) {
    var f = el && el.closest('[data-p]'), p = f && f.getAttribute('data-p'), k = el && el.closest('[data-kind]');
    if (op === 'open') fs('open', { rel: rel(p) }).catch(bad);
    else if (op === 'pick') { var kind = k.getAttribute('data-kind'); api('pick', { id: ID, kind: kind }).then(function (n) { if (n) { A.toast('เพิ่ม ' + n + ' ไฟล์ใน' + kind + 'แล้ว'); return again(); } }).catch(bad); }
    else if (op === 'restore') api('restore', { id: ID }).then(function (n) { A.toast('นำกลับมาแล้ว ' + n + ' ไฟล์'); return again(); }).catch(bad);
    else if (op === 'dir') { var r = D[ID].rel; A.setView('doc'); window.DocUI.open(r); }
    else if (op === 'remove') U().modal({ title: 'นำไฟล์ออกจากแฟ้มแนบ?', html: '<p>“' + esc(p.split('/').pop()) + '” จะย้ายไปโฟลเดอร์ “ฉบับก่อนหน้า” ในแฟ้มแนบของงานนี้ ไม่ได้ลบทิ้ง</p>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'นำออก', value: true, cls: 'primary' }] }).then(function (ok) { if (ok) return api('remove', { id: ID, p: p }).then(again); }).catch(bad);
  }
  function draw(box, id) {
    BOX = box; ID = id;
    if (!box.querySelector('[data-att="' + id + '"]')) {
      box.innerHTML = '<div data-att="' + esc(id) + '"></div>'; box.__h = ''; var el = box.firstChild;
      el.addEventListener('click', function (e) { var b = e.target.closest('[data-at]'); if (b) act(b.getAttribute('data-at'), b); });
      var over = null, off = function () { if (over) over.classList.remove('over'); over = null; };
      el.addEventListener('dragover', function (e) { if (!U().canWrite() || A.S.draftMode) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; var k = e.target.closest('[data-kind]'); if (k !== over) { off(); over = k; if (k) k.classList.add('over'); } });
      el.addEventListener('dragleave', function (e) { if (!el.contains(e.relatedTarget)) off(); });
      el.addEventListener('drop', function (e) { e.preventDefault(); var k = over; off(); if (!k) return; var ps = Array.prototype.map.call(e.dataTransfer.files, function (f) { return window.api.filePath(f); }).filter(Boolean); if (ps.length) add(k.getAttribute('data-kind'), ps); });
    }
    if (D[id]) paint(); else load(id).then(paint);
  }
  // ไฟล์ที่ลากมาวางนอกช่อง ไม่ให้หน้าต่างโปรแกรมเปิดไฟล์นั้นแทนหน้าจอ
  ['dragover', 'drop'].forEach(function (n) { document.addEventListener(n, function (e) { if (!e.defaultPrevented) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; } }); });
  A.ctx(function (t) {
    var f = t.closest('.at-f'); if (!f) return null; var p = f.getAttribute('data-p'), n = p.split('/').pop();
    return [{ t: 'เปิด', ic: 'open', go: function () { act('open', f); } }, /\.(docx?|pdf|xlsx?|jpe?g|png|txt)$/i.test(n) && { t: 'พิมพ์', ic: 'print', go: function () { fs('print', { rels: [rel(p)] }).then(function () { A.toast('ส่งไปที่เครื่องพิมพ์หลักของ Windows แล้ว'); }).catch(bad); } }, '-', { t: 'คัดลอกไฟล์', ic: 'copy', go: function () { fs('copy', { rels: [rel(p)] }).then(function () { A.toast('คัดลอกไฟล์แล้ว นำไปวางในโฟลเดอร์หรืออีเมลได้'); }).catch(bad); } }, { t: 'คัดลอกชื่อ', ic: 'row', go: function () { A.copy(n.replace(/\.[^.]+$/, ''), 'คัดลอกชื่อแล้ว'); } }, { t: 'ส่งออกไปที่อื่น…', ic: 'out', go: function () { fs('export', { rels: [rel(p)] }).then(function (x) { if (x) A.toast('ส่งออกแล้ว'); }).catch(bad); } }, { t: 'แสดงใน File Explorer', ic: 'win', go: function () { fs('reveal', { rel: rel(p) }).catch(bad); } }, U().canWrite() && '-', U().canWrite() && { t: 'นำออกจากแฟ้มแนบ…', ic: 'cut', go: function () { act('remove', f); } }];
  });
  window.AttUI = { draw: draw, open: function (id) { A.setView('proc'); return U().openTab(id, 'att'); }, count: function (id) { if (!D[id]) { load(id); return 0; } return D[id].files.length; }, reset: function () { D = {}; BOX = null; } };
})();
