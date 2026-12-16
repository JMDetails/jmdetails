'use strict';
// GET -> { stripe, plans }: the page shows Stripe buttons only when the server is set up for them.
const S = require('./_stripe');
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ stripe: S.enabled(), plans: S.plansEnabled() });
};
