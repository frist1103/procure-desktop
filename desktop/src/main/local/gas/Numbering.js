/**
 * Numbering.gs — ระบบเลขที่ราชการแบบตั้งค่าได้ (เฟส D1a)
 *
 * แนวคิด
 * - เลขแต่ละชนิดคือ "ชุดเลข" (NumberSeries): ชื่อ รูปแบบ ปีที่ใช้นับ — ผู้ดูแลแก้ได้จากหน้า ตั้งค่า → เลขที่
 * - เลขล่าสุดต่อปียังเก็บในตาราง Counter เดิม (counter_key = series_key, fiscal_year = ปีที่ใช้นับ)
 * - ทุกเลขที่ออก/ตั้งค่า/ยกเลิก บันทึกใน NumberLog (สมุดเลข) — เลขที่ออกแล้วไม่นำกลับมาใช้
 *
 * รูปแบบ: {n} = ลำดับ, {y} = ปี พ.ศ. 4 หลัก, {y2} = ปี พ.ศ. 2 หลักท้าย  เช่น "พ {n}/{y}" → "พ 14/2570"
 * หมายเหตุ: ตัวอักษรนำหน้าที่พิมพ์ในเอกสาร Word (เช่น "พ") อยู่ในเทมเพลต — รูปแบบในหน้านี้ใช้กับสมุดเลขและการแสดงผล
 * year_locked: ชุดเลขที่เอกสารพิมพ์เป็น "เลข/ปีงบประมาณของงาน" (PROC, INSPECT_ORDER) → ปีที่ใช้นับผูกกับปีงบของงาน เปลี่ยนไม่ได้
 */

var NUM_DEFAULTS = [
  { series_key: 'PROC', name: 'บันทึกรายงานขอซื้อ / ใบสั่งซื้อ', format: '{n}/{y}', year_basis: 'fiscal', mode: 'auto', active: 'TRUE', year_locked: true,
    used_in: 'เลขที่งาน — ออกเมื่อยืนยันขั้น 2 (ขอซื้อ) ใช้ใน F04–F12' },
  { series_key: 'INSPECT_ORDER', name: 'คำสั่งแต่งตั้งผู้ตรวจรับพัสดุ', format: 'พ {n}/{y}', year_basis: 'fiscal', mode: 'auto', active: 'TRUE', year_locked: true,
    used_in: 'ออกเมื่อยืนยันขั้น 3 (สั่งซื้อ) ใช้ใน F07' }
];
var NUM_YEAR_BASIS = { fiscal: 'ปีงบประมาณ (เริ่ม 1 ต.ค.)', calendar: 'ปีปฏิทิน พ.ศ.', none: 'ไม่ขึ้นปีใหม่ (ต่อเลขตลอด)' };

/** ค่าชุดเลข (จากตาราง ถ้าไม่มีใช้ค่าเริ่มต้น) */
function numSeries_(key) {
  var row = readAll_('NumberSeries').filter(function (s) { return s.series_key === key; })[0];
  var def = NUM_DEFAULTS.filter(function (s) { return s.series_key === key; })[0];
  if (!row && !def) throw new Error('ไม่พบชุดเลข ' + key);
  var s = {};
  Object.keys(def || {}).forEach(function (k) { s[k] = def[k]; });
  if (row) Object.keys(row).forEach(function (k) { if (k !== '_row' && row[k] !== '' && row[k] !== null) s[k] = row[k]; });
  if (!NUM_YEAR_BASIS[s.year_basis]) s.year_basis = 'fiscal';
  if (def && def.year_locked) { s.year_locked = true; s.year_basis = def.year_basis; }
  return s;
}

/** ปีที่ใช้นับเลข ตามวันที่เอกสาร (yyyy-MM-dd) */
function numYearOf_(series, isoDate) {
  if (series.year_basis === 'none') return '-';
  var d = isoDate || todayIso_();
  if (series.year_basis === 'calendar') return String(Number(String(d).substring(0, 4)) + 543);
  return String(fiscalYearBE(d));
}

/** แปลงเลขเป็นข้อความตามรูปแบบ */
function numFormat_(format, n, year) {
  var y = year === '-' ? '' : String(year);
  return String(format || '{n}').replace(/\{n\}/g, String(n)).replace(/\{y2\}/g, y.slice(-2)).replace(/\{y\}/g, y).trim();
}

function numCounterRow_(key, year) {
  return readAll_('Counter').filter(function (c) { return c.counter_key === key && String(c.fiscal_year) === String(year); })[0] || null;
}

/** เลขที่ "ใช้แล้ว" สูงสุดในสมุดเลข (กันออกเลขซ้ำ แม้เลขล่าสุดใน Counter ถูกตั้งต่ำลง) */
function numUsedSet_(key, year) {
  var used = {};
  readAll_('NumberLog').forEach(function (l) {
    if (l.series_key === key && String(l.year) === String(year) && (l.status === 'used' || l.status === 'void')) used[Number(l.no)] = true;
  });
  return used;
}

