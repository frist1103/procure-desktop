/* ledger-ui.js — บัญชีวัสดุ: ลงบัญชีจากงานที่ตรวจรับ รับเข้า เบิกจ่าย คงเหลือ บัญชีรายวัสดุ และสรุปการเบิกรายบุคคล
 * ข้อมูลและกติกาอยู่ที่ gas/Stock.js เรียกผ่าน run('apiStock', คำสั่ง, …) · แบบพิมพ์อยู่ที่ ledger-paper.js */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, toast = A.toast, LP = window.LedgerPaper;
  var D = null, V = 'bal', K = '', FY = '', Q = '', FL = 'all', CAT = '', DT = '', ONE = null, ISS = null, REC = null, JOB = null, CNT = null, OPN = null, HIS = null, seq = 0, MAX = 200;
  function api() { var a = ['apiStock'].concat([].slice.call(arguments)); return A.run.apply(A, a); }
  function U() { return window.ProcUI; }
  function reg(o) { return window.api.register(o).then(function (r) { if (!r.ok) throw new Error(r.error.message); return r.data; }); }
  function bad(e) { toast(e.message, true); }
  function nz(v) { return !(v === null || v === undefined || String(v).trim() === ''); }
  function n0(n) { return n === '' || n === undefined || n === null ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }); }
  function m2(n) { return LP.n2(n); }
  function thd(s) { return window.BrandUI.thd(s); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function norm(s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function hits(q, s) { s = norm(s); return norm(q).split(' ').filter(String).every(function (w) { return s.indexOf(w) >= 0; }); }
  function people() { return A.rowsOf(A.S.ref && A.S.ref.personnel); }
  function items() { return A.rowsOf(A.S.ref && A.S.ref.items); }
  function catName(c) { return window.ItemUI.catName(c); }
  function can() { return !!(D && D.canWrite && !A.S.readOnly); }
  function org() { var c = (A.S.ref && A.S.ref.config) || {}; return { school: c.school_name || '', area: c.school_area_office || c.area_office || '', officer: c.officer_name || '', head: c.supply_head_name || '' }; }
  function bal(c) { return D.rows.filter(function (r) { return r.item_code === String(c); })[0]; }

  function load() { return api('all').then(function (d) { d.rows = A.rowsOf(d.balances); D = d; if (!FY) FY = d.fy; return d; }); }
  function place() { return V + (K ? ':' + K : '') + (/^(card|person)$/.test(V) ? ':' + FY : ''); }
  /** ไปส่วนหนึ่งของหน้า เช่น 'bal' 'card:101-001:2570' 'person:P1:2570' 'doc:S000001' 'job:PR00001' */
  function go(p, o) {
    if (!(o && o.quiet)) A.mark(); var a = String(p || 'bal').split(':'); V = a[0]; K = ''; ONE = null;
    if (V === 'person' && a[1] === 'n') { K = 'n:' + a[2]; if (a[3] !== undefined) FY = a[3]; } else { K = a[1] || ''; if (a[2] !== undefined) FY = a[2]; }
    if (D && !D.start) V = V === 'cfg' ? 'cfg' : 'start'; else if (V === 'start') V = 'bal';
    if (/^(bal|people|docs|recv|issue|count|opening|hist|queue|cfg)$/.test(V)) Q = '';
    return fetch1().then(function () { draw(); if (A.crumb) A.crumb(); $('lg2-r').scrollTop = 0; }).catch(bad);
  }
  function fetch1() {
    var s = ++seq, set = function (x) { if (s === seq) ONE = x; };
    if (V === 'card') return api('card', K, FY).then(set); if (V === 'person') return api('person', K, FY).then(set); if (V === 'people') return api('people', FY).then(set);
    if (V === 'docs') return api('docs', FY).then(set); if (V === 'doc') return api('doc', K).then(set);
    if (V === 'job') return Promise.all([api('job', K), window.AssetUI.need()]).then(function (x) { var j = x[0]; if (s !== seq) return; JOB = j; j.lines.forEach(function (l) { if (l.kind) { l.kind_name = l.kind.kind_name; l.type_name = l.kind.type_name; l.life = l.kind.life; } l.bq = l.item_unit && norm(l.item_unit) !== norm(l.unit) ? '' : l.qty; }); ONE = j; });
    if (V === 'opening') return api('opening_get').then(function (r) { if (s !== seq) return; OPN = r; ONE = r; });
    return Promise.resolve();
  }
  function again(p) { return load().then(function () { return go(p || place(), { quiet: !p }); }); }

  // ================================================================ โครงหน้า
  var NAME = { bal: 'พัสดุคงเหลือ', queue: 'รอลงบัญชี', recv: 'รับพัสดุเข้า', issue: 'เบิกจ่ายพัสดุ', people: 'สรุปการเบิกรายบุคคล', docs: 'ใบรับและใบเบิก', opening: 'ยอดยกมา', count: 'ตรวจนับพัสดุ', hist: 'ข้อมูลปีก่อน', cfg: 'การเริ่มบัญชี' };
  var PARENT = { card: 'bal', person: 'people', doc: 'docs', job: 'queue', start: 'bal' };
  function left() {
    var on = PARENT[V] || V, it = function (v, n, sub) { return { t: NAME[v], n: n || '', on: on === v, at: 'data-v="' + v + '"', sub: sub }; }, w = can();
    var g = [{ id: 'do', h: 'รับและจ่าย', items: D.start ? [it('queue', D.queue.length)].concat(w ? [it('recv'), it('issue')] : []) : [] },
      { id: 'see', h: 'ดูบัญชี', items: D.start ? [it('bal'), it('people'), it('docs')] : [it('bal')] },
      { id: 'set', h: 'จัดการบัญชี', items: w && D.start ? [it('opening')].concat(D.canVoid ? [it('count'), it('hist')] : [], [it('cfg')]) : [] }];
    A.side($('lg2-l'), 'ledger', g);
  }
  function draw() {
    var r = $('page-ledger'); if (!D) return;
    if (!$('lg2-l')) { r.innerHTML = '<nav id="lg2-l" aria-label="เมนูบัญชีวัสดุ"></nav><div id="lg2-r" class="lg2-r"></div>'; r.classList.add('two'); r.classList.remove('pg'); }
    left(); body();
  }
  function body() {
    var a = document.activeElement, id = a && a.id, p = id && a.selectionStart, h = VIEW[V](); $('lg2-r').innerHTML = '<div class="lg2-in">' + (A.S.isLocal ? '' : A.viewNote()) + h + '</div>';
    if (A.dates) A.dates.enhance($('lg2-r')); if (AFTER[V]) AFTER[V]();
    if (id === 'lg2-q' && $(id)) { $(id).focus(); try { $(id).setSelectionRange(p, p); } catch (e) { /* */ } }
  }
  function head(t, inner, sub) { return '<div class="p-head"><h2>' + t + '</h2>' + (inner || '') + '</div>' + (sub ? '<p class="lg2-sub">' + sub + '</p>' : ''); }
  function btn(act, label, cls, extra) { return '<button type="button" class="btn ' + (cls || '') + '" data-a="' + act + '"' + (extra || '') + '>' + label + '</button>'; }
  function search(ph) { return '<input class="search" type="search" id="lg2-q" placeholder="' + ph + '" aria-label="' + ph + '" value="' + esc(Q) + '">'; }
  function years(all) { return '<select id="lg2-fy" aria-label="ปีงบประมาณ">' + (all ? '<option value="">ทุกปีงบประมาณ</option>' : '') + D.years.concat(D.years.indexOf(FY) < 0 && FY ? [FY] : []).map(function (y) { return '<option value="' + y + '"' + (y === FY ? ' selected' : '') + '>ปีงบประมาณ ' + y + '</option>'; }).join('') + '</select>'; }
  function fld(id, label, inner, cls, help) { return '<div class="fld ' + (cls || '') + '"><label for="' + id + '">' + label + '</label>' + inner + (help ? '<span class="help">' + help + '</span>' : '') + '</div>'; }
  function inp(id, v, o) { o = o || {}; return '<input class="p-in' + (o.num ? ' num' : '') + '" id="' + id + '" value="' + esc(v === undefined || v === null ? '' : v) + '"' + (o.num ? ' inputmode="decimal"' : '') + (o.type ? ' type="' + o.type + '"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + (o.x || '') + '>'; }
  function table(cls, th, rows, more) { return '<table class="jobs lg2-t ' + cls + '"><thead><tr>' + th + '</tr></thead><tbody>' + rows.slice(0, MAX).join('') + '</tbody></table>' + (rows.length > MAX ? '<p class="muted small">แสดง ' + MAX + ' รายการแรกจาก ' + n0(rows.length) + ' รายการ ค้นหาเพื่อดูรายการอื่น</p>' : '') + (more || ''); }

  // ================================================================ แต่ละส่วน
  var VIEW = {
    start: function () {
      if (!can()) return head('บัญชีวัสดุ') + '<p class="lg2-e">ยังไม่ได้เริ่มใช้บัญชีวัสดุ เจ้าหน้าที่พัสดุกำหนดวันเริ่มบัญชีได้ที่เครื่องหลัก</p>';
      return head('เริ่มใช้บัญชีวัสดุ') + '<p class="lg2-sub">โปรแกรมจะลงบัญชีงานจัดซื้อที่ตรวจรับตั้งแต่วันเริ่มบัญชีเป็นต้นไป ส่วนพัสดุที่เหลืออยู่ก่อนหน้านั้นบันทึกเป็นยอดยกมาได้ในขั้นถัดไป</p><div class="br-form lg2-f">' +
        fld('lg2-sd', 'วันเริ่มบัญชี', inp('lg2-sd', D.start || D.suggest, { type: 'date' }), '', 'โดยปกติคือวันแรกของปีงบประมาณ') + '<div class="fld"></div>' +
        fld('lg2-lr', 'เลขที่ใบรับล่าสุดที่ใช้ไปแล้วในปีงบประมาณ ' + D.fy, inp('lg2-lr', '', { num: 1, ph: 'เช่น 12 (ไม่มีให้เว้นว่าง)' })) + fld('lg2-ld', 'เลขที่ใบเบิกล่าสุดที่ใช้ไปแล้วในปีงบประมาณ ' + D.fy, inp('lg2-ld', '', { num: 1, ph: 'เช่น 11 (ไม่มีให้เว้นว่าง)' })) + '</div>' +
        '<div class="lg2-act">' + (can() ? btn('start', D.start ? 'บันทึก' : 'เริ่มบัญชี', 'primary') : '<span class="muted">เจ้าหน้าที่พัสดุเป็นผู้กำหนดวันเริ่มบัญชี</span>') + '</div>';
    },
    cfg: function () { return D.start ? head('การเริ่มบัญชี') + '<p class="lg2-sub">บัญชีเริ่มเมื่อ ' + thd(D.start) + ' เลขที่ถัดไปคือ ' + D.next.R + ' และ ' + D.next.D + ' การเปลี่ยนวันเริ่มทำได้เมื่อยังไม่มีใบรับหรือใบเบิก</p>' + (D.rows.length ? '' : VIEW.start().replace(/^[\s\S]*?<\/p>/, '')) : VIEW.start(); },

    bal: function () {
      var rows = balRows(), low = D.rows.filter(function (r) { return r.low; }).length, val = rows.reduce(function (s, r) { return s + Number(r.value); }, 0), cats = {}; D.rows.forEach(function (r) { cats[r.cat_code] = 1; });
      var tab = function (k, t) { return '<button type="button" data-fl="' + k + '" aria-pressed="' + (FL === k) + '">' + t + '</button>'; };
      return head('พัสดุคงเหลือ', search('ค้นหาชื่อ รหัส หรือที่เก็บ') + '<select id="lg2-c" aria-label="หมวดพัสดุ"><option value="">ทุกหมวด</option>' + Object.keys(cats).sort().map(function (c) { return '<option' + (c === CAT ? ' selected' : '') + ' value="' + esc(c) + '">' + esc(c + ' ' + catName(c)) + '</option>'; }).join('') + '</select>' + btn('more-bal', 'พิมพ์และส่งออก ▾')) +
        '<div class="lg2-tab" role="group" aria-label="แสดง">' + tab('all', 'ทั้งหมด') + tab('left', 'มีของเหลือ') + tab('low', 'ใกล้หมด' + (low ? ' <b>' + low + '</b>' : '')) + '<span class="muted">' + n0(rows.length) + ' รายการ มูลค่าคงเหลือ ' + m2(val) + ' บาท</span></div>' +
        (rows.length ? table('bal', '<th class="k">รหัส</th><th>รายการ</th><th class="num">คงเหลือ</th><th class="u">หน่วยนับ</th><th class="num">อย่างต่ำ</th><th class="num">มูลค่า (บาท)</th><th>ที่เก็บ</th><th class="d">เคลื่อนไหวล่าสุด</th>', rows.map(function (r) {
          return '<tr data-go="card:' + esc(r.item_code) + ':' + D.fy + '" tabindex="0"><td class="k">' + esc(r.item_code) + '</td><td><b>' + esc(r.item_name) + '</b></td><td class="num q' + (r.low ? ' low' : Number(r.qty) ? '' : ' zero') + '">' + n0(r.qty) + (r.low ? '<small>ใกล้หมด</small>' : '') + '</td><td class="u">' + esc(r.unit) + '</td><td class="num">' + n0(r.min_qty) + '</td><td class="num">' + m2(r.value) + '</td><td>' + esc(r.place) + '</td><td class="d">' + thd(r.last_date) + '</td></tr>';
        })) : '<p class="lg2-e">' + (D.rows.length ? 'ไม่พบพัสดุที่ตรงกับเงื่อนไข' : 'ยังไม่มีพัสดุในบัญชี เริ่มจากลงบัญชีงานที่ตรวจรับแล้ว หรือบันทึกยอดยกมา') + '</p>');
    },
    card: function () {
      var c = ONE; return '<div class="lg2-bar">' + years() + '<span class="sp1"></span>' + (can() ? btn('card-edit', 'แก้ไขที่เก็บและจำนวนอย่างสูง/ต่ำ') : '') + btn('card-out', 'ส่งออก ▾') + btn('card-print', 'พิมพ์บัญชีวัสดุ', 'primary') + '</div><div class="lg2-paper">' + LP.card(c, org(), { live: true }) + '</div>';
    },
    people: function () {
      var rows = ONE.filter(function (r) { return hits(Q, r.name + ' ' + r.dept + ' ' + r.position); });
      return head('สรุปการเบิกรายบุคคล', search('ค้นหาชื่อผู้เบิก') + years(true) + btn('more-ppl', 'พิมพ์และส่งออก ▾')) + (rows.length ? table('ppl', '<th>ผู้เบิก</th><th>กลุ่มงาน</th><th class="num">ใบเบิก</th><th class="num">รายการ</th><th class="num">มูลค่า (บาท)</th><th class="d">เบิกล่าสุด</th>', rows.map(function (r) {
        return '<tr data-go="person:' + esc(r.who) + ':' + FY + '" tabindex="0"><td><b>' + esc(r.name) + '</b>' + (r.position ? '<div class="muted small">' + esc(r.position) + '</div>' : '') + '</td><td>' + esc(r.dept) + '</td><td class="num">' + r.docs + '</td><td class="num">' + r.lines + '</td><td class="num">' + m2(r.amount) + '</td><td class="d">' + thd(r.last) + '</td></tr>';
      })) : '<p class="lg2-e">' + (Q ? 'ไม่พบชื่อที่ค้นหา' : 'ยังไม่มีการเบิกในปีงบประมาณนี้') + '</p>');
    },
    person: function () { return '<div class="lg2-bar">' + years(true) + '<span class="sp1"></span>' + btn('person-out', 'ส่งออก ▾') + btn('person-print', 'พิมพ์สรุปรายบุคคล', 'primary') + '</div><div class="lg2-paper port">' + LP.person(ONE, org(), { live: true }) + '</div>'; },
    docs: function () {
      var rows = ONE.filter(function (r) { return (!DT || r.type === DT) && hits(Q, [r.doc_no, r.party, r.purpose, r.ref_text, r.dept].join(' ')); });
      return head('ใบรับและใบเบิก', search('ค้นหาเลขที่ ผู้ขาย ผู้เบิก หรืองาน') + '<select id="lg2-dt" aria-label="ชนิดเอกสาร">' + [['', 'ทุกชนิด'], ['R', 'ใบรับ'], ['D', 'ใบเบิก'], ['A', 'ปรับยอด'], ['O', 'ยอดยกมา']].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === DT ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' + years(true)) +
        (rows.length ? table('docs', '<th class="k">เลขที่</th><th class="d">วันที่</th><th>รับจาก/จ่ายให้</th><th>ใช้ในงาน/รายละเอียด</th><th class="num">รายการ</th><th class="num">มูลค่า (บาท)</th>', rows.map(function (r) {
          return '<tr data-go="' + (r.type === 'O' ? 'opening' : 'doc:' + r.doc_id) + '" tabindex="0"' + (r.status === 'void' ? ' class="br-off"' : '') + '><td class="k"><b>' + esc(r.doc_no) + '</b></td><td class="d">' + thd(r.date) + '</td><td>' + esc(r.party) + '</td><td>' + esc(r.purpose || r.ref_text) + (r.status === 'void' ? '<div class="small">ยกเลิก: ' + esc(r.void_reason) + '</div>' : '') + '</td><td class="num">' + r.count + '</td><td class="num">' + m2(r.amount) + '</td></tr>';
        })) : '<p class="lg2-e">ไม่พบเอกสาร</p>');
    },
    doc: function () {
      var d = ONE, v = d.status === 'void';
      return '<div class="lg2-bar"><h2>' + esc(d.type_name + ' ' + d.doc_no) + '</h2><span class="sp1"></span>' + (d.proc_id ? btn('doc-job', 'เปิดงานจัดซื้อ') : '') + (!v && D.canVoid && !d.origin && !A.S.readOnly ? btn('doc-void', 'ยกเลิกเอกสาร', 'ghost') : '') + btn('doc-out', 'ส่งออก ▾') + btn('doc-print', 'พิมพ์' + d.type_name, 'primary') + '</div>' + (v ? '<div class="banner bad">ยกเลิกแล้ว: ' + esc(d.void_reason) + '</div>' : '') +
        '<dl class="lg2-dl"><dt>วันที่</dt><dd>' + thd(d.date) + '</dd><dt>' + (d.type === 'D' ? 'ผู้เบิก' : 'รับจาก') + '</dt><dd>' + (d.type === 'D' ? '<a href="#" data-who="' + esc(nz(d.party_ref) ? d.party_ref : 'n:' + norm(d.party).replace(/\s/g, '')) + '">' + esc(d.party) + '</a>' : esc(d.party)) + (d.dept ? ' ' + esc(d.dept) : '') + '</dd>' + (d.purpose ? '<dt>รายละเอียด</dt><dd>' + esc(d.purpose) + '</dd>' : '') + (d.ref_text ? '<dt>เอกสารอ้างอิง</dt><dd>' + esc(d.ref_text) + '</dd>' : '') + (d.linked.length ? '<dt>เอกสารคู่กัน</dt><dd>' + d.linked.map(function (x) { return '<a href="#" data-doc="' + x.doc_id + '">' + esc(x.doc_no) + '</a>'; }).join(' ') + '</dd>' : '') + '</dl>' +
        table('dln', '<th class="k">รหัส</th><th>รายการ</th><th class="num">จำนวน</th><th class="u">หน่วยนับ</th><th class="num">ราคาต่อหน่วย</th><th class="num">ราคารวม</th>', d.lines.map(function (l) { return '<tr><td class="k">' + esc(l.item_code) + '</td><td>' + (l.asset === 'Y' ? esc(l.name) + ' <span class="muted small">ครุภัณฑ์</span>' : '<a href="#" data-card="' + esc(l.item_code) + '">' + esc(l.name) + '</a>') + '</td><td class="num">' + n0(l.qty) + '</td><td class="u">' + esc(l.unit) + '</td><td class="num">' + m2(l.price) + '</td><td class="num">' + m2(l.amount) + '</td></tr>'; })) +
        (d.assets.length ? '<p class="lg2-sub">เลขครุภัณฑ์ ' + d.assets.map(function (a) { return '<a href="#" data-asset="' + a.asset_id + '">' + esc(a.asset_no) + '</a>'; }).join(' ') + '</p>' : '');
    },
    queue: function () {
      return head('รอลงบัญชี', '', 'งานจัดซื้อที่ตรวจรับแล้วตั้งแต่ ' + thd(D.start) + ' เปิดเพื่อตรวจและลงบัญชี ไม่ต้องพิมพ์รายการซ้ำ') + (D.queue.length ? table('queue', '<th class="d">วันที่ตรวจรับ</th><th>งานจัดซื้อ</th><th>ผู้ขาย</th><th class="num">รายการ</th><th class="num">มูลค่า (บาท)</th><th class="end"></th>', D.queue.map(function (r) {
        return '<tr data-go="job:' + esc(r.proc_id) + '" tabindex="0"><td class="d">' + thd(r.date) + '</td><td><b>' + esc(r.subject) + '</b><div class="muted small">' + (r.no ? 'เลขที่ ' + esc(r.no) : '') + (r.assets ? ' มีครุภัณฑ์ ' + r.assets + ' รายการ' : '') + '</div></td><td>' + esc(r.vendor) + '</td><td class="num">' + r.count + '</td><td class="num">' + m2(r.amount) + '</td><td class="end">' + (can() ? '<button type="button" class="btn small" tabindex="-1">ตรวจและลงบัญชี</button>' : '') + '</td></tr>';
      })) : '<p class="lg2-e">ลงบัญชีครบทุกงานแล้ว</p>');
    },
    job: function () {
      var j = JOB, types = (window.AssetUI && window.AssetUI.types()) || [];
      var row = function (l, i) {
        var u = l.item_unit && norm(l.item_unit) !== norm(l.unit);
        return '<tr' + (l.dest === 'none' ? ' class="br-off"' : '') + '><td class="num">' + (i + 1) + '</td><td><b>' + esc(l.name) + '</b>' + (l.dest === 'stock' ? (l.item_code ? '<div class="muted small">' + esc(l.item_code) + (norm(l.item_name) !== norm(l.name) ? ' ' + esc(l.item_name) : '') + '</div>' : '<div class="lg2-w">ยังไม่มีรหัสในทะเบียนพัสดุ <button type="button" class="lnk" data-a="job-reg" data-i="' + i + '">เพิ่มเข้าทะเบียน</button></div>') : '') + '</td><td class="num">' + n0(l.qty) + ' ' + esc(l.unit) + '</td><td class="num">' +
          (l.dest === 'stock' && u ? '<input class="p-in num lg2-n" data-j="bq" data-i="' + i + '" value="' + esc(l.bq) + '" inputmode="decimal" aria-label="จำนวนเป็น' + esc(l.item_unit) + '"> ' + esc(l.item_unit) : l.dest === 'stock' ? n0(l.qty) + ' ' + esc(l.unit) : '') + '</td><td class="num">' + m2(l.amount) + '</td><td><select class="p-in" data-j="dest" data-i="' + i + '" aria-label="ลงบัญชีเป็น"><option value="stock"' + (l.dest === 'stock' ? ' selected' : '') + '>บัญชีวัสดุ</option><option value="asset"' + (l.dest === 'asset' ? ' selected' : '') + '>ทะเบียนครุภัณฑ์</option><option value="none"' + (l.dest === 'none' ? ' selected' : '') + '>ไม่ลงบัญชี</option></select></td></tr>' +
          (l.dest === 'asset' ? '<tr class="lg2-as"><td></td><td colspan="5"><div class="br-form">' + fld('ja-k' + i, 'ชื่อครุภัณฑ์ (ใช้นับเลข)', inp('ja-k' + i, l.kind_name || l.name, { x: ' data-j="kind_name" data-i="' + i + '"' }), 's4') + fld('ja-t' + i, 'ประเภท', '<select class="p-in" id="ja-t' + i + '" data-j="type_name" data-i="' + i + '"><option value="">เลือกประเภท</option>' + types.map(function (t) { return '<option' + (t[0] === l.type_name ? ' selected' : '') + '>' + esc(t[0]) + '</option>'; }).join('') + '</select>', 's4') + fld('ja-l' + i, 'อายุการใช้งาน (ปี)', inp('ja-l' + i, l.life, { num: 1, x: ' data-j="life" data-i="' + i + '"' }), 's4') +
            fld('ja-p' + i, 'สถานที่ตั้ง', inp('ja-p' + i, l.place, { ph: 'เช่น ห้องคอมพิวเตอร์ 1', x: ' data-j="place" data-i="' + i + '"' }), 's4') + fld('ja-s' + i, 'หมายเลขเครื่อง' + (l.qty > 1 ? ' (คั่นด้วยเครื่องหมายจุลภาค)' : ''), inp('ja-s' + i, l.sn, { x: ' data-j="sn" data-i="' + i + '"' })) + '</div></td></tr>' : '');
      };
      return head(esc(j.subject), '', [j.no ? 'เลขที่ ' + esc(j.no) : '', esc(j.vendor), 'ตรวจรับ ' + thd(j.date)].filter(Boolean).join(' · ')) + '<table class="jobs lg2-t job"><thead><tr><th class="num">ที่</th><th>รายการ</th><th class="num">จัดซื้อ</th><th class="num">รับเข้าบัญชี</th><th class="num">ราคารวม</th><th style="width:170px">ลงบัญชีเป็น</th></tr></thead><tbody>' + j.lines.map(row).join('') + '</tbody></table>' +
        '<div class="lg2-iss"><label class="lg2-ck"><input type="checkbox" id="ji-on"' + (j.issue.on ? ' checked' : '') + '> จ่ายให้ผู้เบิกทั้งหมดทันที</label>' + (j.issue.on ? '<div class="br-form">' + fld('ji-w', 'ผู้เบิก', inp('ji-w', j.issue.person, { ph: 'พิมพ์ชื่อเพื่อค้นหา' }), 's4') + fld('ji-d', 'วันที่เบิก', inp('ji-d', j.issue.date, { type: 'date' }), 's4') + fld('ji-g', 'กลุ่มงาน', inp('ji-g', j.issue.dept), 's4') + fld('ji-p', 'ใช้ในงาน', inp('ji-p', j.issue.purpose), 'wide') + '</div>' : '<p class="muted">พัสดุจะเข้ายอดคงเหลือ และเบิกจ่ายภายหลังได้</p>') + '</div>' +
        '<div class="lg2-act">' + (can() ? btn('job-post', 'ลงบัญชี', 'primary') : '') + '<span class="muted">จะได้ใบรับ ' + j.next.R + (j.issue.on ? ' และใบเบิก ' + j.next.D : '') + '</span></div>';
    },
    recv: function () {
      REC = REC || { date: today(), party: '', ref: '', note: '', lines: [] }; var f = REC;
      return head('รับพัสดุเข้า', '', 'ใช้กับพัสดุที่ไม่ได้มาจากงานจัดซื้อในโปรแกรม เช่น รับบริจาคหรือรับโอน งานที่ตรวจรับแล้วให้ลงบัญชีจากรายการ <a href="#" data-v="queue">รอลงบัญชี</a>') + '<div class="br-form lg2-f">' + fld('rc-p', 'รับจาก', inp('rc-p', f.party, { x: ' data-f="party"' })) + fld('rc-d', 'วันที่รับ', inp('rc-d', f.date, { type: 'date', x: ' data-f="date"' }), 's3') + fld('rc-r', 'เอกสารอ้างอิง', inp('rc-r', f.ref, { x: ' data-f="ref"' }), 's3') + '</div>' + lines(f, true) + '<div class="lg2-act">' + btn('rec-save', 'บันทึกรับเข้า', 'primary') + '<span class="muted">เลขที่ ' + D.next.R + '</span></div>';
    },
    issue: function () {
      ISS = ISS || { date: today(), who: null, name: '', dept: '', purpose: '', lines: [] }; var f = ISS;
      return head('เบิกจ่ายพัสดุ') + '<div class="br-form lg2-f">' + fld('is-w', 'ผู้เบิก', inp('is-w', f.name, { ph: 'พิมพ์ชื่อเพื่อค้นหา' }), 's4') + fld('is-g', 'กลุ่มงาน', inp('is-g', f.dept, { x: ' data-f="dept"' }), 's4') + fld('is-d', 'วันที่เบิก', inp('is-d', f.date, { type: 'date', x: ' data-f="date"' }), 's4') + fld('is-p', 'ใช้ในงาน', inp('is-p', f.purpose, { ph: 'เช่น จัดการเรียนการสอน', x: ' data-f="purpose"' }), 'wide') + '</div>' + lines(f, false) + '<div class="lg2-act">' + btn('iss-save', 'บันทึกและพิมพ์ใบเบิก', 'primary') + btn('iss-only', 'บันทึกอย่างเดียว') + '<span class="muted">เลขที่ ' + D.next.D + '</span></div>';
    },
    opening: function () {
      var rows = OPN || [], sum = rows.reduce(function (s, r) { return s + (Number(r.qty) || 0) * (Number(r.unit_price) || 0); }, 0);
      return head('ยอดยกมา ณ ' + thd(D.start), btn('open-file', 'นำเข้าจาก Excel') + btn('open-tpl', 'ไฟล์แบบสำหรับกรอก', 'ghost'), 'พัสดุที่มีอยู่จริงในวันเริ่มบัญชี ไม่กรอกถือว่าเริ่มจากศูนย์') +
        '<div class="lg2-add"><input class="p-in" id="lg2-pick" placeholder="ค้นหาพัสดุเพื่อเพิ่ม" aria-label="เพิ่มพัสดุ"></div>' + (rows.length ? table('in', '<th class="k">รหัส</th><th>รายการ</th><th class="num">จำนวน</th><th class="u">หน่วยนับ</th><th class="num">ราคาต่อหน่วย</th><th class="end"></th>', rows.map(function (r, i) {
          var dis = r.locked ? ' disabled title="มีการจ่ายจากยอดนี้แล้ว ใช้การตรวจนับเพื่อปรับยอด"' : ''; return '<tr><td class="k">' + esc(r.item_code) + '</td><td>' + esc(r.name) + '</td><td class="num"><input class="p-in num lg2-n" data-o="qty" data-i="' + i + '" value="' + esc(r.qty) + '" inputmode="decimal" aria-label="จำนวน"' + dis + '></td><td class="u">' + esc(r.unit) + '</td><td class="num"><input class="p-in num lg2-n" data-o="unit_price" data-i="' + i + '" value="' + esc(r.unit_price) + '" inputmode="decimal" aria-label="ราคาต่อหน่วย"' + dis + '></td><td class="end">' + (r.locked ? '' : '<button type="button" class="btn small ghost" data-a="open-del" data-i="' + i + '">เอาออก</button>') + '</td></tr>';
        })) + '<div class="lg2-act">' + btn('open-save', 'บันทึกยอดยกมา', 'primary') + '<span class="muted">' + n0(rows.length) + ' รายการ มูลค่า ' + m2(sum) + ' บาท</span></div>' : '<p class="lg2-e">ยังไม่มียอดยกมา</p>');
    },
    count: function () {
      CNT = CNT || { date: today(), reason: '', n: {} }; var rows = D.rows.filter(function (r) { return hits(Q, r.item_code + ' ' + r.item_name + ' ' + r.place) && (Number(r.qty) || nz(CNT.n[r.item_code]) || Q); });
      var diff = Object.keys(CNT.n).filter(function (c) { return nz(CNT.n[c]) && bal(c) && Number(CNT.n[c]) !== Number(bal(c).qty); }).length;
      return head('ตรวจนับพัสดุ', search('ค้นหาชื่อ รหัส หรือที่เก็บ') + btn('cnt-print', 'พิมพ์ใบตรวจนับ'), 'กรอกจำนวนที่นับได้เฉพาะรายการที่ตรวจแล้ว ส่วนต่างจะลงเป็นใบปรับยอด') + '<div class="br-form lg2-f">' + fld('ct-d', 'วันที่ตรวจนับ', inp('ct-d', CNT.date, { type: 'date', x: ' data-c="date"' }), 's4') + fld('ct-r', 'เหตุผลที่ปรับยอด', inp('ct-r', CNT.reason, { ph: 'เช่น ตรวจสอบพัสดุประจำปี', x: ' data-c="reason"' }), 's8') + '</div>' +
        (rows.length ? table('in', '<th class="k">รหัส</th><th>รายการ</th><th>ที่เก็บ</th><th class="num">ในบัญชี</th><th class="num">นับได้</th><th class="u">หน่วยนับ</th><th class="num">ต่าง</th>', rows.map(function (r) { var v = CNT.n[r.item_code], d = nz(v) ? Number(v) - Number(r.qty) : ''; return '<tr><td class="k">' + esc(r.item_code) + '</td><td>' + esc(r.item_name) + '</td><td>' + esc(r.place) + '</td><td class="num">' + n0(r.qty) + '</td><td class="num"><input class="p-in num lg2-n" data-n="' + esc(r.item_code) + '" value="' + esc(nz(v) ? v : '') + '" inputmode="decimal" aria-label="นับได้"></td><td class="u">' + esc(r.unit) + '</td><td class="num df' + (d ? ' low' : '') + '">' + (d === '' ? '' : (d > 0 ? '+' : '') + n0(d)) + '</td></tr>'; })) : '<p class="lg2-e">ไม่มีพัสดุคงเหลือให้ตรวจนับ</p>') + '<div class="lg2-act">' + btn('cnt-save', 'บันทึกปรับยอด', 'primary') + '<span class="muted" id="ct-s">' + (diff ? 'ต่างจากบัญชี ' + diff + ' รายการ' : 'ยังไม่มีรายการที่ต่างจากบัญชี') + '</span></div>';
    },
    hist: function () {
      var h = HIS && HIS.r, out = head('ข้อมูลปีก่อน', '', 'นำรายการรับจ่ายก่อน ' + thd(D.start) + ' จากระบบเดิมมาไว้ค้นดูว่าใครเคยเบิกอะไร แยกจากบัญชีปีนี้ ไม่มีผลกับยอดคงเหลือและเลขที่เอกสาร');
      if (D.history) return out + '<div class="banner info">นำเข้าไว้แล้ว ' + n0(D.history) + ' ใบ เปิดดูได้ที่ใบรับและใบเบิก หรือสรุปการเบิกรายบุคคล</div><div class="lg2-act">' + btn('his-undo', 'ยกเลิกการนำเข้า') + '</div>';
      out += '<div class="lg2-act lg2-act0">' + btn('his-file', h ? 'เลือกไฟล์ใหม่' : 'เลือกไฟล์ Excel', h ? '' : 'primary') + (HIS ? '<span class="muted">' + esc(HIS.name) + '</span>' : '') + '</div>'; if (!h) return out;
      out += '<dl class="lg2-dl"><dt>ชนิดไฟล์</dt><dd>' + esc(h.from) + '</dd><dt>ปีงบประมาณ</dt><dd>' + h.years.join(', ') + '</dd><dt>ใบรับ</dt><dd>' + n0(h.receipts) + ' ใบ มูลค่า ' + m2(h.value) + ' บาท</dd><dt>ใบเบิก</dt><dd>' + n0(h.issues) + ' ใบ</dd><dt>เหลืออยู่ตามไฟล์เดิม</dt><dd>' + (h.left.length ? h.left.slice(0, 8).map(function (x) { return esc(x.name) + ' ' + n0(x.qty) + ' ' + esc(x.unit); }).join(', ') + ' หากยังมีอยู่จริง ให้กรอกที่ยอดยกมา' : 'ไม่มี') + '</dd>' + (h.people.length ? '<dt>ผู้เบิกที่ไม่มีในรายชื่อบุคลากร</dt><dd>' + h.people.map(esc).join(', ') + '</dd>' : '') + (h.add.length ? '<dt>พัสดุที่จะเพิ่มในทะเบียน</dt><dd>' + n0(h.add.length) + ' รายการ เช่น ' + h.add.slice(0, 3).map(function (x) { return esc(x.name); }).join(', ') + '</dd>' : '') + (h.units.length ? '<dt>หน่วยนับไม่ตรงทะเบียน</dt><dd>' + n0(h.units.length) + ' รายการ เก็บหน่วยตามไฟล์เดิม</dd>' : '') + '</dl>';
      if (h.bad.length) return out + '<h3 class="lg2-h3">ต้องแก้ในไฟล์ก่อน ' + n0(h.bad.length) + ' จุด</h3><p class="lg2-sub">แก้ในสำเนาของไฟล์แล้วเลือกไฟล์ใหม่</p>' + table('bad', '<th class="d">ตำแหน่ง</th><th>เอกสาร/รายการ</th><th>สิ่งที่พบ</th>', h.bad.map(function (b) { return '<tr><td class="d">' + esc(b.where) + '</td><td>' + esc(b.name) + '</td><td>' + esc(b.why) + '</td></tr>'; }));
      return out + '<div class="lg2-act">' + btn('his-save', 'นำเข้า ' + n0(h.receipts + h.issues) + ' ใบ', 'primary') + '<span class="muted">ตรวจแล้ว ไม่พบจุดที่ต้องแก้</span></div>';
    }
  };
  function balRows() { return D.rows.filter(function (r) { return (FL === 'all' || (FL === 'left' ? Number(r.qty) > 0 : r.low)) && (!CAT || r.cat_code === CAT) && hits(Q, r.item_code + ' ' + r.item_name + ' ' + r.place); }); }
  /** ตารางรายการในใบรับ/ใบเบิกที่กำลังกรอก */
  function lines(f, rec) {
    return '<div class="lg2-add"><input class="p-in" id="lg2-pick" placeholder="' + (rec ? 'ค้นหาพัสดุเพื่อเพิ่ม' : 'ค้นหาพัสดุที่มีคงเหลือเพื่อเพิ่ม') + '" aria-label="เพิ่มพัสดุ"></div>' + (f.lines.length ? table('in', '<th class="k">รหัส</th><th>รายการ</th>' + (rec ? '' : '<th class="num">คงเหลือ</th>') + '<th class="num">จำนวน</th><th class="u">หน่วยนับ</th>' + (rec ? '<th class="num">ราคาต่อหน่วย</th>' : '') + '<th class="end"></th>', f.lines.map(function (l, i) {
      return '<tr><td class="k">' + esc(l.item_code) + '</td><td>' + esc(l.name) + '</td>' + (rec ? '' : '<td class="num">' + n0((bal(l.item_code) || {}).qty || 0) + '</td>') + '<td class="num"><input class="p-in num lg2-n" id="ln-' + i + '" data-l="qty" data-i="' + i + '" value="' + esc(l.qty) + '" inputmode="decimal" aria-label="จำนวน"></td><td class="u">' + esc(l.unit) + '</td>' + (rec ? '<td class="num"><input class="p-in num lg2-n" data-l="unit_price" data-i="' + i + '" value="' + esc(l.unit_price) + '" inputmode="decimal" aria-label="ราคาต่อหน่วย"></td>' : '') + '<td class="end"><button type="button" class="btn small ghost" data-a="ln-del" data-i="' + i + '">เอาออก</button></td></tr>';
    })) : '<p class="lg2-e">ยังไม่ได้เลือกพัสดุ</p>');
  }

  // ================================================================ ช่องค้นหาแบบเลือก
  function pickPerson(id, set) { var el = $(id); if (!el) return; U().combo(el, { source: people, text: function (p) { return p.full_name; }, sub: function (p) { return [p.position_title || p.position, p.dept].filter(Boolean).join(' · '); }, empty: 'ไม่พบในรายชื่อบุคลากร', onPick: function (p) { el.value = p.full_name; set(p); } }); }
  function pickItem(f, rec) {
    var el = $('lg2-pick'); if (!el) return;
    U().combo(el, { source: function () { var used = {}; f.forEach(function (l) { used[l.item_code] = 1; }); return (rec ? items().map(function (i) { return { item_code: String(i.item_code), name: i.item_name, unit: i.unit }; }) : D.rows.filter(function (r) { return Number(r.qty) > 0; }).map(function (r) { return { item_code: r.item_code, name: r.item_name, unit: r.unit, qty: r.qty }; })).filter(function (i) { return !used[i.item_code]; }); },
      text: function (i) { return i.name; }, sub: function (i) { return i.item_code + (rec ? ' · ' + (i.unit || '') : ' · คงเหลือ ' + n0(i.qty) + ' ' + i.unit); }, empty: rec ? 'ไม่พบในทะเบียนพัสดุ เพิ่มได้ที่หน้าทะเบียน' : 'ไม่มีคงเหลือในบัญชี',
      onPick: function (i) { f.push({ item_code: i.item_code, name: i.name, unit: i.unit, qty: '', unit_price: '' }); body(); var n = f.length - 1, q = $('ln-' + n) || document.querySelector('#lg2-r [data-o=qty][data-i="' + n + '"]'); if (q) q.focus(); } });
  }
  var AFTER = {
    issue: function () { pickPerson('is-w', function (p) { ISS.who = p.person_id; ISS.name = p.full_name; ISS.dept = p.dept || ''; $('is-g').value = ISS.dept; $('lg2-pick').focus(); }); pickItem(ISS.lines, false); },
    recv: function () { pickItem(REC.lines, true); var el = $('rc-p'); U().combo(el, { source: function () { return A.rowsOf(A.S.ref.vendors); }, text: function (v) { return v.vendor_name; }, hideEmpty: true, onPick: function (v) { el.value = REC.party = v.vendor_name; } }); },
    opening: function () { pickItem(OPN, true); },
    job: function () { pickPerson('ji-w', function (p) { JOB.issue.person_id = p.person_id; JOB.issue.person = p.full_name; JOB.issue.dept = p.dept || JOB.issue.dept; $('ji-g').value = JOB.issue.dept; }); }
  };

  // ================================================================ คำสั่ง
  function save(b, label, f) { if (b.disabled) return; var t = b.textContent; b.disabled = true; b.textContent = label; f().catch(bad).then(function () { b.disabled = false; b.textContent = t; }); }
  function out(o, b) { save(b || {}, 'กำลังจัดทำ…', function () { return reg(o).then(function (r) { toast('บันทึก ' + r.file + ' ในโฟลเดอร์ทะเบียนคุม แล้ว'); }); }); }
  function pdf(name, html, land, fy, b) { out({ kind: 'pdf', name: name, fy: fy, land: land, html: LP.page(html, land) }, b); }
  function dmy(s) { return LP.dmy(s); }
  function word(name, make, land, fy, b) { out({ kind: 'docx', name: name, fy: fy, land: land, pages: LP.blocks(make) }, b); }
  /** เมนูส่งออกของเอกสารที่เปิดอยู่: PDF · Word · Excel */
  function outs(b, name, make, land, fy, sheet) {
    A.pop([{ t: 'PDF', go: function () { pdf(name, make(), land, fy, b); } }, { t: 'Word (แก้ไขต่อได้)', go: function () { word(name, make, land, fy, b); } }].concat(sheet ? [{ t: 'Excel', go: function () { out({ kind: 'xlsx', name: name, fy: fy, sheets: [sheet()] }, b); } }] : []), { el: b });
  }
  var num = function (v) { return v === '' || v === null || v === undefined ? '' : Number(v); };
  function cardSheet(c) {
    var r = c.rows.map(function (x) { return [dmy(x.date), x.party, x.doc_no, num(x.price), num(x['in']), num(x.out), num(x.left), num(x.amount), x.note]; });
    if (c.carry.qty) r.unshift(['', 'ยอดยกมาจากปีงบประมาณ ' + (Number(c.fy) - 1), '', '', '', '', Number(c.carry.qty), Number(c.carry.value), '']);
    return { name: c.item.item_code, cols: ['วัน เดือน ปี', 'รับจาก/จ่ายให้', 'เลขที่เอกสาร', 'ราคาต่อหน่วย', 'รับ', 'จ่าย', 'คงเหลือ', 'ราคารวม', 'หมายเหตุ'], rows: r.concat([['', 'รวมทั้งสิ้น', '', '', num(c.sum['in']), num(c.sum.out), num(c.sum.left), num(c.sum.value), 'มูลค่าคงเหลือ']]) };
  }
  function personSheet(p) { return { name: 'สรุปการเบิก', cols: ['วัน เดือน ปี', 'เลขที่ใบเบิก', 'รหัส', 'รายการ', 'จำนวน', 'หน่วยนับ', 'ราคารวม', 'หมายเหตุ'], rows: p.rows.map(function (r) { return [dmy(r.date), r.doc_no, r.item_code || '', r.name, num(r.qty), r.unit, num(r.amount), r.note || r.purpose]; }) }; }
  function file(f) { var i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx'; i.onchange = function () { var x = i.files[0]; if (!x) return; var r = new FileReader(); r.onload = function () { f(String(r.result).split(',')[1], x.name); }; r.readAsDataURL(x); }; if (window.__ledgerFile) return window.__ledgerFile(f); i.click(); }
  function printDoc(id, b) { return api('doc', id).then(function (d) { pdf(d.type_name + ' ' + d.doc_no.replace('/', '-'), LP.doc(d, org()), false, d.fy, b); }); }
  function saveIssue(b, print) {
    save(b, 'กำลังบันทึก…', function () {
      if (!ISS.who || ISS.name !== $('is-w').value.trim()) { $('is-w').focus(); throw new Error('กรุณาเลือกผู้เบิกจากรายชื่อ'); }
      return api('issue', { date: ISS.date, person_id: ISS.who, dept: ISS.dept, purpose: ISS.purpose, lines: ISS.lines }).then(function (r) { ISS = null; toast('บันทึกใบเบิก ' + r.no + ' แล้ว'); if (print) printDoc(r.id); return again('doc:' + r.id); });
    });
  }
  var DO = {
    start: function (b) { save(b, 'กำลังบันทึก…', function () { return api('start', { start_date: $('lg2-sd').value, last_R: $('lg2-lr').value, last_D: $('lg2-ld').value }).then(function () { toast('บันทึกการเริ่มบัญชีแล้ว'); return load().then(function () { return go(D.queue.length ? 'queue' : 'bal'); }); }); }); },
    'card-print': function (b) { pdf('บัญชีวัสดุ ' + ONE.item.item_code + ' ' + ONE.item.item_name, LP.card(ONE, org()), true, FY, b); },
    'card-out': function (b) { var c = ONE; outs(b, 'บัญชีวัสดุ ' + c.item.item_code + ' ' + c.item.item_name, function () { return LP.card(c, org()); }, true, FY, function () { return cardSheet(c); }); },
    'person-out': function (b) { var p = ONE; outs(b, 'สรุปการเบิก ' + p.name, function () { return LP.person(p, org()); }, false, FY, function () { return personSheet(p); }); },
    'doc-out': function (b) { var d = ONE; outs(b, d.type_name + ' ' + d.doc_no.replace('/', '-'), function () { return LP.doc(d, org()); }, false, d.fy); },
    'person-print': function (b) { pdf('สรุปการเบิก ' + ONE.name, LP.person(ONE, org()), false, FY, b); },
    'doc-print': function (b) { pdf(ONE.type_name + ' ' + ONE.doc_no.replace('/', '-'), LP.doc(ONE, org()), false, ONE.fy, b); },
    'doc-job': function () { A.openJob(ONE.proc_id); },
    'doc-void': function () {
      var d = ONE; U().modal({ title: 'ยกเลิก' + d.type_name + ' ' + d.doc_no + '?', html: '<p>จำนวนในใบนี้จะไม่นับในบัญชี เอกสารและเลขที่ยังเก็บไว้ดูย้อนหลัง และไม่นำเลขนี้มาใช้ซ้ำ</p>' + fld('vd-r', 'เหตุผลที่ยกเลิก', inp('vd-r', '')), buttons: [{ label: 'ไม่ยกเลิก', value: null }, { label: 'ยกเลิกเอกสาร', value: true, cls: 'primary' }],
        collect: function () { return api('void', d.doc_id, $('vd-r').value).then(function () { return true; }); } }).then(function (ok) { if (!ok) return; toast('ยกเลิก ' + d.doc_no + ' แล้ว'); return again(); });
    },
    'card-edit': function () {
      var c = ONE, i = c.info; U().modal({ title: 'ข้อมูลหัวบัญชี ' + c.item.item_name, wide: true, html: '<div class="br-form">' + fld('ce-s', 'ขนาดหรือลักษณะ', inp('ce-s', i.spec_text)) + fld('ce-p', 'ที่เก็บ', inp('ce-p', i.place, { ph: 'เช่น ห้องพัสดุ ตู้ 2' })) + fld('ce-n', 'จำนวนอย่างต่ำ', inp('ce-n', i.min_qty, { num: 1 }), '', 'เหลือเท่านี้หรือน้อยกว่า โปรแกรมจะแจ้งว่าใกล้หมด') + fld('ce-x', 'จำนวนอย่างสูง', inp('ce-x', i.max_qty, { num: 1 })) + '</div>', buttons: [{ label: 'ยกเลิก', value: null }, { label: 'บันทึก', value: true, cls: 'primary' }],
        collect: function () { return api('item', { item_code: c.item.item_code, spec_text: $('ce-s').value, place: $('ce-p').value, min_qty: $('ce-n').value, max_qty: $('ce-x').value }).then(function () { return true; }); } }).then(function (ok) { if (ok) return again(); }).catch(bad);
    },
    'more-bal': function (b) {
      var y = D.fy, cols = [['รหัส', 9, 'c'], ['รายการ', 37, ''], ['หน่วยนับ', 9, 'c'], ['คงเหลือ', 10, 'n'], ['มูลค่า (บาท)', 14, 'n'], ['ที่เก็บ', 21, '']];
      A.pop([{ t: 'พิมพ์รายงานพัสดุคงเหลือ', go: function () { var r = balRows(); pdf('รายงานพัสดุคงเหลือ', LP.report('รายงานพัสดุคงเหลือ', 'ณ วันที่ ' + thd(today()), cols, r.map(function (x) { return [x.item_code, x.item_name, x.unit, Number(x.qty), Number(x.value), x.place]; }), org(), false, ['', 'รวม ' + r.length + ' รายการ', '', '', r.reduce(function (s, x) { return s + Number(x.value); }, 0), '']), false, y, b); } },
        { t: 'พิมพ์บัญชีวัสดุทุกรายการ' + (CAT ? 'ในหมวดนี้' : '') + ' ปี ' + y, go: function () { all(b, y); } }, { t: 'บัญชีวัสดุทุกรายการ' + (CAT ? 'ในหมวดนี้' : '') + ' เป็น Word', go: function () { all(b, y, true); } },
        '-', { t: 'ส่งออก Excel', go: function () { out({ kind: 'xlsx', name: 'พัสดุคงเหลือ', fy: y, sheets: [{ name: 'พัสดุคงเหลือ', cols: ['รหัส', 'รายการ', 'หมวด', 'หน่วยนับ', 'คงเหลือ', 'มูลค่า', 'จำนวนอย่างต่ำ', 'จำนวนอย่างสูง', 'ที่เก็บ', 'เคลื่อนไหวล่าสุด'], rows: balRows().map(function (x) { return [x.item_code, x.item_name, catName(x.cat_code), x.unit, Number(x.qty), Number(x.value), x.min_qty, x.max_qty, x.place, dmy(x.last_date)]; }) }] }, b); } }], { el: b });
    },
    'more-ppl': function (b) {
      var every = function (w) { save(b, 'กำลังจัดทำ…', function () { return ONE.reduce(function (p, r) { return p.then(function (h) { return api('person', r.who, FY).then(function (d) { h.push(d); return h; }); }); }, Promise.resolve([])).then(function (h) { if (!h.length) throw new Error('ยังไม่มีการเบิกในปีงบประมาณนี้'); var mk = function () { return h.map(function (d) { return LP.person(d, org()); }).join(''); }, o = { name: 'สรุปการเบิกวัสดุรายบุคคล ทุกคน', fy: FY, land: false }; return reg(Object.assign(o, w ? { kind: 'docx', pages: LP.blocks(mk) } : { kind: 'pdf', html: LP.page(mk(), false) })); }).then(function (r) { toast('บันทึก ' + r.file + ' ในโฟลเดอร์ทะเบียนคุม แล้ว'); }); }); };
      A.pop([{ t: 'พิมพ์สรุปทุกคน', go: function () { every(false); } }, { t: 'สรุปทุกคน เป็น Word', go: function () { every(true); } }, '-',
        { t: 'ส่งออก Excel', go: function () { out({ kind: 'xlsx', name: 'สรุปการเบิกรายบุคคล', fy: FY, sheets: [{ name: 'สรุป', cols: ['ผู้เบิก', 'ตำแหน่ง', 'กลุ่มงาน', 'ใบเบิก', 'รายการ', 'มูลค่า', 'เบิกล่าสุด'], rows: ONE.map(function (r) { return [r.name, r.position, r.dept, r.docs, r.lines, r.amount, dmy(r.last)]; }) }] }, b); } }], { el: b });
    },
    'job-reg': function (b) { var l = JOB.lines[Number(b.getAttribute('data-i'))]; window.ItemUI.form({ job: { name: l.name, unit: l.unit, no: 1, of: 1 } }).then(function (r) { if (!r || r === 'skip') return; var x = r.link || r; l.item_code = String(x.item_code); l.item_name = x.item_name; l.item_unit = x.unit; l.bq = norm(x.unit) !== norm(l.unit) ? '' : l.qty; body(); }).catch(bad); },
    'job-post': function (b) {
      save(b, 'กำลังลงบัญชี…', function () {
        var j = JOB, miss = j.lines.filter(function (l) { return l.dest === 'stock' && !l.item_code; })[0], I = j.issue; if (miss) throw new Error('“' + miss.name + '” ยังไม่มีรหัสในทะเบียนพัสดุ');
        if (I.on && $('ji-w').value.trim() !== I.person) { $('ji-w').focus(); throw new Error('กรุณาเลือกผู้เบิกจากรายชื่อ'); }
        return api('post_job', { proc_id: j.proc_id, date: j.date, lines: j.lines.map(function (l) { return { line_no: l.line_no, dest: l.dest, item_code: l.item_code, qty: l.bq, kind_name: l.kind_name || l.name, type_name: l.type_name, life: l.life, place: l.place, brand: l.brand, model: l.model, serials: String(l.sn || '').split(',').map(function (s) { return s.trim(); }) }; }), issue: I })
          .then(function (r) { toast('ลงบัญชีแล้ว ใบรับ ' + r.receive.no + (r.issue ? ' ใบเบิก ' + r.issue.no : '') + (r.assets.length ? ' ครุภัณฑ์ ' + r.assets.length + ' ชิ้น' : '')); if (window.AssetUI) window.AssetUI.stale(); return load().then(function () { return go(D.queue.length ? 'queue' : 'doc:' + (r.issue || r.receive).id); }); });
      });
    },
    'ln-del': function (b) { (V === 'recv' ? REC : ISS).lines.splice(Number(b.getAttribute('data-i')), 1); body(); },
    'rec-save': function (b) { save(b, 'กำลังบันทึก…', function () { return api('receive', { date: REC.date, party_name: REC.party, ref_text: REC.ref, lines: REC.lines }).then(function (r) { REC = null; toast('บันทึกใบรับ ' + r.no + ' แล้ว'); return again('doc:' + r.id); }); }); },
    'iss-save': function (b) { saveIssue(b, true); }, 'iss-only': function (b) { saveIssue(b, false); },
    'open-del': function (b) { var r = OPN[Number(b.getAttribute('data-i'))]; if (r.was) r.qty = 0; OPN.splice(OPN.indexOf(r), 1); (OPN.gone = OPN.gone || []).push({ item_code: r.item_code, qty: 0, unit_price: 0 }); body(); },
    'open-save': function (b) { save(b, 'กำลังบันทึก…', function () { var gone = (OPN.gone || []).filter(function (g) { return !OPN.some(function (r) { return r.item_code === g.item_code; }); }); return api('opening', OPN.filter(function (r) { return !r.locked; }).concat(gone)).then(function (r) { toast('บันทึกยอดยกมา ' + r.saved + ' รายการแล้ว'); return again('opening'); }); }); },
    'open-tpl': function (b) { out({ kind: 'xlsx', name: 'แบบกรอกยอดยกมา', fy: D.fy, sheets: [{ name: 'ยอดยกมา', cols: ['รหัสพัสดุ', 'รายการ', 'หน่วยนับ', 'จำนวน', 'ราคาต่อหน่วย'], rows: items().map(function (i) { return [String(i.item_code), i.item_name, i.unit, '', '']; }) }] }, b); },
    'open-file': function () { file(function (b64) { api('file', 'opening', b64).then(function (r) { var at = {}; OPN.forEach(function (x) { at[x.item_code] = x; }); r.good.forEach(function (g) { if (!at[g.item_code]) OPN.push(g); else if (!at[g.item_code].locked) { at[g.item_code].qty = g.qty; at[g.item_code].unit_price = g.unit_price; } }); body(); if (r.bad.length) U().modal({ title: 'อ่านไม่ได้ ' + r.bad.length + ' แถว', html: '<p>อ่านได้ ' + r.good.length + ' รายการ แถวต่อไปนี้ยังไม่นำเข้า</p><ul class="it-like">' + r.bad.slice(0, 50).map(function (x) { return '<li><span class="c">' + esc(x.where) + '</span><span class="n">' + esc(x.name) + '</span><span class="muted">' + esc(x.why) + '</span></li>'; }).join('') + '</ul>' }); else toast('อ่านได้ ' + r.good.length + ' รายการ ตรวจแล้วกดบันทึกยอดยกมา'); }).catch(bad); }); },
    'cnt-save': function (b) { save(b, 'กำลังบันทึก…', function () { return api('adjust', { date: CNT.date, reason: CNT.reason, lines: Object.keys(CNT.n).filter(function (c) { return nz(CNT.n[c]); }).map(function (c) { return { item_code: c, count: CNT.n[c] }; }) }).then(function (r) { CNT = null; toast('บันทึกใบปรับยอด ' + r.no + ' แล้ว'); return again('doc:' + r.id); }); }); },
    'cnt-print': function (b) { var r = D.rows.filter(function (x) { return Number(x.qty) > 0 && hits(Q, x.item_code + ' ' + x.item_name + ' ' + x.place); }); pdf('ใบตรวจนับพัสดุ', LP.report('ใบตรวจนับพัสดุ', 'ยอดในบัญชี ณ วันที่ ' + thd(today()), [['รหัส', 10, 'c'], ['รายการ', 36, ''], ['ที่เก็บ', 17, ''], ['หน่วยนับ', 9, 'c'], ['ในบัญชี', 10, 'n'], ['นับได้', 9, 'n'], ['ต่าง', 9, 'n']], r.map(function (x) { return [x.item_code, x.item_name, x.place, x.unit, Number(x.qty), '', '']; }), org(), false), false, D.fy, b); },
    'his-file': function () { file(function (b64, name) { api('history_check', { b64: b64 }).then(function (r) { HIS = { b64: b64, name: name, r: r }; body(); }).catch(bad); }); },
    'his-save': function (b) { save(b, 'กำลังนำเข้า…', function () { return api('history', { b64: HIS.b64, commit: true, add: true }).then(function (r) { HIS = null; toast('นำเข้า ' + n0(r.receipts + r.issues) + ' ใบแล้ว'); FY = r.years[r.years.length - 1]; return again('people'); }); }); },
    'his-undo': function () { U().modal({ title: 'ยกเลิกการนำเข้ารายการเดิม?', html: '<p>รายการเดิม ' + n0(D.history) + ' ใบจะไม่แสดงอีก บัญชีปีนี้ไม่เปลี่ยน และนำเข้าใหม่ภายหลังได้</p>', buttons: [{ label: 'ไม่ยกเลิก', value: false }, { label: 'ยกเลิกการนำเข้า', value: true, cls: 'primary' }] }).then(function (ok) { if (ok) return api('history_undo').then(function () { toast('ยกเลิกการนำเข้าแล้ว'); FY = D.fy; return again('hist'); }); }).catch(bad); }
  };
  function all(b, y, w) { save(b, 'กำลังจัดทำ…', function () { return api('cards', y, CAT).then(function (c) { if (!c.length) throw new Error('ไม่มีรายการรับจ่ายในปีงบประมาณ ' + y); var mk = function () { return c.map(function (x) { return LP.card(x, org()); }).join(''); }, o = { name: 'บัญชีวัสดุ ทุกรายการ' + (CAT ? ' หมวด ' + CAT : ''), fy: y, land: true }; return reg(Object.assign(o, w ? { kind: 'docx', pages: LP.blocks(mk) } : { kind: 'pdf', html: LP.page(mk(), true) })); }).then(function (r) { toast('บันทึก ' + r.file + ' ในโฟลเดอร์ทะเบียนคุม แล้ว'); }); }); }

  var bound = false, tm;
  function bind() {
    if (bound) return; bound = true; var r = $('page-ledger');
    r.addEventListener('click', function (e) {
      var x = function (s) { return e.target.closest(s); }, b;
      if ((b = x('[data-v]'))) { e.preventDefault(); return go(b.getAttribute('data-v')); }
      if ((b = x('[data-a]'))) { try { DO[b.getAttribute('data-a')](b); } catch (er) { bad(er); } return; }
      if ((b = x('[data-fl]'))) { FL = b.getAttribute('data-fl'); return body(); }
      if ((b = x('[data-card]'))) { e.preventDefault(); return go('card:' + b.getAttribute('data-card') + ':' + (FY || D.fy)); }
      if ((b = x('[data-who]'))) { e.preventDefault(); return go('person:' + b.getAttribute('data-who') + ':' + FY); }
      if ((b = x('[data-doc]'))) { e.preventDefault(); return go('doc:' + b.getAttribute('data-doc')); }
      if ((b = x('[data-asset]'))) { e.preventDefault(); return window.AssetUI.open(b.getAttribute('data-asset')); }
      if ((b = x('tr[data-go]'))) go(b.getAttribute('data-go'));
    });
    r.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('tr[data-go]')) go(e.target.getAttribute('data-go')); });
    r.addEventListener('input', function (e) {
      var t = e.target, a = function (k) { return t.getAttribute(k); }, i = Number(a('data-i'));
      if (t.id === 'lg2-q') { Q = t.value; clearTimeout(tm); tm = setTimeout(body, 140); }
      else if (a('data-l')) (V === 'recv' ? REC : ISS).lines[i][a('data-l')] = t.value; else if (a('data-f')) (V === 'recv' ? REC : ISS)[a('data-f')] = t.value;
      else if (a('data-o')) OPN[i][a('data-o')] = t.value; else if (a('data-c')) CNT[a('data-c')] = t.value; else if (a('data-j') && t.tagName !== 'SELECT') JOB.lines[i][a('data-j')] = t.value;
      else if (a('data-n')) { var c = a('data-n'); CNT.n[c] = t.value; var d = nz(t.value) && !isNaN(t.value) ? Number(t.value) - Number(bal(c).qty) : ''; var o = t.closest('tr').querySelector('.df'); o.textContent = d === '' ? '' : (d > 0 ? '+' : '') + n0(d); o.classList.toggle('low', !!d); var k = Object.keys(CNT.n).filter(function (z) { return nz(CNT.n[z]) && Number(CNT.n[z]) !== Number(bal(z).qty); }).length; $('ct-s').textContent = k ? 'ต่างจากบัญชี ' + k + ' รายการ' : 'ยังไม่มีรายการที่ต่างจากบัญชี'; }
      else if (t.id === 'ji-g') JOB.issue.dept = t.value; else if (t.id === 'ji-p') JOB.issue.purpose = t.value;
    });
    r.addEventListener('change', function (e) {
      var t = e.target, a = function (k) { return t.getAttribute(k); };
      if (t.id === 'lg2-c') { CAT = t.value; body(); } else if (t.id === 'lg2-dt') { DT = t.value; body(); }
      else if (t.id === 'lg2-fy') { FY = t.value; fetch1().then(function () { draw(); if (A.crumb) A.crumb(); }).catch(function (er) { if (V === 'person') { bad(er); return go('people', { quiet: true }); } bad(er); }); }
      else if (t.id === 'ji-on') { JOB.issue.on = t.checked; body(); } else if (t.id === 'ji-d') JOB.issue.date = t.value;
      else if (a('data-f') && t.type !== 'search') (V === 'recv' ? REC : ISS)[a('data-f')] = t.value; else if (a('data-c')) CNT[a('data-c')] = t.value;
      else if (a('data-j') && t.tagName === 'SELECT') { var l = JOB.lines[Number(a('data-i'))]; l[a('data-j')] = t.value; if (a('data-j') === 'type_name') { var ty = window.AssetUI.types().filter(function (x) { return x[0] === t.value; })[0]; l.life = ty ? ty[1] : ''; } body(); }
    });
    // คลิกขวา: เปิดดูรายวัสดุหรือรายบุคคลจากแถว
    if (A.ctx) A.ctx(function (t) {
      if (!t.closest('#page-ledger')) return null; var tr = t.closest('tr[data-go]'); if (!tr) return null; var p = tr.getAttribute('data-go');
      return [{ t: 'เปิด', go: function () { go(p); } }].concat(/^card:/.test(p) ? [{ t: 'พิมพ์บัญชีวัสดุ', go: function () { var a = p.split(':'); api('card', a[1], a[2]).then(function (c) { pdf('บัญชีวัสดุ ' + c.item.item_code + ' ' + c.item.item_name, LP.card(c, org()), true, a[2]); }).catch(bad); } }] : /^doc:/.test(p) ? [{ t: 'พิมพ์เอกสาร', go: function () { printDoc(p.slice(4)).catch(bad); } }] : []);
    });
  }
  function show() { bind(); return load().then(function () { if (!D.start || V === 'start') V = D.start ? 'bal' : 'start'; return fetch1(); }).then(function () { draw(); if (A.crumb) A.crumb(); }).catch(function (e) { $('page-ledger').innerHTML = '<p class="lg2-e">' + esc(e.message) + '</p>'; }); }
  function crumbs() {
    if (!D) return []; var p = PARENT[V], c = V === 'start' ? [{ t: 'เริ่มใช้บัญชีวัสดุ' }] : [{ t: NAME[p || V], go: p ? function () { go(p); } : null }];
    if (p && V !== 'start' && ONE) c.push({ t: V === 'card' ? ONE.item.item_name : V === 'person' ? ONE.name : V === 'doc' ? ONE.doc_no : ONE.subject }); return c;
  }
  window.LedgerUI = { go: function (p) { A.setView('ledger'); return load().then(function () { return go(p, { quiet: true }); }).catch(bad); }, api: api, types: function () { return []; } };
  window.Tools.add({ id: 'ledger', name: 'บัญชีวัสดุ', order: 44, code: 'Digit5', key: 'Ctrl+5', desc: 'รับเข้า เบิกจ่าย ยอดคงเหลือ และสรุปรายบุคคล',
    icon: '<path d="M5 17l19-9 19 9v24a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" fill="#1369b8"/><path d="M5 17l19-9 19 9-1.5 3L24 11.6 6.5 20z" fill="#0d4f8e"/><rect x="11" y="23" width="26" height="20" fill="#fff"/><rect x="13.5" y="33" width="9.5" height="8" rx="1" fill="#e0a43a"/><rect x="25" y="33" width="9.5" height="8" rx="1" fill="#e9b44c"/><rect x="19" y="24.5" width="9.5" height="8" rx="1" fill="#fbd577"/>',
    show: function () { return (A.has('officer') || A.has('head') || A.has('admin') || A.has('finance')) && !!(A.S.isLocal || A.S.view); }, badge: function () { return D ? D.queue.length : 0; },
    page: { show: show, place: place, go: function (p) { return load().then(function () { return go(p, { quiet: true }); }); }, front: function () { go('bal'); }, crumbs: crumbs, box: function () { return $('lg2-r'); }, reset: function () { D = ISS = REC = JOB = CNT = OPN = HIS = ONE = null; V = 'bal'; K = FY = Q = CAT = DT = ''; FL = 'all'; } },
    actions: [['lg-q', 'ลงบัญชีงานที่ตรวจรับแล้ว', 'queue', 'รับเข้า ตรวจรับ'], ['lg-out', 'เบิกจ่ายพัสดุ', 'issue', 'ใบเบิก จ่าย'], ['lg-in', 'รับพัสดุเข้า', 'recv', 'บริจาค รับโอน ใบรับ'], ['lg-bal', 'ยอดพัสดุคงเหลือ', 'bal', 'เหลือ ใกล้หมด สต๊อก'], ['lg-who', 'ใครเบิกอะไรไปบ้าง', 'people', 'สรุปรายบุคคล ผู้เบิก']].map(function (x) { return { id: x[0], name: x[1], desc: 'บัญชีวัสดุ', more: x[3], go: function () { window.LedgerUI.go(x[2]); } }; }),
    help: '<p>เมื่อตรวจรับงานจัดซื้อแล้ว งานจะขึ้นที่ <b>รอลงบัญชี</b> เปิดแล้วกด <b>ลงบัญชี</b> ครั้งเดียว จะได้ใบรับและใบเบิกพร้อมเลขที่ โดยไม่ต้องพิมพ์รายการซ้ำ</p><p>ดูว่าพัสดุแต่ละรายการรับจากใคร จ่ายให้ใคร เมื่อใด ที่ <b>พัสดุคงเหลือ</b> แล้วเปิดรายการนั้น · ดูว่าใครเบิกอะไรไปบ้างที่ <b>สรุปการเบิกรายบุคคล</b> · ทั้งสองหน้าพิมพ์เป็นเอกสารคุมได้</p><p>ลงผิดให้เปิดเอกสารแล้วกด <b>ยกเลิกเอกสาร</b> พร้อมเหตุผล ถ้ามีการเบิกจากใบรับนั้นแล้ว ให้ยกเลิกใบเบิกก่อน</p>' });
})();
