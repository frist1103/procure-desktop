'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
contextBridge.exposeInMainWorld('api', {
  state: call('state'), start: call('start'), saveSettings: call('saveSettings'), login: call('login'),
  changePassword: call('changePassword'), recoverPassword: call('recoverPassword'), recoveryCodeNew: call('recoveryCodeNew'), sync: call('sync'), logout: call('logout'),
  listProcs: call('listProcs'), proc: call('proc'), discardErrors: call('discardErrors'), refRaw: call('refRaw'), getProc: call('getProc'), getRef: call('getRef'), appInfo: call('appInfo'),
  docInfo: call('docInfo'), docChooseRoot: call('docChooseRoot'), docOpenRoot: call('docOpenRoot'), docOpenLog: call('docOpenLog'), docSetPdf: call('docSetPdf'), docRefresh: call('docRefresh'), docActive: call('docActive'),
  mainInfo: call('mainInfo'), mainMigrate: call('mainMigrate'), mainHandover: call('mainHandover'), mainForceRelease: call('mainForceRelease'), updateData: call('updateData'), accountNew: call('accountNew'), accountRename: call('accountRename'), machine: call('machine'), backupNow: call('backupNow'), backupOpen: call('backupOpen'),
  updateState: call('updateState'), updateCheck: call('updateCheck'), updateDownload: call('updateDownload'), updateInstall: call('updateInstall'),
  attach: call('attach'), notes: call('notes'), pack: call('pack'), report: call('report'), edit: call('edit'), canPaste: call('canPaste'), setDisplayName: call('setDisplayName'),
  filePath: (f) => { try { return webUtils.getPathForFile(f); } catch (e) { return ''; } },
  jobFolder: call('jobFolder'), docFs: call('docFs'), copyText: call('copyText'), db: call('db'), register: call('register'), activityList: call('activityList'), sysInfo: call('sysInfo'),
  onActivity: (fn) => ipcRenderer.on('activity', (_e, a) => fn(a)),
  onNotice: (fn) => ipcRenderer.on('notice', (_e, m) => fn(m)),
  onUpdate: (fn) => ipcRenderer.on('update', (_e, u) => fn(u)),
  onDocJob: (fn) => ipcRenderer.on('docjob', (_e, j) => fn(j)),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s))
});
