'use strict';
/** register-docx.js — แบบพิมพ์บัญชีวัสดุ สรุปรายบุคคล ใบรับ ใบเบิก และทะเบียนคุมทรัพย์สิน เป็นไฟล์ Word (.docx) แก้ไขต่อได้
 * รับโครงของหน้าจาก LedgerPaper.blocks (หัวเรื่อง ช่องกรอก ตาราง ลายเซ็น) ทำไฟล์ในเครื่อง ไม่ต้องมี Word · หัวตารางขึ้นซ้ำทุกหน้าเอง */
const JSZip = require('jszip');
const FONT = 'TH Sarabun New', X = (s) => String(s === null || s === undefined ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const run = (t, b, sz) => String(t === undefined ? '' : t).split('\n').map((s, i) => '<w:r><w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '"/>' + (b ? '<w:b/><w:bCs/>' : '') + '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/><w:cs/></w:rPr>' + (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + X(s) + '</w:t></w:r>').join('');
const par = (inner, al, o) => '<w:p><w:pPr>' + (o && o.brk ? '<w:pageBreakBefore/>' : '') + (o && o.keep ? '<w:keepNext/>' : '') + '<w:spacing w:before="' + ((o && o.before) || 0) + '" w:after="' + ((o && o.after) || 0) + '" w:line="240" w:lineRule="auto"/><w:jc w:val="' + ({ c: 'center', n: 'right' }[al] || 'left') + '"/></w:pPr>' + inner + '</w:p>';
const B = (k, on, dot) => '<w:' + k + ' w:val="' + (on ? (dot ? 'dotted' : 'single') : 'nil') + '"' + (on ? ' w:sz="4" w:space="0" w:color="000000"' : '') + '/>';
const cell = (w, inner, o) => '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (o && o.cs > 1 ? '<w:gridSpan w:val="' + o.cs + '"/>' : '') + (o && o.vm ? '<w:vMerge' + (o.vm === 1 ? ' w:val="restart"' : '') + '/>' : '') + (o && o.dot ? '<w:tcBorders>' + B('bottom', true, true) + '</w:tcBorders>' : '') + (o && o.nw ? '<w:noWrap/>' : '') + '<w:vAlign w:val="' + (o && o.va || 'center') + '"/></w:tcPr>' + inner + '</w:tc>';
const tbl = (grid, rows, line) => '<w:tbl><w:tblPr><w:tblW w:w="' + grid.reduce((a, b) => a + b, 0) + '" w:type="dxa"/><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => B(k, line)).join('') + '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + grid.map((g) => '<w:gridCol w:w="' + g + '"/>').join('') + '</w:tblGrid>' + rows.join('') + '</w:tbl>';
const tr = (cells, o) => '<w:tr><w:trPr><w:cantSplit/>' + (o && o.head ? '<w:tblHeader/>' : '') + '</w:trPr>' + cells + '</w:tr>';
const split = (total, w) => { const s = w.reduce((a, b) => a + b, 0), g = w.map((x) => Math.floor(total * x / s)); g[g.length - 1] += total - g.reduce((a, b) => a + b, 0); return g; };

/** หัวตารางหลายชั้น: เติมช่องที่ถูกรวมแนวตั้งให้ครบตามคอลัมน์ */
function rowsOf(list, grid, sz, head) {
  const open = []; return list.map((r) => {
    let c = 0, out = ''; const span = (n) => grid.slice(c, c + n).reduce((a, b) => a + b, 0), fill = () => { while (open[c] && open[c].n > 0) { const o = open[c]; out += cell(span(o.cs), par('', 'c'), { cs: o.cs, vm: 2 }); o.n--; c += o.cs; } };
    fill(); r.forEach((x) => { const cs = x.cs || 1; out += cell(span(cs), par(run(x.x, head || x.b, sz), head ? 'c' : x.al, { keep: head }), { cs, vm: x.rs > 1 ? 1 : 0 }); if (x.rs > 1) open[c] = { n: x.rs - 1, cs }; c += cs; fill(); });
    return tr(out, { head });
  });
}
/** pages = [LedgerPaper.blocks(...)] แต่ละชุดขึ้นหน้าใหม่ */
async function docx(pages, land) {
  const W = land ? 16838 - 2 * 737 : 11906 - 2 * 737, sz = land ? 25 : 26; let body = '';
  pages.forEach((bl, pi) => bl.forEach((b, bi) => {
    const brk = pi > 0 && bi === 0;
    if (b.t === 'h') body += par(run(b.x, true, b.lv === 1 ? 34 : 28), b.lv === 3 ? '' : 'c', { brk, keep: true, after: b.lv === 2 ? 80 : 20, before: b.lv === 3 ? 160 : 0 });
    else if (b.t === 'p') body += par(run(b.x, false, sz), b.al, { brk, after: 60 });
    else if (b.t === 'f') { // ช่องหัวแบบ: ป้าย + เส้นประ
      const n = b.w.length, col = split(W, b.w), grid = []; col.forEach((w, i) => { const lab = Math.min(w * 0.6, Math.max(...b.cells.filter((_c, k) => k % n === i).map((c) => (c ? c[0].replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, '').length : 0))) * 142 + 130); grid.push(Math.round(lab), w - Math.round(lab)); });
      const rows = []; for (let i = 0; i < b.cells.length; i += n) rows.push(tr(col.map((_w, k) => { const c = b.cells[i + k]; return cell(grid[k * 2], par(run(c ? c[0] : '', true, sz)), { va: 'bottom', nw: true }) + cell(grid[k * 2 + 1], par(run(c ? c[1] : '', false, sz), b.left ? '' : 'c'), { va: 'bottom', dot: !!c }); }).join('')));
      body += (brk ? par('', '', { brk }) : '') + tbl(grid, rows, false) + par(run('', false, 12), '');
    } else if (b.t === 'tb') {
      const grid = split(W, b.w), s2 = b.sm ? 23 : sz; body += tbl(grid, rowsOf(b.head, grid, s2, true).concat(rowsOf(b.body, grid, s2), rowsOf(b.foot, grid, s2)), true) + par(run('', false, 12), '');
    } else if (b.t === 's') { const g = split(W, [1, 1]), rows = []; for (let i = 0; i < b.cells.length; i += 2) rows.push(tr([0, 1].map((k) => cell(g[k], (b.cells[i + k] || ['']).map((l, j) => par(run(l, false, sz), 'c', { before: j ? 40 : 320, keep: true })).join(''))).join(''))); body += tbl(g, rows, false); }
  }));
  const size = land ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>', NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', z = new JSZip(), put = (n, d) => z.file(n, d, { createFolders: false });
  put('[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  put('_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  put('word/_rels/document.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  put('word/styles.xml', H + '<w:styles ' + NS + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '"/><w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/><w:lang w:val="en-US" w:bidi="th-TH"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>');
  put('word/document.xml', H + '<w:document ' + NS + '><w:body>' + body + par('', '') + '<w:sectPr>' + size + '<w:pgMar w:top="680" w:right="737" w:bottom="680" w:left="737" w:header="340" w:footer="340" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
module.exports = { docx };
