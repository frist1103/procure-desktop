'use strict';
/* หน้าจอโปรแกรม: ตั้งค่า ล็อกอิน แถบสถานะ อัปเดต — หน้างานจัดซื้อมาจาก web/proc-ui.js (ชุดเดียวกับเว็บ) */
const $ = (id) => document.getElementById(id);
const A = window.App;
let S = {}; let settingsOpen = false; let procShown = false; let lastSyncSeen = ''; let refSig = '';

async function run(name, ...args) {
  const r = await window.api[name](...args);
  if (!r.ok) { const e = new Error(r.error.message); e.code = r.error.code; throw e; }
  return r.data;
}
let shellBusy = false;
/** งานที่ต้องรอ (ล็อกอิน ตั้งค่า ฯลฯ): ขึ้นหน้ารอทันทีที่กด และกดซ้ำระหว่างรอไม่ได้ */
async function busy(msg, fn) {
  if (shellBusy) return null;
  shellBusy = true; A.loadShow('shell', msg, { now: true });
  try { showErr(''); return await fn(); } catch (e) { showErr(e.message); return null; } finally { shellBusy = false; A.loadHide('shell'); }
}
/** ปุ่มที่ไม่ต้องบังจอ: ระหว่างทำ ปุ่มกดไม่ได้และขึ้นข้อความว่ากำลังทำ */
async function btnBusy(btn, label, fn) {
  if (btn.disabled) return null;
  const old = btn.textContent; btn.disabled = true; btn.textContent = label; A.busyBar(1);
  try { return await fn(); } catch (e) { showErr(e.message); return null; } finally { btn.disabled = false; btn.textContent = old; A.busyBar(-1); }
}
function showErr(m) { $('err').textContent = m || ''; $('err').classList.toggle('hidden', !m); }
function timeAgo(iso) {
  if (!iso) return 'ยังไม่เคยดึงข้อมูล';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  return 'ดึงล่าสุด ' + (s < 60 ? 'เมื่อสักครู่' : s < 3600 ? Math.floor(s / 60) + ' นาทีที่แล้ว' : new Date(iso).toLocaleString('th-TH'));
}

