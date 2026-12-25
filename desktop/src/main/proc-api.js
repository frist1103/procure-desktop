'use strict';
/**
 * proc-api.js — ให้หน้างานจัดซื้อของเว็บ (ProcUI) ทำงานในโปรแกรม
 * แปลงคำสั่ง api* ที่หน้าเว็บเรียก → อ่านจากฐานข้อมูลในเครื่อง / ส่งผ่านลิงก์ประตู
 * บันทึกตอนเน็ตหลุด → เก็บในคิวรอส่ง (outbox) แล้วส่งเองเมื่อกลับมาออนไลน์ (ยืนยันขั้น = "รอออกเลข")
 */
const { GatewayError } = require('./gateway');
const { itemMode } = require('./docgen/engine');

const STAFF = ['officer', 'head', 'admin'];
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const nz = (v) => !(v === null || v === undefined || String(v).trim() === '');
const itemKey = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const OFFLINE_CONFIRM = 'ขณะนี้ออฟไลน์ บันทึกในเครื่องแล้ว งานนี้ขึ้น "รอออกเลข" ระบบจะยืนยันขั้นและออกเลขให้เองเมื่อกลับมาออนไลน์';

class ProcApi {
  constructor(client) { this.c = client; }
  get store() { return this.c.store; }
  get gw() { return this.c._gateway(); }
  roles() { return (this.c.state.user && this.c.state.user.roles) || []; }
  has(r) { return this.roles().indexOf(r) >= 0; }
  canWrite() { return STAFF.some((r) => this.has(r)); }
  canEdit(status) {
    if (status === 'void') return this.has('admin');
    if (status === 'inspected' || status === 'issued') return this.has('head') || this.has('admin');
    return this.canWrite();
  }
  ref() { return this.store.get('ref', {}) || {}; }
  idmap() { return this.store.get('idmap', {}) || {}; }
  realId(id) { const m = this.idmap(); return m[id] || id; }
  pendingIds() { return new Set(this.store.outboxList().map((o) => o.proc_id)); }

  async call(name, args) {
    if (!this.store) throw new GatewayError('NO_STORE', 'ยังไม่ได้เข้าสู่ระบบ');
    if (/^api(ProcSave|ProcConfirm|ProcVoid|ProcSaveVendor|ProcAddDepartment|BrandSave|BrandActive|ItemSave|ItemActive|WishSave|WishCancel|PlanApply|PlanReject|PlanSetSheet)$/.test(name)) { const ro = this.c._readOnlyErr && this.c._readOnlyErr(); if (ro) throw ro; }
    const fn = {
      apiProcMeta: () => this.store.get('meta', null),
      apiProcList: (fy, opt) => this.list(fy, opt || {}),
      apiItemHistory: (code, name) => this.itemHistory(code, name),
      apiProcGet: (id, opt) => this.get(id, opt || {}),
      apiProcPriceHistory: () => this.priceHistory(),
      apiProcSave: (p) => this.save(p),
      apiProcConfirm: (p, step) => this.confirm(p, step),
      apiProcVoid: (id, reason) => this.voidJob(id, reason),
      apiProcLog: (id) => this.log(id),
      apiProcNextNo: (step, fy) => this.nextNo(step, fy),
      apiProcGenerate: (id, which) => {
        if (!this.canWrite()) throw new GatewayError('FORBIDDEN', 'บัญชีนี้จัดทำเอกสารไม่ได้');
        return this.c.docs.generate(id, which, this.realId(id));
      },
      apiMachine: (op, a) => this.machine(op, a || {}),
      apiProcStale: (id) => this.c.docs.staleForms(this.realId(id)),
      apiProcUploadDocs: (id, keys) => {
        if (!this.canWrite()) throw new GatewayError('FORBIDDEN', 'บัญชีนี้ส่งเอกสารไม่ได้');
        if (this.realId(id).charAt(0) === 'L') throw new GatewayError('FAILED', 'งานนี้ยังไม่ได้ส่งขึ้นเซิร์ฟเวอร์ กดดึงข้อมูลให้ส่งก่อน แล้วจึงส่งเอกสาร');
        return this.c.docs.upload(this.realId(id), keys || []);
      },
      apiProcAddDepartment: (d) => this.refWrite('dept_add', { dept: d }, 'เพิ่มหน่วยงานใหม่ทำในเว็บไปก่อน แล้วกด "ดึงข้อมูล" ในโปรแกรม'),
      apiProcSaveVendor: (v) => this.refWrite('vendor_save', { vendor: v }, 'เพิ่ม/แก้ไขผู้ขายทำในเว็บไปก่อน แล้วกด "ดึงข้อมูล" ในโปรแกรม')
    }[name];
    const plan = { apiPlanOverview: 'overview', apiPlanFile: 'file', apiPlanSheet: 'sheet', apiPlanInbox: 'inbox', apiPlanApply: 'apply', apiPlanReject: 'reject', apiPlanSetSheet: 'set_sheet', apiPlanExport: 'export', apiPlanSync: 'sync', apiPlanDecide: 'decide', apiPlanAuto: 'auto' }[name];
    if (plan) return this.plan(plan, args || []);
    const brand = { apiBrandAll: 'all', apiBrandSave: 'save', apiBrandActive: 'active', apiWishSave: 'wish_save', apiWishCancel: 'wish_cancel' }[name];
    if (brand) return this.brand(brand, args || []);
    const item = { apiItemAll: 'all', apiItemSave: 'save', apiItemActive: 'active' }[name];
    if (item) return this.item(item, args || []);
    if (name === 'apiStock') return this.stock((args || [])[0], (args || []).slice(1));
    if (!fn) throw new GatewayError('NOT_YET', 'โปรแกรมยังไม่รองรับคำสั่ง ' + name);
    return fn.apply(this, args || []);
  }

