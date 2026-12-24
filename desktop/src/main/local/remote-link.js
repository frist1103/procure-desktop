'use strict';
/**
 * remote-link.js — งานเบื้องหลังระหว่างเครื่อง (ตัวหลัก) กับเว็บ (สำรอง + ให้บริการข้อมูลกับงานอื่น)
 * - ส่งตารางที่แก้ในเครื่องขึ้นเว็บ (push_rows) เมื่อมีเน็ต — ไม่มีเน็ตก็เก็บไว้ส่งรอบหน้า ไม่รบกวนหน้าจอ
 * - รับตารางที่ผู้ดูแลแก้บนเว็บ (ค่าระบบ บุคลากร ผู้ลงนาม แม่แบบ ทะเบียนพัสดุ …) และของที่ครูแจ้งผ่านเว็บ
 * - คำสั่งที่ต้องใช้ Google จริง (แม่แบบเอกสาร ส่งเอกสารขึ้น Drive Google Sheet ของแผนงาน)
 * ใช้บัตรผ่านของเว็บแยกจากการล็อกอินในเครื่อง (ได้มาตอนย้ายข้อมูล หรือตอนล็อกอินในเครื่องขณะมีเน็ต)
 */
const fs = require('fs');
const path = require('path');
const { Gateway, GatewayError } = require('../gateway');

/** เครื่องเป็นเจ้าของ → ส่งขึ้นเว็บแทนทั้งตาราง */
const PUSH_REPLACE = ['Procurement', 'ProcItem', 'ProcSpec', 'ProcCommittee', 'ProcQuote', 'ProcLog', 'NumberLog', 'Counter', 'Vendor', 'Department', 'ItemBrand', 'Project', 'ProjectBudget'];
/** ใช้ร่วมกับเว็บ → ส่งเฉพาะแถว (เพิ่ม/แก้ตามคีย์ ไม่ลบ) */
const PUSH_UPSERT = { OwnerWish: 'wish_id', ProjectInbox: 'inbox_id', ImportLog: 'run_id' };
/** บัญชีโปรแกรม: เว็บเป็นที่จัดการบัญชี ส่วนรหัสผ่านที่เปลี่ยนในเครื่องส่งขึ้นไปเฉพาะคอลัมน์รหัส */
const PUSH_COLS = { AppUsers: { key: 'username', cols: ['pw_hash', 'pw_salt', 'pw_iter', 'must_change', 'last_login', 'updated_at'] } };
/** เว็บเป็นเจ้าของ → รับมาแทนทั้งตาราง */
const PULL_REPLACE = ['Config', 'Users', 'Roles', 'Signers', 'Personnel', 'Category', 'Item', 'FormTemplate', 'NumberSeries', 'DocOutput'];
const PULL_MERGE = ['AppUsers', 'OwnerWish', 'ProjectInbox'];
const PULL_EVERY_MS = 10 * 60 * 1000;
const STALE_MS = 24 * 3600 * 1000;

const toObjs = (t) => t.rows.map((r) => { const o = {}; t.cols.forEach((c, i) => { o[c] = r[i] === undefined || r[i] === null ? '' : r[i]; }); return o; });

class RemoteLink {
  /** opt: { dataDir, box, url:()=>string, fetch, allowLocal, main:()=>MainDb, local:()=>LocalGateway, now, onChange(info), onPulled(names) } */
  constructor(opt) {
    this.o = opt;
    this.file = path.join(opt.dataDir, 'remote.json');
    this.busy = false;
    this.gw = null;
    this.st = Object.assign({ lastPush: '', lastPull: '', error: '', failingSince: 0, offline: false }, this._read().st || {});
  }

