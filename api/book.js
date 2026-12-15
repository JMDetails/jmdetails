'use strict';
const L = require('./_lib');
const S = require('./_stripe');

const fmtDateLong = (dateStr, lang) => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', {
  timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric'
}).format(new Date(dateStr + 'T12:00:00Z'));
const fmtTime = hhmm => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const lineName = (it, lang) => (it.type === 'main' ? it.option[lang] ? `${it.name[lang]} (${it.option[lang]})` : it.name[lang] : it.name[lang]);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('bk:' + L.clientIp(req), 5, 3600000)) return res.status(429).json({ error: 'rate' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'invalid' });

  // bots: hidden field filled in, or form submitted impossibly fast
  if (b.website) return res.status(200).json({ ok: true, booking: {} });
  if (typeof b.t === 'number' && Date.now() - b.t < 4000) return res.status(400).json({ error: 'invalid', field: 'form' });

  const lang = b.lang === 'es' ? 'es' : 'en';
  const name = L.clean(b.name, 80), address = L.clean(b.address, 200);
  const vehicle = L.clean(b.vehicle, 100), notes = L.clean(b.notes, 500);
  let digits = String(b.phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '1') digits = digits.slice(1);
  const bad = f => res.status(400).json({ error: 'invalid', field: f });
  if (name.length < 2) return bad('name');
  if (digits.length !== 10) return bad('phone');
  if (vehicle.length < 3) return bad('vehicle');
  if (address.length < 6) return bad('address');
  if (L.catalog.smsEnabled && b.consent !== true) return bad('consent');
  if (!L.isDate(b.date) || !L.isTime(b.time)) return bad('time');

  const cart = L.priceCart(b.items);
  if (cart.error) return bad('cart');

  const payMode = S.enabled() && !cart.maintenance ? (b.pay === 'now' ? 'now' : 'later') : 'none';
  const phone = '+1' + digits;
  const startMs = L.zonedToUtcMs(b.date, b.time);
  const endMs = startMs + cart.minutes * 60000;

  const payUrl = payMode === 'none' ? '' : S.payLink({ ids: b.items, name, dateStr: b.date, timeStr: b.time, lang });
  try {
    // re-check the slot right now (someone may have taken it while this person was filling the form)
    const busy = await L.getBusy(startMs - 86400000, endMs + 86400000);
    const open = L.slotsForDay(b.date, cart.minutes, busy);
    if (!open.includes(startMs) || b.date > L.addDays(L.todayLocal(), L.catalog.maxDaysAhead)) {
      return res.status(409).json({ error: 'slot_taken' });
    }

    const services = cart.lines.map(l => `• ${lineName(l, 'en')} — $${l.price}`).join('\n');
    const description = [
      `Customer: ${name}`, `Phone: ${digits}`, `Address: ${address}`,
      `Vehicle: ${vehicle}`, '', services, '', `Total: $${cart.total}`,
      cart.maintenance ? `MAINTENANCE PLAN (${cart.maintenance.freq}) — payment through JIM`
        : payMode === 'now' ? `PAYMENT: customer chose to pay online now (Stripe). Check Stripe to confirm it was paid; if not, send this link: ${payUrl}`
        : payMode === 'later' ? `PAYMENT: pay after service. Send/open this link for the exact total: ${payUrl}` : 'Payment: after service',
      notes && `\nNotes: ${notes}`, `\nBooked on jmdetailsmiami.com (${lang.toUpperCase()})`
    ].filter(x => x !== '' && x !== false && x !== undefined).join('\n');

    await L.createEvent({
      summary: `JM Details — ${name} — ${lineName(cart.lines.find(l => l.type === 'main'), 'en')}`,
      location: address, description, startMs, endMs
    });
  } catch (e) {
    if (e instanceof L.ConfigError) return res.status(503).json({ error: 'unavailable' });
    return res.status(503).json({ error: 'unavailable' });
  }

  let checkoutUrl = '';
  if (payMode === 'now') {
    try { checkoutUrl = await S.createCheckout({ ids: b.items, name, dateStr: b.date, timeStr: b.time, lang, ref: 'now' }); } catch (e) { checkoutUrl = ''; console.error('stripe checkout failed:', e && e.message); }
  }

  // texts are best-effort: the booking is already on the calendar
  const sms = { owner: false, client: false };
  const when = lang => `${fmtDateLong(b.date, lang)} ${lang === 'es' ? 'a las' : 'at'} ${fmtTime(b.time)}`;
  const ownerPhone = process.env.OWNER_PHONE || L.catalog.owner.phone;
  const first = name.split(' ')[0];
  const ownerMsg = `New JM Details booking\n${name} · ${digits}\n${when('en')}\n${address}\n` +
    cart.lines.map(l => lineName(l, 'en')).join(', ') + `\nTotal $${cart.total}` +
    (cart.maintenance ? ` (maintenance plan: pay via JIM)` : '');
  const jim = L.catalog.payment.jimUrl;
  const clientMsg = lang === 'es'
    ? `JM Details: Hola ${first}, tu cita está confirmada para ${when('es')} en ${address}. Total: $${cart.total}. ` +
      (cart.maintenance ? `Tu plan de mantenimiento se paga por JIM${jim ? ': ' + jim : ' (te enviaremos el enlace)'}. ` : (checkoutUrl ? 'Pagas en línea al reservar. ' : 'Pagas después del servicio' + (payUrl ? ': ' + payUrl : '') + '. ')) +
      `Preguntas: ${L.catalog.owner.displayPhone}. Responde STOP para cancelar mensajes.`
    : `JM Details: Hi ${first}, your appointment is confirmed for ${when('en')} at ${address}. Total: $${cart.total}. ` +
      (cart.maintenance ? `Your maintenance plan is paid through JIM${jim ? ': ' + jim : " (we'll send you the link)"}. ` : (checkoutUrl ? 'You are paying online at booking. ' : 'You pay after the service' + (payUrl ? ': ' + payUrl : '') + '. ')) +
      `Questions? ${L.catalog.owner.displayPhone}. Reply STOP to opt out.`;
  if (L.catalog.smsEnabled) {
    await Promise.all([
      L.sendSms(ownerPhone, ownerMsg).then(() => { sms.owner = true; }).catch(() => {}),
      b.consent === true ? L.sendSms(phone, clientMsg).then(() => { sms.client = true; }).catch(() => {}) : null
    ]);
  }

  return res.status(200).json({
    ok: true,
    booking: {
      date: b.date, time: b.time, minutes: cart.minutes, total: cart.total,
      maintenance: cart.maintenance ? { price: cart.maintenance.price, jimUrl: jim || '' } : null,
      pay: payMode, checkoutUrl, payUrl: payMode === 'later' ? payUrl : '',
      sms
    }
  });
};
