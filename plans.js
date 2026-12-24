/* JM Details — maintenance plans: pick your visit day, then pay by card (Stripe subscription). */
(function () {
  'use strict';
  var cat = null, live = false, plan = null, st = null;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var lang = function () { return (typeof currentLang !== 'undefined' && currentLang === 'es') ? 'es' : 'en'; };
  var t = function (en, es) { return lang() === 'es' ? es : en; };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  function addDays(d, n) { var a = d.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n)).toISOString().slice(0, 10); }
  function fmt12(h) { var a = h.split(':').map(Number); return ((a[0] + 11) % 12 + 1) + ':' + String(a[1]).padStart(2, '0') + ' ' + (a[0] < 12 ? 'AM' : 'PM'); }
  function fmtDate(d, o) { return new Intl.DateTimeFormat(lang() === 'es' ? 'es-US' : 'en-US', Object.assign({ timeZone: 'UTC' }, o)).format(new Date(d + 'T12:00:00Z')); }
  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  // "Every Monday at 10:00 AM" / "Every other Thursday ..." / "The 4th of every month ..."
  function describe(p, d, tm) {
    var es = lang() === 'es', wd = fmtDate(d, { weekday: 'long' }), at = (es ? ' a las ' : ' at ') + fmt12(tm);
    if (p.freq === 'weekly') return (es ? 'Cada ' : 'Every ') + wd + at;
    if (p.freq === 'biweekly') return (es ? 'Cada dos ' : 'Every other ') + wd + at;
    var n = Number(d.slice(8)); return es ? 'El día ' + n + ' de cada mes' + at : 'The ' + ord(n) + ' of every month' + at;
  }

  // ───── init ─────
  function init() {
    var btns = $$('[data-start-plan]');
    fetch('/catalog.json').then(function (r) { return r.json(); }).then(function (c) {
      cat = c; returnBanner();
      if (!btns.length || !(c.payment && c.payment.stripeEnabled === true)) return;
      return fetch('/api/stripe-status', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.plans) return; live = true;
        btns.forEach(function (b) { b.hidden = false; });
        var en = 'Tap Start plan, choose your day and time, then set up automatic payments by card. You are charged the per-visit price on your schedule. Cancel anytime by calling or texting us.';
        var es = 'Toca Empezar plan, elige tu día y hora, y configura los pagos automáticos con tarjeta. Se cobra el precio por visita según tu calendario. Cancela cuando quieras llamando o escribiendo.';
        ['#mpNote', '#faqPlan'].forEach(function (s) { var e = $(s); if (e) { e.setAttribute('data-en', en); e.setAttribute('data-es', es); e.textContent = lang() === 'es' ? es : en; } });
      });
    }).catch(function () {});
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-start-plan]');
    if (!b || !live || !cat) return;
    e.preventDefault();
    var p = (cat.plans || []).filter(function (x) { return x.id === b.getAttribute('data-start-plan'); })[0];
    if (p) openPicker(p);
  }, true);

  // ───── picker ─────
  function openPicker(p) {
    plan = p;
    st = { month: today().slice(0, 7), days: null, loading: false, date: '', time: '', busy: false, msg: '' };
    var m = $('#plPicker'); if (m) m.remove();
    m = el('div', 'bk-picker'); m.id = 'plPicker';
    var back = el('div', 'bk-picker-back'); back.addEventListener('click', close);
    var card = el('div', 'bk-picker-card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    var x = el('button', 'bk-picker-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', close);
    card.appendChild(x); card.appendChild(el('div', 'pl-body')); m.appendChild(back); m.appendChild(card); document.body.appendChild(m);
    document.addEventListener('keydown', esc);
    render(); load();
  }
  function esc(e) { if (e.key === 'Escape') close(); }
  function close() { var m = $('#plPicker'); if (m) m.remove(); document.removeEventListener('keydown', esc); }

  function load() {
    var key = plan.id + st.month; st.key = key; st.loading = true; st.days = null; render();
    fetch('/api/plan-availability?plan=' + plan.id + '&month=' + st.month, { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) { if (st.key !== key) return; st.loading = false; st.days = res.ok ? (res.j.days || {}) : null; st.msg = res.ok ? '' : t('We can’t load open days right now. Please call or text ' + cat.owner.displayPhone + '.', 'No podemos cargar los días ahora. Llama o escribe al ' + cat.owner.displayPhone + '.'); render(); })
      .catch(function () { if (st.key !== key) return; st.loading = false; st.msg = t('Connection problem. Please try again.', 'Problema de conexión. Intenta de nuevo.'); render(); });
  }

  function render() {
    var body = $('#plPicker .pl-body'); if (!body) return; body.textContent = '';
    body.appendChild(el('h3', null, plan.name[lang()].replace(/^[^·]*· /, '')));
    var hint = plan.freq === 'weekly' ? t('Pick your first visit. We come back the same weekday and time every week.', 'Elige tu primera visita. Volvemos el mismo día y hora cada semana.')
      : plan.freq === 'biweekly' ? t('Pick your first visit. We come back the same weekday and time every other week.', 'Elige tu primera visita. Volvemos el mismo día y hora cada dos semanas.')
      : t('Pick your first visit. We come on the same date every month (the 1st to the 28th).', 'Elige tu primera visita. Venimos la misma fecha cada mes (del 1 al 28).');
    body.appendChild(el('p', 'bk-sub', hint));
    body.appendChild(el('p', 'bk-sub', t('Days already held by another plan client are not shown.', 'Los días que ya tiene otro cliente de plan no aparecen.')));

    var head = el('div', 'bk-cal-head');
    var prev = el('button', 'bk-nav', '‹'), next = el('button', 'bk-nav', '›'); prev.type = next.type = 'button';
    var cur = today().slice(0, 7), lastM = addDays(today(), cat.maxDaysAhead).slice(0, 7);
    prev.disabled = st.month <= cur; next.disabled = st.month >= lastM;
    prev.addEventListener('click', function () { shift(-1); }); next.addEventListener('click', function () { shift(1); });
    head.appendChild(prev); head.appendChild(el('div', 'bk-cal-title', fmtDate(st.month + '-01', { month: 'long', year: 'numeric' }))); head.appendChild(next);
    body.appendChild(head);

    var grid = el('div', 'bk-cal-grid');
    (lang() === 'es' ? ['D', 'L', 'M', 'M', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']).forEach(function (n) { grid.appendChild(el('div', 'bk-dow', n)); });
    var first = st.month + '-01', dow = new Date(first + 'T12:00:00Z').getUTCDay();
    for (var i = 0; i < dow; i++) grid.appendChild(el('div', 'bk-day empty'));
    for (var d = first; d.slice(0, 7) === st.month; d = addDays(d, 1)) (function (d) {
      var open = st.days && st.days[d] && st.days[d].length;
      var b = el('button', 'bk-day' + (open ? ' open' : '') + (st.date === d ? ' sel' : ''), String(parseInt(d.slice(8), 10)));
      b.type = 'button'; b.disabled = !open;
      b.addEventListener('click', function () { st.date = d; st.time = ''; render(); });
      grid.appendChild(b);
    })(d);
    if (st.loading) grid.classList.add('loading');
    body.appendChild(grid);
    if (st.msg) body.appendChild(el('div', 'bk-error', st.msg));
    else if (!st.loading && st.days && !Object.keys(st.days).length) body.appendChild(el('p', 'bk-empty', t('No open days this month. Try the next month.', 'No hay días este mes. Prueba el mes siguiente.')));

    if (st.date && st.days && st.days[st.date]) {
      body.appendChild(el('p', 'bk-sub', fmtDate(st.date, { weekday: 'long', month: 'long', day: 'numeric' }) + ' — ' + t('start time', 'hora de inicio')));
      var wrap = el('div', 'bk-slots');
      st.days[st.date].forEach(function (tm) {
        var b = el('button', 'bk-slot' + (st.time === tm ? ' sel' : ''), fmt12(tm)); b.type = 'button';
        b.addEventListener('click', function () { st.time = tm; render(); }); wrap.appendChild(b);
      });
      body.appendChild(wrap);
    }
    if (st.date && st.time) body.appendChild(el('p', 'pl-sum', describe(plan, st.date, st.time) + ' · $' + plan.price + t(' per visit', ' por visita')));
    var go = el('button', 'bk-confirm' + (st.ok ? ' ok' : st.busy ? ' busy' : ''), st.ok ? t('✓ Opening payment', '✓ Abriendo pago') : st.busy ? t('Opening…', 'Abriendo…') : t('Continue to payment', 'Continuar al pago')); go.type = 'button';
    go.disabled = !(st.date && st.time) || st.busy; go.addEventListener('click', submit); body.appendChild(go);
    body.appendChild(el('p', 'bk-sum-hint', t('You’re charged $' + plan.price + ' now for your first visit, then on your schedule. Cancel anytime.', 'Se cobra $' + plan.price + ' ahora por tu primera visita, y luego según tu calendario. Cancela cuando quieras.')));
  }
  function shift(n) { var a = st.month.split('-').map(Number); st.month = new Date(Date.UTC(a[0], a[1] - 1 + n, 1)).toISOString().slice(0, 7); st.date = ''; st.time = ''; st.msg = ''; load(); }

  function submit() {
    if (st.busy || !st.date || !st.time) return; st.busy = true; st.msg = ''; render();
    fetch('/api/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: plan.id, date: st.date, time: st.time, lang: lang() }) })
      .then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (res) {
        if (res.j.url) { st.ok = true; render(); setTimeout(function () { window.location.href = res.j.url; }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 100 : 600); return; }
        st.busy = false;
        if (res.s === 409) { st.date = ''; st.time = ''; st.msg = t('That day was just taken. Please pick another.', 'Ese día acaba de ocuparse. Elige otro.'); load(); return; }
        st.msg = t('We couldn’t open the payment page. Please call or text ' + cat.owner.displayPhone + '.', 'No pudimos abrir la página de pago. Llama o escribe al ' + cat.owner.displayPhone + '.'); render();
      })
      .catch(function () { st.busy = false; st.msg = t('Connection problem. Please try again.', 'Problema de conexión. Intenta de nuevo.'); render(); });
  }

  // ───── back from Stripe (?plan=1 paid, ?plan=0 closed) ─────
  function returnBanner() {
    var q = /[?&]plan=([01])/.exec(location.search), host = $('#maintenance .mp-wrap'); if (!q || !host) return;
    var ok = q[1] === '1';
    host.insertBefore(el('div', 'mp-banner', ok
      ? t('You’re signed up. Your visits are on our calendar and we’ll confirm by text. Questions? Call or text ' + cat.owner.displayPhone + '.', 'Quedaste inscrito. Tus visitas están en nuestro calendario y te confirmamos por mensaje. ¿Preguntas? Llama o escribe al ' + cat.owner.displayPhone + '.')
      : t('No problem, nothing was charged. You can start a plan anytime.', 'No hay problema, no se cobró nada. Puedes empezar un plan cuando quieras.')), host.firstChild);
    try { history.replaceState(null, '', location.pathname + '#maintenance'); } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
