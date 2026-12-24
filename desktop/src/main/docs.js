'use strict';
/**
 * docs.js — D2c ออกเอกสารในเครื่อง
 * - แม่แบบ Word + ชื่อบุคลากรแบบแยกส่วน + ผู้ลงนาม ดึงจากประตูด้วยคำสั่ง doc_assets แล้วเก็บในเครื่อง (ใช้ได้ตอนออฟไลน์)
 * - เติมข้อมูลด้วยโค้ดชุดเดียวกับเว็บ (docgen/engine.js) เก็บไฟล์ใน <โฟลเดอร์เอกสาร>/ปีงบประมาณ …/…
 * - ทำ PDF ด้วย Word ในเครื่อง (ถ้ามี)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL, fileURLToPath } = require('url');
const engine = require('./docgen/engine');
const shopping = require('./docgen/shopping');
const pdf = require('./docgen/pdf');
const { GatewayError } = require('./gateway');
const { Activity } = require('./activity');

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
    this.all = new Set(); // ทุกชุดที่ยังทำไม่จบ รวมชุดที่ถูกแทนด้วยข้อมูลใหม่แล้วแต่ยังหยุดไม่ทัน
    this.act = (opt && opt.activity) || new Activity({});
    this.wordChain = Promise.resolve(); this.pdfChain = Promise.resolve(); this.refreshing = null;
    this.appVersion = (opt && opt.appVersion) || '';
    if (client.dataDir) try { fs.rmSync(path.join(client.dataDir, 'pdf-tmp'), { recursive: true, force: true }); } catch (e) { /* ค้างจากรอบก่อน ลบไม่ได้ก็ไม่เป็นไร */ }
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

  /**
   * เอกสารที่ทำไว้ในเครื่องของงานนี้ · โฟลเดอร์งานเปลี่ยนชื่อไปแล้ว (ออกเลขที่ หรือแก้ชื่องาน) → ชี้ลิงก์ไปที่โฟลเดอร์ปัจจุบันให้
   */
  localDocs(procId) {
    const d = ((this.store && this.store.get('docs_local', {})) || {})[procId];
    if (!d) return null;
    const dir = d._folder; if (!dir) return d;
    const out = { _folder: dir };
    Object.keys(d).forEach((k) => {
      const x = d[k]; if (k.charAt(0) === '_') return;
      if (!x || !x.path || path.dirname(path.dirname(x.path)) === dir) { out[k] = x; return; }
      const move = (p) => path.join(dir, path.basename(path.dirname(p)), path.basename(p));
      out[k] = Object.assign({}, x, { path: move(x.path), url: fileUrl(move(x.path)), pdf_url: x.pdf_url ? fileUrl(move(fileURLToPath(x.pdf_url))) : '' });
    });
    return out;
  }

  _data(bundle, assets, local) { return engine.makeData(bundle, this.store.get('ref', {}), assets, local); }
  /** ข้อมูลของใบรายการไปซื้อ (เอกสารภายใน ที่เดียวที่มียี่ห้อ) */
  _shopData(bundle, assets, local) {
    const ref = this.store.get('ref', {}) || {}, b = this.store.get('brand_all', null) || {};
    return shopping.content(this._data(bundle, assets, local), { projects: ref.projects || [], wishes: b.wishes || [] });
  }

  /** แบบไหนที่ข้อมูลตอนนี้ไม่ตรงกับฉบับที่ทำไว้: { F01: true/false } — ไม่มีชื่อแบบ = ไม่รู้ (ทำไว้ด้วยรุ่นก่อน 0.14 หรือทำบนเว็บ) */
  staleForms(procId) {
    const local = this.localDocs(procId), a = this.assets(), bundle = this.store && this.store.getProc(procId), keys = {}, out = {};
    if (!local || !a || !bundle) return out;
    Object.keys(local).forEach((f) => { if (local[f] && local[f].keys && local[f].sig) keys[f] = local[f].keys; });
    if (local.SHOP && local.SHOP.sig) try { out.SHOP = shopping.sig(this._shopData(bundle, a, local)) !== local.SHOP.sig; } catch (e) { /* เทียบไม่ได้ = ไม่รู้ */ }
    if (!Object.keys(keys).length) return out;
    try {
      const now = engine.signatures(this._data(bundle, a, local), keys);
      Object.keys(now).forEach((f) => { out[f] = now[f] !== local[f].sig; });
    } catch (e) { /* เทียบไม่ได้ = ไม่รู้ */ }
    return out;
  }

  /** งานออกเอกสารที่ยังไม่จบ (ใช้กันติดตั้งอัปเดต/ออกจากระบบระหว่างทำ) */
  active() { return this.all.size; }
  /** รอให้งานเอกสารทุกงานจบ (ทั้ง Word และ PDF) — ใช้ในชุดทดสอบ */
  async idle() { while (this.all.size) await Promise.all([...this.all].map((j) => j.doneP.catch(() => {}))); }

  _emit(job) {
    try {
      this.onJob({ id: job.id, procId: job.procId, which: job.which, title: job.title, phase: job.phase, note: job.note || '', error: job.error || '',
        forms: job.forms || [], docs: job.docs || {}, pdfDone: job.pdfDone || 0, pdfAll: job.pdfAll || 0, folderUrl: job.result ? job.result.folderUrl : '', files: job.result ? job.result.files : [], combined: job.result ? job.result.combined : null });
    } catch (e) { /* หน้าต่างปิดไปแล้ว */ }
  }

  /**
   * ออกเอกสาร: which = เลขขั้น 1–5 หรือ 'all' (ทุกแบบที่ข้อมูลครบ + ชุดรวม)
   * คืนผลทันทีที่ได้ไฟล์ Word แล้ว — PDF ทำต่อเบื้องหลัง แจ้งความคืบหน้าผ่าน onJob
   * กดซ้ำระหว่างที่ยังทำอยู่: ข้อมูลเหมือนเดิม → ได้งานเดิม ไม่สร้างซ้ำ · ข้อมูลเปลี่ยนแล้ว → ทำฉบับใหม่เสมอ และเลิกทำ PDF ของฉบับเก่า
   */
  generate(procId, which, realId) {
    const id = realId || procId, key = id + ':' + which;
    const bundle = this.store && this.store.getProc(id), sig = dataSig(bundle);
    const ex = this.jobs.get(key);
    if (ex && ex.sig === sig) return ex.wordP.then((r) => Object.assign({}, r, { again: true }));
    if (ex) ex.dropped = true;
    const job = { id: ++this.seq, run: Date.now().toString(36) + '-' + this.seq, key, sig, procId, realId: id, which, phase: 'working', store: this.store,
      title: bundle ? ((bundle.proc.proc_no ? 'เลขที่ ' + bundle.proc.proc_no + ' · ' : '') + (bundle.proc.subject || procId)) : procId };
    this.jobs.set(key, job); this.all.add(job);
    const over = () => { if (this.jobs.get(key) === job) this.jobs.delete(key); };
    const wordP = this.wordChain.then(() => this._word(job));
    this.wordChain = wordP.catch(() => {});
    job.wordP = wordP.then((r) => {
      if (job.pdfJobs) { job.phase = 'word-ready'; job.note = 'ได้ไฟล์ Word แล้ว กำลังทำ PDF ต่อเบื้องหลัง'; }
      else { job.phase = 'done'; over(); }
      if (job.assetsNote) job.note = (job.note ? job.note + ' · ' : '') + job.assetsNote;
      r.note = job.note; r.pdfPending = !!job.pdfJobs; r.jobId = job.id;
      if (!job.dropped) this._emit(job);
      return r;
    }, (e) => { job.phase = 'error'; job.error = e.message || String(e); over(); this._emit(job); throw e; });
    job.doneP = job.wordP.then(() => {
      if (!job.pdfJobs) return;
      const p = this.pdfChain.then(() => this._pdf(job));
      this.pdfChain = p.catch(() => {});
      return p;
    }).then(() => {}, () => {}).then(() => { over(); this.all.delete(job); });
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
    const steps = ((job.store && job.store.get('meta', {})) || {}).steps || [], st = steps.find((x) => Number(x.step) === Number(job.which));
    job.name = (job.which === 'shop' ? shopping.TITLE : job.which === 'all' ? 'รวมเล่มทั้งชุด' : 'เอกสาร' + (st ? st.name : 'ขั้น ' + job.which)) + ' “' + job.title + '”';
    return this.act.run('word', 'ทำ Word: ' + job.name, (a) => this._word2(job, a), { long: true, done: (r) => 'ได้ ' + (r.files.length + (r.combined ? 1 : 0)) + ' ไฟล์' + (job.renamed ? ' · ไฟล์เดิมเปิดค้างอยู่ จึงใช้ชื่อใหม่' : '') });
  }
  async _word2(job, a) {
    const store = job.store;
    if (!store || store !== this.store) throw new GatewayError('FAILED', 'ออกจากระบบแล้ว — เข้าสู่ระบบแล้วลองใหม่');
    const bundle = store.getProc(job.realId);
    if (!bundle) throw new GatewayError('NOT_FOUND', 'ไม่พบงานรหัส ' + job.procId + ' ในเครื่อง');
    if (bundle.proc.status === 'void') throw new GatewayError('FAILED', 'งานนี้ถูกยกเลิกแล้ว');
    const root = this.root();
    if (!root) throw new GatewayError('NO_ROOT', 'ยังไม่ได้ตั้งโฟลเดอร์เก็บเอกสาร');
    if (job.which === 'shop') return this._shop(job, bundle, root);
    a.step('ตรวจแม่แบบ');
    const got = await this._assetsForJob();
    let assets = got.assets; job.assetsNote = got.note;
    const before = this.localDocs(job.realId) || {}, data = this._data(bundle, assets, before);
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
    const r = await engine.generate(data, templates, { root, env, forms, combined: job.which === 'all', known: before._folder || '', onFile: (n, all) => a.step('ทำ Word ' + n + ' จาก ' + all + ' แบบ') });
    job.label = data.proc.proc_no || data.proc.proc_id;
    return this._filed(job, r, before);
  }

  /** ใบรายการไปซื้อ: ไม่ใช้แม่แบบ ไม่ปนกับ 12 แบบ เก็บในโฟลเดอร์ "ใช้ภายใน" ของงาน */
  async _shop(job, bundle, root) {
    let assets; try { assets = (await this._assetsForJob()).assets; } catch (e) { /* ยังไม่เคยดึงแม่แบบ: ทำได้ ขาดแค่ชื่อผู้ต้องการ */ } assets = assets || this.assets() || {};
    const before = this.localDocs(job.realId) || {}, c = this._shopData(bundle, assets, before);
    if (!c.items.length) throw new GatewayError('FAILED', 'ยังไม่มีรายการพัสดุ');
    const env = assets.env || this.c.settings.env || '', folder = engine.procFolder(root, bundle.proc, env, before._folder || '');
    const name = engine.prefix(bundle.proc, env) + ' ' + shopping.TITLE + '.docx';
    const file = engine.saveKeepPrev(path.join(folder, shopping.FOLDER), name, await shopping.build(c, this.c.nowStamp()));
    job.forms = [shopping.KEY]; job.label = bundle.proc.proc_no || bundle.proc.proc_id;
    return this._filed(job, { folder, style: '', combined: null, files: [{ form_key: shopping.KEY, name: path.basename(file), path: file, renamed: path.basename(file) !== name, missing: [], sig: shopping.sig(c) }] }, before);
  }

  /** ได้ไฟล์ Word แล้ว: เก็บฉบับก่อน จดว่าทำอะไรไว้ และเตรียมสำเนาไว้ทำ PDF */
  _filed(job, r, before) {
    // ฉบับก่อนของแบบเดียวกันที่ใช้ชื่ออื่น (ตอนยังเป็นร่าง หรือชื่อสำรองตอนไฟล์เปิดค้าง) และ PDF ของฉบับก่อน เก็บเข้า "ฉบับก่อนหน้า" ไม่ให้ปนกับฉบับใหม่
    r.files.forEach((f) => {
      const o = (this._sameFolder(before, r.folder) || {})[f.form_key], pdfs = [f.path.replace(/\.docx$/i, '.pdf'), path.join(path.dirname(f.path), baseName(f.name) + '.pdf')];
      if (o && o.path && o.path !== f.path) engine.keepPrev(o.path);
      if (o && o.pdf_url) pdfs.push(fileURLToPath(o.pdf_url));
      new Set(pdfs).forEach((p) => engine.keepPrev(p));
    });
    if (r.combined) engine.keepPrev(r.combined.path.replace(/\.docx$/i, '.pdf'));
    job.renamed = r.files.some((f) => f.renamed) || !!(r.combined && r.combined.renamed);
    job.r = r;

    const at = this.c.nowStamp(), by = 'app:' + ((this.c.state.user && this.c.state.user.username) || '');
    const docs = {};
    r.files.forEach((f) => { docs[f.form_key] = { form_key: f.form_key, created_at: at, created_by: by, url: fileUrl(f.path), pdf_url: '', path: f.path, local: true, run: job.run, keys: f.keys, sig: f.sig }; });
    job.docs = docs;
    this._saveDocs(job, docs, r.folder);
    if (this.c.settings.pdf !== false) {
      job.pdfJobs = r.files.map((f) => ({ src: f.path, dst: f.path.replace(/\.docx$/i, '.pdf') }));
      if (r.combined) job.pdfJobs.push({ src: r.combined.path, dst: r.combined.path.replace(/\.docx$/i, '.pdf') });
      job.pdfAll = job.pdfJobs.length;
      // สำเนาไว้ทำ PDF ตั้งแต่ตอนนี้: คนใช้เปิดไฟล์ Word ดูระหว่างนั้นได้ ไม่แย่งไฟล์กัน
      job.tmp = path.join(this.c.dataDir || require('os').tmpdir(), 'pdf-tmp', job.run); fs.mkdirSync(job.tmp, { recursive: true });
      job.pdfJobs.forEach((x, i) => { x.tmp = path.join(job.tmp, (i + 1) + '.docx'); x.out = path.join(job.tmp, (i + 1) + '.pdf'); fs.copyFileSync(x.src, x.tmp); });
    } else job.note = 'ไฟล์เป็น Word (.docx) เก็บไว้ในเครื่องนี้';
    job.result = this._result(job);
    return job.result;
  }

  /** แบบที่ยังเป็นฉบับของรอบนี้ (ไม่มีรอบใหม่กว่ามาแทน) — ผล PDF ของฉบับเก่าต้องไม่ทับลิงก์ของฉบับใหม่ */
  _live(job) {
    if (!job.store || job.store !== this.store) return () => true; // ออกจากระบบไปแล้ว: ทำไฟล์ให้จบ แต่ไม่บันทึกลงฐาน
    const cur = this.localDocs(job.realId) || {};
    return (k) => !!cur[k] && cur[k].run === job.run;
  }
  /**
   * ทำ PDF จากสำเนาในโฟลเดอร์ชั่วคราว แล้วค่อยวางในโฟลเดอร์งาน:
   * ระหว่างที่ Word กำลังแปลง ไฟล์ในโฟลเดอร์งานไม่ถูกล็อก ทำฉบับใหม่ทับได้ และเปิด PDF เก่าค้างไว้ก็ไม่ทำให้ทั้งชุดล้ม
   */
  async _pdf(job) {
    const r = job.r; let live = this._live(job);
    const over = () => { if (this.jobs.get(job.key) === job) this.jobs.delete(job.key); };
    const dir = job.tmp, clean = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* Word ยังไม่ปล่อยไฟล์ ลบตอนเปิดโปรแกรมรอบหน้า */ } };
    const drop = () => { clean(); job.phase = 'dropped'; job.note = ''; over(); this._emit(job); };
    const want = r.files.filter((f) => live(f.form_key)).concat(r.combined && !job.dropped ? [r.combined] : []).map((f) => Object.assign({ f }, job.pdfJobs.find((j) => j.src === f.path)));
    if (!want.length) return drop();
    const act = this.act.start('pdf', 'ทำ PDF: ' + job.name, { long: true, detail: 'กำลังเปิด Microsoft Word' });
    let poll = null;
    try {
      const jobs = want.map((x) => ({ src: x.tmp, dst: x.out }));
      job.pdfAll = jobs.length; job.pdfDone = 0;
      poll = setInterval(() => { // Word ทำทีละไฟล์: นับไฟล์ที่ออกมาแล้วเพื่อบอกความคืบหน้า
        const n = want.filter((x) => { try { return fs.statSync(x.out).size > 0; } catch (e) { return false; } }).length;
        if (n && n !== job.pdfDone) { job.pdfDone = n; act.step('ได้ PDF ' + n + ' จาก ' + jobs.length + ' ไฟล์'); if (!job.dropped) this._emit(job); }
      }, 700);
      if (poll.unref) poll.unref();
      const p = await this.pdf.convert(jobs);
      clearInterval(poll); poll = null;
      const okSet = new Set((p.results || []).filter((x) => x.ok).map((x) => x.src));
      live = this._live(job);
      let made = 0, kept = 0, moved = false;
      want.forEach((x) => {
        const isAll = x.f === r.combined;
        if (isAll ? job.dropped : !live(x.f.form_key)) return; // มีฉบับใหม่กว่าแล้ว
        kept++;
        if (!okSet.has(x.tmp) || !fs.existsSync(x.out)) return;
        const base = path.join(path.dirname(x.src), baseName(path.basename(x.src)) + '.pdf'), dst = engine.freeName(base);
        fs.copyFileSync(x.out, dst + '.tmp'); fs.renameSync(dst + '.tmp', dst);
        x.f.pdf = dst; made++; if (dst !== base) moved = true;
        if (!isAll) job.docs[x.f.form_key].pdf_url = fileUrl(dst);
      });
      if (!kept) { act.drop('ข้อมูลเปลี่ยนแล้ว ใช้ฉบับใหม่แทน'); return drop(); }
      if (!p.ok && p.detail) this.log('PDF ' + job.label + ' — ' + (p.error || '') + '\n' + p.detail);
      if (p.noWord) { job.note = 'ไม่พบ Microsoft Word ในเครื่องนี้ จึงยังไม่ได้ทำ PDF — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้'; act.warn('ไม่พบ Microsoft Word ในเครื่องนี้'); }
      else if (made < kept) { job.note = 'ได้ไฟล์ Word แล้ว แต่ทำ PDF ได้ ' + made + ' จาก ' + kept + ' ไฟล์ — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้ (รายละเอียดอยู่ในไฟล์บันทึก ที่หน้าตั้งค่า)'; act.bad('ได้ ' + made + ' จาก ' + kept + ' ไฟล์ ' + (p.error || '')); }
      else { job.note = 'ได้ไฟล์ Word และ PDF แล้ว เก็บไว้ในเครื่องนี้' + (moved || job.renamed ? ' · ไฟล์เดิมเปิดค้างอยู่ จึงบันทึกฉบับใหม่เป็นอีกชื่อหนึ่ง' : ''); act.ok('ได้ ' + made + ' ไฟล์' + (moved ? ' · PDF เดิมเปิดค้างอยู่ จึงใช้ชื่อใหม่' : '')); }
      this._savePdf(job);
    } catch (e) {
      this.log('PDF ' + job.label + ' — ' + (e.stack || e.message || e));
      job.note = 'ได้ไฟล์ Word แล้ว แต่ทำ PDF ไม่สำเร็จ — เปิดไฟล์ Word แล้วบันทึกเป็น PDF เองได้ (รายละเอียดอยู่ในไฟล์บันทึก ที่หน้าตั้งค่า)';
      act.bad(String((e && e.message) || e));
    } finally {
      if (poll) clearInterval(poll);
      clean();
    }
    if (job.assetsNote) job.note += ' · ' + job.assetsNote;
    Object.keys(job.docs).forEach((k) => { if (!live(k)) delete job.docs[k]; }); // แจ้งหน้าจอเฉพาะฉบับที่ยังใช้
    job.result = this._result(job);
    job.phase = 'done';
    over();
    this._emit(job);
  }

  /** บันทึกว่าออกเอกสารอะไรไว้ในเครื่อง — ถ้าออกจากระบบไปแล้วระหว่างทำ ไม่บันทึกลงฐานข้อมูลของคนอื่น */
  _saveDocs(job, docs, folder) {
    const store = job.store;
    if (!store || store !== this.store) return;
    const all = store.get('docs_local', {}) || {};
    all[job.realId] = Object.assign({}, this._sameFolder(this.localDocs(job.realId), folder) || {}, docs);
    all[job.realId]._folder = folder;
    store.set('docs_local', all);
    store.save();
  }
  /** PDF เสร็จ: เติมลิงก์เฉพาะแบบที่ยังเป็นฉบับของรอบนี้ */
  _savePdf(job) {
    const store = job.store;
    if (!store || store !== this.store) return;
    const all = store.get('docs_local', {}) || {}, cur = all[job.realId]; if (!cur) return;
    Object.keys(job.docs).forEach((k) => { if (cur[k] && cur[k].run === job.run) cur[k].pdf_url = job.docs[k].pdf_url; });
    store.set('docs_local', all);
    store.save();
  }
  /** โฟลเดอร์งานเพิ่งเปลี่ยนชื่อ: ย้ายที่อยู่ของเอกสารแบบอื่นตามไปด้วย */
  _sameFolder(d, folder) {
    if (!d || !d._folder || d._folder === folder) return d;
    const all = Object.assign({}, d, { _folder: folder }), mv = (p) => path.join(folder, path.basename(path.dirname(p)), path.basename(p));
    Object.keys(all).forEach((k) => { const x = all[k]; if (k.charAt(0) === '_' || !x || !x.path) return; all[k] = Object.assign({}, x, { path: mv(x.path), url: fileUrl(mv(x.path)), pdf_url: x.pdf_url ? fileUrl(mv(fileURLToPath(x.pdf_url))) : '' }); });
    return all;
  }

  /** โฟลเดอร์ของงานนี้ (ยังไม่มีก็สร้างให้) — ใช้กับปุ่ม "เปิดโฟลเดอร์งาน" */
  jobFolder(procId) {
    const store = this.store, b = store && store.getProc(procId);
    if (!b) throw new GatewayError('NOT_FOUND', 'ไม่พบงานนี้ในเครื่อง');
    const root = this.root(); if (!root) throw new GatewayError('NO_ROOT', 'ยังไม่ได้ตั้งโฟลเดอร์เก็บเอกสาร');
    const cur = this.localDocs(procId), a = this.assets(), env = (a && a.env) || this.c.settings.env || '';
    let dir;
    try { dir = engine.procFolder(root, b.proc, env, cur ? cur._folder : ''); }
    catch (e) { throw new GatewayError('FOLDER', 'เปิดโฟลเดอร์เก็บเอกสารไม่ได้ (' + root + ') ตรวจว่าไดรฟ์ยังต่ออยู่ หรือเปลี่ยนที่เก็บได้ที่ ตั้งค่า'); }
    if (!cur || cur._folder !== dir) { const all = store.get('docs_local', {}) || {}; all[procId] = Object.assign({}, this._sameFolder(cur, dir) || {}, { _folder: dir }); store.set('docs_local', all); store.save(); }
    return dir;
  }

  /**
   * รายการไฟล์ทุกงานในโฟลเดอร์เอกสาร (หน้า "เอกสาร") — อ่านจากโฟลเดอร์จริง จึงเห็นไฟล์ที่คนวางเพิ่มเองด้วย
   * ไม่เอา "ฉบับก่อนหน้า" ไฟล์ชั่วคราวของ Word และไฟล์ของระบบ · Word กับ PDF ของฉบับเดียวกันเป็นรายการเดียว
   * ส่งเฉพาะชื่อไฟล์ หน้าจอประกอบที่อยู่เอง (ชื่อไทยใน URL ยาวเกือบสิบเท่า หลายร้อยงานจะกินหน่วยความจำ)
   * คืน { root, folders: [{ proc_id, name, fy, url, files: [{ name, form, step, doc, pdf, ext, at }] }] }
   */
  async index() {
    const root = this.root(), out = [], P = fs.promises, ls = (d) => P.readdir(d, { withFileTypes: true }).catch(() => []);
    if (!root) return { root: '', folders: [] };
    const saved = (this.store && this.store.get('docs_local', {})) || {};
    const one = async (dir, name, fy) => {
      let id = ''; try { id = JSON.parse(await P.readFile(path.join(dir, '.proc.json'), 'utf8')).proc_id || ''; } catch (e) { /* โฟลเดอร์ที่คนสร้างเอง */ }
      const by = new Map(), cur = new Set(Object.values(saved[id] || {}).map((x) => x && x.path && path.basename(x.path)).filter(Boolean));
      const walk = async (d, step, depth) => {
        for (const e of await ls(d)) {
          if (e.name.startsWith('.') || e.name.startsWith('~$') || /\.tmp$|^(thumbs\.db|desktop\.ini)$/i.test(e.name) || e.name === engine.PREV_FOLDER) continue;
          const f = path.join(d, e.name);
          if (e.isDirectory()) { if (depth < 3) await walk(f, step ? step + ' › ' + e.name : e.name, depth + 1); continue; }
          if (!e.isFile()) continue;
          let at = 0; try { at = Math.round((await P.stat(f)).mtimeMs); } catch (x) { continue; }
          const ext = path.extname(e.name).slice(1).toLowerCase(), base = baseName(e.name), k = d + '|' + base, form = (base.match(/(?:^| )(F\d\d)(?= |$)/) || [])[1] || (/ชุดรวม/.test(base) ? 'ALL' : '');
          const w = ext === 'docx' || ext === 'pdf', old = w && by.get(k);
          if (old) { if (ext === 'pdf') old.pdf = e.name; else { old.doc = e.name; old.name = base; } old.at = Math.max(old.at, at); old.ext = 'docx'; continue; }
          const it = { name: w ? base : e.name, form, step, ext, doc: ext === 'pdf' ? '' : e.name, pdf: ext === 'pdf' ? e.name : '', at, cur: cur.has(e.name) };
          if (w) by.set(k, it); else by.set(f, it);
        }
      };
      await walk(dir, '', 0);
      // แบบเดียวกันมีหลายไฟล์ (ชื่อตอนเป็นร่าง หรือชื่อสำรอง): แสดงฉบับที่ระบบใช้อยู่ ไม่มีก็ฉบับล่าสุด
      const best = {}; by.forEach((x) => { if (!x.form) return; const b = best[x.form]; if (!b || (x.cur && !b.cur) || (x.cur === b.cur && x.at > b.at)) best[x.form] = x; });
      const files = Array.from(by.values()).filter((x) => !x.form || best[x.form] === x).sort((a, b) => (a.step + a.name).localeCompare(b.step + b.name, 'th'));
      files.forEach((x) => { delete x.cur; });
      out.push({ proc_id: id, name, fy, url: fileUrl(dir), files });
    };
    for (const y of await ls(root)) {
      if (!y.isDirectory() || !/^ปีงบประมาณ/.test(y.name)) continue;
      const jobs = (await ls(path.join(root, y.name))).filter((e) => e.isDirectory());
      for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map((e) => one(path.join(root, y.name, e.name), e.name, y.name.replace(/^ปีงบประมาณ\s*/, ''))));
    }
    return { root, folders: out };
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
      const d = local[k]; if (!d || !d.path || k === shopping.KEY) return; // ใบรายการไปซื้อเป็นเอกสารภายใน ไม่ส่งออกจากเครื่อง
      const pdfPath = d.pdf_url ? fileURLToPath(d.pdf_url) : '';
      list.push({ form_key: k, file: pdfPath && fs.existsSync(pdfPath) ? pdfPath : d.path });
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

const baseName = (n) => n.replace(/\.(docx|pdf)$/i, '');
/** ลายนิ้วมือของข้อมูลทั้งงาน (ไม่นับเวลาบันทึก) */
function dataSig(b) {
  if (!b) return '';
  const { rev, updated_at, updated_by, ...proc } = b.proc || {};
  return crypto.createHash('sha1').update(JSON.stringify([proc, b.items, b.specs, b.committees, b.quotes])).digest('hex');
}

module.exports = { Docs, NO_ACTION_MSG };
