/* JM Details — client-experience extras: package finder, next opening, ZIP check, gallery filters. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var lang = function () { return (typeof currentLang !== 'undefined' && currentLang === 'es') ? 'es' : 'en'; };
  var t = function (en, es) { return lang() === 'es' ? es : en; };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // ───── package finder ─────
  var Q = [
    { q: ['What do you want most?', '¿Qué es lo que más quieres?'], o: [['Keep it clean', 'Mantenerlo limpio', 'c'], ['Make it look new again', 'Que se vea como nuevo', 'n'], ['Protect it long term', 'Protegerlo a largo plazo', 'p']] },
    { q: ['How does the car look right now?', '¿Cómo se ve el carro ahora?'], o: [['Pretty good', 'Bastante bien', 'g'], ['Dirty inside and out', 'Sucio por dentro y por fuera', 'd'], ['Swirls and scratches in the paint', 'Remolinos y rayones en la pintura', 's']] },
    { q: ['How big a job are you after?', '¿Qué tan completo lo quieres?'], o: [['Quick and simple', 'Rápido y simple', 'l'], ['A solid detail', 'Un detailing completo', 'm'], ['The best result possible', 'El mejor resultado posible', 'h']] }
  ];
  var R = {
    essential: { n: ['The Essential Detail', 'El Detailing Esencial'], p: ['From $120', 'Desde $120'], d: ['A thorough clean inside and out. Great for regular upkeep.', 'Una limpieza completa por dentro y por fuera. Ideal para mantenimiento regular.'] },
    signature: { n: ['The Signature Detail', 'El Detailing Signature'], p: ['From $165', 'Desde $165'], d: ['Deeper interior work and the full exterior. Best for a car that needs real attention.', 'Trabajo interior más profundo y exterior completo. Ideal para un carro que necesita atención.'] },
    gloss: { n: ['Gloss Recovery', 'Recuperación de Brillo'], p: ['From $350', 'Desde $350'], d: ['Paint correction that removes swirls and brings back depth and shine.', 'Corrección de pintura que elimina remolinos y devuelve profundidad y brillo.'] },
    diamond: { n: ['Diamond Shield', 'Diamond Shield'], p: ['From $500', 'Desde $500'], d: ['Paint correction plus long-lasting protection for the finish.', 'Corrección de pintura más protección duradera para el acabado.'] }
  };
  var ans = [], step = 0;
  function pick() {
    var s = ans.join('');
    if ((/s/.test(s) && /h/.test(s)) || (/p/.test(s) && /h/.test(s))) return 'diamond';
    if (/s/.test(s) || (/n/.test(s) && /m|h/.test(s))) return 'gloss';
    if (/d/.test(s) || /m/.test(s)) return 'signature';
    return 'essential';
  }
  function drawQuiz() {
    var box = $('#finderBox'); if (!box) return;
    box.textContent = '';
    if (step >= Q.length) {
      var key = pick(), r = R[key];
      box.appendChild(el('p', 'fd-kicker', t('Your match', 'Tu mejor opción')));
      box.appendChild(el('h3', 'fd-result', t(r.n[0], r.n[1])));
      box.appendChild(el('p', 'fd-desc', t(r.d[0], r.d[1])));
      box.appendChild(el('p', 'fd-price', t(r.p[0], r.p[1])));
      var row = el('div', 'fd-row');
      var go = el('button', 'btn-primary fd-go', t('Choose size and book', 'Elegir tamaño y reservar')); go.type = 'button';
      go.addEventListener('click', function () { if (window.JMBooking && JMBooking.open) JMBooking.open(key); });
      var again = el('button', 'fd-link', t('Start over', 'Empezar de nuevo')); again.type = 'button';
      again.addEventListener('click', function () { ans = []; step = 0; drawQuiz(); });
      row.appendChild(go); row.appendChild(again); box.appendChild(row);
      return;
    }
    var q = Q[step];
    var bar = el('div', 'fd-bar'); var i = el('i'); i.style.width = (step / Q.length * 100) + '%'; bar.appendChild(i); box.appendChild(bar);
    box.appendChild(el('h3', 'fd-q', t(q.q[0], q.q[1])));
    var opts = el('div', 'fd-opts');
    q.o.forEach(function (o) {
      var b = el('button', 'fd-opt', t(o[0], o[1])); b.type = 'button';
      b.addEventListener('click', function () { ans.push(o[2]); step++; drawQuiz(); });
      opts.appendChild(b);
    });
    box.appendChild(opts);
  }

  // ───── next opening chip ─────
  var next = null;
  function todayNY() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  function fmt12(hhmm) { var a = hhmm.split(':').map(Number); return ((a[0] + 11) % 12 + 1) + ':' + String(a[1]).padStart(2, '0') + ' ' + (a[0] < 12 ? 'AM' : 'PM'); }
  function loadNext() {
    var m = todayNY().slice(0, 7);
    function ask(month, again) {
      fetch('/api/availability?month=' + month + '&minutes=180', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j) return;
          var ds = Object.keys(j.days || {}).sort();
          if (ds.length) { next = { d: ds[0], t: j.days[ds[0]][0] }; drawNext(); }
          else if (again) { var a = month.split('-').map(Number); ask(new Date(Date.UTC(a[0], a[1], 1)).toISOString().slice(0, 7), false); }
        }).catch(function () {});
    }
    ask(m, true);
  }
  function drawNext() {
    if (!next) return;
    var d = new Intl.DateTimeFormat(lang() === 'es' ? 'es-US' : 'en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(next.d + 'T12:00:00Z'));
    ['#nextOpen', '#nextOpen2'].forEach(function (q) {
      var c = $(q); if (!c) return;
      c.textContent = '';
      c.appendChild(el('span', 'dot'));
      c.appendChild(el('span', null, t('Next opening: ', 'Próximo horario: ') + d + ' · ' + fmt12(next.t)));
      c.hidden = false;
    });
  }

  // ───── ZIP check ─────
  function zipCheck() {
    var f = $('#zipForm'); if (!f) return;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var z = f.elements.zip.value.trim(), out = $('#zipOut');
      out.className = 'zip-out';
      if (!/^\d{5}$/.test(z)) { out.textContent = t('Enter a 5-digit ZIP code.', 'Escribe un código postal de 5 dígitos.'); return; }
      if (/^33[0-3]\d\d$/.test(z)) { out.classList.add('ok'); out.textContent = t('Yes, we come to you in ' + z + '.', 'Sí, vamos a ti en ' + z + '.'); }
      else { out.classList.add('no'); out.textContent = t('That ZIP may be outside our area. Call or text (305) 927-8595 and we’ll check.', 'Ese código postal podría estar fuera de nuestra zona. Llama o escribe al (305) 927-8595 y lo revisamos.'); }
    });
  }

  // ───── gallery filters ─────
  var CAT = { 'Full Detail': 'full', 'Exterior Shine': 'ext', 'Paint Gloss': 'ext', 'Close-Up': 'ext', 'Night Detail': 'ext', 'Interior Detail': 'int', 'Rear Cabin': 'int', 'Trunk Detail': 'int', 'Foam Bath': 'foam', 'Foam Wash': 'foam', 'In Action': 'foam', 'Wheel Detail': 'foam' };
  var FL = [['all', 'All', 'Todo'], ['full', 'Full Detail', 'Detalle Completo'], ['ext', 'Exterior', 'Exterior'], ['int', 'Interior', 'Interior'], ['foam', 'Foam & Wheels', 'Espuma y Rines']];
  var curFilter = 'all';
  function drawFilters() {
    var bar = $('#galFilters'); if (!bar) return;
    bar.textContent = '';
    FL.forEach(function (f) {
      var b = el('button', 'gf' + (curFilter === f[0] ? ' on' : ''), t(f[1], f[2])); b.type = 'button';
      b.setAttribute('aria-pressed', curFilter === f[0] ? 'true' : 'false');
      b.addEventListener('click', function () { curFilter = f[0]; applyFilter(); drawFilters(); });
      bar.appendChild(b);
    });
  }
  function applyFilter() {
    $$('.gallery-item').forEach(function (it) {
      var s = $('.gallery-service', it); var key = s ? (s.getAttribute('data-en') || '').trim() : '';
      it.hidden = !(curFilter === 'all' || CAT[key] === curFilter);
    });
  }

  function onLang() { drawQuiz(); drawNext(); drawFilters(); }
  function init() { drawQuiz(); loadNext(); zipCheck(); drawFilters(); }
  window.JMExtras = { onLang: onLang };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
