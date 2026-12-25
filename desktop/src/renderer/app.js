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
  const go = { login: !$('f-new').hidden ? 'n-go' : $('f-rec').hidden ? 'l-go' : 'r-go', must_change: 'mu-go' }[S.screen];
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
  el.className = sv === 'err' ? 'bad' : ''; if (!local()) { el.textContent = window.MainUI.saved(sv); return; }
  el.textContent = sv === 'err' ? 'บันทึกไม่สำเร็จ' : sv === 'busy' ? 'กำลังบันทึก' : (S.readOnly ? '' : '✓ ') + (S.readOnly ? 'หยุดบันทึกไว้ก่อน' : 'บันทึกในเครื่องแล้ว') + (S.lastBackup ? ' · สำรองล่าสุด' + when(S.lastBackup) : '');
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
let view = 'home'; let setSec = 'doc';
/** ค่าที่จำไว้ในเครื่องนี้ (การพับเมนู มุมมอง): A.pref(ชื่อ) อ่าน · A.pref(ชื่อ, ค่า) บันทึก */
A.pref = (k, v) => { if (v === undefined) return (S.settings || {})[k]; S.settings[k] = v; run('saveSettings', { [k]: v }).catch(() => {}); return v; };
// ---------- ปุ่มย้อนกลับและไปข้างหน้าของทั้งโปรแกรม: จำหน้า ส่วนของหน้า และที่เลื่อนไว้ ก่อนไปที่ใหม่ทุกครั้ง ----------
const Tools = window.Tools, BACK = []; let FWD = []; let restoring = false; let marked = false;
const defOf = (v) => (v === 'home' ? { page: { show: () => window.HomeUI.show() } } : Tools.get(v) || Tools.extra[v] || {}), pageOf = (v) => defOf(v).page || {};
const boxOf = (v, s) => { const g = pageOf(v); return g.box ? g.box(s) : $('page-' + v); };
const place = () => {
  if (settingsOpen) return { k: 'set|' + setSec, v: 'set', s: setSec, top: 0 };
  const g = pageOf(view), s = g.place ? g.place() : '', el = boxOf(view, s); return { k: view + '|' + s, v: view, s, top: el ? el.scrollTop : 0, x: g.keep ? g.keep() : null };
};
const push = (a, p) => { if (a.length && a[a.length - 1].k === p.k) a.pop(); a.push(p); if (a.length > 60) a.shift(); };
A.mark = () => {
  if (restoring || marked || S.screen !== 'main' || !procShown) return;
  marked = true; setTimeout(() => { marked = false; drawBack(); }, 0); // ไปหน้าเดียวกันหลายจังหวะในคำสั่งเดียว นับครั้งเดียว
  push(BACK, place()); FWD = [];
};
const can = (a) => a.length > 1 || (a.length === 1 && a[0].k !== place().k);
function drawBack() { const on = S.screen === 'main'; ['nav-back', 'nav-fwd'].forEach((x) => $(x).classList.toggle('hidden', !on)); $('nav-back').disabled = !on || !can(BACK); $('nav-fwd').disabled = !on || !can(FWD); drawAddr(); }
async function travel(from, to) {
  if (S.screen !== 'main') return; const here = place(); let p = null;
  if (from === BACK && !settingsOpen && pageOf(view).back && pageOf(view).back()) return drawBack(); // หน้าเอกสารกำลังแสดงผลค้นหา: กลับไปที่โฟลเดอร์ก่อน
  while (from.length && (!p || p.k === here.k)) p = from.pop();
  if (!p || p.k === here.k) return drawBack();
  push(to, here); restoring = true;
  try {
    if (p.v === 'set') openSettings(p.s);
    else {
      const g = pageOf(p.v);
      if (p.v === 'info') setView('info', { key: p.s, top: p.top });
      else {
        setView(p.v); const w = g.go ? g.go(p.s, p) : null; restoring = false; await w;
        if (view === p.v && !settingsOpen) { const el = boxOf(p.v, p.s); if (el && el.scrollTop !== p.top) el.scrollTop = p.top; }
      }
    }
  } finally { restoring = false; drawBack(); }
}
const goBack = () => travel(BACK, FWD), goFwd = () => travel(FWD, BACK);
$('nav-back').onclick = goBack; $('nav-fwd').onclick = goFwd; A.back = goBack; A.canBack = () => can(BACK);
document.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); goBack(); } else if (e.button === 4) { e.preventDefault(); goFwd(); } });
A.goInfo = (key) => { const same = view === 'info' && !settingsOpen && window.LinkUI.cur() === key; if (!same) A.mark(); restoring = true; try { setView('info', { key }); } finally { restoring = false; } };
/** ปักหมุดในหน้าแรก: จำไว้ในเครื่องนี้ */
A.pins = () => S.settings.quickPins || [];
A.pinned = (k) => A.pins().some((p) => p.k === k);
A.pin = (k, n) => { const nm = window.LinkUI.name(k) || { n: n || k }; A.pref('quickPins', A.pinned(k) ? A.pins().filter((p) => p.k !== k) : A.pins().concat({ k, n: nm.n }).slice(-30)); return A.pinned(k); };
function setView(v, o) {
  if (v === 'set') return openSettings();
  if (v !== 'home' && !$('page-' + v)) return;
  if (v !== view || settingsOpen) A.mark();
  const moved = v !== view || settingsOpen; view = v; settingsOpen = false; layout(); window.MainUI.bar(); if (moved) { const p = $('page-' + v); window.FX.enter(v === 'proc' || v === 'doc' || v === 'home' ? [...p.querySelectorAll('#ed-mid, #nw-r, .p-head, .dx-b, .hm-a')].find((x) => x.offsetParent) : p); } // ตารางยาวไม่ขยับทั้งแผ่น (กินแรม)
  const g = pageOf(v); if (g.show && (v !== 'proc' || procShown)) g.show(o); drawAddr();
}
/** หน้าที่เปิดอยู่ (คู่มือใช้หาหัวข้อที่ตรงกัน) */
A.viewNow = () => (settingsOpen ? 'set' : view === 'info' ? 'reg' : view);

