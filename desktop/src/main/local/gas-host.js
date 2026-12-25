'use strict';
/**
 * gas-host.js — รันโค้ดฝั่งเซิร์ฟเวอร์ชุดเดียวกับเว็บ (Procure/Numbering/Brand/Planning/Cache) ในเครื่อง
 * แทนชีตด้วยตารางในหน่วยความจำที่โหลดจากฐานหลักของเครื่อง (MainDb) — กติกาการตรวจ การออกเลข ประวัติ จึงเหมือนเว็บทุกอย่าง
 * ฟังก์ชันอ่าน/เขียนตาราง (readAll_, appendRows_, updateRow_ …) เขียนใหม่ที่นี่ให้ทำงานเหมือน Repo.gs
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const S = require('./schema.json');

const GAS_FILES = [
  [path.join(__dirname, '..', 'docgen', 'gas'), 'Thai.js'],
  [path.join(__dirname, '..', 'docgen', 'gas'), 'DocContext.js'],
  [path.join(__dirname, 'gas'), 'Cache.js'],
  [path.join(__dirname, 'gas'), 'Numbering.js'],
  [path.join(__dirname, 'gas'), 'Procure.js'],
  [path.join(__dirname, 'gas'), 'Brand.js'],
  [path.join(__dirname, 'gas'), 'Items.js'],
  [path.join(__dirname, 'gas'), 'Planning.js'],
  [path.join(__dirname, 'gas'), 'Stock.js'],
  [path.join(__dirname, 'gas'), 'OldPrice.js']
];
const ROLES = ['admin', 'officer', 'head', 'finance', 'viewer'];
const STAFF_ROLES = ['admin', 'officer', 'head', 'finance'];

let SOURCES = null;
function sources() {
  if (!SOURCES) SOURCES = GAS_FILES.map(([dir, f]) => ({ f, code: fs.readFileSync(path.join(dir, f), 'utf8') }));
  return SOURCES;
}

/** เวลาไทยจากเวลาเครื่อง: 'yyyy-MM-dd HH:mm:ss' */
function thStamp(ms) { const t = new Date(ms + 7 * 3600e3).toISOString(); return t.slice(0, 10) + ' ' + t.slice(11, 19); }

function fmt(date, pattern) {
  const t = new Date(date.getTime() + 7 * 3600e3).toISOString(); // ระบบใช้เวลาไทยเท่านั้น
  const p = { yyyy: t.slice(0, 4), yy: t.slice(2, 4), MM: t.slice(5, 7), dd: t.slice(8, 10), HH: t.slice(11, 13), mm: t.slice(14, 16), ss: t.slice(17, 19) };
  return String(pattern).replace(/yyyy|yy|MM|dd|HH|mm|ss/g, (k) => p[k]);
}

/** แตกไฟล์ zip แบบทันที (ใช้อ่าน .xlsx ของแผนงาน) — อ่านจากสารบัญท้ายไฟล์ */
function unzipSync(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not zip');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = {};
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), loc = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const start = loc + 30 + buf.readUInt16LE(loc + 26) + buf.readUInt16LE(loc + 28);
    const raw = buf.slice(start, start + csize);
    if (method === 0) out[name] = raw; else if (method === 8) out[name] = zlib.inflateRawSync(raw); else throw new Error('zip method ' + method);
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

class GasHost {
  /**
   * io: { load(name) -> {cols, rows:[obj]} | null, now() -> ms, env, version, props:{get,set} }
   */
  constructor(io) {
    this.io = io;
    this.tables = {};
    this.changed = new Set();
    this.touchedItems = new Map(); // รหัสพัสดุที่เพิ่ม/แก้ในคำสั่งนี้ → 'new' | 'edit' (ทะเบียนพัสดุส่งขึ้นเว็บเฉพาะแถวที่แก้)
    this.user = null;
    this.ctx = this._context();
  }

