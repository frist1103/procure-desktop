'use strict';
/**
 * updater.js — อัปเดตโปรแกรมจาก GitHub Releases ของ repo procure-desktop (สาธารณะ ไม่ต้องใช้กุญแจ)
 * - ตรวจเองตอนเปิดโปรแกรม และทุก 1 ชั่วโมงระหว่างเปิดใช้ (ขอไฟล์ latest.yml ไม่กี่ KB ไม่กระทบความเร็ว)
 * - เจอรุ่นใหม่ → ดาวน์โหลดเบื้องหลังเอง → เด้งถามว่าจะติดตั้งตอนนี้ไหม
 * - ไม่ติดตั้งแล้วเปิดใหม่เองโดยไม่ถาม (งานที่ยังไม่บันทึกจะหาย); ถ้าเลือกไว้ทีหลัง → ติดตั้งให้ตอนปิดโปรแกรม
 */
const { app } = require('electron');
const CHECK_EVERY_MS = 60 * 60 * 1000;

function setupUpdater(send) {
  const state = { status: 'idle', version: '', percent: 0, message: '', current: require('../../package.json').version, lastCheck: '' };
  const emit = (patch) => { Object.assign(state, patch); send(Object.assign({}, state)); };
  if (!app.isPackaged) {
    emit({ status: 'dev', message: 'อัปเดตได้เฉพาะโปรแกรมที่ติดตั้งแล้ว' });
    return { check: async () => state, download: async () => state, install: () => {}, state: () => state };
  }
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;          // เจอรุ่นใหม่ ดาวน์โหลดเบื้องหลังเลย
  autoUpdater.autoInstallOnAppQuit = true;  // ยังไม่ได้กดติดตั้ง → ติดตั้งให้ตอนปิดโปรแกรม
  autoUpdater.on('checking-for-update', () => { if (!['downloading', 'ready'].includes(state.status)) emit({ status: 'checking', message: '' }); });
  autoUpdater.on('update-available', (i) => emit({ status: 'downloading', version: i.version, percent: 0, message: '' }));
  autoUpdater.on('update-not-available', () => { if (state.status !== 'ready') emit({ status: 'latest', message: '' }); });
  autoUpdater.on('download-progress', (p) => emit({ status: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (i) => emit({ status: 'ready', version: i.version, percent: 100 }));
  // ไม่มีเน็ตเป็นเรื่องปกติของเครื่องนี้: เก็บไว้ให้ผู้ดูแลดูใน ตั้งค่า เท่านั้น ไม่ขึ้นเป็นข้อผิดพลาด
  autoUpdater.on('error', (e) => {
    if (state.status === 'ready') return;
    const m = String((e && e.message) || e).split('\n')[0].slice(0, 200);
    if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|socket|network|getaddrinfo|ERR_INTERNET|ERR_NAME|ERR_PROXY|ERR_CONNECTION/i.test(m)) emit({ status: 'offline', message: 'ยังตรวจสอบรุ่นใหม่ไม่ได้ (ไม่มีอินเทอร์เน็ต) จะลองใหม่โดยอัตโนมัติ' });
    else emit({ status: 'error', message: 'ตรวจหรือดาวน์โหลดอัปเดตไม่ได้: ' + m });
  });

  let busy = false;
  const check = async () => {
    if (busy || state.status === 'ready') return state; // ดาวน์โหลดรุ่นใหม่ไว้แล้ว ไม่ต้องตรวจซ้ำ
    busy = true;
    try { await autoUpdater.checkForUpdates(); } catch (e) { /* แจ้งผ่าน event error แล้ว */ } finally { busy = false; state.lastCheck = new Date().toISOString(); }
    return state;
  };
  const t = setInterval(check, CHECK_EVERY_MS); if (t.unref) t.unref();
  app.on('browser-window-focus', () => { if (state.lastCheck && Date.now() - Date.parse(state.lastCheck) > CHECK_EVERY_MS) check(); }); // เครื่องหลับนานแล้วกลับมา
  return {
    start: () => setTimeout(check, 3000), // เรียกหลังหน้าต่างโหลดเสร็จ
    check,
    download: async () => { emit({ status: 'downloading', percent: 0 }); try { await autoUpdater.downloadUpdate(); } catch (e) { /* event error */ } return state; },
    // ผู้ใช้กด "ติดตั้งตอนนี้": ติดตั้งแบบเงียบแล้วเปิดโปรแกรมใหม่เอง (ข้อมูลในเครื่องและการล็อกอินไม่หาย)
    install: () => { if (state.status === 'ready') setImmediate(() => autoUpdater.quitAndInstall(true, true)); },
    state: () => state
  };
}

module.exports = { setupUpdater };
