'use strict';
/** main.js — หน้าต่างโปรแกรม + ช่องทางคุยกับหน้าจอ (IPC) */
const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('path');
const { Client } = require('./client');
const { setupUpdater } = require('./updater');

let win = null;
let client = null;

/** เข้ารหัสบัตรผ่านด้วยที่เก็บรหัสของ Windows (DPAPI) — ผูกกับบัญชี Windows ของเครื่องนี้ */
const secretBox = {
  encrypt(s) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('เครื่องนี้ไม่มีที่เก็บรหัสของ Windows ให้ใช้ — โปรแกรมจะจำการล็อกอินไม่ได้');
    return safeStorage.encryptString(String(s)).toString('base64');
  },
  decrypt(b64) { return safeStorage.decryptString(Buffer.from(String(b64), 'base64')); }
};

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 600, title: 'ระบบจัดซื้อพัสดุ', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // ลิงก์ภายนอก (เช่น ไฟล์ใน Drive) เปิดในเบราว์เซอร์ ไม่เปิดในโปรแกรม
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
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
    onState: (s) => { if (win && !win.isDestroyed()) win.webContents.send('state', s); }
  });
  handle('state', () => client.getState());
  handle('start', () => client.start().then(() => client.getState()));
  handle('saveSettings', (s) => client.saveSettings(s));
  handle('login', (u, p) => client.login(u, p));
  handle('changePassword', (o, n) => client.changePassword(o, n));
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
  handle('updateInstall', () => upd.install());
  handle('appInfo', () => ({ version: require('../../package.json').version, dataDir: client.dataDir }));
  createWindow();
  // ตรวจอัปเดตหลังหน้าจอพร้อม (ก่อนนี้ตรวจก่อนหน้าจอพร้อม แถบแจ้งอาจไม่ขึ้น)
  win.webContents.once('did-finish-load', () => { if (upd.start) upd.start(); });
  return win;
}

if (process.env.PROCURE_MAIN !== 'lib') app.whenReady().then(() => boot());
module.exports = { boot };

app.on('window-all-closed', () => { if (client) client.shutdown(); app.quit(); });
