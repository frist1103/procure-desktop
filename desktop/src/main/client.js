'use strict';
/**
 * client.js — สมองของโปรแกรม (ไม่ขึ้นกับ Electron จึงทดสอบด้วย Node ได้)
 * ล็อกอิน/เซสชัน, ดึงข้อมูลลงเครื่อง, ตรวจกับเซิร์ฟเวอร์ทุก ~1 นาที
 * บัตรผ่านเก็บแบบเข้ารหัสด้วยที่เก็บรหัสของ Windows (secretBox ที่ main.js ส่งมา) ไม่เก็บรหัสผ่านเลย
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Gateway, GatewayError } = require('./gateway');
const { Store } = require('./store');
const { ProcApi } = require('./proc-api');
const { Docs } = require('./docs');
const { MainDb } = require('./maindb');
const { Backups } = require('./backups');

const HEARTBEAT_MS = 60 * 1000;
const FULL_PULL_EVERY_MS = 5 * 60 * 1000;
const OVERLAP_SEC = 5; // ดึงทับช่วงเวลาเล็กน้อยกันพลาดงานที่แก้วินาทีเดียวกับตอนดึง (รับซ้ำได้ไม่เสียหาย)

function stampMinus(stamp, sec) {
  const m = String(stamp || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!m) return '';
  const d = new Date(Date.parse(m[1] + 'T' + m[2] + '+07:00') - sec * 1000);
  const t = new Date(d.getTime() + 7 * 3600 * 1000).toISOString(); // แสดงเป็นเวลาไทย
  return t.slice(0, 10) + ' ' + t.slice(11, 19);
}

class Client {
  /** opt: { dataDir, secretBox:{encrypt(str)->str, decrypt(str)->str}, fetch?, allowLocal?, onState? } */
  constructor(opt) {
    this.dataDir = opt.dataDir;
    this.box = opt.secretBox;
    this.fetch = opt.fetch;
    this.allowLocal = !!opt.allowLocal;
    this.onState = opt.onState || (() => {});
    this.gw = null; this.store = null; this.timer = null;
    this.proc = new ProcApi(this);
    this.docs = new Docs(this, { defaultRoot: opt.docRoot || '', pdf: opt.pdf, onJob: opt.onDocJob, appVersion: opt.appVersion, templateWait: opt.templateWait });
    this.state = { pending: 0, outboxErrors: [], screen: 'setup', online: null, lastSync: '', syncing: false, error: '', warning: '', user: null, env: '', serverVersion: '' };
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.main = null;
    // สำรองในเครื่อง: ฐานหลักของเครื่อง + ฐานงานของผู้ใช้ที่ล็อกอินอยู่
    this.backups = new Backups(path.join(this.dataDir, 'backups'), () => [this.mainFile(), this.store && this.store.file], { now: opt.now });
    this._restore = (base, ok) => this.backups.latestGood(base, ok);
    this.settings = Object.assign({ gatewayUrl: '', deviceName: os.hostname(), clearOnLogout: false }, this._readJson('settings.json', {}));
  }

  _readJson(name, dflt) { try { return JSON.parse(fs.readFileSync(path.join(this.dataDir, name), 'utf8')); } catch (e) { return dflt; } }
  _writeJson(name, obj) {
    const f = path.join(this.dataDir, name);
    fs.writeFileSync(f + '.tmp', JSON.stringify(obj, null, 1));
    fs.renameSync(f + '.tmp', f);
  }
  nowStamp() { const t = new Date(Date.now() + 7 * 3600e3).toISOString(); return t.slice(0, 10) + ' ' + t.slice(11, 19); }
  refreshOutboxState() {
    const o = this.store ? this.store.outboxList() : [];
    this._set({ pending: o.filter((x) => x.status === 'pending').length, outboxErrors: o.filter((x) => x.status === 'error').map((x) => ({ proc_id: x.proc_id, kind: x.kind, error: x.error })) });
  }
  /** คำสั่งของหน้างานจัดซื้อ (ProcUI) */
  procCall(name, args) { return this.proc.call(name, args); }
  async discardErrors() { const n = this.proc.discardErrors(); await this.sync({ full: true }); return n; }
  _set(patch) { Object.assign(this.state, patch); this.onState(this.getState()); }
  getState() { return Object.assign({}, this.state, { settings: Object.assign({}, this.settings), count: this.store ? this.store.count() : 0 }); }

  mainFile() { return path.join(this.dataDir, 'main', 'main.sqlite'); }
  /** เปิดฐานหลักของเครื่อง (ครั้งเดียว) — ไฟล์เสียจะเปิดจากสำเนาสำรองล่าสุดแทน */
  async ensureMain() {
    if (this.main) return this.main;
    if (!this._mainOpening) {
      this._mainOpening = MainDb.open(path.join(this.dataDir, 'main'), { restore: this._restore }).then((m) => {
        this.main = m;
        if (m.broken) { m.save(); this._noteRestore('ฐานข้อมูลหลักของเครื่อง', m.restored); }
        return m;
      }).finally(() => { this._mainOpening = null; });
    }
    return this._mainOpening;
  }
  _noteRestore(what, b) {
    const msg = b ? what + 'เสีย — เปิดจากสำเนาสำรองเมื่อ ' + b.at + ' แทน (ไฟล์ที่เสียเก็บไว้ในโฟลเดอร์ข้อมูล)'
      : what + 'เสียและไม่มีสำเนาสำรองที่อ่านได้ — เริ่มไฟล์ใหม่ (ไฟล์ที่เสียเก็บไว้ในโฟลเดอร์ข้อมูล)';
    this.localNote = msg;
    this._set({ warning: this._warn('') });
  }
  /** คำเตือนจากเซิร์ฟเวอร์ + เรื่องไฟล์ในเครื่องที่ต้องแจ้งจนกว่าจะปิดโปรแกรม */
  _warn(w) { return [w, this.localNote].filter(Boolean).join(' · '); }
  async _openStore(username) {
    const st = await Store.open(path.join(this.dataDir, 'db'), this.settings.gatewayUrl, username, { restore: this._restore });
    if (st.broken) { st.dirty = true; st.save(); this._noteRestore('ฐานงานของผู้ใช้นี้', st.restored); }
    return st;
  }
  /** สำรองทันทีหลังบันทึก/ยืนยัน/ยกเลิกงาน (เรียกจาก proc-api) — สำรองไม่ได้ไม่ทำให้การบันทึกล้ม */
  backupAfterSave(reason) {
    try { return this.backups.snapshot(reason || 'save'); } catch (e) { this._set({ warning: 'สำรองข้อมูลในเครื่องไม่ได้: ' + e.message }); return null; }
  }
  isAdmin() { return !!(this.state.user && (this.state.user.roles || []).includes('admin')); }

  /** ข้อมูลส่วน "ข้อมูลในเครื่อง" ของหน้าตั้งค่า */
  async mainInfo() {
    await this.ensureMain();
    const list = this.backups.list();
    return { main: this.main.status(), canMigrate: this.isAdmin() && !!this.store, loggedIn: !!this.store,
      backups: { dir: this.backups.dir, count: list.length, keep: this.backups.keep, last: list[0] || null } };
  }

  /**
   * ย้ายข้อมูลทุกตารางจากเซิร์ฟเวอร์ลงฐานหลักของเครื่อง (ผู้ดูแลเท่านั้น · เซิร์ฟเวอร์ตรวจสิทธิ์ซ้ำ)
   * อ่านอย่างเดียวฝั่งเซิร์ฟเวอร์ · สำรองของเดิมในเครื่องก่อนแทนที่ · เทียบจำนวนแถวทุกตารางหลังรับ
   */
  async migrateAll() {
    if (!this.store) throw new GatewayError('NO_SESSION', 'ล็อกอินก่อน แล้วค่อยย้ายข้อมูล');
    if (!this.isAdmin()) throw new GatewayError('FORBIDDEN', 'ย้ายข้อมูลลงเครื่องได้เฉพาะผู้ดูแลระบบ');
    if (this.proc.pendingIds().size) throw new GatewayError('PENDING', 'ยังมีงานรอส่งขึ้นเซิร์ฟเวอร์ — ต่อเน็ตแล้วกด "ดึงข้อมูล" ให้ส่งหมดก่อน');
    await this.ensureMain();
    const before = this.main.meta('migrated_at', '') ? this.backupAfterSave('before-migrate') : null;
    const r = await this._guard(() => this._gateway().call('export_all'));
    const verify = this.main.importAll(r.data, { username: this.state.user.username, device: this.settings.deviceName });
    this.main.save();
    const backup = this.backupAfterSave('migrate');
    return Object.assign(await this.mainInfo(), { verify, backup, before });
  }

  backupNow() { const n = this.backups.snapshot('manual'); if (!n) throw new GatewayError('NOTHING', 'ยังไม่มีไฟล์ข้อมูลในเครื่องให้สำรอง'); return n; }

  _gateway() {
    if (!this.gw || this.gw.url !== this.settings.gatewayUrl) this.gw = new Gateway({ url: this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal });
    return this.gw;
  }

  /** ตั้งค่าลิงก์ประตู: ลอง ping ก่อนบันทึก (ไม่ต้องล็อกอิน) */
  async saveSettings(s) {
    const next = Object.assign({}, this.settings, s);
    if (s.gatewayUrl !== undefined && s.gatewayUrl !== this.settings.gatewayUrl) {
      const g = new Gateway({ url: next.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal });
      const r = await g.ping();
      if (!r.data || !r.data.pong) throw new GatewayError('BAD_RESPONSE', 'ลิงก์นี้ไม่ใช่ประตูของระบบจัดซื้อ');
      next.env = r.data.env || '';
      this._set({ serverVersion: r.data.version });
      if (this.session()) await this.logout(true); // เปลี่ยนเซิร์ฟเวอร์ = ต้องล็อกอินใหม่
    }
    this.settings = next;
    this._writeJson('settings.json', this.settings);
    this._set({ screen: this.session() ? this.state.screen : 'login' });
    return this.getState();
  }

  session() { return this._readJson('session.json', null); }

  /** เปิดโปรแกรม: ถ้ามีเซสชันเดิม ใช้ต่อเลย (ทำงานกับข้อมูลในเครื่องได้แม้ไม่มีเน็ต) */
  async start() {
    this.ensureMain().catch((e) => this._set({ warning: this._warn('เปิดฐานข้อมูลหลักของเครื่องไม่ได้: ' + e.message) })); // ไม่ให้หน้าจอรอ
    if (!this.settings.gatewayUrl) return this._set({ screen: 'setup' });
    const s = this.session();
    if (!s) return this._set({ screen: 'login' });
    let token = '';
    try { token = this.box.decrypt(s.token); } catch (e) { this._clearSession(); return this._set({ screen: 'login', error: 'อ่านบัตรผ่านในเครื่องไม่ได้ — กรุณาล็อกอินใหม่' }); }
    this._gateway().token = token;
    this.store = await this._openStore(s.username);
    this._set({ user: s.user, screen: s.user && s.user.must_change ? 'must_change' : 'main', lastSync: this.store.get('last_sync', '') });
    this.refreshOutboxState();
    if (this.state.screen === 'main') { await this.sync(); this._startHeartbeat(); }
  }

  async login(username, password) {
    this._set({ error: '', warning: '' });
    const g = this._gateway();
    const r = await g.login(username, password, this.settings.deviceName);
    const d = r.data;
    this._writeJson('session.json', { username: d.user.username, token: this.box.encrypt(d.token), session_id: d.session_id, user: d.user, at: r.serverTime });
    if (this.store) this.store.close();
    this.store = await this._openStore(d.user.username);
    this._set({ user: d.user, warning: this._warn(d.warning), screen: d.must_change ? 'must_change' : 'main' });
    this.refreshOutboxState();
    if (!d.must_change) { await this.sync(); this._startHeartbeat(); }
    return this.getState();
  }

  async changePassword(oldPw, newPw) {
    if (String(newPw || '').length < 8) throw new GatewayError('WEAK_PASSWORD', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
    await this._guard(() => this._gateway().changePassword(oldPw, newPw));
    const s = this.session();
    s.user = Object.assign({}, s.user, { must_change: false });
    this._writeJson('session.json', s);
    this._set({ user: s.user, screen: 'main' });
    await this.sync();
    this._startHeartbeat();
    return this.getState();
  }

  /** เรียกเซิร์ฟเวอร์: ถ้าบัตรผ่านใช้ไม่ได้ → กลับหน้าล็อกอิน (ข้อมูลในเครื่องยังอยู่), ถ้าเน็ตหลุด → ทำเครื่องหมายออฟไลน์ */
  async _guard(fn) {
    try {
      const r = await fn();
      if (this.state.online !== true) this._set({ online: true });
      return r;
    } catch (e) {
      if (e.sessionDead) { this._stopHeartbeat(); this._clearSession(); this._set({ screen: 'login', error: e.message, online: true }); }
      else if (e.code === 'MUST_CHANGE') this._set({ screen: 'must_change' });
      else if (e.offline) this._set({ online: false });
      throw e;
    }
  }

  /** ดึงข้อมูล: ข้อมูลอ้างอิงเมื่อเลขเวอร์ชันเปลี่ยน + งานที่แก้ตั้งแต่ครั้งก่อน */
  async sync(opt) {
    if (!this.store || this.state.syncing) return null;
    opt = opt || {};
    this._set({ syncing: true, error: '' });
    try {
      const ping = await this._guard(() => this._gateway().call('ping'));
      const pd = ping.data || {};
      this._set({ warning: this._warn(pd.warning), serverVersion: pd.version || this.state.serverVersion, user: pd.user || this.state.user });
      await this.proc.flush();
      const haveRef = !!this.store.get('ref_raw', null) && this.store.get('ref_format', 1) === 3; // รุ่นก่อน 0.6.1 ยังไม่ได้เก็บฉบับที่หน้างานจัดซื้อใช้ → ดึงใหม่
      const needRef = opt.full || !haveRef || String(this.store.get('data_version', '')) !== String(pd.data_version);
      // รุ่น 0.8.1 ขึ้นไปรับงานที่กรรมการไม่ใช่ 3 คนได้ครบ → ครั้งแรกหลังอัปเดตดึงทุกงานใหม่ 1 รอบ
      const since = opt.full || !this.store.get('pull_cmte_flex', 0) ? '' : stampMinus(this.store.get('last_server_time', ''), OVERLAP_SEC);
      const r = await this._guard(() => this._gateway().pull(since, needRef));
      const n = this.store.applyPull(r.data, this.proc.pendingIds());
      this.store.set('last_server_time', r.data.server_time || r.serverTime);
      this.store.set('pull_cmte_flex', 1);
      const now = new Date().toISOString();
      this.store.set('last_sync', now);
      this.store.save();
      this.backupAfterSave('sync'); // วันละครั้ง
      this.lastPullMs = Date.now();
      this._set({ lastSync: now, syncing: false });
      this.docs.afterSync();
      return { received: n, ref: needRef };
    } catch (e) {
      this._set({ syncing: false, error: e.sessionDead ? this.state.error : e.message });
      if (e.offline) return null;
      throw e;
    }
  }

  async heartbeat() {
    if (!this.store) return;
    try {
      const r = await this._guard(() => this._gateway().call('ping'));
      const pd = r.data || {};
      this._set({ warning: this._warn(pd.warning) });
      const changed = String(this.store.get('data_version', '')) !== String(pd.data_version);
      if (changed || this.state.pending || !this.lastPullMs || Date.now() - this.lastPullMs >= FULL_PULL_EVERY_MS) await this.sync(); // มีงานรอส่ง → ส่งทันทีที่ออนไลน์
    } catch (e) { /* แสดงสถานะผ่าน _guard แล้ว */ }
  }

  _startHeartbeat() { this._stopHeartbeat(); this.timer = setInterval(() => this.heartbeat(), HEARTBEAT_MS); if (this.timer.unref) this.timer.unref(); }
  _stopHeartbeat() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  _clearSession() { try { fs.unlinkSync(path.join(this.dataDir, 'session.json')); } catch (e) { /* ไม่มี */ } if (this.gw) this.gw.token = ''; }

  async logout(silent) {
    this._stopHeartbeat();
    try { if (this.gw && this.gw.token) await this.gw.logout(); } catch (e) { /* ออฟไลน์ก็ออกในเครื่องได้ */ }
    this._clearSession();
    if (this.store) { if (this.settings.clearOnLogout && !this.store.outboxList().length) this.store.destroy(); /* มีงานรอส่ง: เก็บไว้ ส่งเมื่อล็อกอินอีกครั้ง */ else this.store.close(); this.store = null; }
    this._set({ screen: 'login', user: null, warning: '', error: '', lastSync: '' });
    return silent ? null : this.getState();
  }

  listProcs(opt) { return this.store ? this.store.listProcs(opt) : []; }
  getProc(id) { return this.store ? this.store.getProc(id) : null; }
  getRef() { return this.store ? { ref: this.store.get('ref', null), meta: this.store.get('meta', null) } : { ref: null, meta: null }; }
  shutdown() { this._stopHeartbeat(); if (this.store) this.store.close(); this.store = null; if (this.main) this.main.close(); this.main = null; }
}

module.exports = { Client, stampMinus };
