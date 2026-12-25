'use strict';
/**
 * maindb.js — ฐานข้อมูลหลักในเครื่อง (รุ่น 0.11 ของแผน "เครื่องเป็นหลัก")
 * หนึ่งไฟล์ต่อเครื่อง (ไม่แยกตามผู้ใช้): <dataDir>/main/main.sqlite
 * รุ่นนี้รับข้อมูลทุกตารางจากเซิร์ฟเวอร์ทดสอบด้วยคำสั่ง export_all แล้วเก็บตามรูปเดิมของแต่ละตาราง
 * (รุ่นถัดไปจึงค่อยย้ายการบันทึก/ออกเลข/บัญชีผู้ใช้มาใช้ไฟล์นี้)
 */
const fs = require('fs');
const path = require('path');
const { loadSql, openFile } = require('./store');

const META = `
CREATE TABLE IF NOT EXISTS _meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS _tables (name TEXT PRIMARY KEY, cols TEXT NOT NULL, rows INTEGER, server_rows INTEGER);
`;

const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const tname = (n) => q('t_' + n);
const NAME_OK = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const COL_OK = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** ค่าจากชีตอาจเป็น ข้อความ/ตัวเลข/จริงเท็จ/ว่าง — เก็บเป็นข้อความหรือตัวเลข (sql.js ไม่รับ true/false/วัตถุ) */
function cell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? v : '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

