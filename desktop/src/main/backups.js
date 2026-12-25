'use strict';
/**
 * backups.js — สำเนาสำรองในเครื่อง (รุ่น 0.11)
 * ทุกครั้งที่บันทึกงาน/ยืนยันขั้น/ยกเลิกงาน/ย้ายข้อมูล → ถ่ายสำเนาไฟล์ฐานในเครื่องทั้งหมดเก็บไว้
 * เก็บล่าสุด KEEP ชุด (เก่ากว่านั้นลบทิ้ง) · การดึงข้อมูลเบื้องหลังสำรองวันละครั้งพอ (ไม่ให้ชุดเก่าถูกเบียดออกเร็ว)
 * ไฟล์ฐานเสีย → เปิดจากสำเนาล่าสุดที่อ่านได้
 */
const fs = require('fs');
const path = require('path');

const KEEP = 30, KEEP_DB = 15;
const DAILY_REASONS = ['sync'];

function stamp(d) {
  const t = new Date(d.getTime() + 7 * 3600e3).toISOString(); // เวลาไทย
  return t.slice(0, 10).replace(/-/g, '') + '-' + t.slice(11, 19).replace(/:/g, '') + '-' + String(d.getTime() % 1000).padStart(3, '0');
}
function thaiDay(d) { return new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10); }

class Backups {
  /** files(): รายการไฟล์ที่ต้องสำรอง (พาธเต็ม) — เรียกทุกครั้งที่สำรอง เพราะไฟล์ของผู้ใช้เปลี่ยนตามการล็อกอิน */
  constructor(dir, files, opt) {
    this.dir = dir;
    this.files = files;
    this.keep = (opt && opt.keep) || KEEP;
    this.now = (opt && opt.now) || (() => new Date());
  }

  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir).filter((n) => /^\d{8}-\d{6}-\d{3}-[a-z-]+$/.test(n)); } catch (e) { return []; }
    names.sort().reverse();
    return names.map((n) => {
      const m = n.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-\d{3}-(.+)$/);
      let files = [];
      try { files = fs.readdirSync(path.join(this.dir, n)); } catch (e) { /* ว่าง */ }
      return { name: n, at: m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ':' + m[6], reason: m[7], files };
    });
  }

  /** ถ่ายสำเนา — คืนชื่อชุด หรือ null ถ้าข้าม (ไม่มีไฟล์ หรือสำรองแบบวันละครั้งไปแล้ว) */
  snapshot(reason) {
    reason = String(reason || 'manual').toLowerCase().replace(/[^a-z-]/g, '') || 'manual';
    let now = this.now();
    if (DAILY_REASONS.includes(reason) && this.list().some((b) => b.at.slice(0, 10) === thaiDay(now))) return null;
    const src = (this.files() || []).filter((f) => f && fs.existsSync(f));
    if (!src.length) return null;
    const last = (this.list()[0] || { name: '' }).name.slice(0, 19); while (last && stamp(now) === last) now = new Date(now.getTime() + 1); // สองชุดในมิลลิวินาทีเดียวกัน: ชุดหลังต้องเรียงทีหลัง
    const name = stamp(now) + '-' + reason;
    const tmp = path.join(this.dir, '.tmp-' + name);
    fs.mkdirSync(tmp, { recursive: true });
    for (const f of src) fs.copyFileSync(f, path.join(tmp, path.basename(f)));
    fs.renameSync(tmp, path.join(this.dir, name)); // ชุดที่เห็นในรายการจึงครบเสมอ
    this.prune();
    return name;
  }

  prune() {
    // สำเนาก่อนแก้ในหน้าฐานข้อมูล (แก้หลายช่องติดกัน = หลายชุด) นับแยก ไม่เบียดสำเนาของงานประจำ
    const all = this.list(), db = all.filter((b) => b.reason === 'db-edit');
    all.filter((b) => b.reason !== 'db-edit').slice(this.keep).concat(db.slice(KEEP_DB)).forEach((b) => { fs.rmSync(path.join(this.dir, b.name), { recursive: true, force: true }); });
  }

  /** หาไฟล์ชื่อนี้จากชุดใหม่สุดที่ผ่าน ok(buf) — คืน { buf, backup } หรือ null */
  latestGood(basename, ok) {
    for (const b of this.list()) {
      const f = path.join(this.dir, b.name, basename);
      if (!fs.existsSync(f)) continue;
      const buf = fs.readFileSync(f);
      try { if (ok(buf)) return { buf, backup: b }; } catch (e) { /* ชุดนี้ก็เสีย ลองชุดถัดไป */ }
    }
    return null;
  }
}

module.exports = { Backups, KEEP };
