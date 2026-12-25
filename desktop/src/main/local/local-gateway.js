'use strict';
/**
 * local-gateway.js — "ประตูในเครื่อง": ตอบคำสั่งชุดเดียวกับลิงก์ประตูของเว็บ (call(action, params) → {data, serverTime})
 * แต่ทำทั้งหมดกับฐานหลักของเครื่อง ไม่ต้องใช้เน็ต: ล็อกอิน เปลี่ยนรหัส รหัสกู้คืน บันทึก ยืนยันขั้น ออกเลข ยกเลิก ประวัติ
 * ผู้ขาย หน่วยงาน ฐานยี่ห้อ ของที่เจ้าของโครงการต้องการ และนำเข้ากิจกรรมจาก Excel
 * คำสั่งที่ต้องใช้ Google จริง (แม่แบบเอกสาร ส่งเอกสารขึ้น Drive ดึง Google Sheet ของแผนงาน) ส่งต่อให้ remote เมื่อมีเน็ต
 */
const crypto = require('crypto');
const { GatewayError } = require('../gateway');
const { GasHost, thStamp } = require('./gas-host');
const { PlanSync } = require('./plan-sync');
const { DbAdmin } = require('../dbadmin');
const accounts = require('./accounts');

const ITER = 2000;           // เท่ากับเว็บ (AUTH.ITER) เพื่อให้รหัสเดียวกันใช้ได้ทั้งสองที่
const MIN_PW = 8;
const MAX_FAIL = 5;
const LOCK_MIN = 15;
const SESSION_DAYS = 3650;   // เครื่องเดียว ไม่ต้องหมดอายุเร็ว (ออกจากระบบเองหรือผู้ดูแลสั่ง)
const ROLES = ['admin', 'officer', 'head', 'finance', 'viewer'];
const STAFF = ['admin', 'officer', 'head', 'finance'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** คำสั่ง stock: ชื่อ → [ฟังก์ชัน, เขียนข้อมูลหรือไม่] */
const STOCK_OPS = { all: ['apiStockAll'], card: ['apiStockCard'], cards: ['apiStockCards'], docs: ['apiStockDocs'], doc: ['apiStockDoc'], job: ['apiStockJob'], opening_get: ['apiStockOpeningGet'], file: ['apiStockFile'], assets: ['apiAssetAll'], asset: ['apiAssetGet'], people: ['apiStockPeople'], person: ['apiStockPersonCard'], history_check: ['apiStockHistory'],
  start: ['apiStockStart', 1], opening: ['apiStockOpening', 1], post_job: ['apiStockPostJob', 1], receive: ['apiStockReceive', 1], issue: ['apiStockIssue', 1], adjust: ['apiStockAdjust', 1], void: ['apiStockVoid', 1], item: ['apiStockItemSave', 1],
  asset_add: ['apiAssetAdd', 1], asset_edit: ['apiAssetEdit', 1], asset_move: ['apiAssetMove', 1], asset_status: ['apiAssetStatus', 1], asset_kind: ['apiAssetKindSave', 1], asset_import: ['apiAssetImport', 1],
  history: ['apiStockHistory', 1], history_undo: ['apiStockHistoryUndo', 1], price_check: ['apiItemOldPrices'], price_import: ['apiItemOldPrices', 1], price_undo: ['apiItemOldPricesUndo', 1] };

const pbkdf2 = (pw, saltB64, iter) => crypto.pbkdf2Sync(Buffer.from(String(pw), 'utf8'), Buffer.from(String(saltB64 || ''), 'base64'), Number(iter) || ITER, 32, 'sha256').toString('base64');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64');
const truthy = (v) => v === true || String(v).toUpperCase() === 'TRUE';
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const err = (code, msg) => new GatewayError(code, msg);
const roles = (s) => String(s || '').split(',').map((x) => x.trim()).filter((x) => ROLES.indexOf(x) >= 0);
const pub = (r) => ({ username: r.username, display_name: r.display_name, person_id: r.person_id || '', roles: roles(r.roles), must_change: truthy(r.must_change) });
const stampMs = (s) => { const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/); return m ? Date.parse(m[1] + 'T' + m[2] + '+07:00') : 0; };

