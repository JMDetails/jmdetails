'use strict';
// RV washes share the same Google Calendar as the car bookings. An RV wash takes the whole day.
const L = require('./_lib');

const RV = {
  perFoot: 14.5, roof: 150, minFeet: 10, maxFeet: 60,
  dayStart: '07:00', dayEnd: '19:00',
  starts: ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00']
};

// Start times still possible on a date. Empty if anything busy is already on that day.
function startsForDay(date, busy, nowMs = Date.now()) {
  if (date > L.addDays(L.todayLocal(nowMs), L.catalog.maxDaysAhead)) return [];
  const open = L.zonedToUtcMs(date, RV.dayStart), close = L.zonedToUtcMs(date, RV.dayEnd);
  if (busy.some(b => b.start < close && b.end > open)) return [];
  const earliest = nowMs + L.catalog.minLeadHours * 3600000;
  return RV.starts.filter(t => L.zonedToUtcMs(date, t) >= earliest);
}

const price = (feet, roof) => Math.round((feet * RV.perFoot + (roof ? RV.roof : 0)) * 100) / 100;

module.exports = { RV, startsForDay, price };
