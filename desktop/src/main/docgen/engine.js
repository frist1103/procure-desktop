'use strict';
/**
 * engine.js — ออกเอกสาร Word ในเครื่อง ด้วยโค้ดเติมแม่แบบชุดเดียวกับเว็บ (Thai.gs, DocxCore.gs, DocContext.gs)
 * ไฟล์ใน ./gas คัดลอกจากโปรเจกต์ Apps Script ตรง ๆ เอกสารจึงออกมาเหมือนเว็บ
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const JSZip = require('jszip');

const STEP_FOLDERS = { 1: '1 กำหนด TOR', 2: '2 ขอซื้อ', 3: '3 อนุมัติและสั่งซื้อ', 4: '4 ตรวจรับ', 5: '5 เบิก' };
const COMBINED_FOLDER = 'รวมเล่ม';
const PREV_FOLDER = 'ฉบับก่อนหน้า';
const TEXT_PARTS = ['word/document.xml', 'word/styles.xml', 'word/numbering.xml'];

let gas = null;
function core() {
  if (gas) return gas;
  const ctx = vm.createContext({});
  ['Thai.js', 'DocxCore.js', 'DocContext.js'].forEach(f => {
    vm.runInContext(fs.readFileSync(path.join(__dirname, 'gas', f), 'utf8'), ctx, { filename: f });
  });
  gas = ctx;
  return gas;
}

function safeName(s) {
  return String(s || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().substring(0, 80);
}
function prefix(proc, env) {
  const t = env === 'test' ? 'ทดสอบ ' : '';
  if (!proc.proc_no) return t + 'ร่าง ' + proc.proc_id;
  return t + ('000' + String(proc.proc_no)).slice(-3) + '-' + proc.fiscal_year;
}
function stamp(d) {
  const t = new Date(d.getTime() + 7 * 3600e3).toISOString();
  return t.slice(0, 10) + ' ' + t.slice(11, 13) + t.slice(14, 16);
}

/** บันทึกไฟล์ ถ้ามีชื่อซ้ำ ย้ายฉบับเดิมไป "ฉบับก่อนหน้า" (เหมือนเว็บ) */
function saveKeepPrev(dir, name, buf) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  if (fs.existsSync(f)) {
    const prev = path.join(dir, PREV_FOLDER);
    fs.mkdirSync(prev, { recursive: true });
    const base = name.replace(/\.(docx|pdf)$/i, '');
    const ext = path.extname(name);
    let target = path.join(prev, base + ' (ฉบับ ' + stamp(fs.statSync(f).mtime) + ')' + ext);
    for (let i = 2; fs.existsSync(target); i++) target = path.join(prev, base + ' (ฉบับ ' + stamp(fs.statSync(f).mtime) + ' ' + i + ')' + ext);
    fs.renameSync(f, target);
  }
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, f);
  return f;
}

