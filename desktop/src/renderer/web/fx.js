/* fx.js — การเคลื่อนไหวของหน้าจอ: สั้น (ราว 0.1–0.16 วินาที) ให้เห็นว่าสิ่งที่เปิดมาจากการกดตรงไหน
 * ขยับเฉพาะ transform กับ opacity ของชิ้นที่เพิ่งเปิด ไม่หน่วงการกดหรือพิมพ์ (ข้อมูลขึ้นครบก่อน แล้วค่อยขยับ)
 * ปิดได้ที่ ตั้งค่า > หน้าจอ และปิดเองเมื่อ Windows ตั้งไม่ให้แสดงภาพเคลื่อนไหว */
(function () {
  'use strict';
  var root = document.documentElement, calm = window.matchMedia('(prefers-reduced-motion: reduce)'), px = 0, py = 0;
  function on() { return root.dataset.fx !== 'off' && !calm.matches; }
  // จุดที่กดล่าสุด (เมาส์ หรือปุ่มที่กดด้วยคีย์บอร์ด) = จุดที่กล่องขยายออกมา
  document.addEventListener('pointerdown', function (e) { px = e.clientX; py = e.clientY; }, true);
  document.addEventListener('keydown', function (e) { if (e.key !== 'Enter' && e.key !== ' ') return; var r = e.target.getBoundingClientRect && e.target.getBoundingClientRect(); if (r && r.width) { px = r.left + r.width / 2; py = r.top + r.height / 2; } }, true);
  function play(el, frames, ms) { return el && on() && el.animate ? el.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)' }) : null; }
  window.FX = {
    on: on,
    set: function (v) { root.dataset.fx = v ? '' : 'off'; },
    /** เนื้อหาใหม่เข้ามาแทนที่เดิม · from: 'right' ลึกเข้าไป, 'left' ถอยกลับ, 'down' กางลง */
    enter: function (el, from) { return play(el, [{ opacity: from ? .25 : .4, transform: from === 'right' ? 'translateX(14px)' : from === 'left' ? 'translateX(-14px)' : from === 'down' ? 'translateY(-8px)' : 'none' }, { opacity: 1, transform: 'none' }], 140); },
    /** แถวที่เพิ่งกลับมา */
    glow: function (el) { if (el && on()) el.animate([{ backgroundColor: getComputedStyle(root).getPropertyValue('--sel') }, { backgroundColor: 'transparent' }], { duration: 900, easing: 'ease-out' }); },
    /** กล่องโต้ตอบ: ขยายออกจากจุดที่กด */
    pop: function (el) { if (!on()) return; var r = el.getBoundingClientRect(); el.style.transformOrigin = (px - r.left) + 'px ' + (py - r.top) + 'px'; play(el, [{ opacity: .2, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], 140); },
    /** เก็บกล่อง: กดอย่างอื่นต่อได้ทันที กล่องค่อยจางหาย */
    leave: function (el) { var a = play(el, [{ opacity: 1 }, { opacity: 0 }], 90); if (!a) { el.remove(); return; } el.className += ' going'; el.style.pointerEvents = 'none'; el.setAttribute('aria-hidden', 'true'); a.onfinish = a.oncancel = function () { el.remove(); }; },
    /** จำตำแหน่งแถวก่อนวาดใหม่ แล้วเลื่อนจากที่เดิมไปที่ใหม่ (แถวไม่กระโดด) */
    shift: function (box, key, redraw) {
      if (!on()) return redraw(); var was = {}, H = window.innerHeight, each = function (fn) { Array.prototype.forEach.call(box.querySelectorAll('[' + key + ']'), function (e) { fn(e, e.getAttribute(key), e.getBoundingClientRect()); }); };
      each(function (e, k, r) { was[k] = r.top; }); redraw();
      each(function (e, k, r) { if (was[k] === undefined) return; var d = Math.max(-220, Math.min(220, was[k] - r.top)); if (Math.abs(d) > 2 && r.top < H && r.bottom > 0) play(e, [{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], 150); });
    }
  };
})();
