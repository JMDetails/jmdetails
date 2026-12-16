'use strict';
// Maintenance plan scheduling: a plan visits the same day on a repeating schedule.
//   weekly   -> every week on that weekday
//   biweekly -> every other week on that weekday
//   monthly  -> the same day of the month (1 to 28 only)
const L = require('./_lib');

const planById = id => (L.catalog.plans || []).find(p => p.id === id);
const pad = n => String(n).padStart(2, '0');

// Upcoming visit dates (about 90 days) that must stay free for this plan to start on `date`.
function occurrences(plan, date) {
  const out = [];
  if (plan.freq === 'monthly') {
    const d = Number(date.slice(8)); if (d > 28) return null;
    const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
    for (let k = 0; k < 4; k++) out.push(`${y + Math.floor((m - 1 + k) / 12)}-${pad(((m - 1 + k) % 12) + 1)}-${pad(d)}`);
    return out;
  }
  const step = plan.freq === 'weekly' ? 7 : 14, n = plan.freq === 'weekly' ? 12 : 6;
  for (let k = 0; k < n; k++) out.push(L.addDays(date, step * k));
  return out;
}

// Is `time` free on every upcoming visit date? (a visit date that lands on a closed day, e.g. a Sunday, is skipped)
function fits(plan, date, time, busy, nowMs) {
  const occ = occurrences(plan, date); if (!occ) return false;
  return occ.every((d, i) => {
    if (!L.catalog.hours[String(L.weekday(d))]) return i > 0;
    return L.slotsForDay(d, plan.minutes, busy, i === 0 ? nowMs : 0).includes(L.zonedToUtcMs(d, time));
  });
}

async function busyFor(plan, firstDate, lastDate) {
  const occLast = plan.freq === 'monthly' ? L.addDays(lastDate, 125) : L.addDays(lastDate, plan.freq === 'weekly' ? 84 : 84);
  return L.getBusyLong(L.zonedToUtcMs(firstDate, '00:00'), L.zonedToUtcMs(occLast, '00:00'));
}

const DAYS = { en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], es: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] };
const t12 = hhmm => { const [h, m] = hhmm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; };
function ordinal(n, lang) { if (lang === 'es') return String(n); const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

function describe(plan, date, time, lang) {
  const es = lang === 'es', wd = DAYS[es ? 'es' : 'en'][L.weekday(date)], at = (es ? ' a las ' : ' at ') + t12(time);
  if (plan.freq === 'weekly') return (es ? 'Cada ' : 'Every ') + wd + at;
  if (plan.freq === 'biweekly') return (es ? 'Cada dos ' : 'Every other ') + wd + at;
  const d = Number(date.slice(8));
  return es ? `El día ${d} de cada mes${at}` : `The ${ordinal(d, 'en')} of every month${at}`;
}

function rrule(plan, date) {
  const by = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][L.weekday(date)];
  if (plan.freq === 'weekly') return `RRULE:FREQ=WEEKLY;BYDAY=${by}`;
  if (plan.freq === 'biweekly') return `RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=${by}`;
  return `RRULE:FREQ=MONTHLY;BYMONTHDAY=${Number(date.slice(8))}`;
}

module.exports = { planById, occurrences, fits, busyFor, describe, rrule };
