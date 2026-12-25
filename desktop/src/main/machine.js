'use strict';
/**
 * machine.js — ตัวตนของเครื่องและการทำงานหลายเครื่อง (0.18) คำสั่งของเว็บอยู่ใน v0.18/gateway.md
 * - เครื่องที่ถือสิทธิ์ออกเลข = เครื่องหลัก มีได้ทีละเครื่อง สิทธิ์ย้ายพร้อมข้อมูลทั้งฐาน (คืนเอง → รับต่อ) เลขจึงต่อกันและไม่ซ้ำ
 * - เครื่องอื่น: เข้าใช้ได้แม้ไม่มีอินเทอร์เน็ต กรอกงานเป็นร่าง ออกเลขไม่ได้ ร่างส่งถึงเครื่องหลักเมื่อมีอินเทอร์เน็ต
 * - เว็บรุ่นที่ยังไม่มีคำสั่งเหล่านี้ (caps) โปรแกรมทำงานแบบ 0.17
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Gateway, GatewayError } = require('./gateway');
const accounts = require('./local/accounts');

const INBOX_MS = 2 * 60000, WAIT_MS = 10000, WAIT_MAX = 10 * 60000, UP_SETTLE = 60000, UP_MAX = 10 * 1024 * 1024;
const err = (c, m, x) => new GatewayError(c, m, x);
const hex = (n) => crypto.randomBytes(n).toString('hex');
const objs = (t) => (Array.isArray(t) ? t : ((t && t.rows) || []).map((r) => { const o = {}; t.cols.forEach((c, i) => { o[c] = r[i]; }); return o; }));
const clone = (o) => JSON.parse(JSON.stringify(o));
const isDraftId = (id) => /^L\d+$/.test(String(id || ''));

class Machine {
  constructor(client, opt) {
    this.c = client; this.machineId = (opt && opt.machineId) || '';
    this.st = Object.assign({ caps: [], right: null, counters: [], at: '', enrolled: false }, client._readJson('machine.json', {}));
    this.up = client._readJson('doc-up.json', {}); this.ups = { wait: 0, last: '', error: '' };
  }
  now() { return this.c._nowMs(); }
  put(p) { Object.assign(this.st, p); this.c._writeJson('machine.json', this.st); }
  has(cap) { return this.st.caps.indexOf(cap) >= 0; }
  setCaps(list) { if (Array.isArray(list) && String(list) !== String(this.st.caps)) this.put({ caps: list }); }

  // ---------------- ตัวตน ----------------
  async ident() { const m = await this.c.ensureMain(); return { device_id: this.id(m), device_key: this.key() }; }
  id(m) { m = m || this.c.main; let d = m.meta('device_id', ''); if (!d) { d = 'M' + hex(8); m.setMeta('device_id', d); m.save(); } return d; }
  key() {
    if (this._key) return this._key; let k = ''; try { k = this.st.key ? this.c.box.decrypt(this.st.key) : ''; } catch (e) { k = ''; }
    if (!/^[0-9a-f]{64}$/.test(k)) { k = hex(32); this.put({ key: this.c.box.encrypt(k), enrolled: false }); }
    return (this._key = k);
  }
  /** ผลการเข้าสู่ระบบกับเว็บ: เครื่องนี้ขึ้นทะเบียนแล้วหรือยัง */
  onLogin(d) { if (!d) return; this.setCaps(d.caps); if (d.device && d.device.status === 'active') this.put({ enrolled: true, can: !!d.device.can_number }); }
  /**
   * โฟลเดอร์ข้อมูลถูกคัดลอกมาจากเครื่องอื่น (รหัสของ Windows ไม่ตรง): ถือเป็นคนละเครื่อง ไม่ให้ออกเลขพร้อมกันสองเครื่อง
   */
  bind(m) {
    if (!this.machineId) return; const b = m.meta('bind', '');
    if (!b) { m.setMeta('bind', this.machineId); return; }
    if (b === this.machineId) return;
    const c = m.meta('claimed', null), old = m.meta('device_id', ''); m.setMeta('bind', this.machineId);
    if (c && !m.meta('released', null)) { const r = { at: new Date().toISOString(), device: c.device, by: 'copy' }; m.setMeta('released', r); this.c._writeJson('released.json', r); this.c.localNote = 'ข้อมูลชุดนี้คัดลอกมาจากเครื่องอื่น เครื่องนี้จึงยังออกเลขไม่ได้ ตั้งเป็นเครื่องหลักได้ที่ ตั้งค่า > เครื่องหลักและการออกเลข'; }
    if (old) m.setMeta('device_id', ''); this._key = ''; this.put({ key: '', enrolled: false, right: null }); m.save();
  }

  _gw(ms) { const c = this.c; if (!c.settings.gatewayUrl) throw err('OFFLINE', 'ยังไม่ได้ตั้งลิงก์ของเว็บ'); return new Gateway({ url: c.settings.gatewayUrl, fetch: c.fetch, allowLocal: c.allowLocal, timeoutMs: ms || 60000 }); }
  async dev(op, p) {
    const id = await this.ident();
    try { return (await this._gw().call('device', Object.assign({ op, device: this.c.settings.deviceName, app_version: this.c.appVersion || '' }, id, p || {}))).data; }
    catch (e) {
      if (e.code === 'UNKNOWN_ACTION') throw err('OLD_SERVER', 'เว็บรุ่นนี้ยังไม่มีการอัปเดตข้อมูลจากหน้านี้ เข้าสู่ระบบตามปกติได้');
      if (e.code === 'NOT_ENROLLED' || e.code === 'BAD_DEVICE') { this.put({ enrolled: false }); throw err('NOT_ENROLLED', 'เว็บยังไม่รู้จักเครื่องนี้ เข้าสู่ระบบหนึ่งครั้งขณะเชื่อมต่ออินเทอร์เน็ตด้วยบัญชีที่มีอยู่แล้ว'); }
      if (e.code === 'DEVICE_OFF') this.c._deviceOff(e.message);
      throw e;
    }
  }

  // ---------------- บัญชีและข้อมูลอ้างอิง ----------------
  pending() { const m = this.c.main, w = (m && m.meta('acc_wait', {})) || {}; return Object.keys(w); }
  shared() { return (this.c.main && this.c.main.meta('shared', null)) || null; }
  /** ส่งบัญชีที่สร้างในเครื่องนี้ขึ้นเว็บ · ชื่อซ้ำกับคนอื่น: จำไว้ให้เจ้าของบัญชีเลือกชื่อใหม่ */
  async pushAccounts() {
    const m = await this.c.ensureMain(), w = m.meta('acc_wait', {}) || {}, names = Object.keys(w).filter((u) => !w[u].dup); if (!names.length) return 0;
    const rows = m.rows('AppUsers').filter((r) => names.indexOf(r.username) >= 0), list = rows.map((r) => ({ origin_id: r.origin_id, username: r.username, display_name: r.display_name, person_id: r.person_id || '', pw_hash: r.pw_hash, pw_salt: r.pw_salt, pw_iter: r.pw_iter, pw_at: r.pw_at || r.updated_at, created_at: r.created_at }));
    if (!list.length) return 0;
    if (!this.st.enrolled && !(await this.join())) return 0;
    const res = (await this.dev('account_new', { accounts: list })).results || [];
    const left = m.meta('acc_wait', {}) || {}; let n = 0; const cut = [];
    res.forEach((r) => { const a = list.find((x) => x.origin_id === r.origin_id); if (!a) return; if (r.status === 'duplicate') { left[a.username] = Object.assign({}, left[a.username], { dup: r.username || a.username + '-2' }); return; } delete left[a.username]; n++; if (r.status === 'off') cut.push(a.username); });
    m.setMeta('acc_wait', left); if (cut.length) this._writeUsers(m.rows('AppUsers').map((r) => (cut.indexOf(r.username) >= 0 ? Object.assign(r, { active: 'FALSE' }) : r))); m.save(); return n;
  }
  /** เครื่องที่เว็บยังไม่รู้จัก: ขอขึ้นทะเบียน รอผู้ดูแลอนุมัติบนเว็บ (หรือมีเจ้าหน้าที่เข้าสู่ระบบผ่านอินเทอร์เน็ตที่เครื่องนี้) */
  async join() { const r = await this.dev('join'); this.put({ join: r.status, enrolled: r.status === 'active' }); return r.status === 'active'; }
  _writeUsers(rows) {
    const m = this.c.main, S = require('./local/schema.json').SCHEMA.AppUsers, t = m.tables().find((x) => x.name === 'AppUsers'), cols = (t ? t.cols : S).slice(); S.forEach((c) => { if (cols.indexOf(c) < 0) cols.push(c); });
    m.writeTables({ AppUsers: { cols, rows } }); m.save(); const a = this.c.local || this.c._auth; if (a) a.reload(['AppUsers']); if (this.c._auth && this.c._auth !== a) this.c._auth.reload(['AppUsers']);
  }
  /** ปุ่ม "อัปเดตข้อมูล": บัญชี ข้อมูลอ้างอิง และสิทธิ์ออกเลขล่าสุดจากเว็บ (ไม่ต้องเข้าสู่ระบบ ใช้กุญแจของเครื่อง) */
  update() { return this._upd || (this._upd = this.c.act.run('update', 'อัปเดตบัญชีและข้อมูลจากเว็บ', () => this._update()).finally(() => { this._upd = null; })); }
  async _update() {
    const m = await this.c.ensureMain(); let joinErr = null;
    if (this.pending().length || !this.st.enrolled) await this.pushAccounts().catch((e) => { if (e.offline || e.code === 'OLD_SERVER') throw e; joinErr = e; });
    const sh = this.shared(); let r;
    try { r = await this.dev('update', sh && sh.data_version ? { data_version: sh.data_version } : {}); } catch (e) { throw e.code === 'NOT_ENROLLED' && this.st.join === 'pending' ? err('PENDING', 'ส่งบัญชีให้ผู้ดูแลระบบแล้ว รอผู้ดูแลอนุมัติเครื่องนี้บนเว็บ') : joinErr && joinErr.code !== 'NOT_ENROLLED' ? joinErr : e; }
    this.setCaps(r.caps); const users = objs(r.accounts);
    if (users.length) this._writeUsers(accounts.merge(m.rows('AppUsers'), users, { full: true, pending: this.pending(), wait: m.meta('name_wait', {}) || {} }));
    if (r.ref) m.setMeta('shared', { ref: r.ref, meta: r.meta || (sh && sh.meta) || null, data_version: r.data_version, at: new Date(this.now()).toISOString() });
    m.setMeta('has_accounts', true); m.save(); this.setRight(r.right); this.put({ enrolled: true, at: new Date(this.now()).toISOString(), counters: r.counters || this.st.counters });
    this.seed(); await this.refreshView(true).catch(() => {}); this.c._set({}); return { at: this.st.at, users: users.filter((u) => !accounts.off(u.active)).length, fresh: !!r.ref };
  }
  /** ฐานงานของผู้ใช้ที่ยังไม่มีข้อมูลอ้างอิง (เข้าครั้งแรกในเครื่องนี้ขณะไม่มีอินเทอร์เน็ต): ใช้ชุดที่เครื่องเก็บไว้ */
  seed(force, user) { this.seedJobs(user); const s = this.c.store, sh = this.shared(); if (!s || this.c.isLocal() || !sh || !sh.ref) return false; if (!force && s.get('ref_raw', null) && String(s.get('data_version', '')) === String(sh.data_version)) return false; s.applyPull({ ref: sh.ref, meta: sh.meta, data_version: sh.data_version, procs: [] }); s.set('last_sync', sh.at); s.save(); this.c._set({ lastSync: sh.at }); return true; }

  /** เครื่องที่ไม่ใช่เครื่องหลัก: สำเนาทุกตารางไว้ดูบัญชีวัสดุ ทะเบียนครุภัณฑ์ ทะเบียนพัสดุ และฐานข้อมูล (ดูอย่างเดียว) */
  /** เครื่องที่ยังไม่เคยรับรายการงานขณะเชื่อมต่ออินเทอร์เน็ต: ใช้งานจากสำเนาในเครื่อง (รอบรับข้อมูลถัดไปรับใหม่ทั้งหมด) */
  seedJobs(user) {
    const s = this.c.store, u = user || this.c.state.user; if (!s || !u || this.c.isLocal() || !this.viewable() || s.count() || !(u.roles || []).some((r) => ['officer', 'head', 'admin', 'finance'].includes(r))) return 0;
    const d = this.c._authGw().jobs(); if (d.length) { s.applyPull({ procs: d }); s.save(); } return d.length;
  }
  viewable() { return !this.c.isLocal() && !!(this.c.main && this.c.main.hasTable('Procurement')); }
  async refreshView(force) {
    if (this.c.isLocal() || !this.has('view') || !this.st.enrolled || (!force && this.st.viewAt && this.now() - this.st.viewAt < 10 * 60000)) return false; const m = this.c.main, v = m.meta('view', null) || {};
    if ((m.meta('late', null) || { list: [] }).list.length) return false; // งานที่ยังไม่ถึงเว็บ: เก็บฐานเดิมไว้จนส่งครบ
    const r = (await this._gw(240000).call('export_all', Object.assign({ view: true, data_version: v.data_version || '' }, await this.ident()))).data; this.put({ viewAt: this.now() }); const at = new Date(this.now()).toISOString(); if (r.same) { m.setMeta('view', Object.assign(v, { at })); return false; } if (!r.tables || this.c.isLocal()) return false;
    const w = {}; Object.keys(r.tables).forEach((n) => { if (n !== 'AppUsers') w[n] = { cols: r.tables[n].cols, rows: objs(r.tables[n]) }; }); m.writeTables(w); m.setMeta('view', { data_version: r.data_version, at }); m.save(); if (this.c._auth) this.c._auth.reload(Object.keys(w)); if (this.seedJobs()) this.c._set({ lastSync: at }); else this.c._set({}); return true;
  }
  viewInfo() { const m = this.c.main, v = m && m.meta('view', null); return this.viewable() ? { at: (v && v.at) || (m.meta('released', null) || {}).at || m.meta('migrated_at', '') } : null; }

  // ---------------- สิทธิ์ออกเลข ----------------
  setRight(r) { if (!r) return; this.put({ right: r, can: !!(r.me && r.me.can_number), rightAt: this.now() }); }
  mine() { const r = this.st.right; return !!(r && r.holder && this.c.main && r.holder.device_id === this.id()); }
  /** คำสั่งที่ใช้บัตรผ่านของผู้ใช้: เครื่องหลักใช้บัตรที่เชื่อมเบื้องหลังไว้ */
  async call(action, p) {
    const q = Object.assign({ device_id: (await this.ident()).device_id }, p || {});
    return (this.c.isLocal() ? await this.c.remote.call(action, q) : await this.c._guard(() => this.c._gateway().call(action, q))).data;
  }
  async right(op, p) { const r = await this.call('right', Object.assign({ op }, p || {})); this.setRight(r.right || r); if (r.counters) this.put({ counters: r.counters }); this.c._set({}); return this.st.right; }
  /** เครื่องที่ออกเลขได้ขอสิทธิ์จากเครื่องหลัก แล้วรอ (ตรวจทุก 10 วินาที ไม่เกิน 10 นาที หลังจากนั้นตรวจตามรอบปกติ) */
  async ask(note) {
    const r = await this.right('status'); if (!r.holder && (!r.reserved_for || r.reserved_for === this.id())) return this.take();
    await this.right('request', { note: String(note || '').slice(0, 200) }); this.put({ asked: this.now() }); this._watch(); this.c._set({}); return { waiting: true };
  }
  async unask() { this.put({ asked: 0 }); clearTimeout(this._w); await this.right('cancel').catch((e) => { if (e.code !== 'NOT_FOUND') throw e; }); this.c._set({}); return true; }
  _watch() { clearTimeout(this._w); if (!this.st.asked) return; this._w = setTimeout(() => this.poll().catch(() => {}).then(() => { if (this.st.asked && this.now() - this.st.asked < WAIT_MAX) this._watch(); }), this.waitMs || WAIT_MS); if (this._w.unref) this._w.unref(); }
  /** เครื่องอื่น: ดูสถานะสิทธิ์ · เครื่องเดิมคืนให้เครื่องนี้แล้ว รับต่อทันที */
  async poll() {
    if (this.c.isLocal() || !this.has('right') || this._taking) return null; const r = await this.right('status'), me = this.id();
    if (this.st.asked && !r.request && r.reserved_for !== me && (!r.holder || r.holder.device_id !== me)) { const d = r.denied || {}; this.put({ asked: 0 }); this.c._set({ info: (r.holder ? r.holder.name : 'เครื่องหลัก') + ' ยังไม่ส่งสิทธิ์ออกเลขให้' + (d.note && d.device_id === me ? ': ' + d.note : '') }); }
    if (r.reserved_for === me && !r.holder) return this.take();
    if (r.holder && r.holder.device_id === me) return this.take(); // เว็บให้สิทธิ์เครื่องนี้แล้ว แต่ข้อมูลยังมาไม่ครบ (อินเทอร์เน็ตขาดกลางทาง): รับต่อให้จบ
    if (this.st.taking && !r.holder && !r.reserved_for && this.st.can) return this.take();
    if (this.st.taking && r.holder) this.put({ taking: '' });
    return r;
  }
  /** รับสิทธิ์ออกเลขมาที่เครื่องนี้ พร้อมข้อมูลทั้งฐาน */
  async take() {
    if (this._taking) return this._taking;
    this._taking = (async () => { const r = await this.c.migrateAll(); this.put({ asked: 0 }); clearTimeout(this._w); this.c._set({ info: 'เครื่องนี้เป็นเครื่องหลักแล้ว ออกเลขได้' }); return r; })().finally(() => { this._taking = null; });
    return this._taking;
  }
  /** เครื่องหลัก: ยังไม่ส่งสิทธิ์ให้เครื่องที่ขอ */
  async decline(note) { const r = await this.right('decline', { note: String(note || '').slice(0, 200) }); this.c._set({ ask: null }); return r; }
  /** เครื่องที่ควรได้สิทธิ์คืน: เครื่องหลักก่อนหน้าที่ยังออกเลขได้ */
  back() { const p = this.c.main && this.c.main.meta('prev_main', null); return p && p.device_id && p.device_id !== this.id() && !p.forced ? p : null; }

  /** ปลดเครื่องหลักที่เสีย: ดูเลขล่าสุดบนเว็บก่อน แล้วผู้ดูแลกรอกเลขที่ออกจริงตามทะเบียน */
  async _admin(username, password) {
    const g = this._gw(), r = await g.login(accounts.norm(username), password, this.c.settings.deviceName, await this.ident()); this.onLogin(r.data);
    if (r.data.must_change) throw err('MUST_CHANGE', 'บัญชีนี้ต้องตั้งรหัสผ่านใหม่ก่อน เข้าสู่ระบบด้วยบัญชีนี้หนึ่งครั้ง'); if ((r.data.user.roles || []).indexOf('admin') < 0) { g.logout().catch(() => {}); throw err('FORBIDDEN', 'ต้องใช้บัญชีผู้ดูแลระบบ'); }
    return { g, user: r.data.user.username };
  }
  async brokenInfo(username, password) {
    const a = await this._admin(username, password); this._adm = Object.assign(a, { at: this.now() });
    const r = (await a.g.call('right', { op: 'status', device_id: this.id() })).data; this.setRight(r.right || r); const cs = r.counters || this.st.counters || [];
    const fy = String(((this.shared() || {}).ref || { config: {} }).config && ((this.shared() || {}).ref || { config: {} }).config.fiscal_year_current || (this.c.store && ((this.c.store.get('ref', {}) || {}).config || {}).fiscal_year_current) || '');
    return { holder: this.st.right.holder, series: cs.filter((x) => !fy || Number(x.year) >= Number(fy)).map((x) => ({ key: x.key, year: String(x.year), last_no: Number(x.last_no) || 0 })) };
  }
  async replaceBroken(nums) {
    const a = this._adm; if (!a || this.now() - a.at > 15 * 60000) throw err('AGAIN', 'กรอกบัญชีผู้ดูแลระบบอีกครั้ง'); const list = [];
    (nums || []).forEach((x) => { const n = Number(x.last_no), w = Number(x.web); if (!Number.isInteger(n) || n < 0) throw err('BAD_NO', 'เลขล่าสุดต้องเป็นตัวเลข'); if (n < w) throw err('BAD_NO', 'เลขล่าสุดต้องไม่น้อยกว่า ' + w + ' ซึ่งเว็บรับไว้แล้ว'); list.push({ key: x.key, year: String(x.year), last_no: n }); });
    this.put({ fix: { list, by: a.user, at: new Date(this.now()).toISOString() } });
    // เว็บรุ่นที่ยังไม่รวมเป็นคำสั่งเดียว: ดูผู้ถือก่อนทุกครั้ง ปลดเฉพาะเมื่อยังเป็นเครื่องอื่น (กดซ้ำหลังเน็ตขาดจึงไม่ปลดซ้ำ)
    if (!this.has('claim_force')) { const r = (await a.g.call('right', { op: 'status', device_id: this.id() })).data; this.setRight(r.right || r); const h = this.st.right.holder; if (h && h.device_id !== this.id()) await a.g.call('push_rows', { op: 'release', force: true, last_numbers: list, device: this.id() }).catch(async (e) => { if (e.code !== 'SERVER') throw e; const q = (await a.g.call('right', { op: 'status', device_id: this.id() })).data; this.setRight(q.right || q); if (this.st.right.holder) throw e; }); }
    const r = await this.c.migrateAll({ g: a.g, force: list }); a.g.logout().catch(() => {}); this._adm = null; return r; // ไม่สำเร็จ: เก็บบัญชีผู้ดูแลไว้ 15 นาที ให้กดลองอีกครั้งได้
  }
  /** หลังรับข้อมูลทั้งฐาน: ตัวนับต้องไม่ต่ำกว่าเลขที่ผู้ดูแลยืนยัน และจดเลขที่ออกจากเครื่องเดิมโดยยังไม่มีงานไว้ในสมุดเลข */
  applyFix() {
    const f = this.st.fix, L = this.c.local; if (!f || !L) return; const h = L.host, note = 'ออกที่เครื่องหลักเดิมก่อนเครื่องเสีย ยังไม่มีข้อมูลงาน · ยืนยันโดย ' + f.by;
    L._write(() => f.list.forEach((x) => {
      if (/^[RD]$/.test(x.key)) { const k = 'last_' + x.key + '_' + x.year, r = h.table('StockSetting').rows.find((y) => y.key === k); if (!x.last_no || (r && Number(r.value) >= x.last_no)) return; if (r) h.update('StockSetting', r._row, { value: String(x.last_no) }); else h.append('StockSetting', [{ key: k, value: String(x.last_no) }]); return; }
      const r = h.table('Counter').rows.find((y) => y.counter_key === x.key && String(y.fiscal_year) === x.year), used = {}; h.table('NumberLog').rows.forEach((l) => { if (l.series_key === x.key && String(l.year) === x.year) used[Number(l.no)] = 1; });
      if (r) { if (Number(r.last_no) < x.last_no) h.update('Counter', r._row, { last_no: x.last_no }); } else if (x.last_no) h.append('Counter', [{ counter_key: x.key, fiscal_year: x.year, last_no: x.last_no, prefix: x.key === 'INSPECT_ORDER' ? 'พ' : '', note }]);
      const top = Math.max(0, ...Object.keys(used).map(Number)); for (let n = top + 1; n <= x.last_no && n - top <= 300; n++) h.append('NumberLog', [{ series_key: x.key, year: x.year, no: n, no_text: n + '/' + x.year, proc_id: '', at: L.stamp(), by: f.by, status: 'used', note }]);
    }));
    this.put({ fix: null });
  }

  // ---------------- เลขสูงสุดที่เครื่องนี้ออก (ไฟล์แยก) กันเลขถอยเมื่อเปิดฐานจากสำเนาสำรอง ----------------
  maxima() {
    const m = this.c.main, o = {}, up = (k, n) => { if (n > (o[k] || 0)) o[k] = n; };
    m.rows('Counter').forEach((r) => up(r.counter_key + '|' + r.fiscal_year, Number(r.last_no) || 0));
    m.rows('StockDoc').forEach((r) => { const x = String(r.doc_no).match(/(\d+)\//); if (x && /^[RD]$/.test(r.doc_type)) up(r.doc_type + '|' + r.fiscal_year, Number(x[1])); }); return o;
  }
  noteNumbers(names) { if (names && !names.some((n) => n === 'Counter' || n === 'StockDoc')) return; const c = this.c.main.meta('claimed', null); if (!c) return; try { this.c._writeJson('numbers.json', { device: c.device, at: c.at, max: this.maxima() }); } catch (e) { /* เขียนไม่ได้ ไม่กระทบงาน */ } }
  checkNumbers() {
    const c = this.c.main.meta('claimed', null), f = this.c._readJson('numbers.json', null); if (!c || !f || f.device !== c.device || f.at !== c.at) return 0; const cur = this.maxima(), L = this.c.local; let n = 0;
    const low = Object.keys(f.max || {}).filter((k) => Number(f.max[k]) > (cur[k] || 0)); if (!low.length || !L) return 0;
    L._write(() => low.forEach((k) => { const [key, year] = k.split('|'), v = Number(f.max[k]), h = L.host; n++;
      if (/^[RD]$/.test(key)) { const s = 'last_' + key + '_' + year, r = h.table('StockSetting').rows.find((y) => y.key === s); if (r) h.update('StockSetting', r._row, { value: String(Math.max(v, Number(r.value) || 0)) }); else h.append('StockSetting', [{ key: s, value: String(v) }]); return; }
      const r = h.table('Counter').rows.find((y) => y.counter_key === key && String(y.fiscal_year) === year); if (r) h.update('Counter', r._row, { last_no: v }); else h.append('Counter', [{ counter_key: key, fiscal_year: year, last_no: v, note: 'ตามเลขที่เครื่องนี้ออกล่าสุด' }]); }));
    if (n) this.c._set({ warning: this.c._warn('ข้อมูลที่เปิดเป็นสำเนาก่อนหน้า เลขถัดไปจึงต่อจากเลขที่เครื่องนี้ออกล่าสุด') }); return n;
  }

  // ---------------- ร่างจากเครื่องอื่น ----------------
  /** เครื่องนี้ไม่ใช่เครื่องหลัก และเว็บรับร่างได้: บันทึกงานใหม่เป็นร่าง */
  draftMode() { return !this.c.isLocal() && this.has('draft'); }
  drafts() { return (this.c.store && this.c.store.get('drafts', {})) || {}; }
  _drafts(d) { this.c.store.set('drafts', d); this.c.store.save(); }
  saveDraft(id, payload, job) {
    const d = this.drafts(), x = d[id] || { draft_id: 'D' + hex(8), rev: 0, state: 'new', at: new Date(this.now()).toISOString() };
    if (x.state === 'taken') throw err('TAKEN', 'เครื่องหลักรับงานนี้ไปแล้ว แก้ไขต่อได้ที่เครื่องหลัก');
    x.rev++; x.dirty = true; x.payload = payload; x.title = (job.proc.subject || '').slice(0, 200); d[id] = x; this._drafts(d); this.kick(); this.c._set({}); return x;
  }
  kick() { clearTimeout(this._k); this._k = setTimeout(() => this.sendDrafts().catch(() => {}), this.kickMs || 4000); if (this._k.unref) this._k.unref(); }
  async sendDrafts() {
    if (!this.c.store || !this.has('draft')) return 0; if (this._sending) return this._sending;
    this._sending = (async () => {
      let n = 0; const st = this.c.store;
      for (const id of Object.keys(this.drafts())) {
        const x = this.drafts()[id]; if (!x.dirty || x.state === 'taken') continue; const p = clone(x.payload), rev = x.rev; if (x.kind !== 'late') { p.proc.proc_id = ''; delete p.baseRev; }
        try { await this.call('draft', { op: 'send', draft_id: x.draft_id, rev, kind: x.kind || 'job', title: x.title, payload: p }); }
        catch (e) { if (e.offline || e.sessionDead || this.c.store !== st) throw e; const d = this.drafts(); if (d[id]) { d[id].error = e.message; if (e.code !== 'TAKEN') d[id].dirty = d[id].rev !== rev; this._drafts(d); } continue; }
        if (this.c.store !== st) break; const d = this.drafts(); if (!d[id]) continue; d[id].sent = rev; d[id].error = ''; d[id].state = 'waiting'; d[id].dirty = d[id].rev !== rev; d[id].sentAt = new Date(this.now()).toISOString(); this._drafts(d); n++;
      }
      if (n) this.c._set({ lastSync: this.c.state.lastSync }); return n;
    })().finally(() => { this._sending = null; });
    return this._sending;
  }
  /** ผลของร่างที่ส่งไป: รับแล้ว → ใช้งานตัวจริง · ส่งกลับ → แก้แล้วส่งใหม่ */
  async mineDrafts() {
    if (!this.c.store) return; const st = this.c.store, loc = this.drafts(); if (!Object.keys(loc).some((k) => loc[k].sent && loc[k].state !== 'done')) return;
    const list = await this.call('draft', { op: 'mine' }); if (this.c.store !== st) return; (Array.isArray(list) ? list : list.drafts || []).forEach((r) => this.settle(r.draft_id, r.state, r.proc_id, r.reply, r.rev));
  }
  settle(draftId, state, procId, reply, rev) {
    const st = this.c.store, d = this.drafts(), id = Object.keys(d).find((k) => d[k].draft_id === draftId); if (!st || !id) return false; const x = d[id];
    if (state === 'taken' && procId) {
      if (x.state !== 'taken') { x.state = 'taken'; x.proc_id = procId; x.lost = x.rev > Number(rev || x.rev); x.dirty = false; this._drafts(d); }
      if (st.getProc(procId)) { const m = st.get('idmap', {}) || {}; m[id] = procId; st.set('idmap', m); if (!x.lost) { st.deleteProc(id); delete d[id]; } this._drafts(d); this.c._set({}); }
      return true;
    }
    if (state === 'returned' && x.state !== 'returned' && !(x.rev > Number(rev || 0))) { x.state = 'returned'; x.reply = reply || ''; this._drafts(d); this.c._set({ info: 'เครื่องหลักส่งงานร่าง “' + (x.title || 'ไม่มีชื่อ') + '” กลับมาให้แก้' + (reply ? ': ' + reply : '') }); }
    return true;
  }
  /** งานจริงมาถึงเครื่องนี้แล้ว: เอาร่างที่เครื่องหลักรับไปออก */
  resolve() { if (!this.c.store) return; const d = this.drafts(); Object.keys(d).forEach((k) => { const x = d[k]; if (x.state === 'taken' && x.proc_id && !(x.lost && x.kept)) { if (x.lost) x.kept = 1; this.settle(x.draft_id, 'taken', x.proc_id, '', x.rev); } }); }
  async dropDraft(id) {
    const d = this.drafts(), x = d[id]; if (!x) throw err('NOT_FOUND', 'ไม่พบงานร่างนี้'); if (x.sent && x.state === 'waiting') await this.call('draft', { op: 'cancel', draft_id: x.draft_id }).catch((e) => { throw e.offline ? err('OFFLINE', 'งานร่างนี้ส่งขึ้นเว็บแล้ว ยกเลิกได้เมื่อเชื่อมต่ออินเทอร์เน็ต') : e; });
    const j = this.c.store.getProc(id); delete d[id]; this.c.store.deleteProc(id); this._drafts(d); this.c._set({}); return Object.assign({}, (j || { proc: { proc_id: id } }).proc, { status: 'void' });
  }

  // ---------------- เครื่องหลัก: รับร่าง คำขอ และคำขอสิทธิ์ ----------------
  async inbox(force) {
    if (!this.c.isLocal() || !this.has('right') || !this.c.remote.linked()) return null; if (!force && this._inAt && this.now() - this._inAt < INBOX_MS) return null; this._inAt = this.now();
    const r = await this.call('inbox'), m = this.c.main; this.setRight(r.right);
    if (r.right && r.right.holder && r.right.holder.device_id !== m.meta('claimed', {}).device) { this.c._markReleased({ by: 'web' }); return null; }
    const map = m.meta('draft_map', {}) || {}, late = [], got = []; let n = 0;
    for (const d of r.drafts || []) {
      if (d.kind === 'late') { late.push(d); continue; }
      try { if (this.takeDraft(d, map)) got.push(d.title || (d.payload.proc || {}).subject || 'ไม่มีชื่อ'); } catch (e) { late.push(Object.assign({ error: e.message }, d)); continue; }
      const x = (m.meta('draft_map', {}) || {})[d.draft_id]; if (!x) continue; n++;
      await this.call('draft', { op: 'take', draft_id: d.draft_id, rev: d.rev, proc_id: x.proc_id }).then(() => this.settle(d.draft_id, 'taken', x.proc_id, '', d.rev)).catch((e) => { if (e.code === 'CHANGED') this._inAt = 0; else if (e.offline) throw e; });
    }
    this.in = { late, requests: r.requests || [], at: new Date(this.now()).toISOString() }; m.setMeta('inbox', this.in);
    const rq = r.right && r.right.request, was = this.c.state.ask; this.c._set({ ask: rq && rq.device_id !== m.meta('claimed', {}).device ? Object.assign({ seen: was && was.at === rq.at ? was.seen : this.now() }, rq) : null });
    if (got.length) { m.save(); await this.c.remote.push().catch(() => {}); await this.c.sync(); this.c._set({ info: 'รับงานร่างจากเครื่องอื่นแล้ว ' + got.length + ' งาน: ' + got.slice(0, 3).join(', ') + (got.length > 3 ? ' และงานอื่น' : '') }); }
    return Object.assign({ n }, this.in);
  }
  /** สร้างงานจากร่าง · จดรหัสร่างในการบันทึกครั้งเดียวกัน เน็ตหลุดก่อนตอบรับก็ไม่สร้างซ้ำ · คืน true เมื่อสร้างหรือแก้งาน */
  takeDraft(d, map) {
    const L = this.c.local, m = this.c.main, was = map[d.draft_id]; if (was && was.rev >= d.rev) return false;
    const p = clone(d.payload || {}); p.proc = p.proc || {}; p.proc.proc_id = was ? was.proc_id : ''; p.cmte_flex = p.cmte_flex === undefined ? 1 : p.cmte_flex; delete p.baseRev; ['proc_no', 'inspect_order_no', 'receive_doc_no', 'issue_doc_no', 'status', 'rev'].forEach((k) => { delete p.proc[k]; });
    if (was) { const cur = L.host.table('Procurement').rows.find((r) => r.proc_id === was.proc_id); if (!cur || Number(cur.rev) !== Number(was.at_rev)) throw err('EDITED', 'งาน ' + was.proc_id + ' แก้ที่เครื่องหลักแล้ว ร่างที่แก้ทีหลังจึงรอให้ตรวจ'); }
    this.as(d.by || d.username || '', d.by_name || d.name || '');
    L._write(() => { const r = L.host.ctx.gwUnwrap_(L.host.api('apiProcSave', [p])), a = m.meta('draft_map', {}) || {}; a[d.draft_id] = { proc_id: r.proc_id, rev: d.rev, at_rev: r.rev }; m.setMeta('draft_map', a); Object.assign(map, a); });
    return true;
  }
  /** ทำในนามผู้ส่งร่าง (ประวัติงานบอกว่าใครกรอก) */
  as(username, name) { const L = this.c.local, u = accounts.norm(String(username).replace(/^app:/, '')), r = L._userRow(u); L.host.setUser(Object.assign({}, r || { username: u || 'เครื่องอื่น', display_name: name || u }, { roles: 'officer' })); }
  /** งานที่เครื่องหลักเดิมออกเลขไว้แต่ส่งไม่ทัน: รับเข้าพร้อมเลขเดิมเมื่อเลขนั้นยังไม่ถูกใช้กับงานอื่น */
  lateList() {
    const L = this.c.local, x = this.in || (this.c.main && this.c.main.meta('inbox', null)) || { late: [] }; if (!L) return [];
    return (x.late || []).map((d) => { const p = (d.payload || {}).proc || {}, nos = this.nos(p); return { draft_id: d.draft_id, kind: d.kind, title: d.title || p.subject || 'ไม่มีชื่อ', by: d.by_name || d.by || '', at: d.updated_at || '', error: d.error || '', total: (d.payload.items || []).reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unit_price) || 0), 0), nos: nos.map((n) => ({ text: n.text, used: this.usedBy(n, ((d.payload || {}).base || {}).proc_id) })) }; });
  }
  nos(p) { const o = [], fy = String(p.fiscal_year || ''); if (p.proc_no) o.push({ f: 'proc_no', key: 'PROC', year: fy, no: parseInt(p.proc_no, 10), v: String(p.proc_no), text: 'เลขที่ ' + p.proc_no + '/' + fy }); if (p.inspect_order_no) o.push({ f: 'inspect_order_no', key: 'INSPECT_ORDER', year: String(p.inspect_order_no).split('/')[1] || fy, no: parseInt(String(p.inspect_order_no).replace(/^\D+/, ''), 10), v: String(p.inspect_order_no), text: 'คำสั่งตรวจรับ ' + p.inspect_order_no }); return o; }
  usedBy(n, me) { const T = (t) => this.c.local.host.table(t).rows, p = T('Procurement').find((r) => { const x = r.proc_id !== me && this.nos(r).find((y) => y.f === n.f); return x && x.no === n.no && x.year === n.year; }); if (p) return p.subject || p.proc_id; const l = T('NumberLog').find((r) => r.series_key === n.key && String(r.year) === n.year && Number(r.no) === n.no && r.proc_id !== me && (r.proc_id || r.status === 'void')); return l ? 'เลขที่ยกเลิกแล้ว' : ''; }
  async lateTake(id) {
    const d = ((this.in || {}).late || []).find((x) => x.draft_id === id), L = this.c.local, m = this.c.main; if (!d || !L) throw err('NOT_FOUND', 'ไม่พบงานนี้แล้ว'); const me = this.c.state.user, old = clone((d.payload || {}).proc || {}), map = m.meta('draft_map', {}) || {};
    let x = map[id]; if (d.kind !== 'late') { if (x) { x.at_rev = Number((L.host.table('Procurement').rows.find((r) => r.proc_id === x.proc_id) || {}).rev); m.setMeta('draft_map', map); } this.takeDraft(d, map); x = map[id]; }
    else if (!x) {
      const b = d.payload.base, cur = b && L.host.table('Procurement').rows.find((r) => r.proc_id === b.proc_id); // งานที่เครื่องหลักมีอยู่แล้ว: ยังไม่ถูกแก้ = แก้งานเดิม · แก้ไปแล้ว = แยกเป็นอีกงานให้เทียบ
      if (cur && Number(cur.rev) === Number(b.rev)) map[id] = { proc_id: b.proc_id, rev: 0, at_rev: cur.rev }; else if (cur) d.payload.proc.subject = String(d.payload.proc.subject || '') + ' (ฉบับจากเครื่องหลักเดิม)';
      this.takeDraft(d, map); x = map[id]; const free = this.nos(old).filter((n) => !this.usedBy(n, x.proc_id)); this.as(me.username, me.display_name);
      if (free.length) L._write(() => { const h = L.host, row = h.table('Procurement').rows.find((r) => r.proc_id === x.proc_id), patch = { rev: Number(row.rev) + 1, updated_at: L.stamp() };
        free.forEach((n) => { patch[n.f] = n.v; const l = h.table('NumberLog').rows.find((r) => r.series_key === n.key && String(r.year) === n.year && Number(r.no) === n.no); if (l) h.update('NumberLog', l._row, { proc_id: x.proc_id, note: 'งานจากเครื่องหลักเดิม' }); else h.append('NumberLog', [{ series_key: n.key, year: n.year, no: n.no, no_text: n.no + '/' + n.year, proc_id: x.proc_id, at: L.stamp(), by: 'app:' + me.username, status: 'used', note: 'งานจากเครื่องหลักเดิม' }]);
          const c = h.table('Counter').rows.find((r) => r.counter_key === n.key && String(r.fiscal_year) === n.year); if (c && Number(c.last_no) < n.no) h.update('Counter', c._row, { last_no: n.no }); });
        if (free.some((n) => n.f === 'proc_no')) { patch.fiscal_year = old.fiscal_year; patch.status = free.some((n) => n.f === 'inspect_order_no') ? 'ordered' : 'requested'; } h.update('Procurement', row._row, patch); h.ctx.procLog_(x.proc_id, 'รับงานจากเครื่องหลักเดิม', 'draft', patch.status || 'draft', free.map((n) => n.text).join(' ')); map[id].at_rev = patch.rev; m.setMeta('draft_map', map); });
    }
    this.in.late = this.in.late.filter((y) => y.draft_id !== id); m.setMeta('inbox', this.in); m.save(); await this.c.sync(); this.c.backupAfterSave('stock');
    await this.call('draft', { op: 'take', draft_id: id, rev: d.rev, proc_id: x.proc_id }).catch(() => { this._inAt = 0; }); return { proc_id: x.proc_id };
  }
  async draftReturn(id, reply) { await this.call('draft', { op: 'return', draft_id: id, reply: String(reply || '').slice(0, 500) }); if (this.in) { this.in.late = (this.in.late || []).filter((y) => y.draft_id !== id); this.c.main.setMeta('inbox', this.in); this.c.main.save(); } return true; }
  requests() { const x = this.in || (this.c.main && this.c.main.meta('inbox', null)); return (x && x.requests) || []; }
  async request(op, id, p) { const r = await this.call('request', Object.assign({ op, req_id: id }, p || {})); if (this.in) { this.in.requests = this.in.requests.filter((q) => q.req_id !== id); this.c.main.setMeta('inbox', this.in); this.c.main.save(); } this.c._set({}); return r; }

  /** เครื่องนี้ถูกปลดขณะมีงานที่ยังไม่ถึงเว็บ: เก็บงานเหล่านั้นไว้ส่งเป็นร่าง (เลขที่ออกไว้ติดไปให้คนตรวจ) */
  collectLate() {
    const m = this.c.main, st = this.c.store, dirty = m.pushDirty();  const rev = m.meta('pushed_rev', null), since = String(this.c.remote.st.lastPush || ''), out = [];
    const T = {}; ['ProcItem', 'ProcSpec', 'ProcCommittee', 'ProcQuote'].forEach((t) => { T[t] = m.rows(t); });
    (dirty.Procurement ? m.rows('Procurement') : []).forEach((p) => {
      if (p.status === 'void' || (rev ? Number(p.rev) === Number(rev[p.proc_id]) : since && String(p.updated_at) <= new Date(Date.parse(since) + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' '))) return;
      const of = (t) => T[t].filter((r) => r.proc_id === p.proc_id); out.push({ draft_id: 'D' + hex(8), title: p.subject, payload: { proc: p, items: of('ProcItem'), specs: of('ProcSpec'), committees: of('ProcCommittee'), quotes: of('ProcQuote'), cmte_flex: 1, base: rev && rev[p.proc_id] !== undefined ? { proc_id: p.proc_id, rev: rev[p.proc_id] } : null } });
    });
    const stock = ['StockDoc', 'Asset'].filter((t) => dirty[t] && rev).length > 0; if (out.length || stock) m.setMeta('late', { list: out, stock, numbers: [].concat(...out.map((x) => this.nos(x.payload.proc).map((n) => ({ key: n.key, year: n.year, no: n.no, proc_id: x.payload.proc.proc_id, subject: x.title })))), at: new Date(this.now()).toISOString() }); return out;
  }
  async sendLate() {
    const m = this.c.main, l = m && m.meta('late', null); if (!l || !(l.list || []).length || this.c.isLocal()) return 0; let n = 0;
    while (l.list.length) { const x = l.list[0]; try { await this.call('draft', { op: 'send', draft_id: x.draft_id, rev: 1, kind: 'late', title: x.title, payload: x.payload }); } catch (e) { if (e.offline || e.sessionDead) return n; x.error = e.message; } l.sent = (l.sent || []).concat([{ title: x.title, no: x.payload.proc.proc_no ? x.payload.proc.proc_no + '/' + x.payload.proc.fiscal_year : '', error: x.error || '' }]); l.list.shift(); m.setMeta('late', l); m.save(); n++; }
    return n;
  }
  /** กลับมาต่อเว็บหลังถูกปลด: เทียบเลขที่ออกไว้กับเว็บ ได้รายการที่ชนกันให้ผู้ดูแลแก้ */
  async returned() {
    const m = this.c.main, l = m && m.meta('late', null); if (!l || l.told || this.c.isLocal()) return; const r = await this.call('right', { op: 'returned', numbers: l.numbers || [] }); this.setRight(r.right);
    l.told = true; l.clash = (r.clash || []).map((x) => ({ text: ({ PROC: 'เลขที่ ', INSPECT_ORDER: 'คำสั่งตรวจรับ ' }[x.key] || '') + x.no + '/' + x.year, mine: (x.mine || {}).subject || '', web: (x.web || {}).subject || '' })); m.setMeta('late', l); m.save(); this.c._set({});
  }
  lateInfo() { const l = this.c.main && this.c.main.meta('late', null); return l && !l.seen ? { wait: (l.list || []).length, sent: l.sent || [], clash: l.clash || [], stock: !!l.stock, at: l.at } : null; }
  lateSeen() { const m = this.c.main, l = m.meta('late', null); if (l) { l.seen = true; m.setMeta('late', l); m.save(); } this.c._set({}); }

  // ---------------- ส่งเอกสารที่ออกแล้วขึ้น Drive ----------------
  /** เทียบไฟล์ในเครื่องกับที่ส่งแล้ว ส่งทีละไฟล์เบื้องหลัง · แก้ไฟล์ใน Word แล้วบันทึก = ส่งฉบับใหม่ */
  uploads(max) { return this._upP || (this._upP = this._uploads(max).finally(() => { this._upP = null; })); }
  async _uploads(max) {
    const c = this.c, st = c.store; if (!st || !c.isLocal() || !this.has('doc_list') || !c.remote.linked() || c.main.pushDirty().Procurement) return 0; let n = 0;
    try {
      const all = st.get('docs_local', {}) || {}, names = {}, todo = []; ((c.docs.assets() || {}).templates || []).forEach((t) => { names[t.form_key] = t.form_name; });
      for (const id of Object.keys(all)) {
        const j = st.getProc(id); if (!j || !/^PR/.test(id) || j.proc.status === 'void') continue;
        c.docs.uploadFiles(id, all[id]).forEach((f) => { let s; try { s = fs.statSync(f.file); } catch (e) { return; } const k = id + '|' + f.form_key + '|' + path.extname(f.file).slice(1).toLowerCase(), sig = s.size + ':' + Math.round(s.mtimeMs), u = this.up[k]; if ((u && u.s === sig && (u.ok || u.n >= 3)) || !s.size) return; todo.push({ k, sig, id, f, fresh: Date.now() - s.mtimeMs < (this.settle0 === undefined ? UP_SETTLE : this.settle0), big: s.size > UP_MAX, no: j.proc.proc_no }); });
      }
      this.ups.wait = todo.length;
      for (const t of todo) {
        if (n >= (max || 5) || c.docs.active()) break; if (t.fresh) continue;
        if (t.big) { this.up[t.k] = { s: t.sig, n: 3, e: 'ไฟล์ใหญ่เกิน 10 MB' }; this.ups.wait--; continue; }
        let buf; try { buf = await fs.promises.readFile(t.f.file); } catch (e) { continue; } // เปิดค้างอยู่ใน Word: รอบหน้า
        try {
          await c.act.run('upload', 'ส่งเอกสารขึ้น Drive: ' + path.basename(t.f.file), () => c.remote.call('upload', { proc_id: t.id, form_key: t.f.form_key, form_name: names[t.f.form_key] || (t.f.form_key === 'ALL' ? 'รวมเล่ม' : ''), file_name: path.basename(t.f.file), b64: buf.toString('base64'), sha: crypto.createHash('sha256').update(buf).digest('hex'), template_rev: 'app' }), { quiet: true });
          this.up[t.k] = { s: t.sig, ok: 1 }; this.ups.wait--; this.ups.last = new Date(this.now()).toISOString(); this.ups.error = ''; n++;
        } catch (e) { if (e.offline || e.sessionDead) break; const u = this.up[t.k]; this.up[t.k] = { s: t.sig, n: (u && u.s === t.sig ? u.n || 0 : 0) + 1, e: e.message }; this.ups.error = e.message; }
      }
      if (n || todo.length) c._writeJson('doc-up.json', this.up); return n;
    } finally { c._set({}); }
  }

  /** รอบเบื้องหลังของเครื่องหลัก (ต่อจากส่งสำเนา) */
  async mainTick() { if (this.pending().length && this.st.enrolled) await this.pushAccounts().catch(() => {}); await this.inbox().catch((e) => { if (e.offline) throw e; }); if (this.c.isLocal()) { await this.mineDrafts().catch(() => {}); this.uploads().catch(() => {}); } }
  /** รอบเบื้องหลังของเครื่องอื่น */
  async otherTick() {
    if (!this.has('draft')) return; if (this.pending().length) await this.pushAccounts().catch(() => {});
    if (!this.st.updAt || this.now() - this.st.updAt > 30 * 60000) { this.put({ updAt: this.now() }); if (this.st.enrolled) await this.update().catch(() => {}); }
    await this.sendDrafts(); await this.returned(); await this.sendLate(); await this.mineDrafts(); await this.poll(); await this.refreshView().catch(() => {});
  }
  view() {
    const r = this.st.right, m = this.c.main, c = m && m.meta('claimed', null); if (!m) return null; const rel = this.c.isReleased() ? m.meta('released', null) || {} : null, d = this.draftMode() ? this.drafts() : {}, ds = Object.values(d), w = m.meta('acc_wait', {}) || {}, u = (this.c.state.user || {}).username;
    return { caps: this.st.caps, multi: this.has('right') && this.has('draft'), enrolled: this.st.enrolled, relogin: this.has('accounts') && !this.st.enrolled && !this.c._pw && !!u, updatedAt: this.st.at, hasAccounts: !!(m.hasTable('AppUsers') && m.countRows('AppUsers')), can: !!this.st.can, holder: r && r.holder, reserved: r && r.reserved_for, id: this.id(m), mine: this.mine(), rightAt: this.st.rightAt || 0, history: ((r && r.history) || []).slice(0, 5), asked: this.st.asked || 0, back: this.c.isLocal() ? this.back() : null, view: this.viewInfo(), since: c && !rel ? c.at : '',
      drafts: { all: ds.length, wait: ds.filter((x) => x.dirty).length, sent: ds.filter((x) => !x.dirty && x.state === 'waiting').length, back: ds.filter((x) => x.state === 'returned').length }, late: this.lateInfo(), lateIn: (this.in || {}).late ? this.in.late.length : 0, requests: this.requests().length, taking: !c || rel ? this.st.taking || '' : '', rename: u && w[u] && w[u].dup ? w[u].dup : '', pendingAcc: Object.keys(w).length, ups: Object.assign({}, this.ups), join: this.st.join || '' };
  }
  stop() { clearTimeout(this._w); clearTimeout(this._k); }
}

module.exports = { Machine, isDraftId };
