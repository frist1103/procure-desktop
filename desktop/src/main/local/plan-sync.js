'use strict';
/**
 * plan-sync.js — รับข้อมูลของงานแผนงานเข้าทะเบียนเอง ไม่ต้องกดทีละครั้ง
 * - ชีตของแผนงาน: เว็บอ่านให้ (คำสั่ง plan 'sheet' เดิม) ทุก 1 ชั่วโมงที่มีเน็ต · ข้อมูลที่ส่งมาทาง API: ทุกครั้งที่รับกล่องรอตรวจมาจากเว็บ
 * - กิจกรรมใหม่และข้อความ เข้าทะเบียนเลย · งบ สถานะ ประเภทงบ ปีงบ และงบย่อยที่เปลี่ยน รอคนกดยืนยันก่อน
 * - ช่องที่ชีตเว้นว่าง ไม่ลบของที่มีอยู่ (ลบเองได้จากหน้าตรวจทีละกิจกรรม) · กิจกรรมที่หายไปจากชีต คงไว้
 * - งานจัดซื้อที่ทำไปแล้วเก็บสำเนาของตัวเอง ไม่ถูกแก้ตาม
 * ใช้ตัวตรวจและตัวบันทึกชุดเดียวกับเว็บ (planCheck_ / planApply_ ใน gas/Planning.js)
 */
const { GatewayError } = require('../gateway');
const EVERY_MS = 3600e3, RETRY_MS = 10 * 60e3;
/** ช่องที่ต้องให้คนยืนยันเมื่อค่าเปลี่ยน (ไม่นับกิจกรรมใหม่) */
const HOLD = { budget_amount: 1, status: 1, fund_type: 1, fiscal_year: 1, lines: 1 };
const BY = 'โปรแกรม (ดึงอัตโนมัติ)';

class PlanSync {
  constructor(gw) { this.gw = gw; this.main = gw.main; }
  get ctx() { return this.gw.host.ctx; }
  st() { return Object.assign({ auto: true, at: '', tried: 0, ok: null, error: '', name: '', last: null, hold: [], no: {}, bad: [] }, this.main.meta('plan_sync', {}) || {}); }
  put(p) { const a = this.st(), b = Object.assign({}, a, p); if (JSON.stringify(a) === JSON.stringify(b)) return; this.main.setMeta('plan_sync', b); this.main.save(); }
  url() { return String(this.ctx.readConfig_().plan_sheet_url || ''); }
  due(now) { const s = this.st(); return !!(s.auto && this.url() && now - (Number(s.tried) || 0) >= (s.ok === false ? RETRY_MS : EVERY_MS)); }

  /** ดึงชีตผ่านเว็บแล้วรับเข้าทะเบียน · call = remote.call */
  async pull(call) {
    const now = this.gw.now();
    this.put({ tried: now });
    let d;
    try { d = (await call('plan', { op: 'sheet', args: [] })).data; } catch (e) { this.put({ ok: false, error: e.offline ? '' : e.message }); throw e; }
    const bad = d.rows.filter((r) => r.state === 'error').map((r) => ({ code: r.code || r.src, name: r.name || '', errors: r.errors }));
    const r = this.take(d.rows.filter((x) => x.state !== 'error').map((x) => ({ src: x.src, v: x.v, lines: x.lines || undefined })), 'sheet', d.title);
    this.put({ ok: true, error: '', at: this.gw.stamp(), name: d.title || '', last: { new: r.new, changed: r.changed, wait: r.wait }, bad: bad.concat(r.bad) });
    return r;
  }

  /** ข้อมูลที่ระบบของแผนงานส่งมาทาง API (กล่องรอตรวจ): รายการที่ไม่ต้องยืนยันอะไร = รับแล้วปิดกล่องเลย */
  inbox() {
    if (!this.st().auto) return null;
    const c = this.ctx, w = c.planWaiting_(); if (!w.length) return null;
    const recs = w.map(c.planInboxRecord_), r = this.take(recs, 'api', String(w[w.length - 1].client || ''));
    const open = {}; this.st().hold.forEach((h) => { if (h.inbox_id) open[h.inbox_id] = 1; }); r.bad.forEach((b) => { if (b.inbox_id) open[b.inbox_id] = 1; });
    this.gw._write(() => w.forEach((x) => { if (!open[x.inbox_id]) c.updateRow_('ProjectInbox', x._row, { state: 'accepted', done_by: BY, done_at: this.gw.stamp() }); }));
    return r;
  }

