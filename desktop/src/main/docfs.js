'use strict';
/**
 * docfs.js — หน้า "เอกสาร" แบบ File Explorer: อ่านโฟลเดอร์จริงทีละโฟลเดอร์ตอนเปิด (ไม่อ่านล่วงหน้าทั้งหมด ประหยัดแรม)
 * เดินได้เฉพาะในโฟลเดอร์เอกสารของโปรแกรม · อ่านอย่างเดียว ไม่มีลบ ย้าย เปลี่ยนชื่อ
 * ที่อยู่ที่ส่งไปมากับหน้าจอเป็นแบบสัมพัทธ์จากโฟลเดอร์เอกสาร คั่นด้วย / ('' = โฟลเดอร์บนสุด)
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fileURLToPath } = require('url');
const { GatewayError } = require('./gateway');
const engine = require('./docgen/engine');

const P = fs.promises;
const HIDE = (n) => n.startsWith('.') || n.startsWith('~$') || /\.tmp$|^(thumbs\.db|desktop\.ini)$/i.test(n);
const MAX_HITS = 300, INDEX_MS = 20000;
const err = (code, m) => new GatewayError(code, m);
const ls = (d) => P.readdir(d, { withFileTypes: true }).catch(() => []);
const formOf = (n) => (n.match(/(?:^| )(F\d\d)(?= |\.|$)/) || [])[1] || (/ชุดรวม/.test(n) ? 'ALL' : '');
/** ทำทีละหลายตัวแต่ไม่พร้อมกันทั้งหมด (หลายร้อยโฟลเดอร์บนฮาร์ดดิสก์ช้า) */
async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } })); }

/** คัดลอกไฟล์ลงคลิปบอร์ดของ Windows (วางใน File Explorer หรือแนบอีเมลได้) — รายชื่อส่งทางตัวแปร กันปัญหาชื่อไทยและอักขระพิเศษ */
function clipFiles(files) {
  if (process.platform !== 'win32') return Promise.reject(err('NOT_WIN', 'คัดลอกไฟล์ได้เฉพาะบน Windows'));
  const ps = "$ErrorActionPreference='Stop'; $p = $env:PROCURE_CLIP -split '\\|'; Set-Clipboard -LiteralPath $p";
  return new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { env: Object.assign({}, process.env, { PROCURE_CLIP: files.join('|') }), timeout: 20000, windowsHide: true }, (e) => (e ? no(err('CLIP', 'คัดลอกไฟล์ไม่สำเร็จ ลองเปิดใน File Explorer แล้วคัดลอกจากที่นั่น')) : ok())));
}

/** พิมพ์ด้วยโปรแกรมที่ Windows ตั้งไว้สำหรับไฟล์ชนิดนั้น (เหมือนคลิกขวา > พิมพ์ ใน File Explorer) */
function printFiles(files) {
  if (process.platform !== 'win32') return Promise.reject(err('NOT_WIN', 'พิมพ์ได้เฉพาะบน Windows'));
  const ps = "$ErrorActionPreference='Stop'; foreach ($f in ($env:PROCURE_CLIP -split '\\|')) { Start-Process -FilePath $f -Verb Print -WindowStyle Minimized; Start-Sleep -Milliseconds 800 }";
  return new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { env: Object.assign({}, process.env, { PROCURE_CLIP: files.join('|') }), timeout: 60000, windowsHide: true }, (e) => (e ? no(err('PRINT', 'พิมพ์จากโปรแกรมไม่ได้')) : ok())));
}

class DocFs {
  /** opt: { open(p)→'' หรือข้อความผิดพลาด, reveal(p), clip(files)→Promise, openable: RegExp } */
  constructor(client, opt) { this.c = client; this.o = Object.assign({ clip: clipFiles, print: printFiles }, opt); this.ix = null; }

