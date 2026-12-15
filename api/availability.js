'use strict';
const L = require('./_lib');
const S = require('./_stripe');

// GET /api/availability?month=YYYY-MM&minutes=180
// -> { days: { "2026-12-15": ["07:00","07:30", ...], ... } }  (only days that still have openings)
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('av:' + L.clientIp(req), 60, 60000)) return res.status(429).json({ error: 'rate' });

  const month = String(req.query.month || '');
  const minutes = parseInt(req.query.minutes, 10);
  if (!/^\d{4}-\d{2}$/.test(month) || !(minutes >= 15 && minutes <= 720)) return res.status(400).json({ error: 'invalid' });

  try {
    const today = L.todayLocal();
    const last = L.addDays(today, L.catalog.maxDaysAhead);
    // every date in the requested month that is inside the booking window
    const dates = [];
    for (let d = `${month}-01`; d.startsWith(month); d = L.addDays(d, 1)) {
      if (d >= today && d <= last) dates.push(d);
    }
    if (!dates.length) return res.status(200).json({ days: {}, stripe: S.enabled() });

    const busy = await L.getBusy(L.zonedToUtcMs(dates[0], '00:00'), L.zonedToUtcMs(L.addDays(dates[dates.length - 1], 1), '00:00'));
    const now = Date.now(); const days = {};
    for (const d of dates) {
      const slots = L.slotsForDay(d, minutes, busy, now).map(ms => L.localParts(ms).time);
      if (slots.length) days[d] = slots;
    }
    return res.status(200).json({ days, stripe: S.enabled() });
  } catch (e) {
    return res.status(503).json({ error: 'unavailable' });
  }
};
