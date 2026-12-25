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
const { Machine } = require('./machine');
const accounts = require('./local/accounts');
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
      onNotMain: () => this._markReleased({ by: 'web' }), ident: () => this.machine.ident(), onLogin: (d) => this.machine.onLogin(d), onCaps: (c) => this.machine.setCaps(c), onTick: () => this.machine.mainTick(),
      onPulled: () => { if (this.store) this.sync().catch(() => {}); } });
    // สำรองในเครื่อง: ฐานหลักของเครื่อง + ฐานงานของผู้ใช้ที่ล็อกอินอยู่
    this.backups = new Backups(path.join(this.dataDir, 'backups'), () => [this.mainFile(), this.store && this.store.file], { now: opt.now });
    this._restore = (base, ok) => this.backups.latestGood(base, ok);
    this.appVersion = opt.appVersion || '';
    this.settings = Object.assign({ gatewayUrl: '', deviceName: os.hostname(), clearOnLogout: false }, this._readJson('settings.json', {}));
    this.machine = new Machine(this, { machineId: opt.machineId });
  }

  /** เครื่องที่ไม่ใช่เครื่องหลัก: ตรวจรหัสผ่านและสร้างบัญชีจากบัญชีที่เก็บไว้ในเครื่อง (ไม่ใช้อินเทอร์เน็ต) */
  _authGw() { return this.isLocal() ? this._openLocal() : this._auth || (this._auth = new LocalGateway({ main: this.main, now: this.nowMs })); }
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
    extra.machine = this.machine.view(); extra.draftMode = this.machine.draftMode();
    if (!local) extra.migrateOffer = !!(this.state.user && this.main && this.isAdmin() && !this.machine.has('right') && this.main.meta('claimed', null) === null);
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
    if (this.isReleased() && this.machine.draftMode()) return null; // กรอกงานเป็นร่างได้ตามปกติ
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
  handoverRelease(to) { return this.act.run('handover', 'ส่งสิทธิ์ออกเลขและข้อมูลไปเครื่องอื่น', () => this._handoverRelease(to), { long: true }); }
  async _handoverRelease(to) {
    await this.ensureMain();
    if (!this.isLocal()) throw new GatewayError('NOT_LOCAL', 'เครื่องนี้ไม่ใช่เครื่องหลัก');
    if (!this.isAdmin() && !(this.machine.has('right') && this.proc.canWrite())) throw new GatewayError('FORBIDDEN', 'ส่งต่อเครื่องหลักได้เฉพาะบัญชีผู้ดูแลระบบ');
    if (!this.remote.linked()) throw new GatewayError('NO_LINK', 'ยังไม่ได้เชื่อมกับเว็บ เชื่อมต่ออินเทอร์เน็ต ออกจากระบบแล้วเข้าใหม่ก่อน แล้วกดอีกครั้ง');
    if (!this.main.meta('releasing', null)) { this.main.setMeta('releasing', { at: new Date().toISOString(), by: this.state.user.username, to: to || '' }); this.main.save(); this._set({}); }
    try {
      if (Object.keys(this.main.itemWait()).length) await this.remote.pull(); // รู้ก่อนว่าเว็บรับทะเบียนพัสดุได้ และรหัสไม่ชนกัน
      await this.remote.push().catch((e) => { if (e.sessionDead || e.code === 'NOT_MAIN') throw e; return this.remote.push(); }); // ลองอีกหนึ่งครั้ง: ส่งซ้ำได้ผลเดิม
      const { STOCK_TABLES } = require('./local/remote-link'), { stockStamp } = require('./extras'), left = Object.keys(this.main.pushDirty());
      if (left.some((t) => STOCK_TABLES.indexOf(t) < 0)) throw new GatewayError('NOT_SENT', 'ยังมีตารางที่ส่งไม่ขึ้น');
      // บัญชีวัสดุที่เว็บยังเก็บไม่ได้: ส่งต่อได้เมื่อสำเนาบนแฟลชไดรฟ์เป็นปัจจุบัน เครื่องใหม่นำเข้าจากที่นั่น
      const st = left.length ? stockStamp(this.main) : ''; if (st && this.main.meta('stock_packed', '') !== st) throw new GatewayError('NEED_PACK', 'บัญชีวัสดุและทะเบียนครุภัณฑ์ยังเก็บบนเว็บไม่ได้ ทำสำเนาลงแฟลชไดรฟ์ก่อน แล้วกดส่งต่ออีกครั้ง');
    } catch (e) {
      this.main.setMeta('releasing', null); this.main.save(); this._set({}); if (e.code === 'NEED_PACK') throw e;
      throw new GatewayError('NOT_SENT', (e.offline ? 'อินเทอร์เน็ตขาดระหว่างส่งข้อมูลขึ้นเว็บ' : 'ส่งข้อมูลขึ้นเว็บไม่ครบ (' + e.message + ')') + ' จึงยังไม่ส่งต่อ เครื่องนี้ยังเป็นเครื่องหลักและออกเลขได้ตามเดิม ' + (e.offline ? 'เชื่อมต่ออินเทอร์เน็ตแล้วกดส่งต่ออีกครั้ง' : 'กดส่งต่ออีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ'));
    }
    return this._release();
  }
  /** ถามเว็บว่าเครื่องนี้ยังถือสิทธิ์ออกเลขอยู่ไหม: true ถืออยู่ · false ไม่ได้ถือแล้ว · null ยังถามไม่ได้ (ใช้ได้กับเว็บรุ่นเดิมด้วย) */
  async _stillMain(device) {
    try {
      if (this.machine.has('right')) { const r = await this.machine.right('status'); return !!(r.holder && r.holder.device_id === device); }
      await this.remote.gw.call('export_all', { tables: ['Counter'], device }); return true;
    } catch (e) { return e.code === 'NOT_MAIN' ? false : null; }
  }
  async _release() {
    const { PUSH_REPLACE, STOCK_TABLES } = require('./local/remote-link');
    const c = this.main.meta('claimed', null), counts = {};
    PUSH_REPLACE.forEach((t) => { counts[t] = this.main.rows(t).length; });
    STOCK_TABLES.forEach((t) => { const n = this.main.rows(t).length; if (n && !this.main.pushDirty()[t]) counts[t] = n; }); // มีบัญชีแล้วเท่านั้น เว็บรุ่นเดิมไม่รู้จักตารางเหล่านี้
    try { await this.remote.call('push_rows', Object.assign({ op: 'release', device: c.device, counts }, (this.main.meta('releasing', null) || {}).to ? { to: this.main.meta('releasing', null).to } : {})); }
    catch (e) {
      if (e.code === 'NOT_MAIN') { this._markReleased({ by: 'sent' }); return { released: true, docRoot: this.docs.root() }; }
      // คำตอบเป็นข้อผิดพลาดของเว็บ: เว็บอาจปลดให้แล้วก่อนจะล้ม ถามผู้ถือสิทธิ์จริงก่อนบอกผล ไม่ถือว่าไม่สำเร็จ
      if (!/^(NOT_SYNCED|FORBIDDEN|NOT_ALLOWED|MUST_CHANGE)$/.test(e.code) && !e.sessionDead) {
        const h = await this._stillMain(c.device); if (h === false) { const bk = this._backupNow('handover'); this._markReleased({ by: 'sent' }); return { released: true, docRoot: this.docs.root(), backup: bk }; }
        if (h === null) throw new GatewayError('PENDING_RELEASE', 'เว็บยังไม่ยืนยันว่าส่งต่อแล้ว เครื่องนี้หยุดออกเลขไว้ก่อน แล้วจะตรวจกับเว็บเองทุกนาที (กดส่งต่ออีกครั้งก็ได้)');
        this.main.setMeta('releasing', null); this.main.save(); this._set({}); throw new GatewayError(e.code, 'เว็บยังส่งต่อให้ไม่ได้ (' + e.message + ') เครื่องนี้ยังเป็นเครื่องหลักและออกเลขได้ตามเดิม กดส่งต่ออีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ');
      }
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
    if (!c || this.isReleased()) return; if (info.by === 'sent') info = { by: this.state.user ? this.state.user.username : '' };
    const r = Object.assign({ at: new Date().toISOString(), device: c.device }, info), multi = this.machine.has('draft'); if (info.by === 'web' && multi) try { this.machine.collectLate(); } catch (e) { /* ข้อมูลยังอยู่ในเครื่องครบ */ }
    const q = this.machine.st.right, to = (this.main.meta('releasing', null) || {}).to || ''; if (q && q.holder && q.holder.device_id === c.device) this.machine.put({ right: Object.assign({}, q, { holder: null, reserved_for: to, request: null }) }); // สถานะที่จำไว้ต้องไม่บอกว่าเครื่องนี้ยังถือสิทธิ์อยู่ (เน็ตช้า คำตอบใหม่มาช้ากว่าการส่งต่อ)
    this.main.setMeta('released', r); this.main.setMeta('releasing', null); this.main.save();
    this._writeJson('released.json', r);
    if (this._pushTimer) clearTimeout(this._pushTimer);
    this._stopHeartbeat();
    if (this.local) this.local.token = '';
    this.local = null;
    if (multi && this.store && this.state.user) return this._toOther(r); // ทำงานต่อที่เครื่องนี้ได้ทันที กรอกงานเป็นร่าง
    this._clearSession();
    if (this.store) { this.store.close(); this.store = null; }
    this._set({ screen: 'login', user: null, error: '', warning: '', notice: r.by === 'web'
      ? 'เครื่องนี้ไม่ใช่เครื่องหลักแล้ว (ผู้ดูแลส่งต่อไปเครื่องอื่น) ข้อมูลยังอยู่ในเครื่อง เข้าระบบเมื่อมีอินเทอร์เน็ตเพื่อดูข้อมูลล่าสุด'
      : 'ส่งต่อเครื่องหลักแล้ว เครื่องนี้ดูข้อมูลได้อย่างเดียว กด "ย้ายข้อมูลลงเครื่องนี้" ที่เครื่องใหม่ได้' });
  }
  /** จากเครื่องหลักเป็นเครื่องทั่วไปโดยไม่ต้องเข้าสู่ระบบใหม่: ใช้บัตรผ่านของเว็บที่เชื่อมเบื้องหลังไว้ */
  _toOther(r) {
    const u = this.state.user, rl = this.remote._read(), token = rl.username === u.username && this.remote.linked() ? this.remote._gw().token : '';
    this._gateway().token = token; this._writeJson('session.json', { username: u.username, token: this.box.encrypt(token), user: u, near: true });
    this.store.set('data_version', ''); this.machine._inAt = 0; this._set({ ask: null, info: r.by === 'web' ? 'เครื่องนี้ไม่ได้ถือสิทธิ์ออกเลขแล้ว กรอกงานเป็นร่างได้ตามปกติ' : 'ส่งสิทธิ์ออกเลขแล้ว เครื่องนี้กรอกงานเป็นร่างได้ตามปกติ' });
    this._startHeartbeat(); this._bg = this.heartbeat().catch(() => {});
  }
  /** ผู้ดูแลปิดเครื่องนี้บนเว็บ: กลับหน้าเข้าสู่ระบบ ข้อมูลในเครื่องไม่ลบ */
  _deviceOff(msg) { if (this.isLocal()) return; this._stopHeartbeat(); this._clearSession(); if (this.store) { this.store.close(); this.store = null; } this._set({ screen: 'login', user: null, error: msg || 'ผู้ดูแลระบบปิดการใช้งานเครื่องนี้' }); }
  /** เครื่องหลักเดิมเสียจนเปิดไม่ได้: ผู้ดูแลปลดจากเครื่องใหม่ (งานที่เครื่องเดิมยังไม่ส่งจะไม่ตามมา) */
  async forceRelease() {
    if (this.isLocal()) throw new GatewayError('ALREADY', 'เครื่องนี้เป็นเครื่องหลักอยู่แล้ว');
    if (!this.isAdmin()) throw new GatewayError('FORBIDDEN', 'ปลดเครื่องหลักได้เฉพาะบัญชีผู้ดูแลระบบ');
    try { return (await this._guard(() => this._gateway().call('push_rows', { op: 'release', force: true }))).data || {}; } catch (e) { if (e.offline || e.sessionDead || e.code !== 'SERVER') throw e; return { released: true, unsure: true }; } // เว็บรุ่นเดิมปลดแล้วจึงแจ้งข้อผิดพลาด: กดย้ายข้อมูลต่อได้ ถ้ายังไม่ปลดเว็บจะบอกเองว่ามีเครื่องอื่นถืออยู่
  }
  _openLocal() {
    if (!this.local && this.isLocal()) {
      this.local = new LocalGateway({ main: this.main, now: this.nowMs, remote: this.remote, backup: () => this._backupNow('db-edit'), onWrite: (names) => { this.state.savedAt = new Date().toISOString(); this.machine.noteNumbers(names); this._schedulePush(); } });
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
        this.machine.bind(m); this._openLocal(); if (this.isLocal()) this.machine.checkNumbers();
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
  /** เครื่องอื่นที่ใช้บัญชีนี้อยู่: นับเป็นเครื่อง ไม่นับการเข้าสู่ระบบซ้ำของเครื่องเดียวกัน และไม่นับเครื่องนี้ */
  _others(list) {
    if (!Array.isArray(list)) return; const me = String(this.settings.deviceName || '').trim().toLowerCase(), id = this.main && this.main.meta('device_id', ''), seen = {}, out = [];
    list.forEach((o) => { const n = String(o.device_name || o.name || '').trim(), k = n.toLowerCase(); if (!n || k === me || (id && o.device_id === id) || seen[k]) return; seen[k] = 1; out.push(n); });
    if (String(out) !== String(this.state.others || '')) this._set({ others: out });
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

  /** ดูข้อมูลทั้งฐานที่เครื่องซึ่งไม่ใช่เครื่องหลัก: อ่านอย่างเดียว ไม่ผ่านการบันทึกใด ๆ */
  viewCall(action, p) { if (!this.machine.viewable()) throw new GatewayError('NOT_YET', 'เครื่องนี้ยังไม่มีสำเนาข้อมูลส่วนนี้ กดอัปเดตข้อมูลที่ ตั้งค่า > เครื่องหลักและการออกเลข ขณะเชื่อมต่ออินเทอร์เน็ต'); return this._authGw().view(action, p, this.state.user); }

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
  /** opt.g = ใช้บัตรผ่านของผู้ดูแลที่กรอกให้ (ปลดเครื่องเสีย หรือเครื่องใหม่ที่เว็บยังไม่อนุญาตให้ออกเลข) */
  migrateAll(opt) { return this.act.run('migrate', 'รับข้อมูลทั้งหมดและสิทธิ์ออกเลขมาที่เครื่องนี้', () => this._migrateAll(opt || {}), { long: true }); }
  async _migrateAll(opt) {
    if (!this.store) throw new GatewayError('NO_SESSION', 'เข้าสู่ระบบก่อน แล้วจึงย้ายข้อมูล');
    await this.ensureMain();
    if (this.isLocal()) throw new GatewayError('ALREADY', 'เครื่องนี้เป็นเครื่องหลักอยู่แล้ว ข้อมูลในเครื่องใหม่กว่าเว็บ จึงไม่ย้ายทับ');
    const multi = this.machine.has('right');
    if (!this.isAdmin() && !opt.g && !(multi && this.machine.st.can && this.proc.canWrite())) throw new GatewayError(multi ? 'NEED_ADMIN' : 'FORBIDDEN', multi ? 'เครื่องนี้ยังไม่ได้รับอนุญาตให้ออกเลข ต้องใช้บัญชีผู้ดูแลระบบ' : 'ย้ายข้อมูลลงเครื่องได้เฉพาะผู้ดูแลระบบ');
    if (multi) { await this.machine.pushAccounts().catch(() => {}); await this.machine.sendDrafts(); }
    const keepUsers = this.machine.pending(), mineRows = this.main.rows('AppUsers').filter((r) => keepUsers.indexOf(r.username) >= 0);
    // งานที่ยังรอส่ง: ส่งขึ้นเว็บให้หมดก่อน (ไม่ทิ้ง) — ส่งไม่หมดก็ยังไม่ย้าย งานยังอยู่ในเครื่องครบ
    await this._guard(() => this.proc.flush());
    if (this.proc.pendingIds().size) throw new GatewayError('PENDING', 'ยังมีงานรอส่งขึ้นเว็บ ' + this.proc.pendingIds().size + ' งานที่ส่งไม่ผ่าน ดูรายการที่แจ้งไว้ก่อน แล้วจึงย้าย (งานยังอยู่ในเครื่องครบ)');
    const before = this.main.meta('migrated_at', '') ? this._backupNow('before-migrate') : null;
    const device = this.machine.id();
    // รับข้อมูลทุกตาราง + ให้เว็บหยุดออกเลขและบันทึกงานเอง (เครื่องนี้เป็นตัวหลักนับจากนี้)
    let r;
    const ask = { claim: true, device, device_name: this.settings.deviceName };
    if (opt.force && this.machine.has('claim_force')) Object.assign(ask, { force: true, last_numbers: opt.force });
    // อินเทอร์เน็ตขาดระหว่างรับข้อมูล: เว็บอาจให้สิทธิ์เครื่องนี้แล้ว ขอซ้ำจากเครื่องเดิมได้ผลเดิม จึงลองใหม่เองก่อนแจ้ง
    const once = () => (opt.g ? opt.g.call('export_all', ask, { timeoutMs: 240000 }) : this._guard(() => this._gateway().call('export_all', ask, { timeoutMs: 240000 })));
    try { for (let i = 0; ; i++) { try { r = await once(); break; } catch (e) { if (!e.offline || !multi || i >= 2) throw e; await new Promise((k) => setTimeout(k, this.retryMs === undefined ? 3000 * (i + 1) : this.retryMs)); } } }
    catch (e) {
      if (multi && e.offline) { this.machine.put({ taking: new Date().toISOString() }); throw new GatewayError(e.code, 'อินเทอร์เน็ตขาดระหว่างรับข้อมูล ยังไม่มีเลขหรืองานใดเสียหาย เชื่อมต่ออินเทอร์เน็ตแล้วกด “ลองอีกครั้ง” (โปรแกรมจะลองต่อเองทุกนาทีด้วย)'); }
      if (multi && e.code === 'RESERVED') throw new GatewayError('RESERVED', 'เครื่องหลักเดิมคืนสิทธิ์ให้เครื่องอื่นไว้ รอเครื่องนั้นรับก่อน หรือให้ผู้ดูแลระบบยกเลิกบนเว็บ');
      if (multi && e.code === 'NOT_ALLOWED') throw new GatewayError('NOT_ALLOWED', 'มีเครื่องที่ออกเลขได้ครบ 2 เครื่องแล้ว ผู้ดูแลระบบเอาเครื่องที่ไม่ใช้ออกบนเว็บ (ตั้งค่า > เครื่องที่ออกเลขได้) แล้วกดลองอีกครั้ง');
      if (multi && e.code === 'CLAIMED') throw new GatewayError('CLAIMED', 'มีเครื่องอื่นถือสิทธิ์ออกเลขอยู่ ขอสิทธิ์จากเครื่องนั้นก่อน');
      if (e.code === 'CLAIMED') throw new GatewayError('CLAIMED', 'มีเครื่องอื่นเป็นเครื่องหลักอยู่ ที่เครื่องเดิมกด "ส่งต่อเครื่องหลัก" ก่อน (ตั้งค่า > ข้อมูลในเครื่อง) หรือถ้าเครื่องเดิมชำรุดจนเปิดไม่ได้ กด "ปลดเครื่องหลักเดิมที่เปิดไม่ได้"');
      throw e;
    }
    if (!r.data || !r.data.claimed) throw new GatewayError('OLD_SERVER', 'เว็บรุ่นนี้ยังให้เครื่องเป็นเครื่องหลักไม่ได้ กรุณาแจ้งผู้ดูแลระบบ');
    const verify = this.main.importAll(r.data, { username: this.state.user.username, device: this.settings.deviceName, keep: require('./local/remote-link').STOCK_TABLES });
    if (!verify.ok) { this.main.save(); throw new GatewayError('VERIFY', 'จำนวนแถวที่รับมาไม่ตรงกับเว็บ ยังไม่สลับมาใช้ในเครื่อง ลองย้ายใหม่อีกครั้ง'); }
    if (mineRows.length) { const t = this.main.tables().find((x) => x.name === 'AppUsers'), rows = this.main.rows('AppUsers'); mineRows.forEach((x) => { if (!rows.some((y) => y.username === x.username)) rows.push(x); }); this.main.writeTables({ AppUsers: { cols: t.cols.concat(Object.keys(mineRows[0]).filter((c) => t.cols.indexOf(c) < 0)), rows } }); } // บัญชีที่สร้างในเครื่องและเว็บยังไม่ได้รับ
    this.main.setMeta('claimed', { at: new Date().toISOString(), device, by: this.state.user.username }); this.main.setMeta('prev_main', r.data.prev || null); this.main.setMeta('late', null); this.main.setMeta('inbox', null); this.machine.in = null;
    if (multi) { const rv = {}; this.main.rows('Procurement').forEach((p) => { rv[p.proc_id] = Number(p.rev) || 0; }); this.main.setMeta('pushed_rev', rv); this.machine.setCaps(r.data.caps); this.machine.put({ can: true, taking: '', right: Object.assign({}, this.machine.st.right, { holder: { device_id: device, name: this.settings.deviceName }, reserved_for: '', request: null }) }); }
    this.main.setMeta('released', null); this.main.setMeta('releasing', null);
    try { fs.unlinkSync(path.join(this.dataDir, 'released.json')); } catch (e) { /* ไม่มี */ }
    this.main.setMeta('push_dirty', {}); this.main.setMeta('item_wait', {});
    this.main.save();
    // สลับมาใช้ประตูในเครื่อง: ผู้ที่ล็อกอินอยู่ใช้ต่อได้เลย บัตรผ่านของเว็บเก็บไว้ใช้ส่งข้อมูลเบื้องหลัง
    const remoteToken = this.gw ? this.gw.token : '';
    this._stopHeartbeat();
    this._openLocal();
    this._auth = null; if (remoteToken) this.remote.adopt(this.state.user.username, remoteToken); if (multi) { this.remote.st.caps = r.data.caps || []; this.machine.applyFix(); this.machine.noteNumbers(); }
    const ls = this.local.sessionFor(this.state.user.username, this.settings.deviceName);
    this._writeJson('session.json', { username: ls.user.username, token: this.box.encrypt(ls.token), session_id: ls.session_id, user: ls.user, local: true });
    this._set({ user: ls.user, online: null, warning: this._warn(''), error: '' });
    this.store.set('data_version', '');
    await this.sync({ full: true }); this.machine._inAt = 0; if (multi) this._bg = this.remote.tick().catch(() => {}).then(() => this._set({}));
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
    this._set({ user: d.user, warning: this._warn(''), error: '', screen: d.must_change ? 'must_change' : 'main' }); this._rememberUser(d.user.username);
    this.refreshOutboxState();
    if (!d.must_change) { await this.sync(); this._startHeartbeat(); }
  }

  backupNow() { const a = this.act.start('backup', 'สำรองข้อมูลไว้ในเครื่อง'); let n; try { n = this.backups.snapshot('manual'); } catch (e) { a.bad(e.message); throw e; } if (!n) { a.drop('ยังไม่มีข้อมูลให้สำรอง'); throw new GatewayError('NOTHING', 'ยังไม่มีไฟล์ข้อมูลในเครื่องให้สำรอง'); } a.ok(); return n; }

  _gateway() {
    if (this._openLocal()) return this.local;
    if (!this.gw || this.gw.url !== this.settings.gatewayUrl) this.gw = new Gateway({ url: this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal });
    this.gw.soft = this.machine.has('accounts');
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
    const s0 = this.session(); if (s0 && s0.username) this._rememberUser(s0.username);
    if (s0 && s0.local && this.machine.has('accounts')) { this._writeJson('session.json', { username: s0.username, token: this.box.encrypt(''), user: s0.user, near: true }); s0.local = false; } // เคยเป็นเครื่องหลัก: ใช้งานต่อเป็นเครื่องทั่วไป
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
    const s = this.session(); if (s && s.username) this._rememberUser(s.username);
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
      const go = () => this.local.call('login', { username, password, device: this.settings.deviceName }); let r;
      try { r = await go(); } catch (e) { if (!/^(BAD_LOGIN|LOCKED)$/.test(e.code) || this._readOnlyErr() || !(await this._webReset(username, password) || await this._webNewer(username, password))) throw e; r = await go(); }
      await this._afterLocalLogin(r.data);
      this.remote.loginBackground(r.data.user.username, password, this.settings.deviceName); // เบื้องหลัง ไม่ต้องรอ
      return this.getState();
    }
    // เครื่องทั่วไป: ตรวจรหัสในเครื่องก่อน เข้าได้ทันทีแม้ไม่มีอินเทอร์เน็ต แล้วเชื่อมกับเว็บเบื้องหลัง
    await this.ensureMain();
    if (this.machine.has('accounts') && this.settings.gatewayUrl && this._authGw().known(username)) {
      let r = null, bad = null; try { r = (await this._authGw().call('login', { username, password, device: this.settings.deviceName })).data; } catch (e) { if (e.code !== 'BAD_LOGIN' && e.code !== 'LOCKED') throw e; bad = e; }
      if (r && !r.must_change) return this._nearLogin(r.user, password);
      try { return await this._webLogin(username, password); } catch (e) { if (e.offline) throw r ? new GatewayError('OFFLINE', 'บัญชีนี้ต้องตั้งรหัสผ่านใหม่ก่อน เชื่อมต่ออินเทอร์เน็ตแล้วเข้าสู่ระบบอีกครั้ง') : bad; throw e; }
    }
    try { return await this._webLogin(username, password); } catch (e) { if (e.offline) throw new GatewayError('FIRST_ONLINE', 'เชื่อมต่อเว็บไม่ได้ ' + (this.main.hasTable('AppUsers') ? 'เครื่องนี้ยังไม่มีข้อมูลของบัญชีนี้' : 'เครื่องนี้ใช้เป็นครั้งแรก') + ' เชื่อมต่ออินเทอร์เน็ตแล้วเข้าสู่ระบบอีกครั้ง'); throw e; }
  }
  /** เข้าด้วยบัญชีที่เก็บในเครื่อง · บัตรผ่านของเว็บขอเบื้องหลัง ไม่มีอินเทอร์เน็ตก็ลองใหม่ทุกนาทีจนกว่าจะได้ */
  async _nearLogin(user, password) {
    this._gateway().token = ''; this._writeJson('session.json', { username: user.username, token: this.box.encrypt(''), user, near: true });
    if (this.store) this.store.close(); this.store = await this._openStore(user.username); this.machine.seed(false, user);
    this._set({ user, warning: this._warn(''), error: '', screen: 'main', lastSync: this.store.get('last_sync', '') }); this._rememberUser(user.username); this.refreshOutboxState();
    this._pw = { username: user.username, password }; this._bg = this._linkWeb().then(() => this.heartbeat()).catch(() => {}); this._startHeartbeat(); return this.getState();
  }
  async _linkWeb() {
    const p = this._pw, g = this._gateway(); if (!p || g.token || this.isLocal()) return false; if (this.machine.pending().length) await this.machine.pushAccounts().catch(() => {});
    try {
      const d = (await g.login(p.username, p.password, this.settings.deviceName, await this.machine.ident())).data; if (this._pw !== p) { g.token = ''; return false; } this._pw = null; this.machine.onLogin(d);
      if (d.must_change) { g.token = ''; return false; }
      const s = this.session(); if (s) this._writeJson('session.json', Object.assign(s, { token: this.box.encrypt(d.token), session_id: d.session_id, user: d.user })); this._set({ user: d.user, online: true }); return true;
    } catch (e) {
      if (e.offline) { this._set({ online: false }); return false; } if (e.code !== 'WAIT' && e.code !== 'RATE_LIMIT') this._pw = null;
      if (e.code === 'BAD_LOGIN' && this.machine.pending().indexOf(p.username) < 0) this._set({ warning: this._warn('รหัสผ่านของบัญชีนี้เปลี่ยนบนเว็บแล้ว ออกจากระบบแล้วเข้าใหม่ด้วยรหัสใหม่ จึงจะรับส่งข้อมูลกับเว็บได้') });
      else if (e.code === 'DEVICE_OFF') this._deviceOff(e.message); return false;
    }
  }
  async _webLogin(username, password) {
    const g = this._gateway();
    const r = await g.login(accounts.norm(username), password, this.settings.deviceName, await this.machine.ident());
    const d = r.data; this.machine.onLogin(d); g.soft = this.machine.has('accounts');
    this._writeJson('session.json', { username: d.user.username, token: this.box.encrypt(d.token), session_id: d.session_id, user: d.user, at: r.serverTime });
    if (this.store) this.store.close();
    this.store = await this._openStore(d.user.username);
    this._set({ user: d.user, warning: this._warn(''), screen: d.must_change ? 'must_change' : 'main' });
    this.refreshOutboxState();
    this._rememberUser(d.user.username);
    if (!d.must_change) { await this.sync(); this._startHeartbeat(); if (this.machine.has('accounts')) { this.machine.put({ updAt: 0 }); this._bg = this.machine.otherTick().catch(() => {}); } }
    return this.getState();
  }

  /** จำชื่อผู้ใช้ล่าสุดของเครื่องนี้ไว้เติมในหน้าเข้าสู่ระบบ (เครื่องที่ใช้ร่วมกันและตั้งให้ล้างข้อมูลเมื่อออก = ไม่จำ) */
  _rememberUser(u) { const v = this.settings.clearOnLogout ? '' : String(u || ''); if ((this.settings.lastUser || '') !== v) this.saveSettings({ lastUser: v }).catch(() => {}); }

  /**
   * ลืมรหัสและไม่มีรหัสกู้คืน บนเครื่องหลัก: ผู้ดูแลกดรีเซ็ตรหัสในเว็บแล้ว ใช้รหัสชั่วคราวนั้นเข้าเครื่องนี้ได้ (ต้องมีอินเทอร์เน็ต)
   * รับเฉพาะรหัสที่เว็บยืนยันว่าเป็นรหัสชั่วคราวซึ่งยังไม่เคยใช้ในเครื่องนี้ · เข้าแล้วต้องตั้งรหัสใหม่ทันที · คืน true เมื่อรับแล้ว
   */
  async _webReset(username, password) {
    let g = null;
    try {
      g = new Gateway({ url: this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal, timeoutMs: 15000 });
      const d = (await g.login(username, password, this.settings.deviceName)).data;
      if (d.must_change === true && (await this.local.call('web_reset', { username, password })).data.ok) { this._webTemp = { username: d.user.username, g }; return true; }
      g.logout().catch(() => {}); return false;
    } catch (e) { return false; }
  }

  /** รหัสที่เพิ่งตั้งบนเว็บและยังไม่ถึงเครื่องนี้: เว็บยืนยันรหัสแล้วจึงรับบัญชีล่าสุดลงเครื่อง (ใช้รหัสที่ตั้งทีหลังเท่านั้น) */
  async _webNewer(username, password) {
    if (!this.machine.has('accounts')) return false;
    try { const g = new Gateway({ url: this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal, timeoutMs: 15000 }), d = (await g.login(accounts.norm(username), password, this.settings.deviceName, await this.machine.ident())).data; this.machine.onLogin(d); if (d.must_change) return false; const was = this.main.rows('AppUsers').find((x) => x.username === d.user.username) || {}; await this.machine.update(); g.logout().catch(() => {}); const now = this.main.rows('AppUsers').find((x) => x.username === d.user.username) || {}; return now.pw_hash !== was.pw_hash; } catch (e) { return false; }
  }

  // ---------------- หน้าเข้าสู่ระบบ: อัปเดตข้อมูล สร้างบัญชี ----------------
  /** ปุ่ม "อัปเดตข้อมูล" · เครื่องใหม่ที่เว็บยังไม่รู้จัก ใช้ชื่อผู้ใช้และรหัสผ่านที่กรอกไว้ยืนยันตัวตนครั้งแรก */
  async updateData(username, password) {
    await this.ensureMain(); if (!this.settings.gatewayUrl) throw new GatewayError('NO_URL', 'ยังไม่ได้ตั้งลิงก์เชื่อมกับเว็บ กด ตั้งค่า มุมขวาบน');
    if (!this.machine.st.enrolled && username && password) { const g = new Gateway({ url: this.settings.gatewayUrl, fetch: this.fetch, allowLocal: this.allowLocal }), d = (await g.login(accounts.norm(username), password, this.settings.deviceName, await this.machine.ident())).data; this.machine.onLogin(d); g.logout().catch(() => {}); if (d.must_change) throw new GatewayError('MUST_CHANGE', 'บัญชีนี้ต้องตั้งรหัสผ่านใหม่ก่อน กดเข้าสู่ระบบ'); if (!this.machine.has('accounts')) throw new GatewayError('OLD_SERVER', 'เว็บรุ่นนี้ยังไม่มีการอัปเดตข้อมูลจากหน้านี้ เข้าสู่ระบบตามปกติได้'); }
    const r = await this.machine.update(); if (this.isLocal() && this.remote.linked()) { await this.remote.tick(true); this._set({}); } return r;
  }
  async accountNew(o) {
    await this.ensureMain(); if (this.isLocal() && this._readOnlyErr()) throw this._readOnlyErr();
    const r = this._authGw().userAdd(o || {}); if (this.settings.gatewayUrl) this._bg = this.machine.pushAccounts().catch(() => {}).then(() => this._set({})); return Object.assign(r, { ready: this.isLocal() || !!this.machine.shared() });
  }
  /** ชื่อผู้ใช้ซ้ำกับคนอื่นบนเว็บ: เปลี่ยนชื่อผู้ใช้ของบัญชีที่กำลังใช้อยู่ งานและร่างในเครื่องตามไปด้วย */
  async accountRename(to) {
    const u = this.state.user, from = u.username, r = this._authGw().userRename(from, to), f = this.store.file; this.store.close(); this.store = null; const { profileKey } = require('./store'), nf = path.join(path.dirname(f), 'procure-' + profileKey(this.settings.gatewayUrl, r.username) + '.sqlite'); if (!fs.existsSync(nf)) fs.renameSync(f, nf);
    this.store = await this._openStore(r.username); const s = this.session(); s.username = r.username; s.user = Object.assign({}, s.user, { username: r.username }); this._writeJson('session.json', s); this._set({ user: s.user }); this._rememberUser(r.username); this._bg = this.machine.pushAccounts().catch(() => {}).then(() => this._set({})); return this.getState();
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
    if (!this.isLocal() && this.machine.has('accounts') && !this._gateway().token) throw new GatewayError('OFFLINE', 'เปลี่ยนรหัสผ่านที่เครื่องนี้ต้องเชื่อมต่ออินเทอร์เน็ต');
    if (String(newPw || '').length < 8) throw new GatewayError('WEAK_PASSWORD', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
    if (this.isLocal() && this._readOnlyErr()) throw this._readOnlyErr();
    await this._guard(() => this._gateway().call('change_password', { old_password: oldPw, new_password: newPw }));
    const t = this._webTemp; this._webTemp = null; // เข้ามาด้วยรหัสชั่วคราวจากเว็บ: ตั้งรหัสใหม่บนเว็บให้ตรงกัน แล้วเชื่อมกับเว็บต่อ
    if (t && this.isLocal() && this.state.user && t.username === this.state.user.username) t.g.changePassword(oldPw, newPw).then(() => { this.remote.adopt(t.username, t.g.token); return this.remote.tick(); }).catch(() => {});
    const s = this.session();
    s.user = Object.assign({}, s.user, { must_change: false });
    this._writeJson('session.json', s);
    this._set({ user: s.user, screen: 'main' }); if (!this.isLocal() && this.machine.has('accounts')) { this.machine.put({ updAt: 0 }); this._bg = this.machine.otherTick().catch(() => {}); }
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
      this._others(pd.others);
      this._set({ warning: this._warn(''), serverVersion: pd.version || this.state.serverVersion, user: pd.user || this.state.user });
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
      this.lastPullMs = Date.now(); this.machine.resolve();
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
      await this.remote.tick(); await this.machine.uploads().catch(() => {}); this._set({}); return;
    } // งานเบื้องหลังกับเว็บ ไม่กระทบหน้าจอ
    if (this._pw) await this._linkWeb();
    if (this.machine.draftMode() && this._gateway().token) await this.machine.otherTick().catch(() => {}); if (this.isLocal()) return;
    try {
      const r = await this._guard(() => this._gateway().call('ping'));
      const pd = r.data || {}; this._others(pd.others); if (pd.caps) { const had = this.machine.draftMode(); this.machine.setCaps(pd.caps); if (!had && this.machine.draftMode()) { await this.machine.otherTick().catch(() => {}); this._set({}); } } // เว็บขึ้นรุ่นใหม่ระหว่างที่เปิดโปรแกรมอยู่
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
    this._webTemp = null; this._pw = null; this._set({ ask: null, info: '', others: [], screen: 'login', user: null, warning: '', error: '', lastSync: '' });
    return silent ? null : this.getState();
  }

  listProcs(opt) { return this.store ? this.store.listProcs(opt) : []; }
  getProc(id) { return this.store ? this.store.getProc(id) : null; }
  getRef() { return this.store ? { ref: this.store.get('ref', null), meta: this.store.get('meta', null) } : { ref: null, meta: null }; }
  shutdown() { this._stopHeartbeat(); this.machine.stop(); this._pw = null; if (this._pushTimer) clearTimeout(this._pushTimer); if (this._bkTimer) clearTimeout(this._bkTimer); this._bkTimer = null; if (this._bkDirty && this.main) this._backupNow('close'); if (this.store) this.store.close(); this.store = null; if (this.main) this.main.close(); this.main = null; }
}

module.exports = { Client, stampMinus };
