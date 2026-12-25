'use strict';
/* หน้าจอโปรแกรม: เปิดโปรแกรม ล็อกอิน เมนู ตั้งค่า อัปเดต — งานจัดซื้ออยู่ใน web/job-ui.js
 * กติกาของหน้านี้: อ่านจากเครื่องแล้วแสดงทันที ไม่มีหน้ารอบังจอ · เรื่องเน็ตอยู่ในตั้งค่า > สำหรับผู้ดูแลระบบ เท่านั้น */
const $ = (id) => document.getElementById(id);
const A = window.App;
let S = {}; const local = () => !!(S.standalone || S.mode === 'local'); // ข้อมูลหลักอยู่ในเครื่องแล้ว (0.12 ขึ้นไป)
let settingsOpen = false; let procShown = false; let lastSyncSeen = ''; let booted = false;

async function run(name, ...args) {
  const r = await window.api[name](...args);
  if (!r.ok) { const e = new Error(r.error.message); e.code = r.error.code; throw e; }
  return r.data;
}
/** ระหว่างทำ ปุ่มกดไม่ได้และขึ้นข้อความว่ากำลังทำ ส่วนอื่นของจอยังใช้ได้ */
async function btnBusy(btn, label, fn) {
  if (btn.disabled) return null;
  const old = btn.textContent; btn.disabled = true; btn.textContent = label; A.busyBar(1);
  try { return await fn(); } catch (e) { showErr(e.message); return null; } finally { btn.disabled = false; btn.textContent = old; A.busyBar(-1); }
}
/** ในหน้าทำงาน: แจ้งแล้วหายเอง · หน้าล็อกอิน/ตั้งค่าครั้งแรก: ค้างไว้ให้อ่าน */
function showErr(m) {
  if (m && S.screen === 'main') { A.toast(m, true); m = ''; }
  // ล็อกอิน/ตั้งรหัส: ข้อความอยู่เหนือปุ่มที่เพิ่งกด
  const go = { login: $('f-rec').hidden ? 'l-go' : 'r-go', must_change: 'mu-go' }[S.screen];
  if (go && !settingsOpen) $(go).before($('err')); else $('oberr').after($('err'));
  $('err').textContent = m || ''; $('err').classList.toggle('hidden', !m);
}
const p2 = (n) => String(n).padStart(2, '0');
function when(iso) {
  const d = new Date(iso); if (!iso || isNaN(d)) return '';
  const t = p2(d.getHours()) + ':' + p2(d.getMinutes()), n = new Date(), y = new Date(n.getTime() - 864e5);
  return (d.toDateString() === n.toDateString() ? 'วันนี้ ' : d.toDateString() === y.toDateString() ? 'เมื่อวาน ' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ') + t;
}

// ---------- มุมขวาบน: บันทึกแล้วหรือยัง สำรองล่าสุดเมื่อไร ----------
let sv = 'ok'; let svT = null;
function drawSaved() {
  const el = $('sv'); if (S.screen !== 'main') { el.textContent = ''; return; }
  el.className = sv === 'err' ? 'bad' : '';
  el.textContent = sv === 'err' ? 'บันทึกไม่สำเร็จ' : sv === 'busy' ? 'กำลังบันทึก' : '✓ ' + (local() ? 'บันทึกในเครื่องแล้ว' : 'บันทึกแล้ว') + (S.lastBackup ? ' · สำรองล่าสุด' + when(S.lastBackup) : '');
}
/** busy ขึ้นเมื่อเกินครึ่งวินาที ไม่ให้ข้อความกะพริบทุกครั้งที่พิมพ์ */
A.saved = (s) => { clearTimeout(svT); if (s === 'busy') { svT = setTimeout(() => { sv = 'busy'; drawSaved(); }, 1500); return; } sv = s; drawSaved(); };
const flush = () => (window.ProcUI ? window.ProcUI.flush() : Promise.resolve(true));

/** ส่งข้อมูลอ้างอิงแบบเดียวกับเว็บ (แบบย่อ) ให้หน้างานจัดซื้อ */
async function loadRef() {
  const r = await run('refRaw');
  A.S.ref = r.ref || { config: {} };
  A.S.appVersion = (r.meta && r.meta.version) || '';
  A.S.user = S.user ? { roles: S.user.roles || [], name: S.user.display_name || S.user.username } : null;
  return !!r.ref;
}
A.refresh = () => loadRef().catch(() => {}); // หลังนำเข้ากิจกรรม โปรแกรมดึงข้อมูลให้แล้ว เหลือโหลดเข้าหน้าจอ

// ---------- สลับหน้า: หน้าที่ออกไปยังอยู่ครบ (ที่เลื่อนไว้ ที่พิมพ์ค้างไว้) กลับมาเห็นทันที ----------
/** หน้าเอกสาร: มุมมองและโฟลเดอร์ที่ปักหมุดไว้ จำไว้ในเครื่องนี้ */
window.__docPrefs = (p) => { if (!p) return S.settings.docPrefs || {}; S.settings.docPrefs = Object.assign({}, S.settings.docPrefs, p); run('saveSettings', { docPrefs: S.settings.docPrefs }).catch(() => {}); return S.settings.docPrefs; };
let view = 'proc'; const PAGES = ['proc', 'doc', 'wish', 'reg', 'info', 'quick', 'db'];
// ปุ่มย้อนกลับของทั้งโปรแกรม: จำหน้า แท็บ งาน และที่เลื่อนไว้ ก่อนไปหน้าใหม่ทุกครั้ง
const BACK = []; let restoring = false; let marked = false;
const boxOf = (v, s) => $(v === 'proc' ? 'proc-list' : v === 'reg' ? 'page-' + s : 'page-' + v);
const place = () => { const v = settingsOpen ? 'set' : view, s = v === 'proc' ? window.ProcUI.place() : v === 'reg' ? window.RegUI.tab() : v === 'info' ? window.LinkUI.cur() : '', el = v === 'set' || (v === 'proc' && s !== 'home') ? null : boxOf(v, s); return { k: v + '|' + s, v, s, top: el ? el.scrollTop : 0 }; };
A.mark = () => {
  if (restoring || marked || S.screen !== 'main' || !procShown) return;
  marked = true; setTimeout(() => { marked = false; drawBack(); }, 0); // ไปหน้าเดียวกันหลายจังหวะในคำสั่งเดียว นับครั้งเดียว
  const p = place(); if (BACK.length && BACK[BACK.length - 1].k === p.k) BACK.pop();
  BACK.push(p); if (BACK.length > 60) BACK.shift();
};
function drawBack() { const b = $('nav-back'); b.classList.toggle('hidden', S.screen !== 'main'); b.disabled = S.screen !== 'main' || !BACK.length || (BACK.length === 1 && BACK[0].k === place().k); }
async function goBack() {
  if (S.screen !== 'main') return; const now = place().k; let p = null;
  while (BACK.length && (!p || p.k === now)) p = BACK.pop();
  if (!p || p.k === now) return drawBack();
  restoring = true;
  try {
    if (p.v === 'set') openSettings();
    else {
      if (p.v === 'reg') window.RegUI.go(p.s);
      setView(p.v, p.v === 'info' ? { key: p.s, top: p.top } : undefined);
      const w = p.v === 'proc' ? window.ProcUI.goPlace(p.s) : null; restoring = false; await w;
      if (p.v !== 'info' && !(p.v === 'proc' && p.s !== 'home') && view === p.v) { const el = boxOf(p.v, p.s); if (el && el.scrollTop !== p.top) el.scrollTop = p.top; }
    }
  } finally { restoring = false; drawBack(); }
}
$('nav-back').onclick = goBack;
document.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); const d = $('dx-back'); if (view === 'doc' && !settingsOpen && d && !d.disabled) d.click(); else goBack(); } });
A.goInfo = (key) => { const same = view === 'info' && !settingsOpen && window.LinkUI.cur() === key; if (!same) A.mark(); restoring = true; try { setView('info', { key }); } finally { restoring = false; } };
/** ปักหมุดในหน้าทางลัด: จำไว้ในเครื่องนี้ */
A.pins = () => S.settings.quickPins || [];
A.pinned = (k) => A.pins().some((p) => p.k === k);
A.pin = (k, n) => { const nm = window.LinkUI.name(k) || { n: n || k }; S.settings.quickPins = A.pinned(k) ? A.pins().filter((p) => p.k !== k) : A.pins().concat({ k, n: nm.n }).slice(-30); run('saveSettings', { quickPins: S.settings.quickPins }).catch(() => {}); return A.pinned(k); };
function setView(v, o) {
  if (v !== view || settingsOpen) A.mark();
  const moved = v !== view || settingsOpen; view = v; settingsOpen = false; layout(); if (moved) { const p = $('page-' + v); window.FX.enter(v === 'proc' || v === 'doc' ? [...p.querySelectorAll('#ed-mid, #nw-r, .p-head, .dx-b')].find((x) => x.offsetParent) : p); } // ตารางยาวไม่ขยับทั้งแผ่น (กินแรม)
  if (v === 'doc') window.DocUI.show(); else if (v === 'wish') window.BrandUI.show('wish'); else if (v === 'reg') window.RegUI.show(); else if (v === 'db') window.DbUI.show(); else if (v === 'info') window.LinkUI.show(o && o.key, o && o.top); else if (v === 'quick') window.QuickUI.show(); else if (procShown) window.ProcUI.refresh();
}
function layout() {
  const main = S.screen === 'main', scr = settingsOpen || S.screen === 'setup' ? 'setup' : S.screen === 'must_change' ? 'must' : S.screen;
  ['setup', 'login', 'must', 'main'].forEach((x) => $('v-' + x).classList.toggle('hidden', x !== scr));
  $('v-boot').hidden = true;
  document.body.classList.toggle('in-main', main);
  $('main-nav').classList.toggle('hidden', !main || !(S.user && (S.user.roles || []).some((r) => ['admin', 'officer', 'head', 'finance'].includes(r))));
  const adm = !!(main && S.user && (S.user.roles || []).includes('admin')); $('main-nav').querySelector('[data-view=db]').hidden = !adm; if (view === 'db' && !adm) view = 'proc';
  $('btn-settings').classList.toggle('hidden', !S.screen || S.screen === 'setup' || S.screen === 'must_change');
  $('btn-settings').toggleAttribute('aria-current', settingsOpen);
  PAGES.forEach((p) => { $('page-' + p).hidden = p !== view; });
  document.querySelectorAll('#main-nav button').forEach((b) => { if (b.dataset.view === (view === 'info' ? 'reg' : view) && !settingsOpen) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  // ครั้งแรกที่ยังไม่มีลิงก์ หรือเปิดจากหน้าล็อกอิน: เห็นเฉพาะที่ใช้ได้
  $('set-day').hidden = !main; $('adm-in').hidden = !main; $('adm-db').hidden = !main; $('adm-doc').hidden = !main;
  drawBack(); $('stat').hidden = !main; if (!main) window.StatUI.close();
  if (scr === 'setup' && !main) $('adm').open = true;
  $('set-h').textContent = S.screen === 'setup' ? 'ตั้งค่าครั้งแรก' : 'ตั้งค่า';
}
// กดเมนูเดิมซ้ำขณะเปิดงานอยู่ = กลับหน้ารายการงาน
$('main-nav').onclick = (e) => {
  const b = e.target.closest('[data-view]'); if (!b) return;
  if (b.dataset.view === 'proc' && view === 'proc' && !settingsOpen) return window.ProcUI.home();
  setView(b.dataset.view);
};
function wishCount() { const n = window.BrandUI.waitingCount(); $('wish-n').textContent = n || ''; $('wish-n').hidden = !n; }
window.BrandUI.onLoad(wishCount);

let refBusy = null;
async function showProc() {
  if (refBusy) return refBusy;
  refBusy = (async () => {
    const have = await loadRef();
    if (!have) { if (!procShown) $('page-proc').innerHTML = '<p class="muted first">กำลังเตรียมข้อมูลครั้งแรกในเครื่องนี้ ใช้เวลาสักครู่</p>'; return; }
    if (procShown) return window.ProcUI.refresh();
    procShown = true; $('page-proc').innerHTML = ''; await window.ProcUI.show(); window.BrandUI.load().catch(() => {});
  })().finally(() => { refBusy = null; });
  return refBusy;
}

function render(s) {
  const was = S.screen; S = s;
  if (!booted && s.screen === 'setup' && s.settings.gatewayUrl) return; // ยังเปิดไม่เสร็จ
  A.caps = { log: local(), addVendor: local(), addDept: local(), addItem: local() };
  A.S.isLocal = local(); const ro = !!s.readOnly && s.screen === 'main'; if (A.S.readOnly !== ro) { A.S.readOnly = ro; if (procShown) window.ProcUI.relock(); }
  layout();
  $('envbar').classList.toggle('hidden', s.settings.env !== 'test'); window.FX.set(s.settings.fx !== false);
  $('who').textContent = s.user ? (s.user.display_name || s.user.username) : '';
  $('warn').textContent = s.warning || ''; $('warn').classList.toggle('hidden', !s.warning);
  drawSaved(); drawNet(); drawRecover();
  $('l-notice').textContent = s.notice || ''; $('l-notice').hidden = !s.notice;
  const errs = local() ? [] : s.outboxErrors || [];
  $('oberr-msg').textContent = errs.length ? 'มีงานที่ส่งขึ้นเว็บไม่ได้ ' + errs.length + ' รายการ: ' + errs.map((e) => e.proc_id + ' ' + e.error).join(' | ') : '';
  $('oberr').classList.toggle('hidden', !errs.length);
  if (s.screen !== 'main') {
    if (s.error) showErr(s.error); else if (was !== s.screen) showErr('');
    if (procShown) { procShown = false; window.ProcUI.reset(); window.DocUI.reset(); window.LinkUI.reset(); window.QuickUI.reset(); BACK.length = 0; view = 'proc'; }
    if (was !== s.screen && s.screen === 'login' && !settingsOpen) $('l-user').focus();
    return;
  }
  if (was !== 'main') { showErr(''); settingsOpen = false; $('adm').open = false; layout(); }
  if (!procShown || (s.lastSync !== lastSyncSeen && !s.syncing)) { lastSyncSeen = s.lastSync; showProc().catch((e) => showErr('เปิดหน้างานจัดซื้อไม่ได้: ' + e.message)); }
}
function drawNet() {
  const main = S.screen === 'main';
  if (local()) {
    // ข้อมูลหลักอยู่ในเครื่อง: เว็บเป็นแค่ที่เก็บสำเนา บอกเฉพาะเวลาส่งสำเนา และเตือนเมื่อส่งไม่ได้นาน
    $('net').textContent = S.lastPush ? 'ส่งสำเนาขึ้นเว็บล่าสุด' + when(S.lastPush) : S.remoteLinked === false ? 'ยังไม่ได้ส่งสำเนาขึ้นเว็บ (เข้าสู่ระบบอีกครั้งเมื่อมีอินเทอร์เน็ต)' : '';
    if (window.RegUI) window.RegUI.badge(S.planHold || 0);
    $('lastsync').textContent = ''; $('pending').textContent = S.pushWaiting ? '· มีงานรอส่งสำเนา' : ''; $('net-err').textContent = '';
    $('btn-sync').textContent = 'ส่งสำเนาขึ้นเว็บทันที';
    const bkOld = S.lastBackup && Date.now() - new Date(S.lastBackup) > 3 * 864e5;
    const msg = S.readOnly ? 'กำลังส่งต่อเครื่องหลัก เครื่องนี้หยุดบันทึกงานและออกเลขไว้ก่อน จะยืนยันกับเว็บเองเมื่อมีอินเทอร์เน็ต' : S.pushStale ? 'ส่งสำเนาข้อมูลขึ้นเว็บไม่ได้มา ' + (S.pushStaleDays || 1) + ' วันแล้ว ข้อมูลยังอยู่ครบในเครื่องนี้ เชื่อมต่ออินเทอร์เน็ตแล้วกดส่งสำเนา หรือแจ้งผู้ดูแลระบบ'
      : bkOld ? 'ยังไม่ได้สำรองข้อมูลมาหลายวัน กดสำรองได้ที่ ตั้งค่า > ข้อมูลในเครื่อง' : '';
    $('stale').classList.toggle('hidden', !main || !msg); $('stale-msg').textContent = msg; $('stale-btn').hidden = !S.pushStale;
    $('mig').classList.add('hidden');
    return;
  }
  const ro = S.readOnly && S.readOnly.state === 'released';
  $('stale').classList.toggle('hidden', !main || !ro); $('stale-btn').hidden = true;
  if (ro) $('stale-msg').textContent = 'เครื่องนี้ส่งต่อเครื่องหลักไปเครื่องอื่นแล้ว ดูข้อมูลได้อย่างเดียว';
  $('mig').classList.toggle('hidden', !main || !S.migrateOffer || !!S.pending);
  $('net').textContent = S.online === false ? 'ติดต่อเว็บไม่ได้ขณะนี้' : S.online ? 'ติดต่อเว็บได้' : '';
  $('lastsync').textContent = S.syncing ? '· กำลังรับส่งข้อมูล' : S.lastSync ? '· รับส่งข้อมูลล่าสุด' + when(S.lastSync) : '';
  $('pending').textContent = S.pending ? '· รอส่งขึ้นเว็บ ' + S.pending + ' รายการ' : '';
  $('net-err').textContent = main ? S.error || '' : '';
}
$('stale-btn').onclick = () => btnBusy($('stale-btn'), 'กำลังส่ง…', async () => { await flush(); await run('sync', { full: false, push: true }); S = await run('state'); drawNet(); });
$('mig-btn').onclick = () => { openSettings(); $('adm').open = true; setTimeout(() => { $('adm').scrollIntoView(); if (!$('m-migrate').classList.contains('hidden')) $('m-migrate').click(); }, 300); };

// ---------- ตั้งค่า ----------
/** จากทางลัด: เปิดตั้งค่าตรงหัวข้อนั้นแล้วสั่งให้ เห็นผลข้างปุ่ม */
A.settingsDo = (id, click) => { openSettings(); const b = $(id), d = b.closest('details'); if (d) d.open = true; b.scrollIntoView({ block: 'center' }); if (click !== false) b.click(); else b.focus(); };
A.setView = (v) => setView(v);
function openSettings() {
  if (!settingsOpen) A.mark();
  settingsOpen = true;
  $('s-url').value = S.settings.gatewayUrl || ''; $('s-device').value = S.settings.deviceName || ''; $('s-clear').checked = !!S.settings.clearOnLogout; $('bk-msg').textContent = '';
  $('s-fx').checked = S.settings.fx !== false; layout(); window.FX.enter($('v-setup'));
  if (S.screen === 'main') { showDocInfo(); showMainInfo(); }
}
$('s-fx').onchange = async () => { const v = $('s-fx').checked; window.FX.set(v); S.settings.fx = v; await run('saveSettings', { fx: v }); };
$('btn-settings').onclick = () => { if (settingsOpen) { settingsOpen = false; layout(); } else openSettings(); };
const escLocal = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function thTimeLocal(iso) { const d = new Date(iso); return isNaN(d) ? String(iso || '') : d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }); }
/** ส่วน "ข้อมูลในเครื่อง": สถานะฐานหลักของเครื่อง ผลเทียบจำนวนแถว เลขล่าสุด และสำเนาสำรอง */
async function showMainInfo(msg) {
  try {
    const i = await run('mainInfo');
    const m = i.main, b = i.backups;
    $('bk-status').textContent = b.count ? 'ล่าสุด ' + thTimeLocal(String(b.last.at).replace(' ', 'T')) + ' · มีสำเนา ' + b.count + ' ชุดในเครื่องนี้' : 'ยังไม่มีสำเนาสำรอง';
    $('m-status').textContent = (m.migrated
      ? 'ย้ายข้อมูลลงเครื่องแล้วเมื่อ ' + thTimeLocal(m.migrated_at) + ' · ' + m.tables.length + ' ตาราง ' + m.total_rows + ' แถว · ' + (m.ok ? 'จำนวนแถวตรงกับเซิร์ฟเวอร์ทุกตาราง' : 'มีตารางที่จำนวนแถวไม่ตรง')
      : 'ยังไม่ได้ย้ายข้อมูลลงเครื่อง (จนกว่าจะย้าย งานยังบันทึกผ่านเว็บ และต้องมีอินเทอร์เน็ต)');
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
    $('m-migrate').textContent = i.readOnly ? 'รับกลับมาเป็นเครื่องหลัก (ย้ายข้อมูลลงเครื่องนี้)' : m.migrated ? 'ย้ายข้อมูลทุกตารางลงเครื่องอีกครั้ง' : 'ย้ายข้อมูลทุกตารางลงเครื่อง';
    $('m-hand-box').hidden = !i.canHandover; docRootNow = i.docRoot || '';
    $('m-msg').textContent = msg || (i.loggedIn && !i.canMigrate ? 'ปุ่มย้ายข้อมูลใช้ได้เฉพาะบัญชีผู้ดูแลระบบ' : '');
  } catch (e) { $('m-status').textContent = e.message; }
}
$('m-migrate').onclick = async () => {
  if (!confirm('ย้ายข้อมูลทั้งหมดลงเครื่องนี้?\n\n• หลังย้าย เครื่องนี้เป็นที่เก็บข้อมูลหลัก ทำงาน ออกเลข และเข้าสู่ระบบได้แม้ไม่มีอินเทอร์เน็ต\n• เว็บจะหยุดออกเลขเอง เพื่อไม่ให้เลขซ้ำกับเครื่องนี้ และรับสำเนาจากเครื่องเมื่อมีอินเทอร์เน็ต\n• งานที่ยังรอส่งต้องส่งให้ครบก่อน · ทำครั้งเดียว ใช้เวลาไม่ถึงนาที')) return;
  let msg = '';
  await btnBusy($('m-migrate'), 'กำลังย้ายข้อมูล…', async () => {
    try { const r = await run('mainMigrate'); msg = r.verify.ok ? 'ย้ายเสร็จ จำนวนแถวตรงกับเซิร์ฟเวอร์ทุกตาราง และสำรองไว้แล้ว ขณะนี้ทำงานในเครื่องได้โดยไม่ต้องมีอินเทอร์เน็ต · ไฟล์ Word/PDF ที่ทำไว้ที่เครื่องเดิมไม่ได้ย้ายมาด้วย หากต้องการ คัดลอกโฟลเดอร์เอกสารของเครื่องเดิมมาไว้ที่ ' + (r.docRoot || docRootNow) + ' หรือกดจัดทำเอกสารใหม่จากงานก็ได้' : 'ย้ายเสร็จ แต่มีตารางที่จำนวนแถวไม่ตรง โปรดดูตารางด้านบน'; $('m-force').classList.add('hidden'); S = await run('state'); render(S); }
    catch (e) { msg = 'ย้ายไม่สำเร็จ: ' + e.message; $('m-force').classList.toggle('hidden', !/เครื่องอื่นเป็นเครื่องหลัก|CLAIMED/.test(e.message)); }
  });
  showMainInfo(msg);
};
let docRootNow = '';
$('m-hand').onclick = async () => {
  if (!confirm('ส่งต่อเครื่องหลักไปเครื่องอื่น?\n\n• ส่งสำเนาทั้งหมดขึ้นเว็บก่อน หากส่งไม่ครบจะไม่ส่งต่อ และเครื่องนี้ทำงานได้ตามเดิม\n• ส่งต่อแล้ว เครื่องนี้ดูข้อมูลได้อย่างเดียว ออกเลขไม่ได้ (กันเลขซ้ำ)\n• จากนั้นกด "ย้ายข้อมูลลงเครื่องนี้" ที่เครื่องใหม่ด้วยบัญชีผู้ดูแล\n• ไฟล์ Word/PDF อยู่ที่ ' + docRootNow + ' หากต้องการไฟล์เดิมที่เครื่องใหม่ ให้คัดลอกโฟลเดอร์นี้ไปเอง')) return;
  let msg = '';
  await btnBusy($('m-hand'), 'กำลังส่งสำเนาและส่งต่อ…', async () => {
    try { await flush(); const r = await run('mainHandover'); msg = 'ส่งต่อแล้ว กด "ย้ายข้อมูลลงเครื่องนี้" ที่เครื่องใหม่ได้ · โฟลเดอร์เอกสารของเครื่องนี้: ' + (r.docRoot || docRootNow); }
    catch (e) { msg = e.message; }
  });
  S = await run('state'); if (S.screen !== 'main') settingsOpen = false; render(S); if (S.screen === 'main') showMainInfo(msg);
};
$('m-force').onclick = async () => {
  if (!confirm('ปลดเครื่องหลักเดิม ใช้เฉพาะเมื่อเครื่องเดิมชำรุดจนเปิดไม่ได้\n\n• งานที่เครื่องเดิมทำไว้แต่ยังไม่ได้ส่งขึ้นเว็บ จะไม่ตามมาที่เครื่องนี้\n• หากเครื่องเดิมกลับมาเชื่อมต่ออินเทอร์เน็ต จะล็อกตัวเองเป็นดูอย่างเดียว แต่ถ้าไม่เคยเชื่อมต่ออินเทอร์เน็ตอีก จะยังออกเลขได้ ห้ามใช้เครื่องเดิมทำงานต่อ\n\nปลด แล้วย้ายข้อมูลลงเครื่องนี้ทันที?')) return;
  await btnBusy($('m-force'), 'กำลังปลด…', async () => { try { await run('mainForceRelease'); $('m-force').classList.add('hidden'); $('m-migrate').click(); } catch (e) { showMainInfo('ปลดไม่สำเร็จ: ' + e.message); } });
};
$('m-backup').onclick = async () => {
  await btnBusy($('m-backup'), 'กำลังสำรอง…', async () => { try { await flush(); await run('backupNow'); $('bk-msg').textContent = 'สำรองแล้ว'; } catch (e) { $('bk-msg').textContent = e.message; } });
  showMainInfo();
};
$('m-open').onclick = () => btnBusy($('m-open'), 'กำลังเปิด…', () => run('backupOpen'));
async function showDocInfo(msg) {
  try {
    const d = await run('docInfo');
    $('d-root').textContent = d.root; $('d-pdf').checked = d.pdf;
    $('d-msg').textContent = msg || (d.templates ? 'มีแม่แบบในเครื่อง ' + d.templates + ' แบบ' : 'ยังไม่มีแม่แบบในเครื่อง');
  } catch (e) { $('d-msg').textContent = e.message; }
}
$('d-choose').onclick = () => btnBusy($('d-choose'), 'กำลังเปิด…', () => run('docChooseRoot').then(() => showDocInfo()));
$('d-log').onclick = () => btnBusy($('d-log'), 'กำลังเปิด…', () => run('docOpenLog').then((r) => { if (r === 'none') showDocInfo('ยังไม่มีไฟล์บันทึก (ยังไม่เคยมีข้อผิดพลาด)'); }));
$('d-open').onclick = () => btnBusy($('d-open'), 'กำลังเปิด…', () => run('docOpenRoot'));
$('d-pdf').onchange = () => run('docSetPdf', $('d-pdf').checked).then(() => showDocInfo()).catch((e) => showErr(e.message));
$('d-refresh').onclick = () => btnBusy($('d-refresh'), 'กำลังดึง…', async () => { const n = await run('docRefresh'); showDocInfo('ดึงแม่แบบแล้ว ' + n + ' แบบ'); });
$('s-save').onclick = () => btnBusy($('s-save'), 'กำลังทดสอบ…', async () => {
  $('s-info').textContent = ''; showErr('');
  await flush();
  const s = await run('saveSettings', { gatewayUrl: $('s-url').value.trim(), deviceName: $('s-device').value.trim() || S.settings.deviceName, clearOnLogout: $('s-clear').checked });
  if (s.screen !== 'main') settingsOpen = false;
  render(s); $('s-info').textContent = 'บันทึกแล้ว';
});
$('btn-pass').onclick = () => { const f = $('f-pass'); f.hidden = !f.hidden; $('btn-pass').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('c-old').focus(); };
$('f-pass').onsubmit = (e) => {
  e.preventDefault();
  if ($('c-new').value !== $('c-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  btnBusy(e.target.querySelector('button'), 'กำลังบันทึก…', async () => { await run('changePassword', $('c-old').value, $('c-new').value); e.target.reset(); e.target.hidden = true; A.toast('เปลี่ยนรหัสผ่านแล้ว'); });
};
$('f-login').onsubmit = (e) => { e.preventDefault(); showErr(''); btnBusy($('l-go'), 'กำลังเข้าสู่ระบบ…', async () => { const s = await run('login', $('l-user').value.trim(), $('l-pass').value); $('l-pass').value = ''; render(s); }); };
$('f-must').onsubmit = (e) => {
  e.preventDefault(); showErr('');
  if ($('m-new').value !== $('m-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  btnBusy($('mu-go'), 'กำลังบันทึก…', async () => { const s = await run('changePassword', $('m-old').value, $('m-new').value); ['m-old', 'm-new', 'm-new2'].forEach((i) => { $(i).value = ''; }); render(s); });
};
// ---------- ลืมรหัสผ่าน / รหัสกู้คืน: มีเมื่อบัญชีอยู่ในเครื่อง ----------
const canRecover = () => local() && !!window.api.recoverPassword;
function drawRecover() {
  $('l-forgot').hidden = !canRecover(); $('l-ask').hidden = canRecover(); if (!canRecover()) $('f-rec').hidden = true;
  $('rec-row').hidden = !(local() && window.api.recoveryCodeNew);
  $('rec-need').hidden = !S.needRecoveryCode;
}
$('l-forgot').onclick = () => { const f = $('f-rec'); f.hidden = !f.hidden; $('l-forgot').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) { $('r-user').value = $('l-user').value; $(($('r-user').value ? 'r-code' : 'r-user')).focus(); } };
$('f-rec').onsubmit = (e) => {
  e.preventDefault(); showErr('');
  if ($('r-new').value !== $('r-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  btnBusy($('r-go'), 'กำลังตั้งรหัสใหม่…', async () => { const s = await run('recoverPassword', $('r-user').value.trim(), $('r-code').value.trim(), $('r-new').value); e.target.reset(); e.target.hidden = true; render(s && s.screen ? s : await run('state')); });
};
$('btn-rec').onclick = () => btnBusy($('btn-rec'), 'กำลังออกรหัส…', async () => {
  const r = await run('recoveryCodeNew'), code = typeof r === 'string' ? r : r.code;
  await window.ProcUI.modal({ title: 'รหัสกู้คืนของบัญชีนี้', html: '<p>จดหรือพิมพ์เก็บไว้ในที่ปลอดภัย ใช้ตั้งรหัสผ่านใหม่เมื่อลืม รหัสนี้แสดงครั้งเดียว และรหัสเดิมใช้ไม่ได้แล้ว</p><p class="code">' + A.esc(code) + '</p>', buttons: [{ label: 'จดบันทึกแล้ว', value: true, cls: 'primary' }] });
  S = await run('state'); drawRecover();
});
$('btn-sync').onclick = () => btnBusy($('btn-sync'), local() ? 'กำลังส่งสำเนา…' : 'กำลังรับส่งข้อมูล…', async () => { await flush(); await run('sync', { full: false, push: local() }); S = await run('state'); drawNet(); });
$('btn-logout').onclick = () => btnBusy($('btn-logout'), 'กำลังออก…', async () => {
  if (await run('docActive').catch(() => 0)) throw new Error('กำลังจัดทำเอกสารอยู่ รอให้เสร็จก่อนแล้วจึงออกจากระบบ');
  if (!(await flush())) throw new Error('ยังบันทึกงานที่แก้ไขไว้ไม่ได้ จึงยังไม่ออกจากระบบ');
  settingsOpen = false; render(await run('logout'));
});
$('oberr-btn').onclick = () => btnBusy($('oberr-btn'), 'กำลังใช้ฉบับจากเซิร์ฟเวอร์…', () => run('discardErrors'));
// คีย์ลัดของทั้งโปรแกรม (ใช้ตำแหน่งปุ่ม จึงได้ผลทั้งแป้นไทยและอังกฤษ)
document.addEventListener('keydown', (e) => {
  if (S.screen !== 'main' || document.querySelector('.modal-bg')) return;
  if (e.altKey && !e.ctrlKey && e.key === 'ArrowLeft' && !(view === 'doc' && !settingsOpen)) { e.preventDefault(); return goBack(); }
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || $('main-nav').classList.contains('hidden')) return;
  const go = { KeyK: 'quick', Digit1: 'proc', Digit2: 'doc', Digit3: 'wish', Digit4: 'reg' }[e.code];
  if (go) { e.preventDefault(); setView(go); }
  else if (e.code === 'KeyN' && window.ProcUI.canNew()) { e.preventDefault(); setView('proc'); window.ProcUI.newJob(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'F5' && S.screen === 'main') { e.preventDefault(); if (!$('btn-sync').disabled) $('btn-sync').click(); } });
setInterval(() => { if (S.screen === 'main') { drawSaved(); drawNet(); } }, 60000);
// หลังบันทึก/ยืนยัน: อัปเดตเวลาสำรองและจำนวนงานรอส่ง
window.__afterProcCall = (name) => { if (/Save|Confirm|Void/.test(name)) run('state').then((s) => { S = s; drawSaved(); drawNet(); }).catch(() => {}); };

// ---------- อัปเดตโปรแกรม: ตรวจเองเบื้องหลัง ขึ้นแถบเมื่อพร้อมติดตั้งเท่านั้น ตรวจไม่ได้เพราะไม่มีเน็ต ไม่ต้องบอกคนทำงาน ----------
let laterVersion = '';
function renderUpdate(u) {
  const ready = u.status === 'ready' && laterVersion !== u.version;
  $('upd').classList.toggle('hidden', !ready); $('upd').dataset.v = u.version || '';
  $('upd-msg').textContent = ready ? 'มีโปรแกรมรุ่น ' + u.version + ' พร้อมติดตั้ง ใช้เวลาไม่กี่วินาที ข้อมูลไม่หาย' : '';
  $('s-ver').textContent = u.current || '';
  $('s-upd-msg').textContent = { checking: 'กำลังตรวจ', latest: 'เป็นรุ่นล่าสุดแล้ว', downloading: 'กำลังดาวน์โหลดรุ่น ' + u.version + ' ' + u.percent + '%', ready: 'รุ่น ' + u.version + ' พร้อมติดตั้ง จะติดตั้งให้เมื่อปิดโปรแกรม', offline: 'ตรวจสอบรุ่นใหม่ไม่ได้ เนื่องจากเครื่องนี้ไม่มีอินเทอร์เน็ตขณะนี้ จะลองใหม่โดยอัตโนมัติ', error: /INTERNET|network|ENOTFOUND|ERR_/i.test(u.message || '') ? 'ตรวจสอบรุ่นใหม่ไม่ได้ เนื่องจากเครื่องนี้ไม่มีอินเทอร์เน็ตขณะนี้' : u.message, dev: u.message }[u.status] || '';
}
$('upd-btn').onclick = () => btnBusy($('upd-btn'), 'กำลังติดตั้ง…', async () => {
  if (Notes.active()) throw new Error('กำลังจัดทำเอกสารอยู่ รอให้เสร็จก่อนแล้วจึงติดตั้ง');
  if (!(await flush())) throw new Error('ยังบันทึกงานที่แก้ไขไว้ไม่ได้ จึงยังไม่ติดตั้ง');
  await run('updateInstall');
});
$('upd-later').onclick = () => { laterVersion = $('upd').dataset.v; $('upd').classList.add('hidden'); };
$('s-upd').onclick = () => btnBusy($('s-upd'), 'กำลังตรวจ…', () => run('updateCheck').then(renderUpdate));
window.api.onUpdate(renderUpdate);
run('updateState').then(renderUpdate).catch(() => {});

// ---------- การ์ดแจ้งเตือนมุมขวาล่าง: ออกเอกสารเบื้องหลัง ----------
// กำลังทำ → ได้ Word แล้ว (กำลังทำ PDF) → เอกสารพร้อม / ไม่สำเร็จ · กดการ์ดเพื่อดูไฟล์ เปิดโฟลเดอร์ ส่งขึ้น Drive หรือไปที่งาน
const Notes = (() => {
  const working = {}; const cards = {}; // id → { el, job, timer, hover, open }
  const esc = A.esc;
  const STEP = { 1: 'ขั้นที่ 1', 2: 'ขั้นที่ 2', 3: 'ขั้นที่ 3', 4: 'ขั้นที่ 4', 5: 'ขั้นที่ 5', all: 'รวมเล่มทั้งชุด', shop: 'บัญชีรายการจัดซื้อ' };
  /** ข้อความของระบบเครื่อง → บอกว่าต้องทำอะไร */
  function plainErr(m) {
    m = String(m || '');
    if (/EBUSY|EPERM|EACCES|locked/i.test(m)) return 'ไฟล์เดิมยังเปิดอยู่ใน Word ปิดไฟล์นั้น แล้วกดจัดทำเอกสารอีกครั้ง';
    if (/ENOSPC/i.test(m)) return 'พื้นที่ในเครื่องเต็ม ลบไฟล์ที่ไม่ใช้ แล้วกดจัดทำเอกสารอีกครั้ง';
    if (/ENOENT/i.test(m)) return 'หาโฟลเดอร์เก็บเอกสารไม่พบ ตรวจที่ตั้งค่า หัวข้อเอกสาร';
    return m;
  }
  function head(j) {
    if (j.phase === 'working') return ['⏳', 'กำลังจัดทำเอกสาร…', 'ใช้งานต่อได้ เสร็จแล้วจะแจ้งตรงนี้'];
    if (j.phase === 'word-ready') return ['📄', 'ไฟล์ Word พร้อมแล้ว', 'กำลังจัดทำ PDF' + (j.pdfAll ? ' ได้ ' + (j.pdfDone || 0) + ' จาก ' + j.pdfAll + ' ไฟล์' : ' ต่อเบื้องหลัง…')];
    if (j.phase === 'done') return ['✓', 'เอกสารพร้อมแล้ว', j.note];
    return ['⚠', 'จัดทำเอกสารไม่สำเร็จ', plainErr(j.error)];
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
      (hasFiles ? '<button class="sbtn primary" data-a="files">' + (c.open ? 'ซ่อนรายการ' : 'ดูไฟล์') + '</button>' : '') +
      (j.folderUrl ? '<button class="sbtn" data-a="folder">เปิดโฟลเดอร์</button>' : '') +
      (j.phase === 'done' && hasFiles && j.which !== 'shop' && !local() ? '<button class="sbtn" data-a="up"' + (c.uploading ? ' disabled' : '') + '>' + (c.uploading ? 'กำลังส่ง…' : 'ส่งขึ้น Drive') + '</button>' : '') +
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
      setView('proc'); window.ProcUI.openJob(j.procId, j.which === 'shop' ? undefined : j.which === 'all' ? 0 : Number(j.which)); return remove(j.id);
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
    if (j.phase === 'dropped') { working[j.id] = false; if (c) remove(j.id); return; } // ข้อมูลเปลี่ยนแล้ว มีชุดใหม่มาแทน
    working[j.id] = j.phase === 'working' || j.phase === 'word-ready';
    // เปิดงานนั้นอยู่: ผลขึ้นที่แผงขวาของงานแล้ว ไม่ต้องมีการ์ด (ยกเว้นรวมเล่ม ซึ่งได้ไฟล์แยก และเมื่อทำไม่สำเร็จ)
    const quiet = !c && j.phase !== 'error' && !(j.which === 'all' && j.phase === 'done') && window.ProcUI.isOpen(j.procId) && view === 'proc' && !settingsOpen;
    if (quiet) { if (j.phase === 'done' || j.phase === 'word-ready') window.ProcUI.docsUpdated(j.procId, j.docs || {}, j.folderUrl, j); return; }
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
    if ((j.phase === 'done' || j.phase === 'word-ready') && window.ProcUI && window.ProcUI.docsUpdated) window.ProcUI.docsUpdated(j.procId, j.docs || {}, j.folderUrl, j);
  }
  return { onJob, active: () => Object.values(working).some(Boolean) };
})();
window.api.onDocJob((j) => { Notes.onJob(j); if (j.phase === 'done' || j.phase === 'word-ready') window.DocUI.dirty(); });
window.api.onNotice((m) => A.toast(m, true));
A.openJob = (id, docs) => { setView('proc'); window.ProcUI.openJob(id, docs ? 0 : undefined); };

window.api.onState(render);
(async () => {
  run('appInfo').then((i) => { $('s-ver').textContent = i.version; }).catch(() => {});
  setTimeout(() => { $('boot-msg').hidden = false; }, 500); // เปิดทัน 0.5 วินาทีไม่ต้องขึ้นข้อความ
  const s = await run('start').catch(async (e) => { const x = await run('state'); x.error = x.error || e.message; return x; });
  booted = true; render(s);
  if (S.screen === 'setup') openSettings();
})();
