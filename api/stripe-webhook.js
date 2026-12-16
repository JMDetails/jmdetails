'use strict';
// Stripe -> here when a checkout is paid. For a maintenance plan, put the repeating visit on the calendar.
// Needs STRIPE_WEBHOOK_SECRET (Stripe Dashboard > Developers > Webhooks > the endpoint's signing secret).
const crypto = require('crypto');
const L = require('./_lib');
const P = require('./_plans');

async function raw(req) { const c = []; for await (const x of req) c.push(Buffer.from(x)); return Buffer.concat(c); }

function verify(body, header, secret) {
  const parts = String(header || '').split(',').map(x => x.split('='));
  const t = (parts.find(p => p[0] === 't') || [])[1];
  const sigs = parts.filter(p => p[0] === 'v1').map(p => p[1]);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const good = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return sigs.some(s => s.length === good.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good)));
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).end();
  const body = (await raw(req)).toString('utf8');
  if (!verify(body, req.headers['stripe-signature'], secret)) return res.status(400).end();
  let ev; try { ev = JSON.parse(body); } catch (e) { return res.status(400).end(); }

  if (ev.type === 'checkout.session.completed') {
    const s = ev.data.object, m = s.metadata || {}, plan = P.planById(m.plan);
    if (s.mode === 'subscription' && plan && s.payment_status === 'paid' && L.isDate(m.start_date) && L.isTime(m.start_time)) {
      const field = k => ((s.custom_fields || []).find(f => f.key === k) || {}).text?.value || '';
      const cd = s.customer_details || {};
      const address = field('service_address'), vehicle = field('vehicle');
      const startMs = L.zonedToUtcMs(m.start_date, m.start_time);
      let ev2;
      try {
        ev2 = await L.createEvent({
          id: 'jm' + crypto.createHash('sha256').update(s.id).digest('hex').slice(0, 40),
          summary: `JM Details — MAINTENANCE — ${cd.name || 'Customer'} — ${plan.name.en.replace('Maintenance Plan · ', '')}`,
          location: address,
          description: [
            `Customer: ${cd.name || ''}`, `Phone: ${cd.phone || ''}`, `Email: ${cd.email || ''}`,
            `Address: ${address}`, `Vehicle: ${vehicle}`, '',
            `MAINTENANCE PLAN: ${plan.name.en}`, `Schedule: ${P.describe(plan, m.start_date, m.start_time, 'en')}`,
            `Billing: $${plan.price} per visit, automatic by card (Stripe)`,
            `Stripe subscription: ${s.subscription || ''}`, '', 'Booked on jmdetailsmiami.com'
          ].join('\n'),
          startMs, endMs: startMs + plan.minutes * 60000, recurrence: [P.rrule(plan, m.start_date)]
        });
      } catch (e) {
        console.error('plan calendar event failed:', e && e.message);
        return res.status(500).end(); // Stripe retries
      }
      // texts are best-effort and only sent once (a retried webhook finds the event already there)
      if (L.catalog.smsEnabled && !(ev2 && ev2.duplicate)) {
        const digits = String(cd.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
        const first = String(cd.name || '').split(' ')[0] || '';
        const es = (s.locale || '').startsWith('es');
        const sched = P.describe(plan, m.start_date, m.start_time, es ? 'es' : 'en');
        const ownerPhone = process.env.OWNER_PHONE || L.catalog.owner.phone;
        const sends = [L.sendSms(ownerPhone, `New JM Details PLAN signup\n${cd.name || ''} · ${digits}\n${plan.name.en}\n${P.describe(plan, m.start_date, m.start_time, 'en')}, first visit ${m.start_date}\n${address}\n${vehicle}\n$${plan.price} per visit`).catch(() => {})];
        if (digits.length === 10) sends.push(L.sendSms('+1' + digits, es
          ? `JM Details: Hola ${first}, tu plan de mantenimiento está confirmado. ${sched}. Primera visita: ${m.start_date}. $${plan.price} por visita, cobro automático. Preguntas: ${L.catalog.owner.displayPhone}. Responde STOP para cancelar mensajes.`
          : `JM Details: Hi ${first}, your maintenance plan is confirmed. ${sched}. First visit: ${m.start_date}. $${plan.price} per visit, charged automatically. Questions? ${L.catalog.owner.displayPhone}. Reply STOP to opt out.`).catch(() => {}));
        await Promise.all(sends);
      }
    }
  }
  return res.status(200).json({ received: true });
};
module.exports.config = { api: { bodyParser: false } };
