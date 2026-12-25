'use strict';
/**
 * dbadmin.js — หน้า "ฐานข้อมูล" ของผู้ดูแลระบบ: ดูทุกตาราง ค้นหา ส่งออก Excel และแก้ทีละช่อง
 * - อ่านทีละหน้าด้วย SQL (ไม่โหลดทั้งตารางเข้าหน้าจอ) · รหัสผ่านและกุญแจไม่ส่งออกจากไฟล์นี้เลย
 * - แก้ได้เฉพาะช่องในรายการ EDIT · รหัส เลขที่ สถานะ และช่องที่ตารางอื่นอ้างถึงแก้ไม่ได้ (ข้อมูลจะขาดกัน) · ไม่มีเพิ่มแถว ไม่มีลบแถว
 * - ตารางที่ผู้ดูแลแก้บนเว็บ ดูได้อย่างเดียว เพราะเครื่องรับฉบับของเว็บมาแทนเป็นรอบ
 * - ก่อนแก้ทุกครั้งสำรองข้อมูล (สำรองไม่ได้ = ไม่แก้) และจดว่าใครแก้อะไร จากค่าใดเป็นค่าใด ย้อนกลับได้
 */
const JSZip = require('jszip');
const { GatewayError } = require('./gateway');

const err = (m, c) => new GatewayError(c || 'FAILED', m);
const SECRET = /^pw_|hash|salt|token|hint|secret/i;
const DATE = (h) => /(_date|^at|_at|_until|last_login|last_seen|last_used)$/.test(h);
const SRC = 'แก้ในหน้าฐานข้อมูล';
const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';

