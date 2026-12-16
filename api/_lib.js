'use strict';
// Shared helpers for the booking API (Vercel serverless functions, no dependencies).
const crypto = require('crypto');
const catalog = require('../catalog.json');

const TZ = catalog.timezone;
const ITEMS = Object.fromEntries(catalog.items.map(i => [i.id, i]));

class ConfigError extends Error {}

// ───────────── time helpers ─────────────
function tzOffsetMinutes(utcMs, tz = TZ) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

// 'YYYY-MM-DD' + 'HH:MM' in the business timezone -> UTC milliseconds
function zonedToUtcMs(dateStr, hhmm, tz = TZ) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let utc = guess - tzOffsetMinutes(guess, tz) * 60000;
  const off2 = tzOffsetMinutes(utc, tz);
  utc = guess - off2 * 60000;
  return utc;
}

function localParts(ms, tz = TZ) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function todayLocal(nowMs = Date.now()) { return localParts(nowMs).date; }
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// Start times (UTC ms) on a given day where a job of `minutes` fits and doesn't clash with busy blocks.
function slotsForDay(dateStr, minutes, busy, nowMs = Date.now()) {
  const hours = catalog.hours[String(weekday(dateStr))];
  if (!hours) return [];
  const open = zonedToUtcMs(dateStr, hours[0]);
  const close = zonedToUtcMs(dateStr, hours[1]);
  const step = catalog.slotStepMinutes * 60000;
  const dur = minutes * 60000;
  const buf = catalog.bufferMinutes * 60000;
  const earliest = nowMs + catalog.minLeadHours * 3600000;
  const out = [];
  for (let s = open; s + dur <= close; s += step) {
    if (s < earliest) continue;
    const e = s + dur;
    if (busy.some(b => s < b.end + buf && e > b.start - buf)) continue;
    out.push(s);
  }
  return out;
}

// ───────────── cart validation (server is the source of truth for price + length) ─────────────
function priceCart(ids) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 12) return { error: 'cart' };
  const seen = new Set(); const lines = [];
  for (const id of ids) {
    const it = ITEMS[id];
    if (!it || seen.has(id)) return { error: 'cart' };
    seen.add(id); lines.push(it);
  }
  const mains = lines.filter(l => l.type === 'main');
  if (mains.length !== 1) return { error: 'cart' };
  const total = lines.reduce((s, l) => s + l.price, 0);
  const minutes = lines.reduce((s, l) => s + l.minutes, 0);
  const maintenance = mains[0].group === 'maintenance' ? mains[0] : null;
  return { lines, total, minutes, maintenance };
}

// ───────────── Google Calendar (service account, REST) ─────────────
let tokenCache = { token: null, exp: 0 };
async function googleToken() {
  if (tokenCache.token && Date.now() < tokenCache.exp - 60000) return tokenCache.token;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  let key = process.env.GOOGLE_PRIVATE_KEY;
  if (!email || !key || !process.env.GOOGLE_CALENDAR_ID) throw new ConfigError('google');
  key = key.replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: email, scope: 'https://www.googleapis.com/auth/calendar',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig })
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('google auth failed');
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

async function getBusy(timeMinMs, timeMaxMs) {
  const token = await googleToken();
  const calId = process.env.GOOGLE_CALENDAR_ID;
  const r = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      timeMin: new Date(timeMinMs).toISOString(), timeMax: new Date(timeMaxMs).toISOString(),
      timeZone: TZ, items: [{ id: calId }]
    })
  });
  const j = await r.json();
  const cal = j.calendars && j.calendars[calId];
  if (!r.ok || !cal || (cal.errors && cal.errors.length)) throw new Error('freebusy failed');
  return (cal.busy || []).map(b => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}

async function createEvent({ summary, location, description, startMs, endMs, recurrence, id }) {
  const token = await googleToken();
  const calId = encodeURIComponent(process.env.GOOGLE_CALENDAR_ID);
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calId}/events`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      summary, location, description, ...(recurrence ? { recurrence } : {}), ...(id ? { id } : {}),
      start: { dateTime: new Date(startMs).toISOString(), timeZone: TZ },
      end: { dateTime: new Date(endMs).toISOString(), timeZone: TZ },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10080 }, { method: 'popup', minutes: 1440 }] }
    })
  });
  const j = await r.json();
  if (r.status === 409 && id) return { duplicate: true };
  if (!r.ok) throw new Error('event insert failed');
  return j;
}

// freeBusy over a long range, in chunks
async function getBusyLong(minMs, maxMs) {
  const out = []; const CH = 40 * 86400000;
  for (let a = minMs; a < maxMs; a += CH) out.push(...await getBusy(a, Math.min(a + CH, maxMs)));
  return out;
}

// ───────────── Twilio SMS ─────────────
async function sendSms(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID, auth = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !auth || !from) throw new ConfigError('twilio');
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${auth}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: from, Body: body })
  });
  if (!r.ok) throw new Error('sms failed');
  return true;
}

// ───────────── misc ─────────────
const hits = new Map();
function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}
function clientIp(req) {
  return String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || 'x').trim();
}
function originOk(req) {
  const o = req.headers.origin || req.headers.referer || '';
  if (!o) return true;
  try {
    const h = new URL(o).hostname;
    return h === 'jmdetailsmiami.com' || h === 'www.jmdetailsmiami.com' || h.endsWith('.vercel.app') || h === 'localhost';
  } catch (e) { return false; }
}
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

module.exports = {
  catalog, ITEMS, ConfigError, TZ,
  zonedToUtcMs, localParts, todayLocal, addDays, weekday, isDate, isTime, slotsForDay, priceCart,
  getBusy, getBusyLong, createEvent, sendSms, rateLimited, clientIp, originOk, clean
};