// ---------- แถบที่อยู่ ----------
/** ช่วงของที่อยู่: หน้าแรก › เครื่องมือ › ส่วนของหน้า · ลูกศรหลังช่วงที่มีหน้าย่อย กดเลือกได้โดยไม่ต้องกลับหน้าแรก */
function segs() {
  const v = settingsOpen ? 'set' : view, t = Tools.get(v === 'info' ? 'reg' : v), g = pageOf(v), out = [{ t: 'หน้าแรก', home: 1, go: () => setView('home'), menu: () => Tools.list().map((x) => ({ t: x.name, html: Tools.icon(x.id, 'sm1'), key: x.key, on: undefined, dis: false, go: () => Tools.open(x.id) })) }];
  if (v === 'home') return out;
  if (t) out.push({ t: t.name, go: v === 'set' ? () => {} : v === 'info' ? () => setView('reg') : () => { if (g.front) g.front(); else if (view !== t.id || settingsOpen) setView(t.id); }, menu: v === 'set' ? setMenu : (v === 'info' ? pageOf('reg') : g).menu || (v === 'info' || v === 'reg' ? () => window.RegUI.menu() : null) });
  else if (Tools.extra[v]) out.push({ t: Tools.extra[v].t(), go: () => {} });
  const c = v === 'set' ? [{ t: SETS.find((x) => x[0] === setSec)[1] }] : g.crumbs ? g.crumbs() || [] : [];
  return out.concat(c.filter((x) => x && x.t));
}
let SEG = [];
function drawAddr() {
  const on = S.screen === 'main'; $('addr').classList.toggle('hidden', !on); if (!on) return; SEG = segs();
  const home = '<svg class="xl" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>';
  const h = SEG.map((x, i) => '<button type="button" class="sg1' + (x.home ? ' sgh' : '') + '" data-s="' + i + '"' + (i === SEG.length - 1 ? ' aria-current="page"' : '') + ' title="' + escLocal(x.t) + '">' + (x.home ? home + (SEG.length === 1 ? '<span>หน้าแรก</span>' : '') : '<span>' + escLocal(x.t) + '</span>') + '</button>' +
    (x.menu ? '<button type="button" class="sgm" data-m="' + i + '" aria-haspopup="menu" title="' + (x.home ? 'เลือกเครื่องมือ' : 'เลือกหน้าย่อยของ' + escLocal(x.t)) + '" aria-label="' + (x.home ? 'เลือกเครื่องมือ' : 'เลือกหน้าย่อยของ' + escLocal(x.t)) + '"><svg class="xl" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' : i < SEG.length - 1 ? '<i aria-hidden="true">›</i>' : '')).join('');
  const n = $('addr-n'); if (n.__h !== h) { n.__h = h; n.innerHTML = h; n.scrollLeft = n.scrollWidth; }
}
A.crumb = () => { if (!restoring) drawAddr(); };
$('addr-n').onclick = (e) => {
  const m = e.target.closest('[data-m]'), b = e.target.closest('[data-s]');
  if (m) { e.stopPropagation(); return A.pop(SEG[m.dataset.m].menu(), { el: m, keys: !e.detail }); }
  if (b) { const x = SEG[b.dataset.s]; if (x.go) x.go(); }
};
function editAddr(on) {
  const i = $('addr-i'), n = $('addr-n'); if (on === !i.hidden) return; n.hidden = on; i.hidden = !on;
  if (on) { const g = settingsOpen ? {} : pageOf(view); i.value = g.path ? g.path() : SEG.slice(SEG.length > 1 ? 1 : 0).map((x) => x.t).join(' › '); i.focus(); i.select(); }
}
$('addr').onclick = (e) => { if (!e.target.closest('button') && $('addr-i').hidden) editAddr(true); };
/** พิมพ์ที่อยู่: ชื่อเครื่องมือ เลขที่งาน (20/2570) หรือที่อยู่โฟลเดอร์ · อย่างอื่น = ค้นหาจากหน้าแรก */
async function goAddr(t) {
  t = t.trim(); if (!t || t === 'หน้าแรก') return setView('home');
  const tool = Tools.list().find((x) => x.name === t.split(/\s*[›>]\s*/)[0]), no = t.match(/^(?:เลขที่\s*)?(\d{1,4})\s*\/\s*(\d{4})$/), path = /^([A-Za-z]:|\\\\|\/|file:)/i.test(t), docOn = view === 'doc' && !settingsOpen;
  if (path || (docOn && !no && !(tool && tool.name === t))) { if (!docOn) setView('doc'); return pageOf('doc').goText(t); }
  if (no) { const j = window.ProcUI.jobs().find((x) => window.ProcUI.docNo(x) === Number(no[1]) + '/' + no[2]); if (!j) throw new Error('ไม่พบงานเลขที่ ' + Number(no[1]) + '/' + no[2]); return docOn ? window.DocUI.job(j.proc_id) : A.openJob(j.proc_id); }
  if (tool) return Tools.open(tool.id);
  setView('home'); window.HomeUI.find(t);
}
$('addr-i').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = $('addr-i').value; Promise.resolve().then(() => goAddr(v)).then(() => editAddr(false)).catch((x) => { showErr(x.message); $('addr-i').select(); }); } else if (e.key === 'Escape') { e.stopPropagation(); editAddr(false); } };
$('addr-i').onblur = () => editAddr(false);
A.editAddr = () => editAddr(true);

