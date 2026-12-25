'use strict';
/** main.js — หน้าต่างโปรแกรม + ช่องทางคุยกับหน้าจอ (IPC) */
const { app, BrowserWindow, ipcMain, safeStorage, shell, dialog, clipboard } = require('electron');
const fs = require('fs');
const { fileURLToPath } = require('url');
const path = require('path');
const { Client } = require('./client');
const { setupUpdater } = require('./updater');
const { DocFs } = require('./docfs');
const { GatewayError } = require('./gateway');
const { Attach, Notes, Pack, reportData } = require('./extras');
const { xlsx } = require('./dbadmin');

let win = null;
let client = null;

/** เข้ารหัสบัตรผ่านด้วยที่เก็บรหัสของ Windows (DPAPI) — ผูกกับบัญชี Windows ของเครื่องนี้ */
const secretBox = {
  encrypt(s) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('เครื่องนี้ไม่มีที่เก็บรหัสของ Windows ให้ใช้ โปรแกรมจะจำการเข้าสู่ระบบไม่ได้');
    return safeStorage.encryptString(String(s)).toString('base64');
  },
  decrypt(b64) { return safeStorage.decryptString(Buffer.from(String(b64), 'base64')); }
};

/** รหัสประจำ Windows ของเครื่องนี้ (แฮช) ใช้รู้ว่าโฟลเดอร์ข้อมูลถูกคัดลอกมาจากเครื่องอื่น อ่านไม่ได้ = ข้ามการตรวจ */
function winId() {
  if (process.platform !== 'win32') return ''; try { const m = String(require('child_process').execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { windowsHide: true, timeout: 3000 })).match(/MachineGuid\s+REG_SZ\s+(\S+)/); return m ? require('crypto').createHash('sha256').update('procure:' + m[1]).digest('hex').slice(0, 24) : ''; } catch (e) { return ''; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 600, title: 'ระบบจัดซื้อพัสดุ', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // ลิงก์ภายนอก (เช่น ไฟล์ใน Drive) เปิดในเบราว์เซอร์ ไม่เปิดในโปรแกรม
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    else if (/^file:\/\//.test(url)) openLocal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

// ไฟล์ที่เปิดจากโปรแกรมได้: เอกสารและภาพเท่านั้น (ไม่เปิดโปรแกรม สคริปต์ ทางลัด หรือไฟล์ที่มีมาโคร) — ชนิดอื่นพาไปที่โฟลเดอร์แทน
const OPENABLE = /\.(docx?|pdf|xlsx?|pptx?|csv|txt|rtf|odt|jpe?g|png|gif|bmp|webp|heic|tiff?)$/i;
let openPath = (p) => shell.openPath(p);
const tell = (msg) => { if (win && !win.isDestroyed()) win.webContents.send('notice', msg); };
/** เปิดไฟล์/โฟลเดอร์ในเครื่อง — เฉพาะที่อยู่ในโฟลเดอร์เอกสารของโปรแกรม เปิดไม่ได้ต้องบอกเหตุผล */
async function openLocal(url) {
  try {
    const p = path.resolve(fileURLToPath(url));
    const root = path.resolve(client.docs.root());
    const inside = p === root || p.toLowerCase().startsWith(root.toLowerCase() + path.sep);
    if (!inside) return;
    if (!fs.existsSync(p)) return tell('ไม่พบไฟล์นี้แล้ว อาจถูกย้าย ลบ หรือเปลี่ยนชื่อ กดจัดทำเอกสารใหม่ได้จากหน้างาน');
    if (!fs.statSync(p).isDirectory() && !OPENABLE.test(p)) return shell.showItemInFolder(p);
    const err = await openPath(p);
    if (err) tell('เปิดไม่ได้: เครื่องนี้ไม่มีโปรแกรมสำหรับเปิดไฟล์ชนิดนี้ หรือไฟล์ถูกใช้งานอยู่');
  } catch (e) { /* ลิงก์ไม่ถูกต้อง */ }
}

/** ห่อทุกคำสั่ง: ส่งกลับ {ok, data} หรือ {ok:false, error:{code,message}} (IPC ส่ง error แบบมีรหัสตรง ๆ ไม่ได้) */
function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { return { ok: false, error: { code: e.code || 'ERROR', message: String(e.message || e) } }; }
  });
}

