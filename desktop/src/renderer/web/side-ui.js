/* side-ui.js — เมนูซ้ายแบบเดียวกันทุกหน้า: หัวหมวดเด่นกว่ารายการ กดหัวหมวดเพื่อพับหรือกาง (จำไว้ในเครื่องนี้)
 * A.side(กล่อง, รหัสหน้า, [{ id, h:'หัวหมวด', items:[{ t, sub, n, ic, on, at:'data-t="x"', x:'ปุ่มท้ายรายการ' }] }]) · หน้านั้นจัดการการกดรายการเองจาก at */
(function () {
  'use strict';
  var A = window.App, esc = A.esc, SHUT = null;
  function shut() { if (!SHUT) SHUT = A.pref('sideShut') || {}; return SHUT; }
  A.side = function (el, id, groups) {
    var h = groups.filter(function (g) { return g.items.length || g.empty; }).map(function (g) {
      var key = id + ':' + g.id, off = !!shut()[key];
      return '<div class="sm-g' + (off ? ' off' : '') + '"><button type="button" class="sm-h" data-sg="' + key + '" aria-expanded="' + !off + '"><span>' + esc(g.h) + '</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button><div class="sm-b">' +
        (g.items.length ? g.items.map(function (x) {
          return '<div class="sm-r' + (x.on ? ' on' : '') + '"><button type="button" class="sm-i" ' + (x.at || '') + (x.on ? ' aria-current="true"' : '') + ' title="' + esc(x.title || x.t) + '">' + (x.ic || '') + '<span>' + esc(x.t) + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span>' + (x.n !== undefined && x.n !== '' ? '<em>' + esc(x.n) + '</em>' : '') + '</button>' + (x.x || '') + '</div>';
        }).join('') : '<p class="muted small">' + g.empty + '</p>') + '</div></div>';
    }).join('');
    if (el.__h !== h) { var top = el.scrollTop; el.__h = h; el.innerHTML = h; el.scrollTop = top; }
    el.classList.add('sm');
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-sg]'); if (!b) return; var g = b.parentNode, k = b.getAttribute('data-sg'), off = !g.classList.contains('off');
    e.stopPropagation(); g.classList.toggle('off', off); b.setAttribute('aria-expanded', String(!off)); if (off) shut()[k] = 1; else delete shut()[k]; A.pref('sideShut', shut()); var nav = g.parentNode; nav.__h = '';
  }, true);
})();