/** ส่งข้อมูลอ้างอิงแบบเดียวกับเว็บ (แบบย่อ) ให้หน้างานจัดซื้อ */
async function loadRefForProc() {
  const r = await run('refRaw');
  A.S.ref = r.ref || { config: {} };
  A.S.appVersion = (r.meta && r.meta.version) || '';
  A.S.user = S.user ? { roles: S.user.roles || [], name: S.user.display_name || S.user.username } : null;
}
/** สลับหน้า งานจัดซื้อ / โครงการ (งานที่กำลังแก้ค้างอยู่ไม่หาย) */
let view = 'proc';
function setView(v) {
  view = v;
  $('page-proc').hidden = v !== 'proc'; $('page-plan').hidden = v !== 'plan'; $('page-brand').hidden = v !== 'brand'; $('page-wish').hidden = v !== 'wish';
  document.querySelectorAll('#main-nav button').forEach((b) => { if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (v === 'plan') window.PlanUI.show();
  if (v === 'brand' || v === 'wish') window.BrandUI.show(v);
}
$('main-nav').onclick = (e) => { const b = e.target.closest('[data-view]'); if (b && b.dataset.view !== view) setView(b.dataset.view); };
A.refresh = () => loadRefForProc().catch(() => {}); // หลังนำเข้ากิจกรรม โปรแกรมดึงข้อมูลให้แล้ว เหลือโหลดเข้าหน้าจอ
async function showProc(force) {
  const sig = JSON.stringify([S.lastSync, S.user && S.user.username]);
  if (!procShown || force || sig !== refSig) { await loadRefForProc(); refSig = sig; }
  if (window.ProcUI && !(window.ProcUI.isDirty && window.ProcUI.isDirty())) window.ProcUI.show();
  procShown = true;
}

function render(s) {
  S = s;
  const scr = settingsOpen ? 'setup' : s.screen;
  ['setup', 'login', 'must', 'main'].forEach((v) => $('v-' + v).classList.add('hidden'));
  $('v-' + (scr === 'must_change' ? 'must' : scr)).classList.remove('hidden');
  $('envbar').classList.toggle('hidden', s.settings.env !== 'test');
  $('net').textContent = s.online === false ? 'ออฟไลน์' : s.online ? 'ออนไลน์' : '—';
  $('net').className = 'pill ' + (s.online === false ? 'off' : s.online ? 'on' : '');
  $('pending').textContent = s.pending ? 'ยังไม่ส่ง ' + s.pending + ' รายการ' : ''; $('pending').classList.toggle('hidden', !s.pending);
  const inMain = s.screen === 'main';
  document.body.classList.toggle('in-main', inMain && !settingsOpen);
  $('main-nav').classList.toggle('hidden', !inMain || settingsOpen || !(s.user && (s.user.roles || []).some((r) => ['admin', 'officer', 'head', 'finance'].includes(r))));
  $('lastsync').textContent = inMain ? (s.syncing ? 'กำลังดึงข้อมูล…' : timeAgo(s.lastSync)) : '';
  $('btn-sync').classList.toggle('hidden', !inMain); $('btn-sync').disabled = !!s.syncing;
  $('btn-logout').classList.toggle('hidden', !s.user);
  $('who').textContent = s.user ? (s.user.display_name || s.user.username) : 'เมนู';
  $('warn').textContent = s.warning || ''; $('warn').classList.toggle('hidden', !s.warning);
  const errs = s.outboxErrors || [];
  $('oberr-msg').textContent = errs.length ? 'ส่งขึ้นเซิร์ฟเวอร์ไม่ได้ ' + errs.length + ' รายการ: ' + errs.map((e) => e.proc_id + ' — ' + e.error).join(' | ') : '';
  $('oberr').classList.toggle('hidden', !errs.length);
  if (s.error && !$('err').textContent) showErr(s.error);
  $('s-cancel').classList.toggle('hidden', !s.settings.gatewayUrl);
  if (inMain && !settingsOpen && (!procShown || s.lastSync !== lastSyncSeen) && !s.syncing) {
    lastSyncSeen = s.lastSync;
    showProc().catch((e) => showErr('เปิดหน้างานจัดซื้อไม่ได้: ' + e.message));
  }
  if (!inMain) { if (view !== 'proc') setView('proc'); procShown = false; A.resetCache(); }
}

function openSettings() {
  settingsOpen = true;
  $('s-url').value = S.settings.gatewayUrl || ''; $('s-device').value = S.settings.deviceName || ''; $('s-clear').checked = !!S.settings.clearOnLogout;
  render(S);
  showDocInfo();
  showMainInfo();
}
const escLocal = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function thTimeLocal(iso) { const d = new Date(iso); return isNaN(d) ? String(iso || '') : d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }); }
/** ส่วน "ข้อมูลในเครื่อง": สถานะฐานหลักของเครื่อง ผลเทียบจำนวนแถว เลขล่าสุด และสำเนาสำรอง */
async function showMainInfo(msg) {
  try {
    const i = await run('mainInfo');
    const m = i.main, b = i.backups;
    const bk = b.count ? 'มีสำเนาสำรอง ' + b.count + ' ชุด (เก็บล่าสุด ' + b.keep + ' ชุด) ชุดล่าสุด ' + b.last.at : 'ยังไม่มีสำเนาสำรอง';
    $('m-status').textContent = (m.migrated
      ? 'ย้ายข้อมูลลงเครื่องแล้วเมื่อ ' + thTimeLocal(m.migrated_at) + ' · ' + m.tables.length + ' ตาราง ' + m.total_rows + ' แถว · ' + (m.ok ? 'จำนวนแถวตรงกับเซิร์ฟเวอร์ทุกตาราง' : 'มีตารางที่จำนวนแถวไม่ตรง')
      : 'ยังไม่ได้ย้ายข้อมูลทุกตารางลงเครื่อง (รุ่นนี้ยังบันทึกงานผ่านเซิร์ฟเวอร์เหมือนเดิม)') + ' · ' + bk;
    let h = '';
    if (m.migrated) {
      const bad = m.tables.filter((t) => !t.ok);
      h += '<details' + (bad.length ? ' open' : '') + '><summary>จำนวนแถวแต่ละตาราง (เซิร์ฟเวอร์ / ในเครื่อง)</summary><table class="mini"><tr><th>ตาราง</th><th>เซิร์ฟเวอร์</th><th>ในเครื่อง</th><th></th></tr>' +
        m.tables.map((t) => '<tr><td>' + escLocal(t.name) + '</td><td>' + t.server + '</td><td>' + t.local + '</td><td>' + (t.ok ? '✓' : '✗ ไม่ตรง') + '</td></tr>').join('') + '</table></details>';
      const n = m.numbering;
      h += '<details><summary>เลขล่าสุดที่ออกไปแล้ว</summary><table class="mini"><tr><th>ชุดเลข</th><th>ปี</th><th>ออกแล้ว</th><th>เลขสูงสุด</th></tr>' +
        n.series.map((s) => '<tr><td>' + escLocal(s.series) + '</td><td>' + escLocal(s.year) + '</td><td>' + s.issued + '</td><td>' + escLocal(s.last_text || s.max_no) + '</td></tr>').join('') + '</table>' +
        (n.warnings.length ? '<p class="small">⚠ ' + n.warnings.map(escLocal).join('<br>⚠ ') + '</p>' : '') + '</details>';
    }
    $('m-table').innerHTML = h;
    $('m-migrate').classList.toggle('hidden', !i.canMigrate);
    $('m-migrate').textContent = m.migrated ? 'ย้ายข้อมูลทุกตารางลงเครื่องอีกครั้ง' : 'ย้ายข้อมูลทุกตารางลงเครื่อง';
    $('m-msg').textContent = msg || (i.loggedIn && !i.canMigrate ? 'ปุ่มย้ายข้อมูลใช้ได้เฉพาะบัญชีผู้ดูแลระบบ' : '');
  } catch (e) { $('m-status').textContent = e.message; }
}
$('m-migrate').onclick = async () => {
  if (!confirm('ดึงข้อมูลทุกตารางจากเซิร์ฟเวอร์มาเก็บในเครื่องนี้?\n\nเซิร์ฟเวอร์ไม่ถูกแก้ไข · ถ้าเคยย้ายแล้ว จะสำรองของเดิมในเครื่องก่อนแทนที่')) return;
  let msg = '';
  await btnBusy($('m-migrate'), 'กำลังย้ายข้อมูล…', async () => {
    try { const r = await run('mainMigrate'); msg = r.verify.ok ? 'ย้ายเสร็จ จำนวนแถวตรงกับเซิร์ฟเวอร์ทุกตาราง และสำรองไว้แล้ว' : 'ย้ายเสร็จ แต่มีตารางที่จำนวนแถวไม่ตรง — ดูตารางด้านบน'; }
    catch (e) { msg = 'ย้ายไม่สำเร็จ: ' + e.message; }
  });
  showMainInfo(msg);
};
$('m-backup').onclick = async () => {
  let msg = '';
  await btnBusy($('m-backup'), 'กำลังสำรอง…', async () => { try { await run('backupNow'); msg = 'สำรองแล้ว'; } catch (e) { msg = e.message; } });
  showMainInfo(msg);
};
$('m-open').onclick = () => btnBusy($('m-open'), 'กำลังเปิด…', () => run('backupOpen'));
async function showDocInfo(msg) {
  try {
    const d = await run('docInfo');
    $('d-root').textContent = d.root; $('d-pdf').checked = d.pdf;
    $('d-msg').textContent = msg || (d.templates ? 'มีแม่แบบในเครื่อง ' + d.templates + ' แบบ' : 'ยังไม่มีแม่แบบในเครื่อง (จะดึงให้ตอนออกเอกสารครั้งแรก)');
  } catch (e) { $('d-msg').textContent = e.message; }
}
$('d-choose').onclick = () => btnBusy($('d-choose'), 'กำลังเปิด…', () => run('docChooseRoot').then(() => showDocInfo()));
$('d-log').onclick = () => btnBusy($('d-log'), 'กำลังเปิด…', () => run('docOpenLog').then((r) => { if (r === 'none') showDocInfo('ยังไม่มีไฟล์บันทึก (ยังไม่เคยมีข้อผิดพลาด)'); }));
$('d-open').onclick = () => btnBusy($('d-open'), 'กำลังเปิด…', () => run('docOpenRoot'));
$('d-pdf').onchange = () => run('docSetPdf', $('d-pdf').checked).then(() => showDocInfo()).catch((e) => showErr(e.message));
$('d-refresh').onclick = () => btnBusy($('d-refresh'), 'กำลังดึง…', async () => { const n = await run('docRefresh'); showDocInfo('ดึงแม่แบบแล้ว ' + n + ' แบบ'); });
$('s-save').onclick = () => busy('กำลังทดสอบลิงก์ประตู…', async () => {
  const s = await run('saveSettings', { gatewayUrl: $('s-url').value.trim(), deviceName: $('s-device').value.trim() || S.settings.deviceName, clearOnLogout: $('s-clear').checked });
  settingsOpen = false; render(s);
});
$('s-cancel').onclick = () => { settingsOpen = false; render(S); };
$('btn-settings').onclick = openSettings;
// เมนูผู้ใช้ (มุมขวาบน): ตั้งค่า ตรวจหาอัปเดต ออกจากระบบ
function userMenu(on) { $('user-menu').hidden = !on; $('btn-user').setAttribute('aria-expanded', String(on)); if (on) $('btn-settings').focus(); }
$('btn-user').onclick = (e) => { e.stopPropagation(); userMenu($('user-menu').hidden); };
document.addEventListener('click', () => userMenu(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('user-menu').hidden) { userMenu(false); $('btn-user').focus(); } });
$('btn-update').onclick = () => { openSettings(); $('s-upd').click(); $('s-upd').scrollIntoView({ block: 'center' }); };
$('f-login').onsubmit = (e) => { e.preventDefault(); busy('กำลังเข้าสู่ระบบ…', async () => { const s = await run('login', $('l-user').value.trim(), $('l-pass').value); $('l-pass').value = ''; render(s); }); };
$('f-must').onsubmit = (e) => {
  e.preventDefault();
  if ($('m-new').value !== $('m-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  busy('กำลังบันทึกรหัสใหม่และดึงข้อมูล…', async () => { const s = await run('changePassword', $('m-old').value, $('m-new').value); ['m-old', 'm-new', 'm-new2'].forEach((i) => { $(i).value = ''; }); render(s); });
};
// ดึงข้อมูล: ไม่บังจอ ปุ่มขึ้นว่ากำลังดึง กดซ้ำไม่ได้ (แถบสถานะบอก "กำลังดึงข้อมูล…" อยู่แล้ว)
$('btn-sync').onclick = () => btnBusy($('btn-sync'), '⟳ กำลังดึง…', async () => { showErr(''); await run('sync', { full: false }); });
$('btn-logout').onclick = async () => {
  if (window.ProcUI && window.ProcUI.isDirty && window.ProcUI.isDirty()) return showErr('มีงานที่แก้แล้วยังไม่ได้บันทึก — กดบันทึกก่อนออกจากระบบ');
  if (await run('docActive').catch(() => 0)) return showErr('กำลังทำเอกสารอยู่ — รอให้เสร็จก่อน แล้วค่อยออกจากระบบ');
  busy('กำลังออกจากระบบ…', async () => { render(await run('logout')); });
};
$('oberr-btn').onclick = () => busy('กำลังใช้ฉบับจากเซิร์ฟเวอร์…', () => run('discardErrors'));
document.addEventListener('keydown', (e) => { if (e.key === 'F5' && S.screen === 'main') { e.preventDefault(); $('btn-sync').click(); } });
setInterval(() => { if (S.screen === 'main' && !S.syncing) $('lastsync').textContent = timeAgo(S.lastSync); }, 30000);
// หลังบันทึก/ยืนยัน: อัปเดตจำนวนงานรอส่งบนแถบสถานะ
window.__afterProcCall = (name) => {
  if (!/Save|Confirm|Void/.test(name)) return;
  const before = S.pending || 0;
  run('state').then((s) => { render(s); if (s.pending > before && /Save/.test(name)) A.toast('ออฟไลน์: บันทึกในเครื่องแล้ว จะส่งขึ้นเซิร์ฟเวอร์เองเมื่อกลับมาออนไลน์'); }).catch(() => {});
};

// ---------- อัปเดตโปรแกรม: ตรวจเองตอนเปิดและทุก 1 ชม. ดาวน์โหลดเบื้องหลัง แล้วถามก่อนติดตั้ง ----------
let askedVersion = ''; let laterVersion = '';
const dirtyNow = () => !!(window.ProcUI && window.ProcUI.isDirty && window.ProcUI.isDirty());
function renderUpdate(u) {
  if (u.status === 'ready' && askedVersion !== u.version) { askedVersion = u.version; $('upd-m-ver').textContent = u.version; $('upd-m-dirty').hidden = !dirtyNow(); $('upd-modal').classList.remove('hidden'); }
  const show = { downloading: 'กำลังดาวน์โหลดรุ่นใหม่ ' + u.version + ' เบื้องหลัง … ' + u.percent + '% (ใช้งานต่อได้ตามปกติ)',
    ready: laterVersion === u.version ? 'รุ่น ' + u.version + ' จะติดตั้งให้เองตอนปิดโปรแกรม' : '', error: u.message }[u.status];
  $('upd').classList.toggle('hidden', !show);
  $('upd-msg').textContent = show || '';
  $('upd-btn').classList.toggle('hidden', !['ready', 'error'].includes(u.status));
  $('upd-btn').textContent = u.status === 'ready' ? 'ติดตั้งตอนนี้' : 'ลองอีกครั้ง';
  $('upd-btn').dataset.st = u.status;
  $('s-ver').textContent = u.current || '';
  $('s-upd-msg').textContent = { checking: 'กำลังตรวจ…', latest: 'เป็นรุ่นล่าสุดแล้ว (โปรแกรมตรวจเองตอนเปิดและทุก 1 ชั่วโมง)', downloading: 'กำลังดาวน์โหลด ' + u.percent + '%', ready: 'ดาวน์โหลดรุ่น ' + u.version + ' แล้ว พร้อมติดตั้ง', error: u.message, dev: u.message }[u.status] || '';
}
function installNow() {
  if (dirtyNow()) { $('upd-m-dirty').hidden = false; return showErr('บันทึกงานที่แก้อยู่ก่อนติดตั้งอัปเดต'); }
  if (Notes.active()) return showErr('กำลังทำเอกสารอยู่ — รอให้เสร็จก่อน แล้วค่อยกดติดตั้ง');
  run('updateInstall').catch((e) => showErr(e.message));
}
$('upd-m-now').onclick = installNow;
$('upd-m-later').onclick = () => { laterVersion = askedVersion; $('upd-modal').classList.add('hidden'); run('updateState').then(renderUpdate).catch(() => {}); };
$('upd-btn').onclick = () => { if ($('upd-btn').dataset.st === 'ready') installNow(); else run('updateCheck'); };
$('s-upd').onclick = () => btnBusy($('s-upd'), 'กำลังตรวจ…', () => run('updateCheck').then(renderUpdate));
window.api.onUpdate(renderUpdate);
run('updateState').then(renderUpdate).catch(() => {});

// ---------- การ์ดแจ้งเตือนมุมขวาล่าง: ออกเอกสารเบื้องหลัง ----------
// กำลังทำ → ได้ Word แล้ว (กำลังทำ PDF) → เอกสารพร้อม / ไม่สำเร็จ · กดการ์ดเพื่อดูไฟล์ เปิดโฟลเดอร์ ส่งขึ้น Drive หรือไปที่งาน
const Notes = (() => {
  const cards = {}; // id → { el, job, timer, hover, open }
  const esc = A.esc;
  const STEP = { 1: 'ขั้นที่ 1', 2: 'ขั้นที่ 2', 3: 'ขั้นที่ 3', 4: 'ขั้นที่ 4', 5: 'ขั้นที่ 5', all: 'รวมเล่มทั้งชุด' };
  function head(j) {
    if (j.phase === 'working') return ['⏳', 'กำลังทำเอกสาร…', 'ใช้งานต่อได้เลย เสร็จแล้วจะแจ้งตรงนี้'];
    if (j.phase === 'word-ready') return ['📄', 'ไฟล์ Word พร้อมแล้ว', 'กำลังทำ PDF ต่อเบื้องหลัง…'];
    if (j.phase === 'done') return ['✓', 'เอกสารพร้อมแล้ว', j.note];
    return ['⚠', 'ออกเอกสารไม่สำเร็จ', j.error];
  }
  function fileList(j) {
    const li = (j.files || []).map((f) => '<li><a target="_blank" href="' + esc(f.url) + '">' + esc(f.name) + '</a>' + (f.pdf_url ? ' · <a target="_blank" href="' + esc(f.pdf_url) + '">PDF</a>' : '') + '</li>');
    if (j.combined) li.push('<li><a target="_blank" href="' + esc(j.combined.url) + '"><b>' + esc(j.combined.name) + '</b></a>' + (j.combined.pdf_url ? ' · <a target="_blank" href="' + esc(j.combined.pdf_url) + '">PDF</a>' : '') + '</li>');
    return '<ul class="nl">' + li.join('') + '</ul>';
  }
  function draw(c) {
    const j = c.job, [icon, title, sub] = head(j);
    const busyNow = j.phase === 'working' || j.phase === 'word-ready';
    const hasFiles = (j.files || []).length > 0;
    c.el.className = 'note' + (j.phase === 'done' ? ' ok' : j.phase === 'error' ? ' bad' : '');
    c.el.innerHTML = '<div class="nh">' + (busyNow ? '<span class="spin" aria-hidden="true"></span>' : '<span aria-hidden="true">' + icon + '</span>') +
      '<div style="flex:1;min-width:0"><div class="nt">' + esc(title) + '</div><div class="ns">' + esc((STEP[j.which] || '') + ' · ' + j.title) + '</div>' +
      (sub ? '<div class="ns">' + esc(sub) + '</div>' : '') + (c.upMsg ? '<div class="ns">' + c.upMsg + '</div>' : '') + '</div>' +
      '<button class="nx" data-a="close" title="ปิด" aria-label="ปิด">×</button></div>' +
      (c.open && hasFiles ? fileList(j) : '') +
      '<div class="na">' +
      (hasFiles ? '<button class="sbtn primary" data-a="files">' + (c.open ? 'ซ่อนรายการ' : '📄 ดูเอกสาร') + '</button>' : '') +
      (j.folderUrl ? '<button class="sbtn" data-a="folder">📁 เปิดโฟลเดอร์</button>' : '') +
      (j.phase === 'done' && hasFiles ? '<button class="sbtn" data-a="up"' + (c.uploading ? ' disabled' : '') + '>' + (c.uploading ? '⏳ กำลังส่ง…' : '☁ ส่งขึ้น Drive') + '</button>' : '') +
      '<button class="sbtn" data-a="go">ไปที่งาน</button></div>';
  }
  function arm(c) {
    clearTimeout(c.timer);
    // การ์ดที่เสร็จแล้วหายเองใน 20 วินาที (ถ้าไม่ได้ชี้เมาส์/เปิดรายการอยู่) — การ์ดที่ผิดพลาดค้างไว้จนกดปิด
    if (c.job.phase === 'done' && !c.hover && !c.open && !c.uploading) c.timer = setTimeout(() => remove(c.job.id), 20000);
  }
  function remove(id) { const c = cards[id]; if (!c) return; clearTimeout(c.timer); c.el.remove(); delete cards[id]; }
  function onClick(c, a) {
    const j = c.job;
    if (a === 'close') return remove(j.id);
    if (a === 'files') { c.open = !c.open; draw(c); return arm(c); }
    if (a === 'folder') return window.open(j.folderUrl, '_blank');
    if (a === 'go') {
      const step = j.which === 'all' ? 0 : Number(j.which);
      if (window.ProcUI && window.ProcUI.openJob && window.ProcUI.openJob(j.procId, step)) remove(j.id);
      return;
    }
    if (a === 'up' && !c.uploading) {
      c.uploading = true; c.upMsg = ''; draw(c); arm(c);
      const keys = j.files.map((f) => f.form_key).concat(j.combined ? ['_combined'] : []);
      A.run('apiProcUploadDocs', j.procId, keys).then((u) => {
        c.upMsg = '✓ ส่งขึ้น Drive แล้ว ' + u.count + ' ไฟล์' + (u.folderUrl ? ' · <a target="_blank" href="' + esc(u.folderUrl) + '">เปิดใน Drive</a>' : '');
      }).catch((e) => { c.upMsg = '⚠ ส่งไม่สำเร็จ: ' + esc(e.message); })
        .then(() => { c.uploading = false; draw(c); arm(c); });
    }
  }
  function onJob(j) {
    let c = cards[j.id];
    if (!c) {
      const el = document.createElement('div');
      c = cards[j.id] = { el, job: j };
      el.setAttribute('role', 'status');
      el.addEventListener('mouseenter', () => { c.hover = true; clearTimeout(c.timer); });
      el.addEventListener('mouseleave', () => { c.hover = false; arm(c); });
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) onClick(c, b.getAttribute('data-a')); });
      $('notes').appendChild(el);
    }
    c.job = j; draw(c); arm(c);
    // PDF เสร็จ: อัปเดตลิงก์ในแผงข้างถ้าเปิดงานนั้นอยู่
    if (j.phase === 'done' && window.ProcUI && window.ProcUI.docsUpdated) window.ProcUI.docsUpdated(j.procId, j.docs || {}, j.folderUrl);
  }
  return { onJob, active: () => Object.values(cards).some((c) => c.job.phase === 'working' || c.job.phase === 'word-ready') };
})();
window.api.onDocJob(Notes.onJob);

window.api.onState(render);
(async () => {
  run('appInfo').then((i) => { $('ver').textContent = 'รุ่น ' + i.version; }).catch(() => {});
  render(await run('state'));
  await busy('กำลังเปิดโปรแกรม…', async () => render(await run('start')));
  if (S.screen === 'setup') openSettings();
})();