  // ---------------- ตาราง ----------------
  table(name) {
    let t = this.tables[name];
    if (t) return t;
    const src = this.io.load(name);
    const headers = (src && src.cols && src.cols.length ? src.cols : (S.SCHEMA[name] || [])).slice();
    (S.SCHEMA[name] || []).forEach((h) => { if (headers.indexOf(h) < 0) headers.push(h); }); // ตารางที่ย้ายมาจากรุ่นเก่ากว่า: เติมคอลัมน์ใหม่
    t = { headers, rows: [] };
    (src ? src.rows : []).forEach((r, i) => { const o = { _row: i + 2 }; headers.forEach((h) => { o[h] = r[h] === undefined || r[h] === null ? '' : r[h]; }); t.rows.push(o); });
    this.tables[name] = t;
    return t;
  }
  forget(names) { (names || Object.keys(this.tables)).forEach((n) => { delete this.tables[n]; }); delete this.tables['#cfg']; }
  renumber(t) { t.rows.forEach((r, i) => { r._row = i + 2; }); }

  /** ค่าที่ "ชีต" จะเก็บ (เหมือน cellIn_ แล้ว cellEcho_ ของเว็บ) */
  echo(v, h) {
    if (v === undefined || v === null || v === '') return '';
    if (typeof v === 'boolean') v = v ? 'TRUE' : 'FALSE';
    if (typeof v === 'object') v = JSON.stringify(v);
    if (S.DATE_COLUMNS.indexOf(h) >= 0) { const s = String(v).trim(); const m = s.match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : s; }
    if (S.TEXT_COLUMNS.indexOf(h) >= 0) return String(v);
    if (typeof v === 'string') {
      const s = v.trim();
      if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
      if (/^(true|false)$/i.test(s)) return s.toUpperCase();
    }
    return v;
  }

  stamp() { return thStamp(this.io.now()); }

  append(name, objs) {
    if (!objs || !objs.length) return;
    const t = this.table(name);
    const st = S.STAMP_TABLES.indexOf(name) >= 0 && t.headers.indexOf('updated_at') >= 0 ? this.stamp() : '';
    objs.forEach((o) => {
      const r = { _row: t.rows.length + 2 };
      t.headers.forEach((h) => { r[h] = this.echo(h === 'updated_at' && st && !o.updated_at ? st : o[h], h); });
      t.rows.push(r);
      if (name === 'Item') this.touchedItems.set(String(r.item_code), 'new');
    });
    this.changed.add(name);
  }

  update(name, rowNumber, patch) {
    const t = this.table(name);
    const r = t.rows.find((x) => x._row === rowNumber);
    if (!r) throw new Error('ไม่พบแถว ' + rowNumber + ' ในตาราง ' + name);
    if (S.STAMP_TABLES.indexOf(name) >= 0 && t.headers.indexOf('updated_at') >= 0 && !Object.prototype.hasOwnProperty.call(patch, 'updated_at')) patch = Object.assign({}, patch, { updated_at: this.stamp() });
    t.headers.forEach((h) => { if (Object.prototype.hasOwnProperty.call(patch, h)) r[h] = this.echo(patch[h], h); });
    if (name === 'Item' && !this.touchedItems.has(String(r.item_code))) this.touchedItems.set(String(r.item_code), 'edit');
    this.changed.add(name);
  }

  replaceChildren(name, keyField, keyValue, objs) {
    const t = this.table(name);
    const want = objs.map((o) => { const r = {}; t.headers.forEach((h) => { r[h] = this.echo(h === keyField ? keyValue : o[h], h); }); return r; });
    const idx = []; t.rows.forEach((r, i) => { if (String(r[keyField]) === String(keyValue)) idx.push(i); });
    const cur = idx.map((i) => t.rows[i]);
    const same = cur.length === want.length && cur.every((c, i) => t.headers.every((h) => String(c[h]) === String(want[i][h])));
    if (same) return false;
    const at = idx.length ? idx[0] : t.rows.length;
    t.rows = t.rows.filter((r) => String(r[keyField]) !== String(keyValue));
    t.rows.splice(Math.min(at, t.rows.length), 0, ...want);
    this.renumber(t);
    this.changed.add(name);
    return true;
  }

  deleteWhere(name, keyField, keyValue) {
    const t = this.table(name);
    const n = t.rows.length;
    t.rows = t.rows.filter((r) => String(r[keyField]) !== String(keyValue));
    if (t.rows.length !== n) { this.renumber(t); this.changed.add(name); }
  }

