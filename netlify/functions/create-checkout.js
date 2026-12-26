const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// Lot de 2 : chaque paire de brosses (coloris au choix) passe à 32,00 €,
// soit 16,00 € la brosse. Ces montants doivent rester alignés sur brosse-mue.html.
const PAIR_UNIT_AMOUNT = 1600;

function buildLineItems(items, prices) {
  const totalUnits = items.reduce((sum, { quantity }) => sum + quantity, 0);
  let discountedUnitsLeft = Math.floor(totalUnits / 2) * 2;
  const lineItems = [];

  items.forEach(({ quantity }, index) => {
    const price = prices[index];
    const discounted = Math.min(quantity, discountedUnitsLeft);
    discountedUnitsLeft -= discounted;

    const line = (unitAmount, qty) => ({
      price_data: { currency: price.currency, product: price.product, unit_amount: unitAmount },
      quantity: qty,
    });

    if (discounted > 0) lineItems.push(line(Math.min(PAIR_UNIT_AMOUNT, price.unit_amount), discounted));
    if (quantity > discounted) lineItems.push(line(price.unit_amount, quantity - discounted));
  });

  return lineItems;
}

exports.buildLineItems = buildLineItems;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  let items;
  try {
    ({ items } = JSON.parse(event.body));
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
  }

  if (!Array.isArray(items) || !items.length) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing items' }) };
  }

  if (items.some(({ priceId, quantity }) => typeof priceId !== 'string' || !Number.isInteger(quantity) || quantity < 1)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid items' }) };
  }

  try {
    const origin = event.headers.origin || 'https://equipower.fr';
    const prices = await Promise.all(items.map(({ priceId }) => stripe.prices.retrieve(priceId)));
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: buildLineItems(items, prices),
      success_url: `${origin}/merci-commande.html`,
      cancel_url: `${origin}/brosse-mue.html`,
      shipping_address_collection: {
        allowed_countries: ['FR', 'BE', 'LU'],
      },
    });

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: session.url }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
