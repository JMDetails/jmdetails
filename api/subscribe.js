'use strict';
// POST /api/subscribe { plan, date, time, lang } -> { url }  (Stripe Checkout in subscription mode)
const L = require('./_lib');
const S = require('./_stripe');
const P = require('./_plans');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('sub:' + L.clientIp(req), 10, 3600000)) return res.status(429).json({ error: 'rate' });
  if (!S.plansEnabled()) return res.status(503).json({ error: 'unavailable' });
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  const plan = b && P.planById(b.plan);
  if (!plan || !L.isDate(b.date) || !L.isTime(b.time)) return res.status(400).json({ error: 'invalid' });
  const today = L.todayLocal();
  if (b.date < today || b.date > L.addDays(today, L.catalog.maxDaysAhead)) return res.status(400).json({ error: 'invalid' });
  const lang = b.lang === 'es' ? 'es' : 'en';
  try {
    // re-check right now: someone may have taken this day while the page was open
    const busy = await P.busyFor(plan, b.date, b.date);
    if (!P.fits(plan, b.date, b.time, busy, Date.now())) return res.status(409).json({ error: 'slot_taken' });
    const url = await S.createSubscription({ planId: plan.id, lang, date: b.date, time: b.time });
    return res.status(200).json({ url });
  } catch (e) {
    console.error('stripe subscribe failed:', e && e.message);
    return res.status(503).json({ error: 'unavailable' });
  }
};
