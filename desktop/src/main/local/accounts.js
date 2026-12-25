'use strict';
/**
 * accounts.js — กติกาของบัญชีผู้ใช้โปรแกรม ใช้ร่วมกันทั้งเครื่องหลักและเครื่องอื่น (0.18)
 * - ชื่อผู้ใช้แบบเบอร์โทร พิมพ์มีขีดหรือเว้นวรรคได้ · บัญชีที่เข้าได้เสมอ (kind = always) มาจากเว็บ ไม่มีชื่อหรือรหัสอยู่ในโปรแกรม
 * - รวมบัญชีจากเว็บกับในเครื่อง: บทบาทและเปิดปิดตามเว็บ รหัสผ่านใช้ของที่ตั้งทีหลัง (pw_at) บัญชีคนละคนที่ชื่อซ้ำไม่รวมกัน
 */
const NAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const PW = ['pw_hash', 'pw_salt', 'pw_iter', 'pw_at', 'must_change'];

/** ชื่อผู้ใช้ที่พิมพ์ → รูปที่เก็บ (เหมือนเว็บ: มีแต่ตัวเลขกับขีด/ช่องว่าง ให้ตัดเหลือตัวเลข) */
function norm(u) { const s = String(u || '').trim().toLowerCase(), d = s.replace(/[\s-]/g, ''); return /^\d+$/.test(d) ? d : s; }
const isAlways = (r) => !!r && String(r.kind || '').toLowerCase() === 'always';
const off = (v) => String(v).toUpperCase() === 'FALSE';
const pwAt = (r) => String(r.pw_at || r.updated_at || '');

/**
 * cur: แถวในเครื่อง · web: แถวจากเว็บ (วัตถุ) · opt { full: รายการครบทุกบัญชี, wait: ชื่อที่แสดงซึ่งแก้ในเครื่อง { username: { was } } }
 * คืนแถวใหม่ทั้งชุด (แก้ใน cur) · ไม่ลบแถวใด
 */
function merge(cur, web, opt) {
  opt = opt || {}; const wait = opt.wait || {}, by = {}, seen = {}; cur.forEach((u) => { by[u.username] = u; });
  (web || []).forEach((w) => {
    const u = String(w.username || ''); if (!u) return; seen[u] = 1; const l = by[u];
    if (!l) { if (w.pw_hash) { cur.push(w); by[u] = w; } return; }
    if (l.origin_id && l.origin_id !== w.origin_id) return; // สร้างในเครื่องนี้และยังไม่ได้รับ: ชื่อซ้ำกับคนอื่นบนเว็บ ห้ามรวม
    if (wait[u]) { if (String(w.display_name || '') === wait[u].was && w.display_name !== l.display_name) w.display_name = l.display_name; else delete wait[u]; }
    ['display_name', 'person_id', 'roles', 'active', 'note', 'kind', 'origin_id', 'origin_device'].forEach((c) => { if (w[c] !== undefined) l[c] = w[c]; });
    if (isAlways(l)) l.active = 'TRUE';
    if (w.pw_hash && w.pw_hash !== l.pw_hash && pwAt(w) > pwAt(l)) { PW.concat('updated_at').forEach((c) => { if (w[c] !== undefined) l[c] = w[c]; }); l.failed_count = 0; l.locked_until = ''; }
  });
  if (opt.full) cur.forEach((l) => { if (!seen[l.username] && !isAlways(l) && !(l.origin_id && (opt.pending || []).indexOf(l.username) >= 0)) l.active = 'FALSE'; }); // เว็บไม่ส่งมา = ปิดใช้
  return cur;
}

module.exports = { norm, merge, isAlways, off, NAME_RE, PW };
