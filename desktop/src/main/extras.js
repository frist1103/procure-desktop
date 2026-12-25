'use strict';
/**
 * extras.js — ข้อมูลที่อยู่เฉพาะในเครื่องนี้ (รุ่น 0.17)
 *   Attach  แฟ้มแนบของงาน: ไฟล์จริงในโฟลเดอร์ของงาน "แฟ้มแนบ/<ชนิด>" + สำเนาในโฟลเดอร์สำรองของโปรแกรม
 *   Notes   สมุดบันทึก โน้ตประจำงาน และวันหยุดที่เพิ่มเอง: เก็บในฐานข้อมูลหลักของเครื่อง จึงอยู่ในการสำรองทุกชุด
 *   Pack    สำเนาทั้งชุดลงแฟลชไดรฟ์ (เอกสาร แฟ้มแนบ ฐานข้อมูล บันทึก) และนำเข้าเครื่องใหม่
 * ตารางของไฟล์นี้ขึ้นต้นด้วย _x_ ไม่ได้ลงทะเบียนใน _tables จึงไม่ถูกส่งขึ้นเว็บและไม่ถูกลบตอนย้ายข้อมูลลงเครื่อง
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { GatewayError } = require('./gateway');
const { PREV_FOLDER } = require('./docgen/engine');

const P = fs.promises;
const err = (code, m) => new GatewayError(code, m);
const HIDE = (n) => n.startsWith('.') || n.startsWith('~$') || /^(thumbs\.db|desktop\.ini)$/i.test(n);
const ls = (d) => P.readdir(d, { withFileTypes: true }).catch(() => []);
const FOLDER = 'แฟ้มแนบ';
const KINDS = ['ใบเสนอราคา', 'ใบส่งของและใบกำกับภาษี', 'ภาพตรวจรับ', 'อื่น ๆ'];
const MAX = 200 * 1048576;
const fileErr = (e, what) => (/EBUSY|EPERM|EACCES/.test(String(e.code)) ? err('LOCKED', what + 'ไม่ได้ ไฟล์อาจเปิดค้างอยู่ในโปรแกรมอื่น') : /ENOSPC/.test(String(e.code)) ? err('FULL', 'พื้นที่ในไดรฟ์ไม่พอ') : e);

/** ชื่อที่ยังไม่ซ้ำในโฟลเดอร์: "ชื่อ (2).pdf" */
function freeIn(dir, name) { const x = path.extname(name), b = path.basename(name, x); let f = path.join(dir, name); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, b + ' (' + i + ')' + x); return f; }