/** ตาราง: [กลุ่ม, ชื่อ, เจ้าของ, คีย์ของแถว] · เจ้าของ: edit = แก้ในเครื่อง, web = แก้บนเว็บ, log = บันทึกของระบบ */
const T = {
  Procurement: ['ข้อมูลงานจัดซื้อ', 'งานจัดซื้อ', 'edit', ['proc_id']], ProcItem: ['ข้อมูลงานจัดซื้อ', 'รายการพัสดุในงาน', 'edit', ['proc_id', 'line_no']], ProcSpec: ['ข้อมูลงานจัดซื้อ', 'ข้อความใน TOR', 'edit', ['proc_id', 'section', 'line_no']],
  ProcCommittee: ['ข้อมูลงานจัดซื้อ', 'กรรมการ', 'log', ['proc_id', 'kind', 'seq']], ProcQuote: ['ข้อมูลงานจัดซื้อ', 'ราคาที่เสนอ', 'edit', ['proc_id', 'seq']], DocOutput: ['ข้อมูลงานจัดซื้อ', 'เอกสารที่จัดทำบนเว็บ', 'log', ['out_id']], ProcLog: ['ข้อมูลงานจัดซื้อ', 'ประวัติของงาน', 'log', ['log_id']],
  Item: ['ทะเบียน', 'พัสดุ', 'edit', ['item_code']], Category: ['ทะเบียน', 'หมวดพัสดุ', 'web', ['cat_code']], ItemBrand: ['ทะเบียน', 'ยี่ห้อและราคา', 'edit', ['brand_id']], Vendor: ['ทะเบียน', 'ร้านค้า', 'edit', ['vendor_id']], Department: ['ทะเบียน', 'หน่วยงาน', 'edit', ['dept_id']], Personnel: ['ทะเบียน', 'บุคลากร', 'web', ['person_id']], Signers: ['ทะเบียน', 'ผู้ลงนาม', 'web', ['sign_key']],
  StockDoc: ['บัญชีวัสดุและครุภัณฑ์', 'ใบรับ ใบเบิก และปรับยอด', 'log', ['doc_id']], StockTxn: ['บัญชีวัสดุและครุภัณฑ์', 'รายการรับจ่าย', 'log', ['txn_id']], StockItem: ['บัญชีวัสดุและครุภัณฑ์', 'ที่เก็บและจำนวนสูงต่ำ', 'log', ['item_code']],
  Asset: ['บัญชีวัสดุและครุภัณฑ์', 'ครุภัณฑ์', 'log', ['asset_id']], AssetLog: ['บัญชีวัสดุและครุภัณฑ์', 'ประวัติครุภัณฑ์', 'log', ['log_id']], AssetKind: ['บัญชีวัสดุและครุภัณฑ์', 'ชื่อครุภัณฑ์และเลขล่าสุด', 'log', ['kind_id']],
  Project: ['แผนงาน', 'กิจกรรมของแผนงาน', 'edit', ['project_id']], ProjectBudget: ['แผนงาน', 'งบย่อยของกิจกรรม', 'edit', ['project_id', 'line_no']], OwnerWish: ['แผนงาน', 'คำขอจากครู', 'edit', ['wish_id']], ProjectInbox: ['แผนงาน', 'ข้อมูลที่แผนงานส่งทาง API', 'log', ['inbox_id']],
  Counter: ['ระบบ', 'ตัวนับเลขที่', 'log', ['counter_key', 'fiscal_year']], NumberLog: ['ระบบ', 'ประวัติการออกเลขที่', 'log', ['series_key', 'year', 'no']], NumberSeries: ['ระบบ', 'รูปแบบเลขที่', 'web', ['series_key']], FormTemplate: ['ระบบ', 'แบบเอกสาร', 'web', ['form_key']], Config: ['ระบบ', 'ค่าของระบบ', 'web', ['key']],
  AppUsers: ['ระบบ', 'บัญชีผู้ใช้โปรแกรม', 'web', ['username']], Users: ['ระบบ', 'ผู้ใช้เว็บ', 'web', ['email']], Roles: ['ระบบ', 'บทบาท', 'web', ['role_key']], ImportLog: ['ระบบ', 'ประวัตินำเข้าและแก้ไข', 'log', ['run_id']]
};
const GROUPS = ['ข้อมูลงานจัดซื้อ', 'ทะเบียน', 'บัญชีวัสดุและครุภัณฑ์', 'แผนงาน', 'ระบบ'];
const NOTE = { web: 'ตารางนี้ผู้ดูแลแก้ไขบนเว็บ โปรแกรมรับข้อมูลจากเว็บมาแทนเป็นรอบ จึงดูได้อย่างเดียว', log: 'ตารางนี้ระบบบันทึกเอง ดูได้อย่างเดียว' };
const YN = ['TRUE', 'FALSE'];
/** ช่องที่แก้ได้ → ชนิด: t ข้อความ (ต้องมี = t!) · n ตัวเลข (ต้องมี = n!) · d วันที่ · รายการ = ให้เลือก */
const EDIT = {
  Procurement: { subject: 't!', subject_short: 't', reason: 't', project_name: 't', admin_group: 't', responsible_unit: 't', dept: 't', budget_type: ['เงินงบประมาณ', 'เงินนอกงบประมาณ'], budget_source: 't', budget_year: 'n', budget_amount: 'n', ref_price: 'n', price_source: 't', delivery_days: 'n', price_validity_days: 'n', contract_sign_days: 'n', warranty_years: 'n', repair_days: 'n',
    egp_project_no: 't', egp_project_name: 't', egp_contract_no: 't', egp_inspect_no: 't', tor_order_no: 't', tor_memo_date: 'd', tor_order_date: 'd', request_date: 'd', result_date: 'd', inspect_order_date: 'd', announce_date: 'd', contract_notice_date: 'd', po_date: 'd', inspection_date: 'd', issue_date: 'd', po_line_desc: 't', po_line_qty: 't', po_line_unit: 't' },
  ProcItem: { description: 't!', qty: 'n!', unit: 't', unit_price: 'n', std_price: 'n', post_to_ledger: ['Y', 'N'], is_asset: ['Y', 'N'], note: 't', brand: 't', model: 't', buy_note: 't' },
  ProcSpec: { text: 't!' }, ProcQuote: { offered_price: 'n', agreed_price: 'n' },
  Item: { item_name: 't!', unit: 't!', note: 't', active: YN, ref_price: 'n', ref_price_source: 't', ref_price_date: 'd' },
  ItemBrand: { brand: 't!', model: 't', spec: 't', unit: 't', price: 'n', price_date: 'd', shop: 't', note: 't', active: YN },
  Vendor: { vendor_name: 't!', branch: 't', vendor_type: 't', tax_id: 't', address: 't', subdistrict: 't', district: 't', province: 't', postcode: 't', phone: 't', note: 't', active: YN },
  Department: { dept_name: 't!', dept_type: 't', active: YN, note: 't' },
  Project: { fiscal_year: 'n!', project_name: 't!', activity_name: 't!', responsible_unit: 't', admin_group: 't', budget_amount: 'n', budget_source: 't', plan_status: ['อนุมัติ', 'รออนุมัติ', 'ยกเลิก'], owner_name: 't', co_owners: 't', term: 't', buy_month: 't', event_month: 't', rationale: 't', objectives: 't', note: 't' },
  ProjectBudget: { item: 't!', amount: 'n!', line_note: 't' },
  OwnerWish: { requester: 't', item_name: 't!', qty: 'n', unit: 't', brand: 't', spec: 't', wish_reason: 't' }
};
const TH = { doc_id: 'รหัสเอกสาร', doc_no: 'เลขที่เอกสาร', doc_type: 'ชนิดเอกสาร', doc_date: 'วันที่เอกสาร', party_type: 'ชนิดคู่รายการ', party_ref: 'รหัสผู้ขาย/ผู้เบิก', party_name: 'รับจาก/จ่ายให้', purpose: 'ใช้ในงาน', ref_text: 'เอกสารอ้างอิง', link_doc_id: 'ใบรับที่เกี่ยวข้อง', void_by: 'ผู้ยกเลิก', void_at: 'เวลาที่ยกเลิก', origin: 'ที่มา',
  txn_id: 'รหัสรายการ', direction: 'รับหรือจ่าย', src_txn_id: 'จ่ายจากรายการรับ', asset: 'เป็นครุภัณฑ์', proc_line: 'ลำดับในงาน', spec_text: 'ขนาดหรือลักษณะ', place: 'ที่เก็บ/ที่ตั้ง', min_qty: 'จำนวนอย่างต่ำ', max_qty: 'จำนวนอย่างสูง', asset_id: 'รหัส', asset_no: 'เลขครุภัณฑ์', asset_name: 'รายการ', kind_id: 'รหัส', kind_name: 'ชื่อครุภัณฑ์', type_name: 'ประเภท',
  serial_no: 'หมายเลขเครื่อง', feature: 'ลักษณะ', acquire_date: 'วันที่ได้มา', way: 'วิธีการได้มา', fund: 'ประเภทเงิน', life_years: 'อายุการใช้งาน (ปี)', holder_id: 'ผู้รับผิดชอบ (รหัส)', holder_name: 'ผู้รับผิดชอบ', status_date: 'วันที่ของสถานะ', warranty_until: 'หมดประกัน', action_date: 'วันที่', from_text: 'จาก', to_text: 'เป็น', cost: 'ค่าใช้จ่าย', doc_ref: 'เอกสารอ้างอิง',
  proc_id: 'รหัสงาน', fiscal_year: 'ปีงบประมาณ', proc_no: 'เลขที่ขอซื้อ', status: 'สถานะ', method: 'วิธีซื้อ', subject: 'ชื่องาน', subject_short: 'ชื่อแบบสั้น', reason: 'เหตุผลความจำเป็น', project_id: 'รหัสกิจกรรม', project_name: 'ชื่อโครงการ', admin_group: 'กลุ่มบริหาร', responsible_unit: 'หน่วยงานรับผิดชอบ', dept: 'กลุ่มงาน', requester_id: 'ผู้เบิก (รหัส)', budget_type: 'ประเภทเงิน', budget_source: 'แหล่งเงิน', budget_year: 'ปีของงบ', budget_amount: 'งบประมาณ (บาท)', ref_price: 'ราคากลาง', price_source: 'ที่มาของราคากลาง', total_amount: 'รวมเป็นเงิน', vat_mode: 'ภาษี', vendor_id: 'รหัสร้านค้า', delivery_days: 'ส่งมอบ (วัน)', price_validity_days: 'ยืนราคา (วัน)', contract_sign_days: 'ทำสัญญาภายใน (วัน)', warranty_years: 'รับประกัน (ปี)', warranty_months: 'รับประกัน (เดือน)', repair_days: 'ซ่อมภายใน (วัน)', penalty_rate: 'ค่าปรับ', number_style: 'รูปแบบตัวเลข', egp_project_no: 'เลขที่โครงการ e-GP', egp_project_name: 'ชื่องานใน e-GP', egp_contract_no: 'เลขคุมสัญญา e-GP', egp_inspect_no: 'เลขคุมตรวจรับ e-GP', tor_memo_no: 'เลขที่บันทึก TOR', tor_memo_date: 'วันที่บันทึก TOR', tor_order_no: 'เลขที่คำสั่ง TOR', tor_order_date: 'วันที่คำสั่ง TOR', request_date: 'วันที่ขอซื้อ', result_date: 'วันที่รายงานผล', inspect_order_no: 'เลขที่คำสั่งตรวจรับ', inspect_order_date: 'วันที่คำสั่งตรวจรับ', announce_date: 'วันที่ประกาศผู้ชนะ', contract_notice_date: 'วันที่แจ้งทำสัญญา', po_date: 'วันที่ใบสั่งซื้อ', due_date: 'ครบกำหนดส่ง', inspection_date: 'วันที่ตรวจรับ', issue_date: 'วันที่เบิก', issue_doc_no: 'เลขที่ใบเบิก', receive_doc_no: 'เลขที่ใบรับ', folder_id: 'โฟลเดอร์ใน Drive', created_by: 'ผู้สร้าง', created_at: 'สร้างเมื่อ', updated_by: 'ผู้แก้ไขล่าสุด', updated_at: 'แก้ไขล่าสุด', void_reason: 'เหตุผลที่ยกเลิก', item_mode: 'วิธีแสดงรายการ', po_line_desc: 'ชื่อชุดในใบสั่งซื้อ', po_line_qty: 'จำนวนชุด', po_line_unit: 'หน่วยของชุด', issue_quarter: 'ไตรมาส', rev: 'ฉบับที่', activity_name: 'กิจกรรม',
  line_no: 'ลำดับ', item_code: 'รหัสพัสดุ', description: 'รายการ', qty: 'จำนวน', unit: 'หน่วยนับ', unit_price: 'ราคาต่อหน่วย', std_price: 'ราคากลางต่อหน่วย', amount: 'จำนวนเงิน', post_to_ledger: 'ลงคลัง', is_asset: 'ครุภัณฑ์', note: 'หมายเหตุ', brand: 'ยี่ห้อ', model: 'รุ่น', buy_note: 'หมายเหตุถึงผู้จัดซื้อ', wish_id: 'รหัสคำขอ', section: 'ส่วน', text: 'ข้อความ', kind: 'ชุด', seq: 'ลำดับ', person_id: 'รหัสบุคลากร', role_label: 'ตำแหน่งในชุด', offered_price: 'ราคาที่เสนอ', agreed_price: 'ราคาที่ตกลง',
  out_id: 'รหัส', form_key: 'แบบ', file_id: 'ไฟล์ Word', pdf_id: 'ไฟล์ PDF', template_rev: 'รุ่นแม่แบบ', log_id: 'รหัส', at: 'เวลา', by_email: 'ผู้ทำ', by: 'ผู้ทำ', action: 'การทำงาน', from_status: 'จากสถานะ', to_status: 'เป็นสถานะ', cat_code: 'รหัสหมวด', cat_name: 'ชื่อหมวด', type: 'ประเภท', item_name: 'ชื่อพัสดุ', active: 'ใช้งาน', ref_price_source: 'ที่มาของราคากลาง', ref_price_date: 'วันที่ของราคากลาง', ref_price_by: 'ผู้กำหนดราคากลาง', brand_id: 'รหัส', spec: 'คุณลักษณะ', price: 'ราคา', price_date: 'วันที่ของราคา', shop: 'ร้านค้า', source: 'ที่มา',
  vendor_name: 'ชื่อร้านค้า', branch: 'สาขา', vendor_type: 'ประเภทผู้ขาย', tax_id: 'เลขผู้เสียภาษี', address: 'ที่อยู่', subdistrict: 'ตำบล', district: 'อำเภอ', province: 'จังหวัด', postcode: 'รหัสไปรษณีย์', phone: 'โทรศัพท์', legacy_name: 'ชื่อเดิม', dept_id: 'รหัสหน่วยงาน', dept_name: 'ชื่อหน่วยงาน', dept_type: 'ประเภทหน่วยงาน', added_by: 'ผู้เพิ่ม', added_at: 'เพิ่มเมื่อ', prefix: 'คำนำหน้า', first_name: 'ชื่อ', last_name: 'นามสกุล', full_name: 'ชื่อเต็ม', staff_type: 'ประเภทบุคลากร', position: 'ตำแหน่ง', position_title: 'ตำแหน่งในเอกสาร', email: 'อีเมล', sign_key: 'รหัสผู้ลงนาม', sign_label: 'ผู้ลงนาม', title_override: 'ตำแหน่งที่พิมพ์', start_date: 'เริ่ม', end_date: 'สิ้นสุด',
  owner_person_id: 'ผู้รับผิดชอบ (รหัส)', plan_status: 'สถานะของแผน', owner_name: 'ผู้รับผิดชอบหลัก', co_owners: 'ผู้รับผิดชอบร่วม', co_owner_ids: 'ผู้รับผิดชอบร่วม (รหัส)', term: 'ภาคเรียน', buy_month: 'เดือนที่จัดซื้อ', event_month: 'เดือนที่จัดกิจกรรม', rationale: 'หลักการและเหตุผล', objectives: 'วัตถุประสงค์', item: 'รายการ', line_note: 'หมายเหตุ', requester: 'ผู้ขอ', strict: 'ต้องตรงยี่ห้อ', wish_reason: 'เหตุผลที่ขอ', state: 'สถานะ', inbox_id: 'รหัส', batch_id: 'ชุดที่ส่ง', client: 'ระบบที่ส่ง', data_json: 'ข้อมูลที่ส่งมา', done_by: 'ผู้ตรวจ', done_at: 'ตรวจเมื่อ',
  counter_key: 'ชุดเลข', last_no: 'เลขล่าสุด', series_key: 'ชุดเลข', year: 'ปี', no: 'เลข', no_text: 'เลขที่', name: 'ชื่อ', format: 'รูปแบบ', year_basis: 'ปีที่ใช้', mode: 'วิธีออกเลข', used_in: 'ใช้ใน', form_name: 'ชื่อแบบ', template_doc_id: 'แม่แบบใน Drive', step: 'ขั้นที่', key: 'ชื่อค่า', value: 'ค่า', username: 'ชื่อผู้ใช้', display_name: 'ชื่อที่แสดง', roles: 'บทบาท', must_change: 'ต้องเปลี่ยนรหัส', failed_count: 'กรอกรหัสผ่านผิด', locked_until: 'ล็อกถึง', last_login: 'เข้าใช้ล่าสุด', role_key: 'รหัสบทบาท', role_name: 'ชื่อบทบาท', run_id: 'รหัส', target: 'ข้อมูลที่แก้', rows: 'จำนวนแถว' };