  root() { const r = this.c.docs.root(); if (!r) throw err('NO_ROOT', 'ยังไม่ได้กำหนดโฟลเดอร์จัดเก็บเอกสาร'); return path.resolve(r); }
  /** ที่อยู่ในโฟลเดอร์เอกสารเท่านั้น (รวมทางลัดที่ชี้ออกนอกโฟลเดอร์) */
  async abs(rel) {
    const root = this.root(), p = path.resolve(root, ...String(rel || '').split('/').filter(Boolean));
    if (!this.inside(root, p)) throw err('OUTSIDE', 'ที่อยู่นี้อยู่นอกโฟลเดอร์เอกสารของโปรแกรม');
    let real, rr; try { real = await P.realpath(p); rr = await P.realpath(root); } catch (e) { throw err('NOT_FOUND', 'ไม่พบโฟลเดอร์หรือไฟล์นี้ อาจถูกย้าย ลบ หรือเปลี่ยนชื่อ'); }
    if (!this.inside(rr, real)) throw err('OUTSIDE', 'ที่อยู่นี้อยู่นอกโฟลเดอร์เอกสารของโปรแกรม');
    return p;
  }
  inside(root, p) { const a = root.toLowerCase(), b = p.toLowerCase(); return a === b || b.startsWith(a.endsWith(path.sep) ? a : a + path.sep); }
  rel(p) { return path.relative(this.root(), p).split(path.sep).filter(Boolean).join('/'); }

