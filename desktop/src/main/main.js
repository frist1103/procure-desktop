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
    appVersion: require('../../package.json').version,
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
  const dfs = new DocFs(client, { open: (p) => openPath(p), reveal: opt.reveal || ((p) => shell.showItemInFolder(p)), openable: OPENABLE, ...(opt.clip ? { clip: opt.clip } : {}) });
  handle('docFs', (op, a) => dfs.call(op, a));
  // หน้าฐานข้อมูล (ผู้ดูแลระบบ): ส่งออก = เขียนไฟล์ลงโฟลเดอร์ดาวน์โหลดแล้วชี้ให้เห็น
  handle('db', async (op, a) => {
    if (!client.isLocal()) throw new GatewayError('NOT_LOCAL', 'หน้าฐานข้อมูลใช้ได้เมื่อเครื่องนี้เป็นเครื่องหลัก (ตั้งค่า > ข้อมูลในเครื่อง)');
    const r = (await client._gateway().call('db', { op, args: [a || {}] })).data;
    if (op === 'xlsx') { const dir = opt.downloads || app.getPath('downloads'), f = path.join(dir, r.name); await require('fs').promises.writeFile(f, r.buf); (opt.reveal || ((p) => shell.showItemInFolder(p)))(f); return { name: r.name, rows: r.rows }; }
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
  handle('sync', (opt) => client.sync(opt));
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
  handle('mainHandover', () => client.handoverRelease());
  handle('mainForceRelease', () => client.forceRelease());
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