class Attach {
  constructor(client, opt) { this.c = client; this.o = opt; }
  /** โฟลเดอร์ของงานถ้ามีอยู่แล้ว ('' = ยังไม่มี ไม่สร้างให้ตอนแค่เปิดดู) */
  async folder(id) {
    const cur = this.c.docs.localDocs(id); if (cur && cur._folder && fs.existsSync(cur._folder)) return cur._folder;
    const b = this.c.store && this.c.store.getProc(id); if (!b) throw err('NOT_FOUND', 'ไม่พบงานนี้ในเครื่อง');
    const fy = path.join(this.c.docs.root(), 'ปีงบประมาณ ' + (b.proc.fiscal_year || ''));
    for (const e of await ls(fy)) if (e.isDirectory()) { try { if (JSON.parse(await P.readFile(path.join(fy, e.name, '.proc.json'), 'utf8')).proc_id === id) return path.join(fy, e.name); } catch (x) { /* ไม่ใช่โฟลเดอร์งาน */ } }
    return '';
  }
  mirror(id) { return path.join(this.c.backups.dir, FOLDER, String(id).replace(/[^\w-]/g, '_')); }
  async files(dir) {
    const out = [];
    for (const k of await ls(dir)) {
      if (HIDE(k.name) || k.name === PREV_FOLDER) continue;
      if (k.isFile()) { const s = await P.stat(path.join(dir, k.name)); out.push({ kind: KINDS[3], n: k.name, p: k.name, s: s.size, t: Math.round(s.mtimeMs) }); continue; }
      for (const f of await ls(path.join(dir, k.name))) { if (!f.isFile() || HIDE(f.name)) continue; const s = await P.stat(path.join(dir, k.name, f.name)); out.push({ kind: k.name, n: f.name, p: k.name + '/' + f.name, s: s.size, t: Math.round(s.mtimeMs) }); }
    }
    return out;
  }
  async list(id) {
    const f = await this.folder(id), now = f ? await this.files(path.join(f, FOLDER)) : [], have = new Set(now.map((x) => x.p));
    const lost = (await this.files(this.mirror(id))).filter((x) => !have.has(x.p)); // หายจากโฟลเดอร์งาน แต่ยังมีในสำเนาสำรอง
    const root = path.resolve(this.c.docs.root());
    return { kinds: KINDS, files: now.sort((a, b) => b.t - a.t), lost, rel: f ? path.relative(root, path.join(f, FOLDER)).split(path.sep).join('/') : '' };
  }
  /** จำนวนแฟ้มแนบของแต่ละงานที่มีโฟลเดอร์ในเครื่อง */
  abs(dir, p) { const a = path.resolve(dir, ...String(p).split('/')); if (a !== dir && !a.startsWith(dir + path.sep)) throw err('OUTSIDE', 'ที่อยู่นี้อยู่นอกแฟ้มแนบของงาน'); return a; }
  async add(id, kind, paths) {
    if (!KINDS.includes(kind)) kind = KINDS[3];
    const src = []; for (const p of paths || []) { const s = await P.stat(p).catch(() => null); if (!s || !s.isFile()) continue; if (s.size > MAX) throw err('BIG', '“' + path.basename(p) + '” ใหญ่เกิน 200 MB'); src.push(p); }
    if (!src.length) throw err('NOTHING', 'ไม่พบไฟล์ที่เพิ่มได้ (เพิ่มได้ครั้งละหลายไฟล์ แต่ไม่ใช่ทั้งโฟลเดอร์)');
    const dir = path.join(this.c.docs.jobFolder(id), FOLDER, kind), keep = path.join(this.mirror(id), kind); await P.mkdir(dir, { recursive: true });
    let n = 0;
    for (const p of src) {
      if (path.dirname(path.resolve(p)) === dir) continue;
      const f = freeIn(dir, path.basename(p)); try { await P.copyFile(p, f, fs.constants.COPYFILE_EXCL); } catch (e) { throw fileErr(e, 'คัดลอกไฟล์'); }
      const st = await P.stat(p); await P.utimes(f, st.atime, st.mtime).catch(() => {});
      await P.mkdir(keep, { recursive: true }).then(() => P.copyFile(f, path.join(keep, path.basename(f)))).catch((e) => this.o.tell('เก็บแฟ้มแนบในงานแล้ว แต่ทำสำเนาสำรองไม่ได้ (' + e.message + ')'));
      n++;
    }
    return n;
  }
  /** นำออก: ย้ายไปโฟลเดอร์ "ฉบับก่อนหน้า" ในแฟ้มแนบ ไม่ลบทิ้ง */
  async remove(id, p) {
    const f = await this.folder(id); if (!f) throw err('NOT_FOUND', 'ไม่พบแฟ้มแนบของงานนี้'); const dir = path.join(f, FOLDER), a = this.abs(dir, p), prev = path.join(dir, PREV_FOLDER);
    await P.mkdir(prev, { recursive: true }); try { await P.rename(a, freeIn(prev, path.basename(a))); } catch (e) { throw fileErr(e, 'นำไฟล์ออก'); }
    await P.rm(this.abs(this.mirror(id), p), { force: true }).catch(() => {}); return true;
  }
  async restore(id) {
    const m = this.mirror(id), l = (await this.list(id)).lost, dir = path.join(this.c.docs.jobFolder(id), FOLDER);
    for (const x of l) { const t = this.abs(dir, x.p); await P.mkdir(path.dirname(t), { recursive: true }); await P.copyFile(this.abs(m, x.p), t); } return l.length;
  }
  async call(op, a) {
    const id = this.c.proc.realId(a.id), w = { add: 1, pick: 1, remove: 1, restore: 1 }[op];
    if (w && !this.c.proc.canWrite()) throw err('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์เพิ่มหรือนำแฟ้มแนบออก');
    if (op === 'list') return this.list(id);
    if (op === 'add') return this.add(id, a.kind, a.paths);
    if (op === 'pick') { const p = await this.o.pickFiles('เลือกไฟล์สำหรับ' + a.kind); return p.length ? this.add(id, a.kind, p) : 0; }
    if (op === 'remove') return this.remove(id, a.p);
    if (op === 'restore') return this.restore(id);
    throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + op);
  }
}
Attach.FOLDER = FOLDER; Attach.KINDS = KINDS;

