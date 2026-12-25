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
    vendors: compact(st.vendors || [{ vendor_id: 'V1', vendor_name: 'ร้านทดสอบ', branch: '' }], ['vendor_id', 'vendor_name', 'branch', 'province']),
    departments: compact(st.depts || [{ dept_id: 'D1', dept_name: 'วิชาการ', dept_type: 'กลุ่มงาน' }], ['dept_id', 'dept_name', 'dept_type']),
    forms: compact(st.forms || [{ form_key: 'F04', form_name: 'รายงานขอซื้อ' }], ['form_key', 'form_name']), projects: compact(st.projects || [], ['project_id', 'project_name', 'activity_name', 'fiscal_year', 'budget_amount', 'admin_group', 'responsible_unit', 'budget_source', 'buy_month', 'rationale', 'objectives', 'owner_person_id']),
    signers: compact([], ['sign_key', 'sign_label', 'person_id']), categories: compact(st.cats || [], ['cat_code', 'cat_name', 'type']), items: compact(st.items || [], ['item_code', 'cat_code', 'item_name', 'unit']),
    personnel: compact(st.people || [{ person_id: 'P1', full_name: 'ครูทดสอบ หนึ่ง' }], ['person_id', 'full_name', 'staff_type', 'position', 'position_title', 'dept', 'status']) });
  const meta = require('./fixtures/meta.json'); // กฎจริงของเซิร์ฟเวอร์ 0.4.2 (สร้างจาก Procure.gs)
  st.counter = { PROC: 18, INSPECT: 19 };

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
      case 'export_all': { // เหมือน gwExportAll_ (GatewayExport.gs 0.12): ย้ายข้อมูล = ผู้ดูแลเท่านั้น · เครื่องตัวหลักดึงตารางของเว็บได้
        const partial = Array.isArray(req.tables);
        if (partial && !(st.claimed && st.claimed.device && req.device === st.claimed.device)) return err('NOT_MAIN', 'เครื่องนี้ไม่ใช่ตัวหลักของระบบ');
        if (!partial && !u.roles.includes('admin')) return err('FORBIDDEN', 'ย้ายข้อมูลลงเครื่องได้เฉพาะผู้ดูแลระบบ');
        if (req.claim) { if (st.claimed && st.claimed.device && st.claimed.device !== req.device) return err('CLAIMED', 'เครื่องอื่นเป็นตัวหลักอยู่แล้ว'); st.claimed = { device: req.device }; st.claims = (st.claims || 0) + 1; }
        if (st.exportFail) return err('SERVER', st.exportFail);
        const procs = Object.values(st.procs);
        const users = Object.keys(st.users).map((k) => {
          const salt = Buffer.from('salt-' + k).toString('base64');
          return { username: k, roles: st.users[k].roles.join(','), active: st.users[k].active === false ? 'FALSE' : 'TRUE', must_change: st.users[k].must_change ? 'TRUE' : 'FALSE', display_name: st.users[k].display_name || '',
            pw_salt: salt, pw_iter: 2000, pw_hash: crypto.pbkdf2Sync(Buffer.from(String(st.users[k].password || 'x'), 'utf8'), Buffer.from(salt, 'base64'), 2000, 32, 'sha256').toString('base64'), updated_at: st.users[k].updated_at || '' };
        });
        const more = (base, rows) => st.fullExport ? [...new Set(base.concat(...rows.map((r) => Object.keys(r))))] : base, pr = procs.map((d) => d.proc), it = [].concat(...procs.map((d) => d.items.map((i) => Object.assign({ proc_id: d.proc.proc_id }, i))));
        const T = {
          Config: compact([{ key: 'school_name', value: 'โรงเรียนทดสอบ' }, { key: 'fiscal_year_current', value: '2570' }].concat(st.planSheetUrl ? [{ key: 'plan_sheet_url', value: st.planSheetUrl }] : []), ['key', 'value', 'note']),
          Vendor: compact(st.vendors || [{ vendor_id: 'V1', vendor_name: 'ร้านทดสอบ', branch: '' }], ['vendor_id', 'vendor_name', 'branch']),
          Procurement: compact(pr, more(['proc_id', 'fiscal_year', 'proc_no', 'status', 'subject', 'vendor_id', 'total_amount', 'updated_at', 'rev'], pr)),
          ProcItem: compact(it, more(['proc_id', 'line_no', 'description', 'qty', 'unit', 'unit_price', 'amount'], it)),
          Counter: compact([{ counter_key: 'PROC', fiscal_year: '2570', last_no: st.counter.PROC, prefix: '' }].concat(st.counter.INSPECT ? [{ counter_key: 'INSPECT_ORDER', fiscal_year: '2570', last_no: st.counter.INSPECT, prefix: 'พ' }] : []), ['counter_key', 'fiscal_year', 'last_no', 'prefix', 'note']),
          NumberLog: compact((st.numberLog || [{ series_key: 'PROC', year: '2570', no: 18, no_text: '18/2570', status: 'used' }]), ['series_key', 'year', 'no', 'no_text', 'proc_id', 'at', 'by', 'status', 'note']),
          AppUsers: compact(users, ['username', 'display_name', 'roles', 'active', 'must_change', 'pw_hash', 'pw_salt', 'pw_iter', 'updated_at']),
          Personnel: compact((st.people || [{ person_id: 'P1', full_name: 'ครูทดสอบ หนึ่ง' }]).concat(st.personnelExtra || []).map((p) => Object.assign({ first_name: String(p.full_name).split(' ')[0], last_name: String(p.full_name).split(' ')[1] || '', status: 'active' }, p)), ['person_id', 'first_name', 'last_name', 'full_name', 'position_title', 'dept', 'status']),
          OwnerWish: compact(st.wishes || [], ['wish_id', 'item_code', 'item_name', 'qty', 'unit', 'brand', 'spec', 'strict', 'requester', 'project_id', 'activity_name', 'project_name', 'state', 'created_by', 'updated_at']),
          ...(st.fullExport ? {
            Department: compact(st.depts || [], ['dept_id', 'dept_name', 'dept_type', 'active']),
            Category: compact(st.cats || [{ cat_code: '101', cat_name: 'วัสดุสำนักงาน', type: 'วัสดุ' }], ['cat_code', 'cat_name', 'type']),
            Item: compact((st.items || []).map((i) => Object.assign({ cat_code: '101' }, i)), ['item_code', 'cat_code', 'item_name', 'unit', 'updated_at']),
            Project: compact((st.projects || []).map((p) => Object.assign({ active: 'TRUE', plan_status: 'อนุมัติ' }, p)), ['project_id', 'fiscal_year', 'project_name', 'responsible_unit', 'owner_person_id', 'budget_amount', 'budget_source', 'active', 'activity_name', 'admin_group', 'plan_status', 'buy_month', 'rationale', 'objectives']),
            ItemBrand: compact(st.brands || [], ['brand_id', 'item_code', 'item_name', 'brand', 'model', 'spec', 'unit', 'price', 'price_date', 'shop', 'active']),
            FormTemplate: compact((st.forms || []).map((f, i) => Object.assign({ seq: i + 1, active: 'TRUE', step: [1, 1, 1, 2, 2, 3, 3, 3, 3, 3, 4, 5][i] || 1 }, f)), ['form_key', 'form_name', 'seq', 'active', 'step']),
            Signers: compact([{ sign_key: 'DIRECTOR', sign_label: 'ผู้อำนวยการ', person_id: 'P1', active: 'TRUE' }, { sign_key: 'PROC_OFFICER', sign_label: 'เจ้าหน้าที่', person_id: 'P5', active: 'TRUE' }, { sign_key: 'PROC_HEAD', sign_label: 'หัวหน้าเจ้าหน้าที่', person_id: 'P6', active: 'TRUE' }], ['sign_key', 'sign_label', 'person_id', 'active']),
            ProcSpec: compact([], ['proc_id', 'section', 'line_no', 'text']), ProcCommittee: compact([].concat(...procs.map((d) => (d.committees || []).map((c) => Object.assign({ proc_id: d.proc.proc_id }, c)))), ['proc_id', 'kind', 'seq', 'person_id', 'role_label']), ProcQuote: compact([], ['proc_id', 'seq', 'vendor_id', 'offered_price', 'agreed_price'])
          } : {}),
          ProjectInbox: compact(st.inbox || [], ['inbox_id', 'project_id', 'activity_name', 'data_json', 'state', 'at', 'client'])
        };
        // ตารางที่เครื่องหลักส่งขึ้นมาแล้ว: ใช้ฉบับที่ส่งมา (เหมือนชีตบนเว็บหลัง push_rows)
        Object.keys(st.web || {}).forEach((n) => { const w = st.web[n];
          if (w.mode === 'replace') T[n] = { cols: w.cols, rows: w.rows };
          else if (T[n]) { const ki = T[n].cols.indexOf(w.key), wk = w.cols.indexOf(w.key);
            w.rows.forEach((r) => { let cur = T[n].rows.find((x) => String(x[ki]) === String(r[wk]));
              if (!cur && w.mode === 'upsert') { cur = T[n].cols.map(() => ''); T[n].rows.push(cur); }
              if (cur) w.cols.forEach((c, i) => { let j = T[n].cols.indexOf(c); if (j < 0) { T[n].cols.push(c); T[n].rows.forEach((x) => x.push('')); j = T[n].cols.length - 1; } cur[j] = r[i]; }); }); } });
        if (partial) Object.keys(T).forEach((k) => { if (!req.tables.includes(k)) delete T[k]; });
        const counts = {}; Object.keys(T).forEach((k) => { counts[k] = T[k].rows.length; });
        if (st.exportBadCount) counts[st.exportBadCount] += 1; // จำลองเซิร์ฟเวอร์บอกจำนวนไม่ตรงกับที่ส่ง
        return { ok: true, data: { tables: T, counts, env: 'test', version: '0.6.0', data_version: st.dataVersion, server_time: stamp(st.now), claimed: !!req.claim, caps: st.caps || ['item_upsert'] } };
      }
      case 'push_rows': {
        if (st.pushFail) return err(st.pushFail === 'offline' ? 'OFFLINE' : 'SERVER', 'ส่งไม่ได้');
        if (req.op === 'release') {
          if (req.force) { if (!u.roles.includes('admin')) return err('FORBIDDEN', 'ปลดเครื่องหลักได้เฉพาะผู้ดูแลระบบ'); const old = st.claimed && st.claimed.device; st.claimed = { device: '', last: old }; if (st.errAfterRelease) return err('SERVER', 'Cannot convert undefined or null to object'); return { ok: true, data: { released: true, forced: true, old } }; }
          if (st.claimed && !st.claimed.device && st.claimed.last === req.device) return { ok: true, data: { released: true, again: true } };
          if (!st.claimed || req.device !== st.claimed.device) return err('NOT_MAIN', 'เครื่องนี้ไม่ใช่ตัวหลัก');
          const bad = Object.keys(req.counts || {}).filter((n) => st.web && st.web[n] && st.web[n].rows.length !== req.counts[n]);
          if (bad.length) return err('NOT_SYNCED', 'จำนวนแถวบนเว็บไม่ตรงกับเครื่อง: ' + bad.join(', '));
          st.claimed = { device: '', last: req.device }; st.releases = (st.releases || 0) + 1;
          if (st.errAfterRelease) return err('SERVER', 'Cannot convert undefined or null to object'); // เว็บทดสอบ v14: ปลดแล้วล้มตอนลงบันทึก
          if (st.dropAfterRelease) { if (st.dropAfterRelease === 'offline') st.offline = true; st.dropAfterRelease = false; return 'DROP'; }
          return { ok: true, data: { released: true } };
        }
        if (!st.claimed || !st.claimed.device || req.device !== st.claimed.device) return err('NOT_MAIN', 'เครื่องนี้ไม่ใช่ตัวหลัก');
        st.pushes = st.pushes || []; st.pushes.push(req.tables);
        st.web = st.web || {};
        if (req.tables.Item && !(st.caps || ['item_upsert']).includes('item_upsert')) return err('BAD_TABLE', 'ส่งตาราง Item แบบ upsert ไม่ได้');
        Object.keys(req.tables).forEach((n) => {
          const old = n === 'Item' ? st.web[n] : null; // ส่งมาเฉพาะแถวที่แก้ → สะสม
          if (old) { const k = old.cols.indexOf('item_code'), k2 = req.tables[n].cols.indexOf('item_code'); st.web[n] = Object.assign({}, req.tables[n], { rows: old.rows.filter((r) => !req.tables[n].rows.some((x) => x[k2] === r[k])).concat(req.tables[n].rows) }); }
          else st.web[n] = req.tables[n];
        });
        return { ok: true, data: { tables: Object.keys(req.tables).length } };
      }
      case 'pull': {
        const since = String(req.since || '');
        const procs = Object.values(st.procs).filter((d) => !since || d.proc.updated_at > since);
        return { ok: true, data: { server_time: stamp(st.now), data_version: st.dataVersion, meta, procs, ref: req.include && req.include.ref === false ? null : ref() } };
      }
      case 'save': case 'confirm': {
        if (st.claimed) return err('FAILED', 'เครื่องของงานพัสดุเป็นตัวหลักแล้ว — บันทึกงานในโปรแกรมที่เครื่องนั้น');
        if (!u.roles.some((r) => ['officer', 'head', 'admin'].includes(r))) return err('FAILED', 'ไม่มีสิทธิ์');
        const pl = req.payload || {}; const src = pl.proc || {};
        let d = src.proc_id ? st.procs[src.proc_id] : null;
        if (src.proc_id && !d) return err('FAILED', 'ไม่พบงานจัดซื้อรหัส ' + src.proc_id);
        if (d && pl.baseRev !== undefined && pl.baseRev !== '' && Number(d.proc.rev) !== Number(pl.baseRev)) return err('FAILED', 'งานนี้ถูกแก้โดยผู้ใช้อื่น — กด "โหลดใหม่"');
        st.now += 1000;
        if (!d) { const id = 'PR' + String(Object.keys(st.procs).length + 1).padStart(5, '0'); d = st.procs[id] = { proc: { proc_id: id, status: 'draft', rev: 0, fiscal_year: '2570', proc_no: '' }, items: [], specs: [], committees: [], quotes: [] }; }
        const keep = { proc_id: d.proc.proc_id, status: d.proc.status, proc_no: d.proc.proc_no, inspect_order_no: d.proc.inspect_order_no, fiscal_year: d.proc.fiscal_year };
        d.items = (pl.items || []).filter((i) => i.description).map((i, n) => Object.assign({}, i, { proc_id: keep.proc_id, line_no: n + 1, amount: (Number(i.qty) || 0) * (Number(i.unit_price) || 0) }));
        d.specs = pl.specs || []; d.committees = pl.committees || []; d.quotes = pl.quotes || [];
        d.proc = Object.assign({}, src, keep, { total_amount: d.items.reduce((a, i) => a + i.amount, 0), rev: Number(d.proc.rev || 0) + 1, updated_at: stamp(st.now), created_at: keep.created_at || d.proc.created_at || stamp(st.now), updated_by: 'app:' + s.username });
        if (a === 'save') return { ok: true, data: d.proc };
        const step = Number(req.step);
        if (step === 2) {
          const miss = [];
          if (!d.proc.request_date) miss.push('วันที่รายงานขอซื้อ');
          if (!d.items.length) miss.push('รายการพัสดุอย่างน้อย 1 รายการ');
          if (miss.length) return { ok: true, data: { proc: d.proc, confirmed: false, missing: miss } };
          if (!d.proc.proc_no) d.proc.proc_no = String(++st.counter.PROC);
          d.proc.status = 'requested';
        } else if (step === 3) { if (!d.proc.inspect_order_no) d.proc.inspect_order_no = (++st.counter.INSPECT) + '/' + d.proc.fiscal_year; d.proc.status = 'ordered'; }
        else if (step === 4) d.proc.status = 'inspected'; else if (step === 5) d.proc.status = 'issued';
        d.proc.rev += 1;
        return { ok: true, data: { proc: d.proc, confirmed: true, missing: [] } };
      }
      case 'plan': // กิจกรรมจากแผนงาน: ตัวตรวจจริงอยู่ที่เซิร์ฟเวอร์ (ชุดทดสอบใน planning-import/tests)
        if (req.op === 'sheet' && st.planSheet !== undefined) { st.sheetReads = (st.sheetReads || 0) + 1; if (!st.planSheet) return err('FAILED', 'เปิดชีตไม่ได้ ให้แผนงานแชร์แบบผู้มีสิทธิ์อ่าน'); const rows = JSON.parse(JSON.stringify(st.planSheet)); return { ok: true, data: { from: 'sheet', title: 'ชีตของแผนงาน (จำลอง)', rows, count: {}, notes: [] } }; }
        return req.op === 'overview' ? { ok: true, data: { rows: st.planRows || [], logs: [], waiting: 0, sheetUrl: '', canImport: true, canSet: false, reader: '' } } : { ok: false, error: { code: 'FAILED', message: 'ประตูจำลองไม่มีข้อมูลแผนงาน' } };
      case 'upload': {
        st.uploads = (st.uploads || []).concat([{ proc_id: req.proc_id, form_key: req.form_key, file_name: req.file_name, size: Buffer.from(req.b64 || '', 'base64').length }]);
        return { ok: true, data: { file_id: 'F' + st.uploads.length, folder_id: 'FOLDER1', name: req.file_name } };
      }
      case 'doc_assets': {
        if (!st.docAssets) return err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง "doc_assets"');
        st.docAssetCalls = (st.docAssetCalls || 0) + 1;
        const have = req.have || {}, d = st.docAssets;
        return { ok: true, data: Object.assign({}, d, { templates: d.templates.map((t) => (have[t.form_key] === t.rev ? Object.assign({}, t, { b64: undefined }) : t)) }) };
      }
      case 'brand': { // ฐานยี่ห้อ (0.10): ตัวตรวจจริงอยู่ที่เซิร์ฟเวอร์ ตรงนี้จำลองพอให้หน้าจอทำงานได้
        st.brands = st.brands || []; st.wishes = st.wishes || [];
        const a0 = (req.args || [])[0] || {};
        if (req.op === 'all') return { ok: true, data: { brands: st.brands, bought: [], wishes: st.wishes.map((w) => Object.assign({}, w, { state: w.state === 'cancelled' ? 'cancelled' : 'waiting', job: null, can_edit: w.state !== 'cancelled' })), canWrite: true, isStaff: true, me: { name: u.display_name || u.username, email: '' } } };
        if (req.op === 'save') {
          if (!(Number(a0.price) > 0)) return err('FAILED', 'ราคาต้องมากกว่า 0');
          let r = a0.brand_id && st.brands.find((b) => b.brand_id === a0.brand_id);
          if (!r) { r = { brand_id: 'B' + String(st.brands.length + 1).padStart(5, '0'), active: 'TRUE' }; st.brands.push(r); }
          Object.assign(r, { item_code: a0.item_code || '', item_name: a0.item_name, brand: a0.brand, model: a0.model || '', spec: a0.spec || '', unit: a0.unit || '', price: Number(a0.price), price_date: a0.price_date || '2026-12-23', shop: a0.shop || '', source: a0.source || 'กรอกเอง' });
          return { ok: true, data: Object.assign({ result: 'new' }, r) };
        }
        if (req.op === 'active') { const r = st.brands.find((b) => b.brand_id === req.args[0]); if (!r) return err('FAILED', 'ไม่พบรายการยี่ห้อ'); r.active = req.args[1] ? 'TRUE' : 'FALSE'; return { ok: true, data: { brand_id: r.brand_id, active: !!req.args[1] } }; }
        if (req.op === 'wish_save') { const w = Object.assign({ wish_id: 'W' + String(st.wishes.length + 1).padStart(5, '0'), state: 'open' }, a0); if (!a0.wish_id) st.wishes.push(w); return { ok: true, data: { wish_id: w.wish_id } }; }
        if (req.op === 'wish_cancel') { const w = st.wishes.find((x) => x.wish_id === req.args[0]); if (w) w.state = 'cancelled'; return { ok: true, data: { wish_id: req.args[0] } }; }
        return err('FAILED', 'ไม่รู้จัก ' + req.op);
      }
      case 'void': {
        if (!u.roles.some((r) => ['head', 'admin'].includes(r))) return err('FAILED', 'ต้องเป็นหัวหน้าเจ้าหน้าที่หรือผู้ดูแลระบบ');
        const d = st.procs[req.proc_id]; d.proc.status = 'void'; d.proc.void_reason = req.reason; d.proc.rev += 1; st.now += 1000; d.proc.updated_at = stamp(st.now);
        return { ok: true, data: d.proc };
      }
      default: return err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง');
    }
  }

  let H18 = null; const v18 = () => { H18 = require('./mock18')(st, handle, ref, meta, stamp); };
  const server = http.createServer((rq, rs) => {
    let body = '';
    rq.on('data', (c) => { body += c; });
    rq.on('end', () => {
      if (st.offline) { rq.socket.destroy(); return; }
      if (st.html) { rs.writeHead(200, { 'Content-Type': 'text/html' }); rs.end('<html>Sign in</html>'); return; }
      let out, act = '';
      try { const q = JSON.parse(body); act = q.action; out = (H18 || handle)(q); } catch (e) { if (process.env.MOCK_LOG) console.log('open MOCK', e.stack); out = err('BAD_JSON', 'คำขอไม่ใช่ JSON'); }
      if (out === 'DROP') { rq.socket.destroy(); return; } // เซิร์ฟเวอร์ทำแล้วแต่คำตอบหายกลางทาง
      Object.assign(out, { api_version: '1', ms: 1, server_time: stamp(st.now) });
      const send = () => { rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(out)); };
      // จำลองเซิร์ฟเวอร์ช้า: st.slow = { action: 'doc_assets', ms: 500 }
      if (st.slow && (st.slow.action === act || st.slow.action === '*')) setTimeout(send, st.slow.ms); else send();
    });
  });
  return { st, v18, server, listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + server.address().port + '/exec'))), close: () => new Promise((r) => server.close(r)), stamp };
}

module.exports = { createMock };
