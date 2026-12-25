'use strict';
/** register-files.js — พิมพ์บัญชีวัสดุและทะเบียนครุภัณฑ์เป็น PDF และส่งออก Word หรือ Excel ในเครื่อง ไม่ใช้ Word ไม่ใช้อินเทอร์เน็ต
 * เก็บที่ <โฟลเดอร์เอกสาร>/ทะเบียนคุม/ปีงบประมาณ 25xx/ แล้วเปิดให้ดูและสั่งพิมพ์ */
const fs = require('fs'), path = require('path'), os = require('os');
const clean = (s) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 90) || 'เอกสาร';
async function pdf(html, land) {
  const { BrowserWindow } = require('electron');
  const tmp = path.join(os.tmpdir(), 'reg-' + process.pid + '-' + Date.now() + '.html'); await fs.promises.writeFile(tmp, html, 'utf8');
  const w = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  try { await w.loadFile(tmp); return await w.webContents.printToPDF({ landscape: !!land, pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }); } finally { w.destroy(); fs.promises.unlink(tmp).catch(() => {}); }
}
/** เขียนไฟล์ ถ้าไฟล์เดิมเปิดค้างอยู่ในโปรแกรมอื่น ใช้ชื่อถัดไป */
async function put(dir, name, ext, buf) {
  await fs.promises.mkdir(dir, { recursive: true });
  for (let i = 1; i < 20; i++) { const f = path.join(dir, name + (i > 1 ? ' (' + i + ')' : '') + ext); try { await fs.promises.writeFile(f, buf); return f; } catch (e) { if (!/EBUSY|EPERM|EACCES/.test(e.code) || i === 19) throw e; } }
  return null;
}
/** o = { kind: 'pdf', name, fy, html, land } | { kind: 'docx', name, fy, pages, land } | { kind: 'xlsx', name, fy, sheets: [{ name, cols, rows }] } */
async function save(client, o, open) {
  const root = client.docs.root(); if (!root) throw new Error('ยังไม่ได้กำหนดโฟลเดอร์เก็บเอกสาร');
  if (o.kind === 'pdf' && String(o.html || '').length > 40e6) throw new Error('รายการมากเกินกว่าจะพิมพ์ในครั้งเดียว กรุณาเลือกทีละหมวด');
  const dir = path.join(root, 'ทะเบียนคุม', 'ปีงบประมาณ ' + (/^\d{4}$/.test(String(o.fy)) ? o.fy : 'ทุกปี'));
  const buf = o.kind === 'pdf' ? await pdf(o.html, o.land) : o.kind === 'docx' ? await require('./register-docx').docx(o.pages, o.land) : await require('./dbadmin').xlsx(o.sheets);
  const f = await put(dir, clean(o.name), { pdf: '.pdf', docx: '.docx' }[o.kind] || '.xlsx', buf), err = o.quiet ? '' : await open(f);
  return { file: path.basename(f), dir: path.basename(dir), opened: !err };
}
module.exports = { save, clean };
