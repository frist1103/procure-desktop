/* report-ui.js — รายงานสรุป: ยอดจัดซื้อรายเดือน แยกร้านค้า หมวดพัสดุ โครงการ · กดแถวเพื่อดูงานที่รวมอยู่ · ส่งออก Excel
 * คิดจากข้อมูลในเครื่องทั้งหมด (window.api.report) ไม่ใช้อินเทอร์เน็ต */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, D = null, BY = 'month', FY = '', ST = 'ordered', KEY = '', SEQ = 0;
  var TAB = [['month', 'รายเดือน', 'เดือน'], ['vendor', 'ตามร้านค้า', 'ร้านค้า'], ['cat', 'ตามหมวดพัสดุ', 'หมวดพัสดุ'], ['project', 'ตามโครงการ', 'โครงการและกิจกรรม'], ['jobs', 'รายการงานทั้งหมด', 'งาน']];
  var MF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  function U() { return window.ProcUI; }
  function money(n) { return U().money(n); }
  function r2(n) { return Math.round(n * 100) / 100; }
  function day(r) { return r.d.po || r.d.req || r.d.tor || r.d.at; }
  function thd(s) { return window.BrandUI.thd(s); }
  /** ปีงบประมาณของงาน: ตามที่ระบุในงาน ถ้าไม่มีใช้วันที่ (ต.ค. เริ่มปีใหม่) */
  function fy(r) { if (r.fy) return r.fy; var m = day(r).match(/^(\d{4})-(\d{2})/); return m ? String(+m[1] + 543 + (+m[2] >= 10 ? 1 : 0)) : ''; }
  function years() { var y = {}; D.forEach(function (r) { if (fy(r)) y[fy(r)] = 1; }); var c = String(((A.S.ref || {}).config || {}).fiscal_year_current || ''); if (c) y[c] = 1; return Object.keys(y).sort().reverse(); }
  function rows() { var o = (U().meta() || {}).statusOrder || [], min = o.indexOf('ordered'); return D.filter(function (r) { return r.st !== 'void' && (!FY || fy(r) === FY) && (ST === 'all' || o.indexOf(r.st) >= min); }); }
  function groups(a) {
    if (BY === 'month') {
      var by = {}; a.forEach(function (r) { var k = day(r).slice(0, 7); (by[k] = by[k] || { k: k, n: 0, amt: 0 }).n++; by[k].amt += r.amt; });
      if (!FY) return Object.keys(by).sort().map(function (k) { by[k].t = monthName(k); return by[k]; });
      var out = [], y = +FY - 543; [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(function (m) { var k = (m >= 10 ? y - 1 : y) + '-' + ('0' + m).slice(-2); out.push(by[k] || { k: k, n: 0, amt: 0 }); out[out.length - 1].t = monthName(k); delete by[k]; });
      return out.concat(Object.keys(by).sort().map(function (k) { by[k].t = monthName(k); return by[k]; }));
    }
    var g = {}, add = function (k, t, s, r, amt) { var x = g[k] = g[k] || { k: k, t: t, s: s, n: 0, amt: 0 }; x.n++; x.amt += amt; };
    a.forEach(function (r) {
      if (BY === 'vendor') add(r.vid || '-', r.v || 'ยังไม่ได้เลือกร้านค้า', '', r, r.amt);
      else if (BY === 'project') add(r.pid || 'n=' + (r.a || r.pj || ''), r.a || r.pj || 'ไม่ได้ระบุโครงการ', r.a && r.pj !== r.a ? r.pj : '', r, r.amt);
      else Object.keys(r.cats).forEach(function (c) { add(c, c, '', r, r.cats[c]); });
    });
    return Object.keys(g).map(function (k) { return g[k]; }).sort(function (x, y) { return y.amt - x.amt; });
  }
  function monthName(k) { var m = k.match(/^(\d{4})-(\d{2})$/); return m ? MF[m[2] - 1] + ' ' + (+m[1] + 543) : 'ไม่ได้ระบุวันที่'; }
  function inKey(r) { return BY === 'month' ? day(r).slice(0, 7) === KEY : BY === 'vendor' ? (r.vid || '-') === KEY : BY === 'project' ? (r.pid || 'n=' + (r.a || r.pj || '')) === KEY : BY === 'cat' ? r.cats[KEY] !== undefined : true; }
  function amtOf(r) { return BY === 'cat' && KEY ? r.cats[KEY] : r.amt; }
  function sum(a, f) { return r2(a.reduce(function (t, r) { return t + f(r); }, 0)); }
  function tab() { return TAB.filter(function (t) { return t[0] === BY; })[0]; }
  function title() { return 'ยอดจัดซื้อ' + tab()[1]; }
  function statusName(s) { return s === 'issued' ? 'เสร็จสิ้น' : ((U().meta() || {}).status || {})[s] || s; }

  function jobTable(a) {
    var s = a.slice().sort(function (x, y) { return day(x) < day(y) ? 1 : -1; });
    return !s.length ? '<p class="muted">ไม่มีงานในช่วงนี้</p>' : '<table class="jobs lnk-t rp-t"><thead><tr><th class="d">วันที่</th><th>งาน</th><th>ร้านค้า</th><th class="s">สถานะ</th><th class="num">ยอดเงิน (บาท)</th></tr></thead><tbody>' + s.slice(0, 200).map(function (r) { return '<tr><td class="d">' + esc(thd(day(r))) + '</td><td><b>' + A.link('job', r.id, r.n || 'งานที่ยังไม่มีชื่อ') + '</b><div class="muted small">' + (r.no ? 'เลขที่ ' + esc(r.no) : 'ยังไม่มีเลขที่') + '</div></td><td>' + (r.vid ? A.link('vendor', r.vid, r.v) : '<span class="muted">-</span>') + '</td><td class="s">' + esc(statusName(r.st)) + '</td><td class="num">' + money(amtOf(r)) + '</td></tr>'; }).join('') + '</tbody><tfoot><tr><td colspan="4">รวม ' + s.length + ' งาน</td><td class="num">' + money(sum(s, amtOf)) + '</td></tr></tfoot></table>' + (s.length > 200 ? '<p class="muted small">แสดง 200 งานล่าสุด ส่งออก Excel เพื่อดูครบ ' + s.length + ' งาน</p>' : '');
  }
  function draw() {
    var root = $('page-report'); if (!$('rp-l')) root.innerHTML = '<div class="two"><nav id="rp-l" aria-label="รายงาน"></nav><div class="pg" id="rp-r"></div></div>';
    A.side($('rp-l'), 'report', [{ id: 'a', h: 'สรุปยอดจัดซื้อ', items: TAB.slice(0, 4).map(item) }, { id: 'b', h: 'รายการ', items: [item(TAB[4])] }]); A.crumb();
    if (!D) { $('rp-r').innerHTML = ''; return; }
    var a = rows(), g = BY === 'jobs' ? [] : groups(a), total = BY === 'cat' ? sum(g, function (x) { return x.amt; }) : sum(a, function (r) { return r.amt; }), top = g.reduce(function (m, x) { return Math.max(m, x.amt); }, 0), one = KEY && g.filter(function (x) { return x.k === KEY; })[0];
    var h = '<div class="pg-in"><div class="p-head"><h2>' + esc(KEY ? (one ? one.t : 'ไม่มีข้อมูลในช่วงนี้') : title()) + '</h2><select id="rp-fy" aria-label="ปีงบประมาณ"><option value="">ทุกปีงบประมาณ</option>' + years().map(function (y) { return '<option value="' + y + '"' + (y === FY ? ' selected' : '') + '>ปีงบประมาณ ' + y + '</option>'; }).join('') + '</select><select id="rp-st" aria-label="งานที่นับ"><option value="ordered">ออกใบสั่งซื้อแล้ว</option><option value="all"' + (ST === 'all' ? ' selected' : '') + '>ทุกงาน รวมงานที่ยังไม่สั่งซื้อ</option></select><span class="sp"></span><button type="button" class="btn" id="rp-x">ส่งออก Excel</button></div>' +
      '<p class="rp-s">' + (KEY ? '' : a.length + ' งาน รวม <b>' + money(total) + '</b> บาท <span class="muted small">' + (BY === 'month' ? 'นับตามวันที่ใบสั่งซื้อ หรือวันที่ขอซื้อถ้ายังไม่สั่ง' : BY === 'cat' ? 'งานที่มีพัสดุหลายหมวดนับในทุกหมวดที่มี' : '') + ' ไม่รวมงานที่ยกเลิก</span>') + '</p>';
    if (KEY) h += jobTable(a.filter(inKey)); else if (BY === 'jobs') h += jobTable(a);
    else h += g.length ? '<table class="jobs rp-t"><thead><tr><th>' + tab()[2] + '</th><th class="b" aria-label="สัดส่วน"></th><th class="num n">จำนวนงาน</th><th class="num">ยอดเงิน (บาท)</th><th class="num p">ร้อยละ</th></tr></thead><tbody>' + g.map(function (x) { return '<tr' + (x.n ? ' class="rgo" data-k="' + esc(x.k) + '"' : '') + '><td>' + (x.n ? '<button type="button" class="nm">' + esc(x.t) + '</button>' : '<span class="muted">' + esc(x.t) + '</span>') + (x.s ? '<div class="muted small">' + esc(x.s) + '</div>' : '') + '</td><td class="b"><i style="width:' + (top ? Math.max(x.amt ? 1 : 0, x.amt / top * 100) : 0).toFixed(1) + '%"></i></td><td class="num n">' + (x.n || '<span class="muted">-</span>') + '</td><td class="num">' + (x.n ? money(x.amt) : '<span class="muted">-</span>') + '</td><td class="num p">' + (total && x.amt ? (x.amt / total * 100).toFixed(1) : '<span class="muted">-</span>') + '</td></tr>'; }).join('') + '</tbody><tfoot><tr><td>รวม</td><td></td><td class="num n">' + (BY === 'cat' ? '' : a.length) + '</td><td class="num">' + money(total) + '</td><td class="num p"></td></tr></tfoot></table>' : '<p class="muted">ยังไม่มีงานที่ออกใบสั่งซื้อในปีนี้ เลือก “ทุกงาน” เพื่อดูงานที่ยังไม่สั่งซื้อ</p>';
    $('rp-r').innerHTML = h + '</div>';
    $('rp-fy').onchange = function () { FY = this.value; draw(); }; $('rp-st').onchange = function () { ST = this.value; draw(); }; $('rp-x').onclick = out;
  }
  function item(t) { return { t: t[1], on: t[0] === BY, at: 'data-by="' + t[0] + '"' }; }
  function go(p) { var i = p.indexOf('|'); BY = i < 0 ? p || 'month' : p.slice(0, i); KEY = i < 0 ? '' : p.slice(i + 1); if (D) { draw(); $('rp-r').scrollTop = 0; } }
  function move(p) { A.mark(); go(p); }
  /** ส่งออก: แผ่นสรุปที่เห็นอยู่ + แผ่นรายการงานทั้งหมดที่รวมในสรุป */
  function out() {
    var b = $('rp-x'), a = rows(), g = BY === 'jobs' || KEY ? [] : groups(a), list = (KEY ? a.filter(inKey) : a).slice().sort(function (x, y) { return day(x) < day(y) ? -1 : 1; }), thv = function (s) { var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + (+m[1] + 543) : ''; };
    var sh = [], nm = KEY ? $('rp-r').querySelector('h2').textContent : title(); b.disabled = true;
    if (g.length) sh.push({ name: tab()[1], cols: [tab()[2]].concat(BY === 'project' ? ['โครงการ'] : [], ['จำนวนงาน', 'ยอดเงิน (บาท)']), rows: g.map(function (x) { return [x.t].concat(BY === 'project' ? [x.s] : [], [x.n, r2(x.amt)]); }).concat([['รวม'].concat(BY === 'project' ? [''] : [], [BY === 'cat' ? '' : a.length, sum(g, function (x) { return x.amt; })])]) });
    sh.push({ name: 'รายการงาน', cols: ['วันที่', 'เลขที่ขอซื้อ', 'ชื่องาน', 'ร้านค้า', 'โครงการ', 'กิจกรรม', 'หน่วยงาน', 'สถานะ', 'ยอดเงิน (บาท)'], rows: list.map(function (r) { return [thv(day(r)), r.no, r.n, r.v, r.pj, r.a, r.dept, statusName(r.st), r2(amtOf(r))]; }).concat([['รวม', '', '', '', '', '', '', '', sum(list, amtOf)]]) });
    window.api.report('xlsx', { name: 'รายงาน' + nm + (FY ? ' ปีงบประมาณ ' + FY : ''), sheets: sh }).then(function (r) { if (!r.ok) throw new Error(r.error.message); A.toast('บันทึก “' + r.data.name + '” ไว้ในโฟลเดอร์ดาวน์โหลดแล้ว'); }).catch(function (e) { A.toast(e.message, true); }).then(function () { b.disabled = false; });
  }
  function load() { var my = ++SEQ; return window.api.report('data').then(function (r) { if (!r.ok) throw new Error(r.error.message); return r.data; }).then(function (d) { if (my !== SEQ) return d; D = d; if (!FY) FY = String(((A.S.ref || {}).config || {}).fiscal_year_current || ''); return d; }); }
  function show() { bind(); if (!$('rp-l')) draw(); load().then(function () { if (!$('page-report').hidden) { var t = $('rp-r').scrollTop; draw(); $('rp-r').scrollTop = t; } }).catch(function (e) { A.toast(e.message, true); }); }
  function bind() {
    var root = $('page-report'); if (root.__b) return; root.__b = 1;
    root.addEventListener('click', function (e) { var b = e.target.closest('[data-by]'), k = e.target.closest('tr[data-k]'); if (b) move(b.getAttribute('data-by')); else if (k && !String(getSelection())) move(BY + '|' + k.getAttribute('data-k')); });
  }
  window.ReportUI = { load: load };
  window.Tools.add({ id: 'report', name: 'รายงานสรุป', order: 50, desc: 'ยอดจัดซื้อรายเดือน ร้านค้า หมวด และโครงการ',
    icon: '<rect x="6" y="6" width="36" height="36" rx="4" fill="#dceefb"/><path d="M6 14v-4a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v4z" fill="#1369b8"/><rect x="12" y="27" width="6" height="10" rx="1" fill="#9cc8ec"/><rect x="21" y="20" width="6" height="17" rx="1" fill="#1369b8"/><rect x="30" y="24" width="6" height="13" rx="1" fill="#2f9a68"/>',
    page: { show: show, place: function () { return KEY ? BY + '|' + KEY : BY; }, go: go, front: function () { if (KEY || BY !== 'month') move('month'); }, box: function () { return $('rp-r'); },
      crumbs: function () { var a = [{ t: tab()[1], go: function () { if (KEY) move(BY); } }]; if (KEY && D) { var x = groups(rows()).filter(function (g) { return g.k === KEY; })[0]; if (x) a.push({ t: x.t }); } return a; },
      menu: function () { return TAB.map(function (t) { return { t: t[1], on: t[0] === BY && A.viewNow() === 'report', go: function () { if (A.viewNow() !== 'report') A.setView('report'); move(t[0]); } }; }); },
      reset: function () { D = null; FY = ''; BY = 'month'; KEY = ''; $('page-report').innerHTML = ''; } },
    actions: TAB.map(function (t) { return { id: 'rp-' + t[0], name: 'รายงาน' + t[1], desc: 'ส่งออก Excel ได้', more: 'สรุป ยอด สถิติ', go: function () { A.setView('report'); move(t[0]); } }; }) });
})();
