'use strict';
/** คำสั่งใหม่ของเว็บ 0.8.0 ตาม v0.18/gateway.md (ฉบับ 3) ต่อจากประตูจำลองเดิม · ชื่อคนและเครื่องสมมติทั้งหมด */
const crypto = require('crypto');
const CAPS = ['item_upsert', 'user_name', 'stock', 'device', 'accounts', 'right', 'draft', 'request', 'doc_list', 'view', 'claim_force'];
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex'), E = (code, message) => ({ ok: false, error: { code, message } }), OK = (data) => ({ ok: true, data });
const hash = (pw, salt) => crypto.pbkdf2Sync(Buffer.from(pw, 'utf8'), Buffer.from(salt, 'base64'), 2000, 32, 'sha256').toString('base64');

/** m: createMock() · handle: ตัวตอบเดิม · คืนตัวตอบใหม่ */
module.exports = (st, handle, ref, meta, stamp) => {
  st.caps = CAPS.slice(); st.devices = {}; st.drafts = {}; st.requests = st.requests || []; st.forced = []; st.kind = {}; st.accounts = {}; st.files = [];
  const now = () => stamp(st.now), norm = (u) => { const s = String(u || '').trim().toLowerCase(), d = s.replace(/[\s-]/g, ''); return /^\d+$/.test(d) ? d : s; };
  const claimed = () => (st.claimed && st.claimed.device) || '', nameOf = (id) => (st.devices[id] || {}).name || id;
  const procsNow = () => (st.web && st.web.Procurement ? st.web.Procurement.rows.map((r) => { const o = {}; st.web.Procurement.cols.forEach((c, i) => { o[c] = r[i]; }); return o; }) : Object.values(st.procs).map((d) => d.proc));
  const counters = () => { const W = st.web && st.web.Counter, l = W ? W.rows.map((r) => { const o = {}; W.cols.forEach((c, i) => { o[c] = r[i]; }); return { key: o.counter_key, year: String(o.fiscal_year), last_no: Number(o.last_no) }; }) : [{ key: 'PROC', year: '2570', last_no: st.counter.PROC }, { key: 'INSPECT_ORDER', year: '2570', last_no: st.counter.INSPECT }]; return l; };
  const right = (id) => ({ on: !!st.claimed, holder: claimed() ? { device_id: claimed(), name: nameOf(claimed()), since: st.since || '', last_seen: (st.devices[claimed()] || {}).seen || '', last_push: st.lastPush || '' } : null, me: { can_number: !!(st.devices[id] || {}).can, holder: claimed() === id }, request: st.rightReq || null, denied: st.denied || null, reserved_for: st.reserved || '', forced: st.forced });
  /** บัญชีทั้งหมด: รหัสตั้งบนเว็บ (users.password) หรือแฮชจากเครื่อง (accounts) */
  const accs = () => Object.keys(st.users).map((k) => { const u = st.users[k], a = st.accounts[k] || {}, salt = a.pw_salt || Buffer.from('salt-' + k).toString('base64'), h = a.pw_hash || (u.password ? hash(u.password, salt) : ''); return { username: k, display_name: u.display_name || a.display_name || '', person_id: '', roles: u.roles.join(','), active: u.active === false ? 'FALSE' : 'TRUE', must_change: u.must_change ? 'TRUE' : 'FALSE', kind: st.kind[k] || '', origin_id: a.origin_id || '', origin_device: a.device || '', pw_hash: u.active === false ? '' : h, pw_salt: salt, pw_iter: 2000, pw_at: u.pw_at || a.pw_at || u.updated_at || '', updated_at: u.updated_at || '' }; });
  const staff = (u) => u.roles.some((r) => ['officer', 'head', 'admin'].includes(r));
  return (req) => {
    const a = req.action, s = st.sessions[req.token], u = s && !s.revoked && st.users[s.username];
    if (a === 'login') {
      const n = norm(req.username), U = st.users[n], A = st.accounts[n]; if (U && U.password === undefined && A && A.pw_hash === hash(String(req.password), A.pw_salt)) { U.password = req.password; }
      if (req.device_id && st.devices[req.device_id] && st.devices[req.device_id].off) return E('DEVICE_OFF', 'ผู้ดูแลระบบปิดการใช้งานเครื่องนี้');
      const r = handle(Object.assign({}, req, { username: n })); if (!r.ok) return r; r.data.caps = st.caps;
      if (req.device_id && staff(U)) { const d = st.devices[req.device_id] || (st.devices[req.device_id] = { can: false }); d.key = sha(req.device_key); d.name = req.device; d.status = 'active'; d.seen = now(); r.data.device = { status: 'active', can_number: !!d.can }; } r.data.user.username = n; return r;
    }
    if (a === 'device') {
      st.log.push('device:' + req.op); const d = st.devices[req.device_id]; if (d && d.off) return E('DEVICE_OFF', 'ผู้ดูแลระบบปิดการใช้งานเครื่องนี้');
      if (req.op === 'join') { if (!d) st.devices[req.device_id] = { key: sha(req.device_key), name: req.device, status: 'pending', can: false }; return OK({ status: st.devices[req.device_id].status }); }
      if (!d || d.status !== 'active') return E('NOT_ENROLLED', 'ยังไม่ได้ขึ้นทะเบียน'); if (d.key !== sha(req.device_key)) return E('BAD_DEVICE', 'กุญแจไม่ตรง'); d.seen = now();
      if (req.op === 'update') return OK({ accounts: accs(), ref: req.data_version === st.dataVersion ? null : ref(), meta, data_version: st.dataVersion, right: right(req.device_id), counters: counters(), caps: st.caps, server_time: now() });
      if (req.op === 'account_new') return OK({ results: (req.accounts || []).map((x) => { const same = Object.keys(st.accounts).find((k) => st.accounts[k].origin_id === x.origin_id); if (same) return { origin_id: x.origin_id, status: 'same', username: same }; if (st.users[x.username]) return { origin_id: x.origin_id, status: 'duplicate', username: x.username + '-2' }; st.users[x.username] = { must_change: false, roles: ['officer'], fails: 0, active: true, display_name: x.display_name }; st.accounts[x.username] = Object.assign({ device: req.device_id }, x); return { origin_id: x.origin_id, status: 'active', username: x.username }; }) });
      return E('UNKNOWN_ACTION', 'ไม่รู้จัก');
    }
    const id = req.device_id;
    if (a === 'export_all' && req.claim && u) { const d = st.devices[req.device], adm = u.roles.includes('admin'); if (st.failClaim === 'before') { st.failClaim = ''; return 'DROP'; } const drop = st.failClaim === 'after'; if (drop) st.failClaim = '';
      if (req.force && claimed() !== req.device) { if (!adm) return E('FORBIDDEN', 'ต้องเป็นผู้ดูแล'); const c = counters(); for (const n of req.last_numbers || []) { const w = c.find((x) => x.key === n.key && x.year === String(n.year)); if (w && n.last_no < w.last_no) return E('BAD_NUMBER', 'น้อยกว่าเลขบนเว็บ'); } const old = claimed(); if (old) { st.prev = { device_id: old, name: nameOf(old), forced: true }; st.forced.push({ device_id: old, name: nameOf(old), at: now() }); if (st.devices[old]) st.devices[old].can = false; } st.claimed = { device: '', last: old }; st.reserved = ''; st.forces = (st.forces || 0) + 1; }
      if (claimed() && claimed() !== req.device) return E('CLAIMED', 'มีเครื่องอื่นถืออยู่'); if (st.reserved && st.reserved !== req.device && (st.prev || {}).device_id !== req.device) return E('RESERVED', 'คืนให้เครื่องอื่นไว้');
      if (d && !d.can) { if (!adm) return E('FORBIDDEN', 'เพิ่มเครื่องใหม่ต้องเป็นผู้ดูแล'); if (Object.values(st.devices).filter((x) => x.can).length >= 2) return E('NOT_ALLOWED', 'เครื่องที่ออกเลขได้เต็มแล้ว'); d.can = true; }
      const prev = st.prev || null, h = s.username, was = st.users[h].roles; st.users[h].roles = was.concat('admin'); const r = handle(req); st.users[h].roles = was; if (r.ok) { st.reserved = ''; st.rightReq = null; st.since = now(); r.data.prev = prev; r.data.counters = counters(); fix(r.data); } return drop ? 'DROP' : r; }
    if (a === 'export_all' && req.view) { const dv = st.devices[req.device_id], key = dv && dv.status === 'active' && !dv.off && dv.key === sha(req.device_key); if (!key && (!u || !staff(u))) return E('FORBIDDEN', 'ไม่มีสิทธิ์'); st.log.push('view'); if (req.data_version === st.dataVersion) return OK({ same: true });
      const n = Object.keys(st.users)[0], was = st.users[n].roles; st.sessions.VIEW = Object.assign({}, st.sessions[Object.keys(st.sessions)[0]], { username: n, revoked: false }); st.users[n].roles = was.concat('admin'); const r = handle({ action: 'export_all', token: 'VIEW' }); st.users[n].roles = was; delete st.sessions.VIEW; if (!r.ok) return r; delete r.data.tables.AppUsers; r.data.data_version = st.dataVersion; return r; }
    if (a === 'export_all') { const r = handle(req); if (r.ok) fix(r.data); return r; }
    if (a === 'push_rows' && u) {
      if (st.failPush === 'before') { st.failPush = ''; return 'DROP'; } if (st.failPush === 'after' && req.op !== 'release') { st.failPush = ''; handle(req); return 'DROP'; }
      if (req.op === 'release') { const old = claimed(); if (req.force) { if (!u.roles.includes('admin')) return E('FORBIDDEN', 'ต้องเป็นผู้ดูแล'); const c = counters(); for (const n of req.last_numbers || []) { const w = c.find((x) => x.key === n.key && x.year === String(n.year)); if (w && n.last_no < w.last_no) return E('BAD_NUMBER', 'น้อยกว่าเลขบนเว็บ'); } st.lastNumbers = req.last_numbers; }
        const r = handle(req); if (r === 'DROP' || r.ok || (r.error || {}).code === 'SERVER') { st.prev = { device_id: old, name: nameOf(old), last_push: st.lastPush || '', forced: !!req.force }; if (req.force) { st.forced.push({ device_id: old, name: nameOf(old), at: now() }); if (st.devices[old]) st.devices[old].can = false; } else { st.reserved = req.to || ''; st.rightReq = null; } } return r; }
      const r = handle(req); if (r.ok) { st.lastPush = now(); if (Object.keys(req.tables).some((n) => n !== 'AppUsers')) st.dataVersion = 'v' + (Number(String(st.dataVersion).replace(/\D/g, '') || 1) + 1); } return r;
    }
    if (['right', 'draft', 'inbox', 'request', 'doc_list'].includes(a)) {
      if (!u) return E('BAD_TOKEN', 'บัตรผ่านไม่ถูกต้อง'); if (!staff(u)) return E('FORBIDDEN', 'ไม่มีสิทธิ์'); st.log.push(a + ':' + (req.op || '')); const main = claimed() && claimed() === id;
      if (a === 'right') {
        if (req.op === 'request') { if (!(st.devices[id] || {}).can) return E('NOT_ALLOWED', 'เครื่องนี้ออกเลขไม่ได้'); st.denied = null; st.rightReq = { device_id: id, name: nameOf(id), by: s.username, at: now(), note: req.note || '' }; }
        if (req.op === 'cancel') st.rightReq = null; if (req.op === 'decline') { st.denied = { device_id: (st.rightReq || {}).device_id, at: now(), note: req.note || '' }; st.rightReq = null; }
        let clash; if (req.op === 'returned') { st.forced = st.forced.filter((x) => x.device_id !== id); clash = (req.numbers || []).map((n) => { const p = procsNow().find((x) => String(x.fiscal_year) === String(n.year) && parseInt(x[n.key === 'PROC' ? 'proc_no' : 'inspect_order_no'], 10) === n.no && x.proc_id && !(x.proc_id === n.proc_id && x.subject === n.subject)); return p ? { key: n.key, year: n.year, no: n.no, mine: { proc_id: n.proc_id, subject: n.subject }, web: { proc_id: p.proc_id, subject: p.subject } } : null; }).filter(Boolean); }
        return OK(Object.assign({ right: right(id) }, req.op === 'status' ? { counters: counters() } : {}, clash ? { clash } : {}));
      }
      if (a === 'draft') {
        const d = st.drafts[req.draft_id];
        if (req.op === 'send') { if (d && d.state === 'taken') return E('TAKEN', 'รับไปแล้วเป็นงาน ' + d.proc_id); if (d && d.rev >= req.rev && d.state === 'waiting') return OK({ draft_id: d.draft_id, state: d.state, rev: d.rev }); st.drafts[req.draft_id] = { draft_id: req.draft_id, rev: req.rev, kind: req.kind, title: req.title, payload: req.payload, state: 'waiting', by: s.username, by_name: u.display_name || s.username, device_id: id, updated_at: now() }; return OK({ draft_id: req.draft_id, state: 'waiting', rev: req.rev }); }
        if (req.op === 'mine') return OK(Object.values(st.drafts).filter((x) => x.by === s.username).map((x) => ({ draft_id: x.draft_id, title: x.title, state: x.state, rev: x.rev, proc_id: x.proc_id || '', reply: x.reply || '', updated_at: x.updated_at })));
        if (!d) return E('NOT_FOUND', 'ไม่พบร่าง'); if (req.op === 'cancel') { d.state = 'cancelled'; return OK({}); }
        if (!main) return E('NOT_MAIN', 'เครื่องหลักเท่านั้น'); if (req.op === 'take') { if (st.dropTake) { st.dropTake = false; return 'DROP'; } if (d.rev > req.rev) return E('CHANGED', 'มีฉบับใหม่กว่า'); d.state = 'taken'; d.proc_id = req.proc_id; return OK({ state: 'taken' }); } if (req.op === 'return') { d.state = 'returned'; d.reply = req.reply; return OK({}); }
      }
      if (a === 'inbox') { if (!main) return OK({ requests: [], drafts: [], right: right(id), counts: {} }); const ds = Object.values(st.drafts).filter((x) => x.state === 'waiting'), rq = st.requests.filter((x) => x.state === 'sent'); return OK(JSON.parse(JSON.stringify({ requests: rq, drafts: ds, right: right(id), counts: { requests: rq.length, drafts: ds.length } }))); }
      if (a === 'request') { const q = st.requests.find((x) => x.req_id === req.req_id); if (req.op === 'list') return OK(st.requests); if (!q) return E('NOT_FOUND', 'ไม่พบคำขอ'); if (req.op === 'take') { q.state = 'taken'; q.proc_id = req.proc_id; } if (req.op === 'return') { q.state = 'returned'; q.reply = req.reply; } return OK(q); }
      return OK(st.files);
    }
    if (a === 'upload' && u) { const ext = String(req.file_name).split('.').pop().toLowerCase(), same = st.files.find((f) => f.proc_id === req.proc_id && f.form_key === req.form_key && f.ext === ext && f.sha === req.sha); if (same) return OK({ same: true }); st.files.push({ proc_id: req.proc_id, form_key: req.form_key, form_name: req.form_name, ext, sha: req.sha, at: now(), name: req.file_name }); }
    // เครื่องหลักส่งสำเนาแล้ว: การดึงงานของเครื่องอื่นเห็นฉบับที่ส่ง
    if (a === 'pull' && u && !u.must_change && st.web && st.web.Procurement) { const T = (n) => { const w = st.web[n]; return w ? w.rows.map((r) => { const o = {}; w.cols.forEach((c, i) => { o[c] = r[i]; }); return o; }) : []; }, since = String(req.since || ''), k = [['ProcItem', 'items'], ['ProcSpec', 'specs'], ['ProcCommittee', 'committees'], ['ProcQuote', 'quotes']]; return OK({ server_time: now(), data_version: st.dataVersion, meta, ref: req.include && req.include.ref === false ? null : ref(), procs: T('Procurement').filter((p) => !since || String(p.updated_at) > since).map((p) => { const d = { proc: p }; k.forEach(([t, f]) => { d[f] = T(t).filter((r) => r.proc_id === p.proc_id); }); return d; }) }); }
    const r = handle(req); if (a === 'ping' && r.ok) { r.data.caps = st.caps; if (st.others) r.data.others = st.others; } if (a === 'change_password' && r.ok) { u.pw_at = now(); u.updated_at = now(); } return r;
  };
  function fix(d) { d.caps = st.caps; if (d.tables.AppUsers) { const l = accs(), c = Object.keys(l[0]); d.tables.AppUsers = { cols: c, rows: l.map((o) => c.map((k) => o[k])) }; d.counts.AppUsers = l.length; } }
};
