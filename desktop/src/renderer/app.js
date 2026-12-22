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
async function busy(msg, fn) {
  A.loadShow('shell', msg);
  try { showErr(''); return await fn(); } catch (e) { showErr(e.message); return null; } finally { A.loadHide('shell'); }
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
  $('lastsync').textContent = inMain ? (s.syncing ? 'กำลังดึงข้อมูล…' : timeAgo(s.lastSync)) : '';
  $('btn-sync').classList.toggle('hidden', !inMain); $('btn-sync').disabled = !!s.syncing;
  $('btn-logout').classList.toggle('hidden', !s.user);
  $('who').textContent = s.user ? (s.user.display_name || s.user.username) : '';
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
  if (!inMain) { procShown = false; A.resetCache(); }
}

function openSettings() {
  settingsOpen = true;
  $('s-url').value = S.settings.gatewayUrl || ''; $('s-device').value = S.settings.deviceName || ''; $('s-clear').checked = !!S.settings.clearOnLogout;
  render(S);
  showDocInfo();
}
async function showDocInfo(msg) {
  try {
    const d = await run('docInfo');
    $('d-root').textContent = d.root; $('d-pdf').checked = d.pdf;
    $('d-msg').textContent = msg || (d.templates ? 'มีแม่แบบในเครื่อง ' + d.templates + ' แบบ' : 'ยังไม่มีแม่แบบในเครื่อง (จะดึงให้ตอนออกเอกสารครั้งแรก)');
  } catch (e) { $('d-msg').textContent = e.message; }
}
$('d-choose').onclick = () => run('docChooseRoot').then(() => showDocInfo()).catch((e) => showErr(e.message));
$('d-log').onclick = () => run('docOpenLog').then((r) => { if (r === 'none') showDocInfo('ยังไม่มีไฟล์บันทึก (ยังไม่เคยมีข้อผิดพลาด)'); }).catch((e) => showErr(e.message));
$('d-open').onclick = () => run('docOpenRoot').catch((e) => showErr(e.message));
$('d-pdf').onchange = () => run('docSetPdf', $('d-pdf').checked).then(() => showDocInfo()).catch((e) => showErr(e.message));
$('d-refresh').onclick = () => busy('กำลังดึงแม่แบบเอกสาร…', async () => { const n = await run('docRefresh'); showDocInfo('ดึงแม่แบบแล้ว ' + n + ' แบบ'); });
$('s-save').onclick = () => busy('กำลังทดสอบลิงก์ประตู…', async () => {
  const s = await run('saveSettings', { gatewayUrl: $('s-url').value.trim(), deviceName: $('s-device').value.trim() || S.settings.deviceName, clearOnLogout: $('s-clear').checked });
  settingsOpen = false; render(s);
});
$('s-cancel').onclick = () => { settingsOpen = false; render(S); };
$('btn-settings').onclick = openSettings;
$('f-login').onsubmit = (e) => { e.preventDefault(); busy('กำลังเข้าสู่ระบบ…', async () => { const s = await run('login', $('l-user').value.trim(), $('l-pass').value); $('l-pass').value = ''; render(s); }); };
$('f-must').onsubmit = (e) => {
  e.preventDefault();
  if ($('m-new').value !== $('m-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  busy('กำลังบันทึกรหัสใหม่และดึงข้อมูล…', async () => { const s = await run('changePassword', $('m-old').value, $('m-new').value); ['m-old', 'm-new', 'm-new2'].forEach((i) => { $(i).value = ''; }); render(s); });
};
$('btn-sync').onclick = () => busy('กำลังส่งงานที่ค้างและดึงข้อมูล…', () => run('sync', { full: false }));
$('btn-logout').onclick = () => {
  if (window.ProcUI && window.ProcUI.isDirty && window.ProcUI.isDirty()) return showErr('มีงานที่แก้แล้วยังไม่ได้บันทึก — กดบันทึกก่อนออกจากระบบ');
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
  run('updateInstall');
}
$('upd-m-now').onclick = installNow;
$('upd-m-later').onclick = () => { laterVersion = askedVersion; $('upd-modal').classList.add('hidden'); run('updateState').then(renderUpdate).catch(() => {}); };
$('upd-btn').onclick = () => { if ($('upd-btn').dataset.st === 'ready') installNow(); else run('updateCheck'); };
$('s-upd').onclick = () => run('updateCheck').then(renderUpdate).catch((e) => showErr(e.message));
window.api.onUpdate(renderUpdate);
run('updateState').then(renderUpdate).catch(() => {});

window.api.onState(render);
(async () => {
  run('appInfo').then((i) => { $('ver').textContent = 'รุ่น ' + i.version; }).catch(() => {});
  render(await run('state'));
  await busy('กำลังเปิดโปรแกรม…', async () => render(await run('start')));
  if (S.screen === 'setup') openSettings();
})();
