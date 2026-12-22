'use strict';
/**
 * docs.js — D2c ออกเอกสารในเครื่อง
 * - แม่แบบ Word + ชื่อบุคลากรแบบแยกส่วน + ผู้ลงนาม ดึงจากประตูด้วยคำสั่ง doc_assets แล้วเก็บในเครื่อง (ใช้ได้ตอนออฟไลน์)
 * - เติมข้อมูลด้วยโค้ดชุดเดียวกับเว็บ (docgen/engine.js) เก็บไฟล์ใน <โฟลเดอร์เอกสาร>/ปีงบประมาณ …/…
 * - ทำ PDF ด้วย Word ในเครื่อง (ถ้ามี)
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const engine = require('./docgen/engine');
const pdf = require('./docgen/pdf');
const { GatewayError } = require('./gateway');

const nz = (v) => !(v === null || v === undefined || String(v).trim() === '');
const ASSET_MAX_AGE = 6 * 3600e3;
const NO_ACTION_MSG = 'ประตูยังไม่มีคำสั่งดึงแม่แบบเอกสาร (doc_assets) — ต้องเพิ่มฝั่ง Apps Script ก่อน จึงจะออกเอกสารในโปรแกรมได้';

class Docs {
  constructor(client, opt) {
    this.c = client;
    this.defaultRoot = (opt && opt.defaultRoot) || '';
    this.pdf = (opt && opt.pdf) || pdf;
    this.busy = null;
  }
  get store() { return this.c.store; }
  root() { return (this.c.settings && this.c.settings.docRoot) || this.defaultRoot; }
  assets() { return this.store ? this.store.get('doc_assets', null) : null; }

  /** ดึงแม่แบบที่เปลี่ยน (ส่ง rev ที่มีไป เซิร์ฟเวอร์ส่งไฟล์เฉพาะที่ต่าง) */
  async refreshAssets() {
    const old = this.assets() || { templates: [] };
    const have = {};
    old.templates.forEach((t) => { if (t.b64) have[t.form_key] = t.rev; });
    let r;
    try {
      r = (await this.c._guard(() => this.c._gateway().call('doc_assets', { have }))).data;
    } catch (e) {
      if (e && /UNKNOWN|BAD_ACTION|NO_ACTION/i.test(String(e.code || '')) || /ไม่รู้จักคำสั่ง|unknown action/i.test(String(e.message || ''))) throw new GatewayError('NO_DOC_ACTION', NO_ACTION_MSG);
      throw e;
    }
    const prev = {};
    old.templates.forEach((t) => { prev[t.form_key] = t; });
    const templates = (r.templates || []).map((t) => {
      const b64 = t.b64 || (prev[t.form_key] && prev[t.form_key].rev === t.rev ? prev[t.form_key].b64 : '');
      return { form_key: t.form_key, form_name: t.form_name, seq: t.seq, step: t.step, rev: t.rev, b64 };
    });
    const a = { templates, people: r.people || [], signers: r.signers || [], config: r.config || {}, env: r.env || '', at: Date.now() };
    this.store.set('doc_assets', a);
    this.store.save();
    return a;
  }

  /** ใช้ของในเครื่องถ้ายังใหม่ ไม่งั้นลองดึง ถ้าดึงไม่ได้แต่มีของเก่าก็ใช้ของเก่า */
  async ensureAssets(force) {
    const a = this.assets();
    const fresh = a && a.templates.length && a.templates.every((t) => t.b64) && Date.now() - a.at < ASSET_MAX_AGE;
    if (fresh && !force) return a;
    try { return await this.refreshAssets(); } catch (e) {
      if (a && a.templates.some((t) => t.b64) && e.code !== 'NO_DOC_ACTION') return a;
      throw e;
    }
  }

  /** ข้อมูลที่ยังขาดสำหรับแบบฟอร์ม (เหมือน procMissing_ ฝั่งเซิร์ฟเวอร์) */
  missing(data, forms) {
    const meta = this.store.get('meta', {}) || {};
    const rules = meta.rules || {}, special = meta.special || {};
    const P = data.proc || {};
    const cmte = (kind) => { const ids = {}; (data.committees || []).forEach((c) => { if (c.kind === kind && nz(c.person_id)) ids[c.seq] = 1; }); return ids[1] && ids[2] && ids[3]; };
    const spec = (s) => (data.specs || []).some((x) => x.section === s && nz(x.text));
    const fn = {
      '@tor3': () => cmte('TOR'), '@ic3': () => cmte('INSPECT'),
      '@items': () => { const it = data.items || []; return it.length && it.every((i) => nz(i.description) && Number(i.qty) > 0 && Number(i.unit_price) >= 0 && nz(i.unit)); },
      '@vendor': () => nz(P.vendor_id) && data.vendor && nz(data.vendor.vendor_name),
      '@bg': () => spec('background'), '@obj': () => spec('objective'), '@spec': () => spec('spec'),
      '@proc_no': () => nz(P.proc_no), '@inspect_no': () => nz(P.inspect_order_no)
    };
    const out = [], seen = {};
    forms.forEach((f) => (rules[f] || []).forEach((r) => {
      let ok, key, label;
      if (r.charAt(0) === '@') { ok = fn[r] ? fn[r]() : true; key = r; label = (special[r] || [r])[0]; }
      else { const p = r.split('|'); key = p[0]; label = p[1]; ok = nz(P[key]); }
      if (!ok && !seen[key]) { seen[key] = 1; out.push({ form: f, key, label }); }
    }));
    return out;
  }

  logFile() { return path.join(this.c.dataDir || '', 'logs', 'documents.log'); }
  /** บันทึกรายละเอียดข้อผิดพลาด (เก็บไม่เกิน ~200 KB) — บนจอแสดงแค่ข้อความสั้น */
  log(text) {
    try {
      const f = this.logFile();
      fs.mkdirSync(path.dirname(f), { recursive: true });
      if (fs.existsSync(f) && fs.statSync(f).size > 200 * 1024) fs.renameSync(f, f + '.old');
      fs.appendFileSync(f, '[' + this.c.nowStamp() + '] ' + text + '\n\n');
    } catch (e) { /* บันทึกไม่ได้ ไม่เป็นไร */ }
  }

  localDocs(procId) { return ((this.store && this.store.get('docs_local', {})) || {})[procId] || null; }

  /** ออกเอกสาร: which = เลขขั้น 1–5 หรือ 'all' (ทุกแบบที่ข้อมูลครบ + ชุดรวม) */
  async generate(procId, which, realId) {
    if (this.busy) throw new GatewayError('BUSY', 'กำลังสร้างเอกสารอยู่ — รอให้เสร็จก่อน');
    this.busy = this._generate(procId, which, realId);
    try { return await this.busy; } finally { this.busy = null; }
  }

  async _generate(procId, which, realId) {
    const id = realId || procId;
    const bundle = this.store.getProc(id);
    if (!bundle) throw new GatewayError('NOT_FOUND', 'ไม่พบงานรหัส ' + procId + ' ในเครื่อง');
    if (bundle.proc.status === 'void') throw new GatewayError('FAILED', 'งานนี้ถูกยกเลิกแล้ว');
    const root = this.root();
    if (!root) throw new GatewayError('NO_ROOT', 'ยังไม่ได้ตั้งโฟลเดอร์เก็บเอกสาร');
    const assets = await this.ensureAssets(false);
    const data = engine.makeData(bundle, this.store.get('ref', {}), assets);
    const steps = (this.store.get('meta', {}) || {}).steps || [];
    let forms;
    if (which === 'all') {
      forms = [];
      steps.forEach((s) => s.forms.forEach((f) => { if (!this.missing(data, [f]).length) forms.push(f); }));
      if (!forms.length) throw new GatewayError('FAILED', 'ยังไม่มีเอกสารที่ข้อมูลครบพอจะออกได้');
    } else {
      const s = steps.find((x) => Number(x.step) === Number(which));
      if (!s) throw new GatewayError('FAILED', 'ไม่รู้จักขั้นที่ ' + which);
      forms = s.forms;
      const miss = this.missing(data, forms);
      if (miss.length) throw new GatewayError('FAILED', 'ยังขาดข้อมูล: ' + miss.map((m) => m.label).join(', '));
    }
    const templates = assets.templates.filter((t) => t.b64).map((t) => Object.assign({}, t, { buf: Buffer.from(t.b64, 'base64') }));
    const lack = forms.filter((f) => !templates.some((t) => t.form_key === f));
    if (lack.length) throw new GatewayError('FAILED', 'ยังไม่มีแม่แบบ ' + lack.join(', ') + ' ในเครื่อง — ต่อเน็ตแล้วลองใหม่');
    const env = assets.env || this.c.settings.env || '';
    const r = await engine.generate(data, templates, { root, env, forms, combined: which === 'all' });

    // PDF ด้วย Word ในเครื่อง
    let note = '';
    const pdfOn = this.c.settings.pdf !== false;
    if (pdfOn) {
      const jobs = r.files.map((f) => ({ src: f.path, dst: f.path.replace(/\.docx$/i, '.pdf') }));
      if (r.combined) jobs.push({ src: r.combined.path, dst: r.combined.path.replace(/\.docx$/i, '.pdf') });
      jobs.forEach((j) => { if (fs.existsSync(j.dst)) keepPrevPdf(j.dst); });
      const p = await this.pdf.convert(jobs);
      const okSet = new Set((p.results || []).filter((x) => x.ok).map((x) => x.src));
      r.files.forEach((f) => { if (okSet.has(f.path)) f.pdf = f.path.replace(/\.docx$/i, '.pdf'); });
      if (r.combined && okSet.has(r.combined.path)) r.combined.pdf = r.combined.path.replace(/\.docx$/i, '.pdf');
      if (!p.ok && p.detail) this.log('PDF ' + (data.proc.proc_no || data.proc.proc_id) + ' — ' + (p.error || '') + '\n' + p.detail);
      if (p.noWord) note = 'ไม่พบ Microsoft Word ในเครื่องนี้ จึงยังไม่ได้ทำ PDF — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้';
      else if (!p.ok) note = 'ได้ไฟล์ Word แล้ว แต่ทำ PDF ได้ ' + okSet.size + ' จาก ' + jobs.length + ' ไฟล์ — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้ (รายละเอียดอยู่ในไฟล์บันทึก ที่หน้าตั้งค่า)';
      else note = 'ได้ไฟล์ Word และ PDF แล้ว เก็บไว้ในเครื่องนี้';
    } else note = 'ไฟล์เป็น Word (.docx) เก็บไว้ในเครื่องนี้';

    const at = this.c.nowStamp(), by = 'app:' + ((this.c.state.user && this.c.state.user.username) || '');
    const url = (p) => pathToFileURL(p).href;
    const docs = {};
    r.files.forEach((f) => { docs[f.form_key] = { form_key: f.form_key, created_at: at, created_by: by, url: url(f.path), pdf_url: f.pdf ? url(f.pdf) : '', path: f.path, local: true }; });
    const all = this.store.get('docs_local', {}) || {};
    all[id] = Object.assign({}, all[id] || {}, docs);
    all[id]._folder = r.folder;
    this.store.set('docs_local', all);
    this.store.save();
    return {
      folderUrl: url(r.folder), folderId: '', style: r.style, docs, note, local: true,
      files: r.files.map((f) => ({ form_key: f.form_key, name: f.name, url: url(f.path), pdf_url: f.pdf ? url(f.pdf) : '', missing: f.missing })),
      combined: r.combined ? { name: r.combined.name, url: url(r.combined.path), pdf_url: r.combined.pdf ? url(r.combined.pdf) : '' } : null
    };
  }

  /** ส่งไฟล์ที่ออกในเครื่องขึ้นโฟลเดอร์ของงานใน Drive (คำสั่ง upload ของประตู) — PDF ถ้ามี ไม่งั้น Word */
  async upload(procId, keys) {
    const local = this.localDocs(procId);
    if (!local) throw new GatewayError('FAILED', 'ยังไม่มีเอกสารที่ออกในเครื่องของงานนี้');
    const list = [];
    keys.forEach((k) => {
      if (k === '_combined') {
        const dir = path.join(local._folder || '', 'รวมเล่ม');
        if (local._folder && fs.existsSync(dir)) fs.readdirSync(dir).filter((n) => /ชุดรวม\.(pdf|docx)$/i.test(n)).forEach((n) => list.push({ form_key: 'ALL', file: path.join(dir, n) }));
        return;
      }
      const d = local[k]; if (!d || !d.path) return;
      const pdfPath = d.path.replace(/\.docx$/i, '.pdf');
      list.push({ form_key: k, file: d.pdf_url && fs.existsSync(pdfPath) ? pdfPath : d.path });
    });
    const files = list.filter((x, i) => fs.existsSync(x.file) && !(x.form_key === 'ALL' && /\.docx$/i.test(x.file) && list.some((y) => y.form_key === 'ALL' && /\.pdf$/i.test(y.file))));
    if (!files.length) throw new GatewayError('FAILED', 'ไม่พบไฟล์ในเครื่อง (อาจถูกย้ายหรือลบ) — ออกเอกสารใหม่แล้วลองอีกครั้ง');
    let last = null;
    for (const f of files) {
      const b64 = fs.readFileSync(f.file).toString('base64');
      last = (await this.c._guard(() => this.c._gateway().call('upload', { proc_id: procId, form_key: f.form_key, file_name: path.basename(f.file), b64, template_rev: 'app' }))).data;
    }
    return { count: files.length, folderId: last && last.folder_id, folderUrl: last && last.folder_id ? 'https://drive.google.com/drive/folders/' + last.folder_id : '' };
  }
}

function keepPrevPdf(file) {
  const dir = path.dirname(file), prev = path.join(dir, 'ฉบับก่อนหน้า');
  fs.mkdirSync(prev, { recursive: true });
  const t = new Date(fs.statSync(file).mtime.getTime() + 7 * 3600e3).toISOString();
  const s = t.slice(0, 10) + ' ' + t.slice(11, 13) + t.slice(14, 16);
  let target = path.join(prev, path.basename(file, '.pdf') + ' (ฉบับ ' + s + ').pdf');
  for (let i = 2; fs.existsSync(target); i++) target = path.join(prev, path.basename(file, '.pdf') + ' (ฉบับ ' + s + ' ' + i + ').pdf');
  fs.renameSync(file, target);
}

module.exports = { Docs, NO_ACTION_MSG };