const NUM = /^(qty|price|unit_price|std_price|ref_price|amount|budget_amount|total_amount|offered_price|agreed_price|last_no|no|line_no|seq|rows|rev|fiscal_year|proc_no|budget_year|step|failed_count|.*_days|warranty_.*)$/;

class DbAdmin {
  /** gw = LocalGateway · opt.backup() → ชื่อชุดสำรอง หรือค่าว่างถ้าสำรองไม่ได้ */
  constructor(gw) { this.gw = gw; this.main = gw.main; }

  cols(name) { const t = this.main.tables().find((x) => x.name === name); if (!t || !T[name]) throw err('ไม่พบตารางนี้'); return t.cols.filter((c) => !SECRET.test(c)); }

  tables() {
    const have = {}; this.main.tables().forEach((t) => { have[t.name] = 1; });
    return { groups: GROUPS.map((g) => ({ name: g, tables: Object.keys(T).filter((n) => T[n][0] === g && have[n]).map((n) => ({ name: n, label: T[n][1], own: T[n][2], rows: this.main.countRows(n) })) })) };
  }

  _where(cols, text) {
    const w = String(text || '').trim().split(/\s+/).filter(Boolean).slice(0, 8), like = (s) => '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
    if (!w.length) return { sql: '', args: [] };
    const hay = cols.map((c) => 'COALESCE(' + q(c) + ",'')").join("||' '||");
    return { sql: ' WHERE ' + w.map(() => '(' + hay + ") LIKE ? ESCAPE '\\'").join(' AND '), args: w.map(like) };
  }
  _order(cols, sort, dir) {
    if (!sort || cols.indexOf(sort) < 0) return ' ORDER BY rowid' + (dir < 0 ? ' DESC' : '');
    const c = q(sort), d = dir < 0 ? ' DESC' : '';
    return ' ORDER BY (' + c + " IS NULL OR " + c + "='')," + (NUM.test(sort) ? 'CAST(' + c + ' AS REAL)' + d + ',' : '') + c + ' COLLATE NOCASE' + d + ',rowid';
  }
  _read(name, cols, tail, args) {
    const out = [], s = this.main.db.prepare('SELECT ' + cols.map(q).join(',') + ' FROM ' + q('t_' + name) + tail);
    try { s.bind(args || []); while (s.step()) out.push(s.get()); } finally { s.free(); }
    return out;
  }