const SQL = 'CREATE TABLE IF NOT EXISTS _x_notes (id TEXT PRIMARY KEY, job TEXT, text TEXT, due TEXT, done TEXT, at TEXT, upd TEXT, by TEXT); CREATE TABLE IF NOT EXISTS _x_days (d TEXT PRIMARY KEY, n TEXT, off INTEGER, upd TEXT);';
const NCOL = ['id', 'job', 'text', 'due', 'done', 'at', 'upd', 'by'], DCOL = ['d', 'n', 'off', 'upd'];
class Notes {
  constructor(client) { this.c = client; }
  async db() { const m = await this.c.ensureMain(); m.db.run(SQL); return m; }
  static rows(m, t, cols) { const s = m.db.prepare('SELECT ' + cols.join(',') + ' FROM ' + t), out = []; try { while (s.step()) out.push(s.getAsObject()); } finally { s.free(); } return out; }
  static put(m, t, cols, r) { m.db.run('INSERT OR REPLACE INTO ' + t + ' (' + cols.join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')', cols.map((c) => (r[c] === undefined || r[c] === null ? '' : r[c]))); m.dirty = true; }
  async all() { const m = await this.db(); return { notes: Notes.rows(m, '_x_notes', NCOL).sort((a, b) => (a.upd < b.upd ? 1 : -1)), days: Notes.rows(m, '_x_days', DCOL) }; }
  done(m) { m.save(); this.c.backupAfterSave('save'); }
  async call(op, a) {
    if (op === 'all') return this.all();
    if (!this.c.state.user) throw err('NO_LOGIN', 'ยังไม่ได้เข้าสู่ระบบ');
    const m = await this.db(), now = new Date().toISOString(), one = (id) => Notes.rows(m, '_x_notes', NCOL).find((x) => x.id === id);
    if (op === 'save') {
      const text = String(a.text || '').trim().slice(0, 20000); if (!text) throw err('EMPTY', 'ยังไม่มีข้อความ');
      const old = a.id ? one(a.id) : null, r = Object.assign({ id: 'N' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: now, done: '', by: this.c.state.user.display_name || this.c.state.user.username }, old || {}, { text, job: a.job === undefined ? (old ? old.job : '') : a.job, due: /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : '', upd: now });
      Notes.put(m, '_x_notes', NCOL, r); this.done(m); return r;
    }
    if (op === 'done') { const r = one(a.id); if (!r) throw err('NOT_FOUND', 'ไม่พบบันทึกนี้'); r.done = a.done ? now : ''; r.upd = now; Notes.put(m, '_x_notes', NCOL, r); this.done(m); return r; }
    if (op === 'remove') { const r = one(a.id); m.db.run('DELETE FROM _x_notes WHERE id=?', [a.id]); m.dirty = true; this.done(m); return r || true; } // หน้าจอมีปุ่มเลิกทำ ส่งของเดิมกลับมาทาง put
    if (op === 'put') { Notes.put(m, '_x_notes', NCOL, a.note); this.done(m); return true; }
    if (op === 'day') { if (!/^\d{4}-\d{2}-\d{2}$/.test(a.d)) throw err('BAD_DATE', 'วันที่ไม่ถูกต้อง'); if (a.off === null) m.db.run('DELETE FROM _x_days WHERE d=?', [a.d]); else Notes.put(m, '_x_days', DCOL, { d: a.d, n: String(a.n || '').trim().slice(0, 120), off: a.off ? 1 : 0, upd: now }); m.dirty = true; this.done(m); return true; }
    throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + op);
  }
  /** นำบันทึกจากเครื่องเดิมเข้ามา: รายการเดียวกันใช้ฉบับที่แก้ล่าสุด */
  async merge(x) {
    const m = await this.db(), by = {}; let n = 0; Notes.rows(m, '_x_notes', NCOL).forEach((r) => { by[r.id] = r.upd; });
    (x.notes || []).forEach((r) => { if (r && typeof r.id === 'string' && !(by[r.id] >= r.upd)) { Notes.put(m, '_x_notes', NCOL, r); n++; } });
    const db = {}; Notes.rows(m, '_x_days', DCOL).forEach((r) => { db[r.d] = r.upd; }); (x.days || []).forEach((r) => { if (r && /^\d{4}-\d{2}-\d{2}$/.test(r.d) && !(db[r.d] >= r.upd)) Notes.put(m, '_x_days', DCOL, r); });
    this.done(m); return n;
  }
}