  local() { return this.c.isLocal && this.c.isLocal(); }

  /** เครื่องที่ไม่ใช่เครื่องหลัก: ทะเบียนทุกอย่างอ่านจากสำเนาในเครื่อง ไม่ต้องใช้อินเทอร์เน็ต บันทึกได้ที่เครื่องหลัก */
  other() { return !!(this.c.machine && this.c.machine.draftMode()); }

  /** งานจากเครื่องอื่นและคำขอซื้อที่เครื่องหลักรับมา */
  async machine(op, a) {
    const M = this.c.machine;
    if (op === 'late') return { list: M.lateList(), requests: M.requests(), at: (M.in || {}).at || '' };
    if (!this.canWrite()) throw new GatewayError('FORBIDDEN', 'บัญชีนี้ทำรายการนี้ไม่ได้');
    if (op === 'late_take') return M.lateTake(a.id); if (op === 'late_return') return M.draftReturn(a.id, a.reply);
    if (op === 'request_take') return M.request('take', a.id, { proc_id: this.realId(a.proc_id) }); if (op === 'request_return') return M.request('return', a.id, { reply: a.reply });
    if (op === 'refresh') { await M.inbox(true); return { list: M.lateList(), requests: M.requests(), at: (M.in || {}).at || '' }; }
    throw new GatewayError('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + op);
  }

  /** ประวัติของงาน: เครื่องเป็นตัวหลัก → อ่านในเครื่อง */
  async log(id) {
    if (!this.local()) throw new GatewayError('NOT_YET', 'ประวัติของงานดูได้ในเว็บไปก่อน (โปรแกรมยังดึงประวัติไม่ได้)');
    return (await this.gw.call('log', { proc_id: this.realId(id) })).data;
  }

  /** ผู้ขาย/หน่วยงาน: บันทึกในเครื่อง แล้วดึงข้อมูลอ้างอิงใหม่ให้รายการเลือกเห็นทันที */
  async refWrite(action, params, serverMsg) {
    if (!this.local()) throw new GatewayError('NOT_YET', serverMsg);
    const r = await this.gw.call(action, params);
    this.c.backupAfterSave('save');
    await this.c.sync();
    return r.data;
  }

  /** กิจกรรมจากแผนงาน: ตรวจและบันทึกที่เซิร์ฟเวอร์ (ต้องออนไลน์) แล้วดึงรายชื่อกิจกรรมใหม่ลงเครื่อง */
  async plan(op, args) {
    if (this.other() && this.c.machine.viewable()) return this.c.viewCall('plan', { op, args });
    let r;
    try { r = await this.c._guard(() => this.gw.call('plan', { op, args })); } catch (e) {
      if (e.offline && this.local()) throw new GatewayError(e.code, op === 'sheet' || op === 'sync' ? 'ดึงจาก Google Sheet ต้องเชื่อมต่ออินเทอร์เน็ต (นำเข้าจากไฟล์ Excel ทำได้โดยไม่ต้องใช้อินเทอร์เน็ต)' : 'ส่วนนี้ต้องเชื่อมต่ออินเทอร์เน็ต');
      if (e.offline) throw new GatewayError(e.code, 'หน้านี้ต้องเชื่อมต่ออินเทอร์เน็ต ส่วนการเลือกกิจกรรมในงานจัดซื้อใช้ข้อมูลในเครื่องได้ตามปกติ');
      if (e.code === 'UNKNOWN_ACTION') throw new GatewayError(e.code, 'เซิร์ฟเวอร์รุ่นนี้ยังไม่รับข้อมูลจากแผนงาน กรุณาแจ้งผู้ดูแลระบบ');
      throw e;
    }
    if (['apply', 'reject', 'sync', 'decide'].includes(op) && this.local()) this.c.backupAfterSave('save');
    if (['apply', 'sync', 'decide'].includes(op)) { try { await this.c.sync(); } catch (e) { /* บันทึกแล้ว รอบดึงข้อมูลถัดไปจะได้เอง */ } }
    return r.data;
  }

  /** ยี่ห้อ ราคา และของที่เจ้าของโครงการต้องการ: อยู่ที่เซิร์ฟเวอร์ · อ่านตอนออฟไลน์ใช้ชุดล่าสุดที่เคยดึง */
  async brand(op, args) {
    if (this.other() && this.c.machine.viewable()) return this.c.viewCall('brand', { op, args });
    try {
      const r = await this.c._guard(() => this.gw.call('brand', { op, args }));
      if (op === 'all') this.store.set('brand_all', r.data);
      else if (this.local()) this.c.backupAfterSave('save');
      return r.data;
    } catch (e) {
      if (op === 'all' && e.offline) { const old = this.store.get('brand_all', null); if (old) return Object.assign({}, old, { canWrite: false, offline: true }); }
      if (e.offline) throw new GatewayError(e.code, 'ส่วนนี้ต้องเชื่อมต่ออินเทอร์เน็ต');
      if (e.code === 'UNKNOWN_ACTION') throw new GatewayError(e.code, 'เซิร์ฟเวอร์รุ่นนี้ยังไม่มีฐานยี่ห้อ กรุณาแจ้งผู้ดูแลระบบ');
      throw e;
    }
  }

  /** ทะเบียนพัสดุ: เครื่องเป็นตัวหลักทำได้โดยไม่ใช้เน็ต · บันทึกแล้วรายการเลือกพัสดุในงานเห็นทันที */
  async item(op, args) {
    if (!this.local()) return this.c.viewCall('item', { op, args });
    const go = async () => (await this.gw.call('item', { op, args })).data;
    if (op === 'all') return go();
    const r = await go();
    this.c.backupAfterSave('save');
    await this.c.sync();
    return r;
  }

  /** บัญชีวัสดุและทะเบียนครุภัณฑ์: ทำในเครื่องทั้งหมด ไม่ใช้อินเทอร์เน็ต · บันทึกแล้วสำรอง และดึงงานใหม่ (เลข ร./จ. ลงในงาน) */
  async stock(op, args) {
    if (!this.local()) return this.c.viewCall('stock', { op, args });
    const def = require('./local/local-gateway').STOCK_OPS[op], w = !!(def && def[1]);
    if (w) { const ro = this.c._readOnlyErr && this.c._readOnlyErr(); if (ro) throw ro; }
    const go = async () => (await this.gw.call('stock', { op, args })).data;
    if (!w) return go();
    if (op === 'price_import' && !this.c._backupNow('before-old-price')) throw new GatewayError('NO_BACKUP', 'สำรองข้อมูลก่อนนำเข้าไม่ได้ จึงยังไม่ได้บันทึก กรุณาตรวจพื้นที่ว่างในเครื่องแล้วลองอีกครั้ง');
    const r = await go();
    this.c.backupAfterSave(['post_job', 'void', 'asset_import', 'opening', 'history', 'history_undo'].indexOf(op) >= 0 ? 'stock' : 'save');
    if (['post_job', 'void', 'history', 'price_import', 'price_undo'].indexOf(op) >= 0) await this.c.sync();
    return r;
  }

  // ---------- อ่าน (จากเครื่อง) ----------
  /** การจัดซื้อทุกครั้งของพัสดุหนึ่งรายการ (รหัสตรงกัน หรือไม่มีรหัสแต่ชื่อตรงกัน) สำหรับหน้าข้อมูลพัสดุ */
  itemHistory(code, name) {
    const k = (s) => String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(), c = String(code || ''), n = k(name), out = [];
    this.store.allProcs().forEach((d) => (d.items || []).forEach((i) => {
      if (!(c && String(i.item_code || '') === c) && !((!c || !i.item_code) && n && k(i.description) === n)) return;
      out.push({ proc_id: d.proc.proc_id, description: i.description, qty: i.qty, unit: i.unit, unit_price: i.unit_price, brand: i.brand || '', model: i.model || '' });
    }));
    return out;
  }
  list(fy, opt) {
    const vend = {};
    (this.ref().vendors || []).forEach((v) => { vend[v.vendor_id] = v.vendor_name + (v.branch ? ' สาขา ' + v.branch : ''); });
    const pend = this.pendingIds();
    const items = {};
    const rows = this.store.allProcs().map((d) => { items[d.proc.proc_id] = (d.items || []).map((i) => i.description).filter(Boolean).join(' ').slice(0, 400); return d.proc; }).filter((p) => !fy || String(p.fiscal_year) === String(fy) || !p.proc_no).map((p) => ({
      proc_id: p.proc_id, fiscal_year: p.fiscal_year, proc_no: p.proc_no, status: p.status,
      subject: (pend.has(p.proc_id) ? '⏳ ' : '') + (p.subject || ''), vendor: vend[p.vendor_id] || '', vendor_id: p.vendor_id || '', total_amount: p.total_amount,
      request_date: p.request_date, tor_memo_date: p.tor_memo_date, updated_at: p.updated_at, updated_by: p.updated_by, folder_id: p.folder_id,
      project_id: p.project_id, activity_name: p.activity_name, budget_amount: p.budget_amount, // ใช้คิดงบคงเหลือของกิจกรรม
      draft: /^L/.test(p.proc_id) ? this.draftOf(p.proc_id) : undefined,
      created_at: p.created_at, project_name: p.project_name, items_text: items[p.proc_id] || '' // ค้นด้วยชื่อของหรือโครงการ
    })).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    return { canCreate: this.canWrite(), rows, meta: opt.meta ? this.store.get('meta', null) : undefined };
  }

  get(id, opt) {
    const d = this.store.getProc(this.realId(id));
    if (!d) throw new GatewayError('NOT_FOUND', 'ไม่พบงานรหัส ' + id + ' ในเครื่อง กด "ดึงข้อมูล" แล้วลองใหม่');
    const p = Object.assign({}, d.proc);
    const vendor = p.vendor_id ? (this.ref().vendors || []).find((v) => v.vendor_id === p.vendor_id) || null : null;
    const out = { proc: p, items: d.items || [], specs: d.specs || [], committees: d.committees || [], quotes: d.quotes || [], vendor,
      docs: Object.assign({}, d.docs || {}), canEdit: this.canEdit(p.status), canVoid: (this.has('head') || this.has('admin')) && p.status !== 'void',
      draft: /^L/.test(p.proc_id) ? this.draftOf(p.proc_id) : null, elsewhere: !!(this.c.machine && this.c.machine.draftMode() && !/^L/.test(p.proc_id)),
      folderUrl: p.folder_id ? 'https://drive.google.com/drive/folders/' + p.folder_id : '' };
    const local = this.c.docs ? this.c.docs.localDocs(p.proc_id) : null;
    if (local) {
      Object.keys(local).forEach((k) => { if (k.charAt(0) !== '_') out.docs[k] = local[k]; });
      if (local._folder) out.folderUrl = require('url').pathToFileURL(local._folder).href;
      const st = this.c.docs.staleForms(p.proc_id); // ข้อมูลที่แก้หลังทำเอกสารกระทบแบบไหนบ้าง (รู้ได้แม้ปิดโปรแกรมไปแล้ว)
      Object.keys(st).forEach((k) => { if (out.docs[k]) out.docs[k] = Object.assign({}, out.docs[k], { stale: st[k] }); });
      Object.keys(out.docs).forEach((k) => { if (out.docs[k].keys) { out.docs[k] = Object.assign({}, out.docs[k]); delete out.docs[k].keys; } });
    }
    if (out.elsewhere) { out.canEdit = false; out.canVoid = false; } else if (out.draft) { out.canEdit = this.canWrite() && out.draft.state !== 'taken'; out.canVoid = out.canEdit; }
    p.item_mode = itemMode(p, out.docs);
    if (opt.log !== false) out.log = this.local() ? this.c.local.host.ctx.procLogOf_(p.proc_id) : [];
    if (opt.hist) out.hist = this.priceHistory();
    if (opt.meta) out.meta = this.store.get('meta', null);
    return out;
  }

  /** ราคาล่าสุดต่อรายการ (เหมือน procPriceHistory_ ฝั่งเซิร์ฟเวอร์ แต่คำนวณจากข้อมูลในเครื่อง) */
  priceHistory() {
    const latest = {}, brands = {};
    this.store.allProcs().forEach((d) => {
      const p = d.proc; if (!p || p.status === 'void') return;
      (d.items || []).forEach((i) => {
        if (!nz(i.description) || !(Number(i.unit_price) > 0)) return;
        const date = String(p.request_date || p.tor_memo_date || p.updated_at || '').substring(0, 10);
        const rec = { price: Number(i.unit_price), unit: String(i.unit || ''), brand: String(i.brand || ''), model: String(i.model || ''), date,
          job: p.proc_no ? p.proc_no + '/' + p.fiscal_year : p.proc_id, proc_id: p.proc_id, stamp: date + ' ' + String(p.updated_at || '') };
        const keys = ['N:' + itemKey(i.description)]; if (nz(i.item_code)) keys.push('C:' + String(i.item_code));
        keys.forEach((k) => {
          if (!brands[k]) brands[k] = [];
          if (rec.brand && brands[k].indexOf(rec.brand) < 0) brands[k].push(rec.brand);
          if (!latest[k] || rec.stamp > latest[k].stamp) latest[k] = rec;
        });
      });
    });
    const out = {};
    Object.keys(latest).forEach((k) => { const r = latest[k]; out[k] = { price: r.price, unit: r.unit, brand: r.brand, model: r.model, date: r.date, job: r.job, proc_id: r.proc_id, brands: brands[k] }; });
    return out;
  }

  // ---------- เขียน ----------
  /** ฉบับในเครื่องจากสิ่งที่ส่ง (+ proc ที่เซิร์ฟเวอร์ตอบ ถ้ามี) — การดึงข้อมูลรอบถัดไปจะได้ฉบับเต็มจากเซิร์ฟเวอร์ */
  localJob(payload, serverProc, extra) {
    const id = (serverProc && serverProc.proc_id) || payload.proc.proc_id;
    const old = this.store.getProc(id) || {};
    const items = (payload.items || []).filter((i) => nz(i.description)).map((i, n) => Object.assign({}, i, { proc_id: id, line_no: n + 1, amount: r2((Number(i.qty) || 0) * (Number(i.unit_price) || 0)) }));
    const proc = serverProc ? Object.assign({}, serverProc) : Object.assign({}, old.proc || { status: 'draft' }, payload.proc, extra || {});
    proc.proc_id = id;
    if (!serverProc) proc.total_amount = r2(items.reduce((s, i) => s + i.amount, 0));
    return { proc, items, specs: payload.specs || [], committees: payload.committees || [], quotes: payload.quotes || [], docs: old.docs || {} };
  }

  fixIds(payload) {
    const p = JSON.parse(JSON.stringify(payload || {}));
    p.proc = p.proc || {};
    const orig = p.proc.proc_id;
    if (orig) p.proc.proc_id = this.realId(orig);
    // หน้าจอยังถือรุ่นข้อมูลตอนบันทึกเข้าคิว → แปลงเป็นรุ่นที่เซิร์ฟเวอร์ให้หลังส่งคิว (ไม่ใช่การข้ามการกันเขียนทับ: ใช้เฉพาะรุ่นที่เครื่องนี้ส่งเอง)
    const rm = (this.store.get('revmap', {}) || {})[p.proc.proc_id];
    if (rm && p.baseRev !== undefined && p.baseRev !== '' && Number(p.baseRev) === Number(rm.from)) p.baseRev = rm.to;
    else if (rm && (p.baseRev === undefined || p.baseRev === '') && /^L\d+$/.test(orig || '')) p.baseRev = rm.to;
    return p;
  }

  /** ชื่องานสำหรับบันทึกการทำงาน */
  jobName(p) { return '“' + ((p && p.subject) || 'งานที่ยังไม่มีชื่อ') + '”'; }
  async save(payload0) {
    const n = ((payload0 || {}).proc || {}), isNew = !n.proc_id;
    return this.c.act.run('save', (isNew ? 'สร้างงาน ' : 'บันทึกงาน ') + this.jobName(n), () => this._save(payload0));
  }
  async _save(payload0) {
    if (!this.canWrite()) throw new GatewayError('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์บันทึกงาน');
    const payload = this.fixIds(payload0);
    if (this.c.machine && this.c.machine.draftMode()) return this._saveDraft(payload);
    await this.flush();
    if (!this.hasPendingFor(payload.proc.proc_id)) {
      try {
        const r = await this.c._guard(() => this.gw.call('save', { payload }));
        const proc = r.data;
        this.store.putProc(this.localJob(payload, proc));
        this.store.save();
        this.c.backupAfterSave('save');
        return proc;
      } catch (e) { if (!e.offline) throw e; }
    }
    return this.queue('save', payload);
  }

  /** เครื่องที่ไม่ใช่เครื่องหลัก: งานใหม่เก็บเป็นร่างในเครื่อง ส่งถึงเครื่องหลักเองเมื่อมีอินเทอร์เน็ต */
  _saveDraft(payload) {
    let id = payload.proc.proc_id; if (id && !/^L\d+$/.test(id)) throw new GatewayError('NOT_MAIN_PC', 'งานนี้อยู่ที่เครื่องหลักแล้ว แก้ไขได้ที่เครื่องหลัก เครื่องนี้ดูข้อมูลได้');
    if (!id) { id = 'L' + Date.now(); while (this.store.getProc(id)) id = 'L' + (Number(id.slice(1)) + 1); payload.proc.proc_id = id; }
    const old = (this.store.getProc(id) || { proc: {} }).proc, job = this.localJob(payload, null, { updated_at: this.c.nowStamp(), created_at: old.created_at || this.c.nowStamp(), rev: Number(old.rev || 0) + 1, status: 'draft', updated_by: 'app:' + this.c.state.user.username });
    this.c.machine.saveDraft(id, payload, job); this.store.putProc(job); this.store.save(); this.c.backupAfterSave('save'); return job.proc;
  }
  /** สถานะของร่างในเครื่องนี้ (null = ไม่ใช่ร่าง) */
  draftOf(id) { const x = this.c.machine && this.c.machine.drafts()[id]; return x ? { state: x.state === 'taken' ? 'taken' : x.state === 'returned' && !x.dirty ? 'returned' : x.dirty ? 'wait' : 'sent', reply: x.reply || '', error: x.error || '', at: x.sentAt || '', proc_id: x.proc_id || '', lost: !!x.lost } : null; }

  /** เลขที่กำลังจะออก (แค่ดู ไม่ออกจริง) — มีเฉพาะเมื่อเครื่องเป็นตัวหลัก ไม่มีก็คืน null ให้หน้าจอถามแบบไม่มีเลข */
  nextNo(step, fy) {
    if (!this.c.isLocal() || !this.c.local) return null;
    const x = this.c.local.host.ctx, key = Number(step) === 3 ? 'INSPECT_ORDER' : 'PROC';
    const s = x.numSeries_(key);
    if (s.mode === 'manual' || String(s.active).toUpperCase() === 'FALSE') return null;
    const year = String(fy || x.numYearOf_(s, null)), row = x.numCounterRow_(key, year), used = x.numUsedSet_(key, year);
    let n = (row ? Number(row.last_no || 0) : 0) + 1;
    while (used[n]) n++;
    return { no: n, year, text: n + '/' + year };
  }
  async confirm(payload0, step) {
    const n = { 2: 'ออกเลขที่ขอซื้อ', 3: 'ออกเลขคำสั่งตรวจรับ', 4: 'ยืนยันการตรวจรับ', 5: 'ยืนยันการเบิก' }[step] || 'ยืนยันขั้น ' + step;
    return this.c.act.run('confirm', n + ' ' + this.jobName((payload0 || {}).proc), () => this._confirm(payload0, step),
      { done: (r) => (!r.confirmed ? 'บันทึกแล้ว แต่ยังยืนยันไม่ได้' : Number(step) === 2 && r.proc.proc_no ? 'ได้เลขที่ ' + r.proc.proc_no + '/' + r.proc.fiscal_year : Number(step) === 3 && r.proc.inspect_order_no ? 'ได้เลข ' + r.proc.inspect_order_no : '') });
  }
  async _confirm(payload0, step) {
    if (!this.canWrite()) throw new GatewayError('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ยืนยันขั้น');
    if (this.c.machine && this.c.machine.draftMode()) throw new GatewayError('NOT_MAIN_PC', 'เครื่องนี้ออกเลขไม่ได้ งานร่างบันทึกและส่งถึงเครื่องหลักแล้วเมื่อมีอินเทอร์เน็ต การออกเลขทำที่เครื่องหลัก');
    const payload = this.fixIds(payload0);
    await this.flush();
    if (!this.hasPendingFor(payload.proc.proc_id)) {
      try {
        const r = await this.c._guard(() => this.gw.call('confirm', { payload, step }));
        const res = r.data;
        this.store.putProc(this.localJob(payload, res.proc));
        this.store.save();
        this.c.backupAfterSave('confirm');
        return res;
      } catch (e) { if (!e.offline) throw e; }
    }
    const proc = this.queue('confirm', payload, step);
    return { proc, confirmed: false, missing: [OFFLINE_CONFIRM], queued: true };
  }

  async voidJob(id, reason) { return this.c.act.run('void', 'ยกเลิกงาน ' + this.jobName((this.store.getProc(this.realId(id)) || {}).proc), () => this._void(id, reason)); }
  async _void(id, reason) {
    if (this.c.machine && this.c.machine.draftMode()) { const k = this.realId(id); if (/^L\d+$/.test(k)) return this.c.machine.dropDraft(k); throw new GatewayError('NOT_MAIN_PC', 'ยกเลิกงานได้ที่เครื่องหลัก'); }
    const r = await this.c._guard(() => this.gw.call('void', { proc_id: this.realId(id), reason }));
    const d = this.store.getProc(r.data.proc_id) || {};
    d.proc = r.data; this.store.putProc(d); this.store.save();
    this.c.backupAfterSave('void');
    return r.data;
  }

  hasPendingFor(id) { return !!id && this.store.outboxList().some((o) => o.proc_id === id); }

  /** เก็บลงคิวรอส่ง + อัปเดตฉบับในเครื่อง → คืน proc แบบที่หน้าเว็บใช้ต่อได้ (rev เดิม) */
  queue(kind, payload, step) {
    if (!payload.proc.proc_id) payload.proc.proc_id = 'L' + Date.now(); // งานใหม่ตอนออฟไลน์: รหัสชั่วคราว
    const id = payload.proc.proc_id;
    if (payload.baseRev === undefined) payload.baseRev = (this.store.getProc(id) || { proc: {} }).proc.rev || '';
    payload._queuedBase = payload.baseRev;
    this.store.outboxAdd(id, kind, payload, step);
    const job = this.localJob(payload, null, { updated_at: this.c.nowStamp(), rev: payload.baseRev === '' ? 0 : Number(payload.baseRev) });
    this.store.putProc(job);
    this.store.save();
    this.c.backupAfterSave('queued');
    this.c.refreshOutboxState();
    return job.proc;
  }

  /** ส่งคิวรอส่งตามลำดับ — เน็ตหลุดหยุดไว้ก่อน, ข้อผิดพลาดอื่นทำเครื่องหมายแล้วข้ามเฉพาะงานนั้น */
  async flush() {
    if (!this.store) return { sent: 0 };
    let sent = 0;
    const blocked = new Set();
    for (const o0 of this.store.outboxList()) {
      const o = this.store.outboxList().find((x) => x.id === o0.id); // อ่านใหม่: รายการก่อนหน้าอาจปรับ baseRev/รหัสงานให้แล้ว
      if (!o) continue;
      if (o.status === 'error') { blocked.add(o.proc_id); continue; }
      if (blocked.has(o.proc_id)) continue;
      const tempId = /^L\d+$/.test(o.proc_id) ? o.proc_id : (/^L\d+$/.test(o0.proc_id) ? o0.proc_id : '');
      const payload = this.fixIds(o.payload);
      if (tempId && this.idmap()[tempId]) payload.proc.proc_id = this.idmap()[tempId];
      else if (tempId) delete payload.proc.proc_id; // ยังไม่มีบนเซิร์ฟเวอร์ → สร้างใหม่
      try {
        let proc, err = '';
        if (o.kind === 'save') proc = (await this.gw.call('save', { payload })).data;
        else {
          const res = (await this.gw.call('confirm', { payload, step: o.step })).data;
          proc = res.proc;
          if (!res.confirmed) err = 'ยืนยันขั้นไม่ได้ ยังขาด: ' + (res.missing || []).join(', ');
        }
        if (tempId && proc.proc_id !== tempId) {
          const m = this.idmap(); m[tempId] = proc.proc_id; this.store.set('idmap', m);
          this.store.deleteProc(tempId);
          this.store.outboxList().forEach((x) => { if (x.proc_id === tempId && x.id !== o.id) this.store.outboxUpdate(x.id, { proc_id: proc.proc_id }); });
        }
        // งานเดียวกันที่รอส่งต่อ: ใช้รุ่นข้อมูลใหม่จากเซิร์ฟเวอร์
        this.store.outboxList().forEach((x) => { if (x.id !== o.id && x.proc_id === proc.proc_id) { x.payload.baseRev = proc.rev; this.store.outboxUpdate(x.id, { payload: x.payload }); } });
        this.store.putProc(this.localJob(payload, proc));
        const rmap = this.store.get('revmap', {}) || {}; rmap[proc.proc_id] = { from: o.payload._queuedBase === '' || o.payload._queuedBase === undefined ? 0 : Number(o.payload._queuedBase), to: proc.rev }; this.store.set('revmap', rmap);
        if (err) { this.store.outboxUpdate(o.id, { status: 'error', error: err, proc_id: proc.proc_id }); blocked.add(proc.proc_id); }
        else this.store.outboxRemove(o.id);
        sent++;
        this.c._set({ online: true });
      } catch (e) {
        if (e.offline) { this.c._set({ online: false }); break; }
        if (e.sessionDead) throw e;
        this.store.outboxUpdate(o.id, { status: 'error', error: e.message });
        blocked.add(o.proc_id);
      }
    }
    this.store.save();
    this.c.refreshOutboxState();
    return { sent };
  }

  /** ทิ้งรายการในคิวที่ส่งไม่ได้ แล้วใช้ฉบับจากเซิร์ฟเวอร์แทน */
  discardErrors() {
    const ids = new Set();
    this.store.outboxList().forEach((o) => { if (o.status === 'error') ids.add(o.proc_id); });
    this.store.outboxList().forEach((o) => { if (ids.has(o.proc_id)) this.store.outboxRemove(o.id); });
    ids.forEach((id) => { if (/^L\d+$/.test(id)) this.store.deleteProc(id); });
    this.store.save();
    this.c.refreshOutboxState();
    return ids.size;
  }
}

module.exports = { ProcApi, OFFLINE_CONFIRM };