class MainDb {
  static async open(dir, opt) {
    const S = await loadSql();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'main.sqlite');
    const o = openFile(S, file, opt && opt.restore);
    o.db.run(META);
    const m = new MainDb(o.db, file);
    m.restored = o.restored; m.broken = o.broken;
    if (o.restored) m.dirty = true;
    return m;
  }

  constructor(db, file) { this.db = db; this.file = file; this.dirty = false; }

  meta(k, dflt) {
    const s = this.db.prepare('SELECT v FROM _meta WHERE k=?');
    try { s.bind([k]); return s.step() ? JSON.parse(s.get()[0]) : dflt; } finally { s.free(); }
  }
  setMeta(k, v) { this.db.run('INSERT OR REPLACE INTO _meta (k,v) VALUES (?,?)', [k, JSON.stringify(v)]); this.dirty = true; }

  tables() {
    const out = []; const s = this.db.prepare('SELECT name, cols, rows, server_rows FROM _tables ORDER BY name');
    try { while (s.step()) { const r = s.getAsObject(); r.cols = JSON.parse(r.cols); out.push(r); } } finally { s.free(); }
    return out;
  }

  hasTable(name) { return this.tables().some((t) => t.name === name); }

  /** อ่านทุกแถวของตารางเป็นรายการวัตถุ (ชื่อคอลัมน์ตามชีต) */
  rows(name) {
    const t = this.tables().find((x) => x.name === name);
    if (!t) return [];
    const out = []; const s = this.db.prepare('SELECT ' + t.cols.map(q).join(',') + ' FROM ' + tname(name) + ' ORDER BY rowid');
    try { while (s.step()) { const v = s.get(); const o = {}; t.cols.forEach((c, i) => { o[c] = v[i]; }); out.push(o); } } finally { s.free(); }
    return out;
  }

  countRows(name) {
    if (!this.hasTable(name)) return 0;
    const r = this.db.exec('SELECT COUNT(*) FROM ' + tname(name));
    return r.length ? r[0].values[0][0] : 0;
  }

  /**
   * รับผลคำสั่ง export_all ทั้งชุด (แทนที่ของเดิมทั้งหมดในครั้งเดียว — ล้มกลางทางไม่เสียของเดิม)
   * data: { tables:{Name:{cols,rows}}, counts:{Name:n}, env, version, data_version, server_time }
   */
  importAll(data, info) {
    if (!data || !data.tables || typeof data.tables !== 'object') throw new Error('ข้อมูลจากเซิร์ฟเวอร์ไม่มีตาราง');
    const names = Object.keys(data.tables);
    if (!names.length) throw new Error('เซิร์ฟเวอร์ส่งตารางมา 0 ตาราง');
    names.forEach((n) => {
      if (!NAME_OK.test(n)) throw new Error('ชื่อตารางไม่ถูกต้อง: ' + n);
      const t = data.tables[n];
      if (!t || !Array.isArray(t.cols) || !Array.isArray(t.rows)) throw new Error('ตาราง ' + n + ' มีรูปแบบไม่ถูกต้อง');
      t.cols.forEach((c) => { if (!COL_OK.test(String(c))) throw new Error('ชื่อคอลัมน์ไม่ถูกต้องในตาราง ' + n + ': ' + c); });
    });
    this.db.run('BEGIN');
    try {
      // ตารางที่เครื่องเป็นเจ้าของแต่เว็บยังไม่มีที่เก็บ (info.keep เช่น บัญชีวัสดุ) คงของเดิมไว้ เพราะเป็นฉบับเดียว
      const keep = this.tables().filter((t) => info && (info.keep || []).indexOf(t.name) >= 0 && !data.tables[t.name]).map((t) => t.name);
      this.tables().filter((t) => keep.indexOf(t.name) < 0).forEach((t) => { this.db.run('DROP TABLE IF EXISTS ' + tname(t.name)); this.db.run('DELETE FROM _tables WHERE name=?', [t.name]); });
      for (const n of names) {
        const t = data.tables[n];
        const cols = t.cols.map(String);
        this.db.run('CREATE TABLE ' + tname(n) + ' (' + (cols.length ? cols.map((c) => q(c)).join(',') : '"_empty"') + ')');
        if (cols.length && t.rows.length) {
          const ins = this.db.prepare('INSERT INTO ' + tname(n) + ' (' + cols.map(q).join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')');
          try { for (const r of t.rows) ins.run(cols.map((_c, i) => cell(Array.isArray(r) ? r[i] : undefined))); } finally { ins.free(); }
        }
        const server = data.counts && data.counts[n] !== undefined ? Number(data.counts[n]) : t.rows.length;
        this.db.run('INSERT INTO _tables (name, cols, rows, server_rows) VALUES (?,?,?,?)', [n, JSON.stringify(cols), this.countRows(n), server]);
      }
      this.setMeta('source', { env: data.env || '', version: data.version || '', data_version: data.data_version === undefined ? '' : String(data.data_version), server_time: data.server_time || '' });
      this.setMeta('migrated_at', new Date().toISOString());
      if (info) this.setMeta('migrated_by', { username: info.username, device: info.device });
      this.db.run('COMMIT');
    } catch (e) { this.db.run('ROLLBACK'); throw e; }
    this.dirty = true;
    return this.verify();
  }

  /**
   * เขียนทับบางตารางทั้งตาราง (ใช้หลังบันทึกงานในเครื่อง และหลังรับข้อมูลจากเว็บ) ทำในรายการเดียว ล้มกลางทางไม่เสียของเดิม
   * tables: { Name: { cols:[...], rows:[{col:value}] } }
   */
  writeTables(tables) {
    const names = Object.keys(tables || {});
    names.forEach((n) => {
      if (!NAME_OK.test(n)) throw new Error('ชื่อตารางไม่ถูกต้อง: ' + n);
      tables[n].cols.forEach((c) => { if (!COL_OK.test(String(c))) throw new Error('ชื่อคอลัมน์ไม่ถูกต้องในตาราง ' + n + ': ' + c); });
    });
    if (!names.length) return;
    this.db.run('BEGIN');
    try {
      for (const n of names) {
        const cols = tables[n].cols.map(String), rows = tables[n].rows;
        this.db.run('DROP TABLE IF EXISTS ' + tname(n));
        this.db.run('CREATE TABLE ' + tname(n) + ' (' + (cols.length ? cols.map((c) => q(c)).join(',') : '"_empty"') + ')');
        if (cols.length && rows.length) {
          const ins = this.db.prepare('INSERT INTO ' + tname(n) + ' (' + cols.map(q).join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')');
          try { for (const r of rows) ins.run(cols.map((c) => cell(r[c]))); } finally { ins.free(); }
        }
        this.db.run('INSERT OR REPLACE INTO _tables (name, cols, rows, server_rows) VALUES (?,?,?,?)', [n, JSON.stringify(cols), rows.length, rows.length]);
      }
      this.db.run('COMMIT');
    } catch (e) { this.db.run('ROLLBACK'); throw e; }
    this.dirty = true;
  }

  /** ตารางที่แก้ในเครื่องแล้วยังไม่ได้ส่งขึ้นเว็บ { Name: ลำดับการแก้ } */
  pushDirty() { return this.meta('push_dirty', {}) || {}; }
  /** items: Map(รหัสพัสดุ → 'new'|'edit') แถวของทะเบียนพัสดุที่แก้ในคำสั่งนี้ (ตารางนี้ใช้ร่วมกับเว็บ จึงส่งเฉพาะแถวที่แก้) */
  markPush(names, items) {
    if (!names || !names.length) return;
    const d = this.pushDirty(), seq = (this.meta('push_seq', 0) || 0) + 1;
    names.forEach((n) => { d[n] = seq; });
    this.setMeta('push_seq', seq); this.setMeta('push_dirty', d);
    if (names.indexOf('Item') >= 0 && items && items.size) {
      const w = this.itemWait();
      items.forEach((kind, code) => { w[code] = { seq, isNew: kind === 'new' || !!(w[code] && w[code].isNew) }; });
      this.setMeta('item_wait', w);
    }
  }
  /** พัสดุที่เพิ่ม/แก้ในเครื่องและยังไม่ถึงเว็บ { รหัส: { seq, isNew } } */
  itemWait() { return this.meta('item_wait', {}) || {}; }
  /** ส่งขึ้นเว็บสำเร็จ: ล้างเฉพาะตารางที่ไม่ได้ถูกแก้ซ้ำระหว่างส่ง */
  clearPush(sent) {
    const d = this.pushDirty();
    Object.keys(sent || {}).forEach((n) => { if (d[n] === sent[n]) delete d[n]; });
    this.setMeta('push_dirty', d);
    if (sent && sent.Item !== undefined) {
      const w = this.itemWait();
      Object.keys(w).forEach((c) => { if (w[c].seq <= sent.Item) delete w[c]; });
      this.setMeta('item_wait', w);
    }
  }

  /** เทียบจำนวนแถวในเครื่องกับที่เซิร์ฟเวอร์บอก */
  verify() {
    const list = this.tables().map((t) => ({ name: t.name, server: t.server_rows, local: this.countRows(t.name) }));
    list.forEach((x) => { x.ok = x.server === x.local; });
    return { ok: list.length > 0 && list.every((x) => x.ok), tables: list };
  }

  /**
   * เลขล่าสุดของแต่ละชุดเลข: ตัวนับ (Counter) เทียบกับเลขที่ออกจริงสูงสุดในบันทึกการออกเลข (NumberLog)
   * ใช้ตรวจว่าย้ายมาแล้วเลขต่อจากเดิมได้ถูก (รุ่น 0.13 จะออกเลขในเครื่องจากข้อมูลนี้)
   */
  numbering() {
    const counters = this.rows('Counter').map((c) => ({ key: String(c.counter_key || ''), year: String(c.fiscal_year || ''), last_no: Number(c.last_no) || 0, prefix: String(c.prefix || '') }));
    const g = {};
    this.rows('NumberLog').forEach((r) => {
      const key = String(r.series_key || '') + '|' + String(r.year || '');
      const no = Number(r.no) || 0;
      const st = String(r.status || '').toLowerCase();
      if (!g[key]) g[key] = { series: String(r.series_key || ''), year: String(r.year || ''), max_no: 0, issued: 0, last_text: '' };
      g[key].issued++;
      if (no >= g[key].max_no) { g[key].max_no = no; g[key].last_text = String(r.no_text || ''); }
      if (st) g[key].status = st;
    });
    const series = Object.keys(g).map((k) => g[k]);
    const warnings = [];
    series.forEach((s) => {
      const c = counters.find((x) => x.key === s.series && x.year === s.year);
      if (c && c.last_no < s.max_no) warnings.push('ชุดเลข ' + s.series + ' ปี ' + s.year + ': ตัวนับอยู่ที่ ' + c.last_no + ' แต่ออกเลขไปแล้วถึง ' + s.max_no);
    });
    return { counters, series, warnings };
  }

  status() {
    const at = this.meta('migrated_at', '');
    if (!at) return { migrated: false, file: this.file };
    const v = this.verify();
    const tot = v.tables.reduce((s, t) => s + t.local, 0);
    return { migrated: true, file: this.file, migrated_at: at, source: this.meta('source', {}), tables: v.tables, ok: v.ok, total_rows: tot, numbering: this.numbering() };
  }

  save() {
    if (!this.dirty) return false;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, Buffer.from(this.db.export()));
    fs.renameSync(tmp, this.file);
    this.dirty = false;
    return true;
  }

  close() { try { this.save(); } finally { this.db.close(); } }
}

module.exports = { MainDb };
