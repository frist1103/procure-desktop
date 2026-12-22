'use strict';
/**
 * updater.js — อัปเดตโปรแกรมจาก GitHub Releases ของ repo procure-desktop (สาธารณะ ไม่ต้องใช้กุญแจ)
 * เช็กตอนเปิดและทุก 6 ชั่วโมง; ไม่ดาวน์โหลดเองจนกว่าผู้ใช้กด "อัปเดต"
 */
const { app } = require('electron');

function setupUpdater(send) {
  const state = { status: 'idle', version: '', percent: 0, message: '', current: require('../../package.json').version };
  const emit = (patch) => { Object.assign(state, patch); send(Object.assign({}, state)); };
  if (!app.isPackaged) {
    emit({ status: 'dev', message: 'อัปเดตได้เฉพาะโปรแกรมที่ติดตั้งแล้ว' });
    return { check: async () => state, download: async () => state, install: () => {}, state: () => state };
  }
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => emit({ status: 'checking', message: '' }));
  autoUpdater.on('update-available', (i) => emit({ status: 'available', version: i.version, message: '' }));
  autoUpdater.on('update-not-available', () => emit({ status: 'latest', message: '' }));
  autoUpdater.on('download-progress', (p) => emit({ status: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (i) => emit({ status: 'ready', version: i.version, percent: 100 }));
  autoUpdater.on('error', (e) => emit({ status: 'error', message: 'ตรวจหรือดาวน์โหลดอัปเดตไม่ได้: ' + String((e && e.message) || e).split('\n')[0].slice(0, 200) }));

  const check = async () => { try { await autoUpdater.checkForUpdates(); } catch (e) { /* แจ้งผ่าน event error แล้ว */ } return state; };
  const t = setInterval(check, 6 * 3600 * 1000); if (t.unref) t.unref();
  setTimeout(check, 5000);
  return {
    check,
    download: async () => { if (state.status === 'available' || state.status === 'error') { emit({ status: 'downloading', percent: 0 }); try { await autoUpdater.downloadUpdate(); } catch (e) { /* event error */ } } return state; },
    // ติดตั้งแบบเงียบ แล้วเปิดโปรแกรมใหม่เอง (ข้อมูลในเครื่องและการล็อกอินไม่หาย)
    install: () => { if (state.status === 'ready') setImmediate(() => autoUpdater.quitAndInstall(true, true)); },
    state: () => state
  };
}

module.exports = { setupUpdater };
