/* JM Details — on-site booking: cart, live availability, checkout. */
(function () {
  'use strict';
  var CART_KEY = 'jmCart';
  var cat = null, items = {}, state = {
    cart: [], month: null, avail: null, availKey: '', loading: false, error: '',
    date: '', time: '', pay: 'later', submitting: false, step: 1, size: 'small'
  };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var lang = function () { return (typeof currentLang !== 'undefined' && currentLang === 'es') ? 'es' : 'en'; };
  var t = function (en, es) { return lang() === 'es' ? es : en; };
  var money = function (n) { return '$' + n.toLocaleString('en-US'); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // ───── time helpers (business timezone) ─────
  function todayNY() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return p; // YYYY-MM-DD
  }
  function addDays(d, n) { var a = d.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n)).toISOString().slice(0, 10); }
  function fmt12(hhmm) { var a = hhmm.split(':').map(Number); return ((a[0] + 11) % 12 + 1) + ':' + String(a[1]).padStart(2, '0') + ' ' + (a[0] < 12 ? 'AM' : 'PM'); }
  function fmtDate(d, opts) { return new Intl.DateTimeFormat(lang() === 'es' ? 'es-US' : 'en-US', Object.assign({ timeZone: 'UTC' }, opts)).format(new Date(d + 'T12:00:00Z')); }
  function fmtDur(min) { var h = Math.floor(min / 60), m = min % 60; return h ? (h + ' h' + (m ? ' ' + m + ' min' : '')) : m + ' min'; }

  // ───── cart ─────
  function save() { try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch (e) {} }
  function load() {
    try {
      var a = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      if (Array.isArray(a)) state.cart = a.filter(function (id) { return items[id]; });
      var mains = state.cart.filter(function (id) { return items[id].type === 'main'; });
      if (mains.length > 1) state.cart = state.cart.filter(function (id) { return items[id].type !== 'main' || id === mains[mains.length - 1]; });
    } catch (e) { state.cart = []; }
    var mm = mainItem(); if (mm && mm.size) state.size = mm.size;
  }
  function mainItem() { for (var i = 0; i < state.cart.length; i++) if (items[state.cart[i]].type === 'main') return items[state.cart[i]]; return null; }
  function totals() {
    var total = 0, minutes = 0;
    state.cart.forEach(function (id) { total += items[id].price; minutes += items[id].minutes; });
    return { total: total, minutes: minutes };
  }
  function setMain(id) {
    state.cart = state.cart.filter(function (x) { return items[x].type !== 'main'; });
    state.cart.unshift(id);
    if (items[id].size) state.size = items[id].size;
    cartChanged();
  }
  function addonCard(id) { return document.querySelector('.addon-item[data-addon="' + id + '"]'); }
  function toggleAddon(id) {
    var c = addonCard(id);
    if (c) { c.click(); return; } // keeps the Add-Ons section's own total in sync; listener updates the cart
    var i = state.cart.indexOf(id);
    if (i >= 0) state.cart.splice(i, 1); else state.cart.push(id);
    cartChanged();
  }
  function removeItem(id) {
    var c = items[id].type === 'addon' ? addonCard(id) : null;
    if (c && c.classList.contains('selected')) { c.click(); return; }
    state.cart = state.cart.filter(function (x) { return x !== id; }); cartChanged(); }
  function cartChanged() {
    save();
    state.date = ''; state.time = '';
    state.avail = null; state.availKey = '';
    render(); fetchAvail(); syncAddonCards();
  }
  function syncAddonCards() {
    $$('.addon-item[data-addon]').forEach(function (c) {
      var on = state.cart.indexOf(c.getAttribute('data-addon')) >= 0;
      if (c.classList.contains('selected') !== on) c.classList.toggle('selected', on);
    });
  }

  // ───── availability ─────
  function fetchAvail() {
    var m = mainItem();
    if (!m) { state.avail = null; state.loading = false; renderCalendar(); return; }
    var minutes = totals().minutes, key = state.month + '|' + minutes;
    if (state.availKey === key) return;
    state.availKey = key; state.loading = true; state.error = '';
    renderCalendar();
    fetch('/api/availability?month=' + state.month + '&minutes=' + minutes, { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (state.availKey !== key) return;
        state.loading = false; state.landed = true;
        if (!res.ok) { state.error = 'unavailable'; state.avail = null; }
        else { state.avail = res.j.days || {}; state.stripeLive = res.j.stripe === true; }
        renderCalendar(); renderSummary();
      })
      .catch(function () { if (state.availKey !== key) return; state.loading = false; state.error = 'unavailable'; renderCalendar(); });
  }

  // ───── rendering ─────
  function render() { renderCart(); renderCalendar(); applySteps(); renderSummary(); renderFab(); updateTextUs(); }
  function updateTextUs() {
    var a = document.getElementById('textUs'); if (!a || !cat) return;
    var msg = state.cart.length ? "Hi JM Details, I'm interested in: " + state.cart.map(function (id) { return items[id].name.en; }).join(', ') + '.' : "Hi JM Details, I'd like to book a detail.";
    a.href = 'sms:' + cat.owner.phone + '?&body=' + encodeURIComponent(msg);
  }

  // ───── step 1: size, service tiles, extras ─────
  var TILES = [
    ['essential', ['The Essential Detail', 'El Detailing Esencial'], ['About 3 hours', 'Unas 3 horas']],
    ['signature', ['The Signature Detail', 'El Detailing Signature'], ['3.5 to 4 hours', '3.5 a 4 horas']],
    ['interior', ['Interior Only', 'Solo Interior'], ['1 to 1.5 hours', '1 a 1.5 horas']],
    ['exterior', ['Exterior Only', 'Solo Exterior'], ['40 mins to 1 hour', '40 min a 1 hora']],
    ['gloss', ['Gloss Recovery', 'Recuperación de Brillo'], ['5 to 8 hours', '5 a 8 horas']],
    ['diamond', ['Diamond Shield', 'Diamond Shield'], ['7 to 10 hours', '7 a 10 horas']]
  ];
  function itemId(g, size, lvl) { return (g === 'gloss' || g === 'diamond') ? g + (lvl || 1) + '-' + size : g + '-' + size; }
  function levelOf(it) { var m = /^(gloss|diamond)(\d)-/.exec(it.id); return m ? +m[2] : 1; }
  function swapMain(id, keepSlot) {
    var before = totals().minutes;
    state.cart = state.cart.filter(function (x) { return items[x].type !== 'main'; });
    state.cart.unshift(id);
    if (items[id].size) state.size = items[id].size;
    if (keepSlot && totals().minutes === before) { save(); render(); syncAddonCards(); return; }
    cartChanged();
  }
  function setSize(sz) {
    state.size = sz;
    var m = mainItem();
    if (m) { var id = itemId(m.group, sz, levelOf(m)); if (items[id]) { swapMain(id, true); return; } }
    render();
  }
  function renderCart() {
    var box = $('#bkCart'); if (box) box.textContent = '';
    var add = $('#bkChoose'); if (!add) return; add.textContent = '';
    var m = mainItem();
    add.appendChild(el('p', 'bk-sub first', t('Vehicle size', 'Tamaño del vehículo')));
    var sizes = el('div', 'bk-size');
    [['small', t('Sedan / Coupe / Small SUV', 'Sedán / Coupé / SUV Pequeño')], ['large', t('Large SUV / Truck', 'SUV Grande / Camioneta')]].forEach(function (o) {
      var b = el('button', 'bk-sizeopt' + (state.size === o[0] ? ' on' : ''), o[1]); b.type = 'button';
      b.setAttribute('aria-pressed', state.size === o[0] ? 'true' : 'false');
      b.addEventListener('click', function () { setSize(o[0]); });
      sizes.appendChild(b);
    });
    add.appendChild(sizes);
    add.appendChild(el('p', 'bk-sub', t('Choose a service', 'Elige un servicio')));
    var grid = el('div', 'bk-tiles');
    TILES.forEach(function (tl) {
      var it = items[itemId(tl[0], state.size, 1)]; if (!it) return;
      var on = !!(m && m.group === tl[0]);
      var b = el('button', 'bk-tile' + (on ? ' on' : '')); b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var left = el('span', 'bk-tile-info');
      left.appendChild(el('strong', null, t(tl[1][0], tl[1][1])));
      left.appendChild(el('small', null, t(tl[2][0], tl[2][1])));
      b.appendChild(left);
      var multi = tl[0] === 'gloss' || tl[0] === 'diamond';
      b.appendChild(el('span', 'bk-tile-price', (multi ? t('from ', 'desde ') : '') + money(on && multi ? items[itemId(tl[0], state.size, levelOf(m))].price : it.price)));
      b.addEventListener('click', function () { swapMain(itemId(tl[0], state.size, on ? levelOf(m) : 1), false); });
      grid.appendChild(b);
    });
    add.appendChild(grid);
    if (m && (m.group === 'gloss' || m.group === 'diamond')) {
      add.appendChild(el('p', 'bk-sub', t('Correction level', 'Nivel de corrección')));
      var lv = el('div', 'bk-chips');
      [1, 2].forEach(function (n) {
        var it = items[itemId(m.group, state.size, n)]; if (!it) return;
        var b = el('button', 'bk-chip' + (levelOf(m) === n ? ' on' : ''), (n === 1 ? t('1-Step', '1 Paso') : t('2-Step', '2 Pasos')) + ' · ' + money(it.price)); b.type = 'button';
        b.addEventListener('click', function () { swapMain(it.id, false); });
        lv.appendChild(b);
      });
      add.appendChild(lv);
    }
    var ao = $('#bkAddons'); ao.textContent = '';
    ao.appendChild(el('p', 'bk-sub', t('Add extras', 'Agregar extras')));
    var chips2 = el('div', 'bk-chips');
    cat.items.filter(function (i) { return i.type === 'addon'; }).forEach(function (i) {
      var on = state.cart.indexOf(i.id) >= 0;
      var b = el('button', 'bk-chip' + (on ? ' on' : ''), (on ? '✓ ' : '+ ') + i.name[lang()] + ' · ' + money(i.price));
      b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.addEventListener('click', function () { toggleAddon(i.id); });
      chips2.appendChild(b);
    });
    ao.appendChild(chips2);
  }

  // ───── guided steps ─────
  function canGo(n) { return n === 1 || (n === 2 && !!mainItem()) || (n === 3 && !!mainItem() && !!state.date && !!state.time); }
  function applySteps() {
    while (state.step > 1 && !canGo(state.step)) state.step--;
    $$('#bkMain .bk-step').forEach(function (s, i) { s.hidden = (i + 1 !== state.step); });
  }
  function goStep(n) {
    if (!canGo(n)) return;
    state.step = n; render();
    var p = $('#bkProg'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // sliding highlight under the active choice (size, payment, step bar)
  var glideLast = {};
  function glide() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    [['.bk-size', '.bk-sizeopt.on', 'size'], ['.bk-paychoice', '.bk-pay-opt.on', 'pay'], ['.bk-prog', '.bk-prog-i.on', 'prog']].forEach(function (g) {
      var box = $(g[0]); if (!box) return;
      var on = box.querySelector(g[1]); if (!on || !on.offsetWidth) return;
      var old = box.querySelector('.glide'); if (old) old.remove();
      var pill = el('i', 'glide'); pill.setAttribute('aria-hidden', 'true'); box.insertBefore(pill, box.firstChild);
      var to = { l: on.offsetLeft, t: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight }, from = glideLast[g[2]] || to;
      pill.style.transition = 'none';
      pill.style.cssText += ';left:' + from.l + 'px;top:' + from.t + 'px;width:' + from.w + 'px;height:' + from.h + 'px';
      box.classList.add('has-glide');
      void pill.offsetWidth;
      pill.style.transition = '';
      pill.style.cssText += ';left:' + to.l + 'px;top:' + to.t + 'px;width:' + to.w + 'px;height:' + to.h + 'px';
      glideLast[g[2]] = to;
    });
  }
  function renderProgress() {
    var box = $('#bkProg'); if (!box) return; box.textContent = '';
    [t('Service', 'Servicio'), t('Day and time', 'Fecha y hora'), t('Your details', 'Tus datos')].forEach(function (name, i) {
      var n = i + 1, cls = 'bk-prog-i' + (n === state.step ? ' on' : n < state.step ? ' done' : '');
      var b = el('button', cls, (n < state.step ? '✓ ' : n + ' ') + name); b.type = 'button'; b.disabled = !canGo(n);
      if (n === state.step) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', function () { goStep(n); });
      box.appendChild(b);
    });
  }
  function confirmLabel() {
    var m = mainItem(), plan = m && m.group === 'maintenance';
    var stripeOn = cat.payment && cat.payment.stripeEnabled === true && state.stripeLive === true && !plan;
    if (state.success) return t('✓ Booked', '✓ Reservado');
    if (state.submitting) return t('Booking…', 'Reservando…');
    return stripeOn && state.pay === 'now' ? t('Book and pay ', 'Reservar y pagar ') + money(totals().total) : t('Confirm booking', 'Confirmar reserva');
  }
  function ready() { return !!(mainItem() && state.date && state.time && formOk() && !state.submitting); }
  function primaryAction() {
    if (state.step === 1) goStep(2); else if (state.step === 2) goStep(3); else if (ready()) submit();
  }
  function renderNav() {
    var s = state.step, m = mainItem();
    $$('.bk-stepnav').forEach(function (n) { n.textContent = ''; });
    var box = $('#bkNav' + s); if (!box) return;
    var row = el('div', 'bk-navrow');
    if (s > 1) { var back = el('button', 'bk-btn ghost', t('Back', 'Atrás')); back.type = 'button'; back.addEventListener('click', function () { goStep(s - 1); }); row.appendChild(back); }
    var label = s === 1 ? t('Next: pick a day and time', 'Siguiente: fecha y hora') : s === 2 ? t('Next: your details', 'Siguiente: tus datos') : confirmLabel();
    var ok = s === 1 ? !!m : s === 2 ? !!(state.date && state.time) : ready();
    var go = el('button', 'bk-btn' + (state.success ? ' ok' : state.submitting ? ' busy' : ''), label); go.type = 'button'; go.disabled = !ok; go.addEventListener('click', primaryAction);
    row.appendChild(go); box.appendChild(row);
    if (s === 3 && !ok && !state.submitting) box.appendChild(el('p', 'bk-sum-hint', t('Complete your details to book', 'Completa tus datos para reservar')));
    var msg = el('p', 'bk-sum-msg'); msg.id = 'bkMsg'; msg.setAttribute('role', 'alert'); box.appendChild(msg);
  }
  function renderBar() {
    var bar = $('#bkBar'); if (!bar) return;
    var n = state.cart.length, inView = $('#bkFab') && $('#bkFab').classList.contains('away'), main = $('#bkMain');
    bar.hidden = !(n && inView && main && !main.hidden);
    if (bar.hidden) return;
    bar.textContent = '';
    var tt = totals(), left = el('div', 'bk-bar-info');
    left.appendChild(el('small', null, state.date && state.time ? fmtDate(state.date, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + fmt12(state.time) : t('Your total', 'Tu total')));
    left.appendChild(el('b', null, money(tt.total)));
    bar.appendChild(left);
    var ok = state.step === 1 ? !!mainItem() : state.step === 2 ? !!(state.date && state.time) : ready();
    var go = el('button', 'bk-bar-go' + (state.success ? ' ok' : state.submitting ? ' busy' : ''), state.step === 3 ? confirmLabel() : t('Continue', 'Continuar')); go.type = 'button'; go.disabled = !ok;
    go.addEventListener('click', primaryAction); bar.appendChild(go);
  }
  // vehicle: year / make / model / color -> hidden "vehicle" field, plus a size hint
  var LARGE = /\b(silverado|sierra|f-?150|f-?250|f-?350|ram|tundra|tacoma|ranger|colorado|canyon|frontier|titan|ridgeline|maverick|gladiator|cybertruck|tahoe|suburban|yukon|escalade|expedition|navigator|sequoia|armada|wagoneer|hummer|truck|pickup)\b/i;
  function syncVehicle() {
    var f = $('#bkForm'); if (!f) return;
    var v = function (n) { return (f.elements[n].value || '').trim(); };
    f.elements.vehicle.value = (v('vmake') && v('vmodel')) ? [v('vyear'), v('vmake'), v('vmodel'), v('vcolor')].filter(Boolean).join(' ') : '';
    renderVehHint();
  }
  function renderVehHint() {
    var h = $('#bkVehHint'), f = $('#bkForm'); if (!h || !f) return;
    var m = mainItem(), txt = (f.elements.vmake.value + ' ' + f.elements.vmodel.value);
    var show = m && state.size === 'small' && LARGE.test(txt) && items[itemId(m.group, 'large', levelOf(m))];
    h.hidden = !show; h.textContent = '';
    if (!show) return;
    var extra = items[itemId(m.group, 'large', levelOf(m))].price - m.price;
    h.appendChild(el('span', null, t('That looks like a large SUV or truck. It is priced as Large SUV / Truck (+' + money(extra) + ' for this service).', 'Parece una SUV grande o camioneta. Se cobra como SUV Grande / Camioneta (+' + money(extra) + ' por este servicio).')));
    var b = el('button', 'bk-chip', t('Switch to Large SUV / Truck', 'Cambiar a SUV Grande / Camioneta')); b.type = 'button';
    b.addEventListener('click', function () {
      setSize('large');
      if (!(state.date && state.time)) { state.step = 2; render(); toast(t('Size updated. Please pick your time again.', 'Tamaño actualizado. Elige tu horario otra vez.')); }
    });
    h.appendChild(b);
  }

  function monthLabel() { return fmtDate(state.month + '-01', { month: 'long', year: 'numeric' }); }
  function renderCalendar() {
    var box = $('#bkCal'); if (!box) return;
    box.textContent = '';
    var m = mainItem();
    if (!m) { box.appendChild(el('p', 'bk-empty', t('Choose a service first to see open times.', 'Elige un servicio primero para ver los horarios disponibles.'))); $('#bkSlots').textContent = ''; return; }

    var head = el('div', 'bk-cal-head');
    var prev = el('button', 'bk-nav', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', t('Previous month', 'Mes anterior'));
    var next = el('button', 'bk-nav', '›'); next.type = 'button'; next.setAttribute('aria-label', t('Next month', 'Mes siguiente'));
    var today = todayNY(), curMonth = today.slice(0, 7), lastMonth = addDays(today, cat.maxDaysAhead).slice(0, 7);
    prev.disabled = state.month <= curMonth; next.disabled = state.month >= lastMonth;
    prev.addEventListener('click', function () { shiftMonth(-1); });
    next.addEventListener('click', function () { shiftMonth(1); });
    head.appendChild(prev); head.appendChild(el('div', 'bk-cal-title', monthLabel())); head.appendChild(next);
    box.appendChild(head);

    if (state.error) {
      var err = el('div', 'bk-error');
      err.appendChild(document.createTextNode(t('We can’t load open times right now. Please call or text ', 'No podemos cargar los horarios en este momento. Llama o envía un mensaje al ')));
      var a = el('a', null, cat.owner.displayPhone); a.href = 'tel:' + cat.owner.phone; err.appendChild(a);
      err.appendChild(document.createTextNode(t(' to book.', ' para reservar.')));
      box.appendChild(err); $('#bkSlots').textContent = ''; return;
    }

    var grid = el('div', 'bk-cal-grid');
    var names = lang() === 'es' ? ['D', 'L', 'M', 'M', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    names.forEach(function (n) { grid.appendChild(el('div', 'bk-dow', n)); });
    var first = state.month + '-01', dow = new Date(first + 'T12:00:00Z').getUTCDay();
    for (var i = 0; i < dow; i++) grid.appendChild(el('div', 'bk-day empty'));
    for (var d = first; d.slice(0, 7) === state.month; d = addDays(d, 1)) {
      (function (d) {
        var open = state.avail && state.avail[d] && state.avail[d].length;
        var b = el('button', 'bk-day' + (open ? ' open' : '') + (state.date === d ? ' sel' : '') + (state.loading ? ' sk' : ''), String(parseInt(d.slice(8), 10)));
        if (state.landed && open) { b.classList.add('land'); b.style.animationDelay = (parseInt(d.slice(8), 10) * 14) + 'ms'; }
        b.type = 'button'; b.disabled = !open;
        if (open) b.setAttribute('aria-label', fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }));
        b.addEventListener('click', function () { state.date = d; state.time = ''; renderCalendar(); renderSummary(); });
        grid.appendChild(b);
      })(d);
    }
    if (state.loading) grid.classList.add('loading');
    state.landed = false;
    box.appendChild(grid);
    if (!state.loading && state.avail && !Object.keys(state.avail).length)
      box.appendChild(el('p', 'bk-empty', t('No open times this month. Try the next month.', 'No hay horarios este mes. Prueba el mes siguiente.')));

    var sl = $('#bkSlots'); sl.textContent = '';
    if (state.loading) {
      var skw = el('div', 'bk-slots'); skw.setAttribute('aria-hidden', 'true');
      for (var k = 0; k < 6; k++) skw.appendChild(el('div', 'bk-slot sk'));
      sl.appendChild(skw);
    } else if (state.date && state.avail && state.avail[state.date]) {
      sl.appendChild(el('p', 'bk-sub', fmtDate(state.date, { weekday: 'long', month: 'long', day: 'numeric' }) + ' — ' + t('start time', 'hora de inicio')));
      var wrap = el('div', 'bk-slots');
      state.avail[state.date].forEach(function (tm) {
        var b = el('button', 'bk-slot' + (state.time === tm ? ' sel' : ''), fmt12(tm)); b.type = 'button';
        b.addEventListener('click', function () { state.time = tm; renderCalendar(); renderSummary(); });
        wrap.appendChild(b);
      });
      sl.appendChild(wrap);
    }
  }
  function shiftMonth(n) {
    var a = state.month.split('-').map(Number), d = new Date(Date.UTC(a[0], a[1] - 1 + n, 1));
    state.month = d.toISOString().slice(0, 7); state.date = ''; state.time = '';
    state.avail = null; state.availKey = '';
    renderCalendar(); fetchAvail();
  }

  function formOk() {
    var f = $('#bkForm'); if (!f) return false;
    var v = function (n) { return (f.elements[n].value || '').trim(); };
    return v('name').length >= 2 && v('phone').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length === 10 &&
      v('vehicle').length >= 3 && v('address').length >= 6 && (!cat.smsEnabled || f.elements.consent.checked);
  }
  function renderSummary() {
    var box = $('#bkSummary'); if (!box) return;
    box.textContent = '';
    box.appendChild(el('h3', 'bk-sum-title', t('Your booking', 'Tu reserva')));
    var m = mainItem(), tt = totals();
    if (!state.cart.length) box.appendChild(el('p', 'bk-empty', t('Nothing selected yet.', 'Aún no has elegido nada.')));
    state.cart.forEach(function (id) {
      var r = el('div', 'bk-sum-row'); var nm = items[id].name[lang()] + (items[id].option && items[id].type === 'main' ? ' · ' + items[id].option[lang()] : '');
      r.appendChild(el('span', null, nm)); r.appendChild(el('span', null, money(items[id].price))); box.appendChild(r);
    });
    if (state.cart.length) {
      var tr = el('div', 'bk-sum-row total'); tr.appendChild(el('span', null, t('Total', 'Total'))); tr.appendChild(el('span', null, money(tt.total))); box.appendChild(tr);
      box.appendChild(el('p', 'bk-sum-meta', t('Estimated time: ', 'Tiempo estimado: ') + fmtDur(tt.minutes)));
    }
    var when = el('p', 'bk-sum-when', state.date && state.time ? fmtDate(state.date, { weekday: 'long', month: 'long', day: 'numeric' }) + ' · ' + fmt12(state.time) : t('Pick a date and time', 'Elige fecha y hora'));
    if (!(state.date && state.time)) when.classList.add('muted');
    box.appendChild(when);
    var plan = m && m.group === 'maintenance';
    var stripeOn = cat.payment && cat.payment.stripeEnabled === true && state.stripeLive === true && !plan;
    if (stripeOn && state.cart.length) {
      var pg = el('div', 'bk-paychoice'); pg.setAttribute('role', 'radiogroup');
      [['later', t('Pay after the service', 'Pagar después del servicio'), t('Nothing due today', 'Nada que pagar hoy')],
       ['now', t('Pay now, online', 'Pagar ahora en línea'), t('Card or Apple Pay · ', 'Tarjeta o Apple Pay · ') + money(tt.total)]].forEach(function (o) {
        var b = el('button', 'bk-pay-opt' + (state.pay === o[0] ? ' on' : ''));
        b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', state.pay === o[0] ? 'true' : 'false');
        b.appendChild(el('strong', null, o[1])); b.appendChild(el('span', null, o[2]));
        b.addEventListener('click', function () { state.pay = o[0]; renderSummary(); });
        pg.appendChild(b);
      });
      box.appendChild(pg);
    } else box.appendChild(el('p', 'bk-sum-pay', t('No payment now. You pay after the service.', 'No pagas ahora. Pagas después del servicio.')));
    var trust = el('p', 'bk-trust');
    trust.appendChild(el('span', 'bk-stars', '★★★★★')); trust.appendChild(document.createTextNode(' ' + t('5.0 rated · 350+ cars detailed', '5.0 de calificación · 350+ autos detallados')));
    trust.appendChild(document.createElement('br')); trust.appendChild(document.createTextNode(t('We come to you in Miami-Dade and Broward', 'Vamos a ti en Miami-Dade y Broward')));
    if (cat.smsEnabled) { trust.appendChild(document.createElement('br')); trust.appendChild(document.createTextNode(t('Text confirmation right after you book', 'Confirmación por mensaje al reservar'))); }
    box.appendChild(trust);
    renderProgress(); renderNav(); renderBar(); renderVehHint(); glide();
  }

  function renderFab() {
    var fab = $('#bkFab'); if (!fab) return;
    var n = state.cart.length;
    fab.hidden = fab.classList.contains('away');
    fab.textContent = '';
    if (n) {
      fab.appendChild(el('span', 'bk-fab-count', String(n)));
      fab.appendChild(el('span', null, t('Your booking', 'Tu reserva') + ' · ' + money(totals().total)));
    } else fab.appendChild(el('span', null, t('Book Now', 'Reservar')));
    renderBar();
  }

  // ───── picker modal ─────
  var pick = { g: '', size: 'small', step: 1 };
  function pickId() {
    if (pick.g === 'gloss' || pick.g === 'diamond') return pick.g + pick.step + '-' + pick.size;
    return pick.g + '-' + pick.size;
  }
  function openPicker(group) {
    if (group === 'maint') { pick = { g: 'maint', size: 'small', step: 1, freq: 'weekly' }; }
    else pick = { g: group, size: 'small', step: 1 };
    renderPicker();
    var m = $('#bkPicker'); m.hidden = false; document.body.classList.add('bk-lock');
    var f = $('button', m); if (f) f.focus();
  }
  function closePicker() { $('#bkPicker').hidden = true; document.body.classList.remove('bk-lock'); }
  function renderPicker() {
    var box = $('#bkPickerBody'); box.textContent = '';
    var names = { essential: ['The Essential Detail', 'El Detailing Esencial'], signature: ['The Signature Detail', 'El Detailing Signature'],
      interior: ['Interior Only', 'Solo Interior'], exterior: ['Exterior Only', 'Solo Exterior'],
      gloss: ['The Gloss Recovery Package', 'Paquete de Recuperación de Brillo'], diamond: ['The Diamond Shield Package', 'Paquete Diamond Shield'],
      maint: ['Maintenance Plan', 'Plan de Mantenimiento'] };
    $('#bkPickerTitle').textContent = t(names[pick.g][0], names[pick.g][1]);
    function row(label, opts, cur, set) {
      box.appendChild(el('p', 'bk-sub', label));
      var w = el('div', 'bk-opts');
      opts.forEach(function (o) {
        var b = el('button', 'bk-opt' + (cur === o.v ? ' on' : ''), null); b.type = 'button';
        b.appendChild(el('span', null, o.label)); if (o.price != null) b.appendChild(el('strong', null, money(o.price)));
        b.addEventListener('click', function () { set(o.v); renderPicker(); });
        w.appendChild(b);
      });
      box.appendChild(w);
    }
    var sizeOpts = function (idFn) {
      return [{ v: 'small', label: t('Sedan / Coupe / Small SUV', 'Sedán / Coupé / SUV Pequeño') }, { v: 'large', label: t('Large SUV / Truck', 'SUV Grande / Camioneta') }]
        .map(function (o) { var save = pick.size; pick.size = o.v; var it = items[idFn()]; pick.size = save; o.price = it ? it.price : null; return o; });
    };
    if (pick.g === 'maint') {
      row(t('How often', 'Con qué frecuencia'), [{ v: 'weekly', label: t('Weekly', 'Semanal') }, { v: 'biweekly', label: t('Bi-Weekly', 'Quincenal') }, { v: 'monthly', label: t('Monthly', 'Mensual') }], pick.freq, function (v) { pick.freq = v; });
      row(t('Vehicle size', 'Tamaño del vehículo'), sizeOpts(function () { return 'maint-' + pick.freq + '-' + pick.size; }), pick.size, function (v) { pick.size = v; });
    } else {
      if (pick.g === 'gloss' || pick.g === 'diamond')
        row(t('Correction level', 'Nivel de corrección'), [{ v: 1, label: t('1-Step', '1 Paso') }, { v: 2, label: t('2-Step', '2 Pasos') }], pick.step, function (v) { pick.step = v; });
      row(t('Vehicle size', 'Tamaño del vehículo'), sizeOpts(pickId), pick.size, function (v) { pick.size = v; });
    }
    var id = pick.g === 'maint' ? 'maint-' + pick.freq + '-' + pick.size : pickId();
    var go = el('button', 'bk-confirm', t('Add to booking', 'Agregar a la reserva') + ' · ' + money(items[id].price));
    go.type = 'button';
    go.addEventListener('click', function () { closePicker(); setMain(id); toast(t('Added to your booking', 'Agregado a tu reserva')); });
    box.appendChild(go);
  }

  // ───── toast ─────
  var toastTimer;
  function toast(msg) {
    var tEl = $('#bkToast'); if (!tEl) return;
    tEl.textContent = '';
    tEl.appendChild(el('span', null, msg));
    var a = el('a', null, t('View booking', 'Ver reserva')); a.href = '#booking';
    tEl.appendChild(a);
    tEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { tEl.classList.remove('show'); }, 4500);
  }

  // ───── submit ─────
  var formStart = Date.now();
  function setMsg(s) { var m = $('#bkMsg'); if (m) m.textContent = s; }
  function submit() {
    if (state.submitting) return;
    var f = $('#bkForm'), m = mainItem();
    if (!m || !state.date || !state.time || !formOk()) return;
    state.submitting = true; renderSummary();
    var body = {
      items: state.cart, date: state.date, time: state.time, lang: lang(),
      name: f.elements.name.value, phone: f.elements.phone.value,       address: f.elements.address.value, vehicle: f.elements.vehicle.value, notes: f.elements.notes.value,
      pay: state.pay, consent: cat.smsEnabled ? f.elements.consent.checked : false, website: f.elements.website.value, t: Date.now() - formStart
    };
    body.t = Date.now() - (formStart + 0); // elapsed ms; server rejects < 4s
    fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (res) {
        if (!(res.s === 200 && res.j.ok)) state.submitting = false;
        if (res.s === 200 && res.j.ok) {
          state.success = true; renderSummary();
          setTimeout(function () {
            state.success = false; state.submitting = false;
            if (res.j.booking && res.j.booking.checkoutUrl) { state.cart = []; save(); window.location.href = res.j.booking.checkoutUrl; return; }
            done(res.j.booking, body);
          }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 150 : 650);
          return;
        }
        renderSummary();
        if (res.s === 409) {
          state.date = ''; state.time = ''; state.avail = null; state.availKey = '';
          renderCalendar(); renderSummary(); fetchAvail();
          setMsg(t('That time was just booked. Please pick another.', 'Ese horario acaba de reservarse. Elige otro.'));
        } else if (res.s === 400) {
          var map = { name: ['name', 'nombre'], phone: ['phone number', 'teléfono'], vehicle: ['vehicle', 'vehículo'], address: ['address', 'dirección'], consent: ['text-message consent', 'consentimiento de mensajes'], time: ['date and time', 'fecha y hora'], form: ['form (try again in a moment)', 'formulario (intenta de nuevo en un momento)'], cart: ['services', 'servicios'] };
          var fld = map[res.j.field] || ['details', 'datos'];
          setMsg(t('Please check your ' + fld[0] + '.', 'Revisa tu ' + fld[1] + '.'));
        } else if (res.s === 429) setMsg(t('Too many attempts. Please try again later or call ' + cat.owner.displayPhone + '.', 'Demasiados intentos. Intenta más tarde o llama al ' + cat.owner.displayPhone + '.'));
        else setMsg(t('Booking is unavailable right now. Please call or text ' + cat.owner.displayPhone + '.', 'La reserva no está disponible ahora. Llama o envía un mensaje al ' + cat.owner.displayPhone + '.'));
      })
      .catch(function () { state.submitting = false; renderSummary(); setMsg(t('Connection problem. Please try again or call ' + cat.owner.displayPhone + '.', 'Problema de conexión. Intenta de nuevo o llama al ' + cat.owner.displayPhone + '.')); });
  }

  function done(b, body) {
    var summary = { lines: state.cart.slice(), name: body.name.trim().split(' ')[0] };
    state.cart = []; save(); render();
    var main = $('#bkMain'), d = $('#bkDone'); main.hidden = true; $('#bkSummary').hidden = true; d.hidden = false; d.textContent = '';
    d.appendChild(el('div', 'bk-check', '✓'));
    d.appendChild(el('h3', null, t('You’re booked, ', 'Reserva confirmada, ') + summary.name + '.'));
    d.appendChild(el('p', 'bk-done-when', fmtDate(b.date, { weekday: 'long', month: 'long', day: 'numeric' }) + ' · ' + fmt12(b.time)));
    var list = el('ul', 'bk-done-list');
    summary.lines.forEach(function (id) { list.appendChild(el('li', null, items[id].name[lang()] + ' — ' + money(items[id].price))); });
    d.appendChild(list);
    d.appendChild(el('p', 'bk-done-total', t('Total ', 'Total ') + money(b.total)));
    if (b.pay === 'now') {
      var pb = el('div', 'bk-jim');
      pb.appendChild(el('p', null, t('We couldn’t open the payment page. No problem, you can pay after the service.', 'No pudimos abrir la página de pago. No hay problema, puedes pagar después del servicio.')));
      d.appendChild(pb);
    } else d.appendChild(el('p', 'bk-done-pay', t('No payment needed now. You pay after the service.', 'No necesitas pagar ahora. Pagas después del servicio.')));
    d.appendChild(el('p', 'bk-done-note', b.sms && b.sms.client ? t('A confirmation text is on its way to your phone.', 'Te enviamos un mensaje de confirmación a tu teléfono.') : t('Questions or changes? Call or text ' + cat.owner.displayPhone + '.', '¿Preguntas o cambios? Llama o envía un mensaje al ' + cat.owner.displayPhone + '.')));
    var again = el('button', 'bk-chip', t('Book another detail', 'Reservar otro detailing')); again.type = 'button';
    again.addEventListener('click', function () { d.hidden = true; main.hidden = false; $('#bkSummary').hidden = false; state.date = ''; state.time = ''; state.availKey = ''; state.step = 1; render(); });
    d.appendChild(again);
    d.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ───── global click wiring (capture, so it beats the inline card toggles) ─────
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-add],[data-plan],[data-add-addons]');
    if (!a || !cat) return;
    e.preventDefault(); e.stopPropagation();
    if (a.hasAttribute('data-plan')) {
      var id = a.getAttribute('data-plan');
      if (items[id]) { setMain(id); toast(t('Added to your booking', 'Agregado a tu reserva')); }
    } else if (a.hasAttribute('data-add')) {
      openPicker(a.getAttribute('data-add'));
    } else {
      $$('.addon-item.selected[data-addon]').forEach(function (c) {
        var id = c.getAttribute('data-addon'); if (items[id] && state.cart.indexOf(id) < 0) state.cart.push(id);
      });
      cartChanged();
      var b = $('#booking'); if (b) b.scrollIntoView({ behavior: 'smooth' });
    }
  }, true);
  // add-on cards: keep cart in sync when clicked directly
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('.addon-item[data-addon]');
    if (!c || !cat) return;
    setTimeout(function () {
      var id = c.getAttribute('data-addon'), on = c.classList.contains('selected'), i = state.cart.indexOf(id);
      if (on && i < 0) { state.cart.push(id); cartChanged(); } else if (!on && i >= 0) { state.cart.splice(i, 1); cartChanged(); }
    }, 0);
  });

  function init() {
    var host = $('#bkMain'); if (!host) return;
    fetch('/catalog.json').then(function (r) { return r.json(); }).then(function (c) {
      cat = c; c.items.forEach(function (i) { items[i.id] = i; });
      state.month = todayNY().slice(0, 7);
      load();
      var f = $('#bkForm');
      if (!cat.smsEnabled) { var cl = $('.bk-consent', f); if (cl) cl.hidden = true; }
      var prog = el('div', 'bk-prog'); prog.id = 'bkProg'; host.insertBefore(prog, host.firstChild);
      $$('#bkMain .bk-step').forEach(function (s, i) { var nv = el('div', 'bk-stepnav'); nv.id = 'bkNav' + (i + 1); s.appendChild(nv); });
      var bar = el('div', 'bk-bar'); bar.id = 'bkBar'; bar.hidden = true; document.body.appendChild(bar);
      f.addEventListener('input', function () { syncVehicle(); renderSummary(); });
      f.elements.phone.addEventListener('input', function (e) {
        var d = e.target.value.replace(/\D/g, '').replace(/^1(?=\d{10})/, '').slice(0, 10), o = d;
        if (d.length > 6) o = '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6); else if (d.length > 3) o = '(' + d.slice(0, 3) + ') ' + d.slice(3);
        e.target.value = o;
      });
      $('#bkPicker').addEventListener('click', function (e) { if (e.target.hasAttribute('data-close')) closePicker(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#bkPicker').hidden) closePicker(); });
      var fab = $('#bkFab'), sec = $('#booking');
      fab.addEventListener('click', function () { sec.scrollIntoView({ behavior: 'smooth' }); });
      if ('IntersectionObserver' in window) new IntersectionObserver(function (en) {
        fab.classList.toggle('away', en[0].isIntersecting); renderFab();
      }, { threshold: 0.05 }).observe(sec);
      onLang(); render(); syncAddonCards(); fetchAvail(); returnFromPay();
    }).catch(function () {
      var m = $('#bkMain'); m.textContent = 'Online booking is unavailable right now. Call or text (305) 927-8595.';
    });
  }
  // back from Stripe Checkout: ?paid=1 (paid) or ?paid=0 (closed the payment page)
  function returnFromPay() {
    var q = /[?&]paid=([01])/.exec(location.search); if (!q) return;
    var ok = q[1] === '1', main = $('#bkMain'), d = $('#bkDone');
    main.hidden = true; $('#bkSummary').hidden = true; d.hidden = false; d.textContent = '';
    d.appendChild(el('div', 'bk-check', ok ? '✓' : '!'));
    d.appendChild(el('h3', null, ok ? t('Payment received. You’re booked.', 'Pago recibido. Reserva confirmada.') : t('Your time is saved, payment not finished.', 'Tu horario está reservado, el pago no se completó.')));
    d.appendChild(el('p', 'bk-done-pay', ok ? t('Thank you. We’ll see you at your appointment.', 'Gracias. Nos vemos en tu cita.') : t('No problem, you can pay after the service. Questions? Call or text ' + cat.owner.displayPhone + '.', 'No hay problema, puedes pagar después del servicio. ¿Preguntas? Llama o envía un mensaje al ' + cat.owner.displayPhone + '.')));
    var again = el('button', 'bk-chip', t('Book another detail', 'Reservar otro detailing')); again.type = 'button';
    again.addEventListener('click', function () { d.hidden = true; main.hidden = false; $('#bkSummary').hidden = false; state.step = 1; render(); });
    d.appendChild(again);
    try { history.replaceState(null, '', location.pathname + '#booking'); } catch (e) {}
  }
  function onLang() {
    var f = $('#bkForm'); if (!f) return;
    $$('[data-ph-en]', f).forEach(function (i) { i.placeholder = lang() === 'es' ? i.getAttribute('data-ph-es') : i.getAttribute('data-ph-en'); });
    if (cat) { render(); var p = $('#bkPicker'); if (p && !p.hidden) renderPicker(); }
  }
  window.JMBooking = { onLang: onLang, open: function (g) { if (cat) openPicker(g); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