  take(records, from, title) {
    const c = this.ctx, s = this.st(), byTh = {}; c.PLAN_FIELDS.forEach((d) => { byTh[d.th] = d.f; }); byTh['งบย่อย'] = 'lines';
    const go = [], hold = [], bad = [];
    c.planCheck_(records).forEach((o, i) => {
      if (o.state === 'error') { bad.push({ code: o.code || o.src, name: o.name, errors: o.errors, inbox_id: o.inbox_id }); return; }
      if (o.state === 'same') return;
      if (o.state === 'new') { go.push(records[i]); return; }
      const v = { activity_code: o.code }; let n = 0;
      o.changes.forEach((x) => {
        const f = byTh[x.label];
        if (!f) { ['owner', 'co_owners'].forEach((k) => { if (o.v[k]) { v[k] = o.v[k]; n++; } }); return; } // จับคู่ชื่อกับทะเบียนบุคลากร
        const to = f === 'lines' ? JSON.stringify(o.lines) : String(x.to);
        if (f === 'lines' ? !o.lines.length : !to) return; // ชีตเว้นว่าง: คงของเดิม
        if (!HOLD[f] || (f === 'fund_type' && x.from.replace(/^เงิน/, '') === to.replace(/^เงิน/, ''))) { v[f] = o.v[f]; n++; return; }
        if (s.no[o.code + '|' + f] === to) return; // เคยไม่รับค่านี้แล้ว
        hold.push({ key: o.code + '|' + f, code: o.code, name: o.name, f, label: x.label, from: x.from, to: x.to, val: f === 'lines' ? o.lines : o.v[f], at: this.gw.stamp(), by: from, inbox_id: o.inbox_id || '',
          warns: f === 'budget_amount' || f === 'status' ? o.warns.filter((t) => /งบน้อยกว่า|มีงานจัดซื้อ/.test(t)) : [] });
      });
      if (n) go.push({ src: o.src, v });
    });
    let r = { count: { new: 0, changed: 0 }, rejected: [] };
    if (go.length) r = this.gw._write(() => c.planApply_(go, from, BY, String(title || '').substring(0, 120)));
    const old = {}; s.hold.forEach((h) => { old[h.key + '|' + JSON.stringify(h.val)] = h.at; });
    hold.forEach((h) => { h.at = old[h.key + '|' + JSON.stringify(h.val)] || h.at; });
    const keys = {}; hold.forEach((h) => { keys[h.key] = 1; });
    this.put({ hold: s.hold.filter((h) => h.by !== from && !keys[h.key]).concat(hold) });
    return { new: r.count.new, changed: r.count.changed, wait: hold.length, bad: bad.concat(r.rejected) };
  }

  /** ยืนยันหรือไม่รับค่าที่เปลี่ยน (keys = 'รหัสกิจกรรม|ช่อง') */
  decide(keys, yes, by) {
    const s = this.st(), pick = s.hold.filter((h) => (keys || []).indexOf(h.key) >= 0);
    if (!pick.length) throw new GatewayError('FAILED', 'รายการนี้ถูกจัดการไปแล้ว');
    const c = this.ctx, no = Object.assign({}, s.no);
    let left = s.hold.filter((h) => pick.indexOf(h) < 0), rejected = [];
    if (yes) {
      const recs = {};
      pick.forEach((h) => { const o = recs[h.code] = recs[h.code] || { src: 'ยืนยันแล้ว', v: { activity_code: h.code } }; if (h.f === 'lines') o.lines = h.val; else o.v[h.f] = h.val; delete no[h.key]; });
      rejected = this.gw._write(() => c.planApply_(Object.keys(recs).map((k) => recs[k]), pick[0].by, by, s.name)).rejected;
      const bad = rejected.map((x) => x.code); left = left.concat(pick.filter((h) => bad.indexOf(h.code) >= 0));
    } else pick.forEach((h) => { no[h.key] = h.f === 'lines' ? JSON.stringify(h.val) : String(h.to); });
    const open = {}; left.forEach((h) => { open[h.inbox_id] = 1; });
    this.gw._write(() => c.planWaiting_().forEach((x) => { if (!open[x.inbox_id] && pick.some((h) => h.inbox_id === x.inbox_id)) c.updateRow_('ProjectInbox', x._row, { state: yes ? 'accepted' : 'rejected', done_by: by, done_at: this.gw.stamp() }); }));
    this.put({ hold: left, no });
    return { done: pick.length - left.filter((h) => pick.indexOf(h) >= 0).length, rejected, left: left.length };
  }

  /** ให้หน้าจอ */
  info() { const s = this.st(); return { auto: s.auto, at: s.at, ok: s.ok, error: s.error, name: s.name, last: s.last, bad: s.bad.slice(0, 50), hold: s.hold.map((h) => ({ key: h.key, code: h.code, name: h.name, f: h.f, label: h.label, from: h.from, to: h.to, at: h.at, by: h.by, warns: h.warns, lines: h.f === 'lines' ? h.val : undefined })) }; }
}
module.exports = { PlanSync, EVERY_MS };
