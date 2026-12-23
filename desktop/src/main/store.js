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
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, proc_id TEXT, kind TEXT, step INTEGER, payload TEXT,
  status TEXT DEFAULT 'pending', error TEXT DEFAULT '', created_at TEXT);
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

/** เปิดไฟล์ SQLite ที่อ่านได้จริงหรือไม่ (sql.js บางครั้งไม่ฟ้องตอนเปิด แต่ฟ้องตอนอ่าน) */
function readable(S, buf) {
  const db = new S.Database(buf);
  try { db.exec('SELECT count(*) FROM sqlite_master'); return db; } catch (e) { db.close(); throw e; }
}

/**
 * เปิดไฟล์ฐาน: ถ้าไฟล์เสีย → เก็บไฟล์เสียไว้ดูภายหลัง แล้วใช้สำเนาสำรองล่าสุดที่อ่านได้ (restore) ถ้าไม่มีจึงเริ่มใหม่
 * restore(basename, ok) → { buf, backup } | null  (ดู backups.js)
 */
function openFile(S, file, restore) {
  if (!fs.existsSync(file)) return { db: new S.Database(), restored: null, broken: false };
  try { return { db: readable(S, fs.readFileSync(file)), restored: null, broken: false }; }
  catch (e) {
    fs.renameSync(file, file + '.broken-' + Date.now());
    const hit = restore ? restore(path.basename(file), (buf) => { readable(S, buf).close(); return true; }) : null;
    if (hit) { fs.writeFileSync(file, hit.buf); return { db: readable(S, hit.buf), restored: hit.backup, broken: true }; }
    return { db: new S.Database(), restored: null, broken: true };
  }
}

class Store {
  static async open(dir, url, username, opt) {
    const S = await loadSql();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'procure-' + profileKey(url, username) + '.sqlite');
    const o = openFile(S, file, opt && opt.restore);
    const db = o.db;
    db.run(SCHEMA);
    const st = new Store(db, file);
    st.restored = o.restored; st.broken = o.broken;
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
  applyPull(data, skipIds) {
    this.db.run('BEGIN');
    try {
      if (data.ref) { this.set('ref_raw', data.ref); this.set('ref', expandRef(data.ref)); this.set('ref_format', 3); this.set('data_version', data.data_version); }
      if (data.meta) this.set('meta', data.meta);
      const up = this.db.prepare('INSERT OR REPLACE INTO procs (proc_id,fiscal_year,proc_no,status,subject,vendor_id,total_amount,updated_at,rev,json) VALUES (?,?,?,?,?,?,?,?,?,?)');
      let n = 0;
      for (const d of data.procs || []) {
        const p = d && d.proc;
        if (!p || !p.proc_id) continue;
        if (skipIds && skipIds.has(String(p.proc_id))) continue; // มีฉบับแก้ในเครื่องที่ยังไม่ได้ส่ง — ไม่ทับ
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

  /** เก็บงานแบบเต็มในเครื่อง (ใช้ทั้งข้อมูลจากเซิร์ฟเวอร์และฉบับที่แก้ในเครื่องแต่ยังไม่ได้ส่ง) */
  putProc(d) {
    const p = d.proc;
    this.db.run('INSERT OR REPLACE INTO procs (proc_id,fiscal_year,proc_no,status,subject,vendor_id,total_amount,updated_at,rev,json) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [String(p.proc_id), String(p.fiscal_year || ''), String(p.proc_no || ''), String(p.status || ''), String(p.subject || ''),
        String(p.vendor_id || ''), Number(p.total_amount) || 0, String(p.updated_at || ''), Number(p.rev) || 0, JSON.stringify(d)]);
    this.dirty = true;
  }
  deleteProc(id) { this.db.run('DELETE FROM procs WHERE proc_id=?', [String(id)]); this.dirty = true; }
  allProcs() {
    const out = []; const s = this.db.prepare('SELECT json FROM procs');
    try { while (s.step()) out.push(JSON.parse(s.get()[0])); } finally { s.free(); }
    return out;
  }

  // ---------- คิวรอส่ง (outbox): งานที่บันทึกในเครื่องตอนเน็ตหลุด ----------
  outboxAdd(proc_id, kind, payload, step) {
    if (kind === 'save') { // บันทึกซ้ำงานเดิมที่ยังไม่ได้ส่ง → แทนที่ฉบับเดิม (เก็บ baseRev ของฉบับแรก)
      const cur = this.outboxList().filter((o) => o.proc_id === proc_id && o.kind === 'save' && o.status === 'pending').pop();
      const last = this.outboxList().filter((o) => o.proc_id === proc_id).pop();
      if (cur && last && last.id === cur.id) {
        payload.baseRev = cur.payload.baseRev; payload._queuedBase = cur.payload._queuedBase;
        this.db.run('UPDATE outbox SET payload=? WHERE id=?', [JSON.stringify(payload), cur.id]);
        this.dirty = true; return cur.id;
      }
    }
    this.db.run('INSERT INTO outbox (proc_id,kind,step,payload,status,created_at) VALUES (?,?,?,?,?,?)',
      [proc_id, kind, step || 0, JSON.stringify(payload), 'pending', new Date().toISOString()]);
    this.dirty = true;
    return this.db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  }
  outboxList() {
    const out = []; const s = this.db.prepare('SELECT id,proc_id,kind,step,payload,status,error,created_at FROM outbox ORDER BY id');
    try { while (s.step()) { const r = s.getAsObject(); r.payload = JSON.parse(r.payload); out.push(r); } } finally { s.free(); }
    return out;
  }
  outboxUpdate(id, patch) {
    const sets = [], args = [];
    Object.keys(patch).forEach((k) => { sets.push(k + '=?'); args.push(k === 'payload' ? JSON.stringify(patch[k]) : patch[k]); });
    args.push(id);
    this.db.run('UPDATE outbox SET ' + sets.join(',') + ' WHERE id=?', args); this.dirty = true;
  }
  outboxRemove(id) { this.db.run('DELETE FROM outbox WHERE id=?', [id]); this.dirty = true; }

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

module.exports = { Store, profileKey, expandRef, loadSql, openFile };
