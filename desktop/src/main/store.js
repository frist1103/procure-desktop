'use strict';
/**
 * store.js — ฐานข้อมูลในเครื่อง (SQLite ผ่าน sql.js ไม่ต้องคอมไพล์ในเครื่อง)
 * แยกไฟล์ต่อ (ลิงก์ประตู + ผู้ใช้) ข้อมูลสนามทดสอบกับของอีกที่จึงไม่ปนกัน
 * บันทึกลงดิสก์แบบเขียนไฟล์ชั่วคราวแล้วเปลี่ยนชื่อ (ไฟดับกลางทางไฟล์เดิมไม่เสีย)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let SQL = null;
async function loadSql() {
  if (SQL) return SQL;
  const initSqlJs = require('sql.js/dist/sql-wasm.js');
  const wasmBinary = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
  SQL = await initSqlJs({ wasmBinary });
  return SQL;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS procs (
  proc_id TEXT PRIMARY KEY, fiscal_year TEXT, proc_no TEXT, status TEXT, subject TEXT,
  vendor_id TEXT, total_amount REAL, updated_at TEXT, rev INTEGER, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS procs_upd ON procs(updated_at);
`;

/**
 * เซิร์ฟเวอร์ส่งรายการในข้อมูลอ้างอิงแบบย่อ { cols:[...], rows:[[...]] } (compact_ ใน Cache.gs)
 * แปลงเป็นรายการวัตถุก่อนเก็บ ส่วนอื่นของโปรแกรมจะได้ใช้ได้ตรง ๆ
 */
function expandRef(ref) {
  if (!ref || typeof ref !== 'object') return ref;
  const out = {};
  Object.keys(ref).forEach((k) => {
    const v = ref[k];
    if (v && Array.isArray(v.cols) && Array.isArray(v.rows)) {
      out[k] = v.rows.map((r) => { const o = {}; v.cols.forEach((c, i) => { o[c] = r[i]; }); return o; });
    } else out[k] = v;
  });
  return out;
}

function profileKey(url, username) {
  return crypto.createHash('sha1').update(String(url).trim() + '|' + String(username).trim().toLowerCase()).digest('hex').slice(0, 12);
}

class Store {
  static async open(dir, url, username) {
    const S = await loadSql();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'procure-' + profileKey(url, username) + '.sqlite');
    let db;
    try { db = fs.existsSync(file) ? new S.Database(fs.readFileSync(file)) : new S.Database(); }
    catch (e) { // ไฟล์เสีย: เก็บไว้ดูภายหลัง แล้วเริ่มใหม่ (ข้อมูลทั้งหมดดึงจากเซิร์ฟเวอร์ได้)
      fs.renameSync(file, file + '.broken-' + Date.now());
      db = new S.Database();
    }
    db.run(SCHEMA);
    const st = new Store(db, file);
    st.set('profile', { url: String(url).trim(), username: String(username).trim().toLowerCase() });
    return st;
  }

  constructor(db, file) { this.db = db; this.file = file; this.dirty = false; }

  get(k, dflt) {
    const s = this.db.prepare('SELECT v FROM kv WHERE k=?');
    try { s.bind([k]); return s.step() ? JSON.parse(s.get()[0]) : dflt; } finally { s.free(); }
  }
  set(k, v) { this.db.run('INSERT OR REPLACE INTO kv (k,v) VALUES (?,?)', [k, JSON.stringify(v)]); this.dirty = true; }

  /** รับผล pull: อัปเดตข้อมูลอ้างอิง (ถ้ามี) และงานที่เปลี่ยน — คืนจำนวนงานที่รับ */
  applyPull(data) {
    this.db.run('BEGIN');
    try {
      if (data.ref) { this.set('ref', expandRef(data.ref)); this.set('ref_format', 2); this.set('data_version', data.data_version); }
      if (data.meta) this.set('meta', data.meta);
      const up = this.db.prepare('INSERT OR REPLACE INTO procs (proc_id,fiscal_year,proc_no,status,subject,vendor_id,total_amount,updated_at,rev,json) VALUES (?,?,?,?,?,?,?,?,?,?)');
      let n = 0;
      for (const d of data.procs || []) {
        const p = d && d.proc;
        if (!p || !p.proc_id) continue;
        up.run([String(p.proc_id), String(p.fiscal_year || ''), String(p.proc_no || ''), String(p.status || ''), String(p.subject || ''),
          String(p.vendor_id || ''), Number(p.total_amount) || 0, String(p.updated_at || ''), Number(p.rev) || 0, JSON.stringify(d)]);
        n++;
      }
      up.free();
      this.db.run('COMMIT');
      this.dirty = true;
      return n;
    } catch (e) { this.db.run('ROLLBACK'); throw e; }
  }

  /** รายการงาน (ใหม่สุดก่อน) พร้อมชื่อผู้ขายจากข้อมูลอ้างอิง */
  listProcs(opt) {
    opt = opt || {};
    const vend = {};
    const vlist = (this.get('ref', {}) || {}).vendors;
    (Array.isArray(vlist) ? vlist : []).forEach((v) => { vend[v.vendor_id] = v.vendor_name + (v.branch ? ' สาขา ' + v.branch : ''); });
    const where = [], args = [];
    if (opt.fy) { where.push("(fiscal_year=? OR proc_no='')"); args.push(String(opt.fy)); }
    if (opt.status) { where.push('status=?'); args.push(opt.status); }
    if (opt.q) { where.push('(subject LIKE ? OR proc_no LIKE ? OR proc_id LIKE ?)'); const q = '%' + opt.q + '%'; args.push(q, q, q); }
    const s = this.db.prepare('SELECT proc_id,fiscal_year,proc_no,status,subject,vendor_id,total_amount,updated_at FROM procs' +
      (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY updated_at DESC');
    const rows = [];
    try {
      s.bind(args);
      while (s.step()) { const r = s.getAsObject(); r.vendor = vend[r.vendor_id] || ''; rows.push(r); }
    } finally { s.free(); }
    return rows;
  }

  getProc(id) {
    const s = this.db.prepare('SELECT json FROM procs WHERE proc_id=?');
    try { s.bind([String(id)]); return s.step() ? JSON.parse(s.get()[0]) : null; } finally { s.free(); }
  }

  count() { const r = this.db.exec('SELECT COUNT(*) FROM procs'); return r.length ? r[0].values[0][0] : 0; }

  save() {
    if (!this.dirty) return false;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, Buffer.from(this.db.export()));
    fs.renameSync(tmp, this.file);
    this.dirty = false;
    return true;
  }

  close() { try { this.save(); } finally { this.db.close(); } }

  /** ล้างข้อมูลในเครื่องของโปรไฟล์นี้ (ตัวเลือก "ล้างข้อมูลเมื่อออกจากระบบ" สำหรับเครื่องใช้ร่วม) */
  destroy() { this.db.close(); for (const f of [this.file, this.file + '.tmp']) { try { fs.unlinkSync(f); } catch (e) { /* ไม่มีไฟล์ */ } } }
}

module.exports = { Store, profileKey, expandRef };