/** เริ่มโปรแกรม — opt ใช้แทนค่าได้เฉพาะชุดทดสอบหน้าจอ (test/e2e-electron.js) */
function boot(opt) {
  opt = opt || {};
  client = new Client({
    dataDir: opt.dataDir || path.join(app.getPath('userData'), 'data'),
    secretBox: opt.secretBox || secretBox,
    allowLocal: !!opt.allowLocal && !app.isPackaged,
    docRoot: opt.docRoot || path.join(app.getPath('documents'), 'ระบบจัดซื้อพัสดุ'),
    pdf: opt.pdf,
    appVersion: require('../../package.json').version, machineId: opt.machineId !== undefined ? opt.machineId : winId(),
    onState: (s) => { if (win && !win.isDestroyed()) win.webContents.send('state', s); },
    onActivity: (a) => { if (win && !win.isDestroyed()) win.webContents.send('activity', a); },
    onDocJob: (j) => { if (win && !win.isDestroyed()) win.webContents.send('docjob', j); }
  });
  if (opt.openPath) openPath = opt.openPath;
  handle('jobFolder', async (id) => {
    const d = client.docs.jobFolder(client.proc.realId(id)), err = await openPath(d);
    if (err) throw new Error('เปิดโฟลเดอร์ไม่ได้: ' + err);
    return require('url').pathToFileURL(d).href;
  });
  const pickDir = opt.pickDir || (async (title, at) => { const r = await dialog.showOpenDialog(win, { title, defaultPath: at || app.getPath('desktop'), properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? '' : r.filePaths[0] || ''; });
  const pickFiles = opt.pickFiles || (async (title) => { const r = await dialog.showOpenDialog(win, { title, properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths; });
  const reveal = opt.reveal || ((p) => shell.showItemInFolder(p)), save = async (name, buf) => { const f = path.join(opt.downloads || app.getPath('downloads'), name); await fs.promises.writeFile(f, buf); reveal(f); return f; };
  // แฟ้มแนบ สมุดบันทึก สำเนาลงแฟลชไดรฟ์ และข้อมูลของรายงาน (src/main/extras.js)
  const notes = new Notes(client), att = new Attach(client, { pickFiles, tell }), pack = new Pack(client, notes);
  const daily = () => pack.auto().then((t) => { if (t) tell(t); }).catch((e) => tell('ทำสำเนาประจำวันไม่สำเร็จ: ' + e.message)), dailyT = [setTimeout(daily, 120e3), setInterval(daily, 15 * 60e3)]; dailyT.forEach((t) => t.unref && t.unref());
  handle('attach', (op, a) => att.call(op, a || {}));
  handle('notes', (op, a) => notes.call(op, a || {}));
  handle('pack', async (op) => { const ro = client._readOnlyErr(); if (ro && op === 'in') throw ro; const d = await pickDir(op === 'in' ? 'เลือกไดรฟ์หรือโฟลเดอร์ที่มีสำเนา' : 'เลือกแฟลชไดรฟ์หรือโฟลเดอร์ที่จะเก็บสำเนา', op === 'in' ? '' : (client.settings.packLast || {}).to); return d ? pack[op === 'in' ? 'into' : 'out'](d) : null; });
  handle('report', async (op, a) => {
    if (op === 'data') return reportData(client);
    const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10).split('-'), name = String(a.name).replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80) + ' ' + day[2] + '-' + day[1] + '-' + (Number(day[0]) + 543) + '.xlsx';
    await save(name, await xlsx(a.sheets)).catch((e) => { throw Object.assign(new Error(/EBUSY|EPERM|EACCES/.test(e.code) ? 'เขียนไฟล์ไม่ได้ ปิดไฟล์ชื่อเดียวกันใน Excel ก่อนแล้วลองใหม่' : e.message), { code: 'WRITE' }); }); return { name };
  });
  // เมนูคลิกขวาในช่องพิมพ์: ให้หน้าต่างโปรแกรมทำเหมือนกดแป้น จึงเลิกทำได้ตามปกติ
  handle('edit', (op) => { if (!['cut', 'copy', 'paste', 'undo', 'redo', 'selectAll'].includes(op)) return false; if (win && !win.isDestroyed()) win.webContents[op](); return true; });
  handle('canPaste', async () => !!(await clipboard.readText()));
  handle('setDisplayName', (n) => client.setDisplayName(n));
  const dfs = new DocFs(client, { open: (p) => openPath(p), reveal: opt.reveal || ((p) => shell.showItemInFolder(p)), openable: OPENABLE, pickDir, ...(opt.clip ? { clip: opt.clip } : {}), ...(opt.print ? { print: opt.print } : {}) });
  handle('register', (o) => require('./register-files').save(client, o || {}, (p) => openPath(p))); // พิมพ์และส่งออกบัญชีวัสดุ
  handle('docFs', (op, a) => dfs.call(op, a));
  // หน้าฐานข้อมูล (ผู้ดูแลระบบ): ส่งออก = เขียนไฟล์ลงโฟลเดอร์ดาวน์โหลดแล้วชี้ให้เห็น
  handle('db', async (op, a) => {
    const r = client.isLocal() ? (await client._gateway().call('db', { op, args: [a || {}] })).data : await client.viewCall('db', { op, args: [a || {}] });
    if (op === 'xlsx') { await save(r.name, r.buf); return { name: r.name, rows: r.rows }; }
    if (op === 'edit' || op === 'undo') await client.sync().catch(() => null);
    return r;
  });
  handle('copyText', (t) => { clipboard.writeText(String(t || '')); return true; });
  handle('activityList', () => client.act.list());
  handle('sysInfo', () => { const os = require('os'), gb = (n) => (n / 1073741824).toFixed(1); return { version: require('../../package.json').version, os: os.version() + ' ' + os.release(), cpu: (os.cpus()[0] || {}).model || '', ramAll: gb(os.totalmem()), ramFree: gb(os.freemem()) }; });
  handle('state', () => client.getState());
  handle('start', () => client.start().then(() => client.getState()));
  handle('saveSettings', (s) => client.saveSettings(s));
  handle('login', (u, p) => client.login(u, p));
  handle('changePassword', (o, n) => client.changePassword(o, n));
  handle('recoverPassword', (u, c, p) => client.recoverPassword(u, c, p));
  handle('recoveryCodeNew', () => client.recoveryCodeNew());
  handle('sync', async (opt) => { if (client.machine.draftMode()) await client.machine.otherTick().catch(() => {}); return client.sync(opt); });
  handle('logout', () => client.logout());
  handle('listProcs', (opt) => client.listProcs(opt));
  handle('getProc', (id) => client.getProc(id));
  handle('getRef', () => client.getRef());
  handle('proc', (name, args) => client.procCall(name, args));
  handle('discardErrors', () => client.discardErrors());
  handle('refRaw', () => (client.store ? { ref: client.store.get('ref_raw', null), meta: client.store.get('meta', null) } : { ref: null, meta: null }));
  const upd = setupUpdater((u) => { if (win && !win.isDestroyed()) win.webContents.send('update', u); });
  handle('updateState', () => upd.state());
  handle('updateCheck', () => upd.check());
  handle('updateDownload', () => upd.download());
  handle('updateInstall', () => {
    if (client.docs.active()) throw Object.assign(new Error('กำลังจัดทำเอกสารอยู่ รอให้เสร็จก่อน แล้วจึงกดติดตั้ง'), { code: 'BUSY' });
    return upd.install();
  });
  handle('docActive', () => client.docs.active());
  handle('docInfo', () => {
    const a = client.docs.assets();
    return { root: client.docs.root(), pdf: client.settings.pdf !== false,
      templates: a ? a.templates.filter((t) => t.b64).length : 0, at: a ? a.at : 0 };
  });
  handle('docChooseRoot', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'เลือกโฟลเดอร์เก็บเอกสาร', defaultPath: client.docs.root(), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    await client.saveSettings({ docRoot: r.filePaths[0] });
    return client.docs.root();
  });
  handle('docOpenRoot', () => { const d = client.docs.root(); fs.mkdirSync(d, { recursive: true }); return openPath(d); });
  handle('docOpenLog', () => {
    const f = client.docs.logFile();
    if (!fs.existsSync(f)) return 'none';
    return shell.openPath(f);
  });
  handle('docSetPdf', (v) => client.saveSettings({ pdf: !!v }));
  handle('docRefresh', () => client.docs.refreshAssets().then((a) => a.templates.filter((t) => t.b64).length));
  handle('mainInfo', () => client.mainInfo());
  handle('mainMigrate', () => client.migrateAll());
  handle('mainHandover', (to) => client.handoverRelease(to));
  handle('mainForceRelease', () => client.forceRelease());
  handle('updateData', (u, p) => client.updateData(u, p));
  handle('accountNew', (o) => client.accountNew(o));
  handle('accountRename', (n) => client.accountRename(n));
  handle('machine', async (op, a) => { // เครื่องหลักและสิทธิ์ออกเลข
    const M = client.machine; a = a || {};
    if (op === 'status') { await M.right('status'); return client.getState(); } if (op === 'ask') return M.ask(a.note); if (op === 'unask') return M.unask(); if (op === 'take') return M.take(); if (op === 'decline') return M.decline(a.note); if (op === 'info') { client.state.info = ''; return true; }
    if (op === 'broken_info') return M.brokenInfo(a.username, a.password); if (op === 'broken') return M.replaceBroken(a.numbers); if (op === 'late_seen') return M.lateSeen(); if (op === 'send') { const n = await M.sendDrafts(); await client.heartbeat(); return n; } if (op === 'view') return M.refreshView(true); throw new GatewayError('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + op);
  });
  handle('backupNow', () => client.backupNow());
  handle('backupOpen', () => { fs.mkdirSync(client.backups.dir, { recursive: true }); return shell.openPath(client.backups.dir); });
  handle('appInfo', () => ({ version: require('../../package.json').version, dataDir: client.dataDir }));
  createWindow();
  // ตรวจอัปเดตหลังหน้าจอพร้อม (ก่อนนี้ตรวจก่อนหน้าจอพร้อม แถบแจ้งอาจไม่ขึ้น)
  win.webContents.once('did-finish-load', () => { if (upd.start) upd.start(); });
  return win;
}

// เครื่องแรมน้อย (เช่น 4 GB ที่ Windows ใช้ไปเกิน 3 GB แล้ว): หน้าจอเป็นแบบฟอร์ม ไม่ต้องใช้การ์ดจอ
// ตัดการเร่งความเร็วด้วยการ์ดจอ บริการที่ไม่ใช้ และไม่โหลดพจนานุกรมตรวจคำ (ตั้ง PROCURE_LEAN=0 เพื่อปิด)
if (process.env.PROCURE_LEAN !== '0') {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,AudioServiceOutOfProcess,MediaRouter,WebRtcHideLocalIpsWithMdns');
}
if (process.env.PROCURE_MAIN !== 'lib') app.whenReady().then(() => boot());
module.exports = { boot };

app.on('window-all-closed', () => { if (client) client.shutdown(); app.quit(); });
