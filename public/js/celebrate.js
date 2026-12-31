// Confetti and "target hit" messages. Decoration only: everything still works without it, it never
// blocks a tap, and people who ask their device for less motion get the words without the confetti.
(function () {
  'use strict';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var COLOURS = ['#ffd34d', '#308eff', '#16a34a', '#f97316', '#e11d48', '#a855f7'];
  var layer = null; var bits = []; var running = false;

  function frame() {
    var ctx = layer.getContext('2d');
    ctx.clearRect(0, 0, layer.width, layer.height);
    bits = bits.filter(function (b) { return b.y < layer.height + 20 && b.life > 0; });
    bits.forEach(function (b) {
      b.x += b.vx; b.y += b.vy; b.vy += 0.12; b.vx *= 0.99; b.turn += b.spin; b.life--;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.turn);
      ctx.fillStyle = b.c; ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); ctx.restore();
    });
    if (bits.length) window.requestAnimationFrame(frame);
    else { running = false; layer.remove(); layer = null; }
  }
  function confetti(n) {
    if (calm) return;
    if (!layer) {
      layer = document.createElement('canvas');
      layer.className = 'confetti-layer'; layer.setAttribute('aria-hidden', 'true');
      layer.width = window.innerWidth; layer.height = window.innerHeight;
      document.body.appendChild(layer);
    }
    for (var i = 0; i < n; i++) {
      bits.push({ x: layer.width * Math.random(), y: -20 - Math.random() * 120, vx: Math.random() * 4 - 2, vy: 1 + Math.random() * 3,
        s: 8 + Math.random() * 8, c: COLOURS[i % COLOURS.length], turn: Math.random() * 6, spin: Math.random() * 0.3 - 0.15, life: 260 });
    }
    if (!running) { running = true; window.requestAnimationFrame(frame); }
  }
  var toastTimer = null;
  function toast(text) {
    var t = document.querySelector('.cheer-toast');
    if (!t) { t = document.createElement('p'); t.className = 'cheer-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3500);
  }
  window.P4UCheer = { confetti: confetti, toast: toast };

  // A page with something to celebrate: once a day per device, so it stays special.
  var el = document.querySelector('[data-confetti]');
  if (el) {
    var key = 'p4u-cheer:' + (el.getAttribute('data-confetti-key') || new Date().toDateString());
    var seen = false;
    try { seen = window.localStorage.getItem(key) === '1'; window.localStorage.setItem(key, '1'); } catch (e) { /* no storage: just celebrate */ }
    if (!seen) confetti(el.getAttribute('data-confetti') === 'big' ? 160 : 70);
  }
})();
