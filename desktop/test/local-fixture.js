'use strict';
/**
 * ข้อมูลทดสอบแบบ export_all ครบทุกตาราง (ชื่อคน/ร้าน/โรงเรียนสมมติทั้งหมด) — ใช้ทดสอบประตูในเครื่องกับงานหลายร้อยงาน
 */
const crypto = require('crypto');
const S = require('../src/main/local/schema.json');

function pw(password) {
  const salt = crypto.randomBytes(32).toString('base64');
  return { pw_salt: salt, pw_iter: 2000, pw_hash: crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), Buffer.from(salt, 'base64'), 2000, 32, 'sha256').toString('base64') };
}
const compact = (name, rows) => ({ cols: S.SCHEMA[name].slice(), rows: rows.map((r) => S.SCHEMA[name].map((c) => (r[c] === undefined ? '' : r[c]))) });

/** n = จำนวนงาน · users = { username: {password, roles, must_change} } */
function makeExport(opt) {
  opt = opt || {};
  const n = opt.jobs === undefined ? 300 : opt.jobs;
  const users = opt.users || { officer1: { password: 'Officer123', roles: 'officer' }, admin1: { password: 'Admin12345', roles: 'admin,officer,head' } };
  const T = {};
  const people = [];
  for (let i = 1; i <= 12; i++) people.push({ person_id: 'P' + String(i).padStart(3, '0'), prefix: 'นาย', first_name: 'สมมติ' + i, last_name: 'ทดสอบ', full_name: 'นายสมมติ' + i + ' ทดสอบ', staff_type: 'ครู', position: 'ครู', position_title: 'ครู', dept: 'คณิต', status: 'ทำงาน' });
  T.Personnel = people;
  T.Config = [['school_name', 'โรงเรียนสมมติ'], ['fiscal_year_current', '2570'], ['number_style', 'thai'], ['default_delivery_days', '7'], ['default_price_validity_days', '30'],
    ['default_inspect_committee_size', '3'], ['vat_rate', '7'], ['default_penalty_rate', '0.2']].map(([key, value]) => ({ key, value, note: '' }));
  T.Users = [{ email: 'admin@example.com', person_id: 'P001', display_name: 'ผู้ดูแล', roles: 'admin', active: 'TRUE' }];
  T.Roles = ['admin', 'officer', 'head', 'finance', 'viewer'].map((r) => ({ role_key: r, role_name: r }));
  T.Signers = [{ sign_key: 'director', sign_label: 'ผู้อำนวยการ', person_id: 'P001', active: 'TRUE' }, { sign_key: 'supply_head', sign_label: 'หัวหน้าเจ้าหน้าที่', person_id: 'P002', active: 'TRUE' }, { sign_key: 'supply_officer', sign_label: 'เจ้าหน้าที่', person_id: 'P003', active: 'TRUE' }];
  T.Department = [{ dept_id: 'D01', dept_name: 'กลุ่มสาระคณิตศาสตร์', dept_type: 'กลุ่มสาระ', active: 'TRUE' }, { dept_id: 'D02', dept_name: 'งานพัสดุ', dept_type: 'งาน', active: 'TRUE' }];
  T.Category = [{ cat_code: '01', cat_name: 'วัสดุสำนักงาน', type: 'วัสดุ' }];
  T.Item = [{ item_code: '0101', cat_code: '01', item_name: 'กระดาษ A4', unit: 'รีม' }, { item_code: '0102', cat_code: '01', item_name: 'ปากกา', unit: 'ด้าม' }];
  T.Vendor = [];
  for (let i = 1; i <= 20; i++) T.Vendor.push({ vendor_id: 'V' + String(i).padStart(4, '0'), vendor_name: 'ร้านสมมติ ' + i, vendor_type: 'ร้านค้า', tax_id: '0000000000' + String(i).padStart(3, '0'), address: '1 ถนนสมมติ', province: 'จังหวัดสมมติ', active: 'TRUE' });
  T.Project = [{ project_id: 'TEST-01', fiscal_year: '2570', project_name: 'โครงการสมมติ', activity_name: 'กิจกรรมสมมติ', dept: 'คณิต', budget_amount: 50000, active: 'TRUE' }];
  T.FormTemplate = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'F10', 'F11', 'F12'].map((k, i) => ({ form_key: k, form_name: 'แบบ ' + k, seq: i + 1, template_doc_id: 'x', active: 'TRUE', step: 1 }));
  T.Procurement = []; T.ProcItem = []; T.ProcCommittee = []; T.ProcLog = []; T.NumberLog = [];
  const statuses = ['draft', 'requested', 'ordered', 'inspected', 'issued', 'void'];
  let no = 0, insp = 0;
  for (let i = 1; i <= n; i++) {
    const id = 'PR' + String(i).padStart(5, '0');
    const st = statuses[i % statuses.length];
    const numbered = st !== 'draft' && !(st === 'void' && i % 2);
    const p = { proc_id: id, fiscal_year: '2570', status: st, method: 'เฉพาะเจาะจง', subject: 'ซื้อวัสดุสมมติ ชุดที่ ' + i, reason: 'ใช้ในการเรียนการสอน', dept: 'คณิต', budget_amount: 10000 + i,
      vendor_id: 'V' + String((i % 20) + 1).padStart(4, '0'), request_date: '2026-11-' + String((i % 28) + 1).padStart(2, '0'), total_amount: 1000 + i, rev: 3,
      created_by: 'app:officer1', created_at: '2026-11-01 08:00:00', updated_by: 'app:officer1', updated_at: '2026-12-' + String((i % 20) + 1).padStart(2, '0') + ' 09:00:' + String(i % 60).padStart(2, '0') };
    if (numbered) { no++; p.proc_no = String(no); T.NumberLog.push({ series_key: 'PROC', year: '2570', no, no_text: no + '/2570', proc_id: id, at: p.updated_at, by: 'app:officer1', status: st === 'void' ? 'void' : 'used' }); }
    if (['ordered', 'inspected', 'issued'].includes(st)) { insp++; p.inspect_order_no = insp + '/2570'; T.NumberLog.push({ series_key: 'INSPECT_ORDER', year: '2570', no: insp, no_text: 'พ ' + insp + '/2570', proc_id: id, at: p.updated_at, status: 'used' }); }
    if (st === 'void') p.void_reason = 'ทดสอบ';
    T.Procurement.push(p);
    for (let k = 1; k <= 4; k++) T.ProcItem.push({ proc_id: id, line_no: k, description: 'วัสดุสมมติ ' + k, qty: k, unit: 'ชิ้น', unit_price: 50 + k, amount: k * (50 + k) });
    for (let k = 1; k <= 3; k++) T.ProcCommittee.push({ proc_id: id, kind: 'inspect', seq: k, person_id: 'P' + String(k + 3).padStart(3, '0'), role_label: k === 1 ? 'ประธาน' : 'กรรมการ' });
    for (let k = 1; k <= 5; k++) T.ProcLog.push({ log_id: 'LG' + String(i * 10 + k).padStart(8, '0'), proc_id: id, at: p.updated_at, by_email: 'app:officer1', action: 'บันทึก', from_status: 'draft', to_status: st });
  }
  T.Counter = [{ counter_key: 'PROC', fiscal_year: '2570', last_no: no, prefix: '' }, { counter_key: 'INSPECT_ORDER', fiscal_year: '2570', last_no: insp, prefix: 'พ' }];
  T.AppUsers = Object.keys(users).map((u) => Object.assign({ username: u, display_name: 'ผู้ใช้ ' + u, person_id: 'P003', roles: users[u].roles, must_change: users[u].must_change ? 'TRUE' : 'FALSE', failed_count: 0, active: 'TRUE' }, pw(users[u].password)));
  const tables = {}, counts = {};
  Object.keys(S.SCHEMA).forEach((name) => { if (['AppSessions', 'ApiClients', 'ApiLog'].includes(name)) return; tables[name] = compact(name, T[name] || []); counts[name] = tables[name].rows.length; });
  return { tables, counts, env: 'test', version: '0.6.0', data_version: '1', server_time: '2026-12-23 09:00:00' };
}

module.exports = { makeExport };