  /** หนึ่งหน้าของตาราง */
  list(o) {
    const name = String(o.table || ''), cols = this.cols(name), def = T[name], w = this._where(cols, o.q), size = Math.min(200, Math.max(1, Number(o.limit) || 50));
    const total = this._read(name, ['rowid'], w.sql, w.args).length, off = Math.max(0, Math.min(Number(o.offset) || 0, total ? Math.floor((total - 1) / size) * size : 0));
    const E = def[2] === 'edit' ? EDIT[name] || {} : {}, main = def[3];
    const sorted = main.concat(cols.filter((c) => main.indexOf(c) < 0));
    return { table: name, label: def[1], own: def[2], note: NOTE[def[2]] || '', key: main, total, offset: off, limit: size, rows: this._read(name, sorted, w.sql + this._order(cols, o.sort, Number(o.dir)) + ' LIMIT ' + size + ' OFFSET ' + off, w.args),
      cols: sorted.map((c) => ({ k: c, th: TH[c] || c, date: DATE(c), num: NUM.test(c), edit: E[c] || '' })) };
  }

  // ---------------- แก้ทีละช่อง ----------------
  value(type, v) {
    let s = String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff]/g, '').trim();
    if (Array.isArray(type)) { if (type.indexOf(s) < 0) throw err('เลือกได้เฉพาะ ' + type.join(' หรือ ')); return s; }
    const must = /!$/.test(type), k = type.charAt(0);
    if (!s) { if (must) throw err('ช่องนี้ต้องมีข้อมูล'); return ''; }
    if (k === 'n') {
      s = s.replace(/[๐-๙]/g, (c) => '๐๑๒๓๔๕๖๗๘๙'.indexOf(c)).replace(/,/g, '');
      if (!/^\d+(\.\d+)?$/.test(s)) throw err('ช่องนี้ต้องเป็นตัวเลข เช่น 1250 หรือ 1250.50');
      return Number(s);
    }
    if (k === 'd') {
      const a = s.replace(/[๐-๙]/g, (c) => '๐๑๒๓๔๕๖๗๘๙'.indexOf(c)); let m = a.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/), y, mo, d;
      if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y > 2400) y -= 543; } else if ((m = a.match(/^(\d{4})-(\d{2})-(\d{2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; } else throw err('ช่องนี้ต้องเป็นวันที่ เช่น 24/12/2569');
      const t = new Date(Date.UTC(y, mo - 1, d)); if (y < 1950 || y > 2150 || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) throw err('วันที่ไม่ถูกต้อง เช่น 24/12/2569');
      return t.toISOString().slice(0, 10);
    }
    if (/^=/.test(s)) throw err('ข้อความห้ามขึ้นต้นด้วยเครื่องหมาย =');
    if (s.length > 10000) throw err('ข้อความยาวเกิน 10,000 ตัวอักษร');
    return s;
  }
  _row(name, key) {
    const a = this.gw.host.table(name).rows.filter((r) => T[name][3].every((k) => String(r[k]) === String((key || {})[k])));
    if (a.length !== 1) throw err(a.length ? 'พบแถวที่มีรหัสซ้ำกัน ' + a.length + ' แถว จึงแก้จากหน้านี้ไม่ได้' : 'ไม่พบแถวนี้แล้ว โหลดข้อมูลใหม่อีกครั้ง');
    return a[0];
  }

  edit(o, by, backup, undoOf) {
    const name = String(o.table || ''), type = ((T[name] || [])[2] === 'edit' && EDIT[name] || {})[o.col];
    if (!type) throw err('ช่องนี้แก้จากหน้าฐานข้อมูลไม่ได้');
    const row = this._row(name, o.key), old = row[o.col], val = undoOf ? o.val : this.value(type, o.val);
    if (String(old) !== String(o.old === undefined || o.old === null ? '' : o.old)) throw err('ข้อมูลช่องนี้เปลี่ยนไปแล้วระหว่างที่เปิดดู โหลดข้อมูลใหม่แล้วลองอีกครั้ง', 'CHANGED');
    if (String(old) === String(val)) return { same: true };
    if (!backup()) throw err('สำรองข้อมูลไม่สำเร็จ จึงยังไม่แก้ไข ตรวจพื้นที่ว่างของเครื่องแล้วลองอีกครั้ง');
    const h = this.gw.host, c = h.ctx, now = this.gw.stamp(), T1 = h.table(name), label = T[name][1] + ' · ' + (TH[o.col] || o.col);
    return this.gw._write(() => {
      const patch = { [o.col]: val }, has = (k) => T1.headers.indexOf(k) >= 0;
      if (has('updated_at')) patch.updated_at = now;
      if (has('updated_by')) patch.updated_by = by;
      if (name === 'Project' && o.col === 'plan_status') patch.active = val === 'อนุมัติ' ? 'TRUE' : 'FALSE';
      if (name === 'ProcItem' && (o.col === 'qty' || o.col === 'unit_price')) patch.amount = c.round2((Number(o.col === 'qty' ? val : row.qty) || 0) * (Number(o.col === 'unit_price' ? val : row.unit_price) || 0));
      if (name === 'Procurement') patch.rev = (Number(row.rev) || 0) + 1;
      h.update(name, row._row, patch);
      const pid = row.proc_id;
      if (pid && /^Proc/.test(name)) { // งานที่แก้: รวมเงินใหม่ เลื่อนฉบับ (หน้าจอและเอกสารจะรู้ว่าข้อมูลเปลี่ยน) และลงประวัติของงาน
        if (name !== 'Procurement') {
          const p = h.table('Procurement').rows.find((r) => r.proc_id === pid);
          if (p) h.update('Procurement', p._row, Object.assign({ rev: (Number(p.rev) || 0) + 1, updated_at: now, updated_by: by }, patch.amount !== undefined ? { total_amount: c.round2(h.table('ProcItem').rows.filter((r) => r.proc_id === pid).reduce((s, r) => s + (Number(r.amount) || 0), 0)) } : {}));
        }
        c.procLog_(pid, 'แก้ไข', '', '', SRC + ' (' + label + '): ' + String(old).slice(0, 120) + ' → ' + String(val).slice(0, 120));
      }
      const log = h.table('ImportLog'), id = c.nextCode_(log.rows, 'run_id', 'IMP-', 4), key = {}; T[name][3].forEach((k) => { key[k] = row[k]; });
      if (undoOf) h.update('ImportLog', undoOf._row, { note: JSON.stringify(Object.assign(JSON.parse(undoOf.note), { undone: id })) });
      h.append('ImportLog', [{ run_id: id, at: now, by_email: by, source: SRC, target: name + ' ' + Object.values(key).join(' ') + ' ' + o.col, rows: 1, note: JSON.stringify({ table: name, key, col: o.col, from: old, to: h.table(name).rows.find((r) => r._row === row._row)[o.col], undo: undoOf ? undoOf.run_id : undefined }) }]);
      c.bumpDataVersion_();
      return { id, val: row[o.col], label };
    });
  }

  _edits() { return this.gw.host.table('ImportLog').rows.filter((r) => r.source === SRC); }
  /** ประวัติการแก้จากหน้านี้ ล่าสุดก่อน */
  history() {
    return this._edits().slice(-100).reverse().map((r) => { const n = JSON.parse(r.note); return { id: r.run_id, at: r.at, by: String(r.by_email).replace(/^app:/, ''), table: n.table, label: T[n.table] ? T[n.table][1] : n.table, col: TH[n.col] || n.col, key: Object.values(n.key).join(' · '), from: n.from, to: n.to, undone: !!n.undone, undo: !!n.undo }; });
  }
  undo(id, by, backup) {
    const r = this._edits().find((x) => x.run_id === String(id)); if (!r) throw err('ไม่พบรายการแก้ไขนี้');
    const n = JSON.parse(r.note); if (n.undone) throw err('ย้อนกลับรายการนี้ไปแล้ว');
    try { return this.edit({ table: n.table, key: n.key, col: n.col, val: n.from, old: n.to }, by, backup, r); } catch (e) { throw e.code === 'CHANGED' ? err('ข้อมูลช่องนี้ถูกแก้อีกครั้งหลังจากนั้น จึงย้อนกลับอัตโนมัติไม่ได้') : e; }
  }

  // ---------------- ส่งออก Excel ----------------
  /** ตารางเดียว (ตามคำค้นและลำดับที่เปิดอยู่) หรือทุกตาราง → { name, buf } */
  async xlsx(o) {
    const names = o.all ? GROUPS.reduce((a, g) => a.concat(Object.keys(T).filter((n) => T[n][0] === g && this.main.hasTable(n))), []) : [String(o.table)], sheets = [];
    names.forEach((n) => { const cols = this.cols(n), w = o.all ? { sql: '', args: [] } : this._where(cols, o.q); sheets.push({ name: T[n][1], cols, rows: this._read(n, cols, w.sql + this._order(cols, o.all ? '' : o.sort, o.all ? 1 : Number(o.dir)), w.args) }); });
    return { name: (o.all ? 'ฐานข้อมูลพัสดุ' : T[names[0]][1]) + ' ' + this.gw.stamp().replace(/[-:]/g, '').replace(' ', '-').slice(0, 13) + '.xlsx', rows: sheets.reduce((s, x) => s + x.rows.length, 0), buf: await xlsx(sheets) };
  }
}

const X = (v) => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; i++; while (i) { s = String.fromCharCode(65 + (i - 1) % 26) + s; i = Math.floor((i - 1) / 26); } return s; };
async function xlsx(sheets) {
  const zip = new JSZip(), z = { file: (n, d) => zip.file(n, d, { createFolders: false }) }, H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  z.file('[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>');
  z.file('_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  z.file('xl/workbook.xml', H + '<workbook xmlns="' + M + '" xmlns:r="' + R + '"><sheets>' + sheets.map((s, i) => '<sheet name="' + X(s.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>');
  z.file('xl/styles.xml', H + '<styleSheet xmlns="' + M + '"><fonts count="2"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><name val="Tahoma"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3EEF9"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/></cellXfs></styleSheet>');
  const day = (v) => { const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/); return m ? m[3] + '/' + m[2] + '/' + (+m[1] + 543) + m[4].slice(0, 6) : v; };
  sheets.forEach((s, k) => {
    const str = (r, i, v, st) => '<c r="' + colName(i) + r + '" t="inlineStr"' + (st ? ' s="1"' : '') + '><is><t xml:space="preserve">' + X(v) + '</t></is></c>';
    const wide = s.cols.map((c, i) => Math.min(48, Math.max(9, (TH[c] || c).length + 3, ...s.rows.slice(0, 60).map((r) => String(r[i] === null ? '' : r[i]).length + 2))));
    z.file('xl/worksheets/sheet' + (k + 1) + '.xml', H + '<worksheet xmlns="' + M + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + wide.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols><sheetData><row r="1">' + s.cols.map((c, i) => str(1, i, TH[c] || c, 1)).join('') + '</row>' +
      s.rows.map((r, y) => '<row r="' + (y + 2) + '">' + r.map((v, i) => (v === null || v === '' ? '' : typeof v === 'number' ? '<c r="' + colName(i) + (y + 2) + '"><v>' + v + '</v></c>' : str(y + 2, i, DATE(s.cols[i]) ? day(v) : v))).join('') + '</row>').join('') + '</sheetData>' + (s.rows.length ? '<autoFilter ref="A1:' + colName(s.cols.length - 1) + (s.rows.length + 1) + '"/>' : '') + '</worksheet>');
  });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
module.exports = { DbAdmin, T, EDIT, TH, SECRET, xlsx };
