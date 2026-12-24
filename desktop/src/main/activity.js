'use strict';
/**
 * activity.js — บันทึกว่าโปรแกรมกำลังทำอะไรอยู่ (แถบสถานะมุมล่างซ้าย และหน้าต่างบันทึกการทำงาน)
 * จำในหน่วยความจำ 300 รายการล่าสุด และเขียนลงไฟล์ logs/activity.log ให้ดูย้อนหลังได้หลังปิดโปรแกรม
 * งานที่ใช้เวลาจะเขียนลงไฟล์ตั้งแต่ตอนเริ่ม: ถ้าโปรแกรมปิดกลางคัน เปิดใหม่ยังเห็นว่าค้างที่ขั้นไหน
 */
const fs = require('fs');
const path = require('path');
const KEEP = 300, MAX_FILE = 300 * 1024, SLOW_MS = 3000;

class Activity {
  constructor(opt) {
    this.file = opt.file || ''; this.onChange = opt.onChange || (() => {}); this.now = opt.now || Date.now;
    this.items = []; this.seq = 0;
    this._load();
  }
  _load() {
    if (!this.file) return;
    let text = ''; try { text = fs.readFileSync(this.file, 'utf8'); } catch (e) { return; }
    const by = new Map();
    text.split('\n').forEach((l) => { if (!l) return; try { const x = JSON.parse(l); by.set(x.k || by.size + ':', x); } catch (e) { /* บรรทัดขาด */ } });
    this.items = Array.from(by.values()).slice(-KEEP).map((x) => {
      const o = Object.assign({}, x, { id: ++this.seq, old: true });
      if (o.state === 'run') { o.state = 'cut'; o.detail = 'โปรแกรมปิดก่อนทำเสร็จ'; }
      return o;
    });
  }
  _write(it) {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > MAX_FILE) fs.renameSync(this.file, this.file + '.old');
      const { id, old, ...x } = it;
      fs.appendFileSync(this.file, JSON.stringify(x) + '\n');
    } catch (e) { /* บันทึกไม่ได้ ไม่เป็นไร */ }
  }
  _emit(it) { try { this.onChange(Object.assign({}, it)); } catch (e) { /* หน้าต่างปิดแล้ว */ } }
  _add(it) { this.items.push(it); if (this.items.length > KEEP) this.items.splice(0, this.items.length - KEEP); }
  /**
   * เริ่มงานหนึ่งอย่าง → คืนตัวควบคุม { step(ข้อความ), ok(ข้อความ), bad(ข้อความ), drop() }
   * opt.quiet = งานประจำเบื้องหลัง: ลงบันทึกเฉพาะเมื่อช้า ไม่สำเร็จ หรือมีเรื่องให้บอก
   */
  start(kind, title, opt) {
    opt = opt || {};
    const t0 = this.now(), it = { id: ++this.seq, k: t0.toString(36) + '-' + this.seq, kind, title, detail: opt.detail || '', at: new Date(t0).toISOString(), state: 'run', ms: 0 };
    let ended = false;
    if (!opt.quiet) { this._add(it); if (opt.long) this._write(it); }
    this._emit(it);
    const end = (state, detail) => {
      if (ended) return; ended = true;
      it.ms = this.now() - t0; it.state = state; if (detail !== undefined) it.detail = detail || '';
      if (opt.quiet) { if (state === 'ok' && !it.detail && it.ms < SLOW_MS) { this._emit(Object.assign({}, it, { state: 'gone' })); return; } this._add(it); }
      // เรื่องเดิมซ้ำติดกัน (บันทึกงานเดิมหลายครั้ง ส่งสำเนาไม่ได้ทุกนาที) รวมเป็นบรรทัดเดียว
      const i = this.items.indexOf(it), p = this.items[i - 1];
      if (p && !p.old && p.kind === kind && p.title === it.title && p.state === state && p.detail === it.detail && !opt.long) {
        it.n = (p.n || 1) + 1; it.since = p.since || p.at; it.k = p.k; this.items.splice(i - 1, 1); this._emit(Object.assign({}, p, { state: 'gone' }));
      }
      this._write(it); this._emit(it);
    };
    return { step: (d) => { if (ended || it.detail === d) return; it.detail = d; this._emit(it); }, title: (t) => { it.title = t; }, ok: (d) => end('ok', d === undefined ? '' : d), warn: (d) => end('warn', d), bad: (d) => end('bad', d), drop: (d) => end('skip', d || '') };
  }
  /** ห่องานแบบรอผล: สำเร็จ/ไม่สำเร็จลงบันทึกให้เอง · done(ผล) → ข้อความสรุป */
  async run(kind, title, fn, opt) {
    const a = this.start(kind, title, opt);
    try { const r = await fn(a); a.ok(opt && opt.done ? opt.done(r) : ''); return r; } catch (e) { a.bad(String((e && e.message) || e)); throw e; }
  }
  note(kind, title, detail, state) { const a = this.start(kind, title); a[state || 'ok'](detail || ''); }
  list() { return this.items.map((x) => Object.assign({}, x)); }
}
module.exports = { Activity };
