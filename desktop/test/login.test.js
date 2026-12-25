'use strict';
/** รุ่น 0.18: จำชื่อผู้ใช้ล่าสุด และรหัสชั่วคราวจากเว็บใช้เข้าเครื่องหลักได้เมื่อลืมรหัสและไม่มีรหัสกู้คืน */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createMock } = require('./mock-gateway'), { Client } = require('../src/main/client');
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() }, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lg-'));
async function setup() {
  const m = createMock(); m.st.fullExport = true; m.st.users.admin1 = { password: 'Pass12345', must_change: false, roles: ['admin', 'officer'], fails: 0, active: true };
  const url = await m.listen(), dir = tmp(), c = new Client({ dataDir: dir, secretBox: box, allowLocal: true }); await c.start(); await c.saveSettings({ gatewayUrl: url }); await c.login('admin1', 'Pass12345');
  return { m, c, dir, url, reset: (pw) => Object.assign(m.st.users.admin1, { password: pw, must_change: true }), end: () => { c.shutdown(); m.close(); } };
}
const until = async (f) => { for (let i = 0; i < 60; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
test('ลืมรหัสบนเครื่องหลัก: รีเซ็ตในเว็บแล้วใช้รหัสชั่วคราวเข้าได้ ต้องตั้งรหัสใหม่ และเว็บได้รหัสใหม่ด้วย', async () => {
  const x = await setup();
  try {
    await x.c.migrateAll(); await x.c.logout();
    for (let i = 0; i < 4; i++) await assert.rejects(x.c.login('admin1', 'ผิดแน่นอน'), /ไม่ถูกต้อง/); await assert.rejects(x.c.login('admin1', 'ผิดแน่นอน'), /ล็อก/);
    x.reset('TempAbc234'); const s = await x.c.login('admin1', 'TempAbc234'); assert.strictEqual(s.screen, 'must_change', 'ปลดล็อกและบังคับตั้งรหัสใหม่');
    await assert.rejects(x.c.changePassword('TempAbc234', 'สั้น'), /8 ตัว/); await x.c.changePassword('TempAbc234', 'NewPass777'); assert.strictEqual(x.c.state.screen, 'main');
    assert.ok(await until(() => x.m.st.users.admin1.password === 'NewPass777' && x.c.remote.linked()), 'เว็บได้รหัสเดียวกัน และเชื่อมต่อกันเหมือนเดิม');
    await x.c.logout(); await assert.rejects(x.c.login('admin1', 'Pass12345'), /ไม่ถูกต้อง/); assert.strictEqual((await x.c.login('admin1', 'NewPass777')).screen, 'main');
    await x.c.logout(); x.reset('TempAbc234'); await assert.rejects(x.c.login('admin1', 'TempAbc234'), /ไม่ถูกต้อง/, 'รหัสชั่วคราวเดิมใช้ซ้ำไม่ได้');
  } finally { x.end(); }
});
test('รหัสบนเว็บที่ไม่ใช่รหัสชั่วคราว บัญชีที่ปิด และตอนไม่มีอินเทอร์เน็ต เข้าเครื่องหลักด้วยทางนี้ไม่ได้', async () => {
  const x = await setup();
  try {
    await x.c.migrateAll(); await x.c.logout();
    Object.assign(x.m.st.users.admin1, { password: 'WebOnly999', must_change: false }); await assert.rejects(x.c.login('admin1', 'WebOnly999'), /ไม่ถูกต้อง/);
    x.reset('TempXyz987'); x.m.st.offline = true; await assert.rejects(x.c.login('admin1', 'TempXyz987'), /ไม่ถูกต้อง/); x.m.st.offline = false;
    x.m.st.users.stranger = { password: 'Temp55555', must_change: true, roles: ['admin'], fails: 0, active: true }; await assert.rejects(x.c.login('stranger', 'Temp55555'), /ไม่ถูกต้อง/, 'บัญชีที่ไม่มีในเครื่อง');
    assert.strictEqual((await x.c.login('admin1', 'Pass12345')).screen, 'main', 'รหัสเดิมยังใช้ได้จนกว่าจะเข้าด้วยรหัสชั่วคราว');
  } finally { x.end(); }
});
test('จำชื่อผู้ใช้ล่าสุด ไม่จำรหัส · เครื่องที่ใช้ร่วมกันไม่จำ', async () => {
  const x = await setup();
  try {
    await x.c.logout(); const f = path.join(x.dir, 'settings.json'); assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).lastUser, 'admin1'); assert.ok(!fs.readFileSync(f, 'utf8').includes('Pass12345'));
    await x.c.saveSettings({ clearOnLogout: true }); await x.c.login('admin1', 'Pass12345'); assert.strictEqual(x.c.settings.lastUser, '');
  } finally { x.end(); }
});
