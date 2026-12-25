/* ledger-paper.js — แบบพิมพ์ของบัญชีวัสดุและทะเบียนครุภัณฑ์ ใช้ HTML ชุดเดียวกันทั้งที่เห็นในจอและที่พิมพ์
 * บัญชีวัสดุ (รายรายการ) และสรุปการเบิกวัสดุรายบุคคล: หน้าตาตามแบบที่โรงเรียนใช้ · ใบเบิกพัสดุ · ทะเบียนคุมทรัพย์สิน · รายงานพัสดุคงเหลือ */
(function () {
  'use strict';
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function n2(n) { return n === '' || n === null || n === undefined ? '' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function th(s) { return String(s).replace(/\d/g, function (d) { return '๐๑๒๓๔๕๖๗๘๙'[d]; }); }
  function dmy(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + (Number(m[1]) + 543) : ''; }
  var MON = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  function dlong(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Number(m[3]) + ' ' + MON[m[2] - 1] + ' ' + (Number(m[1]) + 543) : '......................................'; }
  function f(label, v, w) { return '<div class="sp-f' + (w ? ' ' + w : '') + '"><b>' + label + '</b><span>' + (v === '' || v === undefined || v === null ? '&nbsp;' : v) + '</span></div>'; }
  /**
   * แบ่งแถวเป็นแผ่นตามความสูงจริงของตัวอักษรในเครื่องนี้: วาดนอกจอด้วยขนาดกระดาษจริง วัดทุกแถว แล้วจัดลงแผ่น
   * sec(แถวของแผ่น, แผ่นที่ (เริ่ม 0), จำนวนแผ่น, จำนวนบรรทัดว่างที่เติมได้) → HTML ของแผ่นนั้น · ส่วนท้ายอยู่แผ่นสุดท้าย
   */
  var WHOLE = false;
  function fit(rows, land, sec) {
    if (WHOLE) return sec(rows, 0, 1, 0); // ไฟล์ Word แบ่งหน้าเอง
    var box = document.createElement('div'), P = [[]], n = 0, i = 0; box.className = 'spp'; box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;width:' + (land ? 271 : 184) + 'mm'; box.innerHTML = sec(rows, 0, 1, 0) + '<i style="display:block;height:100mm"></i>'; document.body.appendChild(box);
    var mm = box.lastChild.getBoundingClientRect().height / 100, H = [].map.call(box.querySelector('.sp-t > tbody').children, function (r) { return r.getBoundingClientRect().height; }), all = box.firstChild.getBoundingClientRect().height, cap = (land ? 186 : 273) * mm - 2 * mm - (all - H.reduce(function (x, y) { return x + y; }, 0)); box.remove();
    rows.forEach(function (r) { var h = H[i++]; if (n + h > cap && P[P.length - 1].length) { P.push([]); n = 0; } P[P.length - 1].push(r); n += h; });
    if (!rows.length) n = H[0] || 0; var free = Math.max(0, Math.floor((cap - n) / ((land ? 7 : 7.6) * mm)));
    return P.map(function (rs, k) { return sec(rs, k, P.length, k === P.length - 1 ? free : 0); }).join('');
  }
  function blank(n, cols) { var s = ''; for (var i = 0; i < n; i++) s += '<tr class="b">' + new Array(cols + 1).join('<td>&nbsp;</td>') + '</tr>'; return s; }
  function td(v, c) { return '<td' + (c ? ' class="' + c + '"' : '') + '>' + v + '</td>'; }

  /** บัญชีวัสดุ 1 รายการ · o.live = แสดงในจอ (แผ่นเดียว ไม่เติมบรรทัดว่าง มีลิงก์) */
  function card(d, org, o) {
    o = o || {}; var i = d.item, code = String(i.item_code).split('-'), rows = d.rows.slice(), N = 9;
    if (d.carry.qty || (d.carry.value && !o.live)) rows.unshift({ carry: true, party: 'ยอดยกมาจากปีงบประมาณ ' + (Number(d.fy) - 1), left: d.carry.qty, amount: d.carry.value, 'in': '', out: '', price: '', doc_no: '', date: '', note: '' });
    var sec = function (rs, k, np, free) {
      return '<section class="sp land"><h1>บัญชีวัสดุ</h1><div class="sp-h h3">' +
        f('แผ่นที่', o.live || WHOLE ? '' : k + 1 + (np > 1 ? ' / ' + np : '')) + f('ปีงบประมาณ', esc(d.fy)) + f('หน่วยงาน', esc(org.school) + (org.area ? '<br>' + esc(org.area) : '')) +
        f('ประเภท', esc(code[0] + ' ' + i.cat_name)) + f('ชื่อหรือชนิดวัสดุ', esc(i.item_name)) + f('รหัส', esc(code[1] || code[0])) +
        f('ขนาดหรือลักษณะ', esc(d.info.spec_text)) + f('ที่เก็บ', esc(d.info.place)) + f('จำนวนอย่างสูง', d.info.max_qty === '' ? '' : d.info.max_qty) +
        f('หน่วยนับ', esc(i.unit)) + '<div></div>' + f('จำนวนอย่างต่ำ', d.info.min_qty === '' ? '' : d.info.min_qty) + '</div>' +
        '<table class="sp-t"><colgroup><col style="width:10%"><col style="width:24%"><col style="width:11%"><col style="width:9%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:8%"><col style="width:10%"><col></colgroup><thead><tr><th rowspan="2">วัน เดือน ปี</th><th rowspan="2">รับจาก/จ่ายให้</th><th rowspan="2">เลขที่เอกสาร</th><th>ราคาต่อหน่วย</th><th colspan="3">จำนวน</th><th rowspan="2">ราคารวม</th><th rowspan="2">หมายเหตุ</th></tr><tr><th>บาท</th><th>รับ</th><th>จ่าย</th><th>คงเหลือ</th></tr></thead><tbody>' +
        rs.map(function (r) {
          var who = esc(r.party), no = esc(r.doc_no); if (o.live && !r.carry) { if (r.who) who = '<a href="#" data-who="' + esc(r.who) + '">' + who + '</a>'; if (r.doc_id && no) no = '<a href="#" data-doc="' + esc(r.doc_id) + '">' + no + '</a>'; }
          return '<tr>' + td(dmy(r.date), 'c') + td(who) + td(no, 'c') + td(n2(r.price), 'n') + td(n2(r['in']), 'n') + td(n2(r.out), 'n') + td('<b>' + n2(r.left) + '</b>', 'n') + td(n2(r.amount), 'n') + td(esc(r.note)) + '</tr>';
        }).join('') + (!rs.length ? '<tr><td colspan="9" class="c e">ไม่มีรายการรับจ่ายในปีงบประมาณนี้</td></tr>' : '') + blank(free, N) + '</tbody>' +
        (k === np - 1 ? '<tfoot><tr><td colspan="4" class="c"><b>รวมทั้งสิ้น</b></td>' + td(n2(d.sum['in']), 'n') + td(n2(d.sum.out), 'n') + td('<b>' + n2(d.sum.left) + '</b>', 'n') + td(n2(d.sum.value), 'n') + td('<span class="s">มูลค่าคงเหลือ</span>') + '</tr></tfoot>' : '') + '</table></section>';
    };
    return o.live ? sec(rows, 0, 1, 0) : fit(rows, true, sec);
  }
  /** สรุปการเบิกวัสดุรายบุคคล (เลขไทยตามแบบเดิม) */
  function person(d, org, o) {
    o = o || {}; var sec = function (rs, k, np) {
      return '<section class="sp port"><h1>สรุปการเบิกวัสดุรายบุคคล ' + (d.fy ? 'ประจำปีงบประมาณ ' + th(d.fy) : 'ทุกปีงบประมาณ') + '</h1><h2>' + esc(org.school) + '</h2><div class="sp-h h2c">' + f('สรุปการเบิกวัสดุของ', esc(d.name)) + f('ตำแหน่ง', esc(th(d.position || ''))) + f('จำนวน', th(d.rows.length) + ' รายการ') + '</div>' +
        '<table class="sp-t"><colgroup><col style="width:15.5%"><col style="width:13%"><col><col style="width:9%"><col style="width:11%"><col style="width:17%"></colgroup><thead><tr><th>วัน เดือน ปี</th><th>เลขที่ใบเบิก</th><th>รายการ</th><th>จำนวน</th><th>หน่วยนับ</th><th>หมายเหตุ</th></tr></thead><tbody>' +
        rs.map(function (r) { return '<tr>' + td(th(dmy(r.date)), 'c') + td(o.live ? '<a href="#" data-doc="' + esc(r.doc_id) + '">' + esc(th(r.doc_no)) + '</a>' : esc(th(r.doc_no)), 'c') + td(o.live && r.item_code && r.asset !== 'Y' ? '<a href="#" data-card="' + esc(r.item_code) + '">' + esc(r.name) + '</a>' : esc(r.name)) + td(th(n2(r.qty)), 'n') + td(esc(r.unit), 'c') + td(esc(r.asset === 'Y' ? 'ครุภัณฑ์' + (r.note ? ' ' + r.note : '') : r.note || r.purpose)) + '</tr>'; }).join('') +
        '</tbody></table>' + (o.live ? '' : '<p class="sp-pg">แผ่นที่ ' + th(k + 1) + ' / ' + th(np) + '</p>') + '</section>';
    };
    return o.live ? sec(d.rows, 0, 1) : fit(d.rows, false, sec);
  }
  function sign(t, name) { return '<div>ลงชื่อ .................................... ' + t + '<br>(' + (name ? esc(name) : '..........................................') + ')<br>วันที่ ........../........../..........</div>'; }
  /** ใบเบิกพัสดุ / ใบรับพัสดุ */
  function doc(d, org) {
    var out = d.type === 'D', sec = function (rs, k, np) {
      return '<section class="sp port"><div class="sp-no">เลขที่ ' + esc(th(d.doc_no)) + '</div><h1>' + (out ? 'ใบเบิกพัสดุ' : d.type === 'R' ? 'ใบรับพัสดุ' : 'ใบปรับยอดพัสดุ') + '</h1><h2>' + esc(org.school) + '</h2><p class="r">วันที่ ' + th(dlong(d.date)) + '</p>' +
        '<div class="sp-h h1c">' + (out ? f('ข้าพเจ้า', esc(d.party)) + f('หน่วยงาน/กลุ่มงาน', esc(d.dept)) + f('ขอเบิกพัสดุเพื่อใช้ในงาน', esc(d.purpose)) : f(d.type === 'R' ? 'รับจาก' : 'รายการ', esc(d.party)) + f('เอกสารอ้างอิง', esc(th(d.ref_text || ''))) + f('รายละเอียด', esc(d.purpose))) + '</div>' +
        '<table class="sp-t"><colgroup><col style="width:8%"><col><col style="width:12%"><col style="width:12%">' + (out ? '<col style="width:20%">' : '<col style="width:14%"><col style="width:15%">') + '</colgroup><thead><tr><th>ที่</th><th>รายการ</th><th>จำนวน</th><th>หน่วยนับ</th>' + (out ? '<th>หมายเหตุ</th>' : '<th>ราคาต่อหน่วย</th><th>ราคารวม</th>') + '</tr></thead><tbody>' +
        rs.map(function (l) { return '<tr>' + td(th(d.lines.indexOf(l) + 1), 'c') + td(esc(l.name)) + td(th(n2(l.qty)), 'n') + td(esc(l.unit), 'c') + (out ? td(esc(l.note)) : td(th(n2(l.price)), 'n') + td(th(n2(l.amount)), 'n')) + '</tr>'; }).join('') + '</tbody></table>' +
        (k < np - 1 ? '' : '<div class="sp-s">' + (out ? sign('ผู้เบิก', d.party) + sign('หัวหน้างานที่เบิก') + sign('ผู้จ่ายพัสดุ', org.officer) + sign('ผู้สั่งจ่ายพัสดุ', org.head) : sign('เจ้าหน้าที่', org.officer) + sign('หัวหน้าเจ้าหน้าที่', org.head)) + '</div>') + '</section>';
    };
    return fit(d.lines, false, sec);
  }
  /** ทะเบียนคุมทรัพย์สินรายชิ้น · o.brand = พิมพ์ยี่ห้อ รุ่น หมายเลขเครื่องด้วย (ปกติไม่พิมพ์) */
  function asset(a, org, o) {
    o = o || {}; var desc = [a.feature].concat(o.brand ? [a.brand && 'ยี่ห้อ ' + a.brand, a.model && 'รุ่น ' + a.model, a.serial_no && 'หมายเลขเครื่อง ' + a.serial_no] : []).filter(Boolean).join(' '), rate = a.worth.dep && a.life_years ? n2(100 / a.life_years) : '', E = '';
    var first = '<tr>' + td(dmy(a.acquire_date), 'c') + td(esc(a.doc_no), 'c') + td(esc(a.asset_name)) + td('1 ' + esc(a.unit || ''), 'c') + td(n2(a.price), 'n') + td(n2(a.price), 'n') + td(a.worth.dep ? a.life_years : E, 'c') + td(rate, 'c') + td(E) + td(E) + td(n2(a.price), 'n') + td(a.worth.dep ? E : 'ต่ำกว่าเกณฑ์คิดค่าเสื่อมราคา') + '</tr>';
    return '<section class="sp land"><h1>ทะเบียนคุมทรัพย์สิน</h1><div class="sp-h h3">' + f('ส่วนราชการ', esc(org.area)) + f('หน่วยงาน', esc(org.school)) + f('รหัส', esc(a.asset_no)) + f('ประเภท', esc(a.type_name)) + f('ลักษณะ/คุณสมบัติ', esc(desc)) + f('สถานที่ตั้ง', esc(a.place)) + f('ผู้ขาย/ผู้บริจาค', esc(a.vendor_name)) + f('ผู้รับผิดชอบ', esc([a.holder_name, a.dept].filter(Boolean).join(' · '))) + f('สถานะ', esc(a.status_name)) + f('ประเภทเงิน', esc(a.fund)) + f('วิธีการได้มา', esc(a.way)) + '<div></div></div>' +
      '<table class="sp-t sm"><colgroup><col style="width:9%"><col style="width:7.5%"><col><col style="width:6.5%"><col style="width:8.5%"><col style="width:8.5%"><col style="width:5.5%"><col style="width:6%"><col style="width:8.5%"><col style="width:8.5%"><col style="width:8.5%"><col style="width:8%"></colgroup><thead><tr><th>วัน เดือน ปี</th><th>ที่เอกสาร</th><th>รายการ</th><th>จำนวน หน่วย</th><th>ราคาต่อหน่วย/ ชุด/กลุ่ม</th><th>มูลค่ารวม</th><th>อายุใช้งาน (ปี)</th><th>อัตรา ค่าเสื่อม (%)</th><th>ค่าเสื่อมราคา ประจำปี</th><th>ค่าเสื่อมราคา สะสม</th><th>มูลค่าสุทธิ</th><th>หมายเหตุ</th></tr></thead><tbody>' + first +
      a.table.map(function (r) { return '<tr>' + td('30/09/' + r.fy, 'c') + td(E) + td('ค่าเสื่อมราคาปีงบประมาณ ' + r.fy) + td(E) + td(E) + td(E) + td(E) + td(E) + td(n2(r.dep), 'n') + td(n2(r.acc), 'n') + td(n2(r.net), 'n') + td(E) + '</tr>'; }).join('') + (o.live ? '' : blank(Math.max(0, 11 - a.table.length), 12)) + '</tbody></table>' +
      (a.log.some(function (l) { return l.action !== 'รับเข้า' && l.action !== 'แก้ไข' && l.action !== 'นำเข้า'; }) && !o.live ? '<h3>ประวัติการซ่อมบำรุง โอน และจำหน่าย</h3><table class="sp-t sm"><thead><tr><th style="width:12%">วัน เดือน ปี</th><th style="width:14%">รายการ</th><th>รายละเอียด</th><th style="width:14%">ค่าใช้จ่าย (บาท)</th><th style="width:18%">เอกสาร</th></tr></thead><tbody>' + a.log.slice().reverse().filter(function (l) { return l.action !== 'รับเข้า' && l.action !== 'แก้ไข' && l.action !== 'นำเข้า'; }).map(function (l) { return '<tr>' + td(dmy(l.action_date), 'c') + td(esc(l.action)) + td(esc([l.action === 'โอน' ? 'จาก ' + l.from_text + ' ไป ' + l.to_text : '', l.note].filter(Boolean).join(' '))) + td(n2(l.cost), 'n') + td(esc(l.doc_ref)) + '</tr>'; }).join('') + '</tbody></table>' : '') + '</section>';
  }
  /** รายงานทั่วไป: หัวเรื่อง หัวตาราง แถว · col = [ชื่อ, ความกว้าง %, 'n'|'c'|''] */
  function report(title, sub, cols, rows, org, land, foot) {
    var sec = function (rs, k, np) {
      return '<section class="sp ' + (land ? 'land' : 'port') + '"><h1>' + esc(title) + '</h1><h2>' + esc(org.school) + (sub ? ' · ' + esc(sub) : '') + '</h2><table class="sp-t"><colgroup>' + cols.map(function (c) { return '<col style="width:' + c[1] + '%">'; }).join('') + '</colgroup><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        rs.map(function (r) { return '<tr>' + r.map(function (v, i) { return td(esc(typeof v === 'number' && cols[i][2] === 'n' ? n2(v) : v), cols[i][2]); }).join('') + '</tr>'; }).join('') + '</tbody>' + (foot && k === np - 1 ? '<tfoot><tr>' + foot.map(function (v, i) { return td('<b>' + esc(typeof v === 'number' ? n2(v) : v) + '</b>', cols[i][2]); }).join('') + '</tr></tfoot>' : '') + '</table><p class="sp-pg">แผ่นที่ ' + (k + 1) + ' / ' + np + '</p></section>';
    };
    return fit(rows, land, sec);
  }
  /** โครงของแบบพิมพ์สำหรับทำไฟล์ Word: make() เรียก card/person/doc/asset/report ตามปกติ → [บล็อกของแต่ละฉบับ] */
  function blocks(make) {
    var box = document.createElement('div'); WHOLE = true; try { box.innerHTML = make(); } finally { WHOLE = false; }
    var tx = function (e) { return e.innerHTML.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim(); };
    var rows = function (p) { return p ? [].map.call(p.rows, function (r) { return [].map.call(r.cells, function (c) { return { x: tx(c), cs: c.colSpan, rs: c.rowSpan, al: /\bn\b/.test(c.className) ? 'n' : /\bc\b/.test(c.className) ? 'c' : '', b: !!c.querySelector('b') }; }); }) : []; };
    var pct = function (l) { var g = [].map.call(l, function (c) { return parseFloat(c.style.width) || 0; }), z = g.filter(function (x) { return !x; }).length, left = 100 - g.reduce(function (a, b) { return a + b; }, 0); return g.map(function (x) { return x || left / z; }); };
    return [].map.call(box.children, function (s) {
      return [].map.call(s.children, function (e) {
        var k = e.className; if (/^H\d$/.test(e.tagName)) return { t: 'h', lv: Number(e.tagName[1]), x: tx(e) };
        if (/sp-pg/.test(k)) return null; if (/sp-no/.test(k)) return { t: 'p', x: tx(e), al: 'n' }; if (e.tagName === 'P') return { t: 'p', x: tx(e), al: k === 'r' ? 'n' : '' };
        if (/sp-h/.test(k)) return { t: 'f', left: /h1c/.test(k), w: /h3/.test(k) ? [1, 1.35, 1.1] : /h2c/.test(k) ? [2.2, 1.3, 1] : [1], cells: [].map.call(e.children, function (c) { return c.children.length ? [tx(c.children[0]), tx(c.children[1])] : null; }) };
        if (/sp-s/.test(k)) return { t: 's', cells: [].map.call(e.children, function (c) { return tx(c).split('\n'); }) };
        if (e.tagName === 'TABLE') { var cg = e.querySelector('colgroup'); return { t: 'tb', sm: /\bsm\b/.test(k), w: pct(cg ? cg.children : e.tHead.rows[0].cells), head: rows(e.tHead), body: rows(e.tBodies[0]).filter(function (r) { return r.some(function (c) { return c.x; }); }), foot: rows(e.tFoot) }; }
        return null;
      }).filter(Boolean);
    });
  }
  var CSS = '.sp{font-family:"TH Sarabun New","TH SarabunPSK","TH Sarabun PSK",Sarabun,Loma,sans-serif;color:#000;background:#fff;box-sizing:border-box;font-size:16px;line-height:1.25}.sp h1{font-size:21px;font-weight:700;text-align:center;margin:0 0 4px}.sp h2{font-size:17px;font-weight:700;text-align:center;margin:0 0 8px}.sp h3{font-size:17px;margin:14px 0 4px}.sp .r{text-align:right;margin:4px 0}.sp-no{float:right}' +
    '.sp-h{display:grid;gap:5px 22px;margin:0 0 10px}.sp-h.h3{grid-template-columns:1fr 1.35fr 1.1fr}.sp-h.h2c{grid-template-columns:2.2fr 1.3fr 1fr}.sp-h.h1c{grid-template-columns:1fr}.sp-f{display:flex;gap:8px;align-items:flex-end;min-width:0}.sp-f b{font-weight:700;flex:none}.sp-f span{flex:1;border-bottom:1px dotted #333;min-height:20px;text-align:center;min-width:0;overflow-wrap:anywhere}.sp-h.h1c .sp-f span{text-align:left;padding-left:8px}' +
    '.sp-t{width:100%;border-collapse:collapse;table-layout:fixed;border:1px solid #000}.sp-t th,.sp-t td{border:1px solid #000;padding:2px 6px;vertical-align:middle;overflow-wrap:anywhere}.sp-t th{font-weight:700;text-align:center;line-height:1.15}.sp-t td.c{text-align:center;white-space:nowrap;padding-left:2px;padding-right:2px}.sp-t td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.sp-t .e{color:#555;padding:14px}.sp-t .s{font-size:14px}.sp-t.sm{font-size:15px}.sp-pg{text-align:right;margin:6px 0 0;font-size:14px}.sp-s{display:grid;grid-template-columns:1fr 1fr;gap:26px 20px;margin-top:26px;text-align:center;line-height:1.7}';
  /** ขนาดบนกระดาษ (ใช้ทั้งตอนวัดและตอนพิมพ์) */
  var PRINT = '.spp .sp{font-size:12.5pt;padding:0 1px 0 0;border:0;max-width:none;max-height:none}.spp .sp h1{font-size:17pt}.spp .sp h2,.spp .sp h3{font-size:14pt}.spp .sp-t{font-size:12.5pt}.spp .sp-t.sm{font-size:11.5pt}.spp .sp-t tr{height:7.6mm}.spp .land .sp-t tr{height:7mm}.spp .sp-t thead tr{height:auto}';
  /** หน้าพิมพ์ทั้งฉบับ */
  function page(body, land) { return '<!doctype html><html lang="th"><head><meta charset="utf-8"><style>@page{size:A4 ' + (land ? 'landscape' : 'portrait') + ';margin:12mm 13mm}html,body{margin:0}' + CSS + PRINT + '.sp{break-after:page}.sp:last-child{break-after:auto}.sp-t tr{break-inside:avoid}</style></head><body><div class="spp">' + body + '</div></body></html>'; }
  var sh = new CSSStyleSheet(); sh.replaceSync(CSS + PRINT); document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sh);
  window.LedgerPaper = { css: CSS, page: page, card: card, person: person, doc: doc, asset: asset, report: report, blocks: blocks, dmy: dmy, th: th, n2: n2 };
})();