async function openTemplate(buf) {
  const zip = await JSZip.loadAsync(buf);
  const text = {};
  for (const p of TEXT_PARTS) { const e = zip.file(p); if (e) text[p] = await e.async('string'); }
  if (!text['word/document.xml']) throw new Error('แม่แบบเสีย (ไม่มี word/document.xml)');
  return { zip, text };
}
async function buildDocx(tplBuf, changed) {
  const zip = await JSZip.loadAsync(tplBuf);
  Object.keys(changed).forEach(p => zip.file(p, changed[p]));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/** โฟลเดอร์ของงาน: <root>/ปีงบประมาณ 2570/<เลข> <ชื่องาน> (ถ้าชื่อเปลี่ยน เปลี่ยนชื่อโฟลเดอร์เดิมของงานเดียวกัน) */
function procFolder(root, proc, env) {
  const fy = path.join(root, 'ปีงบประมาณ ' + (proc.fiscal_year || ''));
  const want = prefix(proc, env) + ' ' + safeName(proc.subject);
  const target = path.join(fy, want);
  if (!fs.existsSync(target) && fs.existsSync(fy)) {
    // งานเดิมที่ยังเป็น "ร่าง PR..." หรือเปลี่ยนชื่องาน → ย้ายโฟลเดอร์เดิมมาใช้ต่อ
    const mark = fs.readdirSync(fy).find(n => {
      try { return JSON.parse(fs.readFileSync(path.join(fy, n, '.proc.json'), 'utf8')).proc_id === proc.proc_id; } catch (e) { return false; }
    });
    if (mark) fs.renameSync(path.join(fy, mark), target);
  }
  fs.mkdirSync(target, { recursive: true });
  try { fs.writeFileSync(path.join(target, '.proc.json'), JSON.stringify({ proc_id: proc.proc_id })); } catch (e) { /* ไม่สำคัญ */ }
  return target;
}

/** รวมข้อมูลจากในเครื่องให้เป็นรูปแบบที่ buildDocContext ต้องการ */
function makeData(bundle, ref, assets) {
  const people = {};
  (assets.people || []).forEach(p => { people[p.person_id] = p; });
  const signers = {};
  (assets.signers || []).forEach(s => { signers[s.sign_key] = s; });
  const proc = bundle.proc || {};
  const vendor = ((ref && ref.vendors) || []).find(v => v.vendor_id === proc.vendor_id) || {};
  return {
    proc, items: bundle.items || [], specs: bundle.specs || [], committees: bundle.committees || [],
    quotes: bundle.quotes || [], vendor, people, signers, config: assets.config || {}
  };
}

/**
 * ออกเอกสาร
 * opt: { root, env, style, forms:[...], combined:bool }
 * templates: [{form_key, form_name, step, rev, buf}]
 */
async function generate(data, templates, opt) {
  opt = opt || {};
  const g = core();
  const style = opt.style || data.proc.number_style || (data.config && data.config.number_style) || 'thai';
  const ctx = g.buildDocContext(data);
  const list = templates.filter(t => !opt.forms || !opt.forms.length || opt.forms.indexOf(t.form_key) >= 0)
    .sort((a, b) => String(a.form_key) < String(b.form_key) ? -1 : 1);
  if (!list.length) throw new Error('ยังไม่มีแม่แบบเอกสารในเครื่อง กดซิงก์ก่อน');
  const folder = procFolder(opt.root, data.proc, opt.env);
  const pre = prefix(data.proc, opt.env);
  const files = [], bodies = [];
  let first = null;
  for (const t of list) {
    const tpl = await openTemplate(t.buf);
    const res = g.docxFillParts(tpl.text, ctx, style);
    const name = pre + ' ' + t.form_key + ' ' + safeName(t.form_name) + '.docx';
    const step = STEP_FOLDERS[Number(t.step)] || 'อื่น ๆ';
    const buf = await buildDocx(t.buf, res.parts);
    const file = saveKeepPrev(path.join(folder, step), name, buf);
    files.push({ form_key: t.form_key, name, path: file, missing: Array.from(res.missing), rev: t.rev || '' });
    bodies.push(res.parts['word/document.xml']);
    if (!first) first = { t, parts: res.parts };
  }
  let combined = null;
  if (opt.combined && bodies.length > 1) {
    const parts = Object.assign({}, first.parts, { 'word/document.xml': g.docxMergeBodies(bodies) });
    const name = pre + ' ชุดรวม.docx';
    const file = saveKeepPrev(path.join(folder, COMBINED_FOLDER), name, await buildDocx(first.t.buf, parts));
    combined = { name, path: file };
  }
  return { folder, style, files, combined };
}

/** ผู้กำหนด TOR / ผู้ตรวจรับ ครบทุกที่นั่งไหม (กติกาเดียวกับเว็บ อยู่ใน gas/DocContext.js) */
function committeeComplete(kind, rows) { return core().committeeComplete(kind, rows); }

module.exports = { generate, makeData, prefix, safeName, STEP_FOLDERS, core, committeeComplete };
