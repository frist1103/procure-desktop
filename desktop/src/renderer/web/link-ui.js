/* link-ui.js — ลิงก์ข้ามหน้า และหน้าข้อมูลของร้านค้า พัสดุ และกิจกรรม (เปิดจากชื่อที่กดได้ทุกหน้า)
 * A.link(ชนิด, รหัส, ข้อความ) → ลิงก์ · ชนิด: vendor ร้านค้า, item พัสดุ (รหัสพัสดุ หรือ n=ชื่อ เมื่อยังไม่มีรหัส), plan กิจกรรม, job งานจัดซื้อ
 * อ่านจากข้อมูลในเครื่องทั้งหมด ไม่ใช้อินเทอร์เน็ต */
(function () {
  'use strict';
  var A = window.App, $ = A.$, esc = A.esc, run = A.run;
  var CUR = '', BUSY = 0, MAX = 200, SHOWN = MAX;
  function U() { return window.ProcUI; }
  function nz(v) { return !(v === null || v === undefined || String(v).trim() === ''); }
  function num(v) { var n = Number(String(v === undefined || v === null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; }
  function money(n) { return window.PlanUI.money(n); }
  function thd(s) { return window.BrandUI.thd(s); }
  function norm(s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function itemKey(r) { return nz(r.item_code) ? String(r.item_code) : 'n=' + String(r.description || r.item_name || '').trim(); }
  A.link = function (kind, id, text) {
    if (!nz(id) || id === 'n=' || !nz(text)) return esc(text);
    return '<a href="#" class="lk" data-lk="' + esc(kind + ':' + id) + '">' + esc(text) + '</a>';
  };
  // จับก่อนตัวจัดการของหน้านั้น: ลิงก์ที่อยู่ในแถวซึ่งกดได้ทั้งแถว ต้องไปตามลิงก์ ไม่ใช่เปิดแถว
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-lk]'); if (!a) return;
    e.preventDefault(); e.stopPropagation(); if (String(getSelection())) return; go(a.getAttribute('data-lk'));
  }, true);
  function go(key) { var i = key.indexOf(':'), k = key.slice(0, i), id = key.slice(i + 1); if (k === 'job') return A.openJob(id); return A.goInfo(key); }

  // ---------- ข้อมูลร่วม ----------
  function vendor(id) { return A.rowsOf(A.S.ref && A.S.ref.vendors).filter(function (v) { return String(v.vendor_id) === String(id); })[0] || null; }
  function vname(v) { return v.vendor_name + (v.branch ? ' สาขา ' + v.branch : ''); }
  function jdate(r) { return String(r.request_date || r.tor_memo_date || r.created_at || '').substring(0, 10); }
  function jname(r) { return String(r.subject || '').replace(/^⏳ /, '') || 'งานที่ยังไม่มีชื่อ'; }
  function jobs(f) { return U().jobs().filter(f).sort(function (a, b) { return (a.status === 'void') - (b.status === 'void') || (jdate(a) < jdate(b) ? 1 : jdate(a) > jdate(b) ? -1 : 0); }); }
  function live(a) { return a.filter(function (r) { return r.status !== 'void'; }); }
  function sum(a) { return live(a).reduce(function (t, r) { return t + (num(r.total_amount) || num(r.budget_amount)); }, 0); }
  /** ชื่อของปลายทาง (หน้าทางลัดใช้แสดงรายการที่ปักหมุด) → { n, s } หรือ null ถ้าไม่มีแล้ว */
  function name(key) {
    var i = key.indexOf(':'), k = key.slice(0, i), id = key.slice(i + 1), o;
    if (k === 'vendor') { o = vendor(id); return o && { n: vname(o), s: 'ร้านค้า' }; }
    if (k === 'plan') { o = window.PlanUI.find(id); return o && { n: o.activity_name, s: 'กิจกรรมของแผนงาน' }; }
    if (k === 'job') { o = U().jobs().filter(function (r) { return r.proc_id === id; })[0]; return o && { n: jname(o), s: 'งานจัดซื้อ' + (U().docNo(o) ? ' เลขที่ ' + U().docNo(o) : '') }; }
    if (/^n=/.test(id)) return { n: id.slice(2), s: 'พัสดุ' };
    o = A.rowsOf(A.S.ref && A.S.ref.items).filter(function (r) { return String(r.item_code) === id; })[0]; return o && { n: o.item_name, s: 'พัสดุ ' + id };
  }
  function facts(a) { return '<dl class="lk-f">' + a.filter(function (x) { return x && nz(x[1]); }).map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>'; }
  function head(kind, title, btns) {
    var on = A.pinned && A.pinned(CUR);
    return '<div class="lk-k">' + kind + '</div><div class="p-head"><h2>' + esc(title) + '</h2><span class="sp"></span>' + (btns || '') + '<button type="button" class="btn small" data-l="pin" aria-pressed="' + !!on + '">' + (on ? 'เลิกปักหมุด' : 'ปักหมุดในหน้าแรก') + '</button></div>';
  }
  function more(n) { return n > SHOWN ? '<button type="button" class="btn small" data-l="more">แสดงเพิ่มอีก ' + Math.min(MAX, n - SHOWN) + ' รายการ</button>' : ''; }
  function jobTable(a, col) {
    if (!a.length) return '<p class="muted">ยังไม่มีงานจัดซื้อ</p>';
    return '<table class="jobs lnk-t"><thead><tr><th>งาน</th><th>' + (col === 'vendor' ? 'ร้านค้า' : 'กิจกรรม') + '</th><th class="d">วันที่</th><th class="s">สถานะ</th><th class="num">ยอดเงิน (บาท)</th></tr></thead><tbody>' + a.slice(0, SHOWN).map(function (r) {
      return '<tr' + (r.status === 'void' ? ' class="br-off"' : '') + '><td><b>' + A.link('job', r.proc_id, jname(r)) + '</b><div class="muted small">' + (U().docNo(r) ? 'เลขที่ ' + esc(U().docNo(r)) : 'ยังไม่มีเลขที่') + '</div></td><td>' +
        (col === 'vendor' ? A.link('vendor', r.vendor_id, r.vendor) || '<span class="muted">-</span>' : (window.PlanUI.find(r.project_id) ? A.link('plan', r.project_id, r.activity_name) : esc(r.activity_name || r.project_name)) || '<span class="muted">-</span>') +
        '</td><td class="d">' + esc(thd(jdate(r))) + '</td><td class="s">' + esc(U().stage(r)) + '</td><td class="num">' + (num(r.total_amount) ? money(r.total_amount) : '<span class="muted">-</span>') + '</td></tr>';
    }).join('') + '</tbody></table>' + more(a.length);
  }

  // ---------- หน้าของแต่ละชนิด: คืนข้อความหน้า (หรือ Promise) ----------
  var PAGE = {
    vendor: function (id) {
      var v = vendor(id); if (!v) return none('ร้านค้า');
      var a = jobs(function (r) { return String(r.vendor_id || '') === String(id); });
      return head('ร้านค้า', vname(v), window.RegUI.can('addVendor') ? '<button type="button" class="btn small" data-l="vedit">แก้ไขข้อมูลร้านค้า</button>' : '') +
        facts([['งานจัดซื้อ', live(a).length + ' งาน'], ['ยอดรวม', money(sum(a)) + ' บาท'], ['โทรศัพท์', esc(v.phone)], ['เลขผู้เสียภาษี', esc(v.tax_id)],
          ['ที่อยู่', esc([v.address, v.subdistrict ? 'ต.' + v.subdistrict : '', v.district ? 'อ.' + v.district : '', v.province ? 'จ.' + v.province : '', v.postcode].filter(Boolean).join(' '))]]) + '<h3>งานจัดซื้อจากร้านค้านี้</h3>' + jobTable(a, 'plan');
    },
    plan: function (id) {
      var p = window.PlanUI.find(id); if (!p) return none('กิจกรรม');
      var a = jobs(function (r) { return String(r.project_id || '') === String(id); }), b = window.PlanUI.budget(id, U().jobs(), '', 0), w = b.total > 0 ? Math.min(100, Math.round(b.used / b.total * 100)) : 0;
      return head('กิจกรรมของแผนงาน', p.activity_name) +
        '<div class="lk-b"><div class="bar" aria-hidden="true"><i class="' + (b.left < 0 ? 'o' : '') + '" style="width:' + w + '%"></i></div><span>งบประมาณ <b>' + money(b.total) + '</b></span><span>ใช้แล้ว <b>' + money(b.used) + '</b></span><span class="' + (b.left < 0 ? 'st-bad' : '') + '">' + (b.left < 0 ? 'เกินงบประมาณ <b>' + money(-b.left) : 'คงเหลือ <b>' + money(b.left)) + '</b> บาท</span></div>' +
        facts([['โครงการ', esc(p.project_name)], ['ปีงบประมาณ', esc(p.fiscal_year)], ['กลุ่มบริหารงาน', esc(p.admin_group)], ['ผู้รับผิดชอบ', esc(p.owner_name)], ['กำหนดซื้อ', esc(window.PlanUI.mon(p.buy_month))], ['รหัสกิจกรรม', esc(p.project_id)]]) +
        '<h3>งานจัดซื้อของกิจกรรมนี้ ' + live(a).length + ' งาน</h3>' + jobTable(a, 'vendor');
    },
    item: function (id) {
      var free = /^n=/.test(id), nm = free ? id.slice(2) : '', reg = !free && !(A.caps && A.caps.addItem === false);
      return Promise.all([reg ? window.ItemUI.get(id).catch(function () { return null; }) : null, window.BrandUI.ready() ? null : window.BrandUI.load().catch(function () {})]).then(function (x) {
        var i = x[0] || (free ? null : A.rowsOf(A.S.ref && A.S.ref.items).filter(function (r) { return String(r.item_code) === id; })[0]); if (!i && !free) return none('พัสดุ');
        if (!free) nm = i.item_name;
        return run('apiItemHistory', free ? '' : id, nm).then(function (h) {
          var J = {}; U().jobs().forEach(function (r) { J[r.proc_id] = r; });
          h = h.filter(function (r) { return J[r.proc_id]; }).sort(function (a, b) { var p = J[a.proc_id], q = J[b.proc_id]; return (p.status === 'void') - (q.status === 'void') || (jdate(p) < jdate(q) ? 1 : jdate(p) > jdate(q) ? -1 : 0); });
          var br = window.BrandUI.refs({ item_code: free ? '' : id, description: nm }).filter(function (r) { return r.from === 'ฐานราคา'; });
          var pr = function (n, u) { return nz(n) ? '<b>' + money(n) + '</b> บาท' + (nz(u) ? 'ต่อ' + esc(u) : '') : ''; };
          return head('พัสดุ', nm, i && window.ItemUI.can() && reg ? '<button type="button" class="btn small" data-l="iedit">แก้ไขข้อมูลพัสดุ</button>' : '') +
            (i ? facts([['รหัสพัสดุ', esc(i.item_code)], ['หมวด', esc(window.ItemUI.catName(i.cat_code))], ['หน่วยนับ', esc(i.unit)], ['ราคาล่าสุด', pr(i.last_price, i.price_unit) + (nz(i.last_price_date) ? ' <span class="muted small">' + esc(thd(i.last_price_date)) + '</span>' : '')],
              ['ราคาเฉลี่ย', pr(i.avg_price, i.price_unit) + (i.price_count ? ' <span class="muted small">จาก ' + i.price_count + ' ครั้ง</span>' : '')], ['ราคากลาง', pr(i.ref_price, i.unit) + (nz(i.ref_price) ? ' <span class="muted small">' + esc([i.ref_price_source, thd(i.ref_price_date)].filter(nz).join(' · ')) + '</span>' : '')]])
              : '<p class="muted">รายการนี้ยังไม่มีในทะเบียนพัสดุ แสดงการจัดซื้อที่ใช้ชื่อเดียวกัน</p>') +
            '<h3>ประวัติการจัดซื้อ ' + h.length + ' ครั้ง</h3>' + (h.length ? '<table class="jobs lnk-t"><thead><tr><th class="d">วันที่</th><th>งาน</th><th>ร้านค้า</th><th>ยี่ห้อ รุ่น</th><th class="num">จำนวน</th><th class="num">ราคาต่อหน่วย (บาท)</th></tr></thead><tbody>' + h.slice(0, SHOWN).map(function (r) {
              var j = J[r.proc_id];
              return '<tr' + (j.status === 'void' ? ' class="br-off"' : '') + '><td class="d">' + esc(thd(jdate(j))) + '</td><td><b>' + A.link('job', j.proc_id, jname(j)) + '</b><div class="muted small">' + (U().docNo(j) ? 'เลขที่ ' + esc(U().docNo(j)) : 'ยังไม่มีเลขที่') + ' · ' + esc(U().stage(j)) + '</div></td><td>' + (A.link('vendor', j.vendor_id, j.vendor) || '<span class="muted">-</span>') + '</td><td>' + (esc([r.brand, r.model].filter(nz).join(' ')) || '<span class="muted">-</span>') +
                '</td><td class="num">' + esc(money(r.qty) + ' ' + (r.unit || '')) + '</td><td class="num"><b>' + (num(r.unit_price) ? money(r.unit_price) : '-') + '</b></td></tr>';
            }).join('') + '</tbody></table>' + more(h.length) : '<p class="muted">ยังไม่มีการจัดซื้อพัสดุนี้</p>') +
            (br.length ? '<h3>ราคาอ้างอิงแต่ละยี่ห้อ</h3><table class="jobs lnk-t"><thead><tr><th>ยี่ห้อ รุ่น</th><th>ร้านค้า</th><th class="d">วันที่ของราคา</th><th class="num">ราคา (บาท)</th></tr></thead><tbody>' + br.map(function (x2) { var r = x2.r; return '<tr><td><b>' + esc(r.brand) + '</b> ' + esc([r.model, r.spec].filter(nz).join(' ')) + '</td><td>' + (A.link('vendor', r.vendor_id, r.shop) || '<span class="muted">-</span>') + '</td><td class="d">' + esc(thd(r.price_date)) + '</td><td class="num">' + money(r.price) + (r.unit ? ' ต่อ' + esc(r.unit) : '') + '</td></tr>'; }).join('') + '</tbody></table>' : '');
        });
      });
    }
  };
  function none(t) { return '<div class="lk-k">' + t + '</div><p class="muted">ไม่พบ' + t + 'นี้ในทะเบียน อาจถูกเลิกใช้แล้ว</p>'; }

  /** แสดงหน้าข้อมูล: ของเดิมอยู่จนกว่าหน้าใหม่พร้อม · top = ตำแหน่งที่เลื่อนไว้ (กลับจากปุ่มย้อนกลับ) */
  function show(key, top) {
    if (key && key !== CUR) { CUR = key; SHOWN = MAX; $('page-info').innerHTML = ''; }
    if (!CUR) return Promise.resolve(); A.crumb();
    var my = ++BUSY, i = CUR.indexOf(':'), root = $('page-info'), f = PAGE[CUR.slice(0, i)]; if (!f) return Promise.resolve();
    var put = function (h) { if (my !== BUSY) return; if (root.__h !== h || !root.innerHTML) { var t = root.scrollTop; root.__h = h; root.innerHTML = '<div class="pg-in">' + h + '</div>'; root.scrollTop = t; } if (top !== undefined) root.scrollTop = top; };
    return Promise.resolve(f(CUR.slice(i + 1))).then(put).catch(function (e) { put('<div class="banner bad">' + esc(e.message) + '</div>'); });
  }
  $('page-info').addEventListener('click', function (e) {
    var b = e.target.closest('[data-l]'); if (!b) return; var l = b.getAttribute('data-l'), id = CUR.slice(CUR.indexOf(':') + 1);
    if (l === 'pin') { A.pin(CUR); show(); }
    else if (l === 'more') { SHOWN += MAX; show(); }
    else if (l === 'vedit') U().vendorForm(vendor(id), function () { show(); });
    else if (l === 'iedit') window.ItemUI.edit(id).then(function (r) { if (r) show(); }).catch(function (x) { A.toast(x.message, true); });
  });
  window.LinkUI = { show: show, go: go, crumbs: function () { var k = CUR.slice(0, CUR.indexOf(':')), t = { vendor: 'ร้านค้า', item: 'พัสดุ', plan: 'กิจกรรมของแผนงาน' }[k], x = name(CUR); return t ? [{ t: t, go: function () { A.setView('reg'); window.RegUI.go(k); } }, { t: x ? x.n : '' }] : []; }, cur: function () { return CUR; }, itemKey: itemKey, name: name, reset: function () { CUR = ''; $('page-info').innerHTML = ''; } };
})();