  call(op, a) {
    a = a || {};
    const fn = { list: () => this.list(a.rel), go: () => this.go(a.text, a.from), search: () => this.search(a), recent: () => this.recent(Math.min(20, Number(a.n) || 6)), open: () => this.open(a.rel), reveal: () => this.reveal(a.rel), copy: () => this.copy(a.rels || []), export: () => this.export(a.rels), print: () => this.print(a.rels), pdf: () => this.pdf(a.rel), dirty: () => { this.ix = null; return true; } }[op];
    if (!fn) throw err('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + op);
    return fn();
  }

  async jobId(dir) { try { return String(JSON.parse(await P.readFile(path.join(dir, '.proc.json'), 'utf8')).proc_id || ''); } catch (e) { return ''; } }

  /** รายการในโฟลเดอร์เดียว: [{ n ชื่อ, d เป็นโฟลเดอร์, r ที่อยู่, t เวลาแก้, s ขนาด, id งาน, c จำนวนข้างใน }] */
  async list(rel) {
    const root = this.root();
    if (!String(rel || '')) await P.mkdir(root, { recursive: true }).catch(() => {});
    const dir = await this.abs(rel), out = [];
    let names; try { names = await P.readdir(dir, { withFileTypes: true }); } catch (e) { throw err('READ', e.code === 'ENOTDIR' ? 'ที่อยู่นี้เป็นไฟล์ ไม่ใช่โฟลเดอร์' : 'เปิดโฟลเดอร์นี้ไม่ได้ ตรวจว่าไดรฟ์ยังเชื่อมต่ออยู่'); }
    const base = this.rel(dir), at = (n) => (base ? base + '/' : '') + n;
    await pool(names.filter((e) => !HIDE(e.name)), 16, async (e) => {
      const f = path.join(dir, e.name); let st; try { st = await P.stat(f); } catch (x) { return; }
      if (!st.isDirectory()) { if (st.isFile()) out.push({ n: e.name, d: 0, r: at(e.name), t: Math.round(st.mtimeMs), s: st.size }); return; }
      const o = { n: e.name, d: 1, r: at(e.name), t: Math.round(st.mtimeMs) }, sub = await ls(f);
      o.c = sub.filter((x) => !HIDE(x.name)).length;
      if (sub.some((x) => x.name === '.proc.json')) {
        o.id = await this.jobId(f);
        // เวลาของโฟลเดอร์งาน = ครั้งล่าสุดที่มีไฟล์เข้าออกในโฟลเดอร์ย่อย (Windows ไม่เปลี่ยนเวลาของโฟลเดอร์ชั้นนอกให้)
        for (const x of sub) if (x.isDirectory()) { try { o.t = Math.max(o.t, Math.round((await P.stat(path.join(f, x.name))).mtimeMs)); } catch (y) { /* ถูกลบระหว่างอ่าน */ } }
      }
      out.push(o);
    });
    let job = '', jr = ''; for (let p = dir; this.inside(root, p) && p !== root; p = path.dirname(p)) { job = await this.jobId(p); if (job) { jr = this.rel(p); break; } }
    return { root, rel: base, path: dir, job, jobRel: jr, items: out };
  }

  /**
   * ช่องที่อยู่: พิมพ์หรือวางที่อยู่เต็ม ชื่อโฟลเดอร์ในที่ที่เปิดอยู่ หรือเลขที่งาน (20/2570)
   * คืน { rel } ให้หน้าจอเปิด · { rel, file } เปิดโฟลเดอร์แล้วเลือกไฟล์นั้น · { outside } เปิดใน File Explorer ของ Windows แล้ว
   */
  async go(text, from) {
    let t = String(text || '').trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
    const root = this.root();
    if (!t || t === 'เอกสารทั้งหมด') return { rel: '' };
    if (/^file:\/\//i.test(t)) { try { t = fileURLToPath(t); } catch (e) { throw err('BAD_PATH', 'รูปแบบที่อยู่ไม่ถูกต้อง'); } }
    const no = t.match(/^(?:เลขที่\s*)?(\d{1,4})\s*\/\s*(\d{4})$/);
    if (no) {
      const j = this.jobs().find((x) => String(x.proc_no) === String(Number(no[1])) && String(x.fiscal_year) === no[2]);
      const f = j && (await this.index()).find((x) => x.id === j.proc_id);
      if (f) return { rel: f.r };
      throw err('NOT_FOUND', j ? 'งานเลขที่ ' + Number(no[1]) + '/' + no[2] + ' ยังไม่มีเอกสาร' : 'ไม่พบงานเลขที่ ' + Number(no[1]) + '/' + no[2]);
    }
    const win = /^([A-Za-z]:|\\\\)/.test(t), full = win || path.isAbsolute(t);
    const parts = t.replace(/^เอกสารทั้งหมด\s*[>›/\\]\s*/, '').split(/\s*[>›]\s*|[/\\]+/).filter(Boolean);
    const tries = full ? [path.resolve(t)] : [path.resolve(root, ...String(from || '').split('/').filter(Boolean), ...parts), path.resolve(root, ...parts)];
    for (const p of tries) {
      let st; try { st = await Promise.race([P.stat(p), new Promise((_r, x) => setTimeout(() => x(new Error('ช้า')), 5000).unref())]); } catch (e) { continue; }
      if (this.inside(root, p)) return st.isDirectory() ? { rel: this.rel(p) } : { rel: this.rel(path.dirname(p)), file: path.basename(p) };
      if (!full) continue; // พิมพ์ .. ถอยออกนอกโฟลเดอร์เอกสาร
      if (st.isDirectory()) { const e = await this.o.open(p); if (e) throw err('OPEN', 'เปิดโฟลเดอร์นี้ไม่ได้'); } else this.o.reveal(p);
      return { outside: p };
    }
    throw err('NOT_FOUND', 'ไม่พบที่อยู่นี้ ตรวจการสะกดแล้วลองอีกครั้ง');
  }

  jobs() { return this.c.store ? this.c.proc.list('', {}).rows : []; }

  /** ไฟล์ทุกงาน (ใช้เฉพาะตอนค้นหา เก็บไว้ชั่วครู่ระหว่างพิมพ์ แล้วทิ้ง) */
  async index() {
    clearTimeout(this.ixT); this.ixT = setTimeout(() => { this.ix = null; }, 3 * INDEX_MS); if (this.ixT.unref) this.ixT.unref();
    if (this.ix && Date.now() - this.ix.at < INDEX_MS) return this.ix.p;
    const root = this.root();
    const walk = async (dir, r, id, files, depth) => {
      for (const e of await ls(dir)) {
        if (HIDE(e.name) || e.name === engine.PREV_FOLDER) continue;
        const f = path.join(dir, e.name), q = r + '/' + e.name;
        if (e.isDirectory()) { if (depth < 5) await walk(f, q, id, files, depth + 1); continue; }
        if (e.isFile()) files.push(q);
      }
    };
    const run = (async () => {
      const out = [], jobs = [];
      for (const y of await ls(root)) {
        if (HIDE(y.name)) continue;
        if (!y.isDirectory()) { out.push({ id: '', r: '', files: [y.name] }); continue; }
        for (const e of await ls(path.join(root, y.name))) { if (HIDE(e.name)) continue; if (e.isDirectory()) jobs.push([path.join(root, y.name, e.name), y.name + '/' + e.name]); else out.push({ id: '', r: y.name, files: [y.name + '/' + e.name] }); }
      }
      await pool(jobs, 8, async ([dir, r]) => { const o = { id: await this.jobId(dir), r, dir: 1, files: [] }; await walk(dir, r, o.id, o.files, 0); out.push(o); });
      return out;
    })();
    this.ix = { at: Date.now(), p: run }; run.catch(() => { this.ix = null; });
    return run;
  }

  /**
   * ค้นหาในโฟลเดอร์ที่เปิดอยู่: เลขที่ ชื่องาน ร้าน พัสดุ โครงการ (จากข้อมูลงาน) และชื่อไฟล์หรือโฟลเดอร์
   * form: '' ทุกชนิด · F01… · ALL รวมเล่ม · other ไฟล์ที่วางเพิ่มเอง
   */
  async search({ q, rel, form }) {
    const w = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean), at = String(rel || ''), under = (r) => !at || r === at || r.startsWith(at + '/');
    const hay = {}, jobs = this.jobs(), have = {}, out = []; let more = 0;
    jobs.forEach((j) => { hay[j.proc_id] = [j.subject, j.proc_no ? j.proc_no + '/' + j.fiscal_year : '', j.vendor, j.items_text, j.project_name, j.activity_name, j.proc_id].join(' ').toLowerCase(); });
    const put = (o) => { if (out.length < MAX_HITS) out.push(o); else more++; };
    for (const f of await this.index()) {
      if (f.id) have[f.id] = 1;
      const h = (hay[f.id] || '') + ' ' + f.r.toLowerCase(), inJob = w.every((x) => h.includes(x));
      if (f.dir && !form && inJob && w.length && under(f.r) && f.r !== at) put({ n: path.basename(f.r), d: 1, r: f.r, id: f.id });
      for (const r of f.files) {
        if (!under(r)) continue; const n = r.slice(r.lastIndexOf('/') + 1), k = formOf(n), m = r.slice(f.r.length).toLowerCase();
        if (form && (form === 'other' ? k : k !== form)) continue;
        if (!w.every((x) => m.includes(x) || h.includes(x)) || (w.length && inJob && !form && at !== f.r && !w.some((x) => m.includes(x) && !h.includes(x)))) continue; // ตรงทั้งงาน: แสดงโฟลเดอร์งานพอ
        put({ n, d: 0, r, id: f.id });
      }
    }
    // งานที่ยังไม่มีเอกสาร: บอกให้รู้ว่ามีงานนี้ และพาไปที่งานได้
    if (w.length && !form) jobs.forEach((j) => { if (have[j.proc_id] || j.status === 'void' || !w.every((x) => hay[j.proc_id].includes(x)) || (at && at !== 'ปีงบประมาณ ' + j.fiscal_year)) return; put({ n: String(j.subject || '').replace(/^⏳ /, '') || 'งานที่ยังไม่มีชื่อ', none: 1, id: j.proc_id }); });
    const root = this.root();
    await pool(out.filter((o) => o.r), 16, async (o) => { try { const st = await P.stat(path.join(root, ...o.r.split('/'))); o.t = Math.round(st.mtimeMs); if (!o.d) o.s = st.size; } catch (e) { o.gone = 1; } });
    return { items: out.filter((o) => !o.gone), more };
  }

  /** ไฟล์ที่จัดทำหรือแก้ไขล่าสุด (หน้าทางลัด): ดูเฉพาะงานที่เพิ่งแก้และโฟลเดอร์ที่เพิ่งเปลี่ยน ไม่อ่านเวลาของทุกไฟล์ */
  async recent(n) {
    const root = this.root(), st = (r) => P.stat(path.join(root, ...r.split('/'))).then((s) => s.mtimeMs, () => 0), dirs = (await this.index()).filter((f) => f.dir), hot = {};
    this.jobs().slice().sort((a, b) => (String(a.updated_at) < String(b.updated_at) ? 1 : -1)).slice(0, 12).forEach((j) => { hot[j.proc_id] = 1; });
    await pool(dirs, 16, async (f) => { f.at = await st(f.r); });
    const pick = dirs.filter((f) => hot[f.id]).concat(dirs.filter((f) => !hot[f.id]).sort((a, b) => b.at - a.at).slice(0, 8)), out = [];
    pick.forEach((f) => f.files.forEach((r) => out.push({ n: r.slice(r.lastIndexOf('/') + 1), r, id: f.id })));
    await pool(out, 16, async (o) => { o.t = Math.round(await st(o.r)); });
    return out.filter((o) => o.t).sort((a, b) => b.t - a.t).slice(0, n);
  }

  async open(rel) {
    const p = await this.abs(rel), st = await P.stat(p);
    if (!st.isDirectory() && !this.o.openable.test(p)) { this.o.reveal(p); return { revealed: true }; }
    const e = await this.o.open(p);
    if (e) throw err('OPEN', 'เปิดไม่ได้ เครื่องนี้ไม่มีโปรแกรมสำหรับเปิดไฟล์ชนิดนี้ หรือไฟล์ถูกใช้งานอยู่');
    return { opened: true };
  }
  async reveal(rel) {
    const p = await this.abs(rel), st = await P.stat(p);
    if (st.isDirectory()) { const e = await this.o.open(p); if (e) throw err('OPEN', 'เปิดโฟลเดอร์นี้ไม่ได้'); } else this.o.reveal(p);
    return true;
  }
  async copy(rels) {
    const files = []; for (const r of rels.slice(0, 100)) files.push(await this.abs(r));
    if (!files.length) throw err('NOTHING', 'ยังไม่ได้เลือกไฟล์');
    await this.o.clip(files); return files.length;
  }
  /** ส่งออก: คัดลอกไฟล์หรือโฟลเดอร์ไปไว้ในที่ที่เลือก ชื่อซ้ำเติมเลขต่อท้าย · คืน 0 ถ้ากดยกเลิก */
  async export(rels) {
    const src = []; for (const r of (rels || []).slice(0, 200)) src.push(await this.abs(r)); if (!src.length) throw err('NOTHING', 'ยังไม่ได้เลือกไฟล์');
    const to = await this.o.pickDir('เลือกที่เก็บ'); if (!to) return 0;
    let first = '';
    for (const f of src) {
      const x = path.extname(f), b = path.basename(f, x); let t = path.join(to, path.basename(f)); for (let i = 2; fs.existsSync(t); i++) t = path.join(to, b + ' (' + i + ')' + x);
      if ((t + path.sep).startsWith(f + path.sep)) throw err('SAME', 'เลือกที่เก็บที่อยู่นอกโฟลเดอร์นี้');
      try { await P.cp(f, t, { recursive: true, filter: (p) => !HIDE(path.basename(p)) }); } catch (e) { throw err('COPY', /ENOSPC/.test(e.code) ? 'พื้นที่ในไดรฟ์ปลายทางไม่พอ' : 'คัดลอก “' + path.basename(f) + '” ไม่สำเร็จ ตรวจว่าเขียนลงที่นั่นได้'); }
      first = first || t;
    }
    this.o.reveal(first); return src.length;
  }
  async print(rels) {
    const files = []; for (const r of (rels || []).slice(0, 20)) { const p = await this.abs(r); if ((await P.stat(p)).isFile() && this.o.openable.test(p)) files.push(p); }
    if (!files.length) throw err('NOTHING', 'ยังไม่ได้เลือกไฟล์ที่พิมพ์ได้');
    try { await this.o.print(files); return files.length; } catch (e) { if (e.code !== 'PRINT') throw e; await this.o.open(files[0]); throw err('PRINT', 'สั่งพิมพ์จากโปรแกรมไม่ได้ จึงเปิดไฟล์ให้แล้ว กด Ctrl+P ในหน้าต่างนั้นเพื่อพิมพ์'); }
  }
  /** เปิดเป็น PDF: มีฉบับ PDF ที่ใหม่พอแล้วเปิดเลย ไม่มีก็ให้ Word แปลงให้ เก็บไว้ข้างไฟล์เดิม */
  async pdf(rel) {
    const src = await this.abs(rel), dst = src.replace(/\.docx?$/i, '.pdf'), s = await P.stat(src), t = await P.stat(dst).catch(() => null); let made = false;
    if (!t || t.mtimeMs < s.mtimeMs - 2000) { const r = await this.c.docs.pdf.convert([{ src, dst }]); if (!r.ok) throw err('PDF', r.noWord ? 'เปิดเป็น PDF ไม่ได้ เพราะไม่พบ Microsoft Word ในเครื่องนี้' : 'แปลงเป็น PDF ไม่สำเร็จ หากเปิดไฟล์นี้ค้างอยู่ ปิดก่อนแล้วลองใหม่'); made = true; }
    const e = await this.o.open(dst); if (e) throw err('OPEN', 'เปิดไฟล์ PDF ไม่ได้'); return { made };
  }
}

module.exports = { DocFs, formOf };