  config() {
    if (!this.tables['#cfg']) {
      const o = {};
      this.table('Config').rows.forEach((r) => { o[String(r.key)] = r.value === null ? '' : String(r.value); });
      this.tables['#cfg'] = o;
    }
    return this.tables['#cfg'];
  }

  // ---------------- ตัวตน ----------------
  setUser(row) {
    if (!row) { this.user = null; return; }
    const roles = String(row.roles || '').split(',').map((s) => s.trim()).filter((s) => ROLES.indexOf(s) >= 0);
    const person = row.person_id ? this.table('Personnel').rows.find((p) => p.person_id === row.person_id) : null;
    this.user = { email: 'app:' + row.username, personId: row.person_id || '', name: person ? person.full_name : (row.display_name || row.username),
      positionTitle: person ? person.position_title : '', roles, isDev: false, app: true, isStaff: roles.some((r) => STAFF_ROLES.indexOf(r) >= 0) };
  }

  // ---------------- บริบทของโค้ด GAS ----------------
  _context() {
    const h = this;
    const errCode = (code, msg) => { const e = new Error(msg); e.gwCode = code; return e; };
    const blob = (bytes) => ({ _b: Buffer.from(bytes), setContentType() { return this; }, getBytes() { return Array.from(this._b); } });
    const ctx = {
      console,
      APP: { VERSION: 'เครื่อง', TZ: 'Asia/Bangkok', DOMAIN: '', ROLES, STAFF_ROLES, ENV: this.io.env || 'test', BACKUP_KEEP: 8, DB_ID: '-', REAL: { DB_ID: '-' } },
      SCHEMA: S.SCHEMA, STAMP_TABLES: S.STAMP_TABLES, DATE_COLUMNS: S.DATE_COLUMNS, DATETIME_COLUMNS: S.DATETIME_COLUMNS, TEXT_COLUMNS: S.TEXT_COLUMNS, EDITABLE_CONFIG: S.EDITABLE_CONFIG,
      __tableCache: {}, __perf: { reads: 0, readMs: 0, writes: 0 }, __appUser: null, __appSession: null,
      // Repo.gs
      readTable_: (n) => h.table(n),
      readAll_: (n) => h.table(n).rows,
      prefetch_: () => {},
      invalidateTable_: () => {},
      appendRows_: (n, objs) => h.append(n, objs),
      updateRow_: (n, row, patch) => h.update(n, row, patch),
      replaceChildRows_: (n, k, v, objs) => h.replaceChildren(n, k, v, objs),
      upsert_: (n, k, obj) => { const f = h.table(n).rows.find((r) => String(r[k]) === String(obj[k])); if (f) { h.update(n, f._row, obj); return 'update'; } h.append(n, [obj]); return 'insert'; },
      readConfig_: () => h.config(),
      writeConfig_: (key, value, note) => {
        const r = h.table('Config').rows.find((x) => x.key === key);
        if (r) h.update('Config', r._row, { value: String(value) }); else h.append('Config', [{ key, value: String(value), note: note || '' }]);
        delete h.tables['#cfg'];
        ctx.bumpDataVersion_();
      },
      withLock_: (fn) => fn(),
      nowStamp_: () => h.stamp(),
      todayIso_: () => h.stamp().slice(0, 10),
      nextCode_: (rows, field, prefix, digits) => {
        let max = 0;
        rows.forEach((r) => { const v = String(r[field] || ''); if (v.indexOf(prefix) === 0) { const n = Number(v.substring(prefix.length)); if (!isNaN(n) && n > max) max = n; } });
        let s = String(max + 1); while (s.length < digits) s = '0' + s;
        return prefix + s;
      },
      sheet_: (n) => { throw new Error('ในเครื่องไม่มีชีต ' + n); },
      ensureSchema_: () => [],
      envGuard_: () => {},
      // Auth.gs / Api.gs / Gateway.gs
      currentUser_: () => h.user,
      currentEmail_: () => (h.user ? h.user.email : ''),
      hasRole_: (user, roles) => !!user && roles.some((r) => user.roles.indexOf(r) >= 0),
      requireRole_: (roles) => {
        if (!h.user) throw errCode('NO_TOKEN', 'ต้องเข้าสู่ระบบก่อน');
        if (!roles.some((r) => h.user.roles.indexOf(r) >= 0)) throw new Error('บทบาทของคุณไม่มีสิทธิ์ทำรายการนี้');
        return h.user;
      },
      api_: (fn) => { try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e), code: e && e.gwCode }; } },
      gwErr_: errCode,
      gwUnwrap_: (r) => { if (!r || !r.ok) throw errCode(r && r.code ? r.code : 'FAILED', r ? r.error : 'ไม่มีผลลัพธ์'); return r.data; },
      // DocGen.gs / Setup.gs / PlanExport.gs
      docPeopleAndSigners_: () => {
        const people = {}; h.table('Personnel').rows.forEach((p) => { people[p.person_id] = p; });
        const signers = {}; h.table('Signers').rows.forEach((s) => { if (String(s.active).toUpperCase() !== 'FALSE') signers[s.sign_key] = s; });
        return { people, signers };
      },
      guessVendorType_: (name) => (/บริษัท|ห้างหุ้นส่วน|หจก|จำกัด|มหาชน|ศูนย์|สำนักงาน/.test(name) ? 'นิติบุคคล' : (/^(นาย|นาง|นางสาว)/.test(name) ? 'บุคคลธรรมดา' : 'ร้านค้า')),
      planExportUrl_: (id) => (id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : ''),
      planOutUnlinked_: () => {
        let n = 0, sum = 0;
        h.table('Procurement').rows.forEach((p) => { if (!p.project_id && p.status !== 'void') { n++; sum = Math.round((sum + (Number(p.total_amount) || Number(p.budget_amount) || 0)) * 100) / 100; } });
        return { jobs: n, amount: sum };
      },
      generateDocs_: () => { throw new Error('ในเครื่องออกเอกสารด้วยระบบเอกสารของโปรแกรม'); },
      // บริการของ Google ที่โค้ดชุดนี้ใช้ (เฉพาะส่วนที่ทำในเครื่องได้)
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => h.io.props.get(k), setProperty: (k, v) => h.io.props.set(k, v) }) },
      CacheService: { getScriptCache: () => ({ get: () => null, getAll: () => ({}), put: () => {}, putAll: () => {}, remove: () => {} }) },
      LockService: { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }) },
      Session: { getEffectiveUser: () => ({ getEmail: () => 'โปรแกรมในเครื่อง' }), getActiveUser: () => ({ getEmail: () => '' }) },
      Utilities: {
        formatDate: (d, _tz, p) => fmt(d, p),
        base64Decode: (s) => Array.from(Buffer.from(String(s), 'base64')),
        base64Encode: (b) => Buffer.from(b).toString('base64'),
        newBlob: (bytes) => blob(bytes),
        unzip: (b) => { const files = unzipSync(b._b); return Object.keys(files).map((n) => ({ getName: () => n, getDataAsString: () => files[n].toString('utf8') })); }
      },
      DriveApp: { getFileById: () => { throw new Error('ต้องต่ออินเทอร์เน็ต'); } },
      SpreadsheetApp: { openById: () => { throw new Error('ต้องต่ออินเทอร์เน็ต'); }, flush: () => {} }
    };
    vm.createContext(ctx);
    for (const s of sources()) vm.runInContext(s.code, ctx, { filename: s.f });
    // ลบแถวลูกของงาน (เว็บลบแถวในชีต) — ทำกับตารางในหน่วยความจำแทน
    ctx.procDeleteChildren_ = (table, procId) => h.deleteWhere(table, 'proc_id', procId);
    return ctx;
  }

  /** เรียกฟังก์ชัน api* ของเว็บ (คืน {ok,data|error}) */
  api(name, args) {
    const fn = this.ctx[name];
    if (typeof fn !== 'function') throw new Error('ไม่รู้จักคำสั่ง ' + name);
    return fn.apply(null, args || []);
  }
}

module.exports = { GasHost, thStamp, unzipSync };
