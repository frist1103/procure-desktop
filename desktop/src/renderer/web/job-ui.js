/* job-ui.js — หน้างานจัดซื้อแบบ "ทำทีละเรื่อง" (โปรแกรมเท่านั้น)
 * ใช้กฎ ช่องกรอก และคำสั่งชุดเดียวกัน ต่างที่การจัดหน้า
 *   หน้าแรก = รายการงานพร้อมขั้นตอนต่อไป · สร้างงาน = ค้นพัสดุทางซ้าย ใบรายการทางขวา · แฟ้มงาน = ขั้นซ้าย เรื่องที่ต้องกรอกกลาง เอกสารของขั้นขวา */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, run = A.run, toast = A.toast, FX = window.FX;
  var META = null, LIST = null, LISTFY = '', QUERY = '';
  var E = null;        // งานที่เปิดอยู่ (หรืองานใหม่ที่กำลังเริ่ม)
  var DRAFT = null;    // งานใหม่ที่เริ่มค้างไว้ กลับมาทำต่อได้
  var VIEW = 'home';   // home | new | job
  var TOUCH = {};      // งาน → ขั้นที่แก้ข้อมูลหลังทำเอกสาร (เอกสารเก่ากว่าข้อมูล)
  var POS = {};        // งาน → ขั้นและเรื่องที่เปิดค้างไว้ในรอบนี้
  /** คำสั่งที่เครื่องนี้ยังทำไม่ได้ (App.caps.x === false) → ซ่อนปุ่ม ไม่ให้กดแล้วเจอข้อผิดพลาด */
  function can(x) { return !(A.caps && A.caps[x] === false) && !(/^add/.test(x) && A.S.readOnly); }

  // ================================================================ เครื่องมือ
  var MONS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var MONF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var DOW = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  function ref(t) { return A.rowsOf(A.S.ref[t]); }
  function cfg() { return A.S.ref.config || {}; }
  function canWrite() { return !locked() && (A.has('officer') || A.has('head') || A.has('admin')); }
  /** เครื่องนี้ส่งต่อเครื่องหลักไปแล้วหรือกำลังส่งต่อ: ไม่บันทึก ไม่ออกเลข */
  function locked() { return !!A.S.readOnly; }
  function nz(v) { return !(v === null || v === undefined || String(v).trim() === ''); }
  function num(v) { var n = Number(String(v === undefined || v === null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; }
  function r2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
  function money(n) { var x = r2(n).toFixed(2).split('.'); return x[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + x[1]; }
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function parseIso(s) { var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function addDays(s, n) { var d = parseIso(s); if (!d) return ''; d.setDate(d.getDate() + Number(n)); return iso(d); }
  function thDate(s, withDow) {
    var d = parseIso(s); if (!d) return '';
    return (withDow ? 'วัน' + DOW[d.getDay()] + 'ที่ ' : '') + d.getDate() + ' ' + MONF[d.getMonth()] + ' ' + (d.getFullYear() + 543);
  }
  /** '2026-12-24 10:50:12' → '24 ธ.ค. 69 10:50' (ทั้งวันนี้ → 'วันนี้ 10:50') */
  function thWhen(s, full) {
    var m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/), d = m && parseIso(m[1]); if (!d) return '';
    var t = m[2] ? ' ' + m[2] : '';
    if (!full && iso(d) === iso(new Date())) return 'วันนี้' + t;
    if (!full && iso(d) === addDays(iso(new Date()), -1)) return 'เมื่อวาน' + t;
    return d.getDate() + ' ' + MONS[d.getMonth()] + ' ' + String(d.getFullYear() + 543).slice(-2) + t;
  }
  function fyOf(s) { var d = parseIso(s); return d ? d.getFullYear() + 543 + (d.getMonth() >= 9 ? 1 : 0) : ''; }
  function quarterOf(s) { var d = parseIso(s); if (!d) return ''; var m = d.getMonth() + 1; return m >= 10 ? 1 : (m <= 3 ? 2 : (m <= 6 ? 3 : 4)); }
  var TN = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'], TP = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  function grp(n, hi) {
    var s = String(n), o = '';
    for (var i = 0; i < s.length; i++) {
      var d = +s.charAt(i), p = s.length - i - 1;
      if (!d) continue;
      if (p === 1 && d === 1) o += 'สิบ'; else if (p === 1 && d === 2) o += 'ยี่สิบ';
      else if (p === 0 && d === 1 && (s.length > 1 || hi)) o += 'เอ็ด'; else o += TN[d] + TP[p];
    }
    return o;
  }
  function readNum(n) { n = Math.floor(n); if (!n) return 'ศูนย์'; var mi = Math.floor(n / 1e6), r = n % 1e6; return (mi ? readNum(mi) + 'ล้าน' : '') + (r ? grp(r, mi > 0) : ''); }
  function bahtText(a) {
    var v = r2(a); if (!v) return 'ศูนย์บาทถ้วน';
    var b = Math.floor(v), s = Math.round((v - b) * 100);
    return (b ? readNum(b) + 'บาท' : '') + (s ? readNum(s) + 'สตางค์' : 'ถ้วน');
  }
  function stChip(st) { return '<span class="st st-' + esc(st) + '">' + esc((META && META.status[st]) || st) + '</span>'; }
  /** งานร่างของเครื่องที่ไม่ใช่เครื่องหลัก: อยู่ขั้นใดของการส่งไปเครื่องหลัก */
  function isDraft() { return !!(E && !E.isNew && E.draft); }
  function draftText(d, long) {
    var m = A.S.mainName || 'เครื่องหลัก'; if (!d) return '';
    if (d.error) return 'ส่งไม่ได้: ' + d.error;
    if (d.state === 'returned') return 'เครื่องหลักส่งกลับมาให้แก้' + (d.reply ? ': ' + d.reply : '');
    if (d.state === 'taken') return d.lost ? m + ' รับงานนี้ไปก่อนการแก้ไขครั้งล่าสุด ตรวจกับงานที่เครื่องหลัก' : 'เครื่องหลักรับงานแล้ว';
    if (d.state === 'sent') return long ? 'ส่งแล้ว ' + m + ' จะรับไปออกเลขและจัดทำเอกสาร' : 'ส่งแล้ว รอเครื่องหลักรับ';
    return long ? 'บันทึกในเครื่องนี้แล้ว จะส่งถึง ' + m + ' เองเมื่อมีอินเทอร์เน็ต' : 'รอส่งเมื่อมีอินเทอร์เน็ต';
  }
  function draftChip(d) { return d ? '<span class="dft' + (d.error || d.state === 'returned' || d.lost ? ' bad' : '') + '">งานร่าง</span>' + esc(draftText(d)) : ''; }
  function docNo(p) { return p.proc_no ? p.proc_no + '/' + p.fiscal_year : ''; }
  function personName(id) { var p = ref('personnel').filter(function (x) { return x.person_id === id; })[0]; return p ? p.full_name : ''; }
  function shortDept(n) { return String(n || '').replace(/^กลุ่มบริหารงาน|^กลุ่มสาระการเรียนรู้/, '').trim(); }
  function personPos(id) { var p = ref('personnel').filter(function (x) { return x.person_id === id; })[0]; return p ? (p.position_title || p.staff_type || '') : ''; }

  // ---------- กล่องโต้ตอบ (แทน alert/confirm ของเบราว์เซอร์) ----------
  function modal(o) {
    return new Promise(function (resolve) {
      var bg = document.createElement('div');
      bg.className = 'modal-bg';
      bg.innerHTML = '<div class="modal' + (o.wide ? ' wide' : '') + '" role="dialog" aria-modal="true"><h3>' + esc(o.title) + '</h3><div class="body">' + (o.html || '') +
        '</div><div class="merr" role="alert" hidden></div><div class="btns">' + (o.buttons || [{ label: 'ตกลง', value: true, cls: 'primary' }]).map(function (b, i) {
          return '<button class="btn ' + (b.cls || '') + '" data-i="' + i + '">' + esc(b.label) + '</button>';
        }).join('') + '</div></div>';
      document.body.appendChild(bg);
      FX.pop(bg.firstChild);
      var working = false;
      var close = function (v) { document.removeEventListener('keydown', key); bg.querySelectorAll('[id]').forEach(function (x) { x.removeAttribute('id'); }); FX.leave(bg); resolve(v); };
      var key = function (e) { if (e.key === 'Escape' && !working) close(null); };
      document.addEventListener('keydown', key);
      var btns = function (on) { Array.prototype.forEach.call(bg.querySelectorAll('.btns button'), function (x) { x.disabled = !on; }); };
      bg.addEventListener('click', function (e) {
        if (working) return;
        // กล่องที่มีช่องกรอก: คลิกนอกกล่องไม่ปิด (กันข้อมูลที่พิมพ์หาย)
        if (e.target === bg) { if (!o.collect) close(null); return; }
        var b = e.target.closest('.btns button'); if (!b) return;
        var def = (o.buttons || [{ value: true }])[Number(b.getAttribute('data-i'))];
        var val = def.value;
        if (o.collect && val) {
          modalErr(bg, '');
          var c = o.collect(bg);
          if (c && typeof c.then === 'function') {
            // บันทึกแบบรอผล: กล่องเปิดค้างจนบันทึกสำเร็จ ถ้าไม่สำเร็จแสดงข้อความในกล่อง ข้อมูลไม่หาย
            working = true; btns(false); b.setAttribute('data-label', b.textContent); b.textContent = 'กำลังบันทึก…';
            c.then(function (r) {
              working = false; btns(true); b.textContent = b.getAttribute('data-label');
              if (r !== false) close(r === undefined ? val : r);
            }, function (err) {
              working = false; btns(true); b.textContent = b.getAttribute('data-label');
              modalErr(bg, err && err.message ? err.message : String(err));
            });
            return;
          }
          if (c === false) return;
          val = c === undefined ? val : c;
        }
        close(val);
      });
      if (o.onOpen) o.onOpen(bg);
      var f = bg.querySelector('input,textarea,select,.btns .primary'); if (f) f.focus();
    });
  }
  /** ข้อความผิดพลาดในกล่องโต้ตอบ (ว่าง = ซ่อน) */
  function modalErr(bg, msg) {
    var el = bg.querySelector('.merr'); if (!el) return;
    el.textContent = msg || ''; el.hidden = !msg;
    if (msg) el.scrollIntoView({ block: 'nearest' });
  }

  // ---------- ช่องค้นหา (พิมพ์แล้วเลือก) ----------
  var QUIET = false;
  function combo(input, o) {
    var wrap = input.parentNode;
    if (!wrap.classList.contains('combo')) { var w = document.createElement('div'); w.className = 'combo'; input.parentNode.insertBefore(w, input); w.appendChild(input); wrap = w; }
    var list = null, hits = [], cur = -1;
    function hide() { if (list) { list.remove(); list = null; } cur = -1; }
    function show() {
      var q = input.value.trim().toLowerCase();
      var words = q.split(/\s+/).filter(String);
      // จัดลำดับ: ชื่อที่ขึ้นต้นด้วยคำค้นมาก่อน แล้วตามตำแหน่งที่พบ
      hits = o.source().map(function (it) {
        var name = o.text(it).toLowerCase();
        var hay = (name + ' ' + (o.sub ? o.sub(it) : '') + ' ' + (o.extra ? o.extra(it) : '')).toLowerCase();
        if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return null;
        var p = words.length ? name.indexOf(words[0]) : 0;
        return { it: it, s: p < 0 ? 999 : p };
      }).filter(Boolean).sort(function (a, b) { return a.s - b.s; }).slice(0, 8).map(function (x) { return x.it; });
      if (!hits.length && o.hideEmpty) { hide(); return; }
      if (!list) { list = document.createElement('div'); list.className = 'combo-list'; wrap.appendChild(list); }
      list.innerHTML = hits.length ? hits.map(function (it, i) {
        return '<div data-i="' + i + '"' + (i === cur ? ' class="on"' : '') + '>' + esc(o.text(it)) + (o.sub ? '<small>' + esc(o.sub(it)) + '</small>' : '') + '</div>';
      }).join('') : '<div class="none">' + esc(o.empty || 'ไม่พบ ใช้ข้อความที่พิมพ์ได้') + '</div>';
    }
    function pick(i) { var it = hits[i]; if (!it) return; hide(); o.onPick(it); }
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('focus', function () { if (!QUIET && !input.readOnly && !input.disabled) show(); });
    input.addEventListener('mousedown', function () { if (document.activeElement === input && !input.readOnly && !input.disabled) show(); });
    input.addEventListener('input', function () { cur = -1; show(); });
    input.addEventListener('blur', function () { setTimeout(hide, 150); });
    input.addEventListener('keydown', function (e) {
      if (!list) return;
      if (e.key === 'ArrowDown') { cur = Math.min(cur + 1, hits.length - 1); show(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { cur = Math.max(cur - 1, 0); show(); e.preventDefault(); }
      else if (e.key === 'Enter' && cur >= 0) { pick(cur); e.preventDefault(); }
      else if (e.key === 'Escape') hide();
    });
    wrap.addEventListener('mousedown', function (e) { var d = e.target.closest('.combo-list [data-i]'); if (d) { e.preventDefault(); pick(Number(d.getAttribute('data-i'))); } });
  }

  // ================================================================ หน้าแรก: งานที่ต้องทำต่อ
  function ensureMeta() {
    if (META && (!A.S.appVersion || META.version === A.S.appVersion)) return Promise.resolve(META);
    return run('apiProcMeta').then(function (m) { if (m) META = m; return META; });
  }
  function frame() {
    var root = $('page-proc');
    if (!$('proc-list')) root.innerHTML = '<div id="proc-list" class="pg"></div><div id="proc-new" class="pg" hidden></div><div id="proc-ed" hidden></div>';
  }
  /** หน้าใหม่เลื่อนเข้าจากทางที่ไป: ขยับเฉพาะส่วนกลาง ไม่ขยับทั้งจอหรือตารางยาว (กินแรม) · กลับหน้ารายการ แถวของงานที่เพิ่งออกมาสว่างขึ้นครู่หนึ่ง */
  var LEFT = '';
  function enterPage(v) {
    if (v === 'job') LEFT = E.data.proc.proc_id;
    setTimeout(function () {
      if (v !== 'home') return FX.enter(v === 'job' ? $('ed-mid') : $('nw-r'), 'right');
      FX.enter(document.querySelector('#proc-list .p-head'), 'left'); if (LEFT) FX.glow(document.querySelector('#proc-list tr[data-id="' + LEFT + '"]')); LEFT = '';
    }, 0);
  }
  function go(v) {
    var was = VIEW, el = $({ home: 'proc-list', 'new': 'proc-new', job: 'proc-ed' }[v]), show1 = el.hidden; VIEW = v;
    $('proc-list').hidden = v !== 'home'; $('proc-new').hidden = v !== 'new'; $('proc-ed').hidden = v !== 'job';
    if (show1 && was !== v) enterPage(v); A.crumb();
  }
  /** เปิดหน้านี้จากเมนู: อยู่ตรงไหนกลับมาที่เดิม รายการอัปเดตเบื้องหลัง */
  function show() {
    frame(); go(VIEW);
    LISTFY = LISTFY || String(cfg().fiscal_year_current || '');
    if (!HIST) loadHist();
    return refreshList();
  }
  /** กลับหน้าแรก: ส่งบันทึกที่ค้างก่อน ไม่ต้องรอผล */
  function home() {
    if (VIEW !== 'home' && A.mark) A.mark();
    if (VIEW === 'new') DRAFT = E;
    if (VIEW === 'job') { keepPos(); flush(E); }
    E = null; $('proc-new').innerHTML = ''; $('proc-ed').innerHTML = '';
    frame(); go('home'); if (LIST && META) renderList();
    return refreshList();
  }
  /** จำว่าแต่ละขั้นเปิดเรื่องไหน เลื่อนไว้ตรงไหน */
  /** แฟ้มงานเปิดแบบฟอร์มของขั้นอยู่ (ไม่ใช่ เอกสารทั้งหมด แฟ้มแนบ หรือบันทึก) */
  function isForm() { return !E.tab || E.tab === 'form'; }
  function stepPos() { if (E && !E.isNew && $('ed-mid') && isForm()) (E.at = E.at || {})[E.step] = { open: E.open, top: $('ed-mid').scrollTop }; }
  function keepPos() { if (E && !E.isNew) { var b = $('ed-mid'); stepPos(); POS[E.data.proc.proc_id] = { step: E.step, open: E.open, top: b ? b.scrollTop : 0, st: E.data.proc.status }; } }
  var listBusy = null, listSig = '';
  function refreshList() {
    if (listBusy) return listBusy;
    listBusy = ensureMeta().then(function () { return run('apiProcList', '', {}); }).then(function (d) {
      LIST = d; return loadInfo(d.rows.filter(active));
    }).then(function () {
      listBusy = null;
      var s = JSON.stringify([LIST.rows, INFO]);
      if (s !== listSig || !$('proc-list').innerHTML) { listSig = s; renderList(); }
      lazyInfo();
    }).catch(function (e) {
      listBusy = null;
      if (!LIST) $('proc-list').innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; else toast(e.message, true);
    });
    return listBusy;
  }
  function active(r) { return r.status !== 'issued' && r.status !== 'void'; }
  // สิ่งที่ต้องทำต่อของแต่ละงาน: คิดจากข้อมูลเต็มของงาน (อ่านจากเครื่อง) จำไว้จนกว่างานจะถูกแก้
  var INFO = {};
  function loadInfo(rows) {
    return Promise.all(rows.map(function (r) {
      var o = INFO[r.proc_id]; if (o && o.at === r.updated_at && o.st === r.status) return null;
      return run('apiProcGet', r.proc_id, { log: false }).then(function (d) { INFO[r.proc_id] = info({ data: fromServer(d), docs: d.docs || {} }, r.updated_at); }).catch(function () { /* งานนี้อ่านไม่ได้ แสดงแบบย่อ */ });
    }));
  }
  function info(J, at) {
    var P = J.data.proc, st = curStep(J), m = P.status === 'issued' || P.status === 'void' ? [] : missTopics(st, J), all = PROC_ALL_FORMS();
    var lackDocs = META.steps.filter(function (s) { return stepDone(s.step, J); }).reduce(function (n, s) { return n + s.forms.filter(function (f) { return !J.docs[f]; }).length; }, 0);
    return { at: at, st: P.status, step: st, left: m.length, todo: m.length ? m[0].todo : '', docs: all.filter(function (f) { return J.docs[f]; }).length, lack: lackDocs, due: P.status === 'ordered' && P.po_date && nz(P.delivery_days) ? addDays(P.po_date, num(P.delivery_days)) : '' };
  }
  /** จำนวนเอกสารของงานที่เสร็จแล้ว: อ่านทีหลังทีละชุด ไม่ให้หน้าแรกต้องรอ */
  function lazyInfo() {
    var rest = doneRows().slice(0, SHOWN).filter(function (r) { return r.status === 'issued' && !INFO[r.proc_id]; }).slice(0, 10);
    if (!rest.length) return;
    loadInfo(rest).then(function () { if (rest.some(function (r) { return INFO[r.proc_id]; })) { if (VIEW === 'home') renderList(); setTimeout(lazyInfo, 60); } });
  }
  function patchList(J) {
    if (!LIST) return;
    var P = J.data.proc, v = J.data.vendor;
    var row = { proc_id: P.proc_id, fiscal_year: P.fiscal_year, proc_no: P.proc_no, status: P.status, subject: P.subject,
      vendor: v ? v.vendor_name + (v.branch ? ' สาขา ' + v.branch : '') : '', vendor_id: P.vendor_id || '', total_amount: P.total_amount, request_date: P.request_date,
      tor_memo_date: P.tor_memo_date, updated_at: P.updated_at, updated_by: P.updated_by, folder_id: P.folder_id,
      project_id: P.project_id, activity_name: P.activity_name, budget_amount: P.budget_amount, created_at: P.created_at, project_name: P.project_name,
      draft: J.draft || undefined, items_text: J.data.items.map(function (i) { return i.description; }).filter(nz).join(' ') };
    LIST.rows = LIST.rows.filter(function (r) { return r.proc_id !== row.proc_id; });
    LIST.rows.unshift(row);
    INFO[P.proc_id] = info(J, P.updated_at);
    if (VIEW === 'home') renderList();
  }
  var SHOWN = 30;
  function hit(r) {
    var q = QUERY.trim().toLowerCase().split(/\s+/).filter(String); if (!q.length) return true;
    var s = [r.subject, r.vendor, docNo(r), r.activity_name, r.project_name, r.items_text, META.status[r.status], r.proc_id].join(' ').toLowerCase();
    return q.every(function (w) { return s.indexOf(w) >= 0; });
  }
  function doneRows() { return !LIST ? [] : LIST.rows.filter(function (r) { return !active(r) && hit(r) && (QUERY.trim() || !LISTFY || String(r.fiscal_year) === LISTFY); }); }
  function rowHtml(r) {
    var o = INFO[r.proc_id] || {}, idx = META.statusOrder.indexOf(r.status), act = active(r), st = act ? (o.step || Math.min(5, idx + 2)) : 5;
    var where = r.status === 'void' ? 'ยกเลิก' : !act ? 'เบิกแล้ว' + (o.lack && !A.S.draftMode ? ' · <b class="lack">เอกสารขาด ' + o.lack + ' แบบ</b>' : '')
      : 'ขั้น' + esc(stepDef(st).name) + (o.due ? ' · ครบกำหนดส่งมอบ ' + thDate(o.due) : o.left > 1 ? ' · เหลือ ' + o.left + ' เรื่อง' : '');
    var btn = r.status === 'void' ? 'เปิดดู' : !act ? (o.lack ? 'จัดทำเอกสารที่ขาด' : 'เปิดเอกสาร') : o.left ? o.todo : st === 1 || st === 2 ? 'จัดทำเอกสาร' + stepDef(st).name : st === 3 ? 'ออกใบสั่งซื้อ' : st === 4 ? 'บันทึกการตรวจรับ' : 'บันทึกการเบิก';
    if (A.S.draftMode && r.status !== 'void') btn = r.draft && r.draft.state !== 'taken' ? (o.left ? o.todo : 'เปิดงานร่าง') : 'เปิดดู';
    var tm = function (v, l) { return '<td class="tm" title="' + l + ' ' + esc(thWhen(v, true)) + '">' + esc(thWhen(v)) + '</td>'; };
    return '<tr class="p-card" data-id="' + esc(r.proc_id) + '"><td><button type="button" class="nm">' + esc(r.subject || 'งานที่ยังไม่มีชื่อ') + '</button><div class="muted small">' +
      (r.draft ? draftChip(r.draft) : docNo(r) ? 'เลขที่ ' + esc(docNo(r)) : 'ยังไม่มีเลขที่') + (r.vendor ? ' · ' + A.link('vendor', r.vendor_id, r.vendor) : '') + '</div></td><td class="num">' + (num(r.total_amount) ? money(r.total_amount) : '') + '</td>' +
      '<td class="st5"><span class="bars" aria-hidden="true">' + [1, 2, 3, 4, 5].map(function (i) { return '<i class="' + (r.status === 'void' ? '' : !act || i < st ? 'd' : i === st ? 'c' : '') + '"></i>'; }).join('') + '</span><div class="small muted">' + where + '</div></td>' +
      tm(r.updated_at, 'แก้ไขล่าสุด') + tm(r.created_at, 'สร้างเมื่อ') + '<td class="end"><button type="button" class="btn small" data-do="' + (!act && r.status !== 'void' ? 'docs' : '') + '">' + esc(btn) + '</button></td></tr>';
  }
  /** กดหัวตารางเพื่อเรียง กดซ้ำเพื่อกลับด้าน ใช้กับทั้งสองตาราง */
  var SORT = { k: 'updated_at', up: false };
  var SORTS = { subject: function (r) { return String(r.subject || '').replace(/^⏳ /, ''); }, total_amount: function (r) { return num(r.total_amount); }, step: function (r) { var o = INFO[r.proc_id] || {}; return r.status === 'void' ? 9 : !active(r) ? 6 : o.step || META.statusOrder.indexOf(r.status) + 2; }, updated_at: function (r) { return String(r.updated_at || ''); }, created_at: function (r) { return String(r.created_at || ''); } };
  function sorted(rows) {
    var f = SORTS[SORT.k], d = SORT.up ? 1 : -1;
    return rows.map(function (r, i) { return { r: r, v: f(r), i: i }; }).sort(function (a, b) { var c = typeof a.v === 'number' ? a.v - b.v : a.v.localeCompare(b.v, 'th'); return c ? c * d : a.i - b.i; }).map(function (x) { return x.r; });
  }
  function th(k, l, c) { var on = SORT.k === k; return '<th class="' + (c || '') + '" aria-sort="' + (on ? (SORT.up ? 'ascending' : 'descending') : 'none') + '"><button type="button" class="srt" data-sort="' + k + '">' + l + '<i aria-hidden="true">' + (on ? (SORT.up ? '▲' : '▼') : '') + '</i></button></th>'; }
  function tableHtml(rows) { return '<table class="jobs"><thead><tr>' + th('subject', 'งาน') + th('total_amount', 'ยอดเงิน (บาท)', 'num') + th('step', 'ความคืบหน้า', 'st5') + th('updated_at', 'แก้ไขล่าสุด', 'tm') + th('created_at', 'สร้างเมื่อ', 'tm') + '<th class="end">ขั้นตอนต่อไป</th></tr></thead><tbody>' + rows.map(rowHtml).join('') + '</tbody></table>'; }
  function renderList() {
    var root = $('proc-list'); if (!root || !LIST || !META) return;
    var run0 = LIST.rows.filter(active).filter(hit), done = doneRows(), fys = {}; LIST.rows.forEach(function (r) { if (r.fiscal_year) fys[r.fiscal_year] = 1; }); if (LISTFY) fys[LISTFY] = 1;
    // เรียงตามหัวตารางที่กด (ปกติ แก้ล่าสุดก่อน) · ยกเลิกแล้วอยู่ท้าย
    run0 = sorted(run0); done = sorted(done).sort(function (a, b) { return (a.status === 'void') - (b.status === 'void'); });
    var q = QUERY.trim();
    var html = '<div class="pg-in"><div class="p-head"><h2>' + (q ? 'ผลการค้นหา' : run0.length ? 'งานที่กำลังดำเนินการ ' + run0.length + ' งาน' : 'ไม่มีงานค้าง') + '</h2>' +
      '<input class="search" id="p-q" type="search" placeholder="ค้นหาชื่องาน พัสดุ ร้านค้า หรือเลขที่" aria-label="ค้นหางาน" value="' + esc(QUERY) + '">' +
      (LIST.canCreate && canWrite() ? '<button type="button" class="btn primary" id="p-new">' + (DRAFT ? 'กลับไปยังรายการที่จัดค้างไว้' : 'สร้างงานจัดซื้อ') + '</button>' : '') + '</div>';
    html += run0.length ? tableHtml(run0) : q ? (done.length ? '' : '<p class="muted">ไม่พบงานที่ตรงกับคำค้น</p>') : '<p class="muted">' + (LIST.canCreate ? 'กด “สร้างงานจัดซื้อ” เพื่อจัดรายการพัสดุที่ขอซื้อ' : 'ไม่มีงานที่กำลังดำเนินการ') + '</p>';
    if (done.length || !q) html += '<div class="p-sub"><h3>งานที่เสร็จสิ้นแล้ว</h3>' + (q ? '' : '<select id="p-fy" aria-label="ปีงบประมาณ">' + Object.keys(fys).sort().reverse().map(function (y) { return '<option value="' + esc(y) + '"' + (y === LISTFY ? ' selected' : '') + '>ปีงบประมาณ ' + esc(y) + '</option>'; }).join('') + '</select>') + '</div>' +
      (done.length ? tableHtml(done.slice(0, SHOWN)) + (done.length > SHOWN ? '<button type="button" class="btn" id="p-more">แสดงเพิ่มอีก ' + (done.length - SHOWN) + ' งาน</button>' : '') : '<p class="muted">ยังไม่มีงานที่เสร็จสิ้นในปีนี้</p>');
    html += '</div>';
    var a = document.activeElement, sel = a && a.id === 'p-q' ? a.selectionStart : -1, top0 = root.scrollTop, fid = a && a.closest && a.closest('#proc-list tr') ? a.closest('tr').getAttribute('data-id') : '';
    root.innerHTML = html; root.scrollTop = top0;
    if (sel >= 0) { $('p-q').focus(); $('p-q').setSelectionRange(sel, sel); }
    else if (fid) { var fb = root.querySelector('tr[data-id="' + fid + '"] .nm'); if (fb) fb.focus({ preventScroll: true }); }
    var qt; $('p-q').oninput = function () { QUERY = this.value; clearTimeout(qt); qt = setTimeout(function () { SHOWN = 30; renderList(); lazyInfo(); }, 120); };
    if ($('p-fy')) $('p-fy').onchange = function () { LISTFY = this.value; SHOWN = 30; renderList(); lazyInfo(); };
    if ($('p-more')) $('p-more').onclick = function () { SHOWN += 50; renderList(); lazyInfo(); };
    if ($('p-new')) $('p-new').onclick = function () { newJob(); };
    root.onclick = function (e) { var so = e.target.closest('[data-sort]'); if (so) { var k = so.getAttribute('data-sort'); SORT = { k: k, up: SORT.k === k ? !SORT.up : k === 'subject' || k === 'step' }; renderList(); var nb = root.querySelector('[data-sort="' + k + '"]'); if (nb) nb.focus({ preventScroll: true }); return; } var tr = e.target.closest('tr[data-id]'); if (!tr) return; var b = e.target.closest('[data-do]'); openJob(tr.getAttribute('data-id'), b ? { todo: true, docs: b.getAttribute('data-do') === 'docs' } : {}); };
  }

  // ================================================================ งาน: โหลด/สร้าง/แปลงข้อมูล
  /** กรรมการ: ปกติ 3 คน เพิ่มลดได้ (คนเดียว หรือ 3 คนขึ้นไป) — กติกาเดียวกับ committeeRole ใน DocContext */
  var CMTE_MAX = 15;
  function cmteRole(kind, i, n) {
    if (n === 1) return kind === 'TOR' ? 'ผู้กำหนด TOR' : 'ผู้ตรวจรับพัสดุ';
    return i === 0 ? 'ประธานกรรมการ' : (i === n - 1 ? 'กรรมการและเลขานุการ' : 'กรรมการ');
  }
  /** แถวกรรมการจากฐานข้อมูล → ที่นั่ง (ว่าง = '') */
  function cmteSeats(rows, kind) {
    var a = [], last = '';
    (rows || []).forEach(function (c) { var s = num(c.seq); if (c.kind !== kind || !c.person_id || s < 1) return; if (s >= a.length) last = String(c.role_label || ''); while (a.length < s) a.push(''); a[s - 1] = c.person_id; });
    if (a.length === 1 && /^ผู้/.test(last)) return a;
    if (a.length > 3 && !/เลขานุการ/.test(last)) a.push(''); // ยังไม่ได้เลือกคนสุดท้าย
    while (a.length < 3) a.push('');
    return a;
  }
  var PRICE_SOURCES = ['การสืบราคาจากท้องตลาด /จากเว็บไซต์', 'ราคามาตรฐาน', 'ราคาที่ได้จากฐานข้อมูลราคาอ้างอิงของพัสดุ', 'ราคาที่เคยซื้อหรือจ้างครั้งหลังสุดภายใน 2 ปีงบประมาณ'];
  var UNITS = ['ชุด', 'เครื่อง', 'อัน', 'ชิ้น', 'ตัว', 'กล่อง', 'รีม', 'แพ็ค', 'ม้วน', 'ด้าม', 'เล่ม', 'แผ่น', 'ถุง', 'ขวด', 'คัน', 'หลัง', 'งาน'];

  /** วันที่เสนอ (ตามระยะห่างงานโดรน) */
  var DATE_PLAN = [['tor_order_date', 0], ['request_date', 1], ['result_date', 2], ['inspect_order_date', 2], ['announce_date', 2],
    ['contract_notice_date', 2], ['po_date', 3]];
  function suggestDates(p, overwrite) {
    var base = p.tor_memo_date; if (!base) return 0;
    var n = 0;
    DATE_PLAN.forEach(function (d) { if (overwrite || !p[d[0]]) { p[d[0]] = addDays(base, d[1]); n++; } });
    if (overwrite || !p.inspection_date) { p.inspection_date = addDays(p.po_date, 7); n++; }
    if (overwrite || !p.issue_date) { p.issue_date = p.inspection_date; n++; }
    return n;
  }

  function blankJob() {
    var c = cfg(), today = iso(new Date());
    var p = {
      proc_id: '', project_id: '', activity_name: '', status: 'draft', subject: '', subject_short: '', reason: '', project_name: '', admin_group: '', responsible_unit: '', dept: '',
      budget_type: 'เงินนอกงบประมาณ', budget_source: '', budget_year: String(c.fiscal_year_current || fyOf(today)), budget_amount: '', ref_price: '',
      price_source: PRICE_SOURCES[0], vat_mode: 'include', vendor_id: '',
      delivery_days: c.default_delivery_days || '15', price_validity_days: c.default_price_validity_days || '15',
      contract_sign_days: c.default_contract_sign_days || '7', repair_days: c.default_repair_days || '7', warranty_years: '1',
      tor_memo_date: today, tor_order_no: '', item_mode: 'split', po_line_desc: '', po_line_qty: '1', po_line_unit: 'ชุด',
      egp_project_no: '', egp_project_name: '', egp_contract_no: '', egp_inspect_no: '', requester_id: '', issue_quarter: '', issue_doc_no: ''
    };
    suggestDates(p, true);
    return {
      proc: p, items: [], specs: { background: [''], objective: [''], spec_title: '', spec: [''] },
      committees: { TOR: ['', '', ''], INSPECT: ['', '', ''] }, quote: { offered_price: '', agreed_price: '' }, vendor: null
    };
  }
  function blankItem() { return { description: '', qty: '1', unit: '', unit_price: '', std_price: '', item_code: '', post_to_ledger: 'Y', is_asset: 'N', brand: '', model: '', buy_note: '', wish_id: '' }; }

  /** ข้อมูลจากเซิร์ฟเวอร์ → รูปแบบฟอร์ม */
  function fromServer(d) {
    var specs = { background: [], objective: [], spec_title: '', spec: [] };
    (d.specs || []).slice().sort(function (a, b) { return num(a.line_no) - num(b.line_no); }).forEach(function (s) {
      if (s.section === 'spec_title') specs.spec_title = s.text; else if (specs[s.section]) specs[s.section].push(s.text);
    });
    ['background', 'objective', 'spec'].forEach(function (k) { if (!specs[k].length) specs[k].push(''); });
    var cm = { TOR: cmteSeats(d.committees, 'TOR'), INSPECT: cmteSeats(d.committees, 'INSPECT') };
    var q = (d.quotes || [])[0] || {};
    var p = {}; Object.keys(d.proc).forEach(function (k) { p[k] = d.proc[k] === null || d.proc[k] === undefined ? '' : String(d.proc[k]); });
    // วันที่: ใช้เฉพาะ yyyy-MM-dd (ช่องวันที่ของเบราว์เซอร์ไม่รับค่าที่มีเวลา)
    Object.keys(p).forEach(function (k) { if (/_date$/.test(k) && /^\d{4}-\d{2}-\d{2}/.test(p[k])) p[k] = p[k].substring(0, 10); });
    return {
      proc: p,
      items: (d.items || []).slice().sort(function (a, b) { return num(a.line_no) - num(b.line_no); }).map(function (i) {
        return { description: i.description, qty: String(i.qty), unit: i.unit, unit_price: String(i.unit_price), std_price: i.std_price === '' || i.std_price === undefined ? '' : String(i.std_price),
          item_code: i.item_code || '', post_to_ledger: i.post_to_ledger || 'Y', is_asset: i.is_asset || 'N',
          brand: i.brand || '', model: i.model || '', buy_note: i.buy_note || '', wish_id: i.wish_id || '' };
      }),
      specs: specs, committees: cm, quote: { offered_price: q.offered_price || '', agreed_price: q.agreed_price || '' }, vendor: d.vendor || null
    };
  }
  /** แบบฟอร์ม → ข้อมูลส่งเซิร์ฟเวอร์ */
  function toPayload(J) {
    J = J || E;
    var D = J.data, specs = [];
    ['background', 'objective', 'spec'].forEach(function (k) { D.specs[k].forEach(function (t, i) { if (nz(t)) specs.push({ section: k, line_no: i + 1, text: t }); }); });
    if (nz(D.specs.spec_title)) specs.push({ section: 'spec_title', line_no: 1, text: D.specs.spec_title });
    var cm = [];
    ['TOR', 'INSPECT'].forEach(function (k) { D.committees[k].forEach(function (pid, i) { if (pid) cm.push({ kind: k, seq: i + 1, person_id: pid, role_label: cmteRole(k, i, D.committees[k].length) }); }); });
    var total = itemsTotal(J);
    var quotes = D.proc.vendor_id ? [{ seq: 1, vendor_id: D.proc.vendor_id, offered_price: D.quote.offered_price || total, agreed_price: D.quote.agreed_price || total }] : [];
    return { proc: D.proc, items: D.items.filter(function (i) { return nz(i.description); }), specs: specs, committees: cm, quotes: quotes, cmte_flex: 1, plan_link: 1,
      baseRev: J.base, changed: Object.keys(J.changed || {}) };
  }
  function itemsTotal(J) { return r2((J || E).data.items.reduce(function (s, i) { return s + num(i.qty) * num(i.unit_price); }, 0)); }

  // ---------- ตรวจความพร้อม (กฎเดียวกับเซิร์ฟเวอร์ จาก apiProcMeta) ----------
  function missing(forms, J) {
    J = J || E;
    var pl = toPayload(J), P = pl.proc, out = [], seen = {};
    var cm = function (k) { return J.data.committees[k].every(nz); };
    var sp = function (s) { return pl.specs.some(function (x) { return x.section === s; }); };
    var special = {
      '@tor3': function () { return cm('TOR'); }, '@ic3': function () { return cm('INSPECT'); },
      '@items': function () { return pl.items.length && pl.items.every(function (i) { return nz(i.description) && num(i.qty) > 0 && nz(i.unit_price) && nz(i.unit); }); },
      '@vendor': function () { return nz(P.vendor_id) && J.data.vendor; },
      '@bg': function () { return sp('background'); }, '@obj': function () { return sp('objective'); }, '@spec': function () { return sp('spec'); },
      '@proc_no': function () { return nz(P.proc_no); }, '@inspect_no': function () { return nz(P.inspect_order_no); }
    };
    forms.forEach(function (f) {
      (META.rules[f] || []).forEach(function (r) {
        var ok, key, label, step;
        if (r.charAt(0) === '@') { ok = special[r](); key = r; label = META.special[r][0]; step = META.special[r][1]; }
        else { var x = r.split('|'); key = x[0]; label = x[1]; step = Number(x[2]); ok = nz(P[key]); }
        if (!ok && !seen[key]) { seen[key] = 1; out.push({ form: f, key: key, label: label, step: step }); }
      });
    });
    return out;
  }
  function stepDef(n) { return META.steps.filter(function (s) { return s.step === n; })[0]; }
  function reqKeys(step) {
    var keys = {};
    stepDef(step).forms.forEach(function (f) { (META.rules[f] || []).forEach(function (r) { keys[r.split('|')[0]] = 1; }); });
    // ช่องของขั้นอื่นที่เอกสารขั้นนี้ใช้ ก็ถือว่าต้องกรอก
    PROC_ALL_FORMS().forEach(function (f) { (META.rules[f] || []).forEach(function (r) { var x = r.split('|'); if (x[2] && Number(x[2]) === step) keys[x[0]] = 1; }); });
    return keys;
  }
  function PROC_ALL_FORMS() { var a = []; META.steps.forEach(function (s) { a = a.concat(s.forms); }); return a; }

  // ================================================================ เริ่มงานใหม่
  function newJob(seed) {
    if (!canWrite()) { toast('บัญชีนี้ดูได้อย่างเดียว', true); return Promise.resolve(); }
    if (VIEW !== 'new' && A.mark) A.mark();
    if (VIEW === 'job') { keepPos(); flush(E); }
    frame();
    return ensureMeta().then(function () {
      if (DRAFT && !seed) E = DRAFT;
      else { CAT = { q: '', c: '', cur: 0, hits: [] }; E = { data: blankJob(), step: 1, base: '', dirty: false, changed: {}, docs: {}, canEdit: true, canVoid: false, folderUrl: '', isNew: true, ver: 0, det: {}, itx: {} }; }
      DRAFT = null; $('proc-ed').innerHTML = ''; go('new'); renderNew(); loadBrand();
      if (seed) seed();
      var f = $(hasItem() && !nz(E.data.proc.subject) ? 'f-subject' : 'ct-q'); if (f) f.focus();
    });
  }
  function hasItem() { return E.data.items.some(function (i) { return nz(i.description); }); }
  function newHint() {
    if (!hasItem()) return 'ยังไม่มีรายการพัสดุ';
    if (!nz(E.data.proc.subject)) return 'กรุณาระบุชื่องานก่อนสร้างงาน';
    var P = E.data.proc, bad = E.data.items.filter(function (i) { return nz(i.description) && !(num(i.qty) > 0 && nz(i.unit) && nz(i.unit_price)); }).length;
    var a = []; if (bad) a.push('จำนวน หน่วย หรือราคา ' + bad + ' รายการ'); if (!nz(P.project_name)) a.push('โครงการและแหล่งงบประมาณ');
    return a.length ? 'ยังไม่ได้ระบุ ' + a.join(' และ ') + ' (สร้างงานก่อน แล้วระบุภายหลังได้)' : 'ข้อมูลครบ พร้อมสร้างงาน';
  }
  /** เส้นทางของงานจัดซื้อ: เห็นว่าอยู่ตรงไหน และต่อไปเป็นอะไร */
  function trail(cur) {
    return '<ol class="trail" aria-label="ขั้นตอนงานจัดซื้อ">' + ['จัดรายการ'].concat(META.steps.map(function (s) { return s.name; })).map(function (n, i) { return '<li' + (i === cur ? ' aria-current="step"' : '') + '>' + esc(n) + '</li>'; }).join('') + '</ol>';
  }
  /** หน้าสร้างงาน: ซ้าย = ค้นพัสดุแล้วหยิบ · ขวา = ใบรายการที่กำลังจัด ปรับจำนวนกับราคาในตารางเดียว */
  function renderNew() {
    REQ = {};
    var root = $('proc-new'), rt = $('nw-r'), top0 = rt ? rt.scrollTop : 0, l = $('ct-l') && $('ct-l').scrollTop;
    root.innerHTML = '<div class="nw2"><aside class="nw-l">' + catHtml() + '</aside><div class="nw-r" id="nw-r"><div class="nw-h"><h2>สร้างงานจัดซื้อ</h2><button type="button" class="btn ghost small" id="nw-clear">ล้างรายการ</button><button type="button" class="btn ghost small" id="nw-back">กลับหน้ารายการงาน</button></div>' + trail(0) + (E.fromJob ? '<div class="note1" id="nw-from">นำมาจากงาน “' + esc(E.fromJob.name) + '”' + (E.fromJob.no ? ' เลขที่ ' + esc(E.fromJob.no) : '') + ': ' + esc(E.fromJob.got.join(' · ')) + (E.fromJob.lost ? ' · มีกรรมการ ' + E.fromJob.lost + ' คนที่ไม่อยู่ในทะเบียนบุคลากรแล้ว ต้องเลือกใหม่' : '') + ' ตรวจจำนวน ราคา และชื่องานก่อนสร้างงาน</div>' : '') + '<div id="brand-leak"></div><div id="ed-body">' +
      '<section class="q two"><div class="fld"><h3><label for="f-subject">ชื่องาน</label></h3><input class="p-in" id="f-subject" data-k="subject" placeholder="' + esc(SUBJ_PH) + '" value="' + esc(val('subject')) + '"><p class="help" data-say></p>' + leadWarn('subject') + '</div>' +
      '<div><h3>งานต้นแบบ <span class="muted">(ถ้ามี)</span></h3><div class="like"><input class="p-in" id="nw-like" aria-label="งานต้นแบบ" placeholder="ค้นหาจากชื่องาน ร้านค้า หรือเลขที่" value="' + esc(E.likeName || '') + '">' + (E.like ? '<button type="button" class="btn small" data-act="nolike">ไม่ใช้</button>' : '') + '</div>' +
      '<p class="help">' + (E.like ? 'จะคัดลอก' : 'หากเลือก โปรแกรมจะคัดลอก') + '<b>ข้อความ TOR และเงื่อนไขการซื้อ</b>มาเป็นร่างให้แก้ไขต่อ ' + (E.fromJob ? '' : 'ส่วน<b>กรรมการ</b>และข้อมูลอื่นต้องเลือกใหม่') + '</p></div></section>' +
      '<section class="q"><h3>รายการพัสดุที่ขอซื้อ</h3>' + itemsHtml() + '</section>' + buyHtml() +
      '<section class="q"><h3>โครงการและแหล่งงบประมาณ</h3>' + moneyHtml() + '</section></div>' +
      '<div class="nw-go"><div class="nw-sum"><b id="nw-n"></b><span class="muted" id="nw-hint" aria-live="polite"></span></div><button type="button" class="btn primary big" id="nw-make">สร้างงาน</button></div></div></div>';
    $('nw-r').scrollTop = top0; if (l) $('ct-l').scrollTop = l;
    $('nw-back').onclick = home;
    $('nw-clear').onclick = function () {
      var clear = function () { DRAFT = null; E = null; VIEW = 'home'; newJob(); };
      if (!hasItem()) return clear();
      modal({ title: 'ล้างรายการที่จัดไว้?', html: '<p>รายการพัสดุ ' + E.data.items.length + ' รายการ และข้อมูลที่กรอกในหน้านี้จะหายไป</p>', buttons: [{ label: 'ไม่ล้าง', value: false }, { label: 'ล้างรายการ', value: true, cls: 'primary' }] }).then(function (ok) { if (ok) clear(); });
    };
    $('nw-make').onclick = makeJob;
    bindStep(); bindCat($('proc-new')); refreshComputed(); sideNow();
    var lk = $('nw-like');
    combo(lk, { source: function () { return LIST ? LIST.rows.filter(function (r) { return r.status !== 'void'; }) : []; }, text: function (r) { return String(r.subject || r.proc_id).replace(/^⏳ /, ''); }, sub: function (r) { return [docNo(r) ? 'เลขที่ ' + docNo(r) : 'ยังไม่มีเลขที่', r.vendor, thWhen(r.created_at || r.updated_at, true)].filter(nz).join(' · '); }, extra: function (r) { return r.items_text || ''; },
      onPick: function (r) { E.like = r.proc_id; E.likeName = String(r.subject || r.proc_id); renderNew(); }, empty: 'ไม่พบงานที่ตรงกับคำค้น' });
    lk.addEventListener('blur', function () { setTimeout(function () { if (E && E.isNew && document.body.contains(lk) && lk.value !== (E.likeName || '')) { if (!lk.value.trim() && E.like) { E.like = E.likeName = ''; renderNew(); } else lk.value = E.likeName || ''; } }, 180); });
  }
  function makeJob() {
    if (!hasItem()) { $('ct-q').focus(); $('nw-hint').textContent = 'กรุณาค้นหาพัสดุทางซ้าย แล้วเพิ่มอย่างน้อย 1 รายการ'; $('nw-hint').className = 'lack'; return; }
    if (!nz(E.data.proc.subject)) { var sj = $('f-subject'); sj.scrollIntoView({ block: 'center' }); sj.focus(); $('nw-hint').textContent = 'กรุณาระบุชื่องานก่อนสร้างงาน'; $('nw-hint').className = 'lack'; return; }
    var b = $('nw-make'), J = E; if (b.disabled) return;
    b.disabled = true; b.textContent = 'กำลังสร้าง…';
    J.data.items = J.data.items.filter(function (i) { return nz(i.description); });
    (J.like ? run('apiProcGet', J.like, { log: false }).then(function (d) {
      var s = fromServer(d);
      ['background', 'objective', 'spec'].forEach(function (k) { if (s.specs[k].some(nz) && !(PLAN_TEXT[k] && planText(k, PL && PL.find(J.data.proc.project_id)).length)) J.data.specs[k] = s.specs[k]; }); // ข้อความของกิจกรรมที่เลือกมาก่อนข้อความของงานต้นแบบ
      ['delivery_days', 'price_validity_days', 'warranty_years', 'repair_days', 'contract_sign_days', 'price_source'].forEach(function (k) { if (nz(s.proc[k])) J.data.proc[k] = s.proc[k]; });
      J.draftNote = 'ข้อความและเงื่อนไขคัดลอกจากงาน “' + (s.proc.subject || 'งานต้นแบบ') + '” ตรวจให้ตรงกับพัสดุที่จะซื้อ';
    }).catch(function () { toast('อ่านงานต้นแบบไม่ได้ จึงสร้างงานโดยไม่คัดลอกข้อความ', true); }) : Promise.resolve()).then(function () { J.dirty = true; return save(J); }).then(function (ok) {
      if (!ok) { b.disabled = false; b.textContent = 'สร้างงาน'; $('nw-hint').textContent = J.saveErr || ''; return; }
      if (E !== J) return;
      if (J.request) run('apiMachine', 'request_take', { id: J.request.id, proc_id: J.data.proc.proc_id }).then(function () { toast('แจ้งผู้ขอแล้วว่ากำลังจัดซื้อ'); }).catch(function (e) { toast('สร้างงานแล้ว แต่ยังแจ้งผู้ขอบนเว็บไม่ได้: ' + e.message, true); });
      J.step = 1; $('proc-new').innerHTML = ''; go('job'); renderEditor(); openFirst();
    });
  }

  // ---------- ค้นพัสดุแล้วหยิบใส่รายการ: ช่องค้นอยู่ที่เดิม หยิบต่อเนื่องได้ ----------
  var CAT = { q: '', c: '', cur: 0, hits: [] }, CAT_MAX = 60;
  function catHtml() {
    var cs = ref('categories').filter(function (c) { return ref('items').some(function (i) { return String(i.cat_code) === String(c.cat_code); }); });
    return '<div class="ct" data-ct><div class="ct-t"><label for="ct-q">ค้นหาพัสดุ</label><input class="p-in" id="ct-q" type="search" autocomplete="off" placeholder="ชื่อพัสดุ หรือรหัส" value="' + esc(CAT.q) + '">' +
      (cs.length > 1 ? '<select class="p-in" id="ct-c" aria-label="หมวดพัสดุ"><option value="">ทุกหมวด</option>' + cs.map(function (c) { return '<option value="' + esc(c.cat_code) + '"' + (String(c.cat_code) === CAT.c ? ' selected' : '') + '>' + esc(c.cat_name) + '</option>'; }).join('') + '</select>' : '') +
      '</div><div class="ct-l" id="ct-l" role="listbox" aria-label="พัสดุที่ค้นพบ"></div><div class="ct-f"><button type="button" class="btn ghost small" id="wish-pull" data-act="pullwish" hidden></button><span class="muted small" id="ct-n"></span></div></div>';
  }
  function inCart(it) { return E.data.items.filter(function (r) { return nz(it.item_code) ? String(r.item_code) === String(it.item_code) : itemKey(r.description) === itemKey(it.item_name); })[0] || null; }
  function catFind() {
    var w = CAT.q.trim().toLowerCase().split(/\s+/).filter(String), H = HIST || {};
    var a = ref('items').map(function (it, i) {
      if (CAT.c && String(it.cat_code) !== CAT.c) return null;
      var n = String(it.item_name || '').toLowerCase(), hay = n + ' ' + String(it.item_code || '').toLowerCase();
      if (!w.every(function (x) { return hay.indexOf(x) >= 0; })) return null;
      var h = H['C:' + it.item_code] || H['N:' + itemKey(it.item_name)] || null, p = w.length ? n.indexOf(w[0]) : 0;
      return { it: it, h: h, s: w.length ? (p < 0 ? 999 : p) : 0, d: h ? String(h.date || '1') : '', i: i };
    }).filter(Boolean);
    // ค้นอยู่: ชื่อที่ขึ้นต้นตรงมาก่อน · ยังไม่ค้น: ของที่เพิ่งซื้อมาก่อน
    a.sort(function (x, y) { return x.s - y.s || (x.d < y.d ? 1 : x.d > y.d ? -1 : 0) || x.i - y.i; });
    return a;
  }
  function drawCat() {
    var box = $('ct-l'); if (!box || !E) return;
    var a = catFind(), q = CAT.q.trim(), exact = a.some(function (x) { return itemKey(x.it.item_name) === itemKey(q); });
    CAT.hits = a.slice(0, CAT_MAX).map(function (x) { return x.it; });
    if (q && !exact) CAT.hits.push({ item_name: q, item_code: '', unit: '', _new: true });
    CAT.cur = Math.max(0, Math.min(CAT.cur, CAT.hits.length - 1));
    box.innerHTML = a.slice(0, CAT_MAX).map(function (x, i) {
      var r = inCart(x.it), h = x.h;
      return '<div class="ct-i' + (i === CAT.cur && q ? ' cur' : '') + '" role="option" data-ci="' + i + '"><span class="n">' + esc(x.it.item_name) + '<small>' + esc([h ? 'ล่าสุด ' + money(h.price) + ' บาท' : '', x.it.unit ? (h ? 'ต่อ' : 'หน่วย ') + x.it.unit : ''].filter(nz).join(' ')) + '</small></span>' + (r ? '<b class="in">✓ ' + esc(r.qty) + '</b>' : '') + '<button type="button" class="add" tabindex="-1" aria-label="เพิ่ม ' + esc(x.it.item_name) + '">เพิ่ม</button></div>';
    }).join('') + (q && !exact ? '<div class="ct-i new' + (CAT.cur === CAT.hits.length - 1 ? ' cur' : '') + '" role="option" data-ci="' + (CAT.hits.length - 1) + '"><span class="n">' + esc(q) + '<small>ไม่มีในทะเบียนพัสดุ เพิ่มลงในงานนี้ได้</small></span><button type="button" class="add" tabindex="-1">เพิ่ม</button></div>' : '') || '<p class="muted small">ยังไม่มีพัสดุในทะเบียน พิมพ์ชื่อแล้วกดเพิ่มได้</p>';
    if ($('ct-n')) $('ct-n').textContent = a.length > CAT_MAX ? 'พบ ' + a.length + ' รายการ แสดง ' + CAT_MAX + ' พิมพ์คำค้นเพิ่มเพื่อให้ผลแคบลง' : a.length + ' รายการ';
    var c = box.querySelector('.cur'); if (c && c.offsetTop + c.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = c.offsetTop + c.offsetHeight - box.clientHeight; else if (c && c.offsetTop < box.scrollTop) box.scrollTop = c.offsetTop;
  }
  /** หยิบ 1 ครั้ง = เพิ่ม 1 แถว · มีอยู่แล้ว = จำนวน +1 */
  function takeItem(it) {
    if (!E.isNew) E.det.cat = true; // หยิบต่อได้ ช่องค้นยังเปิดอยู่
    var r = inCart(it);
    if (r) { r.qty = String(r2(num(r.qty) + 1)); }
    else {
      r = blankItem(); r.description = it.item_name; r.item_code = it.item_code || ''; r.unit = it.unit || '';
      var c = ref('categories').filter(function (x) { return x.cat_code === it.cat_code; })[0]; if (c && /ครุภัณฑ์/.test(String(c.type) + String(c.cat_name))) r.is_asset = 'Y';
      fillFromHistory(r); fillRefPrice(r, it); E.data.items = E.data.items.filter(function (x) { return nz(x.description); }); E.data.items.push(r);
    }
    markDirty('รายการพัสดุ'); redrawItems(E.data.items.indexOf(r));
  }
  /** วาดเฉพาะตารางรายการ ช่องค้นและที่เลื่อนไว้อยู่ที่เดิม */
  function redrawItems(flash) {
    var w = $('items-box'), bb = $('buy-box'); if (!w && !bb) return;
    var a = document.activeElement, k = a && a.hasAttribute && a.hasAttribute('data-ik') ? '[data-it="' + a.getAttribute('data-it') + '"][data-ik="' + a.getAttribute('data-ik') + '"]' : '', p = k ? a.selectionStart : 0;
    if (bb) bb.outerHTML = buyHtml();
    if (!w) { /* เปิดเฉพาะตารางสำหรับไปซื้ออยู่ */ } else if (E.isNew || !$('ct-q')) w.outerHTML = itemsHtml();
    else { var c = w.querySelector('.cat-in'); w.outerHTML = itemsHtml(); var c2 = $('items-box').querySelector('.cat-in'); if (c2) { c2.replaceWith(c); if (!c.querySelector('[data-act=cat]')) c.insertAdjacentHTML('beforeend', '<div class="acts"><button type="button" class="btn small" data-act="cat">ปิดช่องค้นหา</button></div>'); } } // ช่องค้นอันเดิม ที่พิมพ์ไว้ไม่หาย
    bindItems($('ed-body')); refreshComputed(); drawCat(); sideNow();
    if (k && !document.contains(a)) { QUIET = true; var f = $('ed-body').querySelector(k); if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(p, p); } catch (e) { /* ช่องชนิดอื่น */ } } QUIET = false; }
    var el = w && flash >= 0 ? $('items-box').querySelectorAll('.itw')[flash] : null;
    if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'nearest' }); }
  }
  function bindCat(root) {
    var q = $('ct-q'); if (!q) return; var ct = root.querySelector('[data-ct]');
    q.oninput = function () { CAT.q = q.value; CAT.cur = 0; drawCat(); };
    if ($('ct-c')) $('ct-c').onchange = function () { CAT.c = this.value; CAT.cur = 0; drawCat(); q.focus(); };
    q.onkeydown = function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { CAT.cur += e.key === 'ArrowDown' ? 1 : -1; drawCat(); e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (CAT.q.trim() && CAT.hits[CAT.cur]) { takeItem(CAT.hits[CAT.cur]); q.select(); } }
    };
    ct.onclick = function (e) {
      if (e.target.closest('[data-act=pullwish]')) return pullWish();
      var i = e.target.closest('[data-ci]'); if (!i) return;
      CAT.cur = Number(i.getAttribute('data-ci')); takeItem(CAT.hits[CAT.cur]); q.focus({ preventScroll: true }); q.select();
    };
    drawCat();
  }

  // ================================================================ เปิดงาน
  var openSeq = 0;
  /** o: { todo: ไปเรื่องที่ค้าง, docs: ไปหน้าเอกสาร, step } — เปิดงานเดิมซ้ำในรอบนี้ จะกลับมาที่เดิม */
  function openJob(id, o) {
    o = o || {}; if (A.mark && !(VIEW === 'job' && E && !E.isNew && E.data.proc.proc_id === id)) A.mark();
    var seq = ++openSeq;
    if (VIEW === 'new' && E && E.isNew) DRAFT = E;
    if (VIEW === 'job') { keepPos(); flush(E); }
    frame(); loadBrand();
    // ถ้างานนี้กำลังบันทึกอยู่ รอให้เสร็จก่อนอ่าน จะได้ฉบับล่าสุด
    return ensureMeta().then(function () { return SAVING[id] || null; }).then(function () { return run('apiProcGet', id, { log: false, hist: !HIST }); }).then(function (d) {
      if (seq !== openSeq) return;
      if (d.hist) HIST = d.hist;
      var J = { data: fromServer(d), step: 1, base: String(d.proc.rev || '0'), dirty: false, changed: {}, docs: d.docs || {}, canEdit: d.canEdit && canWrite(), canVoid: d.canVoid && canWrite(), draft: d.draft || null, elsewhere: !!d.elsewhere, folderUrl: d.folderUrl, isNew: false, ver: 0, det: {}, itx: {}, touch: TOUCH[id] = TOUCH[id] || {} };
      E = J; $('proc-new').innerHTML = ''; touchFromDocs(J); followInit(J);
      var at = POS[id];
      if (o.docs) { E.step = o.step || curStep(E); E.tab = o.tab || 'docs'; }
      else if (o.step) E.step = o.step;
      else if (at && !o.todo && at.st === J.data.proc.status) { E.step = at.step; E.open = at.open; }
      else E.step = curStep(E);
      E.autoBud = String(itemsTotal() || '');
      if (num(E.data.proc.budget_amount) !== itemsTotal()) E.autoBud = null;
      go('job'); renderEditor();
      if (at && !o.todo && !o.docs && !o.step && E.open !== undefined && at.st === J.data.proc.status) $('ed-mid').scrollTop = at.top;
      else if (!o.docs) openFirst(!o.todo);
    }).catch(function (e) { toast(e.message, true); if (VIEW !== 'job') go('home'); });
  }
  /** ขั้นไหนมีเอกสารที่เก่ากว่าข้อมูล: เครื่องเทียบให้จากข้อมูลจริง (รู้แม้ปิดโปรแกรมไปแล้ว) · แบบที่เทียบไม่ได้คงตามที่จำไว้ในรอบนี้ */
  function touchFromDocs(J) {
    META.steps.forEach(function (s) {
      var d = s.forms.map(function (f) { return J.docs[f]; }).filter(Boolean); if (!d.length) return;
      if (d.some(function (x) { return x.stale === true; })) J.touch[s.step] = 1;
      else if (d.every(function (x) { return x.stale === false; })) delete J.touch[s.step];
    });
  }
  function refreshStale(J) {
    var id = J.data.proc.proc_id, v = J.ver; if (!Object.keys(J.docs).length) return;
    run('apiProcStale', id).then(function (o) {
      if (J.ver !== v || J.dirty) return; // แก้ต่อแล้ว รอบบันทึกถัดไปเทียบใหม่
      Object.keys(o).forEach(function (f) { if (J.docs[f]) J.docs[f].stale = o[f]; });
      touchFromDocs(J); if (J === E) renderSide();
    }).catch(function () { /* ใช้ที่จำไว้ในรอบนี้ */ });
  }
  /** ผู้เบิก = ประธานกรรมการกำหนด TOR และกลุ่มงาน = หน่วยงานของกิจกรรม ตามไปเรื่อย ๆ จนกว่าจะแก้เอง */
  function autoDept(J) { var P = (J || E).data.proc; return shortDept(P.responsible_unit || P.admin_group); }
  function chair(J) { return (J || E).data.committees.TOR[0] || ''; }
  function followInit(J) { var P = J.data.proc; J.reqAuto = !nz(P.requester_id) || P.requester_id === chair(J); J.deptAuto = !nz(P.dept) || P.dept === autoDept(J); }
  function follow() {
    var P = E.data.proc; if (E.isNew || !E.canEdit || ['issued', 'void'].indexOf(P.status) >= 0) return;
    if (E.reqAuto && nz(P.requester_id) && chair() && P.requester_id !== chair()) { P.requester_id = chair(); E.changed.requester_id = 1; }
    if (E.deptAuto && nz(P.dept) && autoDept() && P.dept !== autoDept()) { P.dept = autoDept(); E.changed.dept = 1; }
  }
  /** วงเงินตามยอดรวม จนกว่าผู้ใช้จะแก้เอง (เฉพาะงานร่าง) · ชื่องานไม่ตั้งให้ ผู้ใช้กรอกเองเสมอ */
  function autoFill() {
    var P = E.data.proc; if (!E.canEdit || P.status !== 'draft') return;
    var t = itemsTotal() ? String(itemsTotal()) : '';
    if (E.autoBud !== null && (!nz(P.budget_amount) || P.budget_amount === E.autoBud) && t !== P.budget_amount) { P.budget_amount = t; put('budget_amount', t); }
    if (E.autoBud !== null && P.budget_amount === t) E.autoBud = t;
  }
  function isLot() { return val('item_mode') === 'lot'; }
  /** จำนวนรายการที่เอกสารจะพิมพ์: ซื้อเป็นชุดเดียว = 1 */
  function lineCount() { return isLot() ? 1 : E.data.items.filter(function (i) { return nz(i.description); }).length; }
  /** ประโยคที่เอกสารจะพิมพ์จริงจากชื่องานนี้ */
  function subjSay() {
    var s = String(val('subject') || '').trim().replace(/^ซื้อ\s*/, ''), n = lineCount();
    return 'เอกสารจะพิมพ์ว่า “ซื้อ' + (s || '(ชื่องาน)') + ' จำนวน ' + (n || '…') + ' รายการ”' + (/\d+\s*รายการ/.test(s) ? ' จำนวนรายการซ้ำกัน ลบออกจากชื่องานได้' : '');
  }
  var SUBJ_PH = 'เช่น อากาศยานซึ่งไม่มีนักบิน (โดรน)';
  function put(k, v) { var el = $('f-' + k); if (el && document.activeElement !== el) el.value = v; }

  // ================================================================ แฟ้มงาน
  function renderEditor() {
    var P = E.data.proc;
    $('proc-ed').innerHTML = '<header class="jh"><button type="button" class="btn ghost small" id="ed-back">← รายการงาน</button><div id="ed-topwrap"></div></header><aside class="lf"><nav id="ed-steps" aria-label="ขั้นตอนของงาน"></nav></aside>' +
      '<div class="md" id="ed-mid"><div id="ed-head"></div><div id="ed-body"></div><div id="ed-docs" hidden></div></div><aside class="rt" id="ed-rt"></aside>';
    $('ed-back').onclick = home;
    $('ed-steps').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-tab')) { var tb = b.getAttribute('data-tab'); if (isForm()) stepPos(); setTab(E.tab === tb ? 'form' : tb); } else gotoStep(Number(b.getAttribute('data-step')));
    };
    $('ed-rt').onclick = rightClick;
    E.tab = E.tab || 'form'; E.det = E.det || {}; E.itx = E.itx || {}; E.touch = E.touch || (TOUCH[E.data.proc.proc_id] = {});
    renderStep();
    if (P.status === 'void') toast('งานนี้ถูกยกเลิกแล้ว');
  }
  /** ชื่องาน เลขที่ ยอด และเมนูที่ใช้นาน ๆ ครั้ง */
  function renderTop() {
    var w = $('ed-topwrap'); if (!w || !E) return;
    var P = E.data.proc, h = '<div class="jt"><h2 id="ed-h">' + esc(P.subject || 'งานที่ยังไม่มีชื่อ') + '</h2><div class="m">' + [docNo(P) ? '<span>เลขที่ขอซื้อ <b>' + esc(docNo(P)) + '</b></span>' : 'ยังไม่มีเลขที่ขอซื้อ', itemsTotal() ? money(itemsTotal()) + ' บาท' : '', nz(P.created_at) ? 'สร้าง ' + esc(thWhen(P.created_at)) : '', nz(P.updated_at) ? 'แก้ไขล่าสุด ' + esc(thWhen(P.updated_at)) : ''].filter(nz).join('<i></i>') + '</div></div><button type="button" class="btn small" id="ed-folder">เปิดโฟลเดอร์งาน</button>' + moreMenu();
    if (w.__h === h) return; w.__h = h; w.innerHTML = h; A.crumb();
    $('ed-folder').onclick = function () { openFolder(P.proc_id, this); };
    if ($('ed-more')) $('ed-more').onclick = function () { toggleMore(); };
    if ($('ed-copy')) $('ed-copy').onclick = function () { toggleMore(false); copyFromJob(); };
    if ($('ed-like')) $('ed-like').onclick = function () { toggleMore(false); flush(E); newLike(P.proc_id); };
    if ($('ed-log')) $('ed-log').onclick = function () { toggleMore(false); showLog(); };
    if ($('ed-void')) $('ed-void').onclick = function () { toggleMore(false); voidJob(); };
  }
  /** โฟลเดอร์ของงาน (ยังไม่มีเอกสารก็สร้างโฟลเดอร์ให้ วางใบเสนอราคาหรือไฟล์สแกนไว้ได้เลย) */
  function openFolder(id, btn) {
    if (btn) btn.disabled = true;
    return window.api.jobFolder(id).then(function (r) { if (btn) btn.disabled = false; if (!r.ok) { toast(r.error.message, true); return ''; } if (E && !E.isNew && E.data.proc.proc_id === id) E.folderUrl = r.data; return r.data; });
  }
  function moreMenu() {
    var it = [];
    if (canWrite() && E.canEdit) it.push('<button type="button" role="menuitem" id="ed-copy">คัดลอกจากงานเดิมมาใส่งานนี้</button>');
    if (canWrite()) it.push('<button type="button" role="menuitem" id="ed-like">สร้างงานใหม่จากงานนี้</button>');
    if (can('log')) it.push('<button type="button" role="menuitem" id="ed-log">ประวัติของงานนี้</button>');
    if (E.canVoid) it.push('<button type="button" role="menuitem" class="danger" id="ed-void">' + (isDraft() ? 'ลบงานร่างนี้…' : 'ยกเลิกงานนี้…') + '</button>');
    return it.length ? '<div class="more"><button type="button" class="btn small" id="ed-more" aria-haspopup="menu" aria-expanded="false">คำสั่งอื่น ▾</button><div class="more-menu" id="ed-menu" role="menu" hidden>' + it.join('') + '</div></div>' : '';
  }
  function toggleMore(on) {
    var m = $('ed-menu'); if (!m) return;
    m.hidden = on === undefined ? !m.hidden : !on;
    $('ed-more').setAttribute('aria-expanded', String(!m.hidden));
    if (!m.hidden) m.querySelector('[role=menuitem]').focus();
  }
  document.addEventListener('click', function (e) { if ($('ed-menu') && !$('ed-menu').hidden && !e.target.closest('.more')) toggleMore(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('ed-menu') && !$('ed-menu').hidden) { toggleMore(false); $('ed-more').focus(); } });
  function setTab(t) { E.tab = t; A.crumb(); $('ed-body').hidden = t !== 'form'; $('ed-docs').hidden = t === 'form'; $('ed-docs').__h = ''; $('ed-mid').scrollTop = 0; sideNow(); FX.enter($('ed-mid')); }
  function gotoStep(n, open) {
    stepPos(); var was = !open && E.at && E.at[n];
    E.step = n; E.tab = 'form'; E.open = was && was.open ? was.open : undefined;
    renderStep(); $('ed-mid').scrollTop = was ? was.top : 0; A.crumb();
    if (open) openTopic(open); else if (!E.open) openFirst(true);
    FX.enter($('ed-body'));
  }

  // ---------- ตัวช่วยสร้างช่องกรอก ----------
  var REQ = {};
  function lab(k, label, help) {
    return '<label for="f-' + k + '">' + esc(label) + (REQ[k] ? '<span class="req" title="จำเป็นสำหรับเอกสารขั้นนี้">*</span>' : '') + '</label>' + (help ? '<span class="help">' + esc(help) + '</span>' : '');
  }
  function val(k) { var v = E.data.proc[k]; return v === null || v === undefined ? '' : v; }
  function dis() { return E.canEdit ? '' : ' disabled'; }
  function fText(k, label, o) {
    o = o || {};
    return '<div class="fld' + (o.wide ? ' wide' : '') + '">' + lab(k, label, o.help) + '<input class="p-in' + (o.num ? ' num' : '') + '" id="f-' + k + '" data-k="' + k + '"' +
      (o.num ? ' inputmode="decimal"' : '') + ' placeholder="' + esc(o.ph || '') + '" value="' + esc(val(k)) + '"' + dis() + (o.ro ? ' readonly' : '') + '>' +
      (o.after || '') + '</div>';
  }
  function fArea(k, label, o) {
    o = o || {};
    return '<div class="fld wide">' + lab(k, label, o.help) + '<textarea class="p-in" id="f-' + k + '" data-k="' + k + '" placeholder="' + esc(o.ph || '') + '"' + dis() + '>' +
      esc(val(k)) + '</textarea></div>';
  }
  function fDate(k, label, o) {
    o = o || {};
    return '<div class="fld">' + lab(k, label, o.help) + '<input class="p-in" type="date" id="f-' + k + '" data-k="' + k + '" value="' + esc(val(k)) + '"' + dis() + '>' +
      '</div>';
  }
  function fRadio(k, label, opts, o) {
    o = o || {};
    return '<div class="fld' + (o.wide ? ' wide' : '') + '"><span class="lb">' + esc(label) + (REQ[k] ? '<span class="req">*</span>' : '') + '</span>' +
      (o.help ? '<span class="help">' + esc(o.help) + '</span>' : '') + '<div class="radio-row">' + opts.map(function (op) {
        var v = op[0], on = String(val(k)) === String(v);
        return '<label class="' + (on ? 'on' : '') + '"><input type="radio" name="r-' + k + '" data-k="' + k + '" value="' + esc(v) + '"' + (on ? ' checked' : '') + dis() + '> ' + esc(op[1]) + '</label>';
      }).join('') + '</div></div>';
  }
  function sec(title, hint, inner, id) {
    return '<section class="sec"' + (id ? ' id="' + id + '"' : '') + '><h3>' + title + '</h3>' + (hint ? '<p class="hint">' + esc(hint) + '</p>' : '') + inner + '</section>';
  }
  function slots(kind) {
    var seats = E.data.committees[kind], n = seats.length, flex = E.canEdit && META && META.cmte_flex;
    var use = E.canEdit ? '<div class="cm-use"><div class="acts"><button type="button" class="btn small" data-act="lastcm" data-kind="' + kind + '">ใช้รายชื่อจากงานล่าสุด</button>' + (kind === 'INSPECT' && E.data.committees.TOR.some(nz) ? '<button type="button" class="btn small" data-act="sametor">ใช้ชุดเดียวกับกรรมการ TOR</button>' : '') + '</div><p class="muted small" data-last="' + kind + '"></p></div>' : '';
    return use + seats.map(function (pid, i) {
      return '<div class="slot"><div class="role">' + (i + 1) + '. ' + esc(cmteRole(kind, i, n)) + '</div><div><input class="p-in person" data-cm="' + kind + '" data-i="' + i + '" aria-label="' + esc(cmteRole(kind, i, n)) + ' คนที่ ' + (i + 1) + '" placeholder="พิมพ์ชื่อหรือนามสกุล แล้วเลือก" value="' + esc(personName(pid)) + '"' + dis() + '>' +
        '<div class="who" data-who="' + kind + i + '">' + (pid ? '✓ ' + esc(personPos(pid)) : '') + '</div>' +
        (flex && n > 3 ? '<button class="btn small" data-cmrm="' + kind + '" data-i="' + i + '" style="margin-top:4px" aria-label="ลบรายชื่อที่ ' + (i + 1) + '">ลบรายชื่อนี้</button>' : '') + '</div></div>';
    }).join('') +
      (flex ? '<div class="acts">' + (n === 1 ? '<button class="btn small" data-cmset="' + kind + '" data-n="3">ใช้คณะกรรมการ 3 คน</button>'
        : (n < CMTE_MAX ? '<button class="btn small" data-cmadd="' + kind + '">＋ เพิ่มกรรมการ</button> ' : '') + '<button class="btn small" data-cmset="' + kind + '" data-n="1">แต่งตั้งผู้รับผิดชอบคนเดียว</button>') + '</div>' : '') +
      (kind === 'INSPECT' && n === 1 ? '<p class="hint" data-one-ic' + (itemsTotal() > 100000 ? '' : ' hidden') + '>ยอดเกิน 100,000 บาท ปกติต้องตั้งเป็นคณะกรรมการอย่างน้อย 3 คน (กฎกระทรวงกำหนดวงเงินฯ พ.ศ. 2560) ตรวจสอบก่อนยืนยัน</p>' : '');
  }
  /** เพิ่ม/ลด/สลับจำนวนกรรมการ */
  function cmteChange(kind, what, i) {
    var a = E.data.committees[kind], keep = E.cmteKeep = E.cmteKeep || {};
    if (what === 'add') { if (a.length < CMTE_MAX) a.splice(a.length - 1, 0, ''); } // แทรกก่อนเลขานุการ
    else if (what === 'rm') { if (a.length > 3) a.splice(i, 1); }
    else if (what === 'one') { keep[kind] = a.slice(); E.data.committees[kind] = [a[0]]; }
    else { var old = keep[kind] ? keep[kind].slice() : ['', '', '']; if (a[0] && old.indexOf(a[0], 1) > 0) old[old.indexOf(a[0], 1)] = old[0]; old[0] = a[0]; E.data.committees[kind] = old; }
    markDirty('กรรมการ'); renderStep();
  }
  function plist(key, label, ph, rows) {
    return '<div class="plist" data-plist="' + key + '">' + E.data.specs[key].map(function (t, i) {
      return '<div class="prow"><div class="n">' + (key === 'objective' ? '2.' + (i + 1) : (i + 1) + '.') + '</div><textarea class="p-in" rows="' + (rows || 2) + '" data-sp="' + key + '" data-i="' + i +
        '" placeholder="' + esc(ph) + '"' + dis() + '>' + esc(t) + '</textarea>' + (E.canEdit && E.data.specs[key].length > 1 ? '<button class="rm" data-sprm="' + key + '" data-i="' + i + '" title="ลบ">×</button>' : '<span></span>') + '</div>';
    }).join('') + (E.canEdit ? '<button class="btn small addbtn" data-spadd="' + key + '">＋ เพิ่ม' + esc(label) + '</button>' : '') + '</div>';
  }

  // ---------- ความเป็นมาและวัตถุประสงค์: มาจากกิจกรรมของแผนงาน พิมพ์หรือวางแทนได้ ----------
  var PLAN_TEXT = { background: ['rationale', 'ความเป็นมา'], objective: ['objectives', 'วัตถุประสงค์'] };
  var NO1 = /^\s*(?:ข้อ(?:ที่)?\s*[\d๐-๙]{1,2}(?:\.[\d๐-๙]{1,2})*[.):]?\s+|\(?[\d๐-๙]{1,2}(?:\.[\d๐-๙]{1,2})*[.)](?![\d๐-๙])\s*|[•●▪◦\u2022\uf0b7*]\s*|[-–—]\s+)/, NO2 = /^\s*[\d๐-๙]{1,2}(?:\.[\d๐-๙]{1,2}){1,2}\s+(?=[^\d๐-๙\s])/;
  /** ข้อความหลายบรรทัด → ทีละข้อ ตัดเลขข้อออก (เอกสารใส่เลขข้อให้เอง) · บางบรรทัดไม่มีเลขข้อ = ข้อความที่ตัดบรรทัดมาจาก PDF ต่อกับข้อก่อนหน้า */
  function textLines(t) {
    var a = String(t || '').replace(/[\u200b\ufeff]/g, '').split(/[\r\n\v]+/).map(function (x) { return x.replace(/[\t\u00a0]+/g, ' ').trim(); }).filter(String);
    var two = a.length && NO2.test(a[0]) && (a.length === 1 ? /^\S+\s+เพื่อ/.test(a[0]) : a.filter(function (x) { return NO2.test(x) || NO1.test(x); }).length > 1);
    var hit = function (x) { return NO1.test(x) || (two && NO2.test(x)); }, any = a.length > 1 && a.some(hit), out = [];
    a.forEach(function (x) {
      var h = hit(x), y = h ? x.replace(NO1.test(x) ? NO1 : NO2, '').trim() : x; if (!y) return;
      if (any && !h && out.length) { var l = out[out.length - 1]; out[out.length - 1] = l + (/[\u0e00-\u0e7f]$/.test(l) && /^[\u0e00-\u0e7f]/.test(y) ? '' : ' ') + y; } else out.push(y);
    });
    return out;
  }
  function planText(k, p) { return p ? textLines(p[PLAN_TEXT[k][0]]) : []; }
  function hasText(k) { return E.data.specs[k].some(nz); }
  function sameText(k, a) { return E.data.specs[k].filter(nz).map(function (x) { return x.trim(); }).join('\n') === a.join('\n'); }
  /** งานร่างที่ช่องยังว่าง และแผนงานมีข้อความ (อาจเพิ่งส่งมา) → เติมให้ตอนเปิดเรื่องนี้ ครั้งเดียวต่อการเปิดงาน */
  function textDefaults() {
    if (!E.canEdit || E.textAuto || E.data.proc.status !== 'draft') return; E.textAuto = true;
    var p = PL && PL.find(E.data.proc.project_id);
    Object.keys(PLAN_TEXT).forEach(function (k) { var a = planText(k, p); if (a.length && !hasText(k)) { E.data.specs[k] = a; markDirty('ข้อความ TOR'); } });
  }
  /** บอกที่มาของข้อความใต้ชื่อช่อง: ตรงกับแผนงาน แก้ไขแล้ว หรือแผนงานไม่มี */
  function srcHtml(k) {
    var P = E.data.proc, p = PL && PL.find(P.project_id), a = planText(k, p), has = hasText(k), ps = E.pasted && E.pasted[k], un = E.undo && E.undo[k];
    var b = function (what, t) { return E.canEdit ? ' <button type="button" class="tx" data-act="' + what + '" data-k="' + k + '">' + t + '</button>' : ''; };
    var t = !nz(P.project_id) ? 'ยังไม่ได้เลือกกิจกรรมจากแผนงาน พิมพ์หรือวางข้อความจากเอกสารโครงการได้'
      : !a.length ? 'แผนงานยังไม่มีข้อความส่วนนี้ พิมพ์หรือวางข้อความจากเอกสารโครงการได้'
      : sameText(k, a) ? '<b>ข้อมูลจากแผนงาน</b> กิจกรรม' + esc(p.activity_name) + ' โปรดตรวจให้ตรงกับพัสดุที่จะซื้อ'
      : has ? 'ข้อความนี้ไม่ตรงกับข้อมูลของแผนงาน' + b('plantext', 'ใช้ข้อมูลของแผนงาน') : 'แผนงานมีข้อความส่วนนี้' + b('plantext', 'ใช้ข้อมูลของแผนงาน');
    return '<span class="txs">' + t + (un ? b('untext', 'นำข้อความเดิมกลับมา') : '') + (ps ? ' <span class="nw">แยกเป็น ' + ps.n + ' ' + (k === 'objective' ? 'ข้อ' : 'ย่อหน้า') + 'แล้ว</span>' + b('join', 'รวมเป็น' + (k === 'objective' ? 'ข้อ' : 'ย่อหน้า') + 'เดียว') : '') + '</span>';
  }
  function srcNow(k) { var el = $('src-' + k), h; if (el && (h = srcHtml(k)) !== el.__h) { el.__h = h; el.innerHTML = h; } }
  function usePlanText(k) { var a = planText(k, PL.find(E.data.proc.project_id)); if (!a.length) return; (E.undo = E.undo || {})[k] = hasText(k) ? E.data.specs[k] : null; E.data.specs[k] = a; if (E.pasted) delete E.pasted[k]; markDirty('ข้อความ TOR'); renderStep(); }
  function unText(k) { E.data.specs[k] = E.undo[k]; delete E.undo[k]; markDirty('ข้อความ TOR'); renderStep(); }
  /** วางข้อความหลายบรรทัด: แยกเป็นข้อ ๆ ให้ รวมกลับเป็นข้อเดียวได้ */
  function onPaste(e) {
    var t = e.target; if (!t.hasAttribute || !t.hasAttribute('data-sp') || t.disabled) return;
    var k = t.getAttribute('data-sp'), i = Number(t.getAttribute('data-i')), raw = (e.clipboardData && e.clipboardData.getData('text/plain')) || '', A1 = E.data.specs[k];
    var a = k === 'spec' ? raw.split(/[\r\n]+/).map(function (x) { return x.trim(); }).filter(String) : textLines(raw); if (!a.length || (a.length < 2 && a[0] === raw.trim())) return;
    e.preventDefault(); var head = t.value.substring(0, t.selectionStart), tail = t.value.substring(t.selectionEnd), n = a.length;
    a[0] = head + a[0]; a[n - 1] += tail; Array.prototype.splice.apply(A1, [i, 1].concat(a));
    (E.pasted = E.pasted || {})[k] = n > 1 ? { i: i, n: n } : null; markDirty('ข้อความ TOR'); renderStep();
    var el = $('ed-body').querySelector('[data-sp="' + k + '"][data-i="' + (i + n - 1) + '"]'); if (el) { el.focus(); el.setSelectionRange(el.value.length - tail.length, el.value.length - tail.length); }
  }
  function joinPasted(k) { var x = E.pasted[k], a = E.data.specs[k]; delete E.pasted[k]; a.splice(x.i, x.n, a.slice(x.i, x.i + x.n).join(' ')); markDirty('ข้อความ TOR'); renderStep(); }

  // ---------- แต่ละขั้น ----------
  function autoGrow(el) { el.style.height = 'auto'; el.style.height = (el.scrollHeight + 2) + 'px'; }
  /** ขั้นเบิก: ช่องว่าง → ผู้เบิก = ประธานกรรมการกำหนด TOR, กลุ่มงาน = หน่วยงานของกิจกรรม (แก้ได้ทั้งคู่) */
  function step5Defaults() {
    // เติมเฉพาะงานที่ยังไม่ปิด (งานที่เบิกแล้ว/ยกเลิก เปิดดูแล้วต้องไม่กลายเป็น "มีการแก้ไข")
    if (!E.canEdit || ['issued', 'void'].indexOf(E.data.proc.status) >= 0) return;
    var P = E.data.proc;
    if (!nz(P.requester_id) && !E.reqClear && chair()) { E.reqAuto = true; setP('requester_id', chair()); }
    if (!nz(P.dept) && !E.deptClear && autoDept()) { E.deptAuto = true; setP('dept', autoDept()); }
    if (!nz(P.issue_quarter) && P.issue_date) { var q = quarterOf(P.issue_date); if (q) setP('issue_quarter', String(q)); }
  }
  function ownerId() { var p = PL && PL.find(E.data.proc.project_id); return p && nz(p.owner_person_id) ? p.owner_person_id : ''; }
  function chairName() { return E.data.committees.TOR.length === 1 ? 'ผู้กำหนด TOR' : 'ประธานกรรมการกำหนด TOR'; }
  /** ชื่อนี้มาจากไหน และทางลัดเลือกอีกคน */
  function reqSrc() {
    var id = val('requester_id'), c = chair(), o = ownerId(), a = [];
    var from = !nz(id) ? 'ยังไม่ได้เลือก' : id === c ? 'กำหนดให้จาก' + chairName() + ' เปลี่ยนเป็นบุคคลอื่นได้' : id === o ? 'เจ้าของโครงการ' : 'เลือกเอง';
    if (E.canEdit) { if (c && c !== id) a.push('<button type="button" class="btn small" data-act="req" data-id="' + esc(c) + '">ใช้' + chairName() + ': ' + esc(personName(c)) + '</button>'); if (o && o !== id && o !== c) a.push('<button type="button" class="btn small" data-act="req" data-id="' + esc(o) + '">ใช้เจ้าของโครงการ: ' + esc(personName(o)) + '</button>'); }
    return '<div class="src"><span class="muted small">' + esc(from) + '</span>' + a.join('') + '</div>';
  }
  function deptSrc() {
    var d = val('dept'), a = autoDept(), from = !nz(d) ? '' : d === a ? 'มาจากหน่วยงานที่รับผิดชอบกิจกรรม แก้ไขได้' : 'แก้ไขเอง';
    return '<div class="src"><span class="muted small">' + esc(from) + '</span>' + (E.canEdit && a && a !== d ? '<button type="button" class="btn small" data-act="dept0">ใช้ตามกิจกรรม: ' + esc(a) + '</button>' : '') + '</div>';
  }

  // ---------- คำนำหน้าที่ซ้ำกับเอกสาร ("ซื้อ…", "โครงการ…") ----------
  var LEAD_WORD = { subject: 'ซื้อ', subject_short: 'ซื้อ', project_name: 'โครงการ' };
  function leadBad(k) { var v = String(val(k) || '').trim(); return !!LEAD_WORD[k] && v.indexOf(LEAD_WORD[k]) === 0 && v.length > LEAD_WORD[k].length; }
  function leadWarn(k) {
    return '<div class="unreg" data-lead="' + k + '"' + (leadBad(k) ? '' : ' hidden') + '><span>เอกสารมีคำว่า "' + LEAD_WORD[k] +
      '" นำหน้าอยู่แล้ว ระบบจะตัดออกให้เมื่อจัดทำเอกสาร (ลบเองได้)</span></div>';
  }
  function updateLead(k) { var el = $('ed-body').querySelector('[data-lead="' + k + '"]'); if (el) el.hidden = !leadBad(k); }

  // ---------- หน่วยงานที่ยังไม่มีในทะเบียน ----------
  var DEPT_TYPES = ['กลุ่มบริหาร', 'กลุ่มสาระ', 'งาน', 'ฝ่ายบริหาร', 'อื่น ๆ'];
  function deptKnown(name) { name = String(name || '').trim(); return !name || ref('departments').some(function (d) { return d.dept_name === name; }); }
  function unregBox(k) { return '<div class="unreg" data-unreg="' + k + '"' + (deptKnown(val(k)) ? ' hidden' : '') + '>' + unregHtml(k) + '</div>'; }
  function unregHtml(k) {
    return '<span>ยังไม่มีในทะเบียนหน่วยงาน</span>' + (E.canEdit && can('addDept') ? '<button type="button" data-act="adddept" data-k="' + k + '">＋ เพิ่มเข้าทะเบียน</button>' : '');
  }
  function updateUnreg(k) { var el = $('ed-body').querySelector('[data-unreg="' + k + '"]'); if (el) el.hidden = deptKnown(val(k)); }
  function addDeptForm(k) {
    var name = String(val(k)).trim();
    var guess = k === 'admin_group' ? 'กลุ่มบริหาร' : (/^กลุ่มสาระ/.test(name) ? 'กลุ่มสาระ' : (/^งาน/.test(name) ? 'งาน' : (/^กลุ่มบริหาร/.test(name) ? 'กลุ่มบริหาร' : 'อื่น ๆ')));
    modal({ title: 'เพิ่มหน่วยงานเข้าทะเบียน',
      html: '<div class="fg"><div class="fld wide"><label>ชื่อหน่วยงาน<span class="req">*</span></label><input class="p-in" id="nd-name" value="' + esc(name) + '"></div>' +
        '<div class="fld"><label>ประเภท</label><select class="p-in" id="nd-type">' + DEPT_TYPES.map(function (t) { return '<option' + (t === guess ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></div></div>' +
        '<p class="muted small">เมื่อเพิ่มแล้วจะเลือกใช้ได้ทุกงาน ผู้ดูแลระบบแก้ไขหรือปิดใช้ได้ที่หน้าฐานข้อมูล</p>',
      buttons: [{ label: 'ยกเลิก', value: false }, { label: 'เพิ่มเข้าทะเบียน', value: true, cls: 'primary' }],
      collect: function (bg) {
        var n = bg.querySelector('#nd-name').value.trim();
        if (!n) { modalErr(bg, 'กรุณากรอกชื่อหน่วยงาน'); return false; }
        return run('apiProcAddDepartment', { dept_name: n, dept_type: bg.querySelector('#nd-type').value });
      }
    }).then(function (row) {
      if (!row || row === true) return;
      var t = A.S.ref.departments;
      if (t && !ref('departments').some(function (d) { return d.dept_id === row.dept_id; })) t.rows.push(t.cols.map(function (c) { return row[c] === undefined ? '' : row[c]; }));
      setP(k, row.dept_name);
      var el = $('f-' + k); if (el) el.value = row.dept_name;
      updateUnreg(k); renderSide();
      toast(row.existed ? 'มี "' + row.dept_name + '" ในทะเบียนอยู่แล้ว (' + row.dept_id + ')' : 'เพิ่ม "' + row.dept_name + '" เข้าทะเบียนแล้ว (' + row.dept_id + ')');
    });
  }

  // ---------- กิจกรรมจากแผนงาน: เลือกแล้วเติมข้อมูลให้ แก้ต่อได้ งานเก็บสำเนาของตัวเอง ----------
  var PL = window.PlanUI;
  function planBudget() {
    var P = E.data.proc;
    return PL && nz(P.project_id) ? PL.budget(P.project_id, LIST && LIST.rows, P.proc_id, P.status === 'void' ? 0 : itemsTotal() || num(P.budget_amount)) : null;
  }  function planHtml() {
    if (!PL) return '';
    var P = E.data.proc, id = P.project_id, p = PL.find(id);
    if (nz(id)) return '<div class="pl-on" id="plan-card"><div class="t">' + (p ? A.link('plan', id, P.activity_name || p.activity_name || id) : esc(P.activity_name || id)) + (E.canEdit ? '<button type="button" class="btn small" data-act="planchange">เปลี่ยนกิจกรรม</button><button type="button" class="btn small" data-act="planoff">ไม่ใช้กิจกรรมนี้</button>' : '') + '</div><div class="muted small">' +
      esc(p ? [PL.docName(p.project_name).replace(/^/, 'โครงการ'), 'ปีงบประมาณ ' + p.fiscal_year, p.buy_month ? 'กำหนดซื้อ ' + PL.mon(p.buy_month) : ''].filter(String).join(' · ') : 'รหัส ' + id) + '</div>' +
      (p ? '<div class="b" data-plan-budget></div>' : '<div class="small">กิจกรรมนี้ไม่อยู่ในรายการที่อนุมัติแล้ว งานนี้ยังใช้ข้อมูลเดิมที่บันทึกไว้</div>') + '</div>';
    if (!E.canEdit) return '';
    if (!PL.choices().length) return '<p class="muted small">ยังไม่มีกิจกรรมในทะเบียน พิมพ์ชื่อโครงการเองด้านล่างได้</p>';
    return '<div class="fld wide"><input class="p-in" id="f-plan" aria-label="กิจกรรม" placeholder="ค้นหากิจกรรมหรือโครงการตามแผนงาน"></div>';
  }
  var MONEY_KEYS = ['project_name', 'admin_group', 'responsible_unit', 'budget_source', 'budget_year', 'budget_amount'];
  function moneyHtml() {
    var P = E.data.proc, lack = MONEY_KEYS.filter(function (k) { return !nz(P[k]); }), open = E.det.money !== undefined ? E.det.money : (E.isNew ? !(PL && PL.choices().length) : lack.length > 0);
    return '<div id="sec-plan">' + planHtml() + '</div><details data-det="money"' + (open ? ' open' : '') + '><summary>' + (nz(P.project_id) ? 'รายละเอียดโครงการ หน่วยงาน และแหล่งงบประมาณ' : 'ไม่มีในแผนงาน ระบุโครงการและแหล่งงบประมาณเอง') + '</summary><div class="fg">' +
      fText('project_name', 'ชื่อโครงการ', { ph: 'พิมพ์เพื่อค้นหาโครงการ', help: 'ไม่ต้องพิมพ์คำว่า "โครงการ" นำหน้า', wide: true, after: leadWarn('project_name') }) +
      fText('admin_group', 'กลุ่มบริหารที่รับผิดชอบ', { ph: 'พิมพ์หรือเลือก เช่น กลุ่มบริหารงานวิชาการ', after: unregBox('admin_group') }) +
      fText('responsible_unit', 'หน่วยงานรับผิดชอบ', { ph: 'พิมพ์เพื่อค้นหา หรือพิมพ์ชื่อใหม่', after: unregBox('responsible_unit') }) +
      fText('budget_source', 'แหล่งเงิน', { ph: 'เช่น เงินบำรุงการศึกษา' }) + fText('budget_year', 'ปีงบประมาณของเงิน (พ.ศ.)', { num: true }) +
      fText('budget_amount', 'วงเงิน (บาท)', { num: true, ph: '0.00', help: 'เท่ากับยอดรวมของรายการ แก้ไขได้', after: '<span class="thd" data-baht="budget_amount"></span>' }) +
      fRadio('budget_type', 'ประเภทเงิน', [['เงินงบประมาณ', 'เงินงบประมาณ'], ['เงินนอกงบประมาณ', 'เงินนอกงบประมาณ']]) + '</div></details>';
  }

  function cut1(t) { t = String(t); return t.length > 90 ? t.substring(0, 90) + '…' : t; }
  function planPick(p) {
    var P = E.data.proc, S = E.data.specs, was = PL.find(P.project_id);
    var vals = function (x) { return { project_name: PL.docName(x.project_name), admin_group: x.admin_group, responsible_unit: x.responsible_unit, budget_source: x.budget_source, budget_year: String(x.fiscal_year || '') }; };
    var v = vals(p), old = was ? vals(was) : {}, NAMES = { project_name: 'ชื่อโครงการ', admin_group: 'กลุ่มบริหาร', responsible_unit: 'หน่วยงานรับผิดชอบ', budget_source: 'แหล่งงบประมาณ', budget_year: 'ปีงบประมาณของแหล่งเงิน' };
    // ช่องที่ผู้ใช้กรอกเองไว้แล้วและไม่ตรงกัน → ถามก่อนทับ (ค่าที่มาจากกิจกรรมเดิม หรือปีงบที่ระบบตั้งให้ ทับได้เลย)
    var clash = Object.keys(v).filter(function (k) { return nz(v[k]) && nz(P[k]) && String(P[k]) !== v[k] && String(P[k]) !== old[k] && !(k === 'budget_year' && E.isNew && !E.changed.budget_year); });
    var texts = {}; Object.keys(PLAN_TEXT).forEach(function (k) { texts[k] = planText(k, p); NAMES[k] = PLAN_TEXT[k][1]; if (texts[k].length && hasText(k) && !sameText(k, texts[k]) && !(was && sameText(k, planText(k, was)))) clash.push(k); });
    var fill = function (over) {
      setP('project_id', p.project_id); setP('activity_name', p.activity_name);
      Object.keys(v).forEach(function (k) { if (nz(v[k]) && (over || !nz(P[k]) || clash.indexOf(k) < 0)) setP(k, v[k]); });
      Object.keys(PLAN_TEXT).forEach(function (k) {
        var t = texts[k]; if (sameText(k, t) || (!t.length && !(was && planText(k, was).length && sameText(k, planText(k, was)))) || (clash.indexOf(k) >= 0 && !over)) return;
        S[k] = t.length ? t : ['']; markDirty('ข้อความ TOR'); // กิจกรรมใหม่ไม่มีข้อความ: เอาข้อความของกิจกรรมเดิมออก ไม่ให้ค้างในเอกสาร
      });
      E.undo = E.pasted = null;
      if (!nz(P.reason) || (was && P.reason === 'ใช้ในกิจกรรม' + was.activity_name)) setP('reason', 'ใช้ในกิจกรรม' + p.activity_name);
      renderStep();
    };
    if (!clash.length) { fill(true); return; }
    modal({ title: 'มีข้อมูลที่กรอกไว้แล้ว', html: '<p>ช่องเหล่านี้ไม่ตรงกับกิจกรรมที่เลือก</p><ul>' + clash.map(function (k) { return '<li>' + esc(NAMES[k]) + ': ' + esc(cut1(PLAN_TEXT[k] ? S[k].filter(nz).join(' ') : P[k])) + ' → <b>' + esc(cut1(PLAN_TEXT[k] ? texts[k].join(' ') : v[k])) + '</b></li>'; }).join('') + '</ul>',
      buttons: [{ label: 'ยกเลิก', value: null }, { label: 'คงข้อมูลที่กรอกไว้', value: 'keep' }, { label: 'ใช้ข้อมูลของกิจกรรม', value: 'over', cls: 'primary' }] })
      .then(function (x) { if (x) fill(x === 'over'); });
  }
  /** รายชื่อบุคลากร: ผู้รับผิดชอบกิจกรรมที่เลือกขึ้นก่อน */
  function planPeople() {
    var all = ref('personnel'), p = PL && PL.find(E.data.proc.project_id); if (!p) return all;
    var ids = [p.owner_person_id].concat(String(p.co_owner_ids || '').split(',')).filter(nz);
    return all.filter(function (x) { return ids.indexOf(x.person_id) >= 0; }).concat(all.filter(function (x) { return ids.indexOf(x.person_id) < 0; }));
  }

  // ---------- รายการของ: ตารางเดียว ช่องที่ใช้บางครั้งพับไว้ใต้แถว ----------
  function itemsHtml() {
    var total = itemsTotal(), n = E.data.items.length, ed = E.canEdit;
    var add = ed && !E.isNew ? '<div class="cat-in">' + (E.det.cat || !n ? catHtml() + (n ? '<div class="acts"><button type="button" class="btn small" data-act="cat">ปิดช่องค้นหา</button></div>' : '') : '<div class="acts"><button type="button" class="btn small" data-act="cat">+ เพิ่มพัสดุ</button></div>') + '</div>' : '';
    return '<div id="items-box"><div class="items" id="sec-items"><div class="it it-h" aria-hidden="true"><span></span><span>รายการ</span><span class="num">จำนวน</span><span>หน่วย</span><span class="num">ราคาต่อหน่วย</span><span class="num">รวม</span><span></span><span></span></div>' + (n ? '' : '<p class="empty">' + (E.isNew ? 'ยังไม่มีรายการ ค้นหาพัสดุทางซ้าย แล้วกด “เพิ่ม” ได้ต่อเนื่อง' : 'ยังไม่มีรายการ') + '</p>') + E.data.items.map(function (it, i) {
      var f = function (k, l, c, ph) { return '<div class="fld"><input class="p-in ' + (c || '') + '"' + (/num/.test(c) ? ' inputmode="decimal"' : '') + ' data-it="' + i + '" data-ik="' + k + '" aria-label="' + l + ' รายการที่ ' + (i + 1) + '" placeholder="' + esc(ph || '') + '" value="' + esc(it[k]) + '"' + (k === 'description' ? ' title="' + esc(it[k]) + '"' : '') + dis() + '></div>'; };
      var open = E.det['it' + i];
      return '<div class="itw"><div class="it"><span class="no">' + (i + 1) + '</span>' + f('description', 'รายการ', 'item-desc', 'ชื่อพัสดุ') + f('qty', 'จำนวน', 'num') + f('unit', 'หน่วย', 'item-unit', 'ชุด') + f('unit_price', 'ราคาต่อหน่วย', 'num', '0.00') +
        '<span class="num amt" data-amt="' + i + '">' + money(num(it.qty) * num(it.unit_price)) + '</span><button type="button" class="tx" data-act="itx" data-i="' + i + '" aria-expanded="' + !!open + '" title="ราคากลาง การบันทึกเข้าคลัง และครุภัณฑ์">' + (open ? 'ปิด' : 'อื่น ๆ') + '</button>' + (ed ? '<button type="button" class="rm" data-itrm="' + i + '" title="ลบรายการนี้" aria-label="ลบรายการที่ ' + (i + 1) + '">×</button>' : '<span></span>') + '</div>' +
        '<div class="lk-t" data-miss="' + i + '" hidden></div><div class="hint" data-hint="' + i + '"' + (it._hint ? '' : ' hidden') + '>' + esc(it._hint || '') + '</div>' +
        (open ? '<div class="itx"><div class="buy">' +
        '<div class="fld"><label>ราคากลางต่อหน่วย</label>' + f('std_price', 'ราคากลางต่อหน่วย', 'num', 'เท่ากับราคาต่อหน่วย') + '</div>' +
        '<div class="flags"><label><input type="checkbox" data-it="' + i + '" data-ik="post_to_ledger"' + (it.post_to_ledger === 'N' ? ' checked' : '') + dis() + '> ไม่บันทึกเข้าคลัง เช่น ค่าบริการ</label>' +
        '<label><input type="checkbox" data-it="' + i + '" data-ik="is_asset"' + (it.is_asset === 'Y' ? ' checked' : '') + dis() + '> เป็นครุภัณฑ์</label>' + (nz(it.description) ? A.link('item', window.LinkUI.itemKey(it), 'ดูประวัติราคาของพัสดุนี้') : '') + '</div></div></div>' : '') + '</div>';
    }).join('') + '</div>' + (n ? '<div class="it-f"><div class="totals"><div>รวม <span class="muted" id="tot-n"></span> <b id="tot">' + money(total) + '</b> บาท</div><div class="txt" id="tot-t"></div><div class="txt" id="tot-v"></div></div></div><div class="it-reg" id="it-reg" hidden></div>' + lotHtml() : '') + add + '</div>';
  }
  /** ใบสั่งซื้อและใบเบิกแยกทีละรายการเสมอ ยกเว้นติ๊กว่าซื้อเป็นชุดเดียว */
  function lotHtml() {
    var on = isLot();
    return '<div class="lot"><label><input type="checkbox" id="f-lot" data-lot' + (on ? ' checked' : '') + dis() + '> ซื้อเป็นชุดเดียว</label><span class="muted small">' + (on ? 'ใบสั่งซื้อและใบเบิกจะแสดงเป็นบรรทัดเดียวตามนี้' : 'หากไม่เลือก ใบสั่งซื้อและใบเบิกจะแสดงทีละรายการ') + '</span>' +
      (on ? '<div class="fg">' + fText('po_line_desc', 'ชื่อชุดในใบสั่งซื้อ', { ph: val('subject') || 'ใช้ชื่องาน' }) + fText('po_line_qty', 'จำนวน', { num: true, ph: '1' }) + fText('po_line_unit', 'หน่วย', { ph: 'ชุด' }) + '</div>' : '') + '</div>';
  }
  /** รายละเอียดสำหรับไปซื้อ: ยี่ห้อ รุ่น หมายเหตุ เห็นทุกแถวพร้อมกัน ไม่ลงเอกสารราชการ · Tab ไปช่องถัดไป Enter ลงแถวถัดไป */
  function buyHtml() {
    var a = E.data.items, tag = E.isNew ? 'section' : 'div', d = E.docs.SHOP;
    return '<' + tag + ' id="buy-box" class="' + (E.isNew ? 'q ' : '') + 'buyx"' + (a.length ? '' : E.isNew ? ' hidden' : '') + '>' + (E.isNew ? '<h3>ข้อมูลประกอบการจัดซื้อ <span class="muted">(ไม่บังคับ)</span></h3>' : '') +
      '<div class="bt-top"><p class="muted small">' + (E.isNew ? 'ข้อมูลส่วนนี้ไม่ปรากฏในเอกสารราชการ แต่จะแสดงในบัญชีรายการจัดซื้อ ซึ่งเป็นเอกสารใช้ภายใน' : 'ข้อมูลส่วนนี้ไม่ปรากฏในเอกสารราชการ แต่จะแสดงในบัญชีรายการจัดซื้อ ซึ่งเป็นเอกสารใช้ภายใน') + '</p>' + (E.isNew ? '' : '<span id="shop-lk">' + shopHtml() + '</span>') + '</div>' +
      (a.length ? '<div class="bt"><div class="bt-r bt-h" aria-hidden="true"><span></span><span>พัสดุ</span><span>ยี่ห้อ</span><span>รุ่นหรือคุณลักษณะ</span><span>หมายเหตุถึงผู้จัดซื้อ</span></div>' + a.map(function (it, i) {
        var f = function (k, l, c) { return '<div class="fld"><input class="p-in ' + (c || '') + '" data-it="' + i + '" data-ik="' + k + '" aria-label="' + l + ' รายการที่ ' + (i + 1) + '" value="' + esc(it[k]) + '"' + dis() + '></div>'; };
        return '<div class="bt-w"><div class="bt-r"><span class="no">' + (i + 1) + '</span><span class="bn" data-bn="' + i + '"></span>' + f('brand', 'ยี่ห้อ', 'item-brand') + f('model', 'รุ่นหรือคุณลักษณะ') + f('buy_note', 'หมายเหตุ') + '</div>' + (BR ? BR.wantHtml(it.wish_id) : '') + '<div class="bt-x" data-brand-x="' + i + '"></div></div>';
      }).join('') + '</div>' : '<p class="muted">กรุณาระบุรายการพัสดุก่อน</p>') + '</' + tag + '>';
  }
  /** ใบรายการไปซื้อ: ปุ่มทำ และลิงก์ฉบับที่ทำไว้ */
  function shopHtml() {
    var d = E.docs.SHOP, on = GEN[genKey(E.data.proc.proc_id, 'shop')], can1 = canWrite() && E.data.proc.status !== 'void' && hasItem();
    return (d ? docLinks(d) : '') + (can1 ? '<button type="button" class="btn small" data-shop' + (on ? ' disabled' : '') + '>' + (on ? 'กำลังจัดทำ…' : d ? 'จัดทำบัญชีรายการจัดซื้อใหม่' : 'จัดทำบัญชีรายการจัดซื้อ') + '</button>' : '');
  }
  function vendorHtml() {
    var v = E.data.vendor, total = itemsTotal(), q = E.data.quote, open = E.det.quote !== undefined ? E.det.quote : nz(q.offered_price) || nz(q.agreed_price);
    return '<div class="fld wide" id="sec-vendor"><input class="p-in" id="f-vendor" aria-label="ร้านค้า" placeholder="พิมพ์ชื่อร้านค้า แล้วเลือก" value="' + esc(v ? v.vendor_name + (v.branch ? ' สาขา ' + v.branch : '') : '') + '"' + dis() + '></div>' +
      (v ? '<div class="vcard"><span>' + esc([v.address, v.subdistrict ? 'ตำบล' + v.subdistrict : '', v.district ? 'อำเภอ' + v.district : '', v.province ? 'จังหวัด' + v.province : '', v.postcode].filter(nz).join(' ') || 'ยังไม่มีที่อยู่') +
        '</span><span class="muted">โทร ' + esc(v.phone || '-') + ' · เลขผู้เสียภาษี ' + esc(v.tax_id || '-') + '</span>' + A.link('vendor', v.vendor_id, 'ดูงานทั้งหมดของร้านค้านี้') + '</div>' : '') +
      (E.canEdit && can('addVendor') ? '<div class="acts"><button type="button" class="btn small" data-act="newvendor">+ เพิ่มร้านค้าใหม่</button>' + (v ? '<button type="button" class="btn small" data-act="editvendor">แก้ไขข้อมูลร้านค้านี้</button>' : '') + '</div>' : '') +
      '<details data-det="quote"' + (open ? ' open' : '') + '><summary>ราคาที่ร้านค้าเสนอหรือตกลงไม่เท่ากับยอดรวม</summary><div class="fg"><div class="fld"><label for="f-q-off">ราคาที่ร้านค้าเสนอ (บาท)</label><input class="p-in num" id="f-q-off" data-q="offered_price" inputmode="decimal" placeholder="' + money(total) + '" value="' + esc(q.offered_price) + '"' + dis() + '></div>' +
      '<div class="fld"><label for="f-q-agr">ราคาที่ตกลงซื้อ (บาท)</label><input class="p-in num" id="f-q-agr" data-q="agreed_price" inputmode="decimal" placeholder="' + money(total) + '" value="' + esc(q.agreed_price) + '"' + dis() + '></div></div></details>';
  }
  function names(kind) { return E.data.committees[kind].map(personName).filter(nz).join(', '); }
  function dsum(k) { return nz(val(k)) ? thDate(val(k)) : 'ยังไม่มีวันที่'; }
  function days(k, u) { return val(k) + ' ' + u; }
  /** เรื่องที่ต้องตอบ: ขั้น ชื่อ คำบนปุ่มหน้าแรก กุญแจของกฎที่เรื่องนี้ดูแล สรุปบรรทัดเดียว และช่องกรอก */
  var TOPICS = [
    { id: 'what', step: 1, title: 'รายการพัสดุ', todo: 'ระบุรายการพัสดุ', keys: ['@items', 'subject', 'reason'], sum: function () { return val('subject') + ' · รวม ' + money(itemsTotal()) + ' บาท'; },
      body: function () { return itemsHtml() + '<div class="fg">' + fText('subject', 'ชื่องาน ใช้ในเอกสารทุกแบบ', { wide: true, ph: SUBJ_PH, after: '<span class="say" data-say></span>' + leadWarn('subject') }) + fArea('reason', 'เหตุผลความจำเป็น', { ph: 'เช่น ใช้ในการจัดการเรียนการสอน' }) + '</div>' +
        '<details data-det="short"' + (E.det.short || nz(val('subject_short')) ? ' open' : '') + '><summary>ใช้ชื่อสั้นในคำสั่งและ TOR</summary><div class="fg">' + fText('subject_short', 'ชื่อแบบสั้น', { wide: true, help: 'เว้นว่างได้ โปรแกรมจะใช้ชื่องาน', after: leadWarn('subject_short') }) + '</div></details>'; } },
    { id: 'buy', step: 1, title: 'ข้อมูลประกอบการจัดซื้อ', todo: '', keys: [], free: true, sum: function () {
      var a = E.data.items.filter(function (i) { return nz(i.description); }), n = a.filter(function (i) { return nz(i.brand) || nz(i.model) || nz(i.buy_note); }).length;
      return (n ? 'ระบุยี่ห้อหรือคุณลักษณะแล้ว ' + n + ' จาก ' + a.length + ' รายการ' : 'ยังไม่ได้ระบุยี่ห้อหรือคุณลักษณะ (ไม่บังคับ)') + ' · ไม่ปรากฏในเอกสารราชการ'; }, body: buyHtml },
    { id: 'money', step: 1, title: 'แหล่งงบประมาณ', todo: 'เลือกแหล่งงบประมาณ', keys: MONEY_KEYS, sum: function () { return [val('activity_name') || 'โครงการ' + val('project_name'), val('budget_source'), 'วงเงิน ' + money(num(val('budget_amount'))) + ' บาท'].filter(nz).join(' · '); }, body: moneyHtml },
    { id: 'tor', step: 1, title: 'กรรมการกำหนด TOR', todo: 'เลือกกรรมการ TOR', keys: ['@tor3'], sum: function () { return names('TOR'); }, body: function () { return '<div id="sec-tor3">' + slots('TOR') + '</div>'; } },
    { id: 'order', step: 1, title: 'คำสั่งแต่งตั้ง', todo: 'ระบุเลขที่คำสั่ง', keys: ['tor_order_no', 'tor_memo_date'], sum: function () { return 'เลขที่ ' + val('tor_order_no') + ' ลงวันที่ ' + dsum('tor_order_date'); },
      body: function () { return '<div class="fg">' + fText('tor_order_no', 'เลขที่คำสั่ง', { ph: 'เช่น 486', help: 'จากทะเบียนคำสั่งของโรงเรียน' }) + fDate('tor_order_date', 'วันที่ลงคำสั่ง') + fDate('tor_memo_date', 'วันที่บันทึกขอแต่งตั้ง', { help: 'วันที่ของขั้นอื่นเสนอตามวันนี้' }) + '</div>' + redate(); } },
    { id: 'text', step: 1, title: 'ข้อความใน TOR', todo: 'ระบุคุณลักษณะ', keys: ['@spec', '@bg', '@obj'], sum: function () { return E.data.specs.spec.filter(nz).join(' · '); },
      body: function () { return (E.draftNote ? '<p class="note1">' + esc(E.draftNote) + '</p>' : '') + (E.canEdit ? '<div class="acts"><button type="button" class="btn small" data-act="specnames">ใช้ชื่อรายการเป็นคุณลักษณะ</button><button type="button" class="btn small" data-act="copytext">ใช้ข้อความจากงานเดิม</button></div><p class="muted small">วัสดุทั่วไป เช่น กระดาษ ใช้ชื่อรายการได้ ส่วนครุภัณฑ์หรือพัสดุเฉพาะทาง ให้ระบุคุณลักษณะเอง</p>' : '') +
        '<div class="fld wide" id="sec-spec"><span class="lb">คุณลักษณะของพัสดุ</span>' + plist('spec', 'บรรทัด', 'เช่น ขนาด A4 ความหนา 80 แกรม', 1) + '</div><div class="fld wide" id="sec-bg"><span class="lb">ความเป็นมา</span><div id="src-background">' + srcHtml('background') + '</div>' + plist('background', 'ย่อหน้า', 'ระบุความเป็นมาหรือเหตุผลความจำเป็นที่ต้องจัดซื้อ', 2) + '</div>' +
        '<div class="fld wide" id="sec-obj"><span class="lb">วัตถุประสงค์</span><div id="src-objective">' + srcHtml('objective') + '</div>' + plist('objective', 'ข้อ', 'เช่น เพื่อใช้ในการจัดการเรียนการสอน', 1) + '</div>' +
        '<details data-det="spt"' + (E.det.spt || nz(E.data.specs.spec_title) ? ' open' : '') + '><summary>กำหนดหัวข้อเอกสารแนบท้ายเอง</summary><div class="fld wide"><label for="f-spec_title">หัวข้อรายละเอียดงาน</label><span class="help">เว้นว่างได้ โปรแกรมจะใช้ชื่องาน</span><input class="p-in" id="f-spec_title" data-spt="1" value="' + esc(E.data.specs.spec_title) + '"' + dis() + '></div></details>'; } },
    { id: 'cond', step: 1, title: 'เงื่อนไขการซื้อ', todo: 'ตรวจเงื่อนไข', keys: ['price_validity_days', 'delivery_days', 'warranty_years', 'repair_days', 'price_source'], sum: function () { return 'ส่งมอบภายใน ' + days('delivery_days', 'วัน') + ' · รับประกัน ' + days('warranty_years', 'ปี') + ' · ยืนราคา ' + days('price_validity_days', 'วัน'); },
      body: function () { return '<div class="fg">' + fText('delivery_days', 'ส่งมอบพัสดุภายใน (วัน)', { num: true }) + fText('warranty_years', 'รับประกัน (ปี)', { num: true }) + fText('price_validity_days', 'ยืนราคาไม่น้อยกว่า (วัน)', { num: true }) + fText('repair_days', 'ซ่อมแซมแล้วเสร็จภายใน (วัน)', { num: true }) +
        fRadio('price_source', 'ที่มาของราคากลาง', PRICE_SOURCES.map(function (s) { return [s, s.replace(' /จาก', ' หรือ')]; }), { wide: true }) + fText('ref_price', 'ราคากลางรวม (บาท)', { num: true, ph: money(itemsTotal()), help: 'เว้นว่าง = เท่ากับยอดรวม', after: '<span class="thd" data-baht="ref_price"></span>' }) + '</div>'; } },
    { id: 'vendor', step: 2, title: 'ร้านค้า', todo: 'เลือกร้านค้า', keys: ['@vendor'], later: 'ยังไม่ได้เลือก ต้องระบุก่อนขั้นสั่งซื้อ', sum: function () { var v = E.data.vendor, q = E.data.quote; return v ? v.vendor_name + (v.branch ? ' สาขา ' + v.branch : '') + ' · ตกลงซื้อ ' + money(num(q.agreed_price) || itemsTotal()) + ' บาท' : ''; }, body: vendorHtml },
    { id: 'reqdate', step: 2, title: 'วันที่รายงานขอซื้อ', todo: 'ระบุวันที่ขอซื้อ', keys: ['request_date'], sum: function () { return dsum('request_date'); }, body: function () { return '<div class="fg">' + fDate('request_date', 'วันที่รายงานขอซื้อ', { help: 'ใช้กำหนดปีงบประมาณของเลขที่ขอซื้อ' }) + '</div>'; } },
    { id: 'ic', step: 3, title: 'กรรมการตรวจรับ', todo: 'เลือกผู้ตรวจรับ', keys: ['@ic3'], sum: function () { return names('INSPECT'); }, body: function () { return '<div id="sec-ic3">' + slots('INSPECT') + '</div>'; } },
    { id: 'egp', step: 3, title: 'ข้อมูลจากระบบ e-GP', todo: 'ระบุเลข e-GP', keys: ['egp_project_no'], sum: function () { return 'เลขที่โครงการ ' + val('egp_project_no') + (nz(val('egp_contract_no')) ? ' · เลขคุมสัญญา ' + val('egp_contract_no') : ''); },
      body: function () { var auto = 'ซื้อ' + String(val('subject') || '…').replace(/^ซื้อ/, '') + ' จำนวน ' + lineCount() + ' รายการ'; return '<div class="fg">' + fText('egp_project_no', 'เลขที่โครงการใน e-GP', { ph: 'ตัวเลข 11 หลัก', help: 'พิมพ์ในใบสั่งซื้อและใบตรวจรับ' }) + fText('egp_contract_no', 'เลขคุมสัญญาใน e-GP', { ph: 'ตัวเลข 12 หลัก', help: 'พิมพ์ในใบสั่งซื้อและใบตรวจรับ หากยังไม่มี เว้นว่างไว้ก่อนได้' }) + fText('egp_project_name', 'ชื่องานที่บันทึกไว้ใน e-GP', { wide: true, ph: auto, help: 'พิมพ์ในใบสั่งซื้อข้อ 2 ที่เดียว เว้นว่างได้ โปรแกรมจะใช้ชื่องานนี้คือ “' + auto + '” ระบุเองเฉพาะเมื่อชื่อที่บันทึกไว้ใน e-GP ไม่เหมือนกัน' }) + '</div>'; } },
    { id: 'dates', step: 3, title: 'วันที่ในเอกสาร 5 แบบ', todo: 'ระบุวันที่เอกสาร', keys: ['result_date', 'inspect_order_date', 'announce_date', 'contract_notice_date', 'po_date'], sum: function () { return 'ใบสั่งซื้อ ' + dsum('po_date') + ' · ครบกำหนดส่งมอบ ' + (nz(val('po_date')) ? thDate(addDays(val('po_date'), num(val('delivery_days')))) : '-'); },
      body: function () { return '<div class="fg">' + fDate('result_date', 'รายงานผลการพิจารณา') + fDate('inspect_order_date', 'คำสั่งแต่งตั้งผู้ตรวจรับ') + fDate('announce_date', 'ประกาศผู้ชนะ') + fDate('contract_notice_date', 'หนังสือแจ้งลงนามในสัญญา') + fDate('po_date', 'ใบสั่งซื้อ') +
        '<div class="fld"><span class="lb">ครบกำหนดส่งมอบ</span><div class="ro" id="due">-</div></div></div>' + redate(); } },
    { id: 'po', step: 3, title: 'กำหนดทำสัญญา', todo: 'ระบุกำหนดทำสัญญา', keys: ['contract_sign_days'], sum: function () { return 'ทำสัญญาภายใน ' + days('contract_sign_days', 'วัน') + ' · ใบสั่งซื้อ' + (isLot() ? 'เป็นชุดเดียว' : 'แสดงทีละรายการ'); },
      body: function () { return '<div class="fg">' + fText('contract_sign_days', 'กำหนดให้มาทำสัญญาภายใน (วัน)', { num: true }) + '<div class="fld"><span class="lb">รายการในใบสั่งซื้อและใบเบิก</span><div class="ro">' + (isLot() ? 'ซื้อเป็นชุดเดียว' : 'แสดงทีละรายการ') + ' <button type="button" class="btn ghost small" data-act="tolot">เปลี่ยนที่รายการพัสดุ</button></div></div></div>'; } },
    { id: 'recv', step: 4, title: 'วันที่ตรวจรับ', todo: 'ระบุวันที่ตรวจรับ', keys: ['inspection_date'], sum: function () { return dsum('inspection_date'); },
      body: function () { return '<div class="fg">' + fDate('inspection_date', 'วันที่กรรมการตรวจรับจริง', { help: 'โปรแกรมเสนอวันที่ไว้ล่วงหน้า โปรดแก้ไขให้ตรงกับวันจริง' }) + '</div>' + (E.canEdit ? '<div class="acts"><button type="button" class="btn small" data-act="today" data-k="inspection_date">ใช้วันนี้</button></div>' : '') +
        '<p class="muted small">ผู้ตรวจรับ: ' + esc(names('INSPECT') || 'ยังไม่ได้เลือก') + '</p>'; } },
    { id: 'egpi', step: 4, title: 'เลขคุมตรวจรับ e-GP', todo: '', keys: ['egp_inspect_no'], opt: true, sum: function () { return val('egp_inspect_no') || 'ยังไม่ได้ระบุ (ไม่บังคับ) เขียนเพิ่มบนเอกสารได้'; }, body: function () { return '<div class="fg">' + fText('egp_inspect_no', 'เลขคุมตรวจรับใน e-GP', { help: 'พิมพ์ในใบตรวจรับ หากยังไม่มี เว้นว่างได้ เอกสารจะเว้นเส้นประไว้ให้กรอก' }) + '</div>'; } },
    { id: 'who', step: 5, title: 'ผู้เบิก', todo: 'เลือกผู้เบิก', keys: ['requester_id', 'dept'], sum: function () { return personName(val('requester_id')) + ' · ' + val('dept'); },
      body: function () { return '<div class="fg"><div class="fld">' + lab('requester_id', 'ชื่อผู้เบิก') + '<input class="p-in person" id="f-requester" data-req="1" placeholder="พิมพ์ชื่อแล้วเลือก" value="' + esc(personName(val('requester_id'))) + '"' + dis() + '>' +
        '<div class="who" data-who="req">' + (val('requester_id') ? '✓ ' + esc(personPos(val('requester_id'))) : '') + '</div><div id="src-req">' + reqSrc() + '</div></div>' + fText('dept', 'กลุ่มงานหรือกลุ่มสาระ', { ph: 'เช่น วิชาการ', after: '<div id="src-dept">' + deptSrc() + '</div>' }) + '</div>'; } },
    { id: 'issue', step: 5, title: 'วันที่เบิก', todo: 'ระบุวันที่เบิก', keys: ['issue_date'], sum: function () { return dsum('issue_date') + (nz(val('issue_quarter')) ? ' · ไตรมาส ' + val('issue_quarter') : ''); },
      body: function () { return '<div class="fg">' + fDate('issue_date', 'วันที่เบิก', { help: 'ปกติวันเดียวกับวันตรวจรับ' }) + fText('issue_quarter', 'ไตรมาส', { num: true, help: 'คำนวณจากวันที่เบิก แก้ไขได้' }) + fText('issue_doc_no', 'เลขที่ใบเบิก', { help: 'เว้นว่างได้ เขียนเพิ่มบนเอกสาร' }) + '</div>'; } }
  ];
  function redate() { return E.canEdit ? '<div class="acts"><button type="button" class="btn small" data-act="redate">คำนวณวันที่ทุกขั้นใหม่จากวันที่บันทึกขอแต่งตั้ง</button></div>' : ''; }
  function topic(id) { return TOPICS.filter(function (t) { return t.id === id; })[0]; }
  function topicOf(key) { return TOPICS.filter(function (t) { return t.keys.indexOf(key) >= 0; })[0]; }
  var OWN = { 2: '@proc_no', 3: '@inspect_no' };
  /** ข้อที่ยังขาดของขั้นนี้ (ไม่นับเลขที่ซึ่งได้ตอนกดยืนยัน) */
  function missStep(step, J) { return missing(stepDef(step).forms, J).filter(function (x) { return x.key !== '@proc_no' && x.key !== '@inspect_no'; }); }
  /** รวมเป็นเรื่อง ตามลำดับบนหน้าจอ */
  function missTopics(step, J) {
    var ids = {}; missStep(step, J).forEach(function (x) { var t = topicOf(x.key); if (t) ids[t.id] = 1; });
    return TOPICS.filter(function (t) { return ids[t.id]; });
  }
  function lackKeys(J) { var o = {}; missing(PROC_ALL_FORMS(), J).forEach(function (x) { o[x.key] = 1; }); return o; }
  function stIdx(J) { return META.statusOrder.indexOf(J.data.proc.status); }
  function stepDone(n, J) {
    J = J || E; if (J.data.proc.status === 'void') return false;
    var s = stepDef(n), i = stIdx(J);
    return s.confirmTo ? META.statusOrder.indexOf(s.confirmTo) <= i : i >= 1 || s.forms.every(function (f) { return J.docs[f]; });
  }
  function curStep(J) { for (var n = 1; n <= META.steps.length; n++) if (!stepDone(n, J)) return n; return META.steps.length; }

  function renderStep() {
    if (!E) return;
    if (E.isNew) return renderNew();
    if (E.step === 5) step5Defaults(); if (E.open === 'text') textDefaults();
    REQ = reqKeys(E.step);
    var P = E.data.proc, s = stepDef(E.step), ro = !E.canEdit, mid = $('ed-mid'), top0 = mid.scrollTop, L = lackKeys();
    $('ed-head').innerHTML = headHtml(L) + '<div id="brand-leak"></div>';
    $('ed-body').innerHTML = TOPICS.filter(function (t) { return t.step === E.step; }).map(function (t) {
      var on = E.open === t.id;
      return '<section class="rw" data-tp="' + t.id + '"><button type="button" class="rh" data-top="' + t.id + '" aria-expanded="' + on + '"><i></i><b>' + esc(t.title) + '</b><span class="sm"></span><u></u></button>' + (on ? '<div class="rb">' + t.body() + (E.canEdit ? '<div class="acts nx"><button type="button" class="btn small" data-act="nextrow"></button></div>' : '') + '</div>' : '') + '</section>';
    }).join('');
    Array.prototype.forEach.call($('ed-body').querySelectorAll('textarea'), autoGrow);
    bindStep(); refreshComputed(); syncRows(L);
    $('ed-body').hidden = !isForm(); $('ed-docs').hidden = isForm();
    mid.scrollTop = top0;
    sideNow();
  }
  /** หัวหน้ากลาง: อยู่ขั้นไหนจากทั้งหมด ทำไปแล้วกี่เรื่อง จบขั้นนี้ได้เอกสารอะไร */
  function headHtml(L) {
    var P = E.data.proc, s = stepDef(E.step), ro = !E.canEdit, T = TOPICS.filter(function (t) { return t.step === E.step && !t.free && !t.opt; }), N = needNow(), left = T.filter(function (t) { return N[t.id]; }).length;
    var say = P.status === 'void' ? 'งานนี้ถูกยกเลิก เหตุผล: ' + P.void_reason : isDraft() && P.status === 'draft' && E.canEdit ? draftText(E.draft, true) : ro ? (E.elsewhere ? 'งานนี้อยู่ที่เครื่องหลัก' + (A.S.mainName ? ' (' + A.S.mainName + ')' : '') + ' เครื่องนี้ดูข้อมูลได้อย่างเดียว' : locked() ? 'เครื่องนี้ดูข้อมูลได้อย่างเดียว' : canWrite() ? 'งานที่' + META.status[P.status] + ' แก้ไขได้เฉพาะหัวหน้าเจ้าหน้าที่ ดูและจัดทำเอกสารซ้ำได้' : 'ดูได้อย่างเดียว')
      : stepDone(E.step) ? 'ขั้นนี้เสร็จสิ้นแล้ว ยังเปิดดูและแก้ไขได้' : left ? 'ข้อมูลที่ต้องกรอก ' + T.length + ' เรื่อง เหลืออีก ' + left + ' เรื่อง' : 'ข้อมูลครบแล้ว กดปุ่มทางขวาเพื่อจัดทำเอกสาร';
    return '<h3 id="ed-hh">' + esc(s.name) + '<small>ขั้นที่ ' + E.step + ' จาก ' + META.steps.length + '</small></h3><p class="muted" id="ed-say">' + esc(say) + '</p>';
  }
  function drawHead() { var a = $('ed-say'); if (!a || !isForm()) return; var t = document.createElement('div'); t.innerHTML = headHtml(); var x = t.querySelector('#ed-say').textContent; if (a.textContent !== x) a.textContent = x; }
  /** หัวของแต่ละเรื่อง: ครบหรือยัง และสรุป (ไม่แตะช่องที่กำลังพิมพ์) */
  function syncRows(L) {
    L = L || lackKeys(); var N = needNow();
    Array.prototype.forEach.call($('ed-body').querySelectorAll('.rw'), function (el) {
      var t = topic(el.getAttribute('data-tp')), lack = t.keys.some(function (k) { return L[k]; }), on = E.open === t.id, soft = lack && (!!t.later || !N[t.id] || !E.canEdit);
      el.classList.toggle('no', lack && !soft); el.classList.toggle('later', soft); el.classList.toggle('on', on);
      var blank = !lack && t.opt && !nz(val(t.keys[0])), h = el.firstChild, s = on ? '' : lack ? (t.later || lackText(t, N[t.id])) : t.sum();
      if (blank) el.classList.toggle('later', E.canEdit); el.classList.toggle('free', !!t.free);
      h.querySelector('i').textContent = t.free ? '·' : lack ? (soft ? '○' : '!') : blank ? '○' : '✓'; if (h.querySelector('.sm').textContent !== s) h.querySelector('.sm').textContent = s;
      h.querySelector('u').textContent = on ? 'ปิด' : !E.canEdit ? 'ดู' : lack ? 'กรอก' : 'แก้ไข';
      var nx = el.querySelector('[data-act=nextrow]'); if (nx) { var n = nextOf(L); nx.textContent = n ? 'เรื่องต่อไป: ' + n.title : 'ปิดเรื่องนี้'; }
    });
  }
  /** บอกว่าขาดช่องไหน คนทำงานไม่ต้องไล่หาเอง · เรื่องที่เอกสารขั้นนี้ยังไม่ใช้ ขึ้นเป็นสีเทาว่าใช้ตอนไหน */
  function lackText(t, need) {
    var a = [], when = 0;
    missing(PROC_ALL_FORMS()).forEach(function (x) { if (t.keys.indexOf(x.key) < 0) return; if (x.key !== '@items') a.push(x.key === 'reason' ? 'เหตุผลความจำเป็น' : x.label); var st = META.steps.filter(function (s) { return s.forms.indexOf(x.form) >= 0; })[0]; if (st && (!when || st.step < when)) when = st.step; });
    if (t.id === 'what') E.data.items.forEach(function (x) { if (!nz(x.description)) return a.push('ชื่อพัสดุ'); if (!(num(x.qty) > 0)) a.push('จำนวน'); if (!nz(x.unit)) a.push('หน่วย'); if (!nz(x.unit_price)) a.push('ราคา'); });
    a = a.filter(function (x, n) { return a.indexOf(x) === n; });
    if (t.id === 'tor' || t.id === 'ic') return 'ยังเลือกกรรมการไม่ครบ' + (!need && when > E.step ? ' (ใช้ในขั้น' + stepDef(when).name + ')' : '');
    return (a.length && a.length < 4 ? 'ยังขาด' + a.join(' และ') : 'ยังไม่ครบ') + (!need && when > E.step ? ' (ใช้ในขั้น' + stepDef(when).name + ')' : '');
  }
  function needNow() { var o = {}; missTopics(E.step).forEach(function (t) { o[t.id] = 1; }); return o; }
  /** เรื่องต่อไป: เรื่องที่เอกสารขั้นนี้ต้องใช้มาก่อน แล้วค่อยเรื่องที่ใช้ขั้นหน้า */
  function nextOf(L) {
    L = L || lackKeys(); var N = needNow(), a = TOPICS.filter(function (t) { return t.step === E.step && t.id !== E.open && t.keys.some(function (k) { return L[k]; }); });
    return a.filter(function (t) { return N[t.id]; })[0] || a[0] || null;
  }
  function nextRow() { var n = nextOf(); openTopic(n ? n.id : ''); if (!n) { var g = $('act-main'); if (g) g.focus(); } }
  /** เปิดเรื่องเดียว เรื่องอื่นยุบ แล้ววางเคอร์เซอร์ที่ช่องแรกที่ยังว่าง */
  function openTopic(id, noFocus) {
    // เลื่อนให้เห็นเรื่องที่เปิดก่อน แล้วค่อยเริ่มขยับ (ระหว่างขยับ ตำแหน่งที่วัดได้ยังไม่ใช่ที่จริง)
    FX.shift($('ed-body'), 'data-tp', function () {
      E.open = id; renderStep(); var el = id && $('ed-body').querySelector('[data-tp="' + id + '"]'); if (!el) return;
      var m = $('ed-mid'), r = el.getBoundingClientRect(), mr = m.getBoundingClientRect(), top = mr.top + $('ed-head').offsetHeight; // หัวของขั้นติดอยู่บนสุดเสมอ
      if (r.bottom > mr.bottom || r.top < top) m.scrollTop += Math.min(r.top - top, r.bottom - mr.bottom + 16);
    });
    if (id) FX.enter($('ed-body').querySelector('[data-tp="' + id + '"] .rb'), 'down');
    var el = id && $('ed-body').querySelector('[data-tp="' + id + '"]'); if (!el) return;
    if (noFocus) return;
    var f = Array.prototype.filter.call(el.querySelectorAll('.rb input:not([type=radio]):not([type=checkbox]),.rb textarea,.rb select'), function (x) { return x.offsetParent && !x.disabled; });
    var t = f.filter(function (x) { return x.classList.contains('need'); })[0] || f.filter(function (x) { return !x.value; })[0] || f[0]; if (t && E.canEdit) { t.focus({ preventScroll: true }); }
  }
  /** เข้าขั้นนี้ครั้งแรก: เปิดเรื่องที่ยังขาด · ขั้นตรวจรับ/เบิกเปิดเรื่องแรกให้ตรวจ */
  function openFirst(quiet) {
    var n = !isForm() ? null : nextOf(), done = stepDone(E.step);
    if (!n && !done && E.step >= 4) n = TOPICS.filter(function (t) { return t.step === E.step; })[0];
    openTopic(n && !(done && n.later === undefined && !E.canEdit) ? n.id : '', quiet);
  }
  /** กรรมการของงานล่าสุดที่เลือกชุดนี้ไว้ครบ: หาไว้ก่อน จะได้บอกบนจอว่าเป็นชื่อใคร จากงานไหน */
  function findLast(kind) {
    var J = E, o = J.last = J.last || {}; if (o[kind]) return o[kind];
    var rows = LIST ? LIST.rows.filter(function (r) { return r.proc_id !== J.data.proc.proc_id && r.status !== 'void'; }).slice(0, 15) : [], i = 0;
    var step = function () {
      if (i >= rows.length) return null;
      var r = rows[i++];
      return run('apiProcGet', r.proc_id, { log: false }).then(function (d) { var a = fromServer(d).committees[kind]; return a.every(nz) && a.every(personName) ? { name: String(r.subject || r.proc_id).replace(/^⏳ /, ''), a: a } : step(); }, step);
    };
    return (o[kind] = Promise.resolve().then(step));
  }
  function drawLast() {
    Array.prototype.forEach.call($('ed-body').querySelectorAll('[data-last]'), function (el) {
      var k = el.getAttribute('data-last'), b = el.parentNode.querySelector('[data-act=lastcm]');
      findLast(k).then(function (x) { el.textContent = x ? 'งานล่าสุด “' + x.name + '”: ' + x.a.map(personName).join(', ') : ''; b.hidden = !x; el.parentNode.hidden = !x && !el.parentNode.querySelector('[data-act=sametor]'); });
    });
  }
  function lastCommittee(kind) {
    var J = E;
    findLast(kind).then(function (x) { if (!x || E !== J) return; J.data.committees[kind] = x.a.slice(); markDirty('กรรมการ'); renderStep(); });
  }

  // ---------- ราคา/ยี่ห้อล่าสุดจากงานในระบบใหม่ ----------
  var HIST = null;
  function loadHist() {
    return run('apiProcPriceHistory').then(function (h) { HIST = h || {}; }).catch(function () { HIST = HIST || {}; });
  }
  function itemKey(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function histOf(row) {
    if (!HIST || !row) return null;
    var h = (row.item_code && HIST['C:' + row.item_code]) || HIST['N:' + itemKey(row.description)] || null;
    return h && h.proc_id === E.data.proc.proc_id ? null : h; // ไม่นับงานนี้เอง
  }
  /** เติมหน่วย/ราคา/ยี่ห้อล่าสุด เฉพาะช่องที่ว่าง — คืน true ถ้ามีการเติม */
  function fillFromHistory(row) {
    var h = histOf(row); if (!h) { row._hint = ''; return false; }
    var did = false;
    if (!nz(row.unit) && h.unit) { row.unit = h.unit; did = true; }
    // ระบุยี่ห้อไว้แล้วและไม่ตรงกับครั้งก่อน: ไม่เอาราคาของยี่ห้ออื่นมาใส่
    var same = !nz(row.brand) || itemKey(row.brand) === itemKey(h.brand);
    if (!nz(row.unit_price) && same) { row.unit_price = String(h.price); did = true; }
    if (!nz(row.brand) && h.brand) { row.brand = h.brand; did = true; }
    if (!nz(row.model) && h.model && same) { row.model = h.model; did = true; }
    row._hint = 'ซื้อครั้งล่าสุด ' + money(h.price) + ' บาท' + (h.unit ? 'ต่อ' + h.unit : '') + (h.brand ? ' ยี่ห้อ ' + h.brand : '') +
      (/\//.test(h.job) ? ' เลขที่ ' + h.job : ' งานร่าง') + (h.date ? ' เมื่อ ' + thWhen(h.date, true) : '') + (did ? ' กรอกให้แล้ว แก้ไขได้' : '');
    return did;
  }

  /** ราคากลางที่ใส่ไว้ในทะเบียนพัสดุ (หน่วยเดียวกันเท่านั้น) · ที่กรอกเองไว้ในงานไม่ถูกทับ · เปลี่ยนเป็นพัสดุอื่นแล้วราคาที่เติมให้หายไปด้วย */
  function fillRefPrice(row, it) {
    if (nz(row._std) && String(row.std_price) === String(row._std)) row.std_price = '';
    row._std = '';
    if (!it || !(num(it.ref_price) > 0) || nz(row.std_price) || itemKey(it.unit) !== itemKey(row.unit)) return;
    row.std_price = row._std = String(it.ref_price);
    row._hint = [row._hint, 'ราคากลางในทะเบียน ' + money(num(it.ref_price)) + ' บาทต่อ' + it.unit + ' (' + it.ref_price_source + ') ระบบเติมให้แล้ว แก้ไขได้ที่ปุ่ม อื่น ๆ'].filter(nz).join(' · ');
  }

  // ---------- พัสดุที่ยังไม่มีในทะเบียน: ทำงานต่อได้ เพิ่มเข้าทะเบียนเมื่อไรก็ได้ ----------
  function unlisted() {
    var names = {}; ref('items').forEach(function (i) { names[itemKey(i.item_name)] = 1; });
    return E.data.items.filter(function (r) { return nz(r.description) && !nz(r.item_code) && r.post_to_ledger !== 'N' && !names[itemKey(r.description)]; });
  }
  function regLine() {
    var el = $('it-reg'); if (!el) return;
    var n = E.canEdit && can('addItem') ? unlisted().length : 0, h = n ? '<span>' + (n === E.data.items.length ? (n === 1 ? 'รายการนี้' : 'ทั้ง ' + n + ' รายการ') : n + ' รายการ') + 'ยังไม่มีในทะเบียนพัสดุ</span><button type="button" class="btn small" data-act="toreg">เพิ่มเข้าทะเบียน</button><span class="muted small">ไม่บังคับ ดำเนินงานต่อได้ตามปกติ</span>' : '';
    el.hidden = !n; if (el.__h !== h) { el.__h = h; el.innerHTML = h; }
  }
  /** ไล่ทีละรายการ: มีของเดียวกันอยู่แล้ว = ใช้รายการเดิม · ไม่มี = เพิ่มใหม่ได้รหัส · ชื่อในเอกสารของงานคงเดิม */
  function toRegister() {
    var J = E, list = unlisted(), n = 0, step = function (k) {
      if (k >= list.length || E !== J) return Promise.resolve();
      var row = list[k];
      return window.ItemUI.form({ job: { name: row.description, unit: row.unit, no: k + 1, of: list.length, cat: row.is_asset === 'Y' ? (ref('categories').filter(function (c) { return /ครุภัณฑ์/.test(String(c.type) + String(c.cat_name)); })[0] || {}).cat_code : '' } }).then(function (r) {
        var it = r && (r.link || r); if (it && it.item_code) { row.item_code = String(it.item_code); if (!nz(row.unit)) row.unit = it.unit; fillRefPrice(row, it); n++; }
        return step(k + 1);
      });
    };
    return step(0).then(function () { if (!n || E !== J) return; markDirty('รายการพัสดุ'); redrawItems(-1); toast('ระบุรหัสพัสดุแล้ว ' + n + ' รายการ'); });
  }

  // ---------- ผูกเหตุการณ์ ----------
  function bindItems(body) {
    if (!E.canEdit) return;
    // รายการพัสดุ
    Array.prototype.forEach.call(body.querySelectorAll('.item-desc'), function (el) {
      var i = Number(el.getAttribute('data-it'));
      var cats = {}; ref('categories').forEach(function (c) { cats[c.cat_code] = c; });
      combo(el, { source: function () { return ref('items'); }, text: function (it) { return it.item_name; }, sub: function (it) { return [it.item_code, it.unit, (cats[it.cat_code] || {}).cat_name].filter(Boolean).join(' · '); },
        onPick: function (it) {
          var row = E.data.items[i];
          row.description = it.item_name; row.item_code = it.item_code; if (!row.unit) row.unit = it.unit;
          var c = cats[it.cat_code]; if (c && /ครุภัณฑ์/.test(String(c.type) + String(c.cat_name))) row.is_asset = 'Y';
          fillFromHistory(row); fillRefPrice(row, it);
          markDirty('รายการพัสดุ'); redrawItems(-1);
        }, empty: 'ไม่มีในทะเบียน ใช้ชื่อที่พิมพ์ได้ ' });
    });
    Array.prototype.forEach.call(body.querySelectorAll('.item-unit'), function (el) {
      combo(el, { source: function () { return UNITS.map(function (u) { return { u: u }; }); }, text: function (x) { return x.u; },
        onPick: function (x) { var i = Number(el.getAttribute('data-it')); E.data.items[i].unit = x.u; el.value = x.u; markDirty('รายการพัสดุ'); renderSide(); } });
    });
    Array.prototype.forEach.call(body.querySelectorAll('.item-brand'), function (el) {
      var i = Number(el.getAttribute('data-it'));
      combo(el, { source: function () {
        var row = E.data.items[i], id = E.data.proc.proc_id, l = BR ? BR.refs(row, id).map(function (x, n) { return { b: x.r.brand, m: [x.r.model, x.r.spec].filter(nz).join(' '), n: n, s: [money(num(x.r.price)) + ' บาท' + (x.r.unit ? 'ต่อ' + x.r.unit : ''), x.r.shop].filter(nz).join(' · ') }; }) : [], h = histOf(row);
        (h ? h.brands : []).forEach(function (b) { if (!l.some(function (x) { return itemKey(x.b) === itemKey(b); })) l.push({ b: b, s: 'เคยซื้อ' }); });
        return l;
      }, text: function (x) { return [x.b, x.m].filter(nz).join(' '); }, sub: function (x) { return x.s; },
        onPick: function (x) {
          if (x.n !== undefined) BR.applyRef(E.data.items[i], x.n, E.data.proc.proc_id); else E.data.items[i].brand = x.b;
          el.value = E.data.items[i].brand; markDirty('รายการพัสดุ'); redrawItems(-1);
        }, hideEmpty: true });
    });
    var bt = body.querySelector('.bt'); // Enter = ช่องเดียวกันของแถวถัดไป กรอกไล่ลงได้โดยไม่ต้องใช้เมาส์
    if (bt) bt.onkeydown = function (e) {
      if (e.key !== 'Enter' || e.defaultPrevented || !e.target.hasAttribute('data-ik')) return; e.preventDefault();
      var nx = bt.querySelector('[data-it="' + (Number(e.target.getAttribute('data-it')) + 1) + '"][data-ik="' + e.target.getAttribute('data-ik') + '"]'); if (nx) { nx.focus(); nx.select(); }
    };
  }
  function bindStep() {
    var body = $('ed-body');
    body.oninput = onInput; body.onchange = onInput; body.onpaste = onPaste;
    body.onclick = onClick;
    if (!body.__tg) { body.__tg = 1; body.addEventListener('toggle', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-det'); if (k && E) E.det[k] = e.target.open; }, true); }
    if (A.dates) A.dates.enhance(body);
    if (!E.canEdit) return;
    // ช่องค้นหาโครงการ / หน่วยงาน / กลุ่มงาน
    var pj = $('f-project_name');
    if (pj) combo(pj, { source: function () { var s = {}; return ref('projects').filter(function (p) { var k = p.project_name; if (s[k]) return false; s[k] = 1; return true; }); }, text: function (p) { return p.project_name; }, sub: function (p) { return p.responsible_unit || ''; },
      onPick: function (p) {
        var nm = PL ? PL.docName(p.project_name) : p.project_name; setP('project_name', nm); pj.value = nm;
        if (p.responsible_unit && !val('responsible_unit')) setP('responsible_unit', p.responsible_unit);
        if (p.budget_source && !val('budget_source')) setP('budget_source', p.budget_source);
        renderStep();
      }, empty: 'ไม่พบในทะเบียนโครงการ พิมพ์ชื่อโครงการเองได้' });
    var pl = $('f-plan');
    if (pl) combo(pl, { source: function () { return PL.choices(); }, text: function (p) { return p.activity_name; },
      sub: function (p) { var b = PL.budget(p.project_id, LIST && LIST.rows, E.data.proc.proc_id, 0); return [p.project_id, 'ปีงบประมาณ ' + p.fiscal_year, PL.docName(p.project_name).replace(/^/, 'โครงการ'), 'คงเหลือ ' + PL.money(b.left)].join(' · '); },
      extra: function (p) { return [p.admin_group, p.owner_name].join(' '); }, onPick: planPick, empty: 'ไม่พบกิจกรรมที่อนุมัติแล้ว พิมพ์ชื่อโครงการเองได้ในส่วนโครงการและแหล่งเงิน' });
    ['admin_group', 'responsible_unit', 'dept'].forEach(function (k) {
      var el = $('f-' + k); if (!el) return;
      combo(el, {
        source: function () { return ref('departments').filter(function (d) { return k !== 'admin_group' || d.dept_type === 'กลุ่มบริหาร'; }); },
        text: function (d) { return d.dept_name; }, sub: function (d) { return d.dept_type; },
        onPick: function (d) { if (k === 'dept') { E.deptClear = false; E.deptAuto = shortDept(d.dept_name) === autoDept(); setTimeout(function () { if ($('src-dept')) $('src-dept').innerHTML = deptSrc(); }, 0); } setP(k, k === 'dept' ? shortDept(d.dept_name) : d.dept_name); el.value = val(k); updateUnreg(k); renderSide(); },
        hideEmpty: k !== 'dept', empty: 'ไม่พบ พิมพ์เองได้' });
    });
    // บุคคล
    Array.prototype.forEach.call(body.querySelectorAll('input.person'), function (el) {
      combo(el, { source: planPeople, text: function (p) { return p.full_name; }, sub: function (p) { return [p.position_title || p.staff_type, p.dept].filter(String).join(' · '); },
        onPick: function (p) {
          el.value = p.full_name;
          if (el.getAttribute('data-req')) { E.reqAuto = p.person_id === chair(); E.reqClear = false; setP('requester_id', p.person_id); $('src-req').innerHTML = reqSrc(); body.querySelector('[data-who="req"]').innerHTML = '✓ ' + esc(p.position_title || ''); }
          else {
            var k = el.getAttribute('data-cm'), i = Number(el.getAttribute('data-i'));
            var dup = E.data.committees[k].indexOf(p.person_id);
            if (dup >= 0 && dup !== i) { toast('บุคคลนี้อยู่ในคณะกรรมการชุดนี้แล้ว', true); el.value = personName(E.data.committees[k][i]); return; }
            E.data.committees[k][i] = p.person_id; markDirty('กรรมการ');
            body.querySelector('[data-who="' + k + i + '"]').innerHTML = '✓ ' + esc(p.position_title || '');
          }
          renderSide();
        }, empty: 'ไม่พบชื่อนี้ในทะเบียนบุคลากร' });
    });
    if ($('ct-q') && !E.isNew) bindCat(body);
    bindItems(body); drawLast();
    // พิมพ์ชื่อเอง (ไม่เลือกจากทะเบียน): ออกจากช่องแล้วลองหาราคาล่าสุดจากชื่อที่ตรงกัน
    if (!body.__fo) body.addEventListener('focusout', body.__fo = function (e) {
      var t = e.target; if (!E || !t.classList || !t.classList.contains('item-desc')) return;
      var row = E.data.items[Number(t.getAttribute('data-it'))];
      // รอให้การเลือกจากรายการ (ถ้ามี) ทำงานก่อน
      setTimeout(function () {
        if (E && row && !row.item_code && E.data.items.indexOf(row) >= 0 && fillFromHistory(row)) { markDirty('รายการพัสดุ'); redrawItems(-1); }
      }, 200);
    });
    var vf = $('f-vendor');
    if (vf) combo(vf, { source: function () { return ref('vendors'); }, text: function (v) { return v.vendor_name + (v.branch ? ' สาขา ' + v.branch : ''); },
      sub: function (v) { return [v.vendor_id, v.province, v.tax_id].filter(String).join(' · '); },
      onPick: function (v) { E.data.vendor = v; setP('vendor_id', v.vendor_id); renderStep(); }, empty: can('addVendor') ? 'ไม่พบ กด "เพิ่มร้านค้าใหม่" ด้านล่าง' : 'ไม่พบร้านค้านี้ในทะเบียน' });
  }  function setP(k, v) { if (E.data.proc[k] !== v) { E.data.proc[k] = v; markDirty(k); } }
  /** ทุกการแก้: บันทึกเองหลังหยุดพิมพ์ครู่หนึ่ง (งานใหม่ยังไม่บันทึกจนกว่าจะกดสร้าง) */
  function markDirty(what) {
    if (!E.isNew && !canWrite()) return; // เครื่องนี้ดูได้อย่างเดียว
    E.dirty = true; E.changed[what] = 1; E.ver = (E.ver || 0) + 1; follow();
    if (!E.isNew) { E.touch[E.step] = 1; if (E.open === 'what' || E.open === 'money') [2, 3, 4, 5].forEach(function (n) { E.touch[n] = 1; }); later(E); } // ของและแหล่งเงินอยู่ในเอกสารทุกขั้น
    clearTimeout(sideTimer); sideTimer = setTimeout(renderSide, 200);
  }
  function sideNow() { clearTimeout(sideTimer); renderSide(); }

  var sideTimer;
  function onInput(e) {
    var t = e.target, k = t.getAttribute('data-k');
    // ช่องข้อความรับค่าจาก "input" แล้ว — ข้าม "change" (กันค่าที่เลือกจากรายการถูกทับตอนช่องเดิมหลุดโฟกัส)
    if (e.type === 'change' && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t.type === 'text' || t.type === 'search')))) return;
    if (t.tagName === 'TEXTAREA') autoGrow(t);
    if (k) {
      if (t.type === 'radio') { if (!t.checked) return; setP(k, t.value); Array.prototype.forEach.call(t.closest('.radio-row').querySelectorAll('label'), function (l) { l.classList.toggle('on', l.contains(t)); });
      }
      else setP(k, t.value);
      if (k === 'dept') { E.deptAuto = t.value === autoDept(); E.deptClear = !nz(t.value); $('src-dept').innerHTML = deptSrc(); }
      if (k === 'budget_amount') E.autoBud = null;
      if (k === 'admin_group' || k === 'responsible_unit') updateUnreg(k);
      if (LEAD_WORD[k]) updateLead(k);
      if (t.type === 'date') {
        if (e.type === 'change') dateEffects(k);
      }
    } else if (t.hasAttribute('data-lot')) { setP('item_mode', t.checked ? 'lot' : 'split'); redrawItems(-1); if (t.checked && $('f-po_line_desc')) $('f-po_line_desc').focus(); }
    else if (t.hasAttribute('data-it')) {
      var i = Number(t.getAttribute('data-it')), ik = t.getAttribute('data-ik');
      if (t.type === 'checkbox') E.data.items[i][ik] = ik === 'post_to_ledger' ? (t.checked ? 'N' : 'Y') : (t.checked ? 'Y' : 'N');
      else { E.data.items[i][ik] = t.value; if (ik === 'description') E.data.items[i].item_code = ''; }
      markDirty('รายการพัสดุ');
    } else if (t.hasAttribute('data-sp')) {
      E.data.specs[t.getAttribute('data-sp')][Number(t.getAttribute('data-i'))] = t.value; markDirty('ข้อความ TOR'); if (E.pasted) delete E.pasted[t.getAttribute('data-sp')]; if (PLAN_TEXT[t.getAttribute('data-sp')]) srcNow(t.getAttribute('data-sp'));
    } else if (t.hasAttribute('data-spt')) { E.data.specs.spec_title = t.value; markDirty('ข้อความ TOR'); }
    else if (t.hasAttribute('data-q')) { E.data.quote[t.getAttribute('data-q')] = t.value; markDirty('ราคาที่เสนอ'); }
    else if (t.classList.contains('person') && e.type === 'input') {
      // พิมพ์ทับชื่อเดิม = ยกเลิกการเลือกจนกว่าจะเลือกใหม่
      if (t.getAttribute('data-req')) { E.reqClear = true; E.reqAuto = false; setP('requester_id', ''); $('ed-body').querySelector('[data-who="req"]').innerHTML = '<span class="notpicked">ยังไม่ได้เลือกจากรายการ</span>'; }
      else { var ck = t.getAttribute('data-cm'), ci = Number(t.getAttribute('data-i')); E.data.committees[ck][ci] = ''; markDirty('กรรมการ');
        $('ed-body').querySelector('[data-who="' + ck + ci + '"]').innerHTML = '<span class="notpicked">ยังไม่ได้เลือกจากรายการ</span>'; }
    } else if (t.id === 'f-vendor' && e.type === 'input') { if (E.data.vendor) { E.data.vendor = null; setP('vendor_id', ''); } }
    refreshComputed();
    clearTimeout(sideTimer); sideTimer = setTimeout(renderSide, 300);
  }
  function dateEffects(k) {
    var P = E.data.proc;
    if (k === 'tor_memo_date') { var n = suggestDates(P, false); if (n) { markDirty('วันที่'); renderStep();  } }
    if (k === 'inspection_date' && P.inspection_date && (!P.issue_date || P.issue_date < P.inspection_date)) { P.issue_date = P.inspection_date; }
    if (k === 'issue_date') { var q = quarterOf(P.issue_date); if (q) P.issue_quarter = String(q); }
    if (k === 'request_date' && P.proc_no && String(fyOf(P.request_date)) !== String(P.fiscal_year)) toast('วันที่นี้อยู่คนละปีงบประมาณกับเลขที่ ' + docNo(P) + ' ที่ออกไปแล้ว', true);
  }
  function onClick(e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-top')) { var tid = t.getAttribute('data-top'); if (E.open === tid) FX.shift($('ed-body'), 'data-tp', function () { E.open = ''; renderStep(); }); else openTopic(tid); return; }
    var act = t.getAttribute('data-act');
    if (t.hasAttribute('data-spadd')) { E.data.specs[t.getAttribute('data-spadd')].push(''); markDirty('ข้อความ TOR'); renderStep(); focusLast('[data-sp="' + t.getAttribute('data-spadd') + '"]'); }
    else if (t.hasAttribute('data-sprm')) { E.data.specs[t.getAttribute('data-sprm')].splice(Number(t.getAttribute('data-i')), 1); E.pasted = null; markDirty('ข้อความ TOR'); renderStep(); }
    else if (t.hasAttribute('data-itrm')) { E.data.items.splice(Number(t.getAttribute('data-itrm')), 1); E.det = Object.keys(E.det).reduce(function (o, k) { if (!/^it\d/.test(k)) o[k] = E.det[k]; return o; }, {}); markDirty('รายการพัสดุ'); redrawItems(-1); }
    else if (t.hasAttribute('data-cmadd')) { cmteChange(t.getAttribute('data-cmadd'), 'add'); }
    else if (t.hasAttribute('data-cmrm')) { cmteChange(t.getAttribute('data-cmrm'), 'rm', Number(t.getAttribute('data-i'))); }
    else if (t.hasAttribute('data-cmset')) { cmteChange(t.getAttribute('data-cmset'), t.getAttribute('data-n') === '1' ? 'one' : 'group'); }
    else if (act === 'pullwish') pullWish();
    else if (act === 'lastcm') lastCommittee(t.getAttribute('data-kind'));
    else if (act === 'copytext') copyFromJob(['tor']);
    else if (act === 'plantext') usePlanText(t.getAttribute('data-k'));
    else if (act === 'untext') unText(t.getAttribute('data-k'));
    else if (act === 'join') joinPasted(t.getAttribute('data-k'));
    else if (act === 'specnames') specFromNames();
    else if (act === 'tolot') { gotoStep(1, 'what'); var lt = $('f-lot'); if (lt) { lt.scrollIntoView({ block: 'center' }); lt.focus(); } }
    else if (t.hasAttribute('data-shop')) generate('shop');
    else if (act === 'nextrow') nextRow();
    else if (act === 'req') { var rq = t.getAttribute('data-id'); E.reqClear = false; E.reqAuto = rq === chair(); setP('requester_id', rq); renderStep(); }
    else if (act === 'dept0') { E.deptClear = false; E.deptAuto = true; setP('dept', autoDept()); renderStep(); }
    else if (act === 'nolike') { E.like = E.likeName = ''; renderNew(); }
    else if (act === 'itx') { var xi = 'it' + t.getAttribute('data-i'); E.det[xi] = !E.det[xi]; redrawItems(-1); }
    else if (act === 'cat') { E.det.cat = !E.det.cat; renderStep(); if ($('ct-q')) $('ct-q').focus(); }
    else if (act === 'today') { var td = iso(new Date()); setP(t.getAttribute('data-k'), td); dateEffects(t.getAttribute('data-k')); renderStep(); }
    else if (t.hasAttribute('data-brand-keep')) {
      t.disabled = true;
      BR.keepRow(E.data.items[Number(t.getAttribute('data-brand-keep'))], E.data.vendor, E.data.proc.request_date).then(function (r) { toast(r.result === 'older' ? 'ฐานราคามีราคาที่ใหม่กว่าอยู่แล้ว จึงไม่เปลี่ยน' : 'บันทึกเข้าฐานราคาแล้ว'); if (E && $('ed-body')) refreshComputed(); })
        .catch(function (e2) { t.disabled = false; toast(e2.message, true); });
    }
    else if (act === 'redate') {
      modal({ title: 'เสนอวันที่ใหม่ทั้งหมด?', html: '<p>ระบบจะคำนวณวันที่ทุกขั้นใหม่จากวันที่บันทึกขอแต่งตั้ง TOR (' + esc(thDate(E.data.proc.tor_memo_date)) +
        ') และ<b>เขียนทับ</b>วันที่ที่กรอกไว้</p>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'เสนอวันที่ใหม่', value: true, cls: 'primary' }] })
        .then(function (ok) { if (ok) { suggestDates(E.data.proc, true); markDirty('วันที่'); renderStep();  } });
    }
    else if (act === 'sametor') { E.data.committees.INSPECT = E.data.committees.TOR.slice(); markDirty('กรรมการ'); renderStep(); }
    else if (act === 'planoff') { var off = PL.find(E.data.proc.project_id); Object.keys(PLAN_TEXT).forEach(function (k2) { var a2 = planText(k2, off); if (a2.length && sameText(k2, a2)) E.data.specs[k2] = ['']; }); setP('project_id', ''); setP('activity_name', ''); renderStep();  }
    else if (act === 'planchange') {
      var card = $('plan-card'); card.innerHTML = '<div class="fld wide"><label for="f-plan">เปลี่ยนเป็นกิจกรรม</label><input class="p-in" id="f-plan" placeholder="พิมพ์ชื่อกิจกรรม รหัส หรือชื่อโครงการ"></div>';
      bindStep(); $('f-plan').focus();
    }
    else if (act === 'toreg') toRegister().catch(function (e2) { toast(e2.message, true); });
    else if (act === 'adddept') addDeptForm(t.getAttribute('data-k'));
    else if (act === 'newvendor') vendorForm(null);
    else if (act === 'editvendor') vendorForm(E.data.vendor);
  }
  /** เติมชื่อรายการลงในคุณลักษณะ บรรทัดละรายการ ที่เขียนไว้แล้วไม่หาย */
  function specFromNames() {
    var S = E.data.specs, have = S.spec.filter(nz), n = 0;
    E.data.items.forEach(function (i) { var t = String(i.description || '').trim(); if (t && !have.some(function (x) { return itemKey(x) === itemKey(t); })) { have.push(t); n++; } });
    if (!n) { toast(have.length ? 'มีชื่อรายการครบทุกบรรทัดแล้ว' : 'ยังไม่มีรายการพัสดุ'); return; }
    S.spec = have; markDirty('ข้อความ TOR'); renderStep(); toast('เติมคุณลักษณะ ' + n + ' บรรทัดแล้ว แก้ไขต่อได้');
  }
  function focusLast(sel) { var els = $('ed-body').querySelectorAll(sel); if (els.length) els[els.length - 1].focus(); }

  // ---------- ยี่ห้อ ราคาอ้างอิง และความต้องการของเจ้าของโครงการ (BrandUI) ----------
  var BR = window.BrandUI;
  function usedWishes() { return E.data.items.map(function (i) { return i.wish_id; }).filter(nz); }
  /** ข้อความที่จะลงเอกสาร (ไม่รวมช่องสำหรับผู้ไปซื้อ) */
  function docTexts() {
    var P = E.data.proc, S = E.data.specs, out = [['ชื่องาน', P.subject], ['ชื่อแบบสั้น', P.subject_short], ['เหตุผลความจำเป็น', P.reason], ['หัวข้อรายละเอียดงาน', S.spec_title], ['ข้อความในใบสั่งซื้อ', P.po_line_desc], ['ชื่องานที่บันทึกไว้ใน e-GP', P.egp_project_name]];
    S.background.forEach(function (t) { out.push(['ความเป็นมา', t]); }); S.objective.forEach(function (t) { out.push(['วัตถุประสงค์', t]); }); S.spec.forEach(function (t) { out.push(['รายละเอียดคุณลักษณะ', t]); });
    E.data.items.forEach(function (i, n) { out.push(['รายการที่ ' + (n + 1), i.description]); });
    return out;
  }
  function refreshBrand() {
    if (!BR || !E || !$('ed-body')) return;
    var id = E.data.proc.proc_id, body = $('ed-body'), set = function (el, h) { if (el && el.__h !== h) { el.__h = h; el.innerHTML = h; } };
    var lk = $('brand-leak'); set(lk, BR.leakHtml(BR.leaks(E.data.items, docTexts(), id), E.canEdit));
    if (lk) lk.onclick = function (e) {
      var m = e.target.closest('[data-brand-move]'); if (!m) return; var a = m.getAttribute('data-brand-move').split(':'), row = E.data.items[Number(a[0])]; if (!row) return;
      BR.moveBrand(row, a.slice(1).join(':')); markDirty('รายการพัสดุ'); if (E.isNew || E.open === 'what' || E.open === 'buy') redrawItems(-1); else renderStep(); toast('ย้าย “' + row.brand + '” ไปช่องยี่ห้อแล้ว');
    };
    Array.prototype.forEach.call(body.querySelectorAll('[data-brand-x]'), function (el) { var i = Number(el.getAttribute('data-brand-x')); var at = document.activeElement, typing = at && at.getAttribute && at.getAttribute('data-ik') === 'brand' && Number(at.getAttribute('data-it')) === i; if (E.data.items[i] && !typing) set(el, BR.keepHtml(E.data.items[i], i, E.canEdit)); });
    Array.prototype.forEach.call(body.querySelectorAll('[data-bn]'), function (el) { var it = E.data.items[Number(el.getAttribute('data-bn'))]; if (it) set(el, '<b>' + esc(it.description || 'ยังไม่ได้ระบุชื่อ') + '</b><small>' + esc([it.qty, it.unit].filter(nz).join(' ')) + '</small>'); });
    set($('shop-lk'), shopHtml());
    var b = $('wish-pull');
    if (b) { var w = BR.waiting(E.data.proc, usedWishes()), m = w.filter(function (x) { return x.mine; }).length; b.hidden = !w.length; b.textContent = 'รับจากคำขอของครู (' + (m ? m + ' ของกิจกรรมนี้' : w.length) + ')'; }
  }
  function loadBrand() { if (BR) BR.load().then(function () { if (E) refreshBrand(); }).catch(function () { /* ไม่มีเน็ต: กรอกยี่ห้อเองได้ตามปกติ */ }); }
  function pullWish() {
    BR.pickWishes(E.data.proc, usedWishes()).then(function (rows) {
      if (!rows.length) return;
      E.data.items = E.data.items.filter(function (i) { return nz(i.description); });
      var cats = {}; ref('categories').forEach(function (c) { cats[c.cat_code] = c; });
      rows.forEach(function (r) {
        var row = blankItem(); Object.keys(r).forEach(function (k) { row[k] = r[k]; });
        var it = row.item_code && ref('items').filter(function (x) { return String(x.item_code) === String(row.item_code); })[0], c = it && cats[it.cat_code];
        if (c && /ครุภัณฑ์/.test(String(c.type) + String(c.cat_name))) row.is_asset = 'Y';
        var p = BR.priceOf(row, E.data.proc.proc_id);
        if (p) { row.unit_price = String(p.price); if (!nz(row.unit)) row.unit = p.unit; } else fillFromHistory(row);
        E.data.items.push(row);
      });
      markDirty('รายการพัสดุ'); renderStep(); 
    });
  }

  /**
   * ช่องที่ยังว่าง: แดง = ต้องกรอก · เหลือง = ข้ามได้ หรือใช้ในขั้นถัดไป (เฉพาะช่องที่มีผลกับเอกสาร) · มีคำกำกับเสมอ ไม่ใช้สีอย่างเดียว
   * กรอกแล้วหายทันที
   */
  var SOFT = { egp_contract_no: 1, egp_inspect_no: 1, issue_doc_no: 1 };
  function marks() {
    var body = $('ed-body'), P = E.data.proc, lack = {}, need = {}, each = function (sel, fn) { Array.prototype.forEach.call(body.querySelectorAll(sel), fn); };
    if (E.canEdit && !E.isNew) {
      missStep(E.step).forEach(function (x) { need[x.key] = 1; });
      missing(PROC_ALL_FORMS()).forEach(function (x) { if (!lack[x.key]) lack[x.key] = META.steps.filter(function (s) { return s.forms.indexOf(x.form) >= 0; })[0]; });
    }
    var st = function (k) {
      if (!E.canEdit) return null;
      if (E.isNew) return k === 'subject' ? (nz(P.subject) ? null : ['need', 'ต้องกรอก']) : MONEY_KEYS.indexOf(k) >= 0 && !nz(P[k]) ? ['opt', 'ระบุภายหลังได้'] : null;
      if (need[k] || (lack[k] && lack[k].step <= E.step)) return ['need', 'ต้องกรอก'];
      if (lack[k]) return ['opt', 'ใช้ในขั้น' + lack[k].name];
      return SOFT[k] && !nz(P[k]) ? ['opt', 'ไม่บังคับ'] : null;
    };
    var put1 = function (el, s, at) {
      el = el.__dt || el; el.classList.toggle('need', !!s && s[0] === 'need'); el.classList.toggle('opt', !!s && s[0] === 'opt');
      at = at || el.closest('.fld'); if (!at) return;
      var h = at.querySelector('label,.lb,.role') || at, t = at.querySelector('.tg');
      if (!s) { if (t) t.remove(); return; }
      if (!t) { t = document.createElement('em'); h.appendChild(t); }
      var c = 'tg ' + s[0]; if (t.className !== c) t.className = c; if (t.textContent !== s[1]) t.textContent = s[1];
    };
    each('[data-k]', function (el) { if (el.type !== 'radio') put1(el, st(el.getAttribute('data-k'))); });
    if ($('f-plan') && !$('plan-card')) put1($('f-plan'), st('project_name'));
    each('[data-cm]', function (el) { var k = el.getAttribute('data-cm'); put1(el, nz(E.data.committees[k][Number(el.getAttribute('data-i'))]) ? null : st(k === 'TOR' ? '@tor3' : '@ic3'), el.closest('.slot')); });
    if ($('f-requester')) put1($('f-requester'), st('requester_id'));
    if ($('f-vendor')) put1($('f-vendor'), st('@vendor'));
    each('[data-sp][data-i="0"]', function (el) { var k = el.getAttribute('data-sp'); put1(el, st({ spec: '@spec', background: '@bg', objective: '@obj' }[k])); });
    each('[data-miss]', function (el) {
      var i = Number(el.getAttribute('data-miss')), it = E.data.items[i], a = [], lv = E.isNew ? 'opt' : 'need'; if (!it) return;
      [['description', 'ชื่อพัสดุ', nz(it.description)], ['qty', 'จำนวน', num(it.qty) > 0], ['unit', 'หน่วย', nz(it.unit)], ['unit_price', 'ราคาต่อหน่วย', nz(it.unit_price)]].forEach(function (x) {
        var f = body.querySelector('#items-box [data-it="' + i + '"][data-ik="' + x[0] + '"]'), bad = E.canEdit && !x[2]; if (bad) a.push(x[1]); if (f) { f.classList.toggle('need', bad && lv === 'need'); f.classList.toggle('opt', bad && lv === 'opt'); }
      });
      var t = a.length ? (E.isNew ? 'ยังไม่ได้ระบุ' : 'ต้องกรอก') + a.join(' ') + (E.isNew ? ' (ระบุภายหลังได้)' : '') : ''; el.hidden = !t; el.className = 'lk-t ' + lv; if (el.textContent !== t) el.textContent = t;
    });
  }
  function refreshComputed() {
    var P = E.data.proc, body = $('ed-body');
    if (!body) return;
    autoFill(); refreshBrand();
    Array.prototype.forEach.call(body.querySelectorAll('[data-baht]'), function (el) { var v = num(P[el.getAttribute('data-baht')]); el.textContent = v ? money(v) + ' บาท (' + bahtText(v) + ')' : ''; });
    if ($('tot')) {
      var t = itemsTotal();
      E.data.items.forEach(function (it, i) { var a = body.querySelector('[data-amt="' + i + '"]'); if (a) a.textContent = money(num(it.qty) * num(it.unit_price)); });
      if ($('tot-n')) $('tot-n').textContent = E.data.items.length + ' รายการ';
      $('tot').textContent = money(t); $('tot-t').textContent = '(' + bahtText(t) + ')';
      var bv = r2(t * 100 / 107); $('tot-v').textContent = t ? 'ก่อนภาษี ' + money(bv) + ' · ภาษีมูลค่าเพิ่ม 7% ' + money(r2(t - bv)) : '';
    }
    regLine(); marks(); if (E.isNew) renderSide();
    Array.prototype.forEach.call(body.querySelectorAll('[data-say]'), function (el) { var x = subjSay(); if (el.textContent !== x) el.textContent = x; });
    var pb = planBudget();
    if (pb) Array.prototype.forEach.call(body.querySelectorAll('[data-plan-budget]'), function (el) { el.innerHTML = PL.budgetHtml(pb); });
    if ($('due')) $('due').textContent = P.po_date && nz(P.delivery_days) ? thDate(addDays(P.po_date, num(P.delivery_days)), true) : '-';
    // ไตรมาส/วันที่ที่ถูกคำนวณ
    ['issue_quarter', 'issue_date'].forEach(function (k) { var el = $('f-' + k); if (el && document.activeElement !== el && el.value !== val(k)) el.value = val(k); });
    if (A.dates) A.dates.sync(body);
  }

  // ---------- ขั้นด้านซ้าย เอกสารด้านขวา ----------
  function formName(f) { return (A.rowsOf(A.S.ref.forms).filter(function (x) { return x.form_key === f; })[0] || {}).form_name || f; }
  function docTime(d) { var m = String(d.created_at || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/); var d0 = m && parseIso(m[1]); return d0 ? d0.getDate() + ' ' + MONS[d0.getMonth()] + ' ' + (d0.getFullYear() === new Date().getFullYear() ? '' : (d0.getFullYear() + 543) + ' ') + m[2] : ''; }
  var PDFS = {}; // งาน → { ชุดที่: { แบบ: 1 } } ที่กำลังทำ PDF อยู่เบื้องหลัง
  function pdfing(f) { var o = PDFS[E.data.proc.proc_id] || {}; return Object.keys(o).map(function (k) { return o[k]; }).filter(function (x) { return x[f]; })[0]; }
  function docState(f, d) {
    if (d.stale === true || (d.stale === undefined && E.touch[(META.steps.filter(function (s) { return s.forms.indexOf(f) >= 0; })[0] || {}).step])) return ['old', 'จัดทำเมื่อ ' + docTime(d) + ' ก่อนแก้ไขข้อมูล'];
    var p = pdfing(f); if (!d.pdf_url && p) return ['rdy', 'จัดทำแล้ว ' + docTime(d) + ' · กำลังจัดทำ PDF' + (p._all ? ' ' + (p._done || 0) + '/' + p._all : '')];
    return ['rdy', 'จัดทำแล้ว ' + docTime(d) + (d.local && !d.pdf_url ? ' · ยังไม่มี PDF' : '')];
  }
  function docLinks(d) { return d ? '<a class="btn small" target="_blank" href="' + esc(d.url || ('https://drive.google.com/file/d/' + d.file_id + '/view')) + '">Word</a>' + (d.pdf_url ? '<a class="btn small" target="_blank" href="' + esc(d.pdf_url) + '">PDF</a>' : '') : ''; }
  function docRow(f, goto) {
    var d = E.docs[f], m = missing([f]).filter(function (x) { return x.key !== '@proc_no' && x.key !== '@inspect_no'; }), t = {};
    m.forEach(function (x) { var k = topicOf(x.key); if (k) t[k.id] = k; });
    return '<div class="doc-row" data-form="' + f + '"><div class="nm">' + esc(formName(f)) + '<div class="small ' + (d ? docState(f, d)[0] : 'muted') + '">' + (d ? esc(docState(f, d)[1]) : E.elsewhere ? (stepDone(META.steps.filter(function (x) { return x.forms.indexOf(f) >= 0; })[0].step) ? 'เก็บอยู่ที่เครื่องหลัก' : 'ยังไม่ได้จัดทำ') : m.length ? (goto ? 'ยังขาด ' + Object.keys(t).map(function (k) { return '<a href="#" data-goto="' + k + '">' + esc(t[k].title) + '</a>'; }).join(', ') : 'รอข้อมูล') : 'ข้อมูลครบ') + '</div></div><div class="lk">' + docLinks(d) + '</div></div>';
  }
  function renderSide() {
    if (!E) return;
    if (E.isNew) { if ($('nw-hint')) { $('nw-hint').textContent = newHint(); $('nw-hint').className = hasItem() && !nz(E.data.proc.subject) ? 'lack' : 'muted'; $('nw-n').textContent = hasItem() ? E.data.items.length + ' รายการ รวม ' + money(itemsTotal()) + ' บาท' : ''; } return; }
    if (!$('ed-rt')) return;
    renderTop(); if (isForm()) marks();
    var P = E.data.proc, cur = curStep(E), forms = PROC_ALL_FORMS(), have = forms.filter(function (f) { return E.docs[f]; }).length;
    setHtml($('ed-steps'), META.steps.map(function (s) {
      var d = stepDone(s.step), n = missTopics(s.step).length, lack = d && !E.elsewhere ? s.forms.filter(function (f) { return !E.docs[f]; }).length : 0;
      return '<button type="button" data-step="' + s.step + '" class="sg' + (d ? ' done' : s.step === cur ? ' cur' : '') + '"' + (isForm() && s.step === E.step ? ' aria-current="step"' : '') + '><b>' + (d ? '✓' : s.step) + '</b><span>' + esc(s.name) + '<small class="' + (lack ? 'lack' : '') + '">' + (P.status === 'void' ? '' : d ? (lack ? 'เอกสารขาด ' + lack + ' แบบ' : 'เสร็จแล้ว') : s.step === cur ? (n ? 'เหลือ ' + n + ' เรื่อง' : 'พร้อมจัดทำเอกสาร') : 'ยังไม่ถึง') + '</small></span></button>';
    }).join('') + '<button type="button" id="tab-docs" data-tab="docs" class="sg docs"' + (E.tab === 'docs' ? ' aria-current="step"' : '') + '><b>≡</b><span>เอกสารทั้งหมด<small id="docs-cnt">' + (E.elsewhere || isDraft() ? 'จัดทำที่เครื่องหลัก' : 'จัดทำแล้ว ' + have + ' จาก ' + forms.length + ' แบบ') + '</small></span></button>' +
      TABS2.map(function (t) { var c = t[3](P.proc_id); return '<button type="button" data-tab="' + t[0] + '" class="sg docs"' + (E.tab === t[0] ? ' aria-current="step"' : '') + '><b>' + t[1] + '</b><span>' + t[2] + '<small>' + c + '</small></span></button>'; }).join(''));
    if (E.tab === 'docs') drawDocs(); else if (!isForm()) { var tx = TABS2.filter(function (t) { return t[0] === E.tab; })[0]; setHtml($('ed-head'), '<h3>' + tx[2] + 'ของงานนี้</h3><p class="muted">' + (E.tab === 'att' && A.S.draftMode ? 'แฟ้มแนบเก็บอยู่ที่เครื่องหลัก ดูและแนบไฟล์ของงานนี้ได้ที่เครื่องนั้น' : tx[4]) + '</p>'); $('ed-docs').onclick = null; tx[5]($('ed-docs'), P.proc_id); } else { syncRows(); drawHead(); }
    setHtml($('ed-rt'), rightHtml(cur, forms, have));
  }
  var SVG = function (d) { return '<svg class="xl" viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var TABS2 = [['att', SVG('M8 12l6.5-6.5a3 3 0 0 1 4.3 4.3L10 18.5a5 5 0 0 1-7-7L11 3.5'), 'แฟ้มแนบ', function (id) { var n = window.AttUI.count(id); return n ? n + ' ไฟล์' : 'ใบเสนอราคา ใบส่งของ ภาพ'; }, 'ลากไฟล์มาวางในหัวข้อที่ต้องการ หรือกดเพิ่มไฟล์ โปรแกรมคัดลอกไปไว้ในโฟลเดอร์ของงาน และเก็บสำเนาสำรองให้', function (el, id) { window.AttUI.draw(el, id); }],
    ['note', SVG('M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 12h5'), 'บันทึก', function (id) { var n = window.NoteUI.ofJob(id).filter(function (x) { return !x.done; }).length; return n ? n + ' รายการ' : 'จดเรื่องที่ต้องจำ'; }, 'ใช้ภายในเครื่องนี้ ไม่พิมพ์ลงเอกสาร', function (el, id) { window.NoteUI.jobBox(el, id); }]];
  function setHtml(el, h) { if (!el || el.__h === h) return; var a = document.activeElement, id = a && el.contains(a) ? a.id : ''; el.__h = h; el.innerHTML = h; if (id && $(id)) $(id).focus({ preventScroll: true }); }
  function drawDocs() {
    var make = canWrite() && E.data.proc.status !== 'void' && !isDraft() && !E.elsewhere;
    setHtml($('ed-head'), '<h3>เอกสารทั้งหมดของงานนี้</h3><p class="muted">' + (E.elsewhere || isDraft() ? 'เครื่องหลักเป็นผู้จัดทำและเก็บเอกสารของงานนี้' : 'เลือกชื่อเรื่องที่ยังขาดเพื่อกรอกข้อมูล') + '</p>');
    setHtml($('ed-docs'), META.steps.map(function (s) { return '<section class="docs-step"><h4><span>' + s.step + '. ' + esc(s.name) + '</span>' + (make ? genBtn(s.step) : '') + '</h4>' + s.forms.map(function (f) { return docRow(f, true); }).join('') + '</section>'; }).join(''));
    $('ed-docs').onclick = function (e) {
      var a = e.target.closest('[data-goto]'), g = e.target.closest('[data-gen]');
      if (a) { e.preventDefault(); var t = topic(a.getAttribute('data-goto')); gotoStep(t.step, t.id); } else if (g) generate(Number(g.getAttribute('data-gen')));
    };
  }
  function genBtn(n) {
    var on = GEN[genKey(E.data.proc.proc_id, n)], ready = !missing(stepDef(n).forms).length;
    return on ? '<button type="button" class="btn small" disabled>กำลังจัดทำ…</button>' : ready ? '<button type="button" class="btn small" data-gen="' + n + '">' + (stepDef(n).forms.some(function (f) { return E.docs[f]; }) ? 'จัดทำใหม่' : 'จัดทำเอกสาร') + '</button>' : '';
  }
  var ACT = { 1: 'จัดทำเอกสาร TOR', 2: 'ออกเลขที่ขอซื้อ และจัดทำเอกสาร', 3: 'ออกเลขคำสั่งตรวจรับ และจัดทำเอกสาร', 4: 'ยืนยันตรวจรับ และจัดทำใบตรวจรับ', 5: 'ยืนยันการเบิก และจัดทำใบเบิก' };
  function actLabel(n) { return ACT[n] + (n <= 3 ? ' ' + stepDef(n).forms.length + '\u00a0แบบ' : ''); }
  /** ปุ่มหลักมีปุ่มเดียว: ทำขั้นนี้ให้เสร็จ · เสร็จแล้วพาไปขั้นต่อไป */
  function mainAct() {
    var n = E.step, s = stepDef(n), P = E.data.proc, id = P.proc_id, cur = curStep(E), done = stepDone(n), last = META.steps.length;
    if (P.status === 'void') return null;
    if (E.busy) return { t: E.busy, off: true, spin: true };
    if (GEN[genKey(id, n)] || GEN[genKey(id, 'all')]) return { t: 'กำลังจัดทำเอกสาร', off: true, spin: true, p: 'ทำงานอื่นต่อได้ระหว่างนี้' };
    if (!canWrite()) return null;
    var m = missTopics(n);
    if (!isForm() && E.tab !== 'docs') return null;
    if (isDraft()) return draftAct(n, m);
    if (E.elsewhere) return { note: (done || E.tab === 'docs' ? 'เอกสารที่จัดทำแล้วเก็บอยู่ที่เครื่องหลัก' : 'ดำเนินการขั้นนี้ได้ที่เครื่องหลัก') + (A.S.mainName ? ' (' + A.S.mainName + ')' : '') };
    if (E.tab === 'docs') return { t: 'รวมเล่มทุกแบบที่ข้อมูลครบเพื่อพิมพ์', a: 'all', cls: 'primary', p: 'ได้ไฟล์เดียวสำหรับพิมพ์ทั้งชุด' };
    if (done) {
      var lack = s.forms.filter(function (f) { return !E.docs[f]; }).length, any = META.steps.reduce(function (c, x) { return c + (stepDone(x.step) ? x.forms.filter(function (f) { return !E.docs[f]; }).length : 0); }, 0);
      if (m.length) return { t: 'เหลืออีก ' + m.length + ' เรื่อง: ' + m[0].title, a: 'miss' };
      if (lack) return { t: 'จัดทำเอกสารที่ขาด ' + lack + ' แบบ', a: 'gen', cls: 'primary' };
      if (E.touch[n] && E.canEdit) return { t: 'จัดทำเอกสารขั้นนี้ใหม่', a: 'gen', cls: 'primary', p: 'มีการแก้ไขข้อมูลหลังจัดทำเอกสาร ฉบับที่จัดทำไว้ยังเป็นข้อมูลเดิม', next: n < last };
      if (n < last) return { t: 'ไปยังขั้น' + stepDef(n + 1).name, a: 'next', cls: 'primary', re: true };
      return any ? { t: 'จัดทำเอกสารที่ขาด ' + any + ' แบบ', a: 'all', cls: 'primary', p: 'บางขั้นยังไม่ได้จัดทำเอกสาร' } : { t: 'รวมเล่มทั้งชุดเพื่อพิมพ์', a: 'all', cls: 'primary', re: true };
    }
    if (n > cur && n >= 3) return { t: 'ดำเนินการขั้น' + stepDef(cur).name + ' ให้เสร็จก่อน', a: 'cur', p: 'กรอกข้อมูลของขั้นนี้ไว้ล่วงหน้าได้' };
    if (m.length) return { t: 'เหลืออีก ' + m.length + ' เรื่อง: ' + m[0].title, a: 'miss', p: 'เมื่อข้อมูลครบ ปุ่มนี้จะเป็น “' + actLabel(n) + '”' };
    if (!E.canEdit) return null;
    var fd = n === 4 ? P.inspection_date : n === 5 ? P.issue_date : '';
    return { t: actLabel(n), a: 'finish', cls: 'primary', w: fd && fd > iso(new Date()) ? 'วันที่' + (n === 4 ? 'ตรวจรับ' : 'เบิก') + 'ที่ระบุไว้ยังไม่ถึง (' + thDate(fd) + ') หากได้รับพัสดุแล้ว โปรดแก้ไขเป็นวันจริงก่อน' : '', p: n === 4 ? 'เมื่อยืนยันแล้ว แก้ไขได้เฉพาะหัวหน้าเจ้าหน้าที่' : n === 5 ? 'เมื่อยืนยันแล้ว งานนี้เสร็จสิ้น' : '' };
  }
  /** งานร่าง: กรอกให้ครบ แล้วเครื่องหลักรับไปออกเลขและจัดทำเอกสาร */
  function draftAct(n, m) {
    var d = E.draft, say = draftText(d, true); if (E.tab === 'docs') return { note: 'เครื่องหลักจัดทำเอกสารหลังรับงานร่างนี้' };
    if (m.length && E.canEdit) return { t: 'เหลืออีก ' + m.length + ' เรื่อง: ' + m[0].title, a: 'miss', p: say };
    return n < 3 ? { t: 'ไปยังขั้น' + stepDef(n + 1).name, a: 'next', cls: 'primary', p: 'ข้อมูลขั้นนี้ครบแล้ว ' + say } : { note: 'กรอกข้อมูลล่วงหน้าได้ ' + say };
  }
  function rightHtml(cur, forms, have) {
    var n = E.step, s = stepDef(n), P = E.data.proc, a = mainAct(), h = '';
    if (E.saveErr) h += '<div class="banner bad">บันทึกไม่สำเร็จ: ' + esc(E.saveErr) + '<div class="acts"><button type="button" class="btn small" data-r="save">ลองอีกครั้ง</button></div></div>';
    if (!isForm() && E.tab !== 'docs') return h + '<h4>เอกสารของขั้นนี้</h4>' + s.forms.map(function (f) { return docRow(f); }).join('');
    if (E.tab === 'docs' && (E.elsewhere || isDraft())) h += '<h4>ทั้งชุด</h4>'; else if (E.tab === 'docs') h += '<h4>ทั้งชุด</h4><p class="muted">จัดทำแล้ว ' + have + ' จาก ' + forms.length + ' แบบ</p>';
    else {
      if (n === 2 && docNo(P)) h += '<div class="numb">เลขที่ขอซื้อ<b>' + esc(docNo(P)) + '</b></div>';
      if (n === 3 && P.inspect_order_no) h += '<div class="numb">คำสั่งตรวจรับ<b>พ ' + esc(P.inspect_order_no) + '</b></div>';
      h += '<h4>เอกสารของขั้นนี้</h4>' + s.forms.map(function (f) { return docRow(f); }).join('');
    }
    var inn = (n <= 3 && hasItem()) || E.docs.SHOP ? '<div class="inn"><h4>บัญชีรายการจัดซื้อ</h4><p class="small ' + (E.docs.SHOP ? docState('SHOP', E.docs.SHOP)[0] : 'muted') + '">' + (E.docs.SHOP ? esc(docState('SHOP', E.docs.SHOP)[1]) : 'เอกสารใช้ภายใน แสดงยี่ห้อและหมายเหตุถึงผู้จัดซื้อ') + '</p><div class="sh">' + shopHtml() + '</div></div>' : '';
    if (!a) return h + inn;
    if (a.note) return h + '<div class="go"><p class="muted">' + esc(a.note) + '</p></div>' + inn;
    return h + '<div class="go"><button type="button" id="act-main" class="btn big ' + (a.cls || '') + '" data-r="' + (a.a || '') + '"' + (a.off ? ' disabled' : '') + '>' + (a.spin ? '<span class="spin" aria-hidden="true"></span>' : '') + esc(a.t) + '</button>' + (a.w ? '<p class="note1 small">' + esc(a.w) + '</p>' : '') + (a.p ? '<p class="muted small">' + esc(a.p) + '</p>' : '') +
      (a.next ? '<button type="button" class="btn" data-r="next">ไปยังขั้น' + esc(stepDef(n + 1).name) + '</button>' : '') + (a.re && isForm() ? '<button type="button" class="btn ghost small" data-r="gen">จัดทำเอกสารขั้นนี้ใหม่</button>' : '') + '</div>' + inn;
  }
  function rightClick(e) {
    if (e.target.closest('[data-shop]')) return generate('shop');
    var b = e.target.closest('[data-r]'); if (!b || b.disabled) return; var a = b.getAttribute('data-r');
    if (a === 'save') save(E);
    else if (a === 'miss') { var m = missTopics(E.step)[0]; if (m) { if (m.step !== E.step) gotoStep(m.step, m.id); else openTopic(m.id); } }
    else if (a === 'next') gotoStep(E.step + 1);
    else if (a === 'cur') gotoStep(curStep(E));
    else if (a === 'gen') generate(E.step);
    else if (a === 'all') generate('all');
    else if (a === 'finish') finish();
  }

  // ================================================================ บันทึก / ยืนยัน / ออกเอกสาร
  // ช่องที่ระบบกำหนด (ไม่ใช่ช่องที่ผู้ใช้กรอก) — รับค่าจากเซิร์ฟเวอร์เสมอหลังบันทึก
  var SYS_FIELDS = ['proc_id', 'rev', 'status', 'proc_no', 'fiscal_year', 'total_amount', 'due_date', 'updated_at', 'updated_by', 'created_at', 'created_by', 'inspect_order_no', 'folder_id', 'void_reason'];
  /**
   * รับผลการบันทึก: ถ้าระหว่างบันทึกผู้ใช้ไม่ได้แก้อะไรเพิ่ม (ver ไม่เปลี่ยน) รับค่าทั้งหมด
   * ถ้าแก้เพิ่มแล้ว รับเฉพาะช่องที่ระบบกำหนด และยังถือว่า "มีการแก้ไขที่ยังไม่บันทึก"
   */
  function applySaved(J, proc, ver0) {
    var clean = ver0 === undefined || (J.ver || 0) === ver0;
    Object.keys(proc).forEach(function (k) {
      if (!clean && SYS_FIELDS.indexOf(k) < 0) return;
      var v = proc[k] === null || proc[k] === undefined ? '' : String(proc[k]);
      J.data.proc[k] = /_date$/.test(k) && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.substring(0, 10) : v;
    });
    J.base = String(proc.rev || '0'); J.isNew = false; J.saveErr = false;
    if (/^L\d/.test(String(proc.proc_id || ''))) { J.draft = Object.assign({}, J.draft, { state: 'wait', reply: '', error: '' }); J.canVoid = true; }
    if (clean) { J.dirty = false; J.changed = {}; refreshStale(J); }
    J.savedAt = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    patchList(J); patchHist(J);
  }
  // ---------- บันทึกอัตโนมัติ ----------
  var SAVING = {}, saveT = null; // รหัสงาน → การบันทึกที่ยังไม่จบ
  function later(J) { clearTimeout(saveT); saveT = setTimeout(function () { save(J); }, 800); if (A.saved) A.saved('busy'); }
  function flush(J) { clearTimeout(saveT); return J && !J.isNew && (J.dirty || J.saving) ? save(J) : Promise.resolve(true); }
  function save(J) {
    J = J || E; clearTimeout(saveT);
    if (!canWrite()) { J.dirty = false; return Promise.resolve(true); }
    if (J.saving) return J.saving.then(function () { return J.dirty ? save(J) : !J.saveErr; });
    if (!J.dirty) return Promise.resolve(true);
    if (!nz(J.data.proc.subject)) { J.saveErr = 'กรุณาระบุชื่องาน'; if (J === E) renderSide(); if (A.saved) A.saved('err'); return Promise.resolve(false); }
    var ver0 = J.ver || 0, id = J.data.proc.proc_id;
    if (A.saved) A.saved('busy');
    var p = J.saving = run('apiProcSave', toPayload(J)).then(function (proc) {
      J.saving = null; applySaved(J, proc, ver0);
      if (A.saved) A.saved(J.dirty ? 'busy' : 'ok');
      if (J.dirty) { if (J === E) later(J); else save(J); }
      if (J === E) renderSide();
      return true;
    }).catch(function (e) {
      J.saving = null; J.saveErr = e.message; if (A.saved) A.saved('err');
      if (J === E) renderSide(); else toast('บันทึก “' + (J.data.proc.subject || 'งาน') + '” ไม่สำเร็จ: ' + e.message, true);
      if (J === E && /ถูกแก้โดย/.test(e.message)) modal({ title: 'งานนี้มีข้อมูลใหม่กว่าที่เห็น', html: '<p>' + esc(e.message) + '</p><p class="muted small">เปิดฉบับล่าสุดแล้ว สิ่งที่แก้ไขหลังจากนั้นจะหายไป</p>', buttons: [{ label: 'ยังไม่เปิด', value: false }, { label: 'เปิดฉบับล่าสุด', value: true, cls: 'primary' }] })
        .then(function (v) { if (v) { J.dirty = false; J.saveErr = false; openJob(id, { step: J.step }); } });
      return false;
    });
    if (id) { SAVING[id] = p; p.then(function () { if (SAVING[id] === p) delete SAVING[id]; }); }
    return p;
  }
  // ปิดหน้าต่างตอนยังบันทึกไม่จบ: บันทึกให้เสร็จก่อนแล้วปิดเอง · บันทึกไม่ได้ ครั้งที่สองปิดได้
  var closing = false;
  window.addEventListener('beforeunload', function (e) {
    if (closing || !E || E.isNew || !(E.dirty || E.saving)) return;
    e.preventDefault(); e.returnValue = '';
    flush(E).then(function (ok) { closing = true; if (ok) window.close(); else toast('บันทึกไม่สำเร็จ ปิดอีกครั้งถ้าไม่ต้องการสิ่งที่แก้ไขล่าสุด', true); });
  });

  /** ราคาล่าสุด: ใส่รายการของงานที่เพิ่งบันทึก (ไม่ต้องโหลดใหม่จากเซิร์ฟเวอร์) */
  function patchHist(J) {
    if (!HIST) return;
    var P = J.data.proc;
    if (P.status === 'void') return;
    var date = String(P.request_date || P.tor_memo_date || P.updated_at || '').substring(0, 10);
    var job = P.proc_no ? P.proc_no + '/' + P.fiscal_year : P.proc_id;
    J.data.items.forEach(function (i) {
      if (!nz(i.description) || !(num(i.unit_price) > 0)) return;
      var rec = { price: num(i.unit_price), unit: i.unit || '', brand: i.brand || '', model: i.model || '', date: date, job: job, proc_id: P.proc_id };
      ['N:' + itemKey(i.description)].concat(nz(i.item_code) ? ['C:' + i.item_code] : []).forEach(function (k) {
        var old = HIST[k], brands = old && old.brands ? old.brands.slice() : [];
        if (rec.brand && brands.indexOf(rec.brand) < 0) brands.push(rec.brand);
        if (!old || old.proc_id === P.proc_id || !old.date || date >= old.date) { rec.brands = brands; HIST[k] = JSON.parse(JSON.stringify(rec)); }
        else old.brands = brands;
      });
    });
  }

  // ---------- ทำขั้นนี้ให้เสร็จ: บันทึก ออกเลข ยืนยัน แล้วทำเอกสาร ในปุ่มเดียว ----------
  function setBusy(J, msg) { J.busy = msg; if (J === E) renderSide(); }
  function finish() {
    var J = E, n = J.step; if (J.busy || missTopics(n).length) return;
    if (n === 1) { generate(1); return; }
    if (n >= 4) { confirmStep(J, n); return; }
    var pb = planBudget(), over = pb && pb.left < 0 ? '<div class="banner warn">งานนี้ทำให้<b>เกินงบของกิจกรรม ' + PL.money(-pb.left) + ' บาท</b> (งบ ' + PL.money(pb.total) + ' งานอื่นใช้ ' + PL.money(pb.used) + ' งานนี้ ' + PL.money(pb.self) + ')</div>' : '';
    var what = n === 2 ? 'เลขที่ขอซื้อ' : 'เลขคำสั่งตรวจรับ';
    run('apiProcNextNo', n).then(function (r) { return r && r.text ? r.text : ''; }, function () { return ''; }).then(function (no) {
      if (E !== J) return null;
      return modal({ title: no ? 'ออก' + what + ' ' + (n === 3 ? 'พ ' : '') + no + ' ให้งานนี้' : 'ออก' + what + 'ให้งานนี้', html: over + '<p>เลขที่ออกแล้วเรียกคืนไม่ได้ และจะอยู่ในเอกสารทุกแบบของขั้นนี้</p>', buttons: [{ label: 'ยังไม่ออก', value: false }, { label: 'ออกเลขและจัดทำเอกสาร', value: true, cls: 'primary' }] });
    }).then(function (ok) { if (ok) confirmStep(J, n); });
  }
  function confirmStep(J, n) {
    if (J.busy) return;
    clearTimeout(saveT); setBusy(J, 'กำลังบันทึก');
    (J.saving || Promise.resolve()).then(function () { clearTimeout(saveT); return run('apiProcConfirm', toPayload(J), n); }).then(function (res) {
      J.busy = ''; applySaved(J, res.proc); if (A.saved) A.saved('ok');
      if (!res.confirmed) { if (J === E) { renderStep(); modal({ title: 'บันทึกแล้ว แต่ยังยืนยันไม่ได้', html: '<ul>' + res.missing.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' }); } return; }
      if (J === E) { E.open = ''; renderStep(); }
      generate(n, J);
    }).catch(function (e) { setBusy(J, ''); toast(e.message, true); });
  }
  // เอกสารทำเบื้องหลัง ไปหน้าอื่นได้ทันที · อยู่ที่งานเดิม ผลขึ้นที่แผงขวา ไปที่อื่นแล้ว แจ้งที่มุมขวาล่าง (app.js)
  var GEN = {};
  function genKey(id, which) { return id + ':' + which; }
  function genOn(id, which, on) { if (which === 'shop') setTimeout(function () { if (E && $('shop-lk')) refreshBrand(); }, 0); if (on) GEN[genKey(id, which)] = true; else delete GEN[genKey(id, which)]; if (E && !E.isNew && E.data.proc.proc_id === id) renderSide(); }
  function generate(which, J0) {
    var J = J0 || E, id = J.data.proc.proc_id;
    if (GEN[genKey(id, which)]) return;
    genOn(id, which, true);
    flush(J).then(function (ok) {
      if (!ok) { genOn(id, which, false); return; }
      // ทำไม่สำเร็จ = เอกสารยังเป็นฉบับก่อนแก้ ปุ่มต้องยังบอกให้ทำใหม่
      var was = Object.assign({}, J.touch), back = function () { Object.keys(was).forEach(function (k) { if (which === 'all' || k === String(which)) J.touch[k] = 1; }); };
      if (which === 'all') Object.keys(J.touch).forEach(function (k) { delete J.touch[k]; }); else delete J.touch[which];
      return run('apiProcGenerate', id, which).then(function (r) {
        Object.keys(r.docs || {}).forEach(function (k) { J.docs[k] = Object.assign({}, r.docs[k], J.docs[k] && J.docs[k].run === r.docs[k].run ? { pdf_url: J.docs[k].pdf_url || r.docs[k].pdf_url } : {}); });
        J.folderUrl = r.folderUrl || J.folderUrl; if (r.folderId) J.data.proc.folder_id = r.folderId;
        INFO[id] = info(J, J.data.proc.updated_at);
        genOn(id, which, false); if (VIEW === 'home') renderList();
      }).catch(function () { back(); genOn(id, which, false); }); // ข้อผิดพลาดแจ้งที่การ์ดมุมจอแล้ว
    });
  }
  /** แจ้งจากโปรแกรมเมื่อ PDF ที่ทำเบื้องหลังเสร็จ */
  function docsUpdated(id, docs, folderUrl, j) {
    if (j) {
      var o = PDFS[id] = PDFS[id] || {}; delete o[j.id];
      if (j.phase === 'word-ready' && j.pdfAll) { o[j.id] = { _done: j.pdfDone, _all: j.pdfAll }; Object.keys(docs || {}).forEach(function (k) { o[j.id][k] = 1; }); }
    }
    if (!E || E.isNew || E.data.proc.proc_id !== id) return;
    Object.keys(docs || {}).forEach(function (k) { var o = E.docs[k]; E.docs[k] = o && o.run && o.run === docs[k].run ? Object.assign({}, docs[k], { stale: o.stale }) : docs[k]; });
    if (folderUrl) E.folderUrl = folderUrl;
    renderSide(); refreshBrand();
  }

  // ================================================================ ผู้ขาย / คัดลอก / ประวัติ / ยกเลิก
  var VF = [['vendor_name', 'ชื่อร้านค้า บริษัท หรือชื่อบุคคล', 'เช่น บริษัท สกาย อินโน เวชั่น เทคโนโลยี จำกัด', true], ['branch', 'สาขา', 'เช่น 00000 (สำนักงานใหญ่) เว้นว่างได้'],
    ['tax_id', 'เลขประจำตัวผู้เสียภาษี 13 หลัก', ''], ['phone', 'โทรศัพท์', ''], ['address', 'ที่อยู่ (เลขที่ หมู่ ถนน)', ''], ['subdistrict', 'ตำบล/แขวง', ''],
    ['district', 'อำเภอ/เขต', ''], ['province', 'จังหวัด', ''], ['postcode', 'รหัสไปรษณีย์', '']];
  function vendorForm(v, done) {
    v = v || {};
    modal({ title: v.vendor_id ? 'แก้ไขข้อมูลร้านค้า' : 'เพิ่มร้านค้าใหม่', wide: true,
      html: '<div class="fg">' + VF.map(function (f) {
        return '<div class="fld' + (f[0] === 'vendor_name' || f[0] === 'address' ? ' wide' : '') + '"><label>' + esc(f[1]) + (f[3] ? '<span class="req">*</span>' : '') + '</label><input class="p-in" data-vf="' + f[0] + '" placeholder="' + esc(f[2]) + '" value="' + esc(v[f[0]] || '') + '"></div>';
      }).join('') + '</div><p class="muted small">ข้อมูลนี้ใช้ในใบสั่งซื้อ หนังสือแจ้ง และประกาศผู้ชนะ</p>',
      buttons: [{ label: 'ยกเลิก', value: false }, { label: v.vendor_id ? 'บันทึก' : done ? 'เพิ่มร้านค้า' : 'เพิ่มและเลือกร้านค้านี้', value: true, cls: 'primary' }],
      collect: function (bg) {
        var o = { vendor_id: v.vendor_id || '' };
        Array.prototype.forEach.call(bg.querySelectorAll('[data-vf]'), function (i) { o[i.getAttribute('data-vf')] = i.value.trim(); });
        if (!o.vendor_name) { modalErr(bg, 'กรุณาระบุชื่อร้านค้า'); return false; }
        var tax = o.tax_id.replace(/\D/g, '');
        if (o.tax_id && tax.length !== 13) { modalErr(bg, 'เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก (ขณะนี้มี ' + tax.length + ' หลัก) หรือเว้นว่างไว้ก่อน'); return false; }
        if (o.postcode && !/^\d{5}$/.test(o.postcode.replace(/\D/g, ''))) { modalErr(bg, 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก'); return false; }
        return run('apiProcSaveVendor', o);
      }
    }).then(function (row) {
      if (!row || row === true) return;
      var t = A.S.ref.vendors, idx = t.cols.indexOf('vendor_id');
      var arr = t.cols.map(function (c) { return row[c] === undefined ? '' : row[c]; });
      var at = -1; t.rows.forEach(function (r, i) { if (r[idx] === row.vendor_id) at = i; });
      if (at >= 0) t.rows[at] = arr; else t.rows.push(arr);
      if (done) return done(row);
      E.data.vendor = row; setP('vendor_id', row.vendor_id); renderStep();
    });
  }
  function copyFromJob(only) {
    var go = function () {
      var rows = LIST.rows.filter(function (r) { return r.proc_id !== E.data.proc.proc_id; });
      modal({ title: 'คัดลอกจากงานเดิม', wide: true,
        html: '<input class="p-in" id="cp-q" placeholder="ค้นหาชื่องาน ผู้ขาย หรือเลขที่"><div id="cp-list" class="cp-l"></div>' +
          '<div class="lb" style="font-weight:600">คัดลอกส่วนใด</div><div class="radio-row" id="cp-what">' +
          [['tor', 'ข้อความ TOR', 1], ['items', 'รายการพัสดุ', 1], ['proj', 'โครงการ งบ หน่วยงาน', 1], ['cond', 'เงื่อนไข (ส่งมอบ ประกัน)', 1], ['vendor', 'ผู้ขาย', 0]]
            .map(function (o) { return '<label><input type="checkbox" value="' + o[0] + '"' + ((only ? only.indexOf(o[0]) >= 0 : o[2]) ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('') + '</div>' +
          '<p class="muted small">ข้อมูลที่คัดลอกจะทับช่องเดิมในงานนี้ ส่วนกรรมการไม่คัดลอก ต้องเลือกใหม่ทุกครั้งเนื่องจากอาจเปลี่ยนบุคคล</p>',
        buttons: [{ label: 'ยกเลิก', value: false }, { label: 'คัดลอก', value: true, cls: 'primary' }],
        onOpen: function (bg) {
          jobPick(bg, rows, '');
        },
        collect: function (bg) {
          var id = bg.getAttribute('data-sel'); if (!id) { toast('กรุณาเลือกงานต้นแบบ', true); return false; }
          return { id: id, what: Array.prototype.filter.call(bg.querySelectorAll('#cp-what input'), function (i) { return i.checked; }).map(function (i) { return i.value; }) };
        }
      }).then(function (c) {
        if (!c) return;
        run('apiProcGet', c.id, { log: false }).then(function (d) {
          var src = fromServer(d), w = function (k) { return c.what.indexOf(k) >= 0; };
          if (w('tor')) E.data.specs = src.specs;
          if (w('items')) { E.data.items = src.items; E.data.items.forEach(function (i) { i.wish_id = ''; }); } // ความต้องการผูกกับงานเดิมเท่านั้น
          if (w('proj')) ['project_id', 'activity_name', 'project_name', 'admin_group', 'responsible_unit', 'budget_type', 'budget_source', 'reason', 'dept'].forEach(function (k) { E.data.proc[k] = src.proc[k] || ''; });
          if (w('proj') && !(PL && PL.find(E.data.proc.project_id))) { E.data.proc.project_id = ''; E.data.proc.activity_name = ''; } // กิจกรรมที่ไม่อนุมัติแล้ว ไม่ผูกงานใหม่
          if (w('cond')) ['delivery_days', 'price_validity_days', 'warranty_years', 'repair_days', 'contract_sign_days', 'price_source'].forEach(function (k) { E.data.proc[k] = src.proc[k] || E.data.proc[k]; });
          if (w('vendor') && src.vendor) { E.data.vendor = src.vendor; E.data.proc.vendor_id = src.vendor.vendor_id; }
          markDirty('คัดลอกจาก ' + (docNo(d.proc) || d.proc.proc_id));
          E.draftNote = 'คัดลอกจาก ' + (src.proc.subject || 'งานเดิม') + ' ตรวจให้ตรงกับพัสดุที่จะซื้อ'; renderStep();
        }).catch(function (e) { toast(e.message, true); });
      });
    };
    if (LIST) go(); else refreshList().then(function () { if (LIST) go(); });
  }
  function showLog() {
    var draw = function (log) {
      return '<div class="loglist">' + (log.length ? log.map(function (l) {
        return '<div><b>' + esc(l.action) + '</b> <span class="muted">' + esc(String(l.at).slice(0, 16)) + ' · ' + esc(l.by_email) + '</span>' +
          (l.from_status !== l.to_status && l.to_status ? ' · ' + stChip(l.to_status) : '') + (l.note ? '<div class="muted small">' + esc(l.note) + '</div>' : '') + '</div>';
      }).join('') : '<p class="muted">ยังไม่มีประวัติ</p>') + '</div>';
    };
    var J = E;
    modal({ title: 'ประวัติของงานนี้', wide: true, html: '<div id="log-box"><div class="loading"><div class="spinner"></div><div>กำลังโหลดประวัติ…</div></div></div>' });
    run('apiProcLog', J.data.proc.proc_id).then(function (log) {
      J.log = log; var b = $('log-box'); if (b) b.innerHTML = draw(log);
    }).catch(function (e) { var b = $('log-box'); if (b) b.innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; });
  }
  function voidJob() {
    var id = E.data.proc.proc_id;
    if (isDraft()) return modal({ title: 'ลบงานร่างนี้?', html: '<p>' + esc(E.data.proc.subject || 'งานที่ยังไม่มีชื่อ') + ' จะถูกลบจากเครื่องนี้' + (E.draft.state === 'sent' ? ' และเครื่องหลักจะไม่ได้รับ' : '') + '</p>', buttons: [{ label: 'ไม่ลบ', value: false }, { label: 'ลบงานร่าง', value: true, cls: 'danger' }], collect: function () { return run('apiProcVoid', id, 'ลบงานร่าง').then(function () { return true; }); } })
      .then(function (ok) { if (!ok) return; E.dirty = false; E = null; toast('ลบงานร่างแล้ว'); home(); });
    modal({ title: 'ยกเลิกงานนี้?', html: '<p>ข้อมูลและเอกสารจะยังอยู่ แต่สถานะเป็น "ยกเลิก" และเลขที่ที่ออกไปแล้วจะไม่ถูกนำกลับมาใช้</p>' +
      '<label class="lb">เหตุผลที่ยกเลิก<span class="req">*</span></label><textarea class="p-in" id="void-r" placeholder="เช่น ผู้ขายไม่สามารถส่งมอบพัสดุได้"></textarea>',
      buttons: [{ label: 'ไม่ยกเลิก', value: false }, { label: 'ยืนยันยกเลิกงาน', value: true, cls: 'danger' }],
      // กดแล้วปุ่มขึ้น "กำลังบันทึก…" และกดซ้ำไม่ได้จนกว่าจะเสร็จ ถ้าไม่สำเร็จแจ้งในกล่อง
      collect: function (bg) {
        var r = bg.querySelector('#void-r').value.trim(); if (!r) { toast('กรุณาระบุเหตุผล', true); return false; }
        return run('apiProcVoid', id, r).then(function () { return true; });
      }
    }).then(function (done) {
      if (!done) return;
      E.dirty = false; E = null; refreshList(); openJob(id, { step: 1 });
    });
  }
  /** เริ่มงานจากคำขอซื้อบนเว็บ: พัสดุทุกรายการ โครงการ และเหตุผล · ผูกกับคำขอเมื่อสร้างงานแล้ว */
  function newFromRequest(q) {
    return newJob(function () {
      var its = (q.items || []).filter(function (i) { return nz(i.item_name); }).map(function (i) {
        var it = blankItem(); it.description = i.item_name; it.item_code = i.item_code || ''; it.qty = String(i.qty || 1); it.unit = i.unit || ''; it.unit_price = nz(i.price) && num(i.price) ? String(i.price) : ''; it.brand = i.brand || ''; it.model = i.spec || ''; it.buy_note = i.note || '';
        if (!nz(it.unit_price)) { var p = BR && BR.priceOf(it, ''); if (p) it.unit_price = String(p.price); } return it; });
      if (its.length) E.data.items = its; var P = E.data.proc, a = PL && nz(q.project_id) && PL.find(q.project_id); if (a) planPick(a); else if (nz(q.project_name)) P.project_name = PL ? PL.docName(q.project_name) : q.project_name;
      if (nz(q.title)) P.subject = q.title; if (nz(q.reason)) P.reason = q.reason; if (nz(q.dept) && !nz(P.dept)) P.dept = q.dept; E.request = { id: q.req_id, by: q.requester }; renderNew();
    });
  }
  /** เริ่มงานจากคำขอของครู: ใส่ของที่ขอ และเลือกกิจกรรมเดียวกันให้ */
  function newFromWish(w) {
    var row = BR && BR.wishRow ? BR.wishRow(w.wish_id) : null; if (!row) return Promise.resolve();
    return newJob(function () {
      var it = blankItem(); Object.keys(row).forEach(function (k) { it[k] = row[k]; });
      var p = BR.priceOf(it, ''); if (p) { it.unit_price = String(p.price); if (!nz(it.unit)) it.unit = p.unit; } else fillFromHistory(it);
      E.data.items = [it]; var a = PL && PL.find(w.project_id); if (a) planPick(a); else if (nz(w.project_name)) E.data.proc.project_name = PL ? PL.docName(w.project_name) : w.project_name;
      renderNew();
    });
  }
  /** เลือกงานที่เคยทำ (ค้นหาได้) ในกล่องโต้ตอบ: ใช้ทั้งสร้างงานจากงานเดิม และคัดลอกจากงานเดิม */
  function jobPick(bg, rows, sel) {
    var q = bg.querySelector('#cp-q'), box = bg.querySelector('#cp-list'); if (sel) bg.setAttribute('data-sel', sel);
    var draw = function () {
      var w = q.value.trim().toLowerCase(), hit = rows.filter(function (r) { return !w || [r.subject, r.vendor, docNo(r), r.items_text].join(' ').toLowerCase().indexOf(w) >= 0; }).slice(0, 40);
      box.innerHTML = hit.length ? hit.map(function (r) { return '<div class="cp-i' + (sel === r.proc_id ? ' on' : '') + '" data-id="' + esc(r.proc_id) + '"><b>' + esc(r.subject || '-') + '</b><small>' + esc([docNo(r) ? 'เลขที่ ' + docNo(r) : 'ยังไม่มีเลขที่', r.vendor, META.status[r.status], num(r.total_amount) ? money(r.total_amount) + ' บาท' : ''].filter(nz).join(' · ')) + '</small></div>'; }).join('') : '<p class="muted">ไม่พบงาน</p>';
      var on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
    };
    q.oninput = draw; box.onclick = function (e) { var c = e.target.closest('[data-id]'); if (c) { sel = c.getAttribute('data-id'); bg.setAttribute('data-sel', sel); draw(); } }; draw();
  }
  /** สร้างงานจากงานเดิม: เลือกงาน เลือกส่วนที่จะใช้ → หน้าสร้างงานที่เติมไว้แล้ว วันที่ตั้งใหม่จากวันนี้ */
  var LIKE = { items: 1, cm: 1, vendor: 1, proj: 1, tor: 1 };
  function newLike(id) {
    if (!canWrite()) { toast('บัญชีนี้ดูได้อย่างเดียว', true); return Promise.resolve(); }
    return (LIST ? Promise.resolve() : refreshList()).then(ensureMeta).then(function () {
      var rows = LIST.rows.filter(function (r) { return r.status !== 'void'; }), one = id && rows.filter(function (r) { return r.proc_id === id; });
      return modal({ title: 'สร้างงานจากงานเดิม', wide: true,
        html: '<input class="p-in" id="cp-q" placeholder="ค้นหาชื่องาน พัสดุ ร้านค้า หรือเลขที่" aria-label="ค้นหางานเดิม"' + (one && one.length ? ' hidden' : '') + '><div id="cp-list" class="cp-l"></div>' +
          '<div class="lb" style="font-weight:600">นำส่วนใดมาใช้</div><div class="cp-w" id="cp-what">' + [['items', 'รายการพัสดุ จำนวน และราคา'], ['cm', 'กรรมการ'], ['vendor', 'ร้านค้า'], ['proj', 'กิจกรรมและแหล่งงบประมาณ'], ['tor', 'ข้อความ TOR และเงื่อนไข']].map(function (o) { return '<label class="check"><input type="checkbox" value="' + o[0] + '"' + (LIKE[o[0]] ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('') + '</div>' +
          '<p class="muted small">วันที่ทุกช่องตั้งใหม่จากวันนี้ เลขที่ออกใหม่ตามลำดับ และงานเดิมไม่เปลี่ยนแปลง</p>',
        buttons: [{ label: 'ยกเลิก', value: false }, { label: 'นำไปจัดรายการ', value: true, cls: 'primary' }],
        onOpen: function (bg) { jobPick(bg, one && one.length ? one : rows, id && one.length ? id : ''); if (!(one && one.length)) bg.querySelector('#cp-q').focus(); },
        collect: function (bg) {
          var sel = bg.getAttribute('data-sel'), w = {}; if (!sel) { toast('กรุณาเลือกงานเดิม', true); return false; }
          Array.prototype.forEach.call(bg.querySelectorAll('#cp-what input'), function (i) { if (i.checked) w[i.value] = 1; }); if (!Object.keys(w).length) { toast('กรุณาเลือกอย่างน้อย 1 ส่วน', true); return false; } LIKE = w; return { id: sel, w: w };
        } });
    }).then(function (c) {
      if (!c) return; var kept = DRAFT && DRAFT.data.items.some(function (i) { return nz(i.description); });
      return (kept ? modal({ title: 'แทนที่รายการที่จัดค้างไว้?', html: '<p>มีรายการที่จัดค้างไว้และยังไม่ได้สร้างงาน หากดำเนินการต่อ รายการนั้นจะหายไป</p>', buttons: [{ label: 'กลับไปรายการที่ค้างไว้', value: false }, { label: 'แทนที่', value: true, cls: 'primary' }] }) : Promise.resolve(true)).then(function (ok) {
        if (!ok) { A.setView('proc'); return newJob(); }
        return run('apiProcGet', c.id, { log: false }).then(function (d) {
          var src = fromServer(d), w = c.w, P0 = src.proc, live = {}; ref('personnel').forEach(function (p) { live[p.person_id] = 1; }); A.setView('proc');
          return newJob(function () {
            var P = E.data.proc, got = [], lost = 0;
            if (w.items) { E.data.items = src.items.map(function (i) { i.wish_id = ''; return i; }); got.push('พัสดุ ' + src.items.length + ' รายการ'); }
            if (w.cm) { ['TOR', 'INSPECT'].forEach(function (k) { E.data.committees[k] = src.committees[k].map(function (x) { if (x && !live[x]) { lost++; return ''; } return x; }); }); if (P0.requester_id && live[P0.requester_id]) P.requester_id = P0.requester_id; got.push('กรรมการ'); }
            if (w.vendor && src.vendor) { E.data.vendor = src.vendor; P.vendor_id = src.vendor.vendor_id; got.push('ร้านค้า ' + src.vendor.vendor_name); }
            if (w.proj) {
              var a = PL && nz(P0.project_id) && PL.find(P0.project_id);
              if (a && String(a.fiscal_year || P.budget_year) === String(P.budget_year)) planPick(a);
              else ['project_name', 'admin_group', 'responsible_unit', 'budget_type', 'budget_source', 'dept'].forEach(function (k) { P[k] = P0[k] || ''; });
              if (nz(P0.dept)) P.dept = P0.dept; got.push('แหล่งงบประมาณ');
            }
            P.subject = P0.subject || ''; P.subject_short = P0.subject_short || ''; P.item_mode = P0.item_mode || P.item_mode; if (nz(P0.reason) && w.tor) P.reason = P0.reason;
            if (w.tor) { E.like = c.id; E.likeName = String(P0.subject || c.id); got.push('ข้อความ TOR'); }
            E.fromJob = { id: c.id, name: String(P0.subject || c.id), no: docNo(P0), got: got, lost: lost }; renderNew();
          });
        });
      });
    }).catch(function (e) { toast(e.message, true); });
  }
  /** ช่วงของแถบที่อยู่: งาน › ขั้นตอน */
  function crumbs() {
    if (VIEW === 'new') return [{ t: E && E.fromJob ? 'สร้างงานจากงานเดิม' : 'สร้างงานจัดซื้อ' }];
    if (VIEW !== 'job' || !E || E.isNew || !META) return []; var P = E.data.proc, s = stepDef(E.step);
    return [{ t: (docNo(P) ? docNo(P) + ' ' : '') + (P.subject || 'งานที่ยังไม่มีชื่อ'), go: function () { gotoStep(curStep(E)); }, menu: function () { return META.steps.map(function (x) { return { t: 'ขั้น' + x.name, on: isForm() && x.step === E.step, go: function () { gotoStep(x.step); } }; }).concat('-', { t: 'เอกสารทั้งหมด', on: E.tab === 'docs', go: function () { setTab('docs'); } }, TABS2.map(function (t) { return { t: t[2], on: E.tab === t[0], go: function () { setTab(t[0]); } }; })); } }, { t: E.tab === 'docs' ? 'เอกสารทั้งหมด' : !isForm() ? TABS2.filter(function (t) { return t[0] === E.tab; })[0][2] : s ? 'ขั้น' + s.name : '' }];
  }
  /** ตำแหน่งในหน้างานจัดซื้อ สำหรับปุ่มย้อนกลับของโปรแกรม */
  function place() { return VIEW === 'job' && E && !E.isNew ? 'job:' + E.data.proc.proc_id : VIEW === 'new' ? 'new' : 'home'; }
  function goPlace(p) { if (p === place()) return Promise.resolve(); if (/^job:/.test(p)) return openJob(p.slice(4)); if (p === 'new' && DRAFT) return newJob(); return home(); }
  window.ProcUI = { crumbs: crumbs, newLike: newLike, info: function (id) { return INFO[id] || null; }, stepName: function (n) { var s = META && stepDef(n); return s ? s.name : ''; }, bahtText: bahtText, money: money, place: place, goPlace: goPlace, newJob: function () { return newJob(); }, canNew: function () { return !!(LIST && LIST.canCreate && canWrite()); }, active: active, stage: function (r) { return r.status === 'void' ? 'ยกเลิก' : !active(r) ? 'เสร็จสิ้น' : META && META.status[r.status] || ''; }, textLines: textLines, show: show, home: home, view: function () { return VIEW; }, modal: modal, modalErr: modalErr, combo: combo, docsUpdated: docsUpdated, vendorForm: vendorForm, newFromWish: newFromWish, newFromRequest: newFromRequest,
    /** เปิดงานจากที่อื่น (การ์ดแจ้งเตือน) → หน้าเอกสารของงานนั้น */
    openJob: function (id, step) { openJob(id, step ? { step: step } : step === undefined ? {} : { docs: true }); return true; },
    openTab: function (id, tab) { if (VIEW === 'job' && E && !E.isNew && E.data.proc.proc_id === id) { if (E.tab !== tab) setTab(tab); return Promise.resolve(); } return openJob(id, { docs: true, tab: tab }); }, sideNow: function () { if (E && !E.isNew && VIEW === 'job') renderSide(); }, canWrite: canWrite,
    isOpen: function (id) { return VIEW === 'job' && !!E && !E.isNew && E.data.proc.proc_id === id; },
    /** สิทธิ์เปลี่ยนระหว่างเปิดงานอยู่ (ส่งต่อเครื่องหลัก) → วาดใหม่ให้ปุ่มบันทึกและออกเลขหายไป */
    relock: function () { if (E && !E.isNew) { E.canEdit = E.canEdit && canWrite(); if (!canWrite()) { E.canEdit = false; E.canVoid = false; } if (VIEW === 'job') renderStep(); } if (VIEW === 'home' && LIST && META) renderList(); },
    /** สถานะการส่งงานร่างเปลี่ยน: รายการงานและงานที่เปิดอยู่แสดงตาม · เครื่องหลักรับไปแล้วเปิดเป็นงานจริง */
    drafts: function () {
      return refreshList().then(function () {
        if (!E || E.isNew || !E.draft) return; var J = E, id = J.data.proc.proc_id, r = LIST.rows.filter(function (x) { return x.proc_id === id; })[0];
        if (r) { if (JSON.stringify(r.draft) !== JSON.stringify(J.draft)) { J.draft = r.draft; if (r.draft && r.draft.state === 'taken') J.canEdit = J.canVoid = false; if (VIEW === 'job') { renderSide(); drawHead(); } } return; }
        return flush(J).then(function () { if (J !== E || J.dirty) return; return run('apiProcGet', id, { log: false }).then(function (d) { var n = d.proc.proc_id; if (n === id || J !== E) return; POS[n] = POS[id]; if (VIEW === 'job') { toast('เครื่องหลักรับงานร่างนี้แล้ว เป็นงานรหัส ' + n); openJob(n, { step: J.step }); } else E = null; }); });
      }).catch(function () { /* รอบหน้า */ });
    },
    /** เครื่องนี้เพิ่งเป็นหรือเลิกเป็นเครื่องหลัก: อ่านสิทธิ์แก้ไขของงานที่เปิดอยู่ใหม่ */
    turned: function () { if (E && !E.isNew && VIEW === 'job') return openJob(E.data.proc.proc_id, { step: E.step }); if (VIEW === 'home' && LIST && META) renderList(); },
    openFolder: openFolder, when: thWhen, docNo: docNo, meta: function () { return META; }, formName: formName, docsOf: function (id) { return E && !E.isNew && E.data.proc.proc_id === id ? E.docs : null; },
    refresh: refreshList, jobs: function () { return LIST ? LIST.rows : []; }, flush: function () { return flush(E); }, isDirty: function () { return !!(E && !E.isNew && (E.dirty || E.saving)); },
    reset: function () { E = null; DRAFT = null; LIST = null; META = null; INFO = {}; POS = {}; TOUCH = {}; HIST = null; VIEW = 'home'; listSig = ''; $('page-proc').innerHTML = ''; } };
})();
