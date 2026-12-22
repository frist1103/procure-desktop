'use strict';
const JSZip = require('jszip');

/** แม่แบบ docx เล็ก ๆ ที่สร้างขึ้นเอง (ไม่ใช้แม่แบบจริงของโรงเรียน) */
async function makeTemplate(text) {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    text.map((t) => '<w:p><w:r><w:rPr><w:rFonts w:ascii="TH SarabunIT๙"/></w:rPr><w:t xml:space="preserve">' + t + '</w:t></w:r></w:p>').join('') +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>');
  return (await z.generateAsync({ type: 'nodebuffer' })).toString('base64');
}
async function assets() {
  const t = async (k, name, step, body) => ({ form_key: k, form_name: name, step, rev: 'r1', b64: await makeTemplate(body) });
  return {
    templates: [
      await t('F01', 'บันทึกขออนุมัติ TOR', 1, ['เรื่อง {{subject}}', 'ประธาน {{tor1_first}} {{tor1_last}}']),
      await t('F02', 'คำสั่งแต่งตั้ง TOR', 1, ['คำสั่งที่ {{tor_order_no}}']),
      await t('F03', 'TOR', 1, ['ซื้อ {{subject}}']),
      await t('F04', 'บันทึกรายงานขอซื้อ', 2, ['ที่ {{doc_no}}', 'รวม {{total_amount}} บาท ({{total_text}})', 'ไม่มีช่องนี้ {{nofield}}']),
      await t('F05', 'รายละเอียดแนบท้าย', 2, ['ที่ {{doc_no}}'])
    ],
    people: [{ person_id: 'P1', prefix: 'นาย', first_name: 'ทดสอบ', last_name: 'หนึ่ง', position_title: 'ครู' },
      { person_id: 'P2', prefix: 'นาง', first_name: 'ทดสอบ', last_name: 'สอง', position_title: 'ครู' },
      { person_id: 'P3', prefix: 'นางสาว', first_name: 'ทดสอบ', last_name: 'สาม', position_title: 'ครู' }],
    signers: [], config: { number_style: 'arabic' }, env: 'test'
  };
}
module.exports = { assets, makeTemplate };