function layout() {
  const main = S.screen === 'main', scr = settingsOpen || S.screen === 'setup' ? 'setup' : S.screen === 'must_change' ? 'must' : S.screen;
  ['setup', 'login', 'must', 'main'].forEach((x) => $('v-' + x).classList.toggle('hidden', x !== scr));
  $('v-boot').hidden = true;
  document.body.classList.toggle('in-main', main); $('brand').classList.toggle('hidden', main);
  $('btn-me').classList.toggle('hidden', !main); $('btn-me').toggleAttribute('aria-current', view === 'me' && !settingsOpen);
  if (main && view !== 'home' && !['info', 'me'].includes(view) && !Tools.can(view)) view = 'home';
  $('btn-settings').classList.toggle('hidden', S.screen !== 'login');
  $('btn-settings').toggleAttribute('aria-current', settingsOpen);
  document.querySelectorAll('#v-main > .page').forEach((p) => { p.hidden = p.id !== 'page-' + view; });
  drawSet(); drawBack(); $('stat').hidden = !main; if (!main) window.StatUI.close();
  $('set-h').textContent = S.screen === 'setup' ? 'ตั้งค่าครั้งแรก' : 'ตั้งค่า'; $('set-h').hidden = main;
}
window.BrandUI.onLoad(() => { if (view === 'home' && procShown) window.HomeUI.redraw(); });
$('btn-me').onclick = () => { if (view === 'me' && !settingsOpen) return goBack(); setView('me'); };

let refBusy = null;
async function showProc() {
  if (refBusy) return refBusy;
  refBusy = (async () => {
    const have = await loadRef();
    if (!have) { if (!procShown) $('page-home').innerHTML = '<p class="muted first">กำลังเตรียมข้อมูลครั้งแรกในเครื่องนี้ ใช้เวลาสักครู่</p>'; return; }
    if (procShown) { await window.ProcUI.refresh(); if (view === 'home') window.HomeUI.redraw(); return; }
    procShown = true; $('page-proc').innerHTML = ''; await window.ProcUI.show(); if (view === 'home' && !settingsOpen) window.HomeUI.show(); drawBack(); window.BrandUI.load().catch(() => {});
  })().finally(() => { refBusy = null; });
  return refBusy;
}

