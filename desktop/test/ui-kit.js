'use strict';
/** ตัวช่วยเดินหน้าจอในโปรแกรมจริง: นับคลิก ช่องที่กรอก และระยะที่ต้องเลื่อน · ถ่ายภาพ */
const fs = require('fs'), os = require('os'), path = require('path');
const { createMock } = require('./mock-gateway');
const box = { encrypt: (s) => 'e:' + Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s.slice(2), 'base64').toString() };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports.kit = async (boot, seed, OUT, size, opt) => {
  opt = opt || {};
  const m = createMock(), url = await m.listen(); await seed(m.st);
  const dir = opt.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'w-')), docRoot = opt.docRoot || fs.mkdtempSync(path.join(os.tmpdir(), 'wd-'));
  const opened = [], revealed = [], clipped = [], printed = []; let K = null; const win = boot({ openPath: async (p) => { opened.push(p); return ''; }, reveal: (p) => revealed.push(p), downloads: dir, pickDir: async () => K.pickDir || '', pickFiles: async () => K.pickFiles || [], print: async (f) => { printed.push(...f); }, clip: async (f) => { clipped.push(f); }, dataDir: dir, secretBox: box, allowLocal: true, docRoot, pdf: { convert: opt.pdf || (async (j) => { await wait(900); j.forEach((x) => fs.writeFileSync(x.dst, 'PDF')); return { ok: true, results: j.map((x) => ({ src: x.src, ok: true })) }; }) } });
  win.setContentSize(...(size || [1366, 700]));
  const errs = []; win.webContents.on('console-message', (e) => { const t = e.message || ''; if (/error|Uncaught/i.test(t + e.level) && !/Security Warning/.test(t)) errs.push(t + ' @' + String(e.sourceId).split('/').pop() + ':' + e.lineNumber); });
  const js = (c) => win.webContents.executeJavaScript(c);
  const J = JSON.stringify; K = { m, url, st: m.st, win, js, wait, errs, dir, docRoot, opened, revealed, clipped, printed, click_n: 0, field_n: 0, scroll: 0, n: 0 };
  // รอรายการงานหลังเข้าสู่ระบบ: ตั้งแต่ 0.17 หน้าแรกคือหน้าไอคอน จึงเปิดงานจัดซื้อให้ก่อน
  K.until = async (c, l, ms) => { const go = c.includes('#proc-list tr.p-card'); for (let i = 0; i < (ms || 8000) / 50; i++) { if (await js(c)) { if (go && await js("window.App&&App.viewNow&&App.viewNow()==='home'")) { await js("App.setView('proc');1"); await wait(200); } return; } await wait(50); } throw new Error('รอไม่ถึง: ' + l); };
  K.shot = async (name) => { if (!OUT) return; await wait(320); const i = await win.webContents.capturePage(); fs.writeFileSync(path.join(OUT, String(++K.n).padStart(2, '0') + '-' + name + '.png'), i.toPNG()); };
  // เลื่อนเท่าที่จำเป็นให้เห็นเป้าหมายทั้งอัน แล้วบวกระยะ (หน่วยเป็นพิกเซล)
  K.see = async (s) => { const d = await js(`(()=>{const e=typeof ${J(s)}==='string'&&document.querySelector(${J(s)});if(!e)return -1;let p=e.parentElement;while(p&&!(/(auto|scroll)/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight+2))p=p.parentElement;if(!p)return 0;const r=e.getBoundingClientRect(),q=p.getBoundingClientRect();let d=0;if(r.bottom>q.bottom)d=r.bottom-q.bottom+20;else if(r.top<q.top)d=r.top-q.top-20;const a=p.scrollTop;p.scrollTop+=d;return Math.abs(p.scrollTop-a)})()`); if (d < 0) throw new Error('ไม่พบ ' + s); K.scroll += d; };
  // แท็บเมนูเดิมไม่มีแล้ว (0.17): เปิดหน้าผ่านทะเบียนเครื่องมือเหมือนกดไอคอน
  K.click = async (s) => { const v = /^(?:#main-nav )?\[data-view="?(\w+)"?\]$/.exec(s); if (s === '#btn-settings' && await js("!document.getElementById('btn-settings').offsetParent")) { K.click_n++; await js("App.settings('doc');1"); await wait(60); return; } if (v) { K.click_n++; await js(`Tools.open('${v[1]}')`); await wait(60); return; } if (s === '#btn-logout') { await js("App.setView('me');1"); await wait(60); }
    await js(`(()=>{const e=document.querySelector(${J(s)}),d=e&&e.closest('#v-setup [data-sec]');if(d&&!d.offsetParent)App.settings(d.dataset.sec)})()`); // หน้าตั้งค่าแบ่งเป็นหัวข้อ
    await K.see(s); K.click_n++; const ok = await js(`(()=>{const e=document.querySelector(${J(s)});if(e.disabled||!e.offsetParent&&getComputedStyle(e).position!=='fixed')return false;e.focus();e.click();return true})()`); if (!ok) throw new Error('กดไม่ได้ ' + s); await wait(60); };
  K.press = async (t, root) => { const f = `[...document.querySelectorAll(${J(root || 'button,a')})].filter(b=>b.offsetParent&&!b.disabled&&b.textContent.includes(${J(t)}))[0]`; if (!(await js(`!!(${f})`))) throw new Error('ไม่มีปุ่ม ' + t); await js(`${f}.setAttribute('data-kit','1')`); await K.see('[data-kit]'); K.click_n++; await js(`(()=>{const e=document.querySelector('[data-kit]');e.removeAttribute('data-kit');e.focus();e.click()})()`); await wait(60); };
  K.type = async (s, v) => { await K.see(s); K.field_n++; await js(`(()=>{const e=document.querySelector(${J(s)});e.focus();e.value=${J(v)};e.dispatchEvent(new Event('input',{bubbles:true}));if(e.type==='date'||e.classList.contains('dt-in')||e.tagName==='SELECT')e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await wait(40); };
  K.pick = async (s, v) => { await K.type(s, v); await K.until("!!document.querySelector('.combo-list [data-i]')", 'รายการให้เลือก ' + v); await js("document.querySelector('.combo-list [data-i]').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))"); await wait(90); };
  /** หยิบพัสดุจากช่องค้นหา (กดรายการแรกที่ตรง) */
  K.take = async (v) => { await K.type('#ct-q', v); await K.until("!!document.querySelector('#ct-l [data-ci]')", 'พัสดุ ' + v); await K.click('#ct-l [data-ci]'); await wait(60); };
  K.sum = () => ({ clicks: K.click_n, fields: K.field_n, scroll: Math.round(K.scroll) });
  if (opt.beforeLoad) await opt.beforeLoad(K);
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  return K;
};
