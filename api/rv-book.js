'use strict';
const L = require('./_lib');
const R = require('./_rv');

// Calendar descriptions accept HTML, so everything a customer types is escaped.
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!L.originOk(req)) return res.status(403).json({ error: 'origin' });
  if (L.rateLimited('rvbk:' + L.clientIp(req), 5, 3600000)) return res.status(429).json({ error: 'rate' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'invalid' });
  if (b.website) return res.status(200).json({ ok: true, booking: {} });
  if (typeof b.t === 'number' && b.t < 4000) return res.status(400).json({ error: 'invalid', field: 'form' });

  const name = L.clean(b.name, 80), address = L.clean(b.address, 200);
  const vehicle = L.clean(b.vehicle, 100), notes = L.clean(b.notes, 500);
  let digits = String(b.phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '1') digits = digits.slice(1);
  const feet = Number(b.feet), roof = b.roof === true;
  const bad = f => res.status(400).json({ error: 'invalid', field: f });
  if (name.length < 2) return bad('name');
  if (digits.length !== 10) return bad('phone');
  if (address.length < 6) return bad('address');
  if (!(feet >= R.RV.minFeet && feet <= R.RV.maxFeet)) return bad('feet');
  if (!L.isDate(b.date) || !L.isTime(b.time)) return bad('time');

  const total = R.price(feet, roof);
  const startMs = L.zonedToUtcMs(b.date, R.RV.dayStart), endMs = L.zonedToUtcMs(b.date, R.RV.dayEnd);
  const [h] = b.time.split(':').map(Number);
  const arrive = `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`;
  try {
    const busy = await L.getBusy(startMs, endMs);
    if (!R.startsForDay(b.date, busy).includes(b.time)) return res.status(409).json({ error: 'slot_taken' });
    await L.createEvent({
      summary: `RV WASH — ${name} — arrive ${arrive}`,
      location: address,
      description: [
        '<b>RV WASH</b>', `Arrive: ${arrive} (whole day held)`, `Customer: ${esc(name)}`, `Phone: ${digits}`,
        `Address: ${esc(address)}`, `RV: ${esc(vehicle || '-')}, ${feet} ft`, `Roof: ${roof ? 'yes' : 'no'}`,
        `Total: $${total}`, 'Payment: after service', notes && `Notes: ${esc(notes)}`
      ].filter(Boolean).join('<br>'),
      startMs, endMs
    });
  } catch (e) {
    return res.status(503).json({ error: 'unavailable' });
  }
  if (L.catalog.smsEnabled) {
    await L.sendSms(process.env.OWNER_PHONE || L.catalog.owner.phone, `New RV WASH booking\n${name} · ${digits}\n${b.date} ${arrive}\n${address}\n${feet} ft${roof ? ' + roof' : ''} · $${total}`).catch(() => {});
  }
  return res.status(200).json({ ok: true, booking: { date: b.date, time: b.time, total } });
};
