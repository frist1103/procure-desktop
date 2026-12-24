/* doc-ui.js — หน้า "เอกสาร": ค้นหาแล้วเปิดงาน โฟลเดอร์ หรือไฟล์ได้จากที่เดียว
 * แถวหนึ่ง = งานหนึ่ง กดชื่อเพื่อกางไฟล์ · ค้นแล้วตรงกับไฟล์ไหน กางให้เห็นเลย · รายการไฟล์อ่านจากโฟลเดอร์จริง (รวมไฟล์ที่วางเพิ่มเอง) */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, IX = null, Q = '', FY = null, TYPE = '', OPEN = {}, MAX = 50, busy = null, stale = true, sig = '';
  function U() { return window.ProcUI; }
  function forms() { return A.rowsOf(A.S.ref && A.S.ref.forms); }
  function fname(k) { return k === 'ALL' ? 'เอกสารรวมเล่ม' : (forms().filter(function (f) { return f.form_key === k; })[0] || {}).form_name || ''; }
  function when(ms) { var d = new Date(ms + 7 * 3600e3); return ms ? U().when(d.toISOString().slice(0, 16)) : ''; }
  function words() { return Q.trim().toLowerCase().split(/\s+/).filter(String); }
  function has(h, w) { return h.indexOf(w) >= 0; }
  /** งานทั้งหมด + โฟลเดอร์ที่ไม่ได้มาจากระบบ จับคู่กับไฟล์ในเครื่อง */
  function rows() {
    var by = {}, out = [], cur = String(((A.S.ref || {}).config || {}).fiscal_year_current || '');
    (IX ? IX.folders : []).forEach(function (f) { if (f.proc_id) { var o = by[f.proc_id]; if (!o || f.files.length > o.files.length) by[f.proc_id] = f; } });
    var known = {};
    U().jobs().forEach(function (r) {
      var f = by[r.proc_id]; known[r.proc_id] = 1;
      var name = String(r.subject || 'งานที่ยังไม่มีชื่อ').replace(/^⏳ /, '');
      out.push({ id: r.proc_id, name: name, no: U().docNo(r), vendor: r.vendor || '', fy: String(r.fiscal_year || (f && f.fy) || cur), at: String(r.updated_at || ''), files: f ? f.files : [], folder: f ? f.url : '', void: r.status === 'void',
        hay: [name, U().docNo(r), r.vendor, r.items_text, r.project_name, r.activity_name, r.proc_id].join(' ').toLowerCase() });
    });
    (IX ? IX.folders : []).forEach(function (f) { if (f.proc_id && known[f.proc_id]) return; if (!f.files.length && !f.proc_id) return; out.push({ id: '', name: f.name, no: '', vendor: 'โฟลเดอร์ที่ไม่ผูกกับงานในโปรแกรม', fy: f.fy, at: '', files: f.files, folder: f.url, hay: f.name.toLowerCase() }); });
    out.forEach(function (r) { r.last = r.files.reduce(function (m, d) { return Math.max(m, d.at); }, 0); }); // เวลาของงานในหน้านี้ = ไฟล์ที่ใหม่ที่สุดในโฟลเดอร์
    return out;
  }
  function docHay(d) { return (d.name + ' ' + fname(d.form) + ' ' + d.form + ' ' + d.step + ' ' + d.ext).toLowerCase(); }
  function find() {
    var w = words();
    return rows().map(function (r) {
      if (FY && r.fy !== FY) return null;
      var ds = r.files.filter(function (d) { return !TYPE || (TYPE === 'other' ? !d.form : d.form === TYPE); });
      if (TYPE && !ds.length) return null;
      var inJob = w.every(function (x) { return has(r.hay, x); }), hit = [];
      if (w.length) hit = ds.filter(function (d) { var h = docHay(d); return w.every(function (x) { return has(h, x) || has(r.hay, x); }) && w.some(function (x) { return has(h, x) && !has(r.hay, x); }); });
      if (w.length && !inJob && !hit.length) return null;
      return { r: r, docs: hit.length ? hit : ds, auto: hit.length > 0 || !!TYPE };
    }).filter(Boolean).sort(function (a, b) { return (a.r.void ? 1 : 0) - (b.r.void ? 1 : 0) || b.r.last - a.r.last || (a.r.at < b.r.at ? 1 : a.r.at > b.r.at ? -1 : 0); });
  }
  function url(r, d, f) { return r.folder + '/' + (d.step ? d.step.split(' › ').concat(f) : [f]).map(encodeURIComponent).join('/'); }
  function docHtml(r, d) {
    var n = fname(d.form) || d.name, sub = d.form ? d.name : '';
    return '<tr class="fr"><td class="fn"><span>' + esc(n) + '</span>' + (sub && sub !== n ? '<small>' + esc(sub) + '</small>' : '') + '</td><td class="muted">' + esc(d.step || 'ในโฟลเดอร์งาน') + '</td><td class="tm">' + esc(when(d.at)) + '</td><td class="end">' +
      (d.doc ? '<a class="ln" target="_blank" href="' + esc(url(r, d, d.doc)) + '">' + (d.ext === 'docx' || d.ext === 'doc' ? 'Word' : 'เปิดไฟล์') + '</a>' : '') + (d.pdf ? '<a class="ln" target="_blank" href="' + esc(url(r, d, d.pdf)) + '">PDF</a>' : '') + '</td></tr>';
  }
  function jobHtml(x) {
    var r = x.r, k = r.id || r.folder, on = OPEN[k] === undefined ? x.auto : OPEN[k], n = r.files.length;
    return '<tbody class="jb' + (on ? ' on' : '') + '" data-k="' + esc(k) + '"><tr class="jr"><td><button type="button" class="nm" data-tg aria-expanded="' + on + '"><i aria-hidden="true">' + (on ? '▾' : '▸') + '</i>' + esc(r.name) + '</button><div class="muted small">' + esc([r.no ? 'เลขที่ ' + r.no : r.id ? 'ยังไม่มีเลขที่' : '', r.vendor, r.void ? 'ยกเลิกแล้ว' : ''].filter(Boolean).join(' · ')) + '</div></td>' +
      '<td class="muted">' + (IX ? (n ? n + ' ไฟล์' : 'ยังไม่มีไฟล์') : '') + '</td><td class="tm">' + esc(when(r.last)) + '</td><td class="end"><button type="button" class="ln" data-fo>เปิดโฟลเดอร์</button>' + (r.id ? '<button type="button" class="ln" data-jo>เปิดงาน</button>' : '') + '</td></tr>' +
      (on ? (x.docs.length ? x.docs.map(function (d) { return docHtml(r, d); }).join('') : '<tr class="fr"><td class="fn muted" colspan="4">ยังไม่มีไฟล์ กด “เปิดงาน” เพื่อทำเอกสาร หรือ “เปิดโฟลเดอร์” เพื่อวางไฟล์เอง</td></tr>') : '') + '</tbody>';
  }
  function draw() {
    var root = $('page-doc'); if (!root) return;
    var fys = {}; rows().forEach(function (r) { if (r.fy) fys[r.fy] = 1; });
    if (!$('dc-q')) {
      root.innerHTML = '<div class="p-head"><h2>เอกสาร</h2><input class="search" id="dc-q" type="search" placeholder="ค้นหาเลขที่ ชื่องาน ร้าน พัสดุ โครงการ หรือชื่อเอกสาร" aria-label="ค้นหาเอกสาร"><select id="dc-fy" aria-label="ปีงบประมาณ"></select><select id="dc-t" aria-label="ชนิดเอกสาร"></select><button type="button" class="btn" id="dc-root">เปิดโฟลเดอร์เอกสารทั้งหมด</button></div><p class="muted small" id="dc-n" role="status"></p><div id="dc-l"></div>';
      var t; $('dc-q').value = Q; $('dc-q').oninput = function () { Q = this.value; clearTimeout(t); t = setTimeout(function () { OPEN = {}; MAX = 50; list(); }, 120); };
      $('dc-fy').onchange = function () { FY = this.value; MAX = 50; list(); }; $('dc-t').onchange = function () { TYPE = this.value; OPEN = {}; MAX = 50; list(); };
      $('dc-root').onclick = function () { window.api.docOpenRoot(); };
      $('dc-l').onclick = click;
    }
    var ys = Object.keys(fys).sort().reverse(), h = '<option value="">ทุกปีงบประมาณ</option>' + ys.map(function (y) { return '<option value="' + esc(y) + '">ปีงบประมาณ ' + esc(y) + '</option>'; }).join('');
    if ($('dc-fy').__h !== h) { $('dc-fy').__h = h; $('dc-fy').innerHTML = h; } $('dc-fy').value = FY || '';
    var m = U().meta(), fk = m ? m.steps.reduce(function (a, s) { return a.concat(s.forms); }, []) : [], th = '<option value="">เอกสารทุกชนิด</option>' + fk.map(function (f) { return '<option value="' + f + '">' + esc(fname(f)) + '</option>'; }).join('') + '<option value="ALL">เอกสารรวมเล่ม</option><option value="other">ไฟล์ที่วางเพิ่มเอง</option>';
    if ($('dc-t').__h !== th) { $('dc-t').__h = th; $('dc-t').innerHTML = th; } $('dc-t').value = TYPE;
    list();
  }
  function list() {
    var a = find(), nf = a.reduce(function (n, x) { return n + (words().length || TYPE ? x.docs.length : x.r.files.length); }, 0);
    $('dc-n').textContent = !IX ? 'กำลังอ่านรายการไฟล์ในเครื่อง' : a.length + ' งาน ' + nf + ' ไฟล์';
    var h = a.length ? '<table class="jobs docs"><thead><tr><th>งานและเอกสาร</th><th>ที่เก็บ</th><th class="tm">แก้ไฟล์ล่าสุด</th><th class="end">เปิด</th></tr></thead>' + a.slice(0, MAX).map(jobHtml).join('') + '</table>' + (a.length > MAX ? '<button type="button" class="btn" data-more>ดูอีก ' + (a.length - MAX) + ' งาน</button>' : '') : '<p class="muted">' + (Q || TYPE ? 'ไม่พบเอกสารที่ตรงกับที่ค้น' : 'ยังไม่มีงาน') + '</p>';
    var box = $('dc-l'); if (box.__h === h) return; box.__h = h; var f = document.activeElement, k = f && box.contains(f) && f.closest('[data-k]') ? f.closest('[data-k]').getAttribute('data-k') : '';
    box.innerHTML = h; if (k) { var b = Array.prototype.filter.call(box.querySelectorAll('[data-k]'), function (e) { return e.getAttribute('data-k') === k; })[0]; if (b) b.querySelector('.nm').focus({ preventScroll: true }); }
  }
  function click(e) {
    if (e.target.closest('[data-more]')) { MAX += 50; return list(); }
    var b = e.target.closest('[data-k]'); if (!b || e.target.closest('a')) return; var k = b.getAttribute('data-k'), r = rows().filter(function (x) { return (x.id || x.folder) === k; })[0]; if (!r) return;
    var fo = e.target.closest('[data-fo]');
    if (fo) { if (!r.id) { window.open(r.folder, '_blank'); return; } U().openFolder(r.id, fo).then(function () { stale = true; load(); }); return; }
    if (e.target.closest('[data-jo]')) return A.openJob(r.id);
    if (e.target.closest('.jr')) { OPEN[k] = !b.classList.contains('on'); list(); }
  }
  function load() {
    if (busy) return busy;
    busy = A.run('apiDocIndex').then(function (d) { busy = null; stale = false; var s = JSON.stringify(d); if (s !== sig) { sig = s; IX = d; } if (!$('page-doc').hidden) draw(); }, function (e) { busy = null; A.toast(e.message, true); });
    return busy;
  }
  /** เปิดหน้านี้: แสดงงานจากในเครื่องทันที แล้วอ่านโฟลเดอร์ใหม่ทุกครั้ง (อาจมีคนวางไฟล์เพิ่ม) */
  function show() { draw(); return load(); }
  window.addEventListener('focus', function () { if ($('page-doc') && !$('page-doc').hidden && !document.body.contains(document.querySelector('.modal-bg')) && A.S.user) load(); });
  window.DocUI = { show: show, dirty: function () { stale = true; if ($('page-doc') && !$('page-doc').hidden) load(); }, reset: function () { IX = null; sig = ''; OPEN = {}; $('page-doc').innerHTML = ''; } };
})();
