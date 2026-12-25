'use strict';
/* main-ui.js — เครื่องหลักและการออกเลข (0.18): หน้าตั้งค่า คำขอเป็นเครื่องหลัก เครื่องหลักเดิมเปิดไม่ได้
 * แถบแจ้งเรื่องที่ต้องทำ (ครั้งละเรื่อง ปิดได้) และแถบล่างที่บอกว่าเครื่องหลักคือเครื่องใด
 * ใช้เมื่อเว็บมีคำสั่งหลายเครื่อง (machine.multi) · เว็บรุ่นก่อนใช้ปุ่มเดิมใน app.js */
(function () {
  const A = window.App, $ = A.$, esc = A.esc, box = (o) => window.ProcUI.modal(o);
  let S = {}, res = null, busy = null, tick = null, reload = async () => {}, flush = async () => true, askOn = '', infoSeen = '', renamed = '', closed = {};
  async function call(name, ...a) { const r = await window.api[name](...a); if (!r.ok) { const e = new Error(r.error.message); e.code = r.error.code; throw e; } return r.data; }
  const mc = (op, a) => call('machine', op, a), M = () => S.machine || {}, multi = () => !!M().multi, local = () => !!(S.standalone || S.mode === 'local');
  const me = () => (S.settings || {}).deviceName || 'เครื่องนี้', roles = () => (S.user || {}).roles || [], admin = () => roles().includes('admin'), writes = () => roles().some((r) => ['admin', 'officer', 'head'].includes(r));
  const releasing = () => local() && !!S.readOnly;
  const p2 = (n) => String(n).padStart(2, '0');
  function when(v) {
    const d = new Date(typeof v === 'number' ? v : String(v || '').replace(' ', 'T')); if (!v || isNaN(d)) return ''; const t = p2(d.getHours()) + ':' + p2(d.getMinutes()), n = new Date();
    return d.toDateString() === n.toDateString() ? 'วันนี้ ' + t : d.toDateString() === new Date(n - 864e5).toDateString() ? 'เมื่อวาน ' + t : ' ' + d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) + ' ' + t;
  }
  /** ชื่อเครื่องหลักขณะนี้ ('' = ไม่มีเครื่องใดเป็นเครื่องหลัก หรือยังไม่ทราบ) */
  const holder = () => (local() ? me() : ((h) => (h.name && h.name !== h.device_id ? h.name : h.device_id ? 'เครื่องหลักเดิม' : ''))(M().holder || {}));
  const SERIES = { PROC: 'เลขที่ขอซื้อ', INSPECT_ORDER: 'คำสั่งแต่งตั้งผู้ตรวจรับ', R: 'ใบรับพัสดุ', D: 'ใบเบิกพัสดุ' };

  // ---------------- หน้าตั้งค่า ----------------
  /** สถานะของเครื่องนี้ → คำอธิบายและปุ่มที่กดได้ */
  function plan() {
    const m = M(), h = holder(), can = m.can || admin();
    if (local()) {
      if (releasing()) return { t: 'กำลังส่งต่อ เครื่องนี้หยุดบันทึกงานและออกเลขไว้ก่อน', b: [['give', 'ตรวจกับเว็บอีกครั้ง', 1]] };
      const back = m.back; return { t: 'เครื่องนี้ออกเลขและบันทึกข้อมูลได้แม้ไม่มีอินเทอร์เน็ต', b: !writes() ? [] : back ? [['back', 'ส่งคืนให้ ' + back.name, 1], ['give', 'ส่งต่อให้เครื่องอื่น']] : [['give', 'ส่งต่อให้เครื่องอื่น']], n: writes() ? 'ส่งต่อเมื่อจะไปทำงานที่เครื่องอื่น ต้องเชื่อมต่ออินเทอร์เน็ต' : '' };
    }
    const draft = 'เครื่องนี้กรอกงานเป็นร่างได้ งานร่างส่งถึงเครื่องหลักเองเมื่อมีอินเทอร์เน็ต';
    if (m.taking || (m.holder && m.holder.name && m.mine)) return { t: 'รับข้อมูลจากเว็บยังไม่ครบ ยังไม่มีเลขหรืองานใดเสียหาย', b: [['take', 'ลองอีกครั้ง', 1]] };
    if (!h) return m.reserved && m.reserved !== m.id ? { t: 'เครื่องหลักเดิมส่งต่อให้อีกเครื่องไว้ รอเครื่องนั้นรับ ระหว่างนี้ยังไม่มีเครื่องใดออกเลขได้', b: can && writes() ? [['take', 'รับกลับมาที่เครื่องนี้']] : [] }
      : { t: 'ยังไม่มีเครื่องใดออกเลขได้ ' + draft, b: can && writes() ? [['take', 'ตั้งเครื่องนี้เป็นเครื่องหลัก', 1]] : [], n: can ? 'โปรแกรมจะรับข้อมูลทั้งหมดจากเว็บมาไว้ในเครื่องนี้ ต้องเชื่อมต่ออินเทอร์เน็ต' : NOCAN };
    if (m.asked) return { t: 'ส่งคำขอถึง ' + h + ' แล้วเมื่อ ' + when(m.asked) + ' รอผู้ใช้เครื่องนั้นตอบ เมื่อได้รับแล้วเครื่องนี้จะเป็นเครื่องหลักเอง', b: [['unask', 'ยกเลิกคำขอ']], n: 'หากเครื่องนั้นปิดอยู่หรือไม่มีอินเทอร์เน็ต คำขอจะขึ้นเมื่อเครื่องนั้นกลับมาเชื่อมต่อ' };
    return { t: draft, b: can && writes() ? [['ask', 'ขอเป็นเครื่องหลัก', 1]] : [], n: can ? 'ใช้เมื่อต้องออกเลขจากเครื่องนี้ ' + h + ' จะได้รับคำขอและส่งสิทธิ์พร้อมข้อมูลล่าสุดมาให้' : NOCAN };
  }
  const NOCAN = 'เครื่องนี้ยังไม่ได้รับอนุญาตให้ออกเลข ผู้ดูแลระบบอนุญาตได้บนเว็บ ที่ ตั้งค่า > เครื่องที่ออกเลขได้';
  function facts() {
    const m = M(), d = m.drafts || {}, u = m.ups || {}, r = [];
    r.push(['บัญชีและข้อมูลอ้างอิง', local() ? (S.lastPush ? 'ส่งสำเนาขึ้นเว็บล่าสุด' + when(S.lastPush) + (S.pushWaiting ? ' · มีข้อมูลรอส่ง' : '') : m.since ? 'รับข้อมูลจากเว็บเมื่อ ' + when(m.since) : 'ยังไม่ได้ส่งสำเนาขึ้นเว็บ') : m.updatedAt ? 'อัปเดตล่าสุด' + when(m.updatedAt) : 'ยังไม่เคยอัปเดต']);
    if (!local()) { r.push(['งานร่าง', d.all ? [d.wait ? 'รอส่ง ' + d.wait : '', d.sent ? 'ส่งแล้วรอเครื่องหลักรับ ' + d.sent : '', d.back ? 'ส่งกลับมาให้แก้ ' + d.back : ''].filter(Boolean).join(' · ') || d.all + ' งาน' : 'ไม่มีงานร่าง']); r.push(['ทะเบียนและฐานข้อมูล', m.view ? 'ดูได้อย่างเดียว ข้อมูล ณ ' + when(m.view.at) : 'ยังไม่มีสำเนาในเครื่องนี้']); }
    else if ((m.caps || []).includes('doc_list')) r.push(['เอกสาร Word และ PDF', u.error ? 'ส่งขึ้น Drive ไม่ได้: ' + u.error : u.wait ? 'รอส่งขึ้น Drive ' + u.wait + ' ไฟล์' : u.last ? 'ส่งขึ้น Drive ครบแล้ว ล่าสุด' + when(u.last) : 'ส่งขึ้น Drive เองเมื่อมีอินเทอร์เน็ต']);
    if (m.pendingAcc) r.push(['บัญชีที่สร้างในเครื่องนี้', 'รอส่งขึ้นเว็บ ' + m.pendingAcc + ' บัญชี']); return r;
  }
  const HOW = { claim: 'รับสิทธิ์', release: 'ส่งต่อ', force: 'ปลดเครื่องเดิมที่เปิดไม่ได้', forced: 'ปลดเครื่องเดิมที่เปิดไม่ได้', web: 'ปลดบนเว็บ' };
  function draw() {
    const el = $('mc'); if (!el) return; const on = multi() && S.screen === 'main'; el.hidden = !on; $('mc-old').hidden = on; $('m-table').hidden = on && !local(); if (!on) return;
    const p = plan(), h = holder(), hs = M().history || [], off = busy ? ' disabled' : '';
    const html = '<h3>เครื่องหลักขณะนี้</h3><p class="mc-n"><b>' + esc(h || (M().rightAt || local() ? 'ยังไม่มีเครื่องหลัก' : 'ยังไม่ทราบ')) + '</b>' + (local() ? ' <span>คือเครื่องนี้</span>' : '') + '</p>' +
      '<p>' + esc(p.t) + '</p>' + (local() ? '' : '<p class="muted small">เครื่องนี้ชื่อ ' + esc(me()) + (M().holder && M().holder.last_seen ? ' · ' + esc(h) + ' เชื่อมต่อเว็บล่าสุด' + when(M().holder.last_seen) : '') + '</p>') +
      (busy ? '<p class="mc-r busy" role="status"><span class="spin" aria-hidden="true"></span><span>' + esc(busy.t) + ' <span id="mc-s"></span></span></p>' : res ? '<p class="mc-r ' + (res.ok ? 'ok' : res.ok === false ? 'bad' : '') + '" role="status">' + esc(res.t) + '</p>' : '') +
      '<div class="row">' + p.b.map((b) => '<button type="button" class="sbtn' + (b[2] ? ' primary' : '') + '" data-mc="' + b[0] + '"' + off + '>' + esc(b[1]) + '</button>').join('') + '</div>' + (p.n && !busy ? '<p class="muted small">' + esc(p.n) + '</p>' : '') +
      (!local() && writes() && !M().taking && (h || !M().rightAt) ? '<p><button type="button" class="lnk" data-mc="broken"' + off + '>เครื่องหลักเดิมเปิดไม่ได้</button></p>' : '') +
      '<h3>การรับส่งข้อมูลกับเว็บ</h3><dl class="lk-f">' + facts().map((x) => '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>').join('') + '</dl><div class="row"><button type="button" class="sbtn" data-mc="update"' + off + '>' + (local() ? 'รับส่งข้อมูลทันที' : 'อัปเดตข้อมูล') + '</button></div>' +
      (hs.length ? '<details><summary>ประวัติการเปลี่ยนเครื่องหลัก</summary><table class="mini"><tr><th>เวลา</th><th>รายการ</th><th>เครื่อง</th><th>ผู้ทำรายการ</th></tr>' + hs.map((x) => '<tr><td>' + when(x.at) + '</td><td>' + esc(HOW[x.how] || x.how) + '</td><td>' + esc([x.from, x.to].filter(Boolean).join(' → ')) + '</td><td>' + esc(String(x.by || '').replace(/^app:/, '')) + '</td></tr>').join('') + '</table></details>' : '');
    if (el.__h !== html) { const a = document.activeElement, k = a && el.contains(a) && a.dataset ? a.dataset.mc : ''; el.__h = html; el.innerHTML = html; if (k) { const b = el.querySelector('[data-mc="' + k + '"]') || el.querySelector('.row button'); if (b) b.focus({ preventScroll: true }); } }
  }
  const OK = { take: 'เครื่องนี้เป็นเครื่องหลักแล้ว ออกเลขได้ ข้อมูลครบทุกตาราง', give: 'ส่งต่อแล้ว ที่เครื่องใหม่ เปิด ตั้งค่า > เครื่องหลักและการออกเลข แล้วกด “ตั้งเครื่องนี้เป็นเครื่องหลัก”', update: 'รับส่งข้อมูลกับเว็บแล้ว' };
  /** ทำงานยาว: บอกว่ากำลังทำอะไร นานเท่าใด แล้วแสดงผลไว้ตรงนี้จนกว่าจะกดอย่างอื่น */
  async function work(t, fn, done) {
    if (busy) return false; const at = Date.now(); busy = { t }; res = null; A.busyBar(1); draw(); let ok = false;
    tick = setInterval(() => { const s = Math.round((Date.now() - at) / 1000), e = $('mc-s'); if (e && s >= 5) e.textContent = 'ใช้เวลาแล้ว ' + (s < 60 ? s + ' วินาที' : Math.floor(s / 60) + ' นาที ' + (s % 60) + ' วินาที') + ' อินเทอร์เน็ตช้าอาจใช้เวลาหลายนาที'; }, 1000);
    try { const r = await fn(); res = { ok: true, t: typeof done === 'function' ? done(r) : done }; ok = true; } catch (e) { res = { ok: false, t: e.message }; }
    clearInterval(tick); busy = null; A.busyBar(-1); await reload().catch(() => {}); draw(); const r = $('mc').querySelector('.mc-r'); if (r && r.offsetParent) r.scrollIntoView({ block: 'nearest' }); return ok;
  }
  const li = (a) => '<ul class="mc-l">' + a.map((x) => '<li>' + x + '</li>').join('') + '</ul>';
  const FILES = 'ไฟล์ Word และ PDF ในเครื่องเดิมไม่ได้ย้ายมาด้วย หากต้องใช้ ให้ทำสำเนาลงแฟลชไดรฟ์ (ตั้งค่า > สำรองข้อมูล)';
  const ACT = {
    async take() {
      if (!M().taking && !(await box({ title: 'ตั้งเครื่องนี้เป็นเครื่องหลัก', html: li(['รับข้อมูลทั้งหมดจากเว็บมาไว้ในเครื่องนี้ แล้วออกเลขต่อจากเลขล่าสุด', 'เครื่องอื่นยังกรอกงานเป็นร่างได้ แต่ออกเลขไม่ได้', FILES]), buttons: [{ label: 'ยกเลิก', value: false }, { label: 'ตั้งเป็นเครื่องหลัก', value: true, cls: 'primary' }] }))) return;
      await work('กำลังรับข้อมูลจากเว็บ อย่าปิดโปรแกรม', async () => { await flush(); return mc('take'); }, OK.take);
    },
    async ask() {
      const h = holder(); let note = '';
      if (!(await box({ title: 'ขอเป็นเครื่องหลัก', html: '<p>' + esc(h) + ' จะได้รับคำขอ เมื่อผู้ใช้เครื่องนั้นตอบรับ หรือไม่ตอบภายใน 1 นาทีขณะเปิดโปรแกรมอยู่ เครื่องนี้จะเป็นเครื่องหลักแทนพร้อมข้อมูลล่าสุด</p><label class="mc-f">ข้อความถึงผู้ใช้เครื่องนั้น (ถ้ามี)<input class="p-in" id="mc-note" maxlength="200" placeholder="เช่น ขอออกเลข 1 งาน แล้วจะส่งคืน"></label>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'ส่งคำขอ', value: true, cls: 'primary' }], collect: (bg) => { note = bg.querySelector('#mc-note').value; } }))) return;
      let r = null; await work('กำลังส่งคำขอ', async () => { await flush(); r = await mc('ask', { note }); return r; }, (x) => (x && x.waiting ? 'ส่งคำขอแล้ว' : OK.take));
    },
    unask: () => work('กำลังยกเลิกคำขอ', () => mc('unask'), 'ยกเลิกคำขอแล้ว'),
    give: () => hand('', ''), back: () => hand(M().back.device_id, M().back.name),
    update: () => work('กำลังรับส่งข้อมูลกับเว็บ', async () => { await flush(); if (local()) return call('sync', { full: false, push: true }); await mc('send').catch((e) => { if (e.code !== 'NO_SESSION') throw e; }); return call('updateData'); }, OK.update),
    broken: () => broken()
  };
  async function hand(id, name) {
    if (!releasing() && !(await box({ title: name ? 'ส่งคืนให้ ' + name : 'ส่งต่อเครื่องหลัก', html: li(['ส่งข้อมูลทั้งหมดขึ้นเว็บให้ครบก่อน หากส่งไม่ครบจะไม่ส่งต่อ และเครื่องนี้ทำงานได้ตามเดิม', 'จากนั้นเครื่องนี้กรอกงานเป็นร่างได้ แต่ออกเลขไม่ได้', name ? esc(name) + ' จะรับเป็นเครื่องหลักเองเมื่อเปิดโปรแกรมและมีอินเทอร์เน็ต' : 'ที่เครื่องใหม่ กด “ตั้งเครื่องนี้เป็นเครื่องหลัก” ในหน้านี้', FILES]), buttons: [{ label: 'ยกเลิก', value: false }, { label: name ? 'ส่งคืน' : 'ส่งต่อ', value: true, cls: 'primary' }] }))) return false;
    return work('กำลังส่งข้อมูลขึ้นเว็บและส่งต่อ อย่าปิดโปรแกรม', async () => { if (!(await flush())) throw new Error('ยังบันทึกงานที่แก้ไขไว้ไม่ได้ จึงยังไม่ส่งต่อ'); if (await call('docActive').catch(() => 0)) throw new Error('กำลังจัดทำเอกสารอยู่ รอให้เสร็จก่อน แล้วกดอีกครั้ง'); return call('mainHandover', id || undefined); }, name ? 'ส่งคืนให้ ' + name + ' แล้ว เครื่องนั้นจะรับเองเมื่อเปิดโปรแกรมและมีอินเทอร์เน็ต' : OK.give);
  }
  /** เครื่องหลักเดิมเปิดไม่ได้: บัญชีผู้ดูแล → ตรวจเลขล่าสุดที่ออกจริง → ตั้งเครื่องนี้แทน (กดซ้ำได้ทุกขั้น) */
  async function broken() {
    let info = null, nums = null;
    const s1 = await box({ title: 'เครื่องหลักเดิมเปิดไม่ได้', html: '<p>ใช้เมื่อ ' + esc(holder() || 'เครื่องหลักเดิม') + ' ชำรุดหรือเลิกใช้แล้วเท่านั้น หากเครื่องนั้นยังเปิดได้ ให้กด “ขอเป็นเครื่องหลัก” แทน</p>' + li(['งานที่เครื่องเดิมทำไว้แต่ยังไม่ได้ส่งขึ้นเว็บจะไม่มาที่เครื่องนี้ จนกว่าเครื่องเดิมจะเชื่อมต่ออินเทอร์เน็ตได้อีกครั้ง', 'หากเครื่องเดิมกลับมาใช้ได้ เครื่องนั้นจะหยุดออกเลขเองเมื่อเชื่อมต่ออินเทอร์เน็ต ระหว่างนั้นห้ามออกเลขที่เครื่องเดิม']) +
      '<div class="mc-g"><label class="mc-f">ชื่อผู้ใช้ของผู้ดูแลระบบ<input class="p-in" id="mb-u" autocomplete="off" value="' + (admin() ? esc(S.user.username) : '') + '"></label><label class="mc-f">รหัสผ่าน<input class="p-in" id="mb-p" type="password" autocomplete="off"></label></div>', buttons: [{ label: 'ยกเลิก', value: false }, { label: 'ต่อไป ตรวจเลขล่าสุด', value: true, cls: 'primary' }],
    collect: (bg) => { const u = bg.querySelector('#mb-u').value.trim(), p = bg.querySelector('#mb-p').value; if (!u || !p) return Promise.reject(new Error('ระบุชื่อผู้ใช้และรหัสผ่านของผู้ดูแลระบบ')); return mc('broken_info', { username: u, password: p }).then((r) => { info = r; }); } });
    if (!s1 || !info) return;
    const rows = info.series || [];
    const s2 = await box({ title: 'ยืนยันเลขล่าสุดที่ออกไปแล้ว', wide: true, html: '<p>เทียบกับทะเบียนหรือเอกสารฉบับล่าสุดที่ออกจาก ' + esc((info.holder || {}).name || 'เครื่องเดิม') + ' หากเครื่องเดิมออกเลขไว้มากกว่าที่เว็บมี ให้แก้เป็นเลขล่าสุดจริง เครื่องนี้จะออกเลขต่อจากเลขที่ยืนยัน</p>' +
      (rows.length ? '<table class="jobs mc-t"><thead><tr><th>ชุดเลข</th><th>ปี</th><th class="num">เลขล่าสุดบนเว็บ</th><th class="num">เลขล่าสุดที่ออกจริง</th></tr></thead><tbody>' + rows.map((x, i) => '<tr><td>' + esc(SERIES[x.key] || x.key) + '</td><td>' + esc(x.year) + '</td><td class="num">' + (x.last_no || 'ยังไม่มี') + '</td><td class="num"><input class="p-in" inputmode="numeric" data-no="' + i + '" value="' + x.last_no + '" aria-label="เลขล่าสุดที่ออกจริงของ' + esc(SERIES[x.key] || x.key) + ' ปี ' + esc(x.year) + '"></td></tr>').join('') + '</tbody></table>' : '<p class="muted">เว็บยังไม่มีเลขที่ออกในปีงบประมาณนี้</p>') + '<p class="muted small">ระบบบันทึกชื่อผู้ยืนยันและเวลาไว้บนเว็บ</p>',
    buttons: [{ label: 'ยกเลิก', value: false }, { label: 'ยืนยัน และตั้งเครื่องนี้เป็นเครื่องหลัก', value: true, cls: 'primary' }],
    collect: (bg) => { const a = rows.map((x, i) => ({ key: x.key, year: x.year, web: x.last_no, last_no: bg.querySelector('[data-no="' + i + '"]').value.trim() })), bad = a.find((x) => !/^\d+$/.test(x.last_no) || Number(x.last_no) < x.web); if (bad) return Promise.reject(new Error((SERIES[bad.key] || bad.key) + ' ปี ' + bad.year + ' ต้องเป็นตัวเลข และไม่น้อยกว่า ' + bad.web)); nums = a.map((x) => Object.assign(x, { last_no: Number(x.last_no) })); return true; } });
    if (!s2 || !nums) return;
    const go = () => work('กำลังปลดเครื่องเดิมและรับข้อมูลจากเว็บ อย่าปิดโปรแกรม', async () => { await flush(); return mc('broken', { numbers: nums }); }, OK.take);
    while (!(await go())) { if (!(await box({ title: 'ยังตั้งเครื่องหลักไม่สำเร็จ', html: '<p>' + esc(res.t) + '</p><p class="muted small">เลขที่ยืนยันไว้ยังอยู่ กดลองอีกครั้งได้โดยไม่ต้องกรอกใหม่</p>', buttons: [{ label: 'ปิด', value: false }, { label: 'ลองอีกครั้ง', value: true, cls: 'primary' }] }))) return; }
  }

  // ---------------- เครื่องอื่นขอเป็นเครื่องหลัก (ขึ้นที่เครื่องหลัก) ----------------
  async function asked() {
    const q = S.ask, k = q ? q.device_id + q.at : ''; if (!q || !local() || releasing() || !writes() || askOn === k) return; askOn = k; const end = Math.max(Number(q.seen) || 0, Date.now() - 1000) + 60000; let note = null, t = null;
    const r = await box({ title: (q.name || 'อีกเครื่อง') + ' ขอเป็นเครื่องหลัก', html: '<p>' + (q.by ? 'ผู้ขอ ' + esc(q.by_name || q.by) : '') + (q.note ? ' แจ้งว่า “' + esc(q.note) + '”' : '') + '</p>' + li(['งานที่แก้ไขอยู่จะบันทึกให้ก่อน แล้วส่งข้อมูลทั้งหมดไป', 'หลังส่ง เครื่องนี้กรอกงานเป็นร่างได้ แต่ออกเลขไม่ได้จนกว่าจะได้คืน']) + '<label class="mc-f">หากยังไม่ส่ง แจ้งเหตุผลให้ผู้ขอทราบ (ถ้ามี)<input class="p-in" id="ma-n" maxlength="200"></label><p class="mc-c" id="ma-c" role="timer"></p>',
      buttons: [{ label: 'ยังไม่ส่ง', value: 'no' }, { label: 'ส่งให้', value: 'yes', cls: 'primary' }],
      onOpen: (bg) => { note = bg.querySelector('#ma-n'); const c = bg.querySelector('#ma-c'), b = bg.querySelectorAll('.btns button'); let hold = false; note.addEventListener('input', () => { hold = !!note.value.trim(); });
        const step = async () => { if (!bg.isConnected) return clearInterval(t); if (!S.ask || S.ask.device_id + S.ask.at !== k) { clearInterval(t); b[0].dataset.gone = 1; note.value = '\u0000'; b[0].click(); return; } const n = Math.ceil((end - Date.now()) / 1000); if (hold) { c.textContent = ''; return; } if (n > 0) { c.textContent = 'ส่งให้เองใน ' + n + ' วินาที หากไม่มีผู้ตอบ'; return; } if (await call('docActive').catch(() => 0)) { c.textContent = 'กำลังจัดทำเอกสาร จะส่งให้เมื่อเสร็จ'; return; } clearInterval(t); if (bg.isConnected) b[1].click(); };
        t = setInterval(step, 500); step(); } });
    clearInterval(t); if (note && note.value === '\u0000') return;
    if (r === 'yes') { const ok = await sendTo(q.device_id, q.name); if (!ok) { askOn = ''; A.toast(res ? res.t : 'ส่งไม่สำเร็จ', true); } } else await mc('decline', { note: note ? note.value : '' }).then(() => A.toast('แจ้งผู้ขอแล้วว่ายังไม่ส่ง'), (e) => A.toast(e.message, true));
  }
  const sendTo = (id, name) => work('กำลังส่งข้อมูลให้ ' + name, async () => { if (!(await flush())) throw new Error('ยังบันทึกงานที่แก้ไขไว้ไม่ได้ จึงยังไม่ส่งให้'); return call('mainHandover', id); }, 'ส่งให้ ' + name + ' แล้ว');
  async function rename() {
    const to = M().rename, u = (S.user || {}).username; if (!to || renamed === u) return; renamed = u;
    await box({ title: 'ชื่อผู้ใช้นี้มีผู้ใช้แล้ว', html: '<p>บัญชี <b>' + esc(u) + '</b> ที่สร้างในเครื่องนี้ชื่อซ้ำกับบัญชีของคนอื่นบนเว็บ เลือกชื่อใหม่เพื่อใช้กับเครื่องอื่นได้ งานและรหัสผ่านอยู่ครบ</p><label class="mc-f">ชื่อผู้ใช้ใหม่<input class="p-in" id="mr-u" value="' + esc(to) + '" autocomplete="off"></label>', buttons: [{ label: 'ภายหลัง', value: false }, { label: 'เปลี่ยนชื่อผู้ใช้', value: true, cls: 'primary' }], collect: async (bg) => { await flush(); const v = bg.querySelector('#mr-u').value.trim(); await call('accountRename', v); renamed = ''; await reload(); A.toast('เปลี่ยนชื่อผู้ใช้เป็น ' + v + ' แล้ว ครั้งต่อไปเข้าสู่ระบบด้วยชื่อนี้'); } });
  }
  /** เครื่องนี้เคยเป็นเครื่องหลักและถูกปลดขณะยังมีงานไม่ถึงเว็บ */
  async function lateBox() {
    const l = M().late; if (!l) return;
    const ok = await box({ title: 'เครื่องนี้ไม่ใช่เครื่องหลักแล้ว', wide: true, html: '<p>ผู้ดูแลระบบตั้งเครื่องอื่นเป็นเครื่องหลักแทน ขณะที่เครื่องนี้ยังมีข้อมูลที่ไม่ได้ส่งขึ้นเว็บ ข้อมูลเดิมยังอยู่ในเครื่องนี้ครบ ไม่มีสิ่งใดถูกเขียนทับ</p>' +
      (l.clash.length ? '<h4>เลขที่ออกซ้ำกับเครื่องหลักใหม่</h4><table class="jobs"><thead><tr><th>เลข</th><th>งานของเครื่องนี้</th><th>งานของเครื่องหลักใหม่</th></tr></thead><tbody>' + l.clash.map((c) => '<tr><td>' + esc(c.text) + '</td><td>' + esc(c.mine) + '</td><td>' + esc(c.web) + '</td></tr>').join('') + '</tbody></table><p>แจ้งผู้ดูแลระบบให้เลือกว่างานใดใช้เลขเดิม อีกงานออกเลขใหม่ที่เครื่องหลัก</p>' : '') +
      (l.sent.length ? '<h4>งานที่ส่งให้เครื่องหลักตรวจแล้ว</h4>' + li(l.sent.map((x) => esc((x.no ? x.no + ' ' : '') + x.title + (x.error ? ' (ส่งไม่ได้: ' + x.error + ')' : '')))) : '') + (l.wait ? '<p>งานที่รอส่ง ' + l.wait + ' งาน จะส่งเองเมื่อมีอินเทอร์เน็ต</p>' : '') + (l.stock ? '<p>ใบรับ ใบเบิก หรือครุภัณฑ์ที่บันทึกหลังส่งข้อมูลครั้งสุดท้าย ต้องบันทึกใหม่ที่เครื่องหลัก</p>' : ''), buttons: [{ label: 'ปิดไว้ก่อน', value: false }, { label: 'รับทราบ ไม่ต้องเตือนอีก', value: true, cls: 'primary' }] });
    if (ok) { await mc('late_seen'); await reload(); }
  }

  // ---------------- แถบแจ้งใต้หัวโปรแกรม: ครั้งละหนึ่งเรื่อง สั้น ปิดได้ ----------------
  const today = () => new Date().toDateString(), hid = (n) => closed[n.k] || (n.day && ((A.pref('ntOff') || {})[n.k] === today()));
  function notices() {
    const m = M(), a = [], to = () => A.settings('local'), l = m.late;
    if (multi() && m.taking && !local()) a.push({ k: 'taking', lv: 'warn', t: 'รับข้อมูลเครื่องหลักยังไม่ครบ', b: 'ลองอีกครั้ง', go: () => { to(); ACT.take(); } });
    if (releasing()) a.push({ k: 'rel', lv: 'warn', t: 'กำลังส่งต่อเครื่องหลัก เครื่องนี้หยุดออกเลขไว้จนกว่าเว็บจะยืนยัน', b: 'ดูรายละเอียด', go: to });
    if (S.readOnly && !local()) a.push({ k: 'ro', lv: 'warn', t: 'เครื่องนี้ไม่ใช่เครื่องหลักแล้ว ดูข้อมูลได้อย่างเดียว' });
    if (l && (l.clash.length || l.sent.length || l.stock)) a.push({ k: 'late', lv: 'warn', t: l.clash.length ? 'มีเลขที่ออกจากเครื่องนี้ซ้ำกับเครื่องหลักใหม่ ' + l.clash.length + ' เลข' : 'เครื่องนี้ไม่ใช่เครื่องหลักแล้ว มีข้อมูลที่ต้องตรวจ', b: 'ดูรายการ', go: lateBox });
    if (local() && m.lateIn && A.viewNow() !== 'wish') a.push({ k: 'li' + m.lateIn, lv: 'info', t: 'มีงานจากเครื่องอื่นรอตรวจ ' + m.lateIn + ' งาน', b: 'เปิดดู', go: () => A.setView('wish') });
    if (multi() && !local() && m.rightAt && !m.holder && !m.reserved && !m.taking && (m.can || admin())) a.push({ k: 'none', lv: 'info', t: 'ยังไม่มีเครื่องหลัก จึงยังออกเลขไม่ได้', b: 'ตั้งเครื่องนี้เป็นเครื่องหลัก', go: () => { to(); ACT.take(); } });
    if (local() && !releasing() && S.pushStale) a.push({ k: 'stale', day: 1, lv: 'warn', t: 'ไม่ได้เชื่อมต่อเว็บมา ' + (S.pushStaleDays || 1) + ' วัน ข้อมูลอยู่ในเครื่องนี้ครบ ควรทำสำเนาลงแฟลชไดรฟ์', b: 'ทำสำเนา', go: () => A.settingsDo('pk-go', false) });
    else if (local() && S.lastBackup && Date.now() - new Date(String(S.lastBackup).replace(' ', 'T')) > 3 * 864e5) a.push({ k: 'bk', day: 1, lv: 'warn', t: 'ยังไม่ได้สำรองข้อมูลมาหลายวัน', b: 'สำรองทันที', go: () => A.settingsDo('m-backup') });
    if (m.relogin) a.push({ k: 'enr', lv: 'info', t: 'เข้าสู่ระบบใหม่หนึ่งครั้งขณะมีอินเทอร์เน็ต เพื่อให้เว็บรู้จักเครื่องนี้', b: 'ออกแล้วเข้าใหม่', go: () => $('btn-logout').click() });
    if (S.warning) a.push({ k: 'w' + S.warning, lv: 'warn', t: S.warning });
    if ((S.others || []).length) a.push({ k: 'o' + S.others.join(), day: 1, lv: 'info', t: 'บัญชีนี้เปิดใช้อยู่ที่ ' + S.others.join(' และ ') + ' ด้วย' });
    return a;
  }
  let shownN = null;
  function bar() {
    const el = $('nt'), n = S.screen === 'main' ? notices().find((x) => !hid(x)) : null; shownN = n || null; el.className = 'sbanner ' + (n ? n.lv : 'hidden'); if (!n) return;
    const h = '<span>' + esc(n.t) + '</span>' + (n.b ? '<button type="button" class="sbtn" data-n="go">' + esc(n.b) + '</button>' : '') + '<button type="button" class="nt-x" data-n="x" title="ปิดข้อความนี้" aria-label="ปิดข้อความนี้">×</button>'; if (el.__h !== h) { el.__h = h; el.innerHTML = h; }
  }
  function foot() {
    const b = $('mc-b'); if (S.screen !== 'main') { b.hidden = true; return; } const h = holder(), d = M().drafts || {}, w = (d.wait || 0) + (d.back || 0);
    b.hidden = false; b.textContent = local() ? (releasing() ? 'กำลังส่งต่อเครื่องหลัก' : 'เครื่องหลัก: เครื่องนี้') : (h ? 'เครื่องหลัก: ' + h : multi() && M().rightAt ? 'ยังไม่มีเครื่องหลัก' : 'เครื่องนี้ไม่ใช่เครื่องหลัก') + (d.back ? ' · งานร่างส่งกลับมาให้แก้ ' + d.back : w ? ' · งานร่างรอส่ง ' + d.wait : '');
    b.title = 'เปิด ตั้งค่า > เครื่องหลักและการออกเลข';
  }
  /** ข้อความสถานะการบันทึกมุมขวาล่างของเครื่องที่ไม่ใช่เครื่องหลัก */
  function saved(sv) { return sv === 'err' ? 'บันทึกไม่สำเร็จ' : sv === 'busy' ? 'กำลังบันทึก' : !writes() || S.readOnly ? 'ดูข้อมูลได้อย่างเดียว' : S.draftMode ? 'บันทึกเป็นงานร่าง' : 'บันทึกแล้ว'; }

  function state(s) {
    const was = holder(), wl = local(); S = s; if (wl !== local() && !s.info) $('toast').hidden = true; if (res && !busy && was !== holder() && s.screen === 'main') res = null; bar(); foot(); if (A.viewNow && A.viewNow() === 'set') draw(); if (s.screen !== 'main') { askOn = ''; res = null; $('toast').hidden = true; return; }
    if (s.info && s.info !== infoSeen) { infoSeen = s.info; const at = A.viewNow() === 'set'; if (at && res && !busy) { res = { t: s.info }; draw(); } else if (!(at && busy)) A.toast(s.info, false, 9000); mc('info').catch(() => {}); } else if (!s.info) infoSeen = '';
    window.InboxUI.tick(M()); asked().catch((e) => A.toast(e.message, true)); rename().catch(() => {});
  }
  $('mc').addEventListener('click', (e) => { const b = e.target.closest('[data-mc]'); if (b && !busy) ACT[b.dataset.mc](); });
  $('nt').addEventListener('click', (e) => { const b = e.target.closest('[data-n]'), n = shownN; if (!b || !n) return; if (b.dataset.n === 'x') { closed[n.k] = 1; if (n.day) A.pref('ntOff', Object.assign({}, A.pref('ntOff'), { [n.k]: today() })); bar(); } else n.go(); });
  $('mc-b').onclick = () => A.settings('local');
  window.MainUI = { data: M, state, draw, saved, when, bar, foot, multi, holder, act: (k) => ACT[k](), init: (o) => { reload = o.reload; flush = o.flush; },
    /** เปิดหมวดนี้ในหน้าตั้งค่า: ถามสถานะล่าสุดจากเว็บเบื้องหลัง */
    open: () => { if (!busy) res = null; draw(); if (multi() && !local()) mc('status').then(() => reload()).catch(() => {}); } };
})();
