'use strict';
// Stripe Checkout helpers. No SDK: plain fetch to the Stripe REST API.
// Needs the env var STRIPE_SECRET_KEY (set in Vercel by the site owner).
const crypto = require('crypto');
const L = require('./_lib');

const SITE = process.env.SITE_URL || 'https://jmdetailsmiami.com';
const enabled = () => !!process.env.STRIPE_SECRET_KEY && L.catalog.payment.stripeEnabled === true;
// Plans also need the webhook secret: that is how a paid signup gets onto the calendar.
const plansEnabled = () => enabled() && !!process.env.STRIPE_WEBHOOK_SECRET;

const lineName = (it, lang) => (it.type === 'main' && it.option && it.option[lang] ? `${it.name[lang]} (${it.option[lang]})` : it.name[lang]);

// Prices always come from catalog.json, never from the browser.
async function createCheckout({ ids, name, dateStr, timeStr, lang, ref }) {
  const cart = L.priceCart(ids);
  if (cart.error) throw new Error('cart');
  const p = new URLSearchParams();
  p.set('mode', 'payment');
  p.set('success_url', `${SITE}/?paid=1#booking`);
  p.set('cancel_url', `${SITE}/?paid=0#booking`);
  p.set('locale', lang === 'es' ? 'es' : 'en');
  p.set('billing_address_collection', 'auto');
  p.set('client_reference_id', String(ref || '').slice(0, 190));
  p.set('metadata[customer]', String(name || '').slice(0, 80));
  p.set('metadata[appointment]', `${dateStr || ''} ${timeStr || ''}`.trim());
  p.set('payment_intent_data[description]', `JM Details — ${String(name || '').slice(0, 60)}`);
  cart.lines.forEach((l, i) => {
    p.set(`line_items[${i}][quantity]`, '1');
    p.set(`line_items[${i}][price_data][currency]`, 'usd');
    p.set(`line_items[${i}][price_data][unit_amount]`, String(l.price * 100));
    p.set(`line_items[${i}][price_data][product_data][name]`, lineName(l, lang === 'es' ? 'es' : 'en'));
  });
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: p
  });
  const j = await r.json();
  if (!r.ok || !j.url) throw new Error('stripe ' + r.status + ': ' + ((j.error && (j.error.code || j.error.type) ? (j.error.code || j.error.type) + ' - ' : '') + (j.error && j.error.message || 'no url')));
  return j.url;
}

// Maintenance plan: recurring Checkout Session (Stripe Billing). Price comes from catalog.json.
async function createSubscription({ planId, lang, date, time }) {
  const P = require('./_plans');
  const plan = P.planById(planId);
  if (!plan) throw new Error('plan');
  const es = lang === 'es';
  const p = new URLSearchParams();
  p.set('mode', 'subscription');
  p.set('success_url', `${SITE}/?plan=1#maintenance`);
  p.set('cancel_url', `${SITE}/?plan=0#maintenance`);
  p.set('locale', es ? 'es' : 'en');
  p.set('billing_address_collection', 'required');
  p.set('phone_number_collection[enabled]', 'true');
  p.set('custom_fields[0][key]', 'vehicle');
  p.set('custom_fields[0][label][type]', 'custom');
  p.set('custom_fields[0][label][custom]', es ? 'Vehículo (año, marca, modelo)' : 'Vehicle (year, make, model)');
  p.set('custom_fields[0][type]', 'text');
  p.set('custom_fields[1][key]', 'service_address');
  p.set('custom_fields[1][label][type]', 'custom');
  p.set('custom_fields[1][label][custom]', es ? 'Dirección del servicio' : 'Service address');
  p.set('custom_fields[1][type]', 'text');
  p.set('line_items[0][quantity]', '1');
  p.set('line_items[0][price_data][currency]', 'usd');
  p.set('line_items[0][price_data][unit_amount]', String(plan.price * 100));
  p.set('line_items[0][price_data][recurring][interval]', plan.interval);
  p.set('line_items[0][price_data][recurring][interval_count]', String(plan.intervalCount));
  p.set('line_items[0][price_data][product_data][name]', plan.name[es ? 'es' : 'en']);
  p.set('subscription_data[metadata][plan]', plan.id);
  p.set('subscription_data[description]', plan.name.en);
  p.set('metadata[plan]', plan.id);
  p.set('metadata[start_date]', date);
  p.set('metadata[start_time]', time);
  p.set('subscription_data[metadata][start_date]', date);
  p.set('subscription_data[metadata][start_time]', time);
  p.set('custom_text[submit][message]', P.describe(plan, date, time, lang === 'es' ? 'es' : 'en') + (es ? '. Primera visita: ' : '. First visit: ') + date + (es ? '. Al pagar aceptas recibir mensajes de texto sobre tu servicio; responde STOP para cancelar.' : '. By paying you agree to receive text messages about your service; reply STOP to opt out.'));
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: p
  });
  const j = await r.json();
  if (!r.ok || !j.url) throw new Error('stripe ' + r.status + ': ' + ((j.error && (j.error.code || j.error.type) ? (j.error.code || j.error.type) + ' - ' : '') + (j.error && j.error.message || 'no url')));
  return j.url;
}

// ── signed "pay after service" links (never expire; price is recomputed when opened) ──
const secret = () => process.env.PAY_LINK_SECRET || process.env.STRIPE_SECRET_KEY || '';
const b64 = s => Buffer.from(s).toString('base64url');
const sign = s => crypto.createHmac('sha256', secret()).update(s).digest('base64url');

function payLink({ ids, name, dateStr, timeStr, lang }) {
  const body = b64(JSON.stringify({ i: ids, n: name, d: dateStr, t: timeStr, l: lang === 'es' ? 'es' : 'en' }));
  return `${SITE}/api/pay?t=${body}.${sign(body)}`;
}
function readPayToken(tok) {
  const [body, sig] = String(tok || '').split('.');
  if (!body || !sig || !secret()) return null;
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return Array.isArray(d.i) ? d : null; } catch (e) { return null; }
}

module.exports = { enabled, plansEnabled, createCheckout, createSubscription, payLink, readPayToken };
