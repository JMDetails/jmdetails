'use strict';
// GET /api/pay?t=<signed token>  →  redirects to a fresh Stripe Checkout page for that booking's exact total.
const L = require('./_lib');
const S = require('./_stripe');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (L.rateLimited('pay:' + L.clientIp(req), 20, 3600000)) return res.status(429).send('Too many requests. Please try again later.');
  const d = S.enabled() ? S.readPayToken(req.query && req.query.t) : null;
  if (!d) return res.status(404).send('This payment link is not valid. Please call or text ' + L.catalog.owner.displayPhone + '.');
  try {
    const url = await S.createCheckout({ ids: d.i, name: d.n, dateStr: d.d, timeStr: d.t, lang: d.l, ref: 'later' });
    res.statusCode = 303; res.setHeader('Location', url); return res.end();
  } catch (e) {
    console.error('stripe pay link failed:', e && e.message);
    return res.status(503).send('Payment is unavailable right now. Please call or text ' + L.catalog.owner.displayPhone + '.');
  }
};
