'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
contextBridge.exposeInMainWorld('api', {
  state: call('state'), start: call('start'), saveSettings: call('saveSettings'), login: call('login'),
  changePassword: call('changePassword'), sync: call('sync'), logout: call('logout'),
  listProcs: call('listProcs'), getProc: call('getProc'), getRef: call('getRef'), appInfo: call('appInfo'),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s))
});
