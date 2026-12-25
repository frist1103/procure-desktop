'use strict';
/**
 * engine.js — ออกเอกสาร Word ในเครื่อง ด้วยโค้ดเติมแม่แบบชุดเดียวกับเว็บ (Thai.gs, DocxCore.gs, DocContext.gs)
 * ไฟล์ใน ./gas คัดลอกจากโปรเจกต์ Apps Script ตรง ๆ เอกสารจึงออกมาเหมือนเว็บ
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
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

const LOCKED = /EBUSY|EPERM|EACCES/;
const isLocked = (e) => LOCKED.test(String((e && (e.code || e.message)) || ''));

/** ย้ายไฟล์เดิมไปไว้ใน "ฉบับก่อนหน้า" ข้าง ๆ กัน — ไฟล์เปิดค้างอยู่ใน Word/โปรแกรมอ่าน PDF ย้ายไม่ได้ คืน false */
function keepPrev(f) {
  if (!f || !fs.existsSync(f)) return true;
  const dir = path.dirname(f), prev = path.join(dir, PREV_FOLDER), ext = path.extname(f), base = path.basename(f, ext), at = stamp(fs.statSync(f).mtime);
  fs.mkdirSync(prev, { recursive: true });
  let target = path.join(prev, base + ' (ฉบับ ' + at + ')' + ext);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(prev, base + ' (ฉบับ ' + at + ' ' + i + ')' + ext);
  try { fs.renameSync(f, target); return true; } catch (e) { if (isLocked(e)) return false; throw e; }
}
/** ชื่อไฟล์ที่ใช้ได้จริง: ฉบับเดิมย้ายไม่ได้เพราะเปิดค้างอยู่ → ใช้ชื่อใหม่ต่อท้ายเวลา งานไม่ต้องหยุดรอ */
function freeName(f) {
  if (keepPrev(f)) return f;
  const ext = path.extname(f), base = f.slice(0, -ext.length), t = stamp(new Date()).slice(11);
  let n = base + ' (ฉบับใหม่ ' + t + ')' + ext;
  for (let i = 2; fs.existsSync(n); i++) n = base + ' (ฉบับใหม่ ' + t + ' ' + i + ')' + ext;
  return n;
}
/** บันทึกไฟล์ ถ้ามีชื่อซ้ำ ย้ายฉบับเดิมไป "ฉบับก่อนหน้า" (เหมือนเว็บ) */
function saveKeepPrev(dir, name, buf) {
  fs.mkdirSync(dir, { recursive: true });
  const f = freeName(path.join(dir, name)), tmp = f + '.tmp';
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

/**
 * โฟลเดอร์ของงาน: <root>/ปีงบประมาณ 2570/<เลข> <ชื่องาน> (ถ้าชื่อเปลี่ยน เปลี่ยนชื่อโฟลเดอร์เดิมของงานเดียวกัน)
 * known = โฟลเดอร์ล่าสุดที่จำไว้ (ปีงบเปลี่ยนตอนออกเลขก็ตามไปได้) · เปลี่ยนชื่อไม่ได้เพราะมีไฟล์ข้างในเปิดค้างอยู่ → ใช้โฟลเดอร์เดิมไปก่อน
 */
function procFolder(root, proc, env, known) {
  const fy = path.join(root, 'ปีงบประมาณ ' + (proc.fiscal_year || ''));
  const want = prefix(proc, env) + ' ' + safeName(proc.subject);
  let target = path.join(fy, want);
  const mine = (d) => { try { return JSON.parse(fs.readFileSync(path.join(d, '.proc.json'), 'utf8')).proc_id === proc.proc_id; } catch (e) { return false; } };
  if (fs.existsSync(target) && !mine(target) && fs.existsSync(path.join(target, '.proc.json'))) target += ' (' + proc.proc_id + ')'; // ชื่อชนกับงานอื่น
  if (!fs.existsSync(target)) {
    // งานเดิมที่ยังเป็น "ร่าง PR..." หรือเปลี่ยนชื่องาน → ย้ายโฟลเดอร์เดิมมาใช้ต่อ
    let old = known && known !== target && mine(known) ? known : '';
    if (!old && fs.existsSync(fy)) { const n = fs.readdirSync(fy).find((x) => mine(path.join(fy, x))); if (n) old = path.join(fy, n); }
    if (old) { fs.mkdirSync(fy, { recursive: true }); try { fs.renameSync(old, target); } catch (e) { if (!isLocked(e)) throw e; target = old; } }
  }
  fs.mkdirSync(target, { recursive: true });
  try { if (!mine(target)) fs.writeFileSync(path.join(target, '.proc.json'), JSON.stringify({ proc_id: proc.proc_id })); } catch (e) { /* ไม่สำคัญ */ }
  return target;
}

/** ป้ายที่แม่แบบนี้ใช้จริง — ใช้บอกว่าข้อมูลที่แก้ทีหลังกระทบเอกสารฉบับที่ทำไว้ไหม */
function usedKeys(text) {
  const out = new Set(), re = /\{\{(?:#filler )?([A-Za-z0-9_]+)([.|}])/g; let m;
  while ((m = re.exec(text))) out.add(m[2] === '.' ? m[1] + '.' : m[1]);
  return Array.from(out).sort();
}
function keysSig(ctx, keys, style) {
  const v = keys.map((k) => (k.slice(-1) === '.' ? (ctx.loops || {})[k.slice(0, -1)] : ctx[k]));
  ['tor', 'ic'].forEach((s) => { // แถวกรรมการเพิ่มลดได้ แม่แบบมีแค่ 3 แถว จึงดูทุกที่นั่งของชุดที่แม่แบบนี้ใช้
    const re = new RegExp('^' + s + '\\d');
    if (keys.some((k) => re.test(k))) v.push((ctx.seats || {})[s], Object.keys(ctx).filter((k) => re.test(k)).sort().map((k) => ctx[k]));
  });
  return crypto.createHash('sha1').update(JSON.stringify([style, v])).digest('hex').slice(0, 16);
}
const styleOf = (data) => data.proc.number_style || (data.config && data.config.number_style) || 'thai';
/** ลายนิ้วมือของเอกสารแต่ละแบบจากข้อมูลตอนนี้: keysByForm = { F01: [ป้าย…] } → { F01: 'ab12…' } */
function signatures(data, keysByForm) {
  const ctx = core().buildDocContext(data), style = styleOf(data), out = {};
  Object.keys(keysByForm).forEach((f) => { out[f] = keysSig(ctx, keysByForm[f], style); });
  return out;
}

/**
 * รูปแบบรายการในใบสั่งซื้อ: 'split' = แยกทีละรายการ (ค่าเริ่มต้น) · 'lot' = ซื้อเป็นชุดเดียว (ผู้ใช้ติ๊กเอง)
 * 'set' คือค่าที่รุ่นก่อน 0.15 ใส่ให้เองทุกงาน แยกไม่ออกว่าใครเลือก: งานที่มีใบสั่งซื้อแล้วคงเป็นชุดเดียว งานที่ยังไม่มีให้แยกทีละรายการ
 */
function itemMode(proc, docs) {
  const m = String((proc && proc.item_mode) || '').trim();
  if (m === 'split' || m === 'lot') return m;
  const ordered = /^(ordered|inspected|issued|void)$/.test(proc && proc.status) || !!(docs && (docs.F10 || docs.F12));
  return m && ordered ? 'lot' : 'split';
}

/** รวมข้อมูลจากในเครื่องให้เป็นรูปแบบที่ buildDocContext ต้องการ */
function makeData(bundle, ref, assets, docs) {
  const people = {};
  (assets.people || []).forEach(p => { people[p.person_id] = p; });
  const signers = {};
  (assets.signers || []).forEach(s => { signers[s.sign_key] = s; });
  const proc = Object.assign({}, bundle.proc);
  proc.item_mode = itemMode(proc, Object.assign({}, bundle.docs, docs));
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
  const style = opt.style || styleOf(data);
  const ctx = g.buildDocContext(data);
  const list = templates.filter(t => !opt.forms || !opt.forms.length || opt.forms.indexOf(t.form_key) >= 0)
    .sort((a, b) => String(a.form_key) < String(b.form_key) ? -1 : 1);
  if (!list.length) throw new Error('ยังไม่มีแม่แบบเอกสารในเครื่อง กรุณากด "ดึงข้อมูล" ก่อน');
  const folder = procFolder(opt.root, data.proc, opt.env, opt.known);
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
    const keys = usedKeys(Object.keys(tpl.text).map((p) => tpl.text[p]).join('\n'));
    files.push({ form_key: t.form_key, name: path.basename(file), path: file, renamed: path.basename(file) !== name, missing: Array.from(res.missing), rev: t.rev || '', keys, sig: keysSig(ctx, keys, style) });
    if (opt.onFile) opt.onFile(files.length, list.length);
    bodies.push(res.parts['word/document.xml']);
    if (!first) first = { t, parts: res.parts };
  }
  let combined = null;
  if (opt.combined && bodies.length > 1) {
    const parts = Object.assign({}, first.parts, { 'word/document.xml': g.docxMergeBodies(bodies) });
    const name = pre + ' ชุดรวม.docx';
    const file = saveKeepPrev(path.join(folder, COMBINED_FOLDER), name, await buildDocx(first.t.buf, parts));
    combined = { name: path.basename(file), path: file, renamed: path.basename(file) !== name };
  }
  return { folder, style, files, combined };
}

/** ผู้กำหนด TOR / ผู้ตรวจรับ ครบทุกที่นั่งไหม (กติกาเดียวกับเว็บ อยู่ใน gas/DocContext.js) */
function committeeComplete(kind, rows) { return core().committeeComplete(kind, rows); }

module.exports = { generate, makeData, prefix, safeName, STEP_FOLDERS, COMBINED_FOLDER, PREV_FOLDER, core, committeeComplete, procFolder, keepPrev, freeName, signatures, itemMode, saveKeepPrev };
