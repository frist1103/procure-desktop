/* stat-ui.js — แถบสถานะมุมล่างซ้าย: ตอนนี้โปรแกรมกำลังทำอะไร ใช้เวลาไปเท่าไร · กดเพื่อดูบันทึกย้อนหลังและคัดลอกส่งให้ผู้ดูแล
 * ข้อมูลมาจาก src/main/activity.js (งานจริงของโปรแกรม) และคำสั่งของหน้าจอที่ยังรอผลเกินครึ่งวินาที */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var RUN = {}, WAIT = {}, seq = 0, LAST = null, LOG = [], open = false, timer = null;
  // นานเกินนี้ (วินาที) บอกว่านานกว่าปกติ พร้อมคำแนะนำ
  var SLOW = { word: 30, pdf: 90, save: 5, confirm: 8, backup: 20, push: 60, pull: 60, sync: 30, migrate: 180, handover: 120, ui: 8 };
  var TIP = { word: 'หากเปิดไฟล์ Word ของงานนี้ค้างไว้ ปิดก่อนจะเร็วขึ้น', pdf: 'Word กำลังแปลงไฟล์อยู่ ใช้งานส่วนอื่นต่อได้ หากมีหน้าต่างของ Word ถามค้างอยู่ ให้ตอบหรือปิดก่อน', push: 'ทำงานต่อได้ตามปกติ ข้อมูลอยู่ในเครื่องครบแล้ว', pull: 'ทำงานต่อได้ตามปกติ', save: 'ดิสก์ของเครื่องอาจกำลังทำงานหนัก รออีกสักครู่', confirm: 'กรุณารอจนได้เลขที่ และอย่าปิดโปรแกรม', backup: 'ดิสก์ของเครื่องอาจกำลังทำงานหนัก', migrate: 'กรุณาอย่าปิดโปรแกรมจนกว่าจะเสร็จ' };
  var CALLS = { apiProcGet: 'เปิดข้อมูลงาน', apiProcList: 'อ่านรายการงาน', apiBrandAll: 'อ่านคำขอและฐานราคา', apiPlanOverview: 'อ่านกิจกรรมของแผนงาน', apiPlanFile: 'ตรวจไฟล์กิจกรรม', apiPlanSheet: 'ดึงกิจกรรมจาก Google Sheet', apiPlanApply: 'นำเข้ากิจกรรม', apiProcLog: 'อ่านประวัติของงาน', apiProcSaveVendor: 'บันทึกข้อมูลร้านค้า', apiProcUploadDocs: 'ส่งเอกสารขึ้น Drive', apiProcNextNo: 'ดูเลขถัดไป' };
  var BG = { push: 1, pull: 1, sync: 1 }; // งานเบื้องหลังกับเว็บ: ไม่สำเร็จไม่รบกวนหน้าจอ ดูได้ในบันทึก
  var ST = { ok: 'เสร็จ', bad: 'ไม่สำเร็จ', warn: 'ทำได้บางส่วน', skip: 'ข้าม', cut: 'ค้าง', run: 'กำลังดำเนินการ' };
  function sec(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' วินาที' : Math.floor(s / 60) + ' นาที' + (s % 60 ? ' ' + (s % 60) + ' วินาที' : ''); }
  function p2(n) { return ('0' + n).slice(-2); }
  function clock(iso) { var d = new Date(iso), n = new Date(); return (d.toDateString() === n.toDateString() ? '' : d.getDate() + '/' + (d.getMonth() + 1) + ' ') + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()); }
  function running() {
    var a = Object.keys(RUN).map(function (k) { return RUN[k]; });
    Object.keys(WAIT).forEach(function (k) { var w = WAIT[k]; if (Date.now() - w.t > 500) a.push({ id: 'w' + k, kind: 'ui', title: w.title, detail: '', at: new Date(w.t).toISOString() }); });
    return a.sort(function (x, y) { return (BG[x.kind] ? 1 : 0) - (BG[y.kind] ? 1 : 0) || (x.at < y.at ? 1 : -1); });
  }
  function slow(x) { return Date.now() - new Date(x.at) > (SLOW[x.kind] || 15) * 1000; }
  function plain(x) { var m = String(x.detail || ''); if (/EBUSY|EPERM|EACCES/.test(m)) return 'ไฟล์ถูกเปิดค้างอยู่ในโปรแกรมอื่น'; if (/ENOSPC/.test(m)) return 'พื้นที่ในเครื่องเต็ม'; if (BG[x.kind] && x.state === 'bad' && /เน็ต|อินเทอร์|ติดต่อ|fetch|network|ENOTFOUND|OFFLINE/i.test(m)) return 'ไม่มีอินเทอร์เน็ต จะลองใหม่โดยอัตโนมัติ'; return m; }
  function draw() {
    var a = running(), t = $('stat-t'), b = $('stat'), n = a.length, x = a[0], now = Date.now(), s, cls;
    if (n) { var ms = now - new Date(x.at); s = x.title + (x.detail ? ' · ' + x.detail : '') + (ms > 2500 ? ' · ' + sec(ms) : '') + (slow(x) ? ' · นานกว่าปกติ กดดูรายละเอียด' : '') + (n > 1 ? ' (และอีก ' + (n - 1) + ' รายการ)' : ''); cls = slow(x) ? 'slow' : 'run'; }
    else if (LAST && LAST.state === 'bad' && !BG[LAST.kind] && now - LAST.end < 10 * 60000) { s = 'ไม่สำเร็จ: ' + LAST.title + ' กดดูรายละเอียด'; cls = 'bad'; }
    else if (LAST && !BG[LAST.kind] && LAST.state !== 'bad' && now - LAST.end < 8000) { s = 'เสร็จแล้ว: ' + LAST.title + (LAST.detail ? ' · ' + LAST.detail : ''); cls = 'ok'; }
    else { s = 'พร้อมทำงาน'; cls = ''; }
    if (t.textContent !== s) t.textContent = s; b.className = 'stat ' + cls;
    if (open) drawLog();
    clearTimeout(timer); if (n || cls || open) timer = setTimeout(draw, 1000);
  }
  var soon = null; function later() { if (!soon) soon = setTimeout(function () { soon = null; draw(); }, 60); }
  function rowHtml(x) {
    var on = x.state === 'run', ms = on ? Date.now() - new Date(x.at) : x.ms, sl = on && slow(x);
    return '<div class="lg ' + esc(x.state) + (sl ? ' slow' : '') + '"><time>' + clock(x.at) + '</time><div><b>' + esc(x.title) + '</b>' + (x.n > 1 ? ' <span class="muted">' + x.n + ' ครั้ง ตั้งแต่ ' + clock(x.since || x.at) + '</span>' : '') + (plain(x) ? '<div class="muted small">' + esc(plain(x)) + '</div>' : '') + (sl ? '<div class="small st-warn">นานกว่าปกติ ' + esc(TIP[x.kind] || '') + '</div>' : '') + '</div><span class="s">' + ST[x.state] + (ms > 1000 ? '<small>' + sec(ms) + '</small>' : '') + '</span></div>';
  }
  function drawLog() {
    var box = $('stat-list'); if (!box) return;
    var a = running(), done = LOG.filter(function (x) { return x.state !== 'run'; }).slice(-150).reverse();
    var h = '<h4>กำลังทำ</h4>' + (a.length ? a.map(function (x) { return rowHtml(Object.assign({}, x, { state: 'run' })); }).join('') : '<p class="muted small">ขณะนี้ไม่มีงานที่ค้างอยู่</p>') + '<h4>รายการที่ผ่านมา</h4>' + (done.length ? done.map(rowHtml).join('') : '<p class="muted small">ยังไม่มีรายการ</p>');
    if (box.__h !== h) { var top = box.scrollTop; box.__h = h; box.innerHTML = h; box.scrollTop = top; }
  }
  function show() {
    open = true; var el = $('stat-log'); el.hidden = false; window.FX.enter(el); $('stat-b').setAttribute('aria-expanded', 'true');
    el.innerHTML = '<div class="lh"><h3>บันทึกการทำงานของโปรแกรม</h3><button type="button" class="sbtn" id="stat-copy">คัดลอกบันทึก</button><button type="button" class="sbtn" id="stat-x">ปิด</button></div><div id="stat-list" class="ll"></div>';
    $('stat-x').onclick = close; $('stat-copy').onclick = copy;
    window.api.activityList().then(function (r) { if (r.ok) { LOG = r.data; draw(); } }); draw(); $('stat-x').focus();
  }
  function close() { if (!open) return; open = false; $('stat-log').hidden = true; $('stat-b').setAttribute('aria-expanded', 'false'); }
  /** ข้อความธรรมดาสำหรับส่งให้ผู้ดูแล: รุ่นโปรแกรม เครื่อง แรมที่เหลือ และรายการล่าสุด */
  function copy() {
    var b = $('stat-copy');
    Promise.all([window.api.sysInfo(), window.api.activityList()]).then(function (r) {
      var i = r[0].data || {}, now = Date.now(), L = (r[1].data || []).slice(-150).reverse();
      var text = ['บันทึกการทำงาน โปรแกรมจัดซื้อพัสดุ รุ่น ' + i.version, 'คัดลอกเมื่อ ' + new Date().toLocaleString('th-TH'), i.os + ' · ' + i.cpu + ' · หน่วยความจำ ' + i.ramAll + ' GB ว่าง ' + i.ramFree + ' GB', ''].concat(L.map(function (x) { return [clock(x.at), ST[x.state], sec(x.state === 'run' ? now - new Date(x.at) : x.ms), x.title + (x.n > 1 ? ' (' + x.n + ' ครั้ง)' : ''), x.detail].filter(Boolean).join(' | '); })).join('\n');
      return navigator.clipboard.writeText(text).catch(function () { var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); });
    }).then(function () { b.textContent = 'คัดลอกแล้ว'; setTimeout(function () { b.textContent = 'คัดลอกบันทึก'; }, 2000); });
  }
  window.api.onActivity(function (x) {
    if (x.state === 'run') RUN[x.id] = x; else { delete RUN[x.id]; if (x.state !== 'gone' && x.state !== 'skip') { if (!(BG[x.kind] && LAST && Date.now() - LAST.end < 8000)) LAST = Object.assign({ end: Date.now() }, x); } }
    LOG = LOG.filter(function (y) { return y.id !== x.id; }); if (x.state !== 'gone') LOG.push(x); if (LOG.length > 300) LOG.shift();
    later();
  });
  $('stat-b').onclick = function () { if (open) close(); else show(); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) { close(); $('stat-b').focus(); } });
  document.addEventListener('mousedown', function (e) { if (open && !e.target.closest('#stat-log') && !e.target.closest('#stat')) close(); });
  window.StatUI = { close: close,
    /** คำสั่งของหน้าจอที่รอผล: คืนฟังก์ชันเรียกเมื่อเสร็จ */
    call: function (name) { var t = CALLS[name]; if (!t) return null; var k = ++seq; WAIT[k] = { t: Date.now(), title: t }; var tm = setTimeout(draw, 520); return function () { clearTimeout(tm); delete WAIT[k]; later(); }; } };
})();