function numLog_(o) {
  appendRows_('NumberLog', [{
    series_key: o.series_key, year: String(o.year), no: o.no === '' || o.no === undefined ? '' : Number(o.no), no_text: o.text || '',
    proc_id: o.proc_id || '', at: nowStamp_(), by: o.by || currentEmail_(), status: o.status, note: String(o.note || '').substring(0, 500)
  }]);
}

/**
 * ออกเลขถัดไป (เรียกภายใน withLock_ เท่านั้น)
 * คืน { no, year, text } — ถ้าเลขถัดไปเคยใช้แล้วในสมุดเลข ข้ามไปเลขว่างถัดไปและบันทึกหมายเหตุ
 */
function numIssue_(key, isoDate, procId, yearOverride) {
  var s = numSeries_(key);
  if (String(s.active).toUpperCase() === 'FALSE') throw new Error('ชุดเลข "' + s.name + '" ถูกปิดใช้งาน');
  if (s.mode === 'manual') throw new Error('ชุดเลข "' + s.name + '" ตั้งเป็นกรอกเลขเอง — ระบบไม่ออกเลขให้');
  var year = yearOverride ? String(yearOverride) : numYearOf_(s, isoDate);
  var row = numCounterRow_(key, year);
  var last = row ? Number(row.last_no || 0) : 0;
  var used = numUsedSet_(key, year);
  var n = last + 1, skipped = [];
  while (used[n]) { skipped.push(n); n++; }
  if (row) updateRow_('Counter', row._row, { last_no: n });
  else appendRows_('Counter', [{ counter_key: key, fiscal_year: year, last_no: n, prefix: key === 'INSPECT_ORDER' ? 'พ' : '', note: 'สร้างอัตโนมัติ' }]);
  var text = numFormat_(s.format, n, year);
  numLog_({ series_key: key, year: year, no: n, text: text, proc_id: procId, status: 'used',
    note: skipped.length ? 'ข้ามเลข ' + skipped.join(', ') + ' (มีในสมุดเลขแล้ว)' : '' });
  return { no: n, year: year, text: text };
}

/** ยกเลิกงาน → เลขของงานนั้นในสมุดเลขเปลี่ยนเป็น "ยกเลิก" (ไม่นำกลับมาใช้) */
function numVoidForProc_(procId, reason) {
  var n = 0;
  readAll_('NumberLog').forEach(function (l) {
    if (l.proc_id === procId && l.status === 'used') {
      updateRow_('NumberLog', l._row, { status: 'void', note: ('ยกเลิกงาน: ' + (reason || '') + (l.note ? ' | ' + l.note : '')).substring(0, 500) });
      n++;
    }
  });
  return n;
}

// ------------------------------------------------------------------ หน้าผู้ดูแล: ตั้งค่า → เลขที่

/** รายการชุดเลข + เลขล่าสุดของแต่ละปี + สมุดเลขล่าสุด */
function apiNumOverview(logLimit) {
  return api_(function () {
    requireRole_(['admin']);
    prefetch_(['NumberSeries', 'Counter', 'NumberLog']);
    var keys = NUM_DEFAULTS.map(function (d) { return d.series_key; });
    readAll_('NumberSeries').forEach(function (r) { if (keys.indexOf(r.series_key) < 0) keys.push(r.series_key); });
    var logs = readAll_('NumberLog');
    var series = keys.map(function (k) {
      var s = numSeries_(k);
      var years = readAll_('Counter').filter(function (c) { return c.counter_key === k; }).map(function (c) {
        var maxUsed = 0;
        logs.forEach(function (l) { if (l.series_key === k && String(l.year) === String(c.fiscal_year) && l.status !== 'set' && Number(l.no) > maxUsed) maxUsed = Number(l.no); });
        return { year: String(c.fiscal_year), last_no: Number(c.last_no || 0), max_logged: maxUsed,
          next_text: numFormat_(s.format, Number(c.last_no || 0) + 1, String(c.fiscal_year)) };
      }).sort(function (a, b) { return a.year < b.year ? 1 : -1; });
      var curYear = numYearOf_(s, todayIso_());
      return { series_key: k, name: s.name, format: s.format, year_basis: s.year_basis, mode: s.mode, active: s.active,
        used_in: s.used_in || '', note: s.note || '', year_locked: !!s.year_locked, current_year: curYear, years: years,
        example: numFormat_(s.format, 1, curYear) };
    });
    var lim = Math.min(Number(logLimit) || 200, 1000);
    var recent = logs.slice().sort(function (a, b) { return a._row < b._row ? 1 : -1; }).slice(0, lim)
      .map(function (l) { var o = {}; Object.keys(l).forEach(function (k) { if (k !== '_row') o[k] = l[k]; }); return o; });
    return { series: series, log: recent, logTotal: logs.length, yearBasis: NUM_YEAR_BASIS };
  });
}

