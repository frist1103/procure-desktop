'use strict';
/**
 * pdf.js — แปลง .docx เป็น PDF ด้วย Microsoft Word ที่ติดตั้งในเครื่อง (Word 2010 ขึ้นไป / 2007 ที่มีส่วนเสริม Save as PDF)
 * เปิด Word แบบซ่อนครั้งเดียวต่อชุด แปลงทุกไฟล์ แล้วปิด
 * รายชื่อไฟล์ส่งผ่านไฟล์ JSON ชั่วคราว (กันปัญหาชื่อไฟล์ภาษาไทย/อักขระพิเศษในคำสั่ง)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const PS = `
$ErrorActionPreference = 'Stop'
$list = Get-Content -Raw -Encoding UTF8 -LiteralPath $env:PROCURE_PDF_LIST | ConvertFrom-Json
$out = @()
try { $w = New-Object -ComObject Word.Application } catch { Write-Output '{"error":"NO_WORD"}'; exit 0 }
try {
  $w.Visible = $false
  $w.DisplayAlerts = 0
  foreach ($f in $list) {
    try {
      $d = $w.Documents.Open($f.src, $false, $true, $false)
      $d.ExportAsFixedFormat($f.dst, 17)
      $d.Close(0)
      $out += @{ src = $f.src; ok = $true }
    } catch { $out += @{ src = $f.src; ok = $false; error = $_.Exception.Message } }
  }
} finally { $w.Quit(0) | Out-Null; [System.Runtime.Interopservices.Marshal]::ReleaseComObject($w) | Out-Null }
ConvertTo-Json -Compress -InputObject @{ results = $out }
`;

/** jobs: [{src, dst}] → {ok, noWord, results:[{src, ok, error}]} */
function convert(jobs, opt) {
  opt = opt || {};
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, noWord: true, results: [], error: 'ทำ PDF ได้เฉพาะบน Windows ที่มี Word' });
  if (!jobs.length) return Promise.resolve({ ok: true, results: [] });
  const listFile = path.join(os.tmpdir(), 'procure-pdf-' + process.pid + '-' + Date.now() + '.json');
  fs.writeFileSync(listFile, '\ufeff' + JSON.stringify(jobs), 'utf8');
  const encoded = Buffer.from(PS, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { env: Object.assign({}, process.env, { PROCURE_PDF_LIST: listFile }), timeout: opt.timeout || 30000 + jobs.length * 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        try { fs.unlinkSync(listFile); } catch (e) { /* ไม่เป็นไร */ }
        const txt = String(stdout || '').trim().split(/\r?\n/).pop() || '';
        let r = null; try { r = JSON.parse(txt); } catch (e) { /* อ่านผลไม่ได้ */ }
        if (r && r.error === 'NO_WORD') return resolve({ ok: false, noWord: true, results: [], error: 'ไม่พบ Microsoft Word ในเครื่องนี้' });
        if (!r) return resolve({ ok: false, results: [], error: err ? (err.killed ? 'Word ใช้เวลานานเกินไป' : err.message) : 'อ่านผลการทำ PDF ไม่ได้' });
        let results = r.results || [];
        if (!Array.isArray(results)) results = [results];
        resolve({ ok: results.every(x => x.ok), results });
      });
  });
}

module.exports = { convert };
