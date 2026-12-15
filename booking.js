/* JM Details — on-site booking: cart, live availability, checkout. */
(function () {
  'use strict';
  var CART_KEY = 'jmCart';
  var cat = null, items = {}, state = {
    cart: [], month: null, avail: null, availKey: '', loading: false, error: '',
    date: '', time: '', pay: 'later', submitting: false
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
        state.loading = false;
        if (!res.ok) { state.error = 'unavailable'; state.avail = null; }
        else { state.avail = res.j.days || {}; state.stripeLive = res.j.stripe === true; }
        renderCalendar(); renderSummary();
      })
      .catch(function () { if (state.availKey !== key) return; state.loading = false; state.error = 'unavailable'; renderCalendar(); });
  }

  // ───── rendering ─────
  function render() { renderCart(); renderCalendar(); renderSummary(); renderFab(); updateTextUs(); }
  function updateTextUs() {
    var a = document.getElementById('textUs'); if (!a || !cat) return;
    var msg = state.cart.length ? "Hi JM Details, I'm interested in: " + state.cart.map(function (id) { return items[id].name.en; }).join(', ') + '.' : "Hi JM Details, I'd like to book a detail.";
    a.href = 'sms:' + cat.owner.phone + '?&body=' + encodeURIComponent(msg);
  }

  function renderCart() {
    var box = $('#bkCart'); if (!box) return;
    box.textContent = '';
    if (!state.cart.length) {
      box.appendChild(el('p', 'bk-empty', t('Nothing selected yet. Choose a service below.', 'Aún no has elegido nada. Elige un servicio abajo.')));
    } else {
      state.cart.forEach(function (id) {
        var it = items[id], row = el('div', 'bk-line');
        var info = el('div', 'bk-line-info');
        info.appendChild(el('div', 'bk-line-name', it.name[lang()]));
        if (it.option) info.appendChild(el('div', 'bk-line-opt', it.option[lang()]));
        row.appendChild(info);
        row.appendChild(el('div', 'bk-line-price', money(it.price)));
        var rm = el('button', 'bk-remove', '×'); rm.type = 'button';
        rm.setAttribute('aria-label', t('Remove', 'Quitar') + ' ' + it.name[lang()]);
        rm.addEventListener('click', function () { removeItem(id); });
        row.appendChild(rm);
        box.appendChild(row);
      });
    }
    // service chooser
    var add = $('#bkChoose'); add.textContent = '';
    var groups = [['essential', 'The Essential Detail', 'El Detailing Esencial'], ['signature', 'The Signature Detail', 'El Detailing Signature'],
      ['gloss', 'Gloss Recovery', 'Recuperación de Brillo'], ['diamond', 'Diamond Shield', 'Diamond Shield']];
    var m = mainItem();
    add.appendChild(el('p', 'bk-sub', m ? t('Change service', 'Cambiar servicio') : t('Choose a service', 'Elige un servicio')));
    var chips = el('div', 'bk-chips');
    groups.forEach(function (g) {
      var b = el('button', 'bk-chip' + (m && (m.group === g[0] || (g[0] === 'maint' && m.group === 'maintenance')) ? ' on' : ''), t(g[1], g[2]));
      b.type = 'button';
      b.addEventListener('click', function () { openPicker(g[0]); });
      chips.appendChild(b);
    });
    add.appendChild(chips);
    // add-ons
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
        var b = el('button', 'bk-day' + (open ? ' open' : '') + (state.date === d ? ' sel' : ''), String(parseInt(d.slice(8), 10)));
        b.type = 'button'; b.disabled = !open;
        if (open) b.setAttribute('aria-label', fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }));
        b.addEventListener('click', function () { state.date = d; state.time = ''; renderCalendar(); renderSummary(); });
        grid.appendChild(b);
      })(d);
    }
    if (state.loading) grid.classList.add('loading');
    box.appendChild(grid);
    if (!state.loading && state.avail && !Object.keys(state.avail).length)
      box.appendChild(el('p', 'bk-empty', t('No open times this month. Try the next month.', 'No hay horarios este mes. Prueba el mes siguiente.')));

    var sl = $('#bkSlots'); sl.textContent = '';
    if (state.date && state.avail && state.avail[state.date]) {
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
      var r = el('div', 'bk-sum-row'); r.appendChild(el('span', null, items[id].name[lang()])); r.appendChild(el('span', null, money(items[id].price))); box.appendChild(r);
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
    } else box.appendChild(el('p', 'bk-sum-pay', plan
      ? t('Maintenance plans are paid through JIM. We’ll send you the details after you book.', 'Los planes de mantenimiento se pagan por JIM. Te enviaremos los detalles al reservar.')
      : t('No payment now. You pay after the service.', 'No pagas ahora. Pagas después del servicio.')));
    var payNow = stripeOn && state.pay === 'now';
    var btn = el('button', 'bk-confirm', state.submitting ? t('Booking…', 'Reservando…') : payNow ? t('Book and pay ', 'Reservar y pagar ') + money(tt.total) : t('Confirm booking', 'Confirmar reserva'));
    btn.type = 'button';
    var ready = m && state.date && state.time && formOk() && !state.submitting;
    btn.disabled = !ready;
    btn.addEventListener('click', submit);
    box.appendChild(btn);
    if (m && !ready && !state.submitting) {
      var need = !(state.date && state.time) ? t('Pick a date and time', 'Elige fecha y hora') : t('Complete your details', 'Completa tus datos');
      box.appendChild(el('p', 'bk-sum-hint', need));
    }
    var msg = el('p', 'bk-sum-msg'); msg.id = 'bkMsg'; msg.setAttribute('role', 'alert'); box.appendChild(msg);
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
        state.submitting = false;
        if (res.s === 200 && res.j.ok) {
          if (res.j.booking && res.j.booking.checkoutUrl) { state.cart = []; save(); window.location.href = res.j.booking.checkoutUrl; return; }
          return done(res.j.booking, body);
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
    if (b.maintenance) {
      var box = el('div', 'bk-jim');
      box.appendChild(el('h4', null, t('Pay for your maintenance plan with JIM', 'Paga tu plan de mantenimiento con JIM')));
      box.appendChild(el('p', null, t('Amount per visit: ', 'Monto por visita: ') + money(b.maintenance.price)));
      if (b.maintenance.jimUrl) {
        var a = el('a', 'bk-confirm', t('Pay with JIM', 'Pagar con JIM')); a.href = b.maintenance.jimUrl; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a);
      } else box.appendChild(el('p', null, t('We’ll text you the JIM payment link shortly.', 'Te enviaremos el enlace de pago de JIM por mensaje.')));
      d.appendChild(box);
    } else if (b.pay === 'now') {
      var pb = el('div', 'bk-jim');
      pb.appendChild(el('p', null, t('We couldn’t open the payment page. No problem, you can pay after the service.', 'No pudimos abrir la página de pago. No hay problema, puedes pagar después del servicio.')));
      d.appendChild(pb);
    } else d.appendChild(el('p', 'bk-done-pay', t('No payment needed now. You pay after the service.', 'No necesitas pagar ahora. Pagas después del servicio.')));
    d.appendChild(el('p', 'bk-done-note', b.sms && b.sms.client ? t('A confirmation text is on its way to your phone.', 'Te enviamos un mensaje de confirmación a tu teléfono.') : t('Questions or changes? Call or text ' + cat.owner.displayPhone + '.', '¿Preguntas o cambios? Llama o envía un mensaje al ' + cat.owner.displayPhone + '.')));
    var again = el('button', 'bk-chip', t('Book another detail', 'Reservar otro detailing')); again.type = 'button';
    again.addEventListener('click', function () { d.hidden = true; main.hidden = false; $('#bkSummary').hidden = false; state.date = ''; state.time = ''; state.availKey = ''; render(); });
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
      f.addEventListener('input', renderSummary);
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
      onLang(); render(); syncAddonCards(); fetchAvail(); returnFromPay(); initPlans();
    }).catch(function () {
      var m = $('#bkMain'); m.textContent = 'Online booking is unavailable right now. Call or text (305) 927-8595.';
    });
  }
  // ───── maintenance plans on Stripe (buttons appear only when the server has its Stripe key) ─────
  function initPlans() {
    var btns = $$('[data-start-plan]'); if (!btns.length || !(cat.payment && cat.payment.stripeEnabled === true)) { planReturn(); return; }
    fetch('/api/stripe-status', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.stripe) return;
      btns.forEach(function (b) { b.hidden = false; });
      var n = $('#mpNote'), f = $('#faqPlan');
      var en = 'Tap Start plan to set up automatic payments. You pay the per-visit price on your schedule, and we text you to book your first visit. Cancel anytime by calling or texting us.';
      var es = 'Toca Empezar plan para configurar pagos automáticos. Pagas el precio por visita según tu calendario y te escribimos para agendar tu primera visita. Cancela cuando quieras llamando o escribiendo.';
      [n, f].forEach(function (el) { if (el) { el.setAttribute('data-en', en); el.setAttribute('data-es', es); el.textContent = lang() === 'es' ? es : en; } });
    }).catch(function () {});
    planReturn();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-start-plan]'); if (!b || b.disabled) return;
    e.preventDefault(); var label = b.textContent; b.disabled = true; b.textContent = t('Opening…', 'Abriendo…');
    fetch('/api/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: b.getAttribute('data-start-plan'), lang: lang() }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j.url) { window.location.href = j.url; return; } throw 0; })
      .catch(function () { b.disabled = false; b.textContent = label; toast(t('Couldn’t open the payment page. Please call or text ' + cat.owner.displayPhone + '.', 'No pudimos abrir la página de pago. Llama o escribe al ' + cat.owner.displayPhone + '.')); });
  }, true);
  function planReturn() {
    var q = /[?&]plan=([01])/.exec(location.search); if (!q) return;
    var ok = q[1] === '1', host = $('#maintenance .mp-wrap'); if (!host) return;
    var d = el('div', 'mp-banner', ok
      ? t('You’re signed up. We’ll text you to schedule your first visit. Questions? Call or text ' + cat.owner.displayPhone + '.', 'Quedaste inscrito. Te escribiremos para agendar tu primera visita. ¿Preguntas? Llama o escribe al ' + cat.owner.displayPhone + '.')
      : t('No problem, nothing was charged. You can start a plan anytime.', 'No hay problema, no se cobró nada. Puedes empezar un plan cuando quieras.'));
    host.insertBefore(d, host.firstChild);
    try { history.replaceState(null, '', location.pathname + '#maintenance'); } catch (e2) {}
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
    again.addEventListener('click', function () { d.hidden = true; main.hidden = false; $('#bkSummary').hidden = false; render(); });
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