/** แก้ชื่อ/รูปแบบ/ปีที่ใช้นับ/หมายเหตุ ของชุดเลข */
function apiNumSaveSeries(s) {
  return api_(function () {
    var me = requireRole_(['admin']);
    var key = String(s && s.series_key || '');
    var cur = numSeries_(key);
    var format = String(s.format || '').trim();
    if (format.indexOf('{n}') < 0) throw new Error('รูปแบบต้องมี {n} (ตำแหน่งของลำดับเลข)');
    if (format.length > 60) throw new Error('รูปแบบยาวเกิน 60 ตัวอักษร');
    var basis = String(s.year_basis || cur.year_basis);
    if (!NUM_YEAR_BASIS[basis]) throw new Error('ปีที่ใช้นับไม่ถูกต้อง');
    if (cur.year_locked && basis !== cur.year_basis) throw new Error('ชุดเลขนี้ผูกกับปีงบประมาณของงาน (เอกสารพิมพ์เป็น เลข/ปีงบ) — เปลี่ยนปีที่ใช้นับไม่ได้');
    var name = String(s.name || cur.name).trim();
    if (!name) throw new Error('กรุณาระบุชื่อชุดเลข');
    return withLock_(function () {
      var obj = { series_key: key, name: name, format: format, year_basis: basis, mode: cur.mode || 'auto', active: cur.active || 'TRUE',
        used_in: cur.used_in || '', note: String(s.note || '').substring(0, 300), updated_by: me.email, updated_at: nowStamp_() };
      var r = upsert_('NumberSeries', 'series_key', obj);
      var changes = [];
      if (cur.format !== format) changes.push('รูปแบบ "' + cur.format + '" → "' + format + '"');
      if (cur.year_basis !== basis) changes.push('ปี ' + NUM_YEAR_BASIS[cur.year_basis] + ' → ' + NUM_YEAR_BASIS[basis]);
      if (cur.name !== name) changes.push('ชื่อ "' + cur.name + '" → "' + name + '"');
      if (changes.length) numLog_({ series_key: key, year: '', no: '', text: '', status: 'config', note: changes.join('; ') });
      return { result: r, changes: changes };
    });
  });
}

/**
 * ตั้ง "เลขล่าสุดที่ใช้ไป" ของปีหนึ่ง (ใช้ตอนวันย้ายระบบ / แก้ไขความผิดพลาด)
 * - ต้องมีเหตุผล
 * - ต่ำกว่าเลขที่เคยออกในระบบ → ต้องส่ง confirmLower = true (เลขที่ออกแล้วจะไม่ถูกออกซ้ำ ระบบข้ามให้)
 */
function apiNumSetLast(key, year, lastNo, reason, confirmLower) {
  return api_(function () {
    var me = requireRole_(['admin']);
    numSeries_(key);
    year = String(year || '').trim();
    if (!/^(\d{4}|-)$/.test(year)) throw new Error('ปีต้องเป็น พ.ศ. 4 หลัก (หรือ - สำหรับชุดเลขที่ไม่ขึ้นปีใหม่)');
    var n = Number(lastNo);
    if (!(n >= 0) || Math.floor(n) !== n || n > 999999) throw new Error('เลขล่าสุดต้องเป็นจำนวนเต็มตั้งแต่ 0');
    reason = String(reason || '').trim();
    if (reason.length < 5) throw new Error('กรุณาระบุเหตุผล (อย่างน้อย 5 ตัวอักษร)');
    return withLock_(function () {
      prefetch_(['Counter', 'NumberLog']);
      var used = numUsedSet_(key, year), maxUsed = 0;
      Object.keys(used).forEach(function (k) { if (Number(k) > maxUsed) maxUsed = Number(k); });
      var row = numCounterRow_(key, year);
      var old = row ? Number(row.last_no || 0) : null;
      var floor = Math.max(maxUsed, old || 0); // ต่ำกว่าเลขที่เคยออก (ตามสมุดเลข) หรือเลขล่าสุดปัจจุบัน → ต้องยืนยัน
      if (n < floor && !confirmLower) {
        return { needConfirm: true, maxUsed: maxUsed, current: old,
          message: 'เลข ' + n + ' ต่ำกว่า' + (maxUsed >= (old || 0) ? 'เลขที่ระบบเคยออกไปแล้ว (' + maxUsed + ')' : 'เลขล่าสุดปัจจุบัน (' + old + ')') +
            ' — ถ้ายืนยัน เลขที่มีในสมุดเลขแล้วจะไม่ถูกออกซ้ำ ระบบจะข้ามให้' };
      }
      if (row) updateRow_('Counter', row._row, { last_no: n, note: ('ตั้งโดย ' + me.email + ' ' + nowStamp_()).substring(0, 200) });
      else appendRows_('Counter', [{ counter_key: key, fiscal_year: year, last_no: n, prefix: key === 'INSPECT_ORDER' ? 'พ' : '', note: 'ตั้งโดย ' + me.email }]);
      numLog_({ series_key: key, year: year, no: n, text: '', status: 'set',
        note: 'ตั้งเลขล่าสุด ' + (old === null ? '(ใหม่)' : old) + ' → ' + n + ' เหตุผล: ' + reason + (n < floor ? ' [ยืนยันตั้งต่ำกว่า ' + floor + ']' : '') });
      return { ok: true, old: old, last_no: n };
    });
  });
}
