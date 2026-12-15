'use strict';
// POST /api/subscribe { plan, lang } -> { url }  (Stripe Checkout in subscription mode)
const L = require('./_lib');
const S = require('./_stripe');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('sub:' + L.clientIp(req), 10, 3600000)) return res.status(429).json({ error: 'rate' });
  if (!S.enabled()) return res.status(503).json({ error: 'unavailable' });
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b.plan !== 'string') return res.status(400).json({ error: 'invalid' });
  try {
    const url = await S.createSubscription({ planId: b.plan, lang: b.lang === 'es' ? 'es' : 'en' });
    return res.status(200).json({ url });
  } catch (e) {
    console.error('stripe subscribe failed:', e && e.message);
    return res.status(e && e.message === 'plan' ? 400 : 503).json({ error: 'unavailable' });
  }
};
