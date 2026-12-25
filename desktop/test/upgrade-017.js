'use strict';
/** โฟลเดอร์ข้อมูลที่โปรแกรม 0.17.0 สร้าง เปิดต่อด้วยรุ่นนี้: node test/upgrade-017.js <โฟลเดอร์ซอร์ส 0.17.0> (ข้อมูลสมมติ) */
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const OLD = path.resolve(process.argv[2]), { Client: C17 } = require(path.join(OLD, 'src/main/client')), { Client } = require('../src/main/client');
const { createMock } = (() => { const m = require('./mock-gateway'); return { createMock: m.createMock || m.mock || m }; })(), { seed } = require('./ui-seed');
const { Machine } = require('../src/main/machine'); Machine.prototype.waitMs = 400; Machine.prototype.kickMs = 300; Machine.prototype.settle0 = 0;
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() }, tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'up-' + n + '-'));
const bg = async (c) => { let p; do { p = c._bg; await p; } while (p !== c._bg); };
const JOB = (subject, id) => ({ proc: Object.assign({ subject, method: 'เฉพาะเจาะจง', request_date: '2026-12-24', reason: 'ใช้สอน', budget_source: 'อุดหนุน', delivery_days: 7, vendor_id: 'V1' }, id ? { proc_id: id } : {}), items: [{ description: 'กระดาษถ่ายเอกสาร A4 80 แกรม', qty: 2, unit: 'รีม', unit_price: 120 }], specs: [], committees: [], quotes: [] });
(async () => {
  const k = createMock(), url = await k.listen(), st = k.st; await seed(st); st.fullExport = true; st.users.officer1.roles = ['officer', 'head', 'admin'];
  const mk = (C, d, r) => new C({ dataDir: d, secretBox: box, allowLocal: true, docRoot: r }), da = tmp('main'), ra = tmp('docs'), db = tmp('other'), rb = tmp('docs2');
  // 0.17.0: เครื่องพัสดุเป็นเครื่องหลัก ทำงานและจดบันทึกไว้ · อีกเครื่องเปิดดูอย่างเดียว
  let a = mk(C17, da, ra); await a.start(); await a.saveSettings({ gatewayUrl: url, deviceName: 'เครื่องพัสดุ' }); await a.login('officer1', 'NewPass9999'); await bg(a); await a.migrateAll(); await bg(a);
  const p = await a.procCall('apiProcSave', [JOB('งานจาก 0.17.0')]), before = {}; for (const t of ['Procurement', 'ProcItem', 'Vendor', 'Item', 'Counter', 'NumberLog', 'StockDoc', 'StockLine', 'Asset']) if (a.main.hasTable(t)) before[t] = a.main.rows(t).length; const dev = a.main.meta('claimed', null).device; await a.remote.push().catch(() => {}); await bg(a); a.shutdown();
  let b = mk(C17, db, rb); await b.start(); await b.saveSettings({ gatewayUrl: url, deviceName: 'โน้ตบุ๊ก' }); await b.login('officer1', 'NewPass9999'); await bg(b); await b.sync().catch(() => {}); b.shutdown();
  const step = (t) => console.log('ok   ' + t);
  // เปิดด้วยรุ่นใหม่ เว็บยังเป็นรุ่นเดิม และไม่มีอินเทอร์เน็ต
  st.offline = true; a = mk(Client, da, ra); await a.start(); if (a.getState().screen !== 'main') await a.login('officer1', 'NewPass9999'); await bg(a); assert.strictEqual(a.isLocal(), true); for (const t in before) assert.strictEqual(a.main.rows(t).length, before[t], t); step('เครื่องหลัก: เปิดโดยไม่มีอินเทอร์เน็ต ข้อมูลครบ ' + JSON.stringify(before));
  const c2 = (await a.procCall('apiProcConfirm', [JOB('งานจาก 0.17.0', p.proc_id), 2])).proc; assert.ok(c2.proc_no, 'ออกเลข'); step('ออกเลขต่อได้ เลข ' + c2.proc_no);
  st.offline = false; await a.heartbeat(); await bg(a); await a.remote.push(); assert.strictEqual(a.isLocal(), true); assert.strictEqual(a.main.meta('claimed', null).device, dev); step('เว็บรุ่นเดิม: ส่งข้อมูลขึ้นเว็บได้ ยังเป็นเครื่องหลัก');
  b = mk(Client, db, rb); await b.start(); if (b.getState().screen !== 'main') await b.login('officer1', 'NewPass9999'); await bg(b); assert.strictEqual(b.isLocal(), false); step('อีกเครื่อง: เปิดได้ จอ ' + b.getState().screen + ' ' + b.getState().mode);
  // เว็บขึ้นรุ่นใหม่ทีหลัง
  k.v18(); await a.remote.tick(true); a.machine._inAt = 0; await a.heartbeat(); await bg(a); assert.ok(a.machine.has('right') && a.isLocal() && !a.isReleased()); step('เว็บรุ่นใหม่: เครื่องหลักเดิมยังเป็นเครื่องหลัก ' + JSON.stringify((a.getState().machine || {}).holder));
  assert.strictEqual(a.getState().machine.relogin, true); await a.logout(); await a.login('officer1', 'NewPass9999'); for (let i = 0; i < 40 && a.getState().machine.relogin; i++) await new Promise((r) => setTimeout(r, 100)); await bg(a); assert.strictEqual(a.getState().machine.relogin, false); step('ขอให้เข้าสู่ระบบใหม่หนึ่งครั้ง แล้วเว็บรู้จักเครื่องหลัก: ' + st.devices[dev].name);
  await b.heartbeat(); await bg(b); assert.ok(b.machine.draftMode() && b.getState().machine.relogin); await b.logout(); await b.login('officer1', 'NewPass9999'); await bg(b); st.devices[b.machine.id()].can = true; await b.machine.update(); await bg(b); assert.ok(b.machine.draftMode() && !b.getState().machine.relogin); step('อีกเครื่อง: กรอกงานร่างได้ เห็นเครื่องหลักชื่อ ' + b.getState().machine.holder.name);
  await b.machine.ask('ลอง'); a.machine._inAt = 0; await a.heartbeat(); await bg(a); await a.handoverRelease(b.machine.id()); await bg(a); await b.machine.poll(); await bg(b); assert.ok(b.isLocal() && !a.isLocal()); assert.ok(b.main.rows('Procurement').some((r) => r.proc_no === c2.proc_no)); step('ส่งต่อระหว่างสองเครื่องที่อัปเดตแล้ว ข้อมูลครบ');
  a.shutdown(); b.shutdown(); await Promise.race([k.close(), new Promise((r) => setTimeout(r, 500))]); console.log('DONE 0'); process.exit(0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
