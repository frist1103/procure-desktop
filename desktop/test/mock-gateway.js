'use strict';
/** ประตูจำลอง ทำตามพฤติกรรมของ Gateway.gs/AppAuth.gs 0.4.2 (สำหรับชุดทดสอบเท่านั้น) */
const http = require('http');
const crypto = require('crypto');

function stamp(ms) { const t = new Date(ms + 7 * 3600e3).toISOString(); return t.slice(0, 10) + ' ' + t.slice(11, 19); }

function createMock() {
  const st = {
    now: Date.parse('2026-12-22T09:00:00+07:00'),
    dataVersion: 'v1',
    users: { officer1: { password: 'Temp12345', must_change: true, roles: ['officer'], fails: 0, active: true } },
    sessions: {}, // token -> {username, revoked}
    procs: {},
    log: []
  };
  const proc = (id, upd, extra) => Object.assign({ proc_id: id, fiscal_year: '2570', proc_no: '', status: 'draft', subject: 'งานทดสอบ ' + id, vendor_id: 'V1', total_amount: 1000, updated_at: upd, rev: 1 }, extra || {});
  st.procs.PR00001 = { proc: proc('PR00001', '2026-12-20 10:00:00', { proc_no: '13', status: 'requested' }), items: [{ proc_id: 'PR00001', line_no: 1, description: 'โดรน', qty: 1, unit: 'ลำ', unit_price: 1000, amount: 1000 }], specs: [], committees: [{ proc_id: 'PR00001', kind: 'inspect', seq: 1, person_id: 'P1', role_label: 'ประธาน' }], quotes: [] };
  st.procs.PR00002 = { proc: proc('PR00002', '2026-12-21 11:00:00'), items: [], specs: [], committees: [], quotes: [] };
  const compact = (rows, cols) => ({ cols, rows: rows.map((r) => cols.map((c) => (r[c] === undefined ? '' : r[c]))) }); // เหมือน compact_ ใน Cache.gs
  const ref = () => ({ level: 'staff', builtAt: '2026-12-22 09:00:00', config: { school_name: 'โรงเรียนทดสอบ', fiscal_year_current: '2570' },
    vendors: compact([{ vendor_id: 'V1', vendor_name: 'ร้านทดสอบ', branch: '' }], ['vendor_id', 'vendor_name', 'branch', 'province']),
    departments: compact([], ['dept_id', 'dept_name', 'dept_type']), items: compact([], ['item_code', 'cat_code', 'item_name', 'unit']),
    personnel: compact([{ person_id: 'P1', full_name: 'ครูทดสอบ หนึ่ง' }], ['person_id', 'full_name', 'staff_type', 'position', 'position_title', 'dept', 'status']) });
  const meta = { version: '0.4.2', status: { draft: 'ร่าง', requested: 'ขอซื้อแล้ว', ordered: 'สั่งซื้อแล้ว', inspected: 'ตรวจรับแล้ว', issued: 'เบิกแล้ว', void: 'ยกเลิก' }, statusOrder: ['draft', 'requested', 'ordered', 'inspected', 'issued'] };

  const err = (code, message) => ({ ok: false, error: { code, message } });
  function handle(req) {
    st.log.push(req.action);
    const a = req.action;
    if (a === 'ping' && !req.token) return { ok: true, data: { pong: true, version: '0.4.2', env: 'test' } };
    if (a === 'login') {
      const u = st.users[String(req.username || '').toLowerCase()];
      if (!u || !u.active || u.password !== req.password) return err('BAD_LOGIN', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      const token = crypto.randomBytes(16).toString('hex');
      const others = Object.values(st.sessions).filter((s) => s.username === req.username && !s.revoked).length;
      st.sessions[token] = { username: req.username, revoked: false, device: req.device };
      return { ok: true, data: { token, session_id: 'S1', user: { username: req.username, display_name: 'เจ้าหน้าที่ทดสอบ', roles: u.roles, must_change: u.must_change }, must_change: u.must_change, others: [], warning: others ? 'บัญชีนี้ใช้อยู่ที่เครื่องอื่น ' + others + ' เครื่อง' : '' } };
    }
    if (!req.token) return err('NO_TOKEN', 'ต้องล็อกอินก่อน');
    const s = st.sessions[req.token];
    if (!s) return err('BAD_TOKEN', 'บัตรผ่านไม่ถูกต้อง — กรุณาล็อกอินใหม่');
    if (s.revoked) return err('REVOKED', 'ถูกสั่งออกจากระบบ — กรุณาล็อกอินใหม่');
    const u = st.users[s.username];
    if (u.must_change && !['ping', 'me', 'logout', 'change_password'].includes(a)) return err('MUST_CHANGE', 'ต้องเปลี่ยนรหัสผ่านก่อนใช้งาน');
    switch (a) {
      case 'ping': return { ok: true, data: { valid: true, user: { username: s.username, roles: u.roles, must_change: u.must_change }, others: [], warning: '', version: '0.4.2', data_version: st.dataVersion } };
      case 'change_password':
        if (req.old_password !== u.password) return err('BAD_LOGIN', 'รหัสผ่านเดิมไม่ถูกต้อง');
        if (String(req.new_password).length < 8) return err('WEAK_PASSWORD', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
        u.password = req.new_password; u.must_change = false; return { ok: true, data: { changed: true } };
      case 'logout': s.revoked = true; return { ok: true, data: { logged_out: true } };
      case 'pull': {
        const since = String(req.since || '');
        const procs = Object.values(st.procs).filter((d) => !since || d.proc.updated_at > since);
        return { ok: true, data: { server_time: stamp(st.now), data_version: st.dataVersion, meta, procs, ref: req.include && req.include.ref === false ? null : ref() } };
      }
      default: return err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง');
    }
  }

  const server = http.createServer((rq, rs) => {
    let body = '';
    rq.on('data', (c) => { body += c; });
    rq.on('end', () => {
      if (st.offline) { rq.socket.destroy(); return; }
      if (st.html) { rs.writeHead(200, { 'Content-Type': 'text/html' }); rs.end('<html>Sign in</html>'); return; }
      let out;
      try { out = handle(JSON.parse(body)); } catch (e) { out = err('BAD_JSON', 'คำขอไม่ใช่ JSON'); }
      Object.assign(out, { api_version: '1', ms: 1, server_time: stamp(st.now) });
      rs.writeHead(200, { 'Content-Type': 'application/json' });
      rs.end(JSON.stringify(out));
    });
  });
  return { st, server, listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + server.address().port + '/exec'))), close: () => new Promise((r) => server.close(r)), stamp };
}

module.exports = { createMock };
