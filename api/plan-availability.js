'use strict';
// GET /api/plan-availability?plan=plan-small-weekly&month=YYYY-MM
// -> { days: { "2026-12-21": ["09:00","10:00"] } } : start days/times that stay free on EVERY upcoming visit.
const L = require('./_lib');
const P = require('./_plans');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('pav:' + L.clientIp(req), 30, 60000)) return res.status(429).json({ error: 'rate' });
  const plan = P.planById(String(req.query.plan || '')), month = String(req.query.month || '');
  if (!plan || !/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'invalid' });
  try {
    const today = L.todayLocal(), last = L.addDays(today, L.catalog.maxDaysAhead), dates = [];
    for (let d = `${month}-01`; d.startsWith(month); d = L.addDays(d, 1)) {
      if (d >= today && d <= last && (plan.freq !== 'monthly' || Number(d.slice(8)) <= 28)) dates.push(d);
    }
    if (!dates.length) return res.status(200).json({ days: {} });
    const busy = await P.busyFor(plan, dates[0], dates[dates.length - 1]);
    const now = Date.now(), days = {};
    for (const d of dates) {
      const times = L.slotsForDay(d, plan.minutes, busy, now).map(ms => L.localParts(ms).time)
        .filter(tm => P.fits(plan, d, tm, busy, now));
      if (times.length) days[d] = times;
    }
    return res.status(200).json({ days });
  } catch (e) {
    return res.status(503).json({ error: 'unavailable' });
  }
};
