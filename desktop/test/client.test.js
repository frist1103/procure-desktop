'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMock } = require('./mock-gateway');
const { Client, stampMinus } = require('../src/main/client');
const { isGatewayUrl } = require('../src/main/gateway');

// แทนที่เก็บรหัสของ Windows ในการทดสอบ (กลับด้านข้อความ + ป้าย) ตรวจว่าไม่เก็บสิทธิ์เข้าใช้งานแบบตัวตรง
const box = { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64').split('').reverse().join(''), decrypt: (s) => Buffer.from(s.slice(4).split('').reverse().join(''), 'base64').toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'procure-'));
const mk = (dir) => new Client({ dataDir: dir, secretBox: box, allowLocal: true });

test('ลิงก์เชื่อมต่อ: รับเฉพาะลิงก์ Apps Script /exec', () => {
  assert.ok(isGatewayUrl('https://script.google.com/macros/s/AKfy-abc_123/exec'));
  assert.ok(isGatewayUrl('https://script.google.com/a/macros/example.ac.th/s/AKfy/exec'));
  assert.ok(!isGatewayUrl('https://evil.example.com/macros/s/x/exec'));
  assert.ok(!isGatewayUrl('http://127.0.0.1:9/exec'));
});

test('เวลา: ถอยหลังกี่วินาทีแบบเวลาไทย', () => {
  assert.strictEqual(stampMinus('2026-12-22 09:00:03', 5), '2026-12-22 08:59:58');
  assert.strictEqual(stampMinus('', 5), '');
});

test('ลำดับเต็ม: ตั้งค่า → เข้าสู่ระบบ → บังคับเปลี่ยนรหัส → ดึงข้อมูล → เปิดโปรแกรมใหม่ → ดึงเฉพาะที่เปลี่ยน', async () => {
  const m = createMock(); const url = await m.listen(); const dir = tmp();
  try {
    const c = mk(dir);
    await c.start();
    assert.strictEqual(c.state.screen, 'setup');
    await c.saveSettings({ gatewayUrl: url });
    assert.strictEqual(c.state.screen, 'login');
    assert.strictEqual(c.settings.env, 'test');

    await assert.rejects(c.login('officer1', 'wrong'), (e) => e.code === 'BAD_LOGIN');
    await c.login('officer1', 'Temp12345');
    assert.strictEqual(c.state.screen, 'must_change');
    const sess = fs.readFileSync(path.join(dir, 'session.json'), 'utf8');
    assert.ok(!/Temp12345/.test(sess), 'ไม่เก็บรหัสผ่าน');
    const tok = Object.keys(m.st.sessions)[0];
    assert.ok(!sess.includes(tok), 'สิทธิ์เข้าใช้งานเข้ารหัสก่อนเก็บ');

    await assert.rejects(c.changePassword('Temp12345', 'short'), (e) => e.code === 'WEAK_PASSWORD');
    await c.changePassword('Temp12345', 'NewPass9999');
    assert.strictEqual(c.state.screen, 'main');
    assert.strictEqual(c.listProcs().length, 2);
    assert.strictEqual(c.listProcs()[0].proc_id, 'PR00002', 'ใหม่สุดก่อน');
    assert.strictEqual(c.listProcs()[0].vendor, 'ร้านทดสอบ');
    assert.strictEqual(c.getProc('PR00001').items[0].description, 'โดรน');
    assert.ok(Array.isArray(c.getRef().ref.vendors), 'ข้อมูลอ้างอิงแบบย่อถูกแปลงเป็นรายการ');
    assert.strictEqual(c.getRef().ref.personnel[0].full_name, 'ครูทดสอบ หนึ่ง');
    assert.strictEqual(c.listProcs({ q: 'PR00001' }).length, 1);
    assert.strictEqual(c.listProcs({ status: 'requested' }).length, 1);
    c.shutdown();

    // เปิดโปรแกรมใหม่: ใช้เซสชันเดิม ไม่ต้องเข้าสู่ระบบ, ข้อมูลอ้างอิงไม่ดึงซ้ำ, ได้งานที่แก้ใหม่
    m.st.now += 60e3;
    m.st.procs.PR00002.proc.subject = 'แก้ชื่อแล้ว';
    m.st.procs.PR00002.proc.updated_at = m.stamp(m.st.now - 1000);
    m.st.log.length = 0;
    const c2 = mk(dir);
    await c2.start();
    assert.strictEqual(c2.state.screen, 'main');
    assert.strictEqual(c2.getProc('PR00002').proc.subject, 'แก้ชื่อแล้ว');
    assert.deepStrictEqual(m.st.log, ['ping', 'pull']);
    const r = await c2.sync();
    assert.strictEqual(r.ref, false, 'data_version เดิม ไม่ดึงข้อมูลอ้างอิงซ้ำ');
    m.st.dataVersion = 'v2';
    assert.strictEqual((await c2.sync()).ref, true, 'data_version เปลี่ยน ดึงข้อมูลอ้างอิงใหม่');
    // เครื่องที่เคยใช้รุ่น 0.5.0 เก็บข้อมูลอ้างอิงแบบย่อไว้: ต้องดึงใหม่เองแม้ data_version เดิม
    c2.store.set('ref_format', 1);
    assert.strictEqual((await c2.sync()).ref, true, 'ข้อมูลอ้างอิงแบบเก่าในเครื่อง ดึงใหม่');
    // เครื่องที่อัปเดตจาก 0.5.x → 0.6.0: มีข้อมูลอ้างอิงแบบแปลงแล้ว แต่ไม่มีฉบับย่อที่หน้างานจัดซื้อใช้ (ทะเบียนบุคลากรว่าง) → ต้องดึงใหม่
    c2.store.set('ref_format', 2); c2.store.db.run("DELETE FROM kv WHERE k='ref_raw'");
    assert.strictEqual((await c2.sync()).ref, true, 'ไม่มีฉบับย่อ ดึงใหม่');
    assert.strictEqual(c2.store.get('ref_raw').personnel.rows.length, 1, 'ทะเบียนบุคลากรสำหรับหน้างานจัดซื้อมาแล้ว');
    c2.shutdown();
  } finally { await m.close(); }
});

test('ถูกสั่งออก → กลับหน้าเข้าสู่ระบบ ข้อมูลในเครื่องยังอยู่; อินเทอร์เน็ตขัดข้อง → ออฟไลน์แต่ยังดูงานได้', async () => {
  const m = createMock(); m.st.users.officer1.must_change = false; const url = await m.listen(); const dir = tmp();
  try {
    const c = mk(dir);
    await c.saveSettings({ gatewayUrl: url });
    await c.login('officer1', 'Temp12345');
    assert.strictEqual(c.listProcs().length, 2);

    m.st.offline = true;
    assert.strictEqual(await c.sync(), null);
    assert.strictEqual(c.state.online, false);
    assert.strictEqual(c.listProcs().length, 2, 'ไม่มีอินเทอร์เน็ตก็ยังดูงานได้');
    m.st.offline = false;

    Object.values(m.st.sessions).forEach((s) => { s.revoked = true; });
    await assert.rejects(c.sync(), (e) => e.code === 'REVOKED');
    assert.strictEqual(c.state.screen, 'login');
    assert.ok(!fs.existsSync(path.join(dir, 'session.json')));
    await c.login('officer1', 'Temp12345');
    assert.strictEqual(c.listProcs().length, 2);
    c.shutdown();
  } finally { await m.close(); }
});

test('ลิงก์ผิด/หน้า HTML ไม่บันทึกค่า; ออกจากระบบแบบล้างข้อมูลในเครื่อง', async () => {
  const m = createMock(); m.st.users.officer1.must_change = false; const url = await m.listen(); const dir = tmp();
  try {
    const c = mk(dir);
    await assert.rejects(c.saveSettings({ gatewayUrl: 'https://example.com/x' }), (e) => e.code === 'BAD_URL');
    m.st.html = true;
    await assert.rejects(c.saveSettings({ gatewayUrl: url }), (e) => e.code === 'BAD_RESPONSE');
    assert.strictEqual(c.settings.gatewayUrl, '');
    m.st.html = false;
    await c.saveSettings({ gatewayUrl: url, clearOnLogout: true });
    await c.login('officer1', 'Temp12345');
    const dbDir = path.join(dir, 'db');
    assert.strictEqual(fs.readdirSync(dbDir).filter((f) => f.endsWith('.sqlite')).length, 1);
    await c.logout();
    assert.strictEqual(fs.readdirSync(dbDir).filter((f) => f.endsWith('.sqlite')).length, 0);
    assert.ok(m.st.log.includes('logout'));
  } finally { await m.close(); }
});
