/* Small UI motion: origin-aware pop-ups and menu stagger. Respects reduced motion. */
(function () {
  'use strict';
  var reduce = matchMedia('(prefers-reduced-motion: reduce)');
  var last = null;

  // stagger index for mobile menu links
  document.querySelectorAll('.mobile-nav-links li').forEach(function (li, i) { li.style.setProperty('--i', i); });

  // remember where the person last tapped
  document.addEventListener('click', function (e) {
    var x = e.clientX, y = e.clientY;
    if (!x && !y && e.target && e.target.getBoundingClientRect) {
      var r = e.target.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + r.height / 2;
    }
    last = { x: x, y: y, t: Date.now() };
  }, true);

  function grow(m) {
    if (reduce.matches || !m) return;
    var card = m.querySelector('.bk-picker-card'); if (!card) return;
    var o = last && Date.now() - last.t < 1500 ? last : null; if (!o) return;
    var r = card.getBoundingClientRect(); if (!r.width) return;
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    card.style.transformOrigin = Math.max(0, Math.min(r.width, o.x - r.left)) + 'px ' + Math.max(0, Math.min(r.height, o.y - r.top)) + 'px';
    card.style.setProperty('--dx', ((o.x - cx) * 0.55) + 'px');
    card.style.setProperty('--dy', ((o.y - cy) * 0.55) + 'px');
    m.classList.remove('grow'); void m.offsetWidth; m.classList.add('grow');
  }

  // booking picker (shown by removing [hidden]) and plan picker (added to body)
  var bp = document.getElementById('bkPicker');
  if (bp) new MutationObserver(function () { if (!bp.hidden) grow(bp); else bp.classList.remove('grow'); }).observe(bp, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(function (list) {
    list.forEach(function (l) { l.addedNodes.forEach(function (n) { if (n.id === 'plPicker') grow(n); }); });
  }).observe(document.body, { childList: true });

  // spotlight order: cards light up one at a time when their grid scrolls into view
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        if (!en.isIntersecting) return; io.unobserve(en.target);
        en.target.querySelectorAll('.pk-card').forEach(function (c, i) { setTimeout(function () { c.classList.add('lit'); }, reduce.matches ? 0 : i * 260); });
      });
    }, { threshold: 0.25 });
    document.querySelectorAll('.pk-grid').forEach(function (g) { g.querySelectorAll('.pk-card').forEach(function (c) { c.classList.add('pre'); }); io.observe(g); });
  }
})();
