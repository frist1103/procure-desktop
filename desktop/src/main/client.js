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
const { LocalGateway } = require('./local/local-gateway');
const { RemoteLink } = require('./local/remote-link');
const { Activity } = require('./activity');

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
    this.nowMs = opt.now ? () => +opt.now() : undefined;
    this.gw = null; this.store = null; this.timer = null;
    this.act = new Activity({ file: path.join(this.dataDir, 'logs', 'activity.log'), onChange: opt.onActivity });
    this.proc = new ProcApi(this);
    this.docs = new Docs(this, { defaultRoot: opt.docRoot || '', pdf: opt.pdf, onJob: opt.onDocJob, appVersion: opt.appVersion, templateWait: opt.templateWait, activity: this.act });
    this.state = { pending: 0, outboxErrors: [], screen: 'setup', online: null, lastSync: '', syncing: false, error: '', warning: '', user: null, env: '', serverVersion: '' };
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.main = null;
    this.local = null; // ประตูในเครื่อง (เมื่อเครื่องนี้เป็นตัวหลักแล้ว)
    this.remote = new RemoteLink({ dataDir: this.dataDir, box: this.box, url: () => this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal,
      main: () => this.main, local: () => this.local, now: opt.now, act: this.act, onChange: () => this._set({}),
      onNotMain: () => this._markReleased({ by: 'web' }),
      onPulled: () => { if (this.store) this.sync().catch(() => {}); } });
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
  getState() {
    const local = this.isLocal();
    const extra = { settings: Object.assign({}, this.settings), count: this.store ? this.store.count() : 0, mode: local ? 'local' : 'server' };
    if (local) {
      const r = this.remote.status();
      const b = this.backups.list()[0];
      Object.assign(extra, { online: null, lastBackup: b ? b.at : '', lastPush: r.lastPush, pushWaiting: r.waiting, pushStale: r.stale, pushStaleDays: r.staleDays,
        remoteLinked: r.linked, planHold: ((this.main.meta('plan_sync', {}) || {}).hold || []).length, needRecoveryCode: !!(this.state.user && this.local && !this.local.hasRecovery(this.state.user.username)) });
    }
    const ro = this.readOnlyInfo();
    if (ro) extra.readOnly = ro;
    if (!local) extra.migrateOffer = !!(this.state.user && this.main && this.isAdmin() && this.main.meta('claimed', null) === null);
    return Object.assign({}, this.state, extra);
  }
  /** เครื่องนี้เป็นตัวหลักแล้ว (ย้ายข้อมูลและรับสิทธิ์ออกเลขจากเว็บแล้ว) → ทำงานในเครื่องทั้งหมด */
  isLocal() { return !!(this.main && this.main.meta('claimed', null)) && !this.isReleased(); }
  /** ส่งต่อเครื่องหลักไปเครื่องอื่นแล้ว — จำไว้ทั้งในฐานและในไฟล์แยก (กู้ฐานจากสำเนาเก่าแล้วก็ยังล็อกอยู่) */
  isReleased() {
    const c = this.main && this.main.meta('claimed', null);
    if (!c) return false;
    if (this.main.meta('released', null)) return true;
    const f = this._readJson('released.json', null);
    return !!(f && f.device && f.device === c.device);
  }
  /** ดูได้อย่างเดียว: กำลังส่งต่อเครื่องหลัก (รอเว็บยืนยัน) หรือส่งต่อไปแล้ว */
  readOnlyInfo() {
    if (!this.main || !this.main.meta('claimed', null)) return null;
    if (this.isReleased()) { const r = this.main.meta('released', null) || this._readJson('released.json', {}) || {}; return { state: 'released', at: r.at || '', forced: !!r.forced }; }
    const g = this.main.meta('releasing', null);
    return g ? { state: 'releasing', at: g.at } : null;
  }
  _readOnlyErr() {
    const ro = this.readOnlyInfo();
    if (!ro) return null;
    return new GatewayError('READ_ONLY', ro.state === 'releasing'
      ? 'เครื่องนี้กำลังส่งต่อเครื่องหลัก หยุดบันทึกงานและออกเลขไว้ก่อน จะยืนยันกับเว็บเองเมื่อมีอินเทอร์เน็ต'
      : 'เครื่องนี้ส่งต่อเครื่องหลักไปเครื่องอื่นแล้ว ดูข้อมูลได้อย่างเดียว หากจะใช้เครื่องนี้ทำงานต่อ ผู้ดูแลกด "รับกลับมาเป็นเครื่องหลัก" ที่ ตั้งค่า');
  }
  /** ส่งต่อเครื่องหลัก (ปุ่มที่เครื่องเดิม): ล็อกก่อน → ส่งสำเนาให้ครบ → ให้เว็บปลด (เทียบจำนวนแถว) → เครื่องนี้ดูได้อย่างเดียว */
  handoverRelease() { return this.act.run('handover', 'ส่งต่อเครื่องหลักไปเครื่องอื่น', () => this._handoverRelease(), { long: true }); }
  async _handoverRelease() {
    await this.ensureMain();
    if (!this.isLocal()) throw new GatewayError('NOT_LOCAL', 'เครื่องนี้ไม่ใช่เครื่องหลัก');
    if (!this.isAdmin()) throw new GatewayError('FORBIDDEN', 'ส่งต่อเครื่องหลักได้เฉพาะบัญชีผู้ดูแลระบบ');
    if (!this.remote.linked()) throw new GatewayError('NO_LINK', 'ยังไม่ได้เชื่อมกับเว็บ เชื่อมต่ออินเทอร์เน็ต ออกจากระบบแล้วเข้าใหม่ก่อน แล้วกดอีกครั้ง');
    if (!this.main.meta('releasing', null)) { this.main.setMeta('releasing', { at: new Date().toISOString(), by: this.state.user.username }); this.main.save(); this._set({}); }
    try {
      if (Object.keys(this.main.itemWait()).length) await this.remote.pull(); // รู้ก่อนว่าเว็บรับทะเบียนพัสดุได้ และรหัสไม่ชนกัน
      await this.remote.push();
      const { STOCK_TABLES } = require('./local/remote-link'), { stockStamp } = require('./extras'), left = Object.keys(this.main.pushDirty());
      if (left.some((t) => STOCK_TABLES.indexOf(t) < 0)) throw new GatewayError('NOT_SENT', 'ยังมีตารางที่ส่งไม่ขึ้น');
      // บัญชีวัสดุที่เว็บยังเก็บไม่ได้: ส่งต่อได้เมื่อสำเนาบนแฟลชไดรฟ์เป็นปัจจุบัน เครื่องใหม่นำเข้าจากที่นั่น
      const st = left.length ? stockStamp(this.main) : ''; if (st && this.main.meta('stock_packed', '') !== st) throw new GatewayError('NEED_PACK', 'บัญชีวัสดุและทะเบียนครุภัณฑ์ยังเก็บบนเว็บไม่ได้ ทำสำเนาลงแฟลชไดรฟ์ก่อน แล้วกดส่งต่ออีกครั้ง');
    } catch (e) {
      this.main.setMeta('releasing', null); this.main.save(); this._set({}); if (e.code === 'NEED_PACK') throw e;
      throw new GatewayError('NOT_SENT', 'ส่งสำเนาขึ้นเว็บไม่ครบ (' + e.message + ') จึงยังไม่ส่งต่อ เครื่องนี้ยังเป็นเครื่องหลักและทำงานได้ตามเดิม');
    }
    return this._release();
  }
  async _release() {
    const { PUSH_REPLACE, STOCK_TABLES } = require('./local/remote-link');
    const c = this.main.meta('claimed', null), counts = {};
    PUSH_REPLACE.forEach((t) => { counts[t] = this.main.rows(t).length; });
    STOCK_TABLES.forEach((t) => { const n = this.main.rows(t).length; if (n && !this.main.pushDirty()[t]) counts[t] = n; }); // มีบัญชีแล้วเท่านั้น เว็บรุ่นเดิมไม่รู้จักตารางเหล่านี้
    try { await this.remote.call('push_rows', { op: 'release', device: c.device, counts }); }
    catch (e) {
      if (e.code === 'NOT_MAIN') { this._markReleased({ by: 'web' }); return { released: true, docRoot: this.docs.root() }; }
      if (e.offline) throw new GatewayError('PENDING_RELEASE', 'อินเทอร์เน็ตขัดข้องระหว่างส่งต่อ เครื่องนี้หยุดบันทึกงานไว้ก่อน แล้วจะยืนยันกับเว็บเองเมื่อมีอินเทอร์เน็ต (กดส่งต่ออีกครั้งก็ได้)');
      this.main.setMeta('releasing', null); this.main.save(); this._set({});
      throw e;
    }
    const backup = this._backupNow('handover');
    this._markReleased({ by: this.state.user ? this.state.user.username : '' });
    return { released: true, docRoot: this.docs.root(), backup };
  }
  _markReleased(info) {
    const c = this.main && this.main.meta('claimed', null);
    if (!c || this.isReleased()) return;
    const r = Object.assign({ at: new Date().toISOString(), device: c.device }, info);
    this.main.setMeta('released', r); this.main.setMeta('releasing', null); this.main.save();
    this._writeJson('released.json', r);
    if (this._pushTimer) clearTimeout(this._pushTimer);
    this._stopHeartbeat(); this._clearSession();
    if (this.local) this.local.token = '';
    this.local = null;
    if (this.store) { this.store.close(); this.store = null; }
    this._set({ screen: 'login', user: null, error: '', warning: '', notice: r.by === 'web'
      ? 'เครื่องนี้ไม่ใช่เครื่องหลักแล้ว (ผู้ดูแลส่งต่อไปเครื่องอื่น) ข้อมูลยังอยู่ในเครื่อง เข้าระบบเมื่อมีอินเทอร์เน็ตเพื่อดูข้อมูลล่าสุด'
      : 'ส่งต่อเครื่องหลักแล้ว เครื่องนี้ดูข้อมูลได้อย่างเดียว กด "ย้ายข้อมูลลงเครื่องนี้" ที่เครื่องใหม่ได้' });
  }
  /** เครื่องหลักเดิมเสียจนเปิดไม่ได้: ผู้ดูแลปลดจากเครื่องใหม่ (งานที่เครื่องเดิมยังไม่ส่งจะไม่ตามมา) */
  async forceRelease() {
    if (this.isLocal()) throw new GatewayError('ALREADY', 'เครื่องนี้เป็นเครื่องหลักอยู่แล้ว');
    if (!this.isAdmin()) throw new GatewayError('FORBIDDEN', 'ปลดเครื่องหลักได้เฉพาะบัญชีผู้ดูแลระบบ');
    const r = await this._guard(() => this._gateway().call('push_rows', { op: 'release', force: true }));
    return r.data || {};
  }
  _openLocal() {
    if (!this.local && this.isLocal()) {
      this.local = new LocalGateway({ main: this.main, now: this.nowMs, remote: this.remote, backup: () => this._backupNow('db-edit'), onWrite: () => { this.state.savedAt = new Date().toISOString(); this._schedulePush(); } });
    }
    return this.local;
  }
  _schedulePush() {
    if (this._pushTimer) return;
    this._pushTimer = setTimeout(() => { this._pushTimer = null; this.remote.tick().then(() => this._set({})).catch(() => {}); }, 15000);
    if (this._pushTimer.unref) this._pushTimer.unref();
  }

  mainFile() { return path.join(this.dataDir, 'main', 'main.sqlite'); }
  /** เปิดฐานหลักของเครื่อง (ครั้งเดียว) — ไฟล์เสียจะเปิดจากสำเนาสำรองล่าสุดแทน */
  async ensureMain() {
    if (this.main) return this.main;
    if (!this._mainOpening) {
      this._mainOpening = MainDb.open(path.join(this.dataDir, 'main'), { restore: this._restore }).then((m) => {
        this.main = m;
        if (m.broken) { m.save(); this._noteRestore('ฐานข้อมูลหลักของเครื่อง', m.restored); }
        this._openLocal();
        return m;
      }).finally(() => { this._mainOpening = null; });
    }
    return this._mainOpening;
  }
  _noteRestore(what, b) {
    const msg = b ? what + 'ชำรุด เปิดจากสำเนาสำรองเมื่อ ' + b.at + ' แทน (ไฟล์ที่ชำรุดเก็บไว้ในโฟลเดอร์ข้อมูล)'
      : what + 'ชำรุดและไม่มีสำเนาสำรองที่อ่านได้ จึงเริ่มไฟล์ใหม่ (ไฟล์ที่ชำรุดเก็บไว้ในโฟลเดอร์ข้อมูล)';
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
    reason = reason || 'save';
    // หน้าจอบันทึกเองทุกครั้งที่หยุดพิมพ์ จึงรวมการสำรองจากการบันทึกธรรมดาเป็นช่วงละไม่เกิน 1 ครั้งต่อ 5 นาที (และสำรองตอนปิดโปรแกรม)
    // ออกเลข ยกเลิกงาน ย้ายข้อมูล: สำรองทันที
    if (reason === 'save' || reason === 'queued') {
      const gap = 5 * 60000, since = this._nowMs() - (this._bkAt || 0);
      if (since < gap) {
        this._bkDirty = true;
        if (!this._bkTimer) { this._bkTimer = setTimeout(() => { this._bkTimer = null; if (this._bkDirty) this._backupNow('save'); }, gap - since); if (this._bkTimer.unref) this._bkTimer.unref(); }
        return null;
      }
    }
    return this._backupNow(reason);
  }
  _nowMs() { return this.nowMs ? this.nowMs() : Date.now(); }
  _backupNow(reason) {
    this._bkDirty = false; this._bkAt = this._nowMs();
    const a = this.act.start('backup', 'สำรองข้อมูลไว้ในเครื่อง');
    try { const r = this.backups.snapshot(reason); if (r) a.ok(); else a.drop('ยังไม่มีข้อมูลให้สำรอง'); return r; } catch (e) { a.bad(e.message); this._set({ warning: 'สำรองข้อมูลในเครื่องไม่ได้: ' + e.message }); return null; }
  }
  isAdmin() { return !!(this.state.user && (this.state.user.roles || []).includes('admin')); }

  /** ข้อมูลส่วน "ข้อมูลในเครื่อง" ของหน้าตั้งค่า */
  async mainInfo() {
    await this.ensureMain();
    const list = this.backups.list();
    return { main: this.main.status(), mode: this.isLocal() ? 'local' : 'server', claimed: this.main.meta('claimed', null), remote: this.remote.status(),
      canMigrate: !this.isLocal() && this.isAdmin() && !!this.store, loggedIn: !!this.store, readOnly: this.readOnlyInfo(),
      canHandover: this.isLocal() && this.isAdmin() && !this.main.meta('releasing', null), docRoot: this.docs.root(),
      backups: { dir: this.backups.dir, count: list.length, keep: this.backups.keep, last: list[0] || null } };
  }

  /**
   * ย้ายข้อมูลทุกตารางจากเซิร์ฟเวอร์ลงฐานหลักของเครื่อง (ผู้ดูแลเท่านั้น · เซิร์ฟเวอร์ตรวจสิทธิ์ซ้ำ)
   * อ่านอย่างเดียวฝั่งเซิร์ฟเวอร์ · สำรองของเดิมในเครื่องก่อนแทนที่ · เทียบจำนวนแถวทุกตารางหลังรับ
   */
  migrateAll() { return this.act.run('migrate', 'ย้ายข้อมูลทุกตารางลงเครื่องนี้', () => this._migrateAll(), { long: true }); }
  async _migrateAll() {
    if (!this.store) throw new GatewayError('NO_SESSION', 'เข้าสู่ระบบก่อน แล้วจึงย้ายข้อมูล');
    await this.ensureMain();
    if (this.isLocal()) throw new GatewayError('ALREADY', 'เครื่องนี้เป็นเครื่องหลักอยู่แล้ว ข้อมูลในเครื่องใหม่กว่าเว็บ จึงไม่ย้ายทับ');
    if (!this.isAdmin()) throw new GatewayError('FORBIDDEN', 'ย้ายข้อมูลลงเครื่องได้เฉพาะผู้ดูแลระบบ');
    // งานที่ยังรอส่ง: ส่งขึ้นเว็บให้หมดก่อน (ไม่ทิ้ง) — ส่งไม่หมดก็ยังไม่ย้าย งานยังอยู่ในเครื่องครบ
    await this._guard(() => this.proc.flush());
    if (this.proc.pendingIds().size) throw new GatewayError('PENDING', 'ยังมีงานรอส่งขึ้นเว็บ ' + this.proc.pendingIds().size + ' งานที่ส่งไม่ผ่าน ดูรายการที่แจ้งไว้ก่อน แล้วจึงย้าย (งานยังอยู่ในเครื่องครบ)');
    const before = this.main.meta('migrated_at', '') ? this._backupNow('before-migrate') : null;
    let device = this.main.meta('device_id', '');
    if (!device) { device = 'M' + require('crypto').randomBytes(8).toString('hex'); this.main.setMeta('device_id', device); }
    // รับข้อมูลทุกตาราง + ให้เว็บหยุดออกเลขและบันทึกงานเอง (เครื่องนี้เป็นตัวหลักนับจากนี้)
    let r;
    try { r = await this._guard(() => this._gateway().call('export_all', { claim: true, device, device_name: this.settings.deviceName })); }
    catch (e) {
      if (e.code === 'CLAIMED') throw new GatewayError('CLAIMED', 'มีเครื่องอื่นเป็นเครื่องหลักอยู่ ที่เครื่องเดิมกด "ส่งต่อเครื่องหลัก" ก่อน (ตั้งค่า > ข้อมูลในเครื่อง) หรือถ้าเครื่องเดิมชำรุดจนเปิดไม่ได้ กด "ปลดเครื่องหลักเดิมที่เปิดไม่ได้"');
      throw e;
    }
    if (!r.data || !r.data.claimed) throw new GatewayError('OLD_SERVER', 'เว็บรุ่นนี้ยังให้เครื่องเป็นเครื่องหลักไม่ได้ กรุณาแจ้งผู้ดูแลระบบ');
    const verify = this.main.importAll(r.data, { username: this.state.user.username, device: this.settings.deviceName, keep: require('./local/remote-link').STOCK_TABLES });
    if (!verify.ok) { this.main.save(); throw new GatewayError('VERIFY', 'จำนวนแถวที่รับมาไม่ตรงกับเว็บ ยังไม่สลับมาใช้ในเครื่อง ลองย้ายใหม่อีกครั้ง'); }
    this.main.setMeta('claimed', { at: new Date().toISOString(), device, by: this.state.user.username });
    this.main.setMeta('released', null); this.main.setMeta('releasing', null);
    try { fs.unlinkSync(path.join(this.dataDir, 'released.json')); } catch (e) { /* ไม่มี */ }
    this.main.setMeta('push_dirty', {}); this.main.setMeta('item_wait', {});
    this.main.save();
    // สลับมาใช้ประตูในเครื่อง: ผู้ที่ล็อกอินอยู่ใช้ต่อได้เลย บัตรผ่านของเว็บเก็บไว้ใช้ส่งข้อมูลเบื้องหลัง
    const remoteToken = this.gw ? this.gw.token : '';
    this._stopHeartbeat();
    this._openLocal();
    this.remote.adopt(this.state.user.username, remoteToken);
    const ls = this.local.sessionFor(this.state.user.username, this.settings.deviceName);
    this._writeJson('session.json', { username: ls.user.username, token: this.box.encrypt(ls.token), session_id: ls.session_id, user: ls.user, local: true });
    this._set({ user: ls.user, online: null, warning: this._warn(''), error: '' });
    this.store.set('data_version', '');
    await this.sync({ full: true });
    const backup = this._backupNow('migrate'); // หลังสลับเสร็จ: สำเนานี้เปิดใช้ต่อได้ทันทีถ้าไฟล์เสีย
    this._startHeartbeat();
    return Object.assign(await this.mainInfo(), { verify, backup, before });
  }

  /** รหัสกู้คืน (ลืมรหัสผ่าน) — ออกใหม่ แสดงครั้งเดียว */
  async recoveryCodeNew() {
    if (!this.isLocal()) throw new GatewayError('NOT_LOCAL', 'ใช้ได้เมื่อย้ายข้อมูลลงเครื่องแล้ว');
    if (this._readOnlyErr()) throw this._readOnlyErr();
    const r = await this.local.call('recovery_new', {});
    this._set({});
    return r.data;
  }

  /** ลืมรหัสผ่าน: ชื่อผู้ใช้ + รหัสกู้คืน → ตั้งรหัสใหม่และเข้าใช้งานเลย (ได้รหัสกู้คืนชุดใหม่) */
  async recoverPassword(username, code, newPw) {
    await this.ensureMain();
    if (!this.isLocal()) throw new GatewayError('NOT_LOCAL', 'ลืมรหัสผ่าน: ให้ผู้ดูแลระบบตั้งรหัสชั่วคราวให้ในเว็บ');
    const r = await this.local.call('recover', { username, code, new_password: newPw });
    await this._afterLocalLogin(r.data);
    this.remote.loginBackground(r.data.user.username, newPw, this.settings.deviceName);
    return Object.assign(this.getState(), { recovery_code: r.data.recovery_code });
  }

  async _afterLocalLogin(d) {
    this._writeJson('session.json', { username: d.user.username, token: this.box.encrypt(d.token), session_id: d.session_id, user: d.user, local: true });
    if (this.store) this.store.close();
    this.store = await this._openStore(d.user.username);
    this._set({ user: d.user, warning: this._warn(d.warning), error: '', screen: d.must_change ? 'must_change' : 'main' });
    this.refreshOutboxState();
    if (!d.must_change) { await this.sync(); this._startHeartbeat(); }
  }

  backupNow() { const a = this.act.start('backup', 'สำรองข้อมูลไว้ในเครื่อง'); let n; try { n = this.backups.snapshot('manual'); } catch (e) { a.bad(e.message); throw e; } if (!n) { a.drop('ยังไม่มีข้อมูลให้สำรอง'); throw new GatewayError('NOTHING', 'ยังไม่มีไฟล์ข้อมูลในเครื่องให้สำรอง'); } a.ok(); return n; }

  _gateway() {
    if (this._openLocal()) return this.local;
    if (!this.gw || this.gw.url !== this.settings.gatewayUrl) this.gw = new Gateway({ url: this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal });
    return this.gw;
  }

  /** ตั้งค่าลิงก์ประตู: ลอง ping ก่อนบันทึก (ไม่ต้องล็อกอิน) */
  async saveSettings(s) {
    const next = Object.assign({}, this.settings, s);
    if (s.gatewayUrl !== undefined && s.gatewayUrl !== this.settings.gatewayUrl) {
      const g = new Gateway({ url: next.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal });
      const r = await g.ping();
      if (!r.data || !r.data.pong) throw new GatewayError('BAD_RESPONSE', 'ลิงก์นี้ไม่ใช่ลิงก์เชื่อมต่อของระบบจัดซื้อ');
      next.env = r.data.env || '';
      this._set({ serverVersion: r.data.version });
      if (this.isLocal()) this.remote.forget(); // เครื่องเป็นตัวหลัก: เปลี่ยนแค่ที่ส่งข้อมูลสำรอง ล็อกอินในเครื่องใช้ต่อได้
      else if (this.session()) await this.logout(true); // เปลี่ยนเซิร์ฟเวอร์ = ต้องล็อกอินใหม่
    }
    this.settings = next;
    this._writeJson('settings.json', this.settings);
    this._set({ screen: this.session() ? this.state.screen : 'login' });
    return this.getState();
  }

  session() { return this._readJson('session.json', null); }

  /** เปิดโปรแกรม: ถ้ามีเซสชันเดิม ใช้ต่อเลย (ทำงานกับข้อมูลในเครื่องได้แม้ไม่มีเน็ต) */
  async start() {
    const opening = this.ensureMain().catch((e) => { this._set({ warning: this._warn('เปิดฐานข้อมูลหลักของเครื่องไม่ได้: ' + e.message) }); return null; });
    if (fs.existsSync(this.mainFile())) await opening; // เคยย้ายข้อมูลลงเครื่อง: ต้องรู้ก่อนว่าเครื่องเป็นตัวหลักหรือยัง (เปิดไฟล์ในเครื่อง ไม่ใช้เน็ต)
    if (this.isLocal()) return this._startLocal();
    if (!this.settings.gatewayUrl) return this._set({ screen: 'setup' });
    const s0 = this.session();
    if (s0 && s0.local) { this._clearSession(); return this._set({ screen: 'login', notice: this.isReleased() ? 'เครื่องนี้ส่งต่อเครื่องหลักไปเครื่องอื่นแล้ว เข้าระบบเมื่อมีอินเทอร์เน็ตเพื่อดูข้อมูลล่าสุด' : '' }); }
    const s = this.session();
    if (!s) return this._set({ screen: 'login' });
    let token = '';
    try { token = this.box.decrypt(s.token); } catch (e) { this._clearSession(); return this._set({ screen: 'login', error: 'อ่านสิทธิ์เข้าใช้งานในเครื่องไม่ได้ กรุณาเข้าสู่ระบบใหม่' }); }
    this._gateway().token = token;
    this.store = await this._openStore(s.username);
    this._set({ user: s.user, screen: s.user && s.user.must_change ? 'must_change' : 'main', lastSync: this.store.get('last_sync', '') });
    this.refreshOutboxState();
    if (this.state.screen === 'main') { await this.sync(); this._startHeartbeat(); }
  }

  /** เปิดโปรแกรมเมื่อเครื่องเป็นตัวหลัก: ไม่แตะเน็ตเลย เซสชันเดิมใช้ต่อได้ */
  async _startLocal() {
    const s = this.session();
    if (!s || !s.local) { if (s) this._clearSession(); return this._set({ screen: 'login' }); }
    let token = '';
    try { token = this.box.decrypt(s.token); } catch (e) { this._clearSession(); return this._set({ screen: 'login', error: 'อ่านสิทธิ์เข้าใช้งานในเครื่องไม่ได้ กรุณาเข้าสู่ระบบใหม่' }); }
    let me;
    try { this.local.token = token; me = (await this.local.call('me', {})).data; } catch (e) { this._clearSession(); this.local.token = ''; return this._set({ screen: 'login', error: e.message }); }
    this.store = await this._openStore(s.username);
    this._set({ user: me.user, screen: me.user.must_change ? 'must_change' : 'main', lastSync: this.store.get('last_sync', '') });
    this.refreshOutboxState();
    if (this.state.screen === 'main') { await this.sync(); this._startHeartbeat(); }
  }

  async login(username, password) {
    this._set({ error: '', warning: '', notice: '' });
    if (this.isLocal()) {
      const r = await this.local.call('login', { username, password, device: this.settings.deviceName });
      await this._afterLocalLogin(r.data);
      this.remote.loginBackground(r.data.user.username, password, this.settings.deviceName); // เบื้องหลัง ไม่ต้องรอ
      return this.getState();
    }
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

  /** แก้ชื่อที่แสดงของบัญชีตนเอง (เครื่องเป็นตัวหลักเท่านั้น) — ส่งขึ้นเว็บเมื่อเว็บรับได้ ดู remote-link.js */
  async setDisplayName(name) {
    if (!this.isLocal()) throw new GatewayError('NOT_LOCAL', 'แก้ชื่อได้เมื่อเครื่องนี้เป็นเครื่องหลัก');
    if (this._readOnlyErr()) throw this._readOnlyErr();
    const r = await this.local.call('set_name', { name }), s = this.session();
    s.user = Object.assign({}, s.user, { display_name: r.data.display_name }); this._writeJson('session.json', s);
    this._set({ user: s.user }); this.backupAfterSave('save'); this._schedulePush();
    return this.getState();
  }
  async changePassword(oldPw, newPw) {
    if (String(newPw || '').length < 8) throw new GatewayError('WEAK_PASSWORD', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
    if (this.isLocal() && this._readOnlyErr()) throw this._readOnlyErr();
    await this._guard(() => this._gateway().call('change_password', { old_password: oldPw, new_password: newPw }));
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
      else if (e.offline && !this.isLocal()) this._set({ online: false }); // เครื่องเป็นตัวหลัก: เน็ตเป็นเรื่องเบื้องหลัง ไม่ขึ้นสถานะออฟไลน์
      throw e;
    }
  }

  /** ดึงข้อมูล: ข้อมูลอ้างอิงเมื่อเลขเวอร์ชันเปลี่ยน + งานที่แก้ตั้งแต่ครั้งก่อน */
  async sync(opt) {
    if (!this.store || this.state.syncing) return null;
    const act = this.act.start('sync', this.isLocal() ? 'อ่านข้อมูลในเครื่อง' : 'รับส่งข้อมูลกับเว็บ', { quiet: true });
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
      this._set({ lastSync: now, syncing: false }); act.ok(n && !this.isLocal() ? 'ได้ข้อมูลงาน ' + n + ' งาน' : '');
      this.docs.afterSync();
      // ปุ่ม "ส่งสำเนาขึ้นเว็บตอนนี้": ส่งทันที (ปกติส่งเองเบื้องหลังหลังบันทึก 15 วินาที)
      if (opt.push && this.isLocal()) { await this.remote.tick(false).catch(() => null); this._set({}); }
      return { received: n, ref: needRef };
    } catch (e) {
      this._set({ syncing: false, error: e.sessionDead ? this.state.error : e.message }); act.bad(e.message);
      if (e.offline) return null;
      throw e;
    }
  }

  async heartbeat() {
    if (!this.store) return;
    if (this.isLocal()) {
      if (this.main.meta('releasing', null)) { await this._release().catch(() => null); this._set({}); return; } // รอเว็บยืนยันการส่งต่อ
      await this.remote.tick(); this._set({}); return;
    } // งานเบื้องหลังกับเว็บ ไม่กระทบหน้าจอ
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
    if (this.isLocal()) { try { await this.local.call('logout', {}); } catch (e) { /* บัตรผ่านใช้ไม่ได้อยู่แล้ว */ } }
    else try { if (this.gw && this.gw.token) await this.gw.logout(); } catch (e) { /* ออฟไลน์ก็ออกในเครื่องได้ */ }
    this._clearSession();
    if (this.store) { if (this.settings.clearOnLogout && !this.store.outboxList().length) this.store.destroy(); /* มีงานรอส่ง: เก็บไว้ ส่งเมื่อล็อกอินอีกครั้ง */ else this.store.close(); this.store = null; }
    this._set({ screen: 'login', user: null, warning: '', error: '', lastSync: '' });
    return silent ? null : this.getState();
  }

  listProcs(opt) { return this.store ? this.store.listProcs(opt) : []; }
  getProc(id) { return this.store ? this.store.getProc(id) : null; }
  getRef() { return this.store ? { ref: this.store.get('ref', null), meta: this.store.get('meta', null) } : { ref: null, meta: null }; }
  shutdown() { this._stopHeartbeat(); if (this._pushTimer) clearTimeout(this._pushTimer); if (this._bkTimer) clearTimeout(this._bkTimer); this._bkTimer = null; if (this._bkDirty && this.main) this._backupNow('close'); if (this.store) this.store.close(); this.store = null; if (this.main) this.main.close(); this.main = null; }
}

module.exports = { Client, stampMinus };
