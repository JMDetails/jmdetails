'use strict';
const L = require('./_lib');
const R = require('./_rv');

// GET /api/rv-availability?month=YYYY-MM -> { days: { "2027-01-03": ["07:00", ...] } } (only open days)
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('rvav:' + L.clientIp(req), 60, 60000)) return res.status(429).json({ error: 'rate' });
  const month = String(req.query.month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'invalid' });
  try {
    const today = L.todayLocal(), last = L.addDays(today, L.catalog.maxDaysAhead), dates = [];
    for (let d = `${month}-01`; d.startsWith(month); d = L.addDays(d, 1)) if (d >= today && d <= last) dates.push(d);
    const days = {};
    if (dates.length) {
      const busy = await L.getBusy(L.zonedToUtcMs(dates[0], '00:00'), L.zonedToUtcMs(L.addDays(dates[dates.length - 1], 1), '00:00'));
      for (const d of dates) { const s = R.startsForDay(d, busy); if (s.length) days[d] = s; }
    }
    return res.status(200).json({ days });
  } catch (e) {
    return res.status(503).json({ error: 'unavailable' });
  }
};
