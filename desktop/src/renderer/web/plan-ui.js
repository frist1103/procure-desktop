/* PlanUI — กิจกรรมจากงานแผนงาน: หน้านำเข้า (Excel / Google Sheet / API) และตัวช่วยงบคงเหลือของหน้างานจัดซื้อ
 * ใช้ชุดเดียวกันทั้งเว็บ (PlanUI.html) และโปรแกรม (web/plan-ui.js) — เรียกผ่าน window.App เท่านั้น */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, run = A.run, toast = A.toast;
  var OV = null, PV = null, PICK = {}, Q = '', FY = '', busy = '';
  function num(v) { var n = Number(String(v === undefined || v === null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; }
  function money(n) { var x = (Math.round((num(n) + Number.EPSILON) * 100) / 100).toFixed(2).split('.'); return x[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (x[1] === '00' ? '' : '.' + x[1]); }
  var MON = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function mon(s) { var m = String(s || '').match(/^(\d{2})\/(\d{4})$/); return m ? MON[Number(m[1])] + ' ' + m[2] : ''; }

  // ================================================================ ตัวช่วยของหน้างานจัดซื้อ
  function all() { return A.rowsOf(A.S.ref && A.S.ref.projects).filter(function (p) { return p.activity_name; }); }
  function find(id) { return id ? all().filter(function (p) { return String(p.project_id) === String(id); })[0] || null : null; }
  /** รายการให้เลือก: ปีงบปัจจุบันก่อน */
  function choices() {
    var y = String(((A.S.ref || {}).config || {}).fiscal_year_current || '');
    return all().map(function (p, i) { return { p: p, k: (String(p.fiscal_year) === y ? 0 : 1) * 1e6 + i }; }).sort(function (a, b) { return a.k - b.k; }).map(function (x) { return x.p; });
  }
  /** งบ: งานอื่นที่ผูกกิจกรรมเดียวกัน (ไม่นับงานยกเลิก ร่างนับด้วย) + ยอดของงานที่เปิดอยู่ */
  function budget(id, jobs, selfId, selfAmount) {
    var p = find(id), used = 0, n = 0;
    (jobs || []).forEach(function (r) {
      if (String(r.project_id || '') !== String(id) || r.status === 'void' || (selfId && r.proc_id === selfId)) return;
      used += num(r.total_amount) || num(r.budget_amount); n++;
    });
    return p ? { total: num(p.budget_amount), used: used, jobs: n, self: num(selfAmount), left: Math.round((num(p.budget_amount) - used - num(selfAmount)) * 100) / 100 } : null;
  }
  function budgetHtml(b) {
    if (!b) return '';
    return '<span>งบทั้งกิจกรรม <b>' + money(b.total) + '</b></span><span>งานอื่นใช้ <b>' + money(b.used) + '</b>' + (b.jobs ? ' (' + b.jobs + ' งาน)' : '') + '</span><span>งานนี้ <b>' + money(b.self) + '</b></span>' +
      (b.left < 0 ? '<span class="pl-over">เกินงบกิจกรรม <b>' + money(-b.left) + '</b> บาท</span>' : '<span class="pl-left">คงเหลือ <b>' + money(b.left) + '</b> บาท</span>');
  }
  /** ชื่อโครงการสำหรับเอกสาร: ในแบบมีคำว่า "โครงการ" นำหน้าแล้ว · "1.2 พัฒนา…" → "ที่ 1.2 พัฒนา…" */
  function docName(s) { s = String(s || '').trim().replace(/^โครงการ\s*/, ''); return /^[\d๐-๙]/.test(s) ? 'ที่ ' + s : s; }

  // ================================================================ หน้า "โครงการ"
  function root() { return $('page-plan'); }
  function show() {
    MSG = null;
    if (!OV) { OV = local(); draw(); }
    return load();
  }
  /** ทะเบียนกิจกรรมจากข้อมูลในเครื่อง: แสดงได้ทันทีโดยไม่ต้องรอ */
  function local() {
    var jobs = window.ProcUI && window.ProcUI.jobs ? window.ProcUI.jobs() : [];
    return { rows: all().map(function (p) { var b = budget(p.project_id, jobs, '', 0); return { project_id: p.project_id, activity_name: p.activity_name, project_name: p.project_name, admin_group: p.admin_group, owner_name: p.owner_name || '', fiscal_year: p.fiscal_year, budget_amount: p.budget_amount, used: b.used, jobs: b.jobs, buy_month: p.buy_month, plan_status: '', lines: [] }; }), logs: [], waiting: 0, canImport: false, local: true };
  }
  function load() {
    return run('apiPlanOverview').then(function (d) { var same = JSON.stringify(d) === JSON.stringify(OV); OV = d; if (!same) draw(); }).catch(function () { /* ติดต่อที่เก็บกลางไม่ได้: ใช้ทะเบียนในเครื่องที่แสดงอยู่ */ });
  }
  function work(key, p) {
    busy = key; draw();
    return p.then(function (r) { busy = ''; return r; }, function (e) { busy = ''; draw(); say(e.message, true); throw e; });
  }
  var MSG = null;
  function say(t, bad) { MSG = t ? { t: t, bad: bad } : null; draw(); }
  function preview(key, p) {
    MSG = null;
    work(key, p).then(function (d) {
      PV = d; PICK = {};
      d.rows.forEach(function (r, i) { if (r.state === 'new' || r.state === 'changed') PICK[i] = true; });
      draw(); var el = $('pl-preview'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }).catch(function () { /* แสดงข้อความแล้ว */ });
  }
  function readFile(f) {
    if (!/\.xlsx$/i.test(f.name)) { say('รับเฉพาะไฟล์ .xlsx (ไฟล์ .xls ให้เปิดใน Excel แล้วบันทึกเป็น .xlsx)', true); return; }
    if (f.size > 5 * 1024 * 1024) { say('ไฟล์ใหญ่เกิน 5 MB', true); return; }
    var rd = new FileReader();
    rd.onerror = function () { say('อ่านไฟล์ไม่ได้ หากเปิดไฟล์นี้ค้างอยู่ใน Excel ให้ปิดก่อน', true); };
    rd.onload = function () { preview('file', run('apiPlanFile', { name: f.name, b64: String(rd.result).split(',')[1] || '' })); };
    rd.readAsDataURL(f);
  }
  var ST = { 'new': ['ใหม่', 'ok'], changed: ['มีการแก้ไข', 'warn'], same: ['เหมือนเดิม', ''], error: ['ต้องแก้ไขก่อน', 'bad'] };
  var FROM = { excel: 'ไฟล์ Excel', sheet: 'Google Sheet', api: 'ระบบของแผนงาน (API)' };
  function cut(s, n) { s = String(s || '').replace(/\n/g, ' / '); return s.length > n ? s.substring(0, n) + '…' : s; }
  function previewHtml() {
    var c = PV.count, sel = Object.keys(PICK).filter(function (i) { return PICK[i]; }).length;
    var li = function (a, cls) { return a.map(function (t) { return '<li class="' + cls + '">' + esc(t) + '</li>'; }).join(''); };
    return '<section class="card pl-prev" id="pl-preview"><h3>ตรวจก่อนบันทึก: ' + esc(FROM[PV.from]) + (PV.title ? ' “' + esc(PV.title) + '”' : '') + '</h3>' +
      '<p class="pl-sum">' + ['new', 'changed', 'same', 'error'].map(function (k) { return '<span class="pl-tag ' + ST[k][1] + '">' + ST[k][0] + ' ' + c[k] + '</span>'; }).join('') + '</p>' +
      (PV.notes.length ? '<ul class="pl-msg">' + li(PV.notes, 'muted') + '</ul>' : '') +
      (PV.rows.length ? '<div class="table-wrap pl-scroll"><table><tr><th></th><th>ผล</th><th>รหัส</th><th>กิจกรรม</th><th class="num">งบ (บาท)</th><th>ข้อสังเกต</th></tr>' + PV.rows.map(function (r, i) {
        var can = r.state === 'new' || r.state === 'changed';
        return '<tr><td>' + (can ? '<input type="checkbox" data-pick="' + i + '"' + (PICK[i] ? ' checked' : '') + ' aria-label="เลือก ' + esc(r.code) + '">' : '') + '</td>' +
          '<td><span class="pl-tag ' + ST[r.state][1] + '">' + ST[r.state][0] + '</span></td><td>' + esc(r.code || '—') + '<div class="muted small">' + esc(r.src) + '</div></td>' +
          '<td>' + esc(r.name || '—') + '<div class="muted small">' + esc(r.status || '') + '</div></td><td class="num">' + money(r.budget) + '</td><td><ul class="pl-msg">' + li(r.errors, 'st-bad') +
          r.changes.map(function (x) { return '<li>' + esc(x.label) + ': <span class="muted">' + esc(cut(x.from, 60) || '(ว่าง)') + '</span> → <b>' + esc(cut(x.to, 60) || '(ว่าง)') + '</b></li>'; }).join('') + li(r.warns, 'st-warn') + '</ul></td></tr>';
      }).join('') + '</table></div>' : '<p>' + (PV.from === 'api' ? 'ไม่มีข้อมูลรอตรวจ' : 'ไม่พบกิจกรรมในไฟล์') + '</p>') +
      '<div class="actions"><button class="btn primary" data-a="save"' + (sel && !busy ? '' : ' disabled') + '>' + (busy === 'save' ? 'กำลังบันทึก…' : 'บันทึก ' + sel + ' กิจกรรม') + '</button>' +
      (PV.from === 'api' && sel ? '<button class="btn" data-a="reject"' + (busy ? ' disabled' : '') + '>ไม่รับ ' + sel + ' รายการที่เลือก</button>' : '') + '<button class="btn" data-a="close"' + (busy ? ' disabled' : '') + '>ปิด ยังไม่บันทึก</button></div></section>';
  }
  // ---------- โปรแกรมดึงข้อมูลของแผนงานเอง (มีเฉพาะในโปรแกรมที่เป็นเครื่องหลัก) ----------
  function when(s) { return window.ProcUI && window.ProcUI.when ? window.ProcUI.when(String(s).substring(0, 16).replace(' ', 'T')) : String(s).substring(0, 16); }
  function vText(h, v) { return h.f === 'budget_amount' ? money(v) + ' บาท' : v || '(ว่าง)'; }
  function holdHtml(d) {
    var a = d.sync.hold; if (!a.length || !d.canImport) return '';
    return '<section class="pl-hold" id="pl-hold"><div class="p-head"><h3>ข้อมูลที่แผนงานเปลี่ยน รอยืนยัน ' + a.length + ' รายการ</h3>' + (a.length > 1 ? '<button class="btn" data-a="yesall"' + (busy ? ' disabled' : '') + '>ยืนยันทั้งหมด</button>' : '') + '</div>' +
      '<table class="jobs"><thead><tr><th>กิจกรรม</th><th>ข้อมูลที่เปลี่ยน</th><th>ค่าเดิม</th><th>ค่าใหม่จากแผนงาน</th><th></th></tr></thead><tbody>' + a.map(function (h) {
        return '<tr><td><b>' + esc(h.name || h.code) + '</b><div class="muted small">' + esc(h.code) + ' · ' + esc(when(h.at)) + '</div></td><td>' + esc(h.label.replace(/ \(บาท\)$/, '')) + '</td><td>' + esc(vText(h, h.from)) + '</td><td><b>' + esc(vText(h, h.to)) + '</b>' +
          (h.lines ? '<details class="small"><summary>ดูรายการ</summary>' + h.lines.map(function (l) { return '<div>' + esc(l.item) + ' ' + money(l.amount) + '</div>'; }).join('') + '</details>' : '') + h.warns.map(function (t) { return '<div class="st-warn small">' + esc(t) + '</div>'; }).join('') +
          '</td><td class="end nw"><button class="btn small" data-a="yes" data-h="' + esc(h.key) + '"' + (busy ? ' disabled' : '') + '>ยืนยัน</button> <button class="btn small" data-a="no" data-h="' + esc(h.key) + '"' + (busy ? ' disabled' : '') + '>ไม่รับ</button></td></tr>';
      }).join('') + '</tbody></table><p class="muted small">ระหว่างรอยืนยัน งานจัดซื้อใช้ค่าเดิม · เอกสารที่จัดทำแล้วไม่เปลี่ยนตาม</p></section>';
  }
  function syncLine(d) {
    var s = d.sync, l = s.last, t;
    if (!d.sheetUrl) return '';
    var got = l ? [l['new'] ? 'กิจกรรมใหม่ ' + l['new'] : '', l.changed ? 'ปรับข้อมูล ' + l.changed : ''].filter(Boolean).join(' · ') || 'ไม่มีการเปลี่ยนแปลง' : '';
    t = s.ok === false && s.error ? '<span class="st-warn">ดึงข้อมูลจากชีตของแผนงานไม่สำเร็จ: ' + esc(s.error) + '</span>' + (s.at ? ' (สำเร็จล่าสุด ' + esc(when(s.at)) + ')' : '')
      : s.at ? 'ข้อมูลจากชีตของแผนงาน ณ ' + esc(when(s.at)) + ' · ' + esc(got) : 'ยังไม่ได้ดึงข้อมูลจากชีตของแผนงาน';
    return '<div class="pl-sync"><span>' + t + (s.auto ? '' : ' · ปิดการดึงอัตโนมัติไว้') + '</span>' + (d.canImport ? '<button class="btn small" data-a="sync"' + (busy ? ' disabled' : '') + '>' + (busy === 'sync' ? 'กำลังดึงข้อมูล…' : 'ดึงข้อมูลทันที') + '</button>' : '') +
      (s.bad.length ? '<details class="small"><summary>' + s.bad.length + ' แถวในชีตยังรับไม่ได้ ต้องให้แผนงานแก้ไข</summary>' + s.bad.map(function (b) { return '<div>' + esc([b.code, b.name].filter(Boolean).join(' ')) + ': ' + esc(b.errors.join(' · ')) + '</div>'; }).join('') + '</details>' : '') + '</div>';
  }
  function sync() {
    MSG = null;
    work('sync', run('apiPlanSync')).then(function (r) { say('ดึงข้อมูลแล้ว' + (r['new'] || r.changed ? ': กิจกรรมใหม่ ' + r['new'] + ' ปรับข้อมูล ' + r.changed : ' ไม่มีข้อมูลใหม่') + (r.wait ? ' · รอยืนยัน ' + r.wait + ' รายการ' : '')); if (A.refresh) A.refresh(); return load(); })
      .catch(function () { /* แสดงข้อความแล้ว */ });
  }
  function decide(keys, yes) {
    MSG = null;
    work('decide', run('apiPlanDecide', keys, yes)).then(function (r) { say(r.rejected.length ? 'บันทึกไม่ได้: ' + r.rejected[0].errors[0] : yes ? 'ปรับตามแผนงานแล้ว ' + r.done + ' รายการ' : 'คงค่าเดิมไว้ จะแจ้งอีกครั้งเมื่อแผนงานเปลี่ยนค่านี้อีก', !!r.rejected.length); if (A.refresh) A.refresh(); return load(); })
      .catch(function () { load(); });
  }
  function draw() {
    if (!OV) return;
    var d = OV, years = {}, html = '';
    if (A.S.draftMode) html += A.viewNote();
    if (MSG) html += '<div class="banner ' + (MSG.bad ? 'bad' : 'info') + '" role="status">' + esc(MSG.t) + '</div>';
    if (PV) html += previewHtml();
    if (d.sync) html += holdHtml(d);
    d.rows.forEach(function (r) { years[r.fiscal_year] = 1; });
    var ys = Object.keys(years).sort().reverse(); if (FY && !years[FY]) FY = '';
    var q = Q.trim().toLowerCase(), rows = d.rows.filter(function (r) { return (!FY || String(r.fiscal_year) === FY) && (!q || [r.project_id, r.activity_name, r.project_name, r.admin_group, r.owner_name].join(' ').toLowerCase().indexOf(q) >= 0); });
    html += '<div class="p-head"><h2>กิจกรรม ' + d.rows.length + ' รายการ</h2>';
    if (!d.rows.length) html += '</div><p class="muted">ยังไม่มีกิจกรรม นำเข้าได้จากส่วน “นำเข้ากิจกรรม” ด้านล่าง</p>' + (d.sync ? syncLine(d) : '');
    else html += '<input class="search" id="pl-q" type="search" placeholder="ค้นหากิจกรรม โครงการ หรือผู้รับผิดชอบ" aria-label="ค้นหากิจกรรม" value="' + esc(Q) + '"><select id="pl-fy" aria-label="ปีงบประมาณ"><option value="">ทุกปีงบประมาณ</option>' + ys.map(function (y) { return '<option value="' + esc(y) + '"' + (y === FY ? ' selected' : '') + '>ปีงบประมาณ ' + esc(y) + '</option>'; }).join('') + '</select></div>' +
      (d.sync ? syncLine(d) : '') + '<table class="jobs"><thead><tr><th>กิจกรรม</th><th class="num">งบ (บาท)</th><th class="num">ใช้แล้ว</th><th class="num">คงเหลือ</th><th>เดือนที่ซื้อ</th></tr></thead><tbody>' + (rows.length ? rows.slice(0, 500).map(function (r) {
        var left = num(r.budget_amount) - num(r.used);
        return '<tr><td><b>' + (A.link ? A.link('plan', r.project_id, r.activity_name) : esc(r.activity_name)) + '</b><div class="muted small">' + esc([r.project_id, r.project_name, r.admin_group, r.plan_status].filter(function (x) { return x; }).join(' · ')) + '</div>' +
          (r.lines.length ? '<details class="small"><summary>งบย่อย ' + r.lines.length + ' รายการ</summary>' + r.lines.map(function (l) { return '<div>' + esc(l.item) + ' ' + money(l.amount) + (l.note ? ' <span class="muted">' + esc(l.note) + '</span>' : '') + '</div>'; }).join('') + '</details>' : '') +
          '</td><td class="num">' + money(r.budget_amount) + '</td><td class="num">' + money(r.used) + (r.jobs ? '<div class="muted small">' + r.jobs + ' งาน</div>' : '') + '</td><td class="num' + (left < 0 ? ' st-bad' : '') + '">' + money(left) + '</td><td>' + esc(mon(r.buy_month)) + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="muted">ไม่พบกิจกรรม</td></tr>') + '</tbody></table>' +
      '<p class="muted small">ใช้แล้ว = ยอดของงานจัดซื้อที่เลือกกิจกรรมนี้ รวมงานร่าง ไม่รวมงานที่ยกเลิก</p>';
    var ways = !d.canImport ? '' : '<div class="pl-ways">' +
      '<div class="card"><h3>ไฟล์ Excel</h3><p class="muted small">ไฟล์ .xlsx ตามแบบกรอก ลำดับคอลัมน์ไม่จำกัด แต่ชื่อหัวตารางต้องตรงกับแบบ</p><button class="btn" data-a="file"' + (busy ? ' disabled' : '') + '>' + (busy === 'file' ? 'กำลังอ่านไฟล์…' : 'เลือกไฟล์') + '</button><input type="file" id="pl-file" accept=".xlsx" hidden></div>' +
      '<div class="card"><h3>Google Sheet</h3><p class="muted small">' + (d.sheetUrl ? 'อ่านจาก <a target="_blank" href="' + esc(d.sheetUrl) + '">ชีตของแผนงาน</a>' : 'ยังไม่ได้ตั้งลิงก์ชีตของแผนงาน') + '</p>' + (d.sync ? '<label class="pl-auto"><input type="checkbox" data-auto' + (d.sync.auto ? ' checked' : '') + (busy ? ' disabled' : '') + '> ดึงข้อมูลอัตโนมัติทุก 1 ชั่วโมงเมื่อมีอินเทอร์เน็ต</label>' : '') + '<button class="btn" data-a="sheet"' + (busy || !d.sheetUrl ? ' disabled' : '') + '>' + (busy === 'sheet' ? 'กำลังดึง…' : d.sync ? 'ตรวจทีละกิจกรรมก่อนบันทึก' : 'ดึงข้อมูลทันที') + '</button>' +
      (d.canSet ? '<details><summary class="small">ตั้งลิงก์ชีต</summary><p class="muted small">ให้แผนงานแชร์ชีตแบบ "ผู้มีสิทธิ์อ่าน" ให้ ' + esc(d.reader) + ' ก่อน</p><input class="p-in" id="pl-url" placeholder="https://docs.google.com/spreadsheets/d/…" value="' + esc(d.sheetUrl) + '"><button class="btn small" data-a="seturl"' + (busy ? ' disabled' : '') + '>' + (busy === 'seturl' ? 'กำลังทดสอบ…' : 'ทดสอบและบันทึกลิงก์') + '</button></details>' : '') + '</div>' +
      '<div class="card"><h3>ระบบของแผนงาน (API)</h3><p class="muted small">' + (d.sync && d.sync.auto ? 'กิจกรรมใหม่และข้อความที่ส่งมาเข้าทะเบียนเอง ส่วนงบประมาณหรือสถานะที่เปลี่ยนจะรอยืนยัน' : 'ข้อมูลที่ส่งมาจะรออยู่ตรงนี้จนกว่าจะกดรับ') + (d.canSet ? ' สร้างกุญแจได้ในเว็บที่ ตั้งค่า → API' : '') + '</p><button class="btn' + (d.waiting ? ' primary' : '') + '" data-a="inbox"' + (busy || !d.waiting ? ' disabled' : '') + '>' + (busy === 'inbox' ? 'กำลังเปิด…' : d.waiting ? 'ตรวจ ' + d.waiting + ' รายการที่รออยู่' : 'ไม่มีรายการรอตรวจ') + '</button></div></div>';
    if (ways) html += '<details class="pl-in" data-k="in"' + (OPEN['in'] || d.waiting || !d.rows.length ? ' open' : '') + '><summary>นำเข้ากิจกรรม' + (d.waiting ? ' (มี ' + d.waiting + ' รายการรอตรวจ)' : '') + '</summary>' + ways + '</details>';
    if (d.local) { finish(html); return; }
    html += '<details class="pl-in" data-k="out"' + (OPEN.out ? ' open' : '') + '><summary>ส่งข้อมูลกลับแผนงาน</summary><p class="small" style="margin:0 0 8px">งบประมาณ ยอดใช้ คงเหลือ และงานจัดซื้อของแต่ละกิจกรรม เป็น Google Sheet ที่ระบบจัดทำให้' + (d.exportAt ? ' · ปรับปรุงล่าสุด ' + esc(String(d.exportAt).substring(0, 16)) : '') + '</p>' +
      (d.unlinked && d.unlinked.jobs ? '<p class="muted small" style="margin:0 0 8px">มี ' + d.unlinked.jobs + ' งาน รวม ' + money(d.unlinked.amount) + ' บาท ที่ยังไม่ได้เลือกกิจกรรม ยอดนี้จึงไม่รวมอยู่</p>' : '') +
      '<div class="actions">' + (d.canImport ? '<button class="btn" data-a="export"' + (busy ? ' disabled' : '') + '>' + (busy === 'export' ? 'กำลังปรับปรุงชีต…' : d.exportUrl ? 'ปรับปรุงชีตทันที' : 'สร้างชีต') + '</button>' : '') + (d.exportUrl ? '<a class="btn" target="_blank" href="' + esc(d.exportUrl) + '">เปิดชีต</a>' : '') + '</div>' +
      '<p class="muted small" style="margin:8px 0 0">ชีตเป็นส่วนตัวจนกว่าเจ้าของไฟล์จะแชร์เอง ให้แชร์แบบ "ผู้มีสิทธิ์อ่าน"' + (d.canSet ? ' · ระบบของแผนงานดึงทาง API ได้ด้วยกุญแจที่มีสิทธิ์ "งบที่ใช้และงานจัดซื้อรายกิจกรรม"' : '') + '</p></details>';
    if (d.logs.length) html += '<p class="muted small">นำเข้าล่าสุด: ' + d.logs.slice(0, 3).map(function (l) { return esc(String(l.at).substring(0, 16) + ' · ' + l.source + ' · ' + l.rows + ' กิจกรรม'); }).join('<br>') + '</p>';
    finish(html);
  }
  var OPEN = {};
  function finish(html) {
    var a = document.activeElement, keep = a && a.id === 'pl-q' ? a.selectionStart : -1, sc = root().scrollTop, inner = root().querySelector('#pl-preview .pl-scroll'), it = inner ? inner.scrollTop : 0;
    root().innerHTML = html; root().scrollTop = sc;
    inner = root().querySelector('#pl-preview .pl-scroll'); if (inner) inner.scrollTop = it;
    if (keep >= 0 && $('pl-q')) { $('pl-q').focus(); $('pl-q').setSelectionRange(keep, keep); }
  }
  function save() {
    var idx = Object.keys(PICK).filter(function (i) { return PICK[i]; }), rows = idx.map(function (i) { return PV.rows[i]; });
    var o = PV.from === 'api' ? { from: 'api', ids: rows.map(function (r) { return r.inbox_id; }) }
      : { from: PV.from, title: PV.title, records: rows.map(function (r) { return { src: r.src, v: r.v, lines: r.lines || undefined }; }) };
    work('save', run('apiPlanApply', o)).then(function (r) {
      PV = null; PICK = {};
      say('บันทึกแล้ว: ใหม่ ' + r.count['new'] + ' แก้ไข ' + r.count.changed + ' กิจกรรม' + (r.rejected.length ? ' · บันทึกไม่ได้ ' + r.rejected.length + ': ' + r.rejected.map(function (x) { return x.code + ' ' + x.errors[0]; }).join('; ') : '') + (r.gone ? ' · แผนงานส่งฉบับใหม่มาแทน ' + r.gone + ' รายการ ตรวจอีกครั้ง' : ''), !!(r.rejected.length || r.gone));
      if (A.refresh) A.refresh();
      return load();
    }).catch(function () { /* แสดงข้อความแล้ว */ });
  }
  function reject() {
    var ids = Object.keys(PICK).filter(function (i) { return PICK[i]; }).map(function (i) { return PV.rows[i].inbox_id; });
    work('reject', run('apiPlanReject', ids, '')).then(function (r) { PV = null; say('ไม่รับ ' + r.rejected + ' รายการแล้ว แผนงานแก้ไขข้อมูลแล้วส่งใหม่ได้'); return load(); }).catch(function () { /* แสดงข้อความแล้ว */ });
  }
  function bind() {
    var el = root(); if (!el || el.__pl) return; el.__pl = 1;
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]'); if (!b || b.disabled || busy) return;
      var a = b.getAttribute('data-a');
      if (a === 'file') $('pl-file').click();
      else if (a === 'sheet') preview('sheet', run('apiPlanSheet'));
      else if (a === 'sync') sync();
      else if (a === 'yes' || a === 'no') decide([b.getAttribute('data-h')], a === 'yes');
      else if (a === 'yesall') decide(OV.sync.hold.map(function (h) { return h.key; }), true);
      else if (a === 'inbox') preview('inbox', run('apiPlanInbox'));
      else if (a === 'save') save();
      else if (a === 'reject') reject();
      else if (a === 'close') { PV = null; draw(); }
      else if (a === 'export') work('export', run('apiPlanExport')).then(function (r) { say('ปรับปรุงชีตแล้ว: ' + r.activities + ' กิจกรรม ' + r.jobs + ' งาน'); return load(); }).catch(function () { /* แสดงข้อความแล้ว */ });
      else if (a === 'seturl') { var u = $('pl-url').value.trim(); work('seturl', run('apiPlanSetSheet', u)).then(function (r) { OV.sheetUrl = r.url; say(r.url ? 'เปิดชีต “' + r.name + '” ได้ บันทึกลิงก์แล้ว' : 'นำลิงก์ออกแล้ว'); }).catch(function () { /* แสดงข้อความแล้ว */ }); }
    });
    el.addEventListener('change', function (e) {
      if (e.target.id === 'pl-file' && e.target.files[0]) readFile(e.target.files[0]);
      else if (e.target.hasAttribute('data-auto')) work('auto', run('apiPlanAuto', e.target.checked)).then(function (x) { OV.sync = x; draw(); }).catch(function () { /* แสดงข้อความแล้ว */ });
      else if (e.target.id === 'pl-fy') { FY = e.target.value; draw(); }
      else if (e.target.hasAttribute('data-pick')) { PICK[e.target.getAttribute('data-pick')] = e.target.checked; draw(); }
    });
    el.addEventListener('toggle', function (e) { var k = e.target.getAttribute('data-k'); if (k) OPEN[k] = e.target.open; }, true);
    var t; el.addEventListener('input', function (e) { if (e.target.id !== 'pl-q') return; Q = e.target.value; clearTimeout(t); t = setTimeout(draw, 200); });
  }
  window.PlanUI = { show: function () { bind(); return show(); }, find: find, choices: choices, budget: budget, budgetHtml: budgetHtml, docName: docName, mon: mon, money: money };
})();