const S0 = {};
function render(s) {
  const was = S.screen; S = s;
  if (!booted && s.screen === 'setup' && s.settings.gatewayUrl) return; // ยังเปิดไม่เสร็จ
  A.caps = { log: local(), addVendor: local(), addDept: local(), addItem: local() };
  A.S.isLocal = local(); A.S.view = !local() && !!(s.machine && s.machine.view); const dm = !!s.draftMode && s.screen === 'main', dk = local() + '|' + dm + '|' + A.S.view, turned = A.S.dk !== undefined && A.S.dk !== dk; A.S.dk = dk; A.S.draftMode = dm; A.S.mainName = window.MainUI && s.machine && s.machine.holder ? s.machine.holder.name : ''; const ro = !!s.readOnly && s.screen === 'main'; if (A.S.readOnly !== ro) { A.S.readOnly = ro; if (procShown) window.ProcUI.relock(); }
  layout();
  $('envbar').classList.toggle('hidden', s.settings.env !== 'test'); window.FX.set(s.settings.fx !== false);
  drawUser();
  drawSaved(); drawNet(); drawRecover(); drawDev(); if (window.MainUI) window.MainUI.state(s); if (turned && s.screen === 'main' && procShown) turnedMain(); else { const ds = JSON.stringify((s.machine || {}).drafts || 0) + s.lastSync; if (s.draftMode && procShown && S0.ds !== ds) window.ProcUI.drafts(); S0.ds = ds; }
  $('l-notice').textContent = s.notice || ''; $('l-notice').hidden = !s.notice;
  const errs = local() ? [] : s.outboxErrors || [];
  $('oberr-msg').textContent = errs.length ? 'มีงานที่ส่งขึ้นเว็บไม่ได้ ' + errs.length + ' รายการ: ' + errs.map((e) => e.proc_id + ' ' + e.error).join(' | ') : '';
  $('oberr').classList.toggle('hidden', !errs.length);
  if (s.screen !== 'main') {
    if (s.error) showErr(s.error); else if (was !== s.screen) showErr('');
    if (procShown) { procShown = false; window.ProcUI.reset(); window.DocUI.reset(); window.LinkUI.reset(); window.HomeUI.reset(); Tools.all().forEach((t) => { if (t.page && t.page.reset) t.page.reset(); }); BACK.length = 0; FWD = []; view = 'home'; setSec = 'doc'; A.unpop(); }
    if (was !== s.screen && s.screen === 'must_change' && S0.pw) { $('m-old').value = S0.pw; $('m-old-l').hidden = true; $('m-new').focus(); }
    if (was !== s.screen && s.screen === 'login') { devMsg = null; openNew(false); openHelp(false); showPw(false); $('m-old').value = ''; $('m-old-l').hidden = false; if (!$('l-user').value) $('l-user').value = s.settings.lastUser || ''; focusLogin(); }
    return;
  }
  if (was !== 'main') { showErr(''); settingsOpen = false; layout(); }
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
    $('mig').classList.add('hidden');
    return;
  }
  $('mig').classList.toggle('hidden', !main || !S.migrateOffer || !!S.pending);
  $('net').textContent = S.online === false ? 'ติดต่อเว็บไม่ได้ขณะนี้' : S.online ? 'ติดต่อเว็บได้' : '';
  $('lastsync').textContent = S.syncing ? '· กำลังรับส่งข้อมูล' : S.lastSync ? '· รับส่งข้อมูลล่าสุด' + when(S.lastSync) : '';
  $('pending').textContent = S.pending ? '· รอส่งขึ้นเว็บ ' + S.pending + ' รายการ' : '';
  $('net-err').textContent = main ? S.error || '' : '';
}
$('mig-btn').onclick = () => { openSettings('local'); setTimeout(() => { if (!$('m-migrate').classList.contains('hidden')) $('m-migrate').click(); }, 300); };

// ---------- ตั้งค่า ----------
/** หมวดของหน้าตั้งค่า (เมนูซ้าย) */
const SETS = [['doc', 'เอกสาร', 'd'], ['backup', 'สำรองข้อมูล', 'd'], ['screen', 'หน้าจอ', 'd'], ['prog', 'โปรแกรม', 'd'], ['local', 'เครื่องหลักและการออกเลข', 'd'], ['web', 'เชื่อมกับเว็บ', 'a'], ['tpl', 'แม่แบบเอกสารและไฟล์บันทึก', 'a']];
function drawSet() {
  const main = S.screen === 'main', sec = main ? setSec : 'web'; // ครั้งแรกที่ยังไม่มีลิงก์ หรือเปิดจากหน้าล็อกอิน: เห็นเฉพาะที่ใช้ได้
  $('set-l').hidden = !main; $('adm-in').hidden = !main; $('pk-box').hidden = !local();
  document.querySelectorAll('#set-r [data-sec]').forEach((x) => { x.hidden = x.dataset.sec !== sec; });
  if (main) A.side($('set-l'), 'set', [['d', 'การใช้งาน'], ['a', 'สำหรับผู้ดูแลระบบ']].filter((g) => g[0] === 'd' || A.has('admin') || SETS.some((x) => x[0] === setSec && x[2] === 'a')).map((g) => ({ id: g[0], h: g[1], items: SETS.filter((x) => x[2] === g[0]).map((x) => ({ t: x[1], on: x[0] === setSec, at: 'data-set="' + x[0] + '"' })) })));
}
const setMenu = () => SETS.filter((x) => x[2] === 'd' || A.has('admin')).map((x) => ({ t: x[1], on: x[0] === setSec, go: () => openSettings(x[0]) }));
$('set-l').onclick = (e) => { const b = e.target.closest('[data-set]'); if (b) openSettings(b.dataset.set); };
/** จากหน้าแรกหรือช่องค้นหา: เปิดตั้งค่าตรงหมวดนั้นแล้วสั่งให้ เห็นผลข้างปุ่ม */
A.settingsDo = (id, click) => { const b = $(id); openSettings(b.closest('[data-sec]').dataset.sec); b.scrollIntoView({ block: 'center' }); if (click !== false) b.click(); else b.focus(); };
A.setView = (v, o) => setView(v, o); A.settings = (sec) => openSettings(sec);
function openSettings(sec) {
  const was = settingsOpen; if (!was || (sec && sec !== setSec)) A.mark();
  settingsOpen = true; if (sec) setSec = sec;
  layout(); if (S.screen === 'main' && setSec === 'local') window.MainUI.open(); $('set-r').scrollTop = 0; window.FX.enter(was ? $('set-r') : $('v-setup')); if (was) return;
  $('s-url').value = S.settings.gatewayUrl || ''; $('s-device').value = S.settings.deviceName || ''; $('s-clear').checked = !!S.settings.clearOnLogout; $('bk-msg').textContent = $('pk-msg').textContent = '';
  $('s-fx').checked = S.settings.fx !== false;
  if (S.screen === 'main') { showDocInfo(); showMainInfo(); drawPack(); }
}
$('s-fx').onchange = async () => { const v = $('s-fx').checked; window.FX.set(v); S.settings.fx = v; await run('saveSettings', { fx: v }); };
$('btn-settings').onclick = () => { if (settingsOpen) { settingsOpen = false; layout(); } else openSettings(); };