/** เวลาที่บัญชีวัสดุและทะเบียนครุภัณฑ์เปลี่ยนล่าสุด ('' = ยังไม่มีข้อมูล) */
function stockStamp(m) { return require('./local/remote-link').STOCK_TABLES.reduce((a, t) => m.rows(t).reduce((b, r) => ['created_at', 'updated_at', 'void_at', 'at'].reduce((c, k) => (String(r[k] || '') > c ? String(r[k]) : c), b), a), ''); }
const SET = 'สำเนาโปรแกรมพัสดุ', DATA = 'ข้อมูลเฉพาะเครื่อง.json', DOCS = 'เอกสาร', DBS = 'ฐานข้อมูล', KEEP = ['quickPins', 'docPrefs', 'stuckDays', 'sideShut'];
class Pack {
  constructor(client, notes) { this.c = client; this.notes = notes; }
  /** คัดลอกโฟลเดอร์ทั้งต้นไม้ เฉพาะไฟล์ที่ยังไม่มีหรือเปลี่ยนไป · newer = ไม่ทับไฟล์ปลายทางที่ใหม่กว่า */
  async tree(from, to, st, newer) {
    await P.mkdir(to, { recursive: true });
    for (const e of await ls(from)) {
      const a = path.join(from, e.name), b = path.join(to, e.name); if (e.name.startsWith('~$') || /\.tmp$/i.test(e.name) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) { await this.tree(a, b, st, newer); continue; } if (!e.isFile()) continue;
      let s, t; try { s = await P.stat(a); t = await P.stat(b).catch(() => null); } catch (x) { continue; }
      st.all++; if (t && ((t.size === s.size && Math.abs(t.mtimeMs - s.mtimeMs) < 3000) || (newer && t.mtimeMs > s.mtimeMs))) continue; // แฟลชไดรฟ์แบบ FAT จำเวลาหยาบ 2 วินาที
      try { await P.copyFile(a, b); await P.utimes(b, s.atime, s.mtime).catch(() => {}); st.n++; st.size += s.size; st.step(st.n); } catch (x) { if (/ENOSPC/.test(x.code)) throw err('FULL', 'พื้นที่ในไดรฟ์ปลายทางไม่พอ คัดลอกไปแล้ว ' + st.n + ' ไฟล์'); st.bad.push(e.name); }
    }
  }
  out(dest) { return this.c.act.run('pack', 'ทำสำเนาลงไดรฟ์อื่น', (a) => this._out(dest, a), { long: true, done: (r) => 'คัดลอก ' + r.copied + ' ไฟล์' }); }
  async _out(dest, act) {
    const root = path.resolve(this.c.docs.root()), to = path.basename(dest) === SET ? dest : path.join(dest, SET), inside = (a, b) => (b + path.sep).toLowerCase().startsWith((a + path.sep).toLowerCase());
    if (inside(root, path.resolve(to)) || inside(path.resolve(to), root) || inside(path.resolve(this.c.dataDir), path.resolve(to))) throw err('SAME', 'เลือกที่เก็บที่อยู่นอกโฟลเดอร์เอกสารและโฟลเดอร์ข้อมูลของโปรแกรม');
    const st = { all: 0, n: 0, size: 0, bad: [], step: (n) => { if (n % 20 === 0) act.step(n + ' ไฟล์'); } }; await P.mkdir(to, { recursive: true }).catch((e) => { throw fileErr(e, 'เขียนลงที่นี่'); });
    if (fs.existsSync(root)) await this.tree(root, path.join(to, DOCS), st);
    // ฐานข้อมูล: เขียนชุดใหม่ให้เสร็จก่อนแล้วจึงแทนชุดเดิม
    const m = await this.c.ensureMain(), packed = stockStamp(m); if (m.dirty) m.save(); if (this.c.store && this.c.store.save) this.c.store.save();
    const tmp = path.join(to, DBS + '.ใหม่'), db = path.join(to, DBS), old = path.join(to, DBS + '.เดิม'); await P.rm(tmp, { recursive: true, force: true }); await P.mkdir(tmp, { recursive: true });
    for (const f of this.c.backups.files().filter((x) => x && fs.existsSync(x))) await P.copyFile(f, path.join(tmp, path.basename(f)));
    await P.rm(old, { recursive: true, force: true }); if (fs.existsSync(db)) await P.rename(db, old); await P.rename(tmp, db); await P.rm(old, { recursive: true, force: true });
    const x = await this.notes.all(), S = {}, tok = (s) => s.split(pathToFileURL(root).href).join('{url}').split(JSON.stringify(root).slice(1, -1)).join('{dir}'), dl = (this.c.store && this.c.store.get('docs_local', {})) || {}; KEEP.forEach((k) => { if (this.c.settings[k] !== undefined) S[k] = this.c.settings[k]; });
    await P.writeFile(path.join(to, DATA + '.tmp'), JSON.stringify({ v: 1, at: new Date().toISOString(), device: this.c.settings.deviceName, notes: x.notes, days: x.days, settings: S, sep: path.sep, docs: JSON.parse(tok(JSON.stringify(dl))) }, null, 1)); await P.rename(path.join(to, DATA + '.tmp'), path.join(to, DATA));
    if (packed !== m.meta('stock_packed', '')) { m.setMeta('stock_packed', packed); m.save(); }
    const last = { at: new Date().toISOString(), to, files: st.all }; await this.c.saveSettings({ packLast: last }); return Object.assign({ copied: st.n, size: st.size, bad: st.bad.slice(0, 5) }, last);
  }
  /** ทำสำเนาวันละครั้งเมื่อไดรฟ์เดิมเสียบอยู่ (เปิดใช้ในหน้าตั้งค่า ปกติปิด) · คืนข้อความเมื่อทำ '' เมื่อยังไม่ถึงเวลาหรือไม่พบไดรฟ์ */
  async auto(now) {
    const s = this.c.settings, l = s.packLast, day = (d) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    if (!s.packAuto || !l || !l.to || this.busy || this.c.state.screen !== 'main' || day(new Date(l.at)) === day(now || new Date())) return '';
    if (path.basename(l.to) !== SET || !fs.existsSync(path.join(l.to, DATA))) return ''; // ไม่ใช่ไดรฟ์ที่เคยเก็บ (อักษรไดรฟ์อาจเป็นของไดรฟ์อื่น)
    this.busy = true; try { const r = await this.out(l.to); return 'ทำสำเนาประจำวันลงไดรฟ์แล้ว คัดลอก ' + r.copied + ' ไฟล์'; } finally { this.busy = false; }
  }
  /** บัญชีวัสดุและทะเบียนครุภัณฑ์ (เว็บยังไม่มีที่เก็บ จึงมากับสำเนานี้ทางเดียว): นำเข้าเมื่อเครื่องนี้ยังไม่มี หรือของในสำเนาใหม่กว่า · คืน 'in' 'same' 'older' หรือ '' */
  async stock(file) {
    if (!fs.existsSync(file) || !this.c.isLocal()) return '';
    const { STOCK_TABLES } = require('./local/remote-link'), { MainDb } = require('./maindb'), os = require('os');
    const tmp = await P.mkdtemp(path.join(os.tmpdir(), 'pack-')); let s = null; // เปิดจากฉบับชั่วคราว ไม่เขียนลงแฟลชไดรฟ์
    try {
      await P.copyFile(file, path.join(tmp, 'main.sqlite')); s = await MainDb.open(tmp); const have = s.tables().filter((t) => STOCK_TABLES.includes(t.name)), m = await this.c.ensureMain();
      const a = stockStamp(s), b = stockStamp(m); if (!have.length || !a) return ''; if (a === b) return 'same'; if (a < b) return 'older';
      if (b) await this.c._backupNow('stock');
      const w = {}; have.forEach((t) => { w[t.name] = { cols: t.cols, rows: s.rows(t.name) }; }); m.writeTables(w); m.markPush(have.map((t) => t.name)); m.save(); if (this.c.local) { this.c.local.reload(have.map((t) => t.name)); this.c.local.bump(); } this.c.backupAfterSave('stock'); return 'in';
    } finally { if (s) s.db.close(); await P.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  }
  into(src) { return this.c.act.run('pack', 'นำสำเนาเข้าเครื่องนี้', (a) => this._into(src, a), { long: true, done: (r) => 'เอกสาร ' + r.copied + ' ไฟล์ บันทึก ' + r.notes + ' รายการ' }); }
  async _into(src, act) {
    const at = [src, path.join(src, SET)].find((d) => fs.existsSync(path.join(d, DATA))); if (!at) throw err('NO_SET', 'ไม่พบสำเนาของโปรแกรมในที่นี้ เลือกโฟลเดอร์ "' + SET + '" หรือไดรฟ์ที่มีโฟลเดอร์นี้');
    let x; try { x = JSON.parse(await P.readFile(path.join(at, DATA), 'utf8')); } catch (e) { throw err('BAD_SET', 'อ่านสำเนานี้ไม่ได้ ไฟล์อาจเสียหาย ทำสำเนาใหม่จากเครื่องเดิม'); }
    const root = path.resolve(this.c.docs.root()), st = { all: 0, n: 0, size: 0, bad: [], step: (n) => { if (n % 20 === 0) act.step(n + ' ไฟล์'); } };
    if (fs.existsSync(path.join(at, DOCS))) await this.tree(path.join(at, DOCS), root, st, true);
    const notes = await this.notes.merge(x), S = {}; KEEP.forEach((k) => { if (x.settings && x.settings[k] !== undefined && this.c.settings[k] === undefined) S[k] = x.settings[k]; }); if (Object.keys(S).length) await this.c.saveSettings(S);
    if (this.c.store && x.docs) { // รายชื่อเอกสารของแต่ละงาน ชี้มาที่โฟลเดอร์ของเครื่องนี้
      const fix = JSON.parse(JSON.stringify(x.docs).split('{url}').join(pathToFileURL(root).href).split('{dir}').join(JSON.stringify(root).slice(1, -1))), cur = this.c.store.get('docs_local', {}) || {};
      if (x.sep === path.sep) { Object.keys(fix).forEach((k) => { if (!cur[k] && fix[k] && fix[k]._folder && fs.existsSync(fix[k]._folder)) cur[k] = fix[k]; }); this.c.store.set('docs_local', cur); this.c.store.save(); }
    }
    const stock = await this.stock(path.join(at, DBS, 'main.sqlite'));
    return { copied: st.n, notes, stock, bad: st.bad.slice(0, 5), from: x.device || '', at: x.at || '' };
  }
}

/** ข้อมูลดิบของรายงานและปฏิทิน: หนึ่งแถวต่องาน และยอดแยกหมวดของพัสดุ */
function reportData(client) {
  if (!client.store) throw err('NO_STORE', 'ยังไม่ได้เข้าสู่ระบบ');
  const ref = client.store.get('ref', {}) || {}, vend = {}, cat = {}, item = {}, d10 = (v) => String(v || '').substring(0, 10), num = (v) => Number(String(v === null || v === undefined ? '' : v).replace(/,/g, '')) || 0;
  (ref.vendors || []).forEach((v) => { vend[v.vendor_id] = v.vendor_name + (v.branch ? ' สาขา ' + v.branch : ''); }); (ref.categories || []).forEach((c) => { cat[c.cat_code] = c.cat_name; }); (ref.items || []).forEach((i) => { item[i.item_code] = i.cat_code; });
  const add = (s, n) => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m || !(n > 0)) return ''; const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3] + n)); return d.toISOString().slice(0, 10); };
  return client.store.allProcs().map((b) => {
    const p = b.proc, cats = {}; (b.items || []).forEach((i) => { const c = cat[item[i.item_code]] || 'ไม่ได้ระบุหมวด', a = num(i.amount) || num(i.qty) * num(i.unit_price); cats[c] = Math.round(((cats[c] || 0) + a) * 100) / 100; });
    return { id: p.proc_id, no: p.proc_no ? p.proc_no + '/' + p.fiscal_year : '', fy: String(p.fiscal_year || p.budget_year || ''), st: p.status, n: p.subject || '', amt: num(p.total_amount) || Object.values(cats).reduce((s, x) => s + x, 0), vid: p.vendor_id || '', v: vend[p.vendor_id] || '', pid: p.project_id || '', a: p.activity_name || '', pj: p.project_name || '', dept: p.dept || p.responsible_unit || '', cats,
      d: { tor: d10(p.tor_memo_date), req: d10(p.request_date), po: d10(p.po_date), due: p.po_date && p.delivery_days ? add(d10(p.po_date), num(p.delivery_days)) : '', ins: d10(p.inspection_date), iss: d10(p.issue_date), at: d10(p.created_at) } };
  });
}
module.exports = { stockStamp, Attach, Notes, Pack, reportData, SET };
