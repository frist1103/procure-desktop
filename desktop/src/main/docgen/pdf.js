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
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$list = Get-Content -Raw -Encoding UTF8 -LiteralPath $env:PROCURE_PDF_LIST | ConvertFrom-Json
$out = @()
try { $w = New-Object -ComObject Word.Application } catch { Write-Output ('{"error":"NO_WORD","detail":' + (ConvertTo-Json -Compress $_.Exception.Message) + '}'); exit 0 }
try {
  $w.Visible = $false
  $w.DisplayAlerts = 0
  foreach ($f in $list) {
    $d = $null
    try {
      # Word COM: พารามิเตอร์ของ Open/Close/Quit เป็นแบบอ้างอิง (byref) — เรียกแบบไม่ส่งค่าเสริม ใช้ได้ทุกรุ่น
      try { $d = $w.Documents.Open($f.src) } catch { $src = [string]$f.src; $d = $w.Documents.Open([ref]$src) }
      $d.ExportAsFixedFormat([string]$f.dst, 17)
      $out += @{ i = $f.i; ok = $true }
    } catch { $out += @{ i = $f.i; ok = $false; error = $_.Exception.Message } }
    finally { if ($d) { try { $d.Saved = $true; $d.Close() } catch {} } }
  }
} finally {
  # ปิดเฉพาะ Word ที่ไม่มีไฟล์ค้าง (กันกรณีระบบไปเกาะ Word ที่ผู้ใช้เปิดงานไว้: ไม่ปิดของผู้ใช้)
  try { if ($w.Documents.Count -eq 0) { $w.Quit() } } catch {}
  try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($w) } catch {}
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
Write-Output (ConvertTo-Json -Compress -Depth 4 -InputObject @{ results = @($out) })
`;

/** jobs: [{src, dst}] → {ok, noWord, results:[{src, ok, error}]} */
function convert(jobs, opt) {
  opt = opt || {};
  if ((opt.platform || process.platform) !== 'win32') return Promise.resolve({ ok: false, noWord: true, results: [], error: 'จัดทำ PDF ได้เฉพาะบน Windows ที่มี Word' });
  if (!jobs.length) return Promise.resolve({ ok: true, results: [] });
  const listFile = path.join(os.tmpdir(), 'procure-pdf-' + process.pid + '-' + Date.now() + '.json');
  fs.writeFileSync(listFile, '\ufeff' + JSON.stringify(jobs.map((j, i) => ({ i, src: j.src, dst: j.dst }))), 'utf8');
  const encoded = Buffer.from(PS, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    (opt.execFile || execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { env: Object.assign({}, process.env, { PROCURE_PDF_LIST: listFile }), timeout: opt.timeout || 30000 + jobs.length * 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        try { fs.unlinkSync(listFile); } catch (e) { /* ไม่เป็นไร */ }
        const lines = String(stdout || '').trim().split(/\r?\n/);
        let r = null;
        for (let i = lines.length - 1; i >= 0 && !r; i--) { try { const x = JSON.parse(lines[i]); if (x && typeof x === 'object') r = x; } catch (e) { /* ไม่ใช่ JSON */ } }
        const detail = ['stdout: ' + String(stdout || '').slice(-4000), 'stderr: ' + String(stderr || '').slice(-4000), err ? 'exit: ' + (err.killed ? 'timeout' : err.code) : ''].join('\n');
        if (r && r.error === 'NO_WORD') return resolve({ ok: false, noWord: true, results: [], error: 'ไม่พบ Microsoft Word ในเครื่องนี้', detail: (r.detail || '') + '\n' + detail });
        if (!r) return resolve({ ok: false, results: [], error: err && err.killed ? 'Word ใช้เวลานานเกินไป' : 'Word จัดทำ PDF ไม่สำเร็จ', detail });
        let results = r.results || [];
        if (!Array.isArray(results)) results = [results];
        results = results.map((x) => Object.assign({}, x, { src: (jobs[Number(x.i)] || {}).src }));
        const bad = results.filter((x) => !x.ok);
        resolve({ ok: !bad.length, results, error: bad.length ? 'Word จัดทำ PDF ไม่สำเร็จ' : '', detail: bad.length ? bad.map((x) => x.src + ': ' + x.error).join('\n') + '\n' + detail : '' });
      });
  });
}

module.exports = { convert };
