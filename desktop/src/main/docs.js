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

const fileUrl = (p) => pathToFileURL(p).href;
const nz = (v) => !(v === null || v === undefined || String(v).trim() === '');
const ASSET_MAX_AGE = 6 * 3600e3;
const TEMPLATE_WAIT_MS = 15000; // รอตรวจแม่แบบใหม่ได้นานสุดเท่านี้ก่อนออกเอกสาร (เซิร์ฟเวอร์ตอบปกติไม่กี่วินาที)
const LATE = Symbol('late');
/** เวลาไทย เช่น 22/12/2569 14:56 */
function thStamp(ms) {
  if (!ms) return 'ไม่ทราบวันที่';
  const d = new Date(Number(ms) + 7 * 3600e3), z = (n) => String(n).padStart(2, '0');
  return d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + (d.getUTCFullYear() + 543) + ' ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes());
}
const NO_ACTION_MSG = 'ประตูยังไม่มีคำสั่งดึงแม่แบบเอกสาร (doc_assets) — ต้องเพิ่มฝั่ง Apps Script ก่อน จึงจะออกเอกสารในโปรแกรมได้';

class Docs {
  constructor(client, opt) {
    this.c = client;
    this.defaultRoot = (opt && opt.defaultRoot) || '';
    this.pdf = (opt && opt.pdf) || pdf;
    this.onJob = (opt && opt.onJob) || (() => {});
    this.jobs = new Map(); this.seq = 0;
    this.wordChain = Promise.resolve(); this.pdfChain = Promise.resolve(); this.refreshing = null;
    this.appVersion = (opt && opt.appVersion) || '';
    this.templateWait = (opt && opt.templateWait) || TEMPLATE_WAIT_MS;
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
    const cmte = (kind) => engine.committeeComplete(kind, data.committees || []);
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

  /** งานออกเอกสารที่ยังไม่จบ (ใช้กันติดตั้งอัปเดต/ออกจากระบบระหว่างทำ) */
  active() { return this.jobs.size; }
  /** รอให้งานเอกสารทุกงานจบ (ทั้ง Word และ PDF) — ใช้ในชุดทดสอบ */
  async idle() { while (this.jobs.size) await Promise.all([...this.jobs.values()].map((j) => j.doneP.catch(() => {}))); }

  _emit(job) {
    try {
      this.onJob({ id: job.id, procId: job.procId, which: job.which, title: job.title, phase: job.phase, note: job.note || '', error: job.error || '',
        forms: job.forms || [], docs: job.docs || {}, folderUrl: job.result ? job.result.folderUrl : '', files: job.result ? job.result.files : [], combined: job.result ? job.result.combined : null });
    } catch (e) { /* หน้าต่างปิดไปแล้ว */ }
  }

  /**
   * ออกเอกสาร: which = เลขขั้น 1–5 หรือ 'all' (ทุกแบบที่ข้อมูลครบ + ชุดรวม)
   * คืนผลทันทีที่ได้ไฟล์ Word แล้ว — PDF ทำต่อเบื้องหลัง แจ้งความคืบหน้าผ่าน onJob
   * กดซ้ำชุดเดิมระหว่างที่ยังทำอยู่ → ได้งานเดิม ไม่สร้างซ้ำ
   */
  generate(procId, which, realId) {
    const id = realId || procId, key = id + ':' + which;
    const ex = this.jobs.get(key);
    if (ex) return ex.wordP.then((r) => Object.assign({}, r, { again: true }));
    const bundle = this.store && this.store.getProc(id);
    const job = { id: ++this.seq, key, procId, realId: id, which, phase: 'working', store: this.store,
      title: bundle ? ((bundle.proc.proc_no ? 'เลขที่ ' + bundle.proc.proc_no + ' · ' : '') + (bundle.proc.subject || procId)) : procId };
    this.jobs.set(key, job);
    const wordP = this.wordChain.then(() => this._word(job));
    this.wordChain = wordP.catch(() => {});
    job.wordP = wordP.then((r) => {
      if (job.pdfJobs) { job.phase = 'word-ready'; job.note = 'ได้ไฟล์ Word แล้ว กำลังทำ PDF ต่อเบื้องหลัง'; }
      else { job.phase = 'done'; this.jobs.delete(key); }
      if (job.assetsNote) job.note = (job.note ? job.note + ' · ' : '') + job.assetsNote;
      r.note = job.note; r.pdfPending = !!job.pdfJobs; r.jobId = job.id;
      this._emit(job);
      return r;
    }, (e) => { job.phase = 'error'; job.error = e.message || String(e); this.jobs.delete(key); this._emit(job); throw e; });
    job.doneP = job.wordP.then(() => {
      if (!job.pdfJobs) return;
      const p = this.pdfChain.then(() => this._pdf(job));
      this.pdfChain = p.catch(() => {});
      return p;
    }).then(() => {}, () => {});
    // งานแรกแจ้ง "กำลังทำ" ให้หน้าจอขึ้นการ์ดทันที
    this._emit(job);
    return job.wordP;
  }

  /**
   * แม่แบบก่อนออกเอกสาร: ออนไลน์ → ถามเซิร์ฟเวอร์ก่อนทุกครั้ง (ส่ง rev ที่มี เซิร์ฟเวอร์ส่งเฉพาะไฟล์ที่เปลี่ยน)
   * ออฟไลน์หรือรอเกิน TEMPLATE_WAIT_MS → ใช้ของในเครื่อง (ดึงต่อเบื้องหลัง) และบอกบนการ์ดว่าใช้แม่แบบวันที่เท่าไร
   * คืน { assets, note }
   */
  async _assetsForJob() {
    const a = this.assets();
    const hasLocal = !!(a && a.templates.some((t) => t.b64));
    if (!hasLocal) return { assets: await this.ensureAssets(false), note: '' };
    if (this.c.isLocal && this.c.isLocal()) { // เครื่องเป็นตัวหลัก: ใช้แม่แบบในเครื่องทันที ตรวจของใหม่เบื้องหลัง (ไม่ให้งานรอเน็ต)
      if (!this.refreshing) this.refreshing = this.refreshAssets().catch(() => null).finally(() => { this.refreshing = null; });
      return { assets: a, note: '' };
    }
    const p = this.refreshing || (this.refreshing = this.refreshAssets().finally(() => { this.refreshing = null; }));
    let timer;
    const late = new Promise((res) => { timer = setTimeout(() => res(LATE), this.templateWait); });
    try {
      const r = await Promise.race([p, late]);
      if (r !== LATE) return { assets: r, note: '' };
      p.catch(() => {}); // ดึงต่อเบื้องหลัง ชุดถัดไปได้แม่แบบใหม่
      return { assets: a, note: 'เซิร์ฟเวอร์ตอบช้า จึงใช้แม่แบบในเครื่อง (ดึงไว้ ' + thStamp(a.at) + ')' };
    } catch (e) {
      if (e && e.code === 'NO_DOC_ACTION') throw e;
      return { assets: a, note: 'ตรวจแม่แบบใหม่ไม่ได้ (' + (e && e.offline ? 'ออฟไลน์' : 'ต่อเซิร์ฟเวอร์ไม่ได้') + ') จึงใช้แม่แบบในเครื่อง (ดึงไว้ ' + thStamp(a.at) + ')' };
    } finally { clearTimeout(timer); }
  }

  /** หลังอัปเดตโปรแกรม: ดึงแม่แบบใหม่ 1 รอบเบื้องหลัง (เรียกหลังดึงข้อมูลสำเร็จ) */
  afterSync() {
    if (!this.store || !this.appVersion || this.refreshing) return;
    if (this.store.get('doc_assets_app', '') === this.appVersion) return;
    const store = this.store;
    this.refreshing = this.refreshAssets()
      .then(() => { if (this.store === store) { store.set('doc_assets_app', this.appVersion); store.save(); } }, () => {})
      .finally(() => { this.refreshing = null; });
  }

  async _word(job) {
    const store = job.store;
    if (!store || store !== this.store) throw new GatewayError('FAILED', 'ออกจากระบบแล้ว — เข้าสู่ระบบแล้วลองใหม่');
    const bundle = store.getProc(job.realId);
    if (!bundle) throw new GatewayError('NOT_FOUND', 'ไม่พบงานรหัส ' + job.procId + ' ในเครื่อง');
    if (bundle.proc.status === 'void') throw new GatewayError('FAILED', 'งานนี้ถูกยกเลิกแล้ว');
    const root = this.root();
    if (!root) throw new GatewayError('NO_ROOT', 'ยังไม่ได้ตั้งโฟลเดอร์เก็บเอกสาร');
    const got = await this._assetsForJob();
    let assets = got.assets; job.assetsNote = got.note;
    const data = engine.makeData(bundle, store.get('ref', {}), assets);
    const steps = (store.get('meta', {}) || {}).steps || [];
    let forms;
    if (job.which === 'all') {
      forms = [];
      steps.forEach((s) => s.forms.forEach((f) => { if (!this.missing(data, [f]).length) forms.push(f); }));
      if (!forms.length) throw new GatewayError('FAILED', 'ยังไม่มีเอกสารที่ข้อมูลครบพอจะออกได้');
    } else {
      const s = steps.find((x) => Number(x.step) === Number(job.which));
      if (!s) throw new GatewayError('FAILED', 'ไม่รู้จักขั้นที่ ' + job.which);
      forms = s.forms;
      const miss = this.missing(data, forms);
      if (miss.length) throw new GatewayError('FAILED', 'ยังขาดข้อมูล: ' + miss.map((m) => m.label).join(', '));
    }
    job.forms = forms;
    const hasAll = (a) => forms.every((f) => a.templates.some((t) => t.form_key === f && t.b64));
    if (!hasAll(assets)) { try { assets = await this.refreshAssets(); } catch (e) { if (e.code === 'NO_DOC_ACTION') throw e; } }
    const templates = assets.templates.filter((t) => t.b64).map((t) => Object.assign({}, t, { buf: Buffer.from(t.b64, 'base64') }));
    const lack = forms.filter((f) => !templates.some((t) => t.form_key === f));
    if (lack.length) throw new GatewayError('FAILED', 'ยังไม่มีแม่แบบ ' + lack.join(', ') + ' ในเครื่อง — ต่อเน็ตแล้วลองใหม่');
    const env = assets.env || this.c.settings.env || '';
    const r = await engine.generate(data, templates, { root, env, forms, combined: job.which === 'all' });
    job.r = r; job.label = data.proc.proc_no || data.proc.proc_id;

    const at = this.c.nowStamp(), by = 'app:' + ((this.c.state.user && this.c.state.user.username) || '');
    const docs = {};
    r.files.forEach((f) => { docs[f.form_key] = { form_key: f.form_key, created_at: at, created_by: by, url: fileUrl(f.path), pdf_url: '', path: f.path, local: true }; });
    job.docs = docs;
    this._saveDocs(job, docs, r.folder);
    if (this.c.settings.pdf !== false) {
      job.pdfJobs = r.files.map((f) => ({ src: f.path, dst: f.path.replace(/\.docx$/i, '.pdf') }));
      if (r.combined) job.pdfJobs.push({ src: r.combined.path, dst: r.combined.path.replace(/\.docx$/i, '.pdf') });
    } else job.note = 'ไฟล์เป็น Word (.docx) เก็บไว้ในเครื่องนี้';
    job.result = this._result(job);
    return job.result;
  }

  async _pdf(job) {
    const r = job.r, jobs = job.pdfJobs;
    try {
      jobs.forEach((j) => { if (fs.existsSync(j.dst)) keepPrevPdf(j.dst); });
      const p = await this.pdf.convert(jobs);
      const okSet = new Set((p.results || []).filter((x) => x.ok).map((x) => x.src));
      r.files.forEach((f) => { if (okSet.has(f.path)) { f.pdf = f.path.replace(/\.docx$/i, '.pdf'); job.docs[f.form_key].pdf_url = fileUrl(f.pdf); } });
      if (r.combined && okSet.has(r.combined.path)) r.combined.pdf = r.combined.path.replace(/\.docx$/i, '.pdf');
      if (!p.ok && p.detail) this.log('PDF ' + job.label + ' — ' + (p.error || '') + '\n' + p.detail);
      if (p.noWord) job.note = 'ไม่พบ Microsoft Word ในเครื่องนี้ จึงยังไม่ได้ทำ PDF — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้';
      else if (!p.ok) job.note = 'ได้ไฟล์ Word แล้ว แต่ทำ PDF ได้ ' + okSet.size + ' จาก ' + jobs.length + ' ไฟล์ — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้ (รายละเอียดอยู่ในไฟล์บันทึก ที่หน้าตั้งค่า)';
      else job.note = 'ได้ไฟล์ Word และ PDF แล้ว เก็บไว้ในเครื่องนี้';
      this._saveDocs(job, job.docs, r.folder);
    } catch (e) {
      this.log('PDF ' + job.label + ' — ' + (e.stack || e.message || e));
      job.note = 'ได้ไฟล์ Word แล้ว แต่ทำ PDF ไม่สำเร็จ — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้ (รายละเอียดอยู่ในไฟล์บันทึก ที่หน้าตั้งค่า)';
    }
    if (job.assetsNote) job.note += ' · ' + job.assetsNote;
    job.result = this._result(job);
    job.phase = 'done';
    this.jobs.delete(job.key);
    this._emit(job);
  }

  /** บันทึกว่าออกเอกสารอะไรไว้ในเครื่อง — ถ้าออกจากระบบไปแล้วระหว่างทำ ไม่บันทึกลงฐานข้อมูลของคนอื่น */
  _saveDocs(job, docs, folder) {
    const store = job.store;
    if (!store || store !== this.store) return;
    const all = store.get('docs_local', {}) || {};
    all[job.realId] = Object.assign({}, all[job.realId] || {}, docs);
    all[job.realId]._folder = folder;
    store.set('docs_local', all);
    store.save();
  }

  _result(job) {
    const r = job.r;
    return {
      folderUrl: fileUrl(r.folder), folderId: '', style: r.style, docs: job.docs, note: job.note || '', local: true,
      files: r.files.map((f) => ({ form_key: f.form_key, name: f.name, url: fileUrl(f.path), pdf_url: f.pdf ? fileUrl(f.pdf) : '', missing: f.missing })),
      combined: r.combined ? { name: r.combined.name, url: fileUrl(r.combined.path), pdf_url: r.combined.pdf ? fileUrl(r.combined.pdf) : '' } : null
    };
  }

  /** ส่งไฟล์ที่ออกในเครื่องขึ้นโฟลเดอร์ของงานใน Drive (คำสั่ง upload ของประตู) — PDF ถ้ามี ไม่งั้น Word */
  upload(procId, keys) {
    // กดส่งซ้ำระหว่างที่ยังส่งอยู่ → ได้งานเดิม ไม่ส่งไฟล์ซ้ำ
    this.uploading = this.uploading || new Map();
    const k = procId + ':' + (keys || []).join(',');
    if (this.uploading.has(k)) return this.uploading.get(k);
    const p = this._upload(procId, keys).finally(() => this.uploading.delete(k));
    this.uploading.set(k, p);
    return p;
  }

  async _upload(procId, keys) {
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
