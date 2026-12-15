'use strict';
// GET -> { stripe: true|false }: lets the page show Stripe buttons only when the server has its key.
const S = require('./_stripe');
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ stripe: S.enabled() });
};
