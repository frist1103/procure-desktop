'use strict';
/* หน้าจอโปรแกรม (D2a: ดูอย่างเดียว) — คุยกับ main ผ่าน window.api */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (Number(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let S = {}; let REF = { ref: null, meta: null }; let selected = ''; let settingsOpen = false; let refVer = '';

async function run(name, ...args) {
  const r = await window.api[name](...args);
  if (!r.ok) { const e = new Error(r.error.message); e.code = r.error.code; throw e; }
  return r.data;
}
async function busy(msg, fn) {
  const t = setTimeout(() => { $('busy-msg').textContent = msg; $('busy').classList.remove('hidden'); }, 200);
  try { showErr(''); return await fn(); } catch (e) { showErr(e.message); return null; }
  finally { clearTimeout(t); $('busy').classList.add('hidden'); }
}
function showErr(m) { $('err').textContent = m || ''; $('err').classList.toggle('hidden', !m); }
function timeAgo(iso) {
  if (!iso) return 'ยังไม่เคยดึงข้อมูล';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  return 'ดึงล่าสุด ' + (s < 60 ? 'เมื่อสักครู่' : s < 3600 ? Math.floor(s / 60) + ' นาทีที่แล้ว' : new Date(iso).toLocaleString('th-TH'));
}

function render(s) {
  S = s;
  const scr = settingsOpen ? 'setup' : s.screen;
  ['setup', 'login', 'must', 'main'].forEach((v) => $('v-' + v).classList.add('hidden'));
  $('v-' + (scr === 'must_change' ? 'must' : scr)).classList.remove('hidden');
  $('envbar').classList.toggle('hidden', s.settings.env !== 'test');
  $('net').textContent = s.online === false ? 'ออฟไลน์' : s.online ? 'ออนไลน์' : '—';
  $('net').className = 'pill ' + (s.online === false ? 'off' : s.online ? 'on' : '');
  const inMain = s.screen === 'main';
  $('lastsync').textContent = inMain ? (s.syncing ? 'กำลังดึงข้อมูล…' : timeAgo(s.lastSync)) : '';
  $('btn-sync').classList.toggle('hidden', !inMain);
  $('btn-sync').disabled = !!s.syncing;
  $('btn-logout').classList.toggle('hidden', !s.user);
  $('who').textContent = s.user ? (s.user.display_name || s.user.username) : '';
  $('warn').textContent = s.warning || ''; $('warn').classList.toggle('hidden', !s.warning);
  if (s.error && !$('err').textContent) showErr(s.error);
  $('s-cancel').classList.toggle('hidden', !s.settings.gatewayUrl);
  if (inMain) refreshMain().catch((e) => showErr('แสดงรายการงานไม่ได้: ' + e.message));
}

async function refreshMain() {
  const r = await run('getRef');
  const v = r.ref ? JSON.stringify([r.ref.builtAt || '', (r.ref.config || {}).fiscal_year_current || '', Object.keys((r.meta || {}).status || {})]) : '';
  REF = r;
  if (v !== refVer) { refVer = v; fillFilters(); }
  renderList();
}
function fillFilters() {
  const st = (REF.meta && REF.meta.status) || {};
  $('f-status').innerHTML = '<option value="">ทุกสถานะ</option>' + Object.keys(st).map((k) => '<option value="' + k + '">' + esc(st[k]) + '</option>').join('');
  const fy = Number((REF.ref && REF.ref.config && REF.ref.config.fiscal_year_current) || 0);
  $('f-fy').innerHTML = '<option value="">ทุกปีงบ</option>' + (fy ? [fy + 1, fy, fy - 1, fy - 2].map((y) => '<option>' + y + '</option>').join('') : '');
}
async function renderList() {
  const rows = await run('listProcs', { q: $('q').value.trim(), status: $('f-status').value, fy: $('f-fy').value });
  const st = (REF.meta && REF.meta.status) || {};
  $('list-info').textContent = rows.length + ' งาน' + (S.user && !(S.user.roles || []).some((x) => ['officer', 'head', 'admin', 'finance'].includes(x)) ? ' (บัญชีนี้ไม่มีสิทธิ์ดูงานแบบเต็ม)' : '');
  $('rows').innerHTML = rows.map((r) => '<div class="r' + (r.proc_id === selected ? ' sel' : '') + '" data-id="' + esc(r.proc_id) + '">' +
    '<div class="t">' + esc(r.subject || '(ยังไม่มีชื่องาน)') + '</div>' +
    '<div class="s"><span>' + esc(r.proc_no ? 'เลขที่ ' + r.proc_no + '/' + r.fiscal_year : r.proc_id) + (r.vendor ? ' · ' + esc(r.vendor) : '') + '</span>' +
    '<span class="st ' + esc(r.status) + '">' + esc(st[r.status] || r.status) + '</span></div></div>').join('') || '<p class="muted">ไม่มีงาน</p>';
}
function nameOf(list, key, val, field) { const l = REF.ref && REF.ref[list]; const x = (Array.isArray(l) ? l : []).find((o) => String(o[key]) === String(val)); return x ? x[field] : ''; }

async function showProc(id) {
  selected = id; renderList();
  const d = await run('getProc', id);
  if (!d) { $('detail').innerHTML = '<p class="muted">ไม่พบงานนี้ในเครื่อง</p>'; return; }
  const p = d.proc; const meta = REF.meta || {}; const st = meta.status || {};
  const order = meta.statusOrder || []; const idx = order.indexOf(p.status);
  const steps = (meta.steps || []).map((s) => '<span class="' + (s.confirmTo && order.indexOf(s.confirmTo) <= idx && idx >= 0 ? 'done' : '') + '">' + s.step + '. ' + esc(s.name) + '</span>').join('');
  const kv = [
    ['รหัสงาน', p.proc_id], ['เลขที่ขอซื้อ', p.proc_no ? p.proc_no + '/' + p.fiscal_year : '—'], ['สถานะ', st[p.status] || p.status],
    ['หน่วยงาน', p.dept || p.responsible_unit], ['โครงการ', p.project_name], ['ผู้ขาย', nameOf('vendors', 'vendor_id', p.vendor_id, 'vendor_name')],
    ['วงเงินรวม', money(p.total_amount) + ' บาท'], ['วันที่รายงานขอซื้อ', p.request_date], ['เลขที่คำสั่งผู้ตรวจรับ', p.inspect_order_no],
    ['แก้ล่าสุด', (p.updated_at || '') + (p.updated_by ? ' โดย ' + p.updated_by : '')]
  ].filter((x) => x[1] !== undefined && x[1] !== '');
  const items = (d.items || []).map((i) => '<tr><td>' + esc(i.line_no) + '</td><td>' + esc(i.description || i.item_name) + '</td><td class="n">' + esc(i.qty) + '</td><td>' + esc(i.unit) +
    '</td><td class="n">' + money(i.unit_price) + '</td><td class="n">' + money(i.amount) + '</td></tr>').join('');
  const com = (d.committees || []).map((c) => '<tr><td>' + esc(c.kind) + '</td><td>' + esc(nameOf('personnel', 'person_id', c.person_id, 'full_name') || c.person_id) + '</td><td>' + esc(c.role_label) + '</td></tr>').join('');
  $('detail').innerHTML = '<h2>' + esc(p.subject || '(ยังไม่มีชื่องาน)') + '</h2>' + (p.status === 'void' ? '<p class="banner err">งานนี้ถูกยกเลิก: ' + esc(p.void_reason) + '</p>' : '') +
    '<div class="steps">' + steps + '</div><div class="kv">' + kv.map((x) => '<div>' + esc(x[0]) + '</div><div>' + esc(x[1]) + '</div>').join('') + '</div>' +
    '<h3>รายการพัสดุ</h3>' + (items ? '<table><tr><th>#</th><th>รายการ</th><th class="n">จำนวน</th><th>หน่วย</th><th class="n">ราคา/หน่วย</th><th class="n">รวม</th></tr>' + items + '</table>' : '<p class="muted">ยังไม่มีรายการ</p>') +
    (com ? '<h3>กรรมการ</h3><table><tr><th>ชุด</th><th>ชื่อ</th><th>ตำแหน่งในกรรมการ</th></tr>' + com + '</table>' : '') +
    '<p class="muted small">รุ่นนี้ (D2a) ดูข้อมูลได้อย่างเดียว การแก้ไขและยืนยันขั้นจะมาในรอบ D2b</p>';
}

function openSettings() {
  settingsOpen = true;
  $('s-url').value = S.settings.gatewayUrl || ''; $('s-device').value = S.settings.deviceName || ''; $('s-clear').checked = !!S.settings.clearOnLogout;
  render(S);
}

$('s-save').onclick = () => busy('กำลังทดสอบลิงก์ประตู…', async () => {
  const s = await run('saveSettings', { gatewayUrl: $('s-url').value.trim(), deviceName: $('s-device').value.trim() || S.settings.deviceName, clearOnLogout: $('s-clear').checked });
  settingsOpen = false; $('s-info').textContent = ''; render(s);
});
$('s-cancel').onclick = () => { settingsOpen = false; render(S); };
$('btn-settings').onclick = openSettings;
$('f-login').onsubmit = (e) => { e.preventDefault(); busy('กำลังเข้าสู่ระบบ…', async () => { const s = await run('login', $('l-user').value.trim(), $('l-pass').value); $('l-pass').value = ''; render(s); }); };
$('f-must').onsubmit = (e) => {
  e.preventDefault();
  if ($('m-new').value !== $('m-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  busy('กำลังบันทึกรหัสใหม่และดึงข้อมูล…', async () => { const s = await run('changePassword', $('m-old').value, $('m-new').value); ['m-old', 'm-new', 'm-new2'].forEach((i) => { $(i).value = ''; }); render(s); });
};
$('btn-sync').onclick = () => busy('กำลังดึงข้อมูล…', () => run('sync', { full: false }));
$('btn-logout').onclick = () => busy('กำลังออกจากระบบ…', async () => { selected = ''; $('detail').innerHTML = '<p class="muted">เลือกงานทางซ้ายเพื่อดูรายละเอียด</p>'; render(await run('logout')); });
$('rows').onclick = (e) => { const r = e.target.closest('.r'); if (r) showProc(r.dataset.id).catch((er) => showErr('เปิดงานไม่ได้: ' + er.message)); };
let qt = null; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(relist, 200); };
const relist = () => renderList().catch((e) => showErr('แสดงรายการงานไม่ได้: ' + e.message));
$('f-status').onchange = relist; $('f-fy').onchange = relist;
document.addEventListener('keydown', (e) => { if (e.key === 'F5' && S.screen === 'main') $('btn-sync').click(); });
setInterval(() => { if (S.screen === 'main' && !S.syncing) $('lastsync').textContent = timeAgo(S.lastSync); }, 30000);

// ---------- อัปเดตโปรแกรม ----------
function renderUpdate(u) {
  const show = { available: 'มีรุ่นใหม่ ' + u.version + ' พร้อมให้อัปเดต (ข้อมูลและการล็อกอินไม่หาย)', downloading: 'กำลังดาวน์โหลดรุ่น ' + u.version + ' … ' + u.percent + '%', ready: 'ดาวน์โหลดรุ่น ' + u.version + ' แล้ว กดเพื่อติดตั้งและเปิดโปรแกรมใหม่', error: u.message }[u.status];
  $('upd').classList.toggle('hidden', !show);
  $('upd-msg').textContent = show || '';
  $('upd-btn').classList.toggle('hidden', !['available', 'ready', 'error'].includes(u.status));
  $('upd-btn').textContent = u.status === 'ready' ? 'ติดตั้งและเปิดใหม่' : u.status === 'error' ? 'ลองอีกครั้ง' : 'อัปเดต';
  $('upd-btn').dataset.st = u.status;
  $('s-ver').textContent = u.current || '';
  $('s-upd-msg').textContent = { checking: 'กำลังตรวจ…', latest: 'เป็นรุ่นล่าสุดแล้ว', available: 'มีรุ่นใหม่ ' + u.version, downloading: 'กำลังดาวน์โหลด ' + u.percent + '%', ready: 'พร้อมติดตั้งรุ่น ' + u.version, error: u.message, dev: u.message }[u.status] || '';
}
$('upd-btn').onclick = () => {
  const st = $('upd-btn').dataset.st;
  if (st === 'ready') run('updateInstall');
  else if (st === 'error') run('updateCheck');
  else run('updateDownload');
};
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