  _read() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { return {}; } }
  _write(o) { const cur = Object.assign(this._read(), o); fs.writeFileSync(this.file + '.tmp', JSON.stringify(cur)); fs.renameSync(this.file + '.tmp', this.file); }
  now() { return this.o.now ? this.o.now() : Date.now(); }

  _gw() {
    const url = this.o.url();
    if (!url) return null;
    if (!this.gw || this.gw.url !== url) {
      try { this.gw = new Gateway({ url, fetch: this.o.fetch, allowLocal: this.o.allowLocal, timeoutMs: 120000 }); } catch (e) { return null; }
      const r = this._read();
      try { this.gw.token = r.token ? this.o.box.decrypt(r.token) : ''; } catch (e) { this.gw.token = ''; }
    }
    return this.gw;
  }
  linked() { const g = this._gw(); return !!(g && g.token); }

  adopt(username, token) {
    const g = this._gw(); if (g) g.token = token;
    this._write({ username, token: this.o.box.encrypt(token) });
  }
  forget() { if (this.gw) this.gw.token = ''; this._write({ token: '' }); }

  /** ล็อกอินกับเว็บเบื้องหลัง (ตอนล็อกอินในเครื่องสำเร็จ) — ไม่มีเน็ต/รหัสบนเว็บยังเป็นรหัสเก่า ก็ไม่เป็นไร */
  async loginBackground(username, password, device) {
    const g = this._gw(); if (!g) return false;
    try {
      const r = await g.login(username, password, device);
      this.adopt(username, r.data.token);
      this._set({ offline: false });
      setImmediate(() => this.tick());
      return true;
    } catch (e) { if (e.offline) this._set({ offline: true }); return false; }
  }

  _set(p) { Object.assign(this.st, p); this._write({ st: this.st }); if (this.o.onChange) this.o.onChange(this.status()); }

  /** คำสั่งที่ต้องใช้เว็บ (หน้าจอรอผลได้) */
  async call(action, params) {
    const g = this._gw();
    if (!g) throw new GatewayError('OFFLINE', 'ยังไม่ได้ตั้งลิงก์ของเว็บ');
    if (!g.token) throw new GatewayError('NO_LINK', 'ยังไม่ได้เชื่อมกับเว็บ — ล็อกอินอีกครั้งตอนมีอินเทอร์เน็ต');
    try { const r = await g.call(action, params); if (this.st.offline) this._set({ offline: false }); return r; } catch (e) {
      if (e.offline) this._set({ offline: true });
      if (e.sessionDead) this.forget();
      if (e.code === 'NOT_MAIN' && this.o.onNotMain && !(params && params.op === 'release')) this.o.onNotMain();
      throw e;
    }
  }

  /** ส่งขึ้นเว็บทันที (ใช้ก่อนส่งเอกสารขึ้น Drive ซึ่งต้องมีงานบนเว็บก่อน) */
  async pushNow() { return this.push(); }

  payload() {
    const main = this.o.main();
    const dirty = main.pushDirty();
    const tables = {}, sent = {};
    Object.keys(dirty).forEach((n) => {
      const t = main.tables().find((x) => x.name === n);
      sent[n] = dirty[n];
      if (!t) return;
      const rows = main.rows(n).map((r) => t.cols.map((c) => r[c]));
      if (PUSH_REPLACE.indexOf(n) >= 0) tables[n] = { mode: 'replace', cols: t.cols, rows };
      else if (PUSH_UPSERT[n]) tables[n] = { mode: 'upsert', key: PUSH_UPSERT[n], cols: t.cols, rows };
      else if (PUSH_COLS[n]) {
        const keep = [PUSH_COLS[n].key].concat(PUSH_COLS[n].cols).filter((c) => t.cols.indexOf(c) >= 0);
        tables[n] = { mode: 'cols', key: PUSH_COLS[n].key, cols: keep, rows: main.rows(n).map((r) => keep.map((c) => r[c])) };
      } // ตารางอื่นไม่ส่ง (เว็บเป็นเจ้าของ)
    });
    return { tables, sent, device: main.meta('device_id', '') };
  }

  async push() {
    const main = this.o.main();
    if (!main || !Object.keys(main.pushDirty()).length) return { sent: 0 };
    const p = this.payload();
    if (!Object.keys(p.tables).length) { main.clearPush(p.sent); main.save(); return { sent: 0 }; }
    const send = () => this.call('push_rows', { device: p.device, tables: p.tables });
    const r = await (this.o.act ? this.o.act.run('push', 'ส่งสำเนาข้อมูลขึ้นเว็บ', send) : send());
    main.clearPush(p.sent); main.save();
    this._set({ lastPush: new Date(this.now()).toISOString(), error: '', failingSince: 0 });
    return Object.assign({ sent: Object.keys(p.tables).length }, r.data || {});
  }

  async pull() {
    const main = this.o.main(), local = this.o.local();
    const get = () => this.call('export_all', { tables: PULL_REPLACE.concat(PULL_MERGE), device: main.meta('device_id', '') });
    const r = await (this.o.act ? this.o.act.run('pull', 'รับข้อมูลที่แก้บนเว็บ', get) : get());
    const T = (r.data && r.data.tables) || {};
    const write = {};
    PULL_REPLACE.forEach((n) => { if (T[n]) write[n] = { cols: T[n].cols, rows: toObjs(T[n]) }; });
    const merged = this.merge(main, T);
    Object.assign(write, merged);
    main.writeTables(write);
    main.save();
    const names = Object.keys(write);
    if (local) { local.reload(names); local.bump(); }
    this._set({ lastPull: new Date(this.now()).toISOString() });
    if (this.o.onPulled) this.o.onPulled(names);
    return names;
  }

  /** ตารางที่ใช้ร่วมกัน: รับแถวใหม่จากเว็บ และแถวที่เว็บแก้ใหม่กว่า (ยกเว้นที่ยังรอส่งจากเครื่อง) */
  merge(main, T) {
    const out = {};
    const dirty = main.pushDirty();
    const tableOf = (n) => main.tables().find((x) => x.name === n);
    // บัญชี: บทบาท/เปิดปิด/ชื่อ มาจากเว็บเสมอ · รหัสผ่านใช้ของใหม่กว่า (ผู้ดูแลรีเซ็ตบนเว็บ)
    if (T.AppUsers) {
      const t = tableOf('AppUsers'), cols = t ? t.cols.slice() : T.AppUsers.cols.slice();
      T.AppUsers.cols.forEach((c) => { if (cols.indexOf(c) < 0) cols.push(c); });
      const cur = main.rows('AppUsers'), by = {};
      cur.forEach((u) => { by[u.username] = u; });
      toObjs(T.AppUsers).forEach((w) => {
        const l = by[w.username];
        if (!l) { if (w.pw_hash) cur.push(w); return; }
        ['display_name', 'person_id', 'roles', 'active', 'note'].forEach((c) => { if (w[c] !== undefined) l[c] = w[c]; });
        if (w.pw_hash && w.pw_hash !== l.pw_hash && String(w.updated_at || '') > String(l.updated_at || '')) ['pw_hash', 'pw_salt', 'pw_iter', 'must_change', 'updated_at'].forEach((c) => { l[c] = w[c]; });
      });
      out.AppUsers = { cols, rows: cur };
    }
    [['OwnerWish', 'wish_id'], ['ProjectInbox', 'inbox_id']].forEach(([n, k]) => {
      if (!T[n]) return;
      const t = tableOf(n), cols = t ? t.cols.slice() : T[n].cols.slice();
      T[n].cols.forEach((c) => { if (cols.indexOf(c) < 0) cols.push(c); });
      const cur = main.rows(n), by = {};
      cur.forEach((r, i) => { by[r[k]] = i; });
      let changed = false;
      toObjs(T[n]).forEach((w) => {
        if (by[w[k]] === undefined) { cur.push(w); changed = true; return; }
        const l = cur[by[w[k]]];
        if (!dirty[n] && n === 'OwnerWish' && String(w.updated_at || '') > String(l.updated_at || '')) { cur[by[w[k]]] = w; changed = true; }
      });
      if (changed || !t) out[n] = { cols, rows: cur };
    });
    return out;
  }

  /** รอบเบื้องหลัง (ทุก ~1 นาที): ส่งของที่ค้าง แล้วรับของจากเว็บทุก 10 นาที */
  async tick(force) {
    const main = this.o.main();
    if (this.busy || !main || !this.linked()) return null;
    this.busy = true;
    try {
      await this.push();
      const last = this.st.lastPull ? Date.parse(this.st.lastPull) : 0;
      if (force || !last || this.now() - last >= PULL_EVERY_MS) await this.pull();
      return true;
    } catch (e) {
      const failing = this.st.failingSince || this.now();
      this._set({ error: e.message, failingSince: Object.keys(main.pushDirty()).length ? failing : 0 });
      return false;
    } finally { this.busy = false; }
  }

  status() {
    const main = this.o.main();
    const waiting = main ? Object.keys(main.pushDirty()).length : 0;
    const since = this.st.failingSince || 0;
    const stale = waiting > 0 && since > 0 && this.now() - since >= STALE_MS;
    return { linked: this.linked(), lastPush: this.st.lastPush, lastPull: this.st.lastPull, waiting, offline: this.st.offline, error: this.st.error,
      stale, staleDays: stale ? Math.floor((this.now() - since) / 86400e3) : 0 };
  }
}

module.exports = { RemoteLink, PUSH_REPLACE, PUSH_UPSERT, PUSH_COLS, PULL_REPLACE, PULL_MERGE };