/** รหัสกู้คืน 16 ตัว แบ่งกลุ่มละ 4 (ไม่มีตัวที่สับสนง่าย) */
function newCode() {
  const b = crypto.randomBytes(16);
  let s = '';
  for (let i = 0; i < 16; i++) s += CODE_CHARS[b[i] % CODE_CHARS.length];
  return s.match(/.{4}/g).join('-');
}
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

class LocalGateway {
  /** opt: { main: MainDb, now?: ()=>ms, remote?: { call(action, params) }, onWrite?(names) } */
  constructor(opt) {
    this.main = opt.main;
    this.now = opt.now || (() => Date.now());
    this.remote = opt.remote || null;
    this.onWrite = opt.onWrite || (() => {});
    this.backup = opt.backup || (() => '');
    this.url = 'local:';
    this.token = '';
    const src = this.main.meta('source', {}) || {};
    const m = this.main;
    this.host = new GasHost({
      load: (n) => (m.hasTable(n) ? { cols: m.tables().find((t) => t.name === n).cols, rows: m.rows(n) } : null),
      now: () => this.now(),
      env: src.env || 'test',
      props: { get: (k) => { const p = m.meta('props', {}) || {}; return p[k] === undefined ? null : p[k]; }, set: (k, v) => { const p = m.meta('props', {}) || {}; p[k] = String(v); m.setMeta('props', p); } }
    });
  }

  stamp() { return thStamp(this.now()); }
  get planSync() { return this._plan || (this._plan = new PlanSync(this)); }

  // ---------------- บันทึกลงไฟล์ ----------------
  /** เขียนตารางที่เปลี่ยนลงฐานหลัก + จดว่าต้องส่งขึ้นเว็บ (ทุกคำสั่งที่แก้ข้อมูลผ่านตรงนี้) */
  _commit() {
    const names = Array.from(this.host.changed);
    this.host.changed.clear();
    if (!names.length) return [];
    const out = {};
    names.forEach((n) => { const t = this.host.table(n); out[n] = { cols: t.headers, rows: t.rows }; });
    this.main.writeTables(out);
    this.main.markPush(names, this.host.touchedItems);
    this.host.touchedItems.clear();
    this.main.save();
    try { this.onWrite(names); } catch (e) { /* แจ้งเตือนเท่านั้น */ }
    return names;
  }
  /** คำสั่งล้ม: ทิ้งสิ่งที่แก้ไปครึ่งทางในหน่วยความจำ โหลดตารางเดิมจากไฟล์ */
  _rollback() { const names = Array.from(this.host.changed); this.host.changed.clear(); this.host.touchedItems.clear(); this.host.forget(names); }

  _write(fn) {
    try { const r = fn(); this._commit(); return r; } catch (e) { this._rollback(); throw e; }
  }

  /** ตารางในไฟล์เปลี่ยนจากภายนอก (รับข้อมูลจากเว็บ) → อ่านใหม่ */
  reload(names) { this.host.forget(names); }

  // ---------------- บัญชี ----------------
  _users() { return this.host.table('AppUsers'); }
  _userRow(u) { return this._users().rows.find((r) => r.username === u) || null; }
  _sessions() { return this.main.meta('sessions', {}) || {}; }
  _saveSessions(s) { this.main.setMeta('sessions', s); this.main.save(); }

