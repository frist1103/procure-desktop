'use strict';
/**
 * gateway.js — คุยกับลิงก์ประตู (Gateway.gs) ของระบบจัดซื้อ
 * POST <url>  Content-Type: text/plain  body = JSON  → { ok, data | error:{code,message}, api_version, ms, server_time }
 * Apps Script ตอบผ่าน redirect 302 ไป googleusercontent (fetch ตามให้เอง)
 */

/** รหัสข้อผิดพลาดที่แปลว่าบัตรผ่านใช้ไม่ได้แล้ว → ต้องล็อกอินใหม่ (ข้อมูลในเครื่องไม่หาย) */
const SESSION_DEAD = ['NO_TOKEN', 'BAD_TOKEN', 'REVOKED', 'EXPIRED', 'DISABLED'];

class GatewayError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.code = code;
    Object.assign(this, extra || {});
  }
  get sessionDead() { return SESSION_DEAD.includes(this.code); }
  get offline() { return this.code === 'OFFLINE' || this.code === 'TIMEOUT'; }
}

const URL_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;

function isGatewayUrl(url, allowLocal) {
  const u = String(url || '').trim();
  if (URL_RE.test(u)) return true;
  return !!allowLocal && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/?/.test(u); // ใช้เฉพาะชุดทดสอบ
}

class Gateway {
  /** opt: { url, timeoutMs, fetch, allowLocal } */
  constructor(opt) {
    this.url = String(opt.url || '').trim();
    this.timeoutMs = opt.timeoutMs || 60000;
    this.fetch = opt.fetch || globalThis.fetch;
    if (!isGatewayUrl(this.url, opt.allowLocal)) throw new GatewayError('BAD_URL', 'ลิงก์เชื่อมต่อต้องเป็นลิงก์ Apps Script ที่ลงท้ายด้วย /exec');
    this.token = '';
  }

  /** opt.timeoutMs: คำสั่งที่เว็บใช้เวลานาน เช่น รับข้อมูลทั้งฐาน */
  async call(action, params, opt) {
    const body = Object.assign({ action }, params || {});
    // เข้าด้วยบัญชีในเครื่องขณะไม่มีอินเทอร์เน็ต: ยังไม่มีบัตรผ่านของเว็บ ถือว่าออฟไลน์ ไม่ใช่ถูกให้ออกจากระบบ
    if (this.soft && !this.token && !body.token && !/^(login|ping|device)$/.test(action)) throw new GatewayError('OFFLINE', 'ยังไม่ได้เชื่อมกับเว็บในการเข้าใช้ครั้งนี้');
    if (this.token && action !== 'login' && body.token === undefined) body.token = this.token;
    const ctl = new AbortController();
    const limit = (opt && opt.timeoutMs) || this.timeoutMs, timer = setTimeout(() => ctl.abort(), limit);
    let res, text;
    try {
      res = await this.fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: ctl.signal });
      text = await res.text();
    } catch (e) {
      if (e && e.name === 'AbortError') throw new GatewayError('TIMEOUT', 'เว็บตอบช้าเกิน ' + Math.round(limit / 1000) + ' วินาที');
      throw new GatewayError('OFFLINE', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (ตรวจอินเทอร์เน็ต)');
    } finally { clearTimeout(timer); }
    let out;
    try { out = JSON.parse(text); } catch (e) {
      // Apps Script ตอบหน้า HTML เมื่อลิงก์ผิด/ถูกปิด/ต้องล็อกอิน Google
      throw new GatewayError('BAD_RESPONSE', 'เซิร์ฟเวอร์ไม่ได้ตอบเป็นข้อมูลของระบบ (HTTP ' + (res && res.status) + ') ตรวจลิงก์เชื่อมต่อ');
    }
    if (!out || typeof out !== 'object') throw new GatewayError('BAD_RESPONSE', 'คำตอบของเซิร์ฟเวอร์ไม่ถูกต้อง');
    if (!out.ok) {
      const er = out.error || {};
      throw new GatewayError(er.code || 'SERVER', er.message || 'เซิร์ฟเวอร์แจ้งข้อผิดพลาด', { serverTime: out.server_time });
    }
    return { data: out.data, serverTime: out.server_time, ms: out.ms, apiVersion: out.api_version };
  }

  ping() { return this.call('ping'); }
  /** ident: { device_id, device_key } ขึ้นทะเบียนเครื่องนี้กับเว็บเมื่อเข้าสำเร็จ */
  async login(username, password, device, ident) {
    const r = await this.call('login', Object.assign({ username, password, device }, ident || {}));
    this.token = r.data.token;
    return r;
  }
  me() { return this.call('me'); }
  logout() { return this.call('logout'); }
  changePassword(oldPw, newPw) { return this.call('change_password', { old_password: oldPw, new_password: newPw }); }
  pull(since, withRef) { return this.call('pull', { since: since || '', include: { ref: withRef !== false, cmte_flex: 1 } }); }
}

module.exports = { Gateway, GatewayError, isGatewayUrl, SESSION_DEAD };