// ---------- บัญชีของฉัน (กดชื่อผู้ใช้มุมขวาบน) ----------
/** เครื่องนี้เพิ่งเป็นหรือเลิกเป็นเครื่องหลัก: หน้าที่เปิดค้างไว้อ่านข้อมูลใหม่ ปุ่มที่ใช้ไม่ได้แล้วหายไป */
async function turnedMain() {
  Tools.all().forEach((t) => { if (t.page && t.page.reset && !['proc', 'doc', 'wish', 'reg'].includes(t.id)) t.page.reset(); }); await loadRef().catch(() => {}); window.ProcUI.relock(); await window.ProcUI.refresh().catch(() => {}); await window.ProcUI.turned(); window.BrandUI.load().catch(() => {});
  layout(); const g = pageOf(view); if (!settingsOpen && g.show && view !== 'proc') g.show(); if (settingsOpen) showMainInfo($('m-msg').textContent); window.HomeUI.redraw();
}
window.MainUI.init({ reload: async () => { S = await run('state'); render(S); if (settingsOpen) showMainInfo($('m-msg').textContent); }, flush });
const ROLE = { admin: 'ผู้ดูแลระบบ', officer: 'เจ้าหน้าที่พัสดุ', head: 'หัวหน้าเจ้าหน้าที่พัสดุ', finance: 'เจ้าหน้าที่การเงิน', teacher: 'ครู', viewer: 'ดูข้อมูลอย่างเดียว' };
/** ตัวอักษรในวงกลม: พยัญชนะตัวแรกของชื่อ ไม่นับคำนำหน้า */
const initial = (n) => { const t = String(n || '').replace(/^(นางสาว|นาง|นาย|น\.ส\.|ว่าที่\s*ร\.?ต\.?|ครู|ดร\.)\s*/, ''), m = t.match(/[ก-ฮA-Za-z0-9]/); return m ? m[0].toUpperCase() : '?'; };
function drawUser() {
  const u = S.user; if (!u) return; const n = u.display_name || u.username;
  $('me-n').textContent = n; $('me-a').textContent = $('me-big').textContent = initial(n); $('who').textContent = n;
  $('me-sub').textContent = (u.roles || []).map((r) => ROLE[r] || r).join(' · ');
}
A.drawMe = () => {
  const u = S.user || {}, ed = local() && !S.readOnly; $('me-name').value = u.display_name || u.username || ''; $('me-name').disabled = !ed; $('me-save').hidden = !ed; $('me-save').disabled = true;
  $('me-msg').textContent = ed ? '' : S.readOnly ? 'เครื่องนี้ดูข้อมูลได้อย่างเดียว' : 'แก้ชื่อได้ที่เครื่องหลัก';
  $('me-f').innerHTML = [['ชื่อผู้ใช้', u.username], ['บทบาท', (u.roles || []).map((r) => ROLE[r] || r).join(' · ') + ' (ผู้ดูแลระบบเป็นผู้กำหนด)'], ['เครื่องที่ใช้', S.settings.deviceName]].filter((x) => x[1]).map((x) => '<div><dt>' + x[0] + '</dt><dd>' + escLocal(x[1]) + '</dd></div>').join('');
};
$('me-name').oninput = () => { $('me-save').disabled = !$('me-name').value.trim() || $('me-name').value.trim() === (S.user.display_name || ''); $('me-msg').textContent = ''; };
$('f-me').onsubmit = (e) => {
  e.preventDefault();
  btnBusy($('me-save'), 'กำลังบันทึก…', async () => { S = await run('setDisplayName', $('me-name').value.trim()); drawUser(); if (A.S.user) A.S.user.name = S.user.display_name; }).then(() => { A.drawMe(); $('me-msg').textContent = 'บันทึกแล้ว'; });
};
const escLocal = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function thTimeLocal(iso) { const d = new Date(iso); return isNaN(d) ? String(iso || '') : d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }); }
/** ส่วน "ข้อมูลในเครื่อง": สถานะฐานหลักของเครื่อง ผลเทียบจำนวนแถว เลขล่าสุด และสำเนาสำรอง */
async function showMainInfo(msg) {
  try {
    const i = await run('mainInfo');
    const m = i.main, b = i.backups;
    $('bk-status').textContent = b.count ? 'ล่าสุด ' + thTimeLocal(String(b.last.at).replace(' ', 'T')) + ' · มีสำเนา ' + b.count + ' ชุดในเครื่องนี้' : 'ยังไม่มีสำเนาสำรอง'; if (!local()) $('bk-status').textContent += ' · ข้อมูลหลักสำรองที่เครื่องหลัก' + (A.S.mainName ? ' (' + A.S.mainName + ')' : '');
    $('m-status').textContent = (m.migrated
      ? 'ย้ายข้อมูลลงเครื่องแล้วเมื่อ ' + thTimeLocal(m.migrated_at) + ' · ' + m.tables.length + ' ตาราง ' + m.total_rows + ' แถว · ' + (m.ok ? 'จำนวนแถวตรงกับเซิร์ฟเวอร์ทุกตาราง' : 'มีตารางที่จำนวนแถวไม่ตรง')
      : 'ยังไม่ได้ย้ายข้อมูลลงเครื่อง (จนกว่าจะย้าย งานยังบันทึกผ่านเว็บ และต้องมีอินเทอร์เน็ต)');
    let h = '';
    if (m.migrated) {
      const bad = m.tables.filter((t) => !t.ok);
      h += '<details' + (bad.length ? ' open' : '') + '><summary>จำนวนข้อมูลที่รับจากเว็บครั้งล่าสุด</summary><table class="mini"><tr><th>ตาราง</th><th>บนเว็บ</th><th>ในเครื่อง</th><th></th></tr>' +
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
    try { const r = await run('mainMigrate'); msg = r.verify.ok ? 'ย้ายเสร็จ จำนวนแถวตรงกับเซิร์ฟเวอร์ทุกตาราง และสำรองไว้แล้ว ขณะนี้ทำงานในเครื่องได้โดยไม่ต้องมีอินเทอร์เน็ต · เอกสาร แฟ้มแนบ และสมุดบันทึกของเครื่องเดิมย้ายด้วยแฟลชไดรฟ์: ทำสำเนาที่เครื่องเดิม แล้วกด “นำสำเนาเข้าเครื่องนี้” ที่ ตั้งค่า > สำรองข้อมูล' : 'ย้ายเสร็จ แต่มีตารางที่จำนวนแถวไม่ตรง โปรดดูตารางด้านบน'; $('m-force').classList.add('hidden'); S = await run('state'); render(S); }
    catch (e) { msg = 'ย้ายไม่สำเร็จ: ' + e.message; $('m-force').classList.toggle('hidden', !/เครื่องอื่นเป็นเครื่องหลัก|CLAIMED/.test(e.message)); }
  });
  showMainInfo(msg);
};
let docRootNow = '';
$('m-hand').onclick = async () => {
  if (!confirm('ส่งต่อเครื่องหลักไปเครื่องอื่น?\n\n• ส่งสำเนาทั้งหมดขึ้นเว็บก่อน หากส่งไม่ครบจะไม่ส่งต่อ และเครื่องนี้ทำงานได้ตามเดิม\n• ส่งต่อแล้ว เครื่องนี้ดูข้อมูลได้อย่างเดียว ออกเลขไม่ได้ (กันเลขซ้ำ)\n• จากนั้นกด "ย้ายข้อมูลลงเครื่องนี้" ที่เครื่องใหม่ด้วยบัญชีผู้ดูแล\n• เอกสาร แฟ้มแนบ และสมุดบันทึกไม่ได้ส่งขึ้นเว็บ ให้ทำ “สำเนาลงแฟลชไดรฟ์” (ตั้งค่า > สำรองข้อมูล) แล้วนำเข้าที่เครื่องใหม่')) return;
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
// ---------- สำเนาลงแฟลชไดรฟ์ ----------
const mb = (n) => (n > 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1048576)) + ' MB');
$('pk-auto').onchange = () => { A.pref('packAuto', $('pk-auto').checked); };
function drawPack() { const l = S.settings.packLast; $('pk-auto').checked = !!S.settings.packAuto; $('pk-auto').disabled = !l; $('pk-auto-l').title = l ? '' : 'ทำสำเนาครั้งแรกก่อน จึงเปิดใช้ได้'; $('pk-last').textContent = l ? 'ทำสำเนาล่าสุด' + when(l.at) + ' ไว้ที่ ' + l.to : 'ยังไม่เคยทำสำเนาจากเครื่องนี้'; $('pk-go').textContent = l ? 'ทำสำเนาอีกครั้ง' : 'เลือกที่เก็บแล้วทำสำเนา'; }
$('pk-go').onclick = () => btnBusy($('pk-go'), 'กำลังทำสำเนา…', async () => {
  $('pk-msg').textContent = ''; await flush(); try { const r = await run('pack', 'out'); if (!r) return; S.settings.packLast = { at: r.at, to: r.to }; $('pk-msg').textContent = 'ทำสำเนาแล้ว ' + (r.copied ? 'คัดลอก ' + r.copied + ' ไฟล์ ' + mb(r.size) : 'ไฟล์เดิมเป็นปัจจุบันอยู่แล้ว') + (r.bad.length ? ' · คัดลอกไม่ได้ ' + r.bad.join(', ') + ' (อาจเปิดค้างอยู่)' : ''); } catch (e) { $('pk-msg').textContent = e.message; }
}).then(drawPack);
$('pk-in').onclick = () => btnBusy($('pk-in'), 'กำลังนำเข้า…', async () => {
  $('pk-msg').textContent = ''; try { const r = await run('pack', 'in'); if (!r) return; S = await run('state'); $('pk-msg').textContent = 'นำเข้าแล้ว เอกสารและแฟ้มแนบ ' + r.copied + ' ไฟล์ บันทึก ' + r.notes + ' รายการ' + (r.from ? ' จากเครื่อง ' + r.from : '') + ({ in: ' · บัญชีวัสดุและทะเบียนครุภัณฑ์นำเข้าแล้ว', older: ' · บัญชีวัสดุในเครื่องนี้ใหม่กว่า จึงไม่นำเข้า' }[r.stock] || '') + ' · ไฟล์ที่ใหม่กว่าในเครื่องนี้ไม่ถูกทับ'; window.DocUI.reset(); ['ledger', 'asset'].forEach((k) => { const g = Tools.get(k); if (g && g.page && g.page.reset) g.page.reset(); }); if (window.NoteUI) window.NoteUI.load(true); } catch (e) { $('pk-msg').textContent = e.message; }
});
$('m-pack').onclick = () => A.settingsDo('pk-go', false);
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
  render(s); $('s-info').textContent = 'บันทึกแล้ว'; setTimeout(focusLogin, 0);
});
$('btn-pass').onclick = () => { const f = $('f-pass'); f.hidden = !f.hidden; $('btn-pass').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('c-old').focus(); };
$('f-pass').onsubmit = (e) => {
  e.preventDefault();
  if ($('c-new').value !== $('c-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  btnBusy(e.target.querySelector('button'), 'กำลังบันทึก…', async () => { await run('changePassword', $('c-old').value, $('c-new').value); e.target.reset(); e.target.hidden = true; A.toast('เปลี่ยนรหัสผ่านแล้ว'); });
};
$('f-login').onsubmit = (e) => { e.preventDefault(); showErr(''); btnBusy($('l-go'), 'กำลังเข้าสู่ระบบ…', async () => { const pw = S0.pw = $('l-pass').value; let s; try { s = await run('login', $('l-user').value.trim(), pw); } finally { S0.pw = ''; } $('l-pass').value = ''; showPw(false); if (s.screen === 'must_change') { $('m-old').value = pw; $('m-old-l').hidden = true; } render(s); if (s.screen === 'must_change') $('m-new').focus(); }); };
const showPw = (on) => { $('l-show').checked = on; $('l-pass').type = on ? 'text' : 'password'; }; $('l-show').onchange = () => showPw($('l-show').checked);
$('f-must').onsubmit = (e) => {
  e.preventDefault(); showErr('');
  if ($('m-new').value !== $('m-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  btnBusy($('mu-go'), 'กำลังบันทึก…', async () => { const s = await run('changePassword', $('m-old').value, $('m-new').value); ['m-old', 'm-new', 'm-new2'].forEach((i) => { $(i).value = ''; }); $('m-old-l').hidden = false; render(s); });
};
// ---------- ลืมรหัสผ่าน / รหัสกู้คืน: มีเมื่อบัญชีอยู่ในเครื่อง ----------
const canRecover = () => local() && !!window.api.recoverPassword;
function drawRecover() {
  $('l-code').hidden = !canRecover(); if (!canRecover()) $('f-rec').hidden = true;
  $('rec-row').hidden = !(local() && window.api.recoveryCodeNew);
  $('rec-need').hidden = !S.needRecoveryCode;
}
/** หน้าเข้าสู่ระบบ: อัปเดตข้อมูลจากเว็บ และสร้างบัญชีโดยไม่ต้องมีอินเทอร์เน็ต */
let devMsg = null;
function drawDev() {
  if (S.screen !== 'login') return; const m = S.machine || {}, at = m.updatedAt, el = $('l-upd'); $('l-dev').hidden = !(S.settings || {}).gatewayUrl && !m.hasAccounts;
  el.textContent = devMsg ? devMsg.t : at ? 'ข้อมูลในเครื่องนี้อัปเดตล่าสุด' + window.MainUI.when(at) : local() ? 'บัญชีและข้อมูลอยู่ในเครื่องนี้แล้ว' : m.join === 'pending' ? 'ส่งบัญชีให้ผู้ดูแลระบบแล้ว รอผู้ดูแลอนุมัติเครื่องนี้บนเว็บ แล้วกดอัปเดตข้อมูลอีกครั้ง' : 'เครื่องนี้ยังไม่มีข้อมูล ครั้งแรกให้กรอกชื่อผู้ใช้และรหัสผ่านด้านบน แล้วกดอัปเดตข้อมูลขณะเชื่อมต่ออินเทอร์เน็ต'; el.className = 'hint' + (devMsg ? (devMsg.ok ? ' ok' : ' bad') : '');
}
$('l-update').onclick = () => {
  const u = $('l-user').value.trim(), p = $('l-pass').value, m = S.machine || {}; showErr('');
  if (!m.enrolled && !local() && !m.pendingAcc && (!u || !p)) { devMsg = { t: 'ครั้งแรกของเครื่องนี้ กรอกชื่อผู้ใช้และรหัสผ่านก่อน แล้วกดอัปเดตข้อมูลอีกครั้ง' }; drawDev(); return $(u ? 'l-pass' : 'l-user').focus(); }
  devMsg = { t: 'กำลังรับบัญชีและข้อมูลล่าสุดจากเว็บ' }; drawDev();
  btnBusy($('l-update'), 'กำลังอัปเดต…', async () => { try { const r = await run('updateData', u, p); devMsg = { ok: 1, t: 'อัปเดตแล้ว' + window.MainUI.when(new Date().toISOString()) + (r && r.users ? ' เข้าสู่ระบบได้ ' + r.users + ' บัญชีแม้ไม่มีอินเทอร์เน็ต' : '') }; } catch (e) { devMsg = { t: e.code === 'OFFLINE' ? 'ติดต่อเว็บไม่ได้ ตรวจอินเทอร์เน็ตแล้วกดอีกครั้ง' + (m.updatedAt || local() ? ' ระหว่างนี้เข้าสู่ระบบด้วยบัญชีที่มีอยู่ได้' : '') : e.message }; } S = await run('state'); render(S); });
};
const openNew = (on) => { $('f-new').hidden = !on; $('v-login').classList.toggle('rec', on); $('l-title').textContent = on ? 'สร้างบัญชีใหม่' : 'เข้าสู่ระบบ'; showErr(''); if (on) $('n-name').focus(); };
$('l-new').onclick = () => openNew(true); $('n-back').onclick = () => { openNew(false); focusLogin(); };
$('f-new').onsubmit = (e) => {
  e.preventDefault(); showErr(''); if ($('n-pass').value !== $('n-pass2').value) return showErr('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
  btnBusy($('n-go'), 'กำลังสร้างบัญชี…', async () => {
    const r = await run('accountNew', { display_name: $('n-name').value, username: $('n-user').value, password: $('n-pass').value }); e.target.reset(); openNew(false); $('l-user').value = r.username; $('l-pass').value = '';
    devMsg = { ok: 1, t: 'สร้างบัญชี ' + r.username + ' แล้ว ' + (r.ready ? 'เข้าสู่ระบบได้ทันที' : 'เครื่องนี้ยังไม่มีข้อมูลสำหรับทำงาน เชื่อมต่ออินเทอร์เน็ตแล้วกดอัปเดตข้อมูลก่อนเข้าใช้ครั้งแรก') }; drawDev(); $('l-pass').focus();
  });
};
const focusLogin = () => { if (S.screen === 'login' && !settingsOpen) $($('l-user').value ? 'l-pass' : 'l-user').focus(); };
const openHelp = (on) => { $('l-help').hidden = !on; $('l-forgot').setAttribute('aria-expanded', String(on)); if (!on) openCode(false); };
/** ใช้รหัสกู้คืน: แสดงเฉพาะแบบฟอร์มนี้ มีทางกลับไปหน้าเข้าสู่ระบบ */
const openCode = (on) => { $('f-rec').hidden = !on; $('v-login').classList.toggle('rec', on); $('l-title').textContent = on ? 'ตั้งรหัสผ่านใหม่ด้วยรหัสกู้คืน' : 'เข้าสู่ระบบ'; showErr(''); if (on) { $('r-user').value = $('l-user').value; $($('r-user').value ? 'r-code' : 'r-user').focus(); } };
$('l-forgot').onclick = () => { openHelp($('l-help').hidden); if (!$('l-help').hidden) $('l-help').scrollIntoView({ block: 'end' }); };
$('l-code').onclick = () => openCode(true); $('r-back').onclick = () => { openHelp(false); focusLogin(); };
$('f-rec').onsubmit = (e) => {
  e.preventDefault(); showErr('');
  if ($('r-new').value !== $('r-new2').value) return showErr('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
  btnBusy($('r-go'), 'กำลังตั้งรหัสใหม่…', async () => { const s = await run('recoverPassword', $('r-user').value.trim(), $('r-code').value.trim(), $('r-new').value); e.target.reset(); openHelp(false); render(s && s.screen ? s : await run('state')); });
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
  if (e.altKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return e.key === 'ArrowLeft' ? goBack() : goFwd(); }
  if (e.key === 'F1') { e.preventDefault(); if (window.HelpUI) window.HelpUI.here(); return; }
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  const t = Tools.list().find((x) => x.code && x.code === e.code);
  if (e.code === 'KeyK') { e.preventDefault(); setView('home'); window.HomeUI.focus(); }
  else if (t) { e.preventDefault(); Tools.open(t.id); }
  else if (e.code === 'KeyL') { e.preventDefault(); editAddr(true); }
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