  _auth(token) {
    if (!token) throw err('NO_TOKEN', 'ต้องเข้าสู่ระบบก่อน');
    const s = this._sessions()[sha(token)];
    if (!s) throw err('BAD_TOKEN', 'สิทธิ์เข้าใช้งานไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่');
    if (s.expires && s.expires <= this.now()) throw err('EXPIRED', 'สิทธิ์เข้าใช้งานหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    const row = this._userRow(s.username);
    if (!row || !truthy(row.active === '' ? 'TRUE' : row.active)) throw err('DISABLED', 'บัญชีนี้ถูกปิดใช้งาน');
    if (!roles(row.roles).length) throw err('DISABLED', 'บัญชีนี้ยังไม่มีบทบาท');
    this.host.setUser(row);
    return { row, session: s };
  }

  login(username, password, device) {
    const u = accounts.norm(username);
    const bad = (x) => err('BAD_LOGIN', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' + (x || ''));
    const row = this._userRow(u);
    if (!row || !truthy(row.active === '' ? 'TRUE' : row.active)) { pbkdf2(password, 'AAAA', ITER); throw bad(); }
    const now = this.now(), always = accounts.isAlways(row);
    if (always) this._waitCheck(u, now);
    else if (row.locked_until && stampMs(row.locked_until) > now) throw err('LOCKED', 'บัญชีถูกล็อกชั่วคราวถึง ' + String(row.locked_until).substring(11, 16) + ' น. เพราะกรอกรหัสผ่านผิดหลายครั้ง');
    if (!row.pw_hash || !safeEq(pbkdf2(password, row.pw_salt, row.pw_iter), row.pw_hash)) {
      const f = Number(row.failed_count || 0) + 1;
      if (always) { this._waitAdd(u, now); throw bad(); }
      if (f >= MAX_FAIL) {
        this._write(() => this.host.update('AppUsers', row._row, { failed_count: 0, locked_until: thStamp(now + LOCK_MIN * 60000) }));
        throw err('LOCKED', 'กรอกรหัสผ่านผิด ' + MAX_FAIL + ' ครั้ง บัญชีถูกล็อก ' + LOCK_MIN + ' นาที (หรือใช้รหัสกู้คืนที่ "ลืมรหัสผ่าน")');
      }
      this._write(() => this.host.update('AppUsers', row._row, { failed_count: f }));
      throw bad(' (เหลืออีก ' + (MAX_FAIL - f) + ' ครั้งก่อนถูกล็อก)');
    }
    if (always) this._waitClear(u);
    this._write(() => this.host.update('AppUsers', row._row, { failed_count: 0, locked_until: '', last_login: this.stamp() }));
    return this._newSession(row, device);
  }

  // บัญชีที่เข้าได้เสมอ: ผิดหลายครั้งให้รอ ไม่ล็อก (ผิดครั้งที่ 5 รอ 5 วินาที แล้วเพิ่มเท่าตัว สูงสุด 60 วินาที เหมือนเว็บ)
  _waits() { return this.main.meta('always_wait', {}) || {}; }
  _waitCheck(u, now) { const w = this._waits()[u], left = w ? Math.ceil((w.until - now) / 1000) : 0; if (left > 0 && left <= 60) throw Object.assign(err('WAIT', 'กรอกรหัสผ่านผิดหลายครั้ง รออีก ' + left + ' วินาที แล้วลองใหม่'), { wait: left }); }
  _waitAdd(u, now) { const a = this._waits(), n = ((a[u] || {}).n || 0) + 1; a[u] = { n, until: n >= MAX_FAIL ? now + Math.min(60, 5 * Math.pow(2, n - MAX_FAIL)) * 1000 : 0 }; this.main.setMeta('always_wait', a); this.main.save(); }
  _waitClear(u) { const a = this._waits(); if (a[u]) { delete a[u]; this.main.setMeta('always_wait', a); } }

  /** เครื่องนี้ตรวจรหัสผ่านของบัญชีนี้เองได้ไหม */
  known(username) { const r = this._userRow(accounts.norm(username)); return !!(r && r.pw_hash); }
  /** สร้างบัญชีจากหน้าเข้าสู่ระบบ: ได้สิทธิ์เจ้าหน้าที่พัสดุเท่านั้น ส่งขึ้นเว็บเมื่อมีอินเทอร์เน็ต */
  userAdd(o) {
    const u = accounts.norm(o.username), n = String(o.display_name || '').replace(/\s+/g, ' ').trim();
    if (!accounts.NAME_RE.test(u)) throw err('BAD_NAME', 'ชื่อผู้ใช้ใช้ตัวอักษรภาษาอังกฤษ ตัวเลข จุด ขีด หรือขีดล่าง 3 ถึง 32 ตัว และขึ้นต้นด้วยตัวอักษรหรือตัวเลข');
    if (!n) throw err('EMPTY', 'ยังไม่ได้ระบุชื่อและนามสกุล'); if (n.length > 100) throw err('LONG', 'ชื่อยาวเกิน 100 ตัวอักษร');
    if (this._userRow(u)) throw err('TAKEN', 'มีบัญชีชื่อผู้ใช้ ' + u + ' อยู่แล้ว กรุณาใช้ชื่ออื่น');
    this._checkPw(o.password); if (String(o.password).toLowerCase() === u) throw err('WEAK_PASSWORD', 'รหัสผ่านต้องไม่เหมือนชื่อผู้ใช้');
    const at = this.stamp();
    this._write(() => {
      this.host.append('AppUsers', [{ username: u, display_name: n, roles: 'officer', active: 'TRUE', must_change: 'FALSE', failed_count: 0, created_by: 'หน้าเข้าสู่ระบบ', created_at: at, updated_at: at, origin_id: crypto.randomBytes(8).toString('hex'), origin_device: this.main.meta('device_id', '') }]);
      this._setPassword(this._userRow(u), o.password); const w = this.main.meta('acc_wait', {}) || {}; w[u] = { at }; this.main.setMeta('acc_wait', w);
    });
    return { username: u };
  }
  /** ชื่อผู้ใช้ซ้ำกับคนอื่นบนเว็บ: เจ้าของบัญชีเลือกชื่อใหม่ */
  userRename(from, to) {
    const u = accounts.norm(to), row = this._userRow(from); if (!row) throw err('NOT_FOUND', 'ไม่พบบัญชี ' + from);
    if (!accounts.NAME_RE.test(u)) throw err('BAD_NAME', 'ชื่อผู้ใช้ใช้ตัวอักษรภาษาอังกฤษ ตัวเลข จุด ขีด หรือขีดล่าง 3 ถึง 32 ตัว'); if (this._userRow(u)) throw err('TAKEN', 'มีบัญชีชื่อผู้ใช้ ' + u + ' อยู่แล้ว กรุณาใช้ชื่ออื่น');
    this._write(() => {
      this.host.update('AppUsers', row._row, { username: u }); const ss = this._sessions(); Object.keys(ss).forEach((k) => { if (ss[k].username === from) ss[k].username = u; }); this.main.setMeta('sessions', ss);
      ['acc_wait', 'recovery', 'name_wait'].forEach((k) => { const m = this.main.meta(k, {}) || {}; if (k === 'acc_wait') m[from] = { at: this.stamp() }; if (m[from]) { m[u] = m[from]; delete m[from]; this.main.setMeta(k, m); } });
    });
    return { username: u };
  }

  _newSession(row, device) {
    const token = crypto.randomBytes(32).toString('hex');
    const sid = 'L' + this.stamp().replace(/\D/g, '').slice(2) + crypto.randomBytes(2).toString('hex');
    const all = this._sessions();
    Object.keys(all).forEach((k) => { if (all[k].expires && all[k].expires <= this.now()) delete all[k]; });
    all[sha(token)] = { session_id: sid, username: row.username, device: String(device || '').substring(0, 60), started: this.stamp(), expires: this.now() + SESSION_DAYS * 86400e3 };
    this._saveSessions(all);
    this.token = token;
    return { token, session_id: sid, user: pub(row), must_change: truthy(row.must_change), others: [], warning: '', need_recovery: !this.hasRecovery(row.username) };
  }

  /** หลังย้ายข้อมูลลงเครื่อง: ผู้ที่ล็อกอินกับเว็บอยู่แล้ว ใช้ต่อได้เลยไม่ต้องพิมพ์รหัสอีก */
  sessionFor(username, device) {
    const row = this._userRow(String(username || '').toLowerCase());
    if (!row) throw err('BAD_LOGIN', 'ไม่พบบัญชี ' + username + ' ในข้อมูลที่ย้ายมา');
    return this._newSession(row, device);
  }

  _setPassword(row, pw, extra) {
    const salt = crypto.randomBytes(32).toString('base64');
    this.host.update('AppUsers', row._row, Object.assign({ pw_salt: salt, pw_iter: ITER, pw_hash: pbkdf2(pw, salt, ITER), failed_count: 0, locked_until: '', updated_at: this.stamp(), pw_at: this.stamp() }, extra || {}));
  }
  _checkPw(pw) {
    pw = String(pw || '');
    if (pw.length < MIN_PW) throw err('WEAK_PASSWORD', 'รหัสผ่านต้องยาวอย่างน้อย ' + MIN_PW + ' ตัว');
    if (pw.length > 128) throw err('WEAK_PASSWORD', 'รหัสผ่านยาวเกินไป');
    return pw;
  }

  changePassword(oldPw, newPw) {
    const { row } = this._auth(this.token);
    this._checkPw(newPw);
    if (String(newPw) === String(oldPw)) throw err('WEAK_PASSWORD', 'รหัสใหม่ต้องไม่ซ้ำรหัสเดิม');
    if (!safeEq(pbkdf2(oldPw, row.pw_salt, row.pw_iter), row.pw_hash)) throw err('BAD_LOGIN', 'รหัสผ่านเดิมไม่ถูกต้อง');
    if (truthy(row.must_change)) { const m = this.main.meta('temp_used', {}) || {}; m[row.username] = sha(row.username + ':' + oldPw); this.main.setMeta('temp_used', m); } // รหัสชั่วคราวใช้ได้ครั้งเดียว
    this._write(() => this._setPassword(row, newPw, { must_change: 'FALSE' }));
    return { changed: true };
  }

  /** รหัสชั่วคราวที่เว็บยืนยันแล้ว (ผู้ดูแลกดรีเซ็ต): ตั้งให้บัญชีในเครื่อง ปลดล็อก และบังคับตั้งรหัสใหม่ · เรียกจาก client._webReset เท่านั้น */
  webReset(username, pw) {
    const row = this._userRow(accounts.norm(username));
    if (!row || !truthy(row.active === '' ? 'TRUE' : row.active) || (this.main.meta('temp_used', {}) || {})[row.username] === sha(row.username + ':' + pw)) return { ok: false };
    this._write(() => this._setPassword(row, pw, { must_change: 'TRUE' })); return { ok: true };
  }

  /** ชื่อที่แสดง: จำชื่อบนเว็บก่อนแก้ไว้ (name_wait) เพื่อไม่ให้รอบดึงข้อมูลเขียนทับจนกว่าเว็บจะรับชื่อใหม่ */
  setName(name) {
    const { row } = this._auth(this.token), n = String(name || '').replace(/\s+/g, ' ').trim();
    if (!n) throw err('EMPTY', 'ยังไม่ได้ระบุชื่อ'); if (n.length > 100) throw err('LONG', 'ชื่อยาวเกิน 100 ตัวอักษร');
    if (n !== String(row.display_name || '')) {
      const w = this.main.meta('name_wait', {}) || {}; if (!w[row.username]) w[row.username] = { was: String(row.display_name || '') }; this.main.setMeta('name_wait', w);
      this._write(() => this.host.update('AppUsers', row._row, { display_name: n, updated_at: this.stamp() }));
    }
    return { display_name: n };
  }

  hasRecovery(username) { return !!(this.main.meta('recovery', {}) || {})[username]; }

  /** ออกรหัสกู้คืนใหม่ให้ผู้ที่ล็อกอินอยู่ (แสดงครั้งเดียว เก็บแต่ค่าแฮช) */
  recoveryNew() {
    const { row } = this._auth(this.token);
    const code = newCode(), salt = crypto.randomBytes(16).toString('base64');
    const all = this.main.meta('recovery', {}) || {};
    all[row.username] = { hash: pbkdf2(normCode(code), salt, ITER), salt, iter: ITER, at: this.stamp() };
    this.main.setMeta('recovery', all); this.main.save();
    return { code, at: all[row.username].at };
  }

  /** ลืมรหัสผ่าน: ชื่อผู้ใช้ + รหัสกู้คืน → ตั้งรหัสใหม่ (รหัสกู้คืนใช้ได้ครั้งเดียว แล้วออกใหม่ให้ทันที) */
  recover(username, code, newPw) {
    const u = accounts.norm(username);
    const row = this._userRow(u);
    const rec = (this.main.meta('recovery', {}) || {})[u];
    const ok = row && rec && safeEq(pbkdf2(normCode(code), rec.salt, rec.iter), rec.hash);
    if (!ok) { pbkdf2('x', 'AAAA', ITER); throw err('BAD_LOGIN', 'ชื่อผู้ใช้หรือรหัสกู้คืนไม่ถูกต้อง'); }
    if (!truthy(row.active === '' ? 'TRUE' : row.active)) throw err('DISABLED', 'บัญชีนี้ถูกปิดใช้งาน');
    this._checkPw(newPw);
    this._write(() => this._setPassword(row, newPw, { must_change: 'FALSE' }));
    const all = this.main.meta('recovery', {}) || {}; delete all[u]; this.main.setMeta('recovery', all);
    const s = this._newSession(this._userRow(u), 'ลืมรหัสผ่าน');
    const nc = this.recoveryNew();
    return Object.assign(s, { recovery_code: nc.code, need_recovery: false });
  }

  logout() {
    const all = this._sessions(); delete all[sha(this.token)]; this._saveSessions(all);
    this.token = '';
    return { logged_out: true };
  }

  // ---------------- คำสั่งแบบประตู ----------------
  async call(action, params) {
    const p = params || {};
    const t0 = Date.now();
    const data = await this._dispatch(action, p);
    return { data, serverTime: this.stamp(), ms: Date.now() - t0, apiVersion: 'local' };
  }

  async _dispatch(action, p) {
    if (action === 'login') return this.login(p.username, p.password, p.device);
    if (action === 'web_reset') return this.webReset(p.username, p.password);
    if (action === 'recover') return this.recover(p.username, p.code, p.new_password);
    const tok = p.token !== undefined ? p.token : this.token;
    const { row, session } = this._auth(tok);
    const h = this.host;
    const unwrap = (r) => h.ctx.gwUnwrap_(r);
    const run = (name, args) => {
      try { return unwrap(h.api(name, args)); } catch (e) { throw e instanceof GatewayError ? e : err(e.gwCode || 'FAILED', e.message); }
    };
    const write = (name, args) => this._write(() => run(name, args));
    switch (action) {
      case 'ping': return { valid: true, pong: true, local: true, user: pub(row), session_id: session.session_id, device_name: session.device, others: [], warning: '', version: 'เครื่อง', data_version: h.ctx.getDataVersion_(), env: h.ctx.APP.ENV };
      case 'me': return { user: pub(row), name: h.user.name, positionTitle: h.user.positionTitle, isStaff: h.user.isStaff };
      case 'logout': return this.logout();
      case 'change_password': return this.changePassword(p.old_password, p.new_password);
      case 'recovery_new': return this.recoveryNew();
      case 'set_name': return this.setName(p.name);
      case 'pull': return this.pullData(p.since, p.include || {});
      case 'save': return write('apiProcSave', [p.payload || {}]);
      case 'confirm': return write('apiProcConfirm', [p.payload || {}, p.step]);
      case 'void': return this._write(() => { try { h.ctx.stockGuardVoid_(p.proc_id); } catch (e) { throw err('FAILED', e.message); } return run('apiProcVoid', [p.proc_id, p.reason]); }); // ลงบัญชีพัสดุแล้ว ต้องยกเลิกใบรับ/ใบเบิกก่อน
      case 'log': return run('apiProcLog', [p.proc_id]);
      case 'vendor_save': return write('apiProcSaveVendor', [p.vendor || {}]);
      case 'dept_add': return write('apiProcAddDepartment', [p.dept || {}]);
      case 'brand': {
        const fn = { all: 'apiBrandAll', save: 'apiBrandSave', active: 'apiBrandActive', wish_save: 'apiWishSave', wish_cancel: 'apiWishCancel' }[String(p.op || '')];
        if (!fn) throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง brand "' + p.op + '"');
        return p.op === 'all' ? run(fn, []) : write(fn, (p.args || []).slice(0, 2));
      }
      case 'item': {
        const fn = { all: 'apiItemAll', save: 'apiItemSave', active: 'apiItemActive' }[String(p.op || '')];
        if (!fn) throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง item "' + p.op + '"');
        return p.op === 'all' ? run(fn, []) : write(fn, (p.args || []).slice(0, 2));
      }
      case 'stock': { // บัญชีวัสดุและทะเบียนครุภัณฑ์ (gas/Stock.js)
        const fn = STOCK_OPS[String(p.op || '')], a = (p.args || []).slice(0, 2);
        if (!fn) throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง stock "' + p.op + '"');
        if (p.op === 'history_check') return run(fn[0], [Object.assign({}, a[0], { commit: false })]); // ตรวจอย่างเดียว
        if (p.op === 'price_check' || p.op === 'price_import') a[0] = Object.assign({}, a[0], { commit: p.op === 'price_import' }); // ราคาจากระบบเดิม
        return fn[1] ? write(fn[0], a) : run(fn[0], a);
      }
      case 'plan': return this.plan(String(p.op || ''), (p.args || []).slice(0, 2), run, write, row);
      case 'db': return this.db(String(p.op || ''), (p.args || [])[0] || {}, row);
      case 'doc_assets': case 'upload': return this._remote(action, p);
      default: throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + action);
    }
  }

  /** เครื่องที่ไม่ใช่เครื่องหลัก: อ่านทะเบียนและฐานข้อมูลจากสำเนา ไม่ให้บันทึก */
  async view(action, p, user) {
    const no = () => err('NOT_MAIN_PC', 'เครื่องนี้ดูข้อมูลส่วนนี้ได้อย่างเดียว บันทึกได้ที่เครื่องหลัก'), h = this.host, op = String(p.op || ''), a = (p.args || []).slice(0, 2); if (!user) throw err('NO_TOKEN', 'ต้องเข้าสู่ระบบก่อน');
    h.setUser({ username: user.username, display_name: user.display_name, person_id: user.person_id, roles: (user.roles || []).join(',') });
    try {
      if (action === 'stock') { const fn = STOCK_OPS[op]; if (!fn || (fn[1] && op !== 'history')) throw no(); if (op === 'history') throw no(); const r = h.ctx.gwUnwrap_(h.api(fn[0], op === 'history_check' ? [Object.assign({}, a[0], { commit: false })] : a)); if (r && r.canWrite) r.canWrite = false; return r; }
      if (action === 'item') { if (op !== 'all') throw no(); const r = h.ctx.gwUnwrap_(h.api('apiItemAll', [])); if (r && r.canWrite) r.canWrite = false; return r; }
      if (action === 'brand' && op === 'all') { const r = h.ctx.gwUnwrap_(h.api('apiBrandAll', [])); r.canWrite = false; return r; }
      if (action === 'plan' && op === 'overview') return Object.assign(h.ctx.gwUnwrap_(h.api('apiPlanOverview', [])), { canImport: false, canSet: false, local: true, sync: null, waiting: 0 });
      if (action === 'db') { if (['tables', 'list', 'history', 'xlsx'].indexOf(op) < 0) throw no(); return this.db(op, a[0] || {}, { username: user.username, roles: (user.roles || []).join(',') }); }
      throw no();
    } catch (e) { throw e instanceof GatewayError ? e : err(e.gwCode || 'FAILED', e.message); } finally { this._rollback(); }
  }

  async _remote(action, p) {
    if (!this.remote) throw err('OFFLINE', 'ส่วนนี้ต้องเชื่อมต่ออินเทอร์เน็ต');
    const q = Object.assign({}, p); delete q.token;
    if (action === 'upload') await this.remote.pushNow(); // เว็บต้องมีงานนี้ก่อน จึงรับเอกสารเข้าโฟลเดอร์ของงานได้
    return (await this.remote.call(action, q)).data;
  }

  /** หน้าฐานข้อมูล: ผู้ดูแลระบบเท่านั้น */
  async db(op, a, row) {
    if (roles(row.roles).indexOf('admin') < 0) throw err('FORBIDDEN', 'หน้าฐานข้อมูลใช้ได้เฉพาะผู้ดูแลระบบ');
    const D = this._db || (this._db = new DbAdmin(this)), by = 'app:' + row.username;
    switch (op) {
      case 'tables': return D.tables();
      case 'list': return D.list(a);
      case 'edit': return D.edit(a, by, this.backup);
      case 'history': return D.history();
      case 'undo': return D.undo(a.id, by, this.backup);
      case 'xlsx': return D.xlsx(a);
      default: throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง db "' + op + '"');
    }
  }

  async plan(op, args, run, write, row) {
    const P = this.planSync, can = () => { if (!roles(row.roles).some((r) => ['admin', 'officer', 'head'].indexOf(r) >= 0)) throw err('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์รับข้อมูลจากแผนงาน'); };
    switch (op) {
      case 'overview': return Object.assign(run('apiPlanOverview', []), { sync: P.info() });
      // ดึงเองเป็นรอบ: ดึงเดี๋ยวนี้ · ยืนยัน/ไม่รับค่าที่เปลี่ยน · เปิด/ปิด
      case 'sync': can(); if (!this.remote) throw err('OFFLINE', 'ส่วนนี้ต้องเชื่อมต่ออินเทอร์เน็ต'); return P.pull((a, q) => this.remote.call(a, q));
      case 'decide': can(); return P.decide((args[0] || []).map(String), !!args[1], row.username);
      case 'auto': can(); P.put({ auto: !!args[0], tried: 0 }); return P.info();
      case 'inbox': return run('apiPlanInbox', []);
      case 'file': return run('apiPlanFile', args);
      case 'apply': return write('apiPlanApply', args);
      case 'reject': return write('apiPlanReject', args);
      // อ่าน Google Sheet / ตั้งลิงก์ / ส่งข้อมูลกลับแผนงาน ต้องใช้ Google จริง
      case 'set_sheet': { const r = await this._remote('plan', { op, args }); P.put({ tried: 0, hold: P.st().hold.filter((h) => h.by !== 'sheet'), no: {}, bad: [], at: '', ok: null, error: '' }); if (this.remote.tick) setImmediate(() => this.remote.tick(true).catch(() => {})); return r; }
      case 'sheet': case 'export': return this._remote('plan', { op, args });
      default: throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง plan "' + op + '"');
    }
  }

  /** งานทั้งหมดจากสำเนาในเครื่อง (เครื่องที่ไม่ใช่เครื่องหลัก) */
  jobs() { this.host.setUser({ username: 'view', display_name: '', roles: 'officer' }); try { return this.pullData('', { ref: false }).procs; } finally { this._rollback(); } }
  /** เหมือน gwPull_ ของเว็บ: งานที่แก้หลัง since + ข้อมูลอ้างอิง */
  pullData(since, include) {
    const h = this.host, c = h.ctx;
    const out = { server_time: this.stamp(), data_version: c.getDataVersion_(), meta: c.procMeta_(), procs: [], ref: null };
    if (include.ref !== false) out.ref = c.buildRefSnapshot_(h.user.isStaff ? 'staff' : 'pub');
    if (!h.user.isStaff) return out;
    const s = String(since || '');
    const want = {};
    const procs = h.table('Procurement').rows.filter((p) => !s || String(p.updated_at || '') > s);
    procs.forEach((p) => { want[p.proc_id] = { proc: c.procClean_(p), items: [], specs: [], committees: [], quotes: [] }; });
    [['ProcItem', 'items'], ['ProcSpec', 'specs'], ['ProcCommittee', 'committees'], ['ProcQuote', 'quotes']].forEach(([t, k]) => {
      h.table(t).rows.forEach((r) => { if (want[r.proc_id]) want[r.proc_id][k].push(c.procClean_(r)); });
    });
    out.procs = procs.map((p) => want[p.proc_id]);
    return out;
  }

  // ชื่อเดียวกับ Gateway (ให้โค้ดเดิมใน client.js เรียกได้เหมือนกัน)
  ping() { return this.call('ping'); }
  me() { return this.call('me'); }
  pull(since, withRef) { return this.call('pull', { since: since || '', include: { ref: withRef !== false, cmte_flex: 1 } }); }

  /** ข้อมูลจากเว็บเปลี่ยน (Config/บุคลากร/ผู้ลงนาม …) → ให้หน้าจอดึงข้อมูลอ้างอิงใหม่ */
  bump() { this.host.ctx.bumpDataVersion_(); this.main.save(); }
}

module.exports = { STOCK_OPS, LocalGateway, pbkdf2, newCode, normCode, ITER, STAFF };
