// Paywall lifetime (dal 1 dic 2026): un pagamento solo, accesso a vita, prezzo a scaglioni.
//
// Il prezzo sale da solo con le vendite VERE: meta/lifetime.count conta i posti venduti, e ogni
// pagamento lo aumenta una volta sola (lifetimeSales/{sessionId}, anche se webhook e conferma
// arrivano entrambi). Il primo scaglione ($39.99, 10 posti) è stato venduto in una versione
// precedente di Cherry: per decisione di Jacopo (1 dic 2026) parte già pieno (SOLD_BEFORE).
//
// Stripe: Checkout in modalità payment sullo stesso prodotto dell'annuale (codice fiscale
// txcd_10103000, ammesso da Managed Payments anche per i pagamenti singoli), importo dello scaglione.
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const { db, FieldValue } = require('./firebase');
const { isEntitled } = require('./entitlement');

const ON = process.env.LIFETIME !== 'off';      // LIFETIME=off su Render torna al paywall annuale
// Dal 2 dic 2026 la scala riparte da $39 con prezzi tondi (decisione di Jacopo): nessuno aveva ancora
// comprato il lifetime, quindi nessuna promessa rotta. Nessuno scaglione "esaurito" finché non è vero.
const SOLD_BEFORE = 0;
const TIERS = [
  { cents: 3900, spots: 10 },
  { cents: 4900, spots: 25 },
  { cents: 6900, spots: null },                  // prezzo finale, senza limite
];
const CURRENCY = 'usd';
const stripe = () => new Stripe(keys.stripe.secretKey);
const counter = () => db().doc('meta/lifetime');

/** Lo scaglione per n posti venduti in tutto (vecchi compresi). */
function tierFor(n) {
  let before = 0;
  for (let i = 0; i < TIERS.length; i++) {
    const t = TIERS[i];
    if (t.spots === null || n < before + t.spots) return { index: i, left: t.spots === null ? null : before + t.spots - n };
    before += t.spots;
  }
  return { index: TIERS.length - 1, left: null };
}

async function soldCount() {
  const c = (await counter().get()).data();
  return SOLD_BEFORE + (c?.count || 0);
}

/** Quello che serve al paywall: scaglione di adesso, posti rimasti, la scala intera. */
async function status() {
  if (!ON) return { available: false };
  const { index, left } = tierFor(await soldCount());
  return {
    available: true,
    currency: CURRENCY,
    tier: index,
    cents: TIERS[index].cents,
    left,
    tiers: TIERS.map((t) => ({ cents: t.cents, spots: t.spots })),
  };
}

let productCache = null;
async function productId() {
  if (productCache) return productCache;
  const p = await stripe().prices.retrieve(keys.stripe.priceYearly);
  productCache = typeof p.product === 'string' ? p.product : p.product.id;
  return productCache;
}

async function customerOf(uid, ref, user) {
  if (user.stripe?.customerId) return user.stripe.customerId;
  const c = await stripe().customers.create({ email: user.email || undefined, name: user.displayName || undefined, metadata: { uid } });
  await ref.set({ stripe: { customerId: c.id } }, { merge: true });
  return c.id;
}

/** Il checkout al prezzo dello scaglione di adesso. */
async function checkoutUrl(uid, { extra = {} } = {}) {
  const ref = db().doc(`users/${uid}`);
  const user = (await ref.get()).data() || {};
  if (isEntitled(user)) return { url: `${keys.web.appUrl}/app` };
  const s = await status();
  if (!s.available) return { url: null };
  const meta = { uid, plan: 'lifetime', tier: String(s.tier), cents: String(s.cents) };
  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    customer: await customerOf(uid, ref, user),
    client_reference_id: uid,
    line_items: [{ quantity: 1, price_data: { currency: CURRENCY, product: await productId(), unit_amount: s.cents } }],
    payment_intent_data: { metadata: meta },
    metadata: { ...extra, ...meta },
    success_url: `${keys.web.appUrl}/app/welcome?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${keys.web.appUrl}/app/join?canceled=1`,
  });
  return { url: session.url, cents: s.cents };
}

const isLifetimeSession = (s) => s?.mode === 'payment' && s?.metadata?.plan === 'lifetime';

/**
 * Dà l'accesso a vita dopo un pagamento riuscito. Idempotente: il posto si conta una volta
 * sola per sessione. Ritorna true se è la prima volta (per non mandare due volte gli eventi).
 */
async function grant(session) {
  if (!isLifetimeSession(session) || session.payment_status !== 'paid') return false;
  const uid = session.client_reference_id || session.metadata?.uid;
  if (!uid) return false;
  const sale = db().doc(`lifetimeSales/${session.id}`);
  const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;
  const customer = typeof session.customer === 'string' ? session.customer : session.customer?.id || null;
  return db().runTransaction(async (t) => {
    if ((await t.get(sale)).exists) return false;
    t.set(sale, { uid, cents: session.amount_total || 0, tier: Number(session.metadata?.tier) || null, paymentIntent: pi, live: !!session.livemode, at: Date.now() });
    t.set(counter(), { count: FieldValue.increment(1), updatedAt: Date.now() }, { merge: true });
    t.set(db().doc(`users/${uid}`), {
      lifetime: { active: true, at: Date.now(), cents: session.amount_total || 0, currency: session.currency || CURRENCY, session: session.id, paymentIntent: pi },
      ...(customer ? { stripe: { customerId: customer } } : {}),
    }, { merge: true });
    return true;
  });
}

/** Rimborso di un acquisto lifetime: l'accesso si spegne (il posto resta contato). */
async function revokeByPaymentIntent(pi) {
  if (!pi) return null;
  const snap = await db().collection('users').where('lifetime.paymentIntent', '==', pi).limit(1).get();
  if (snap.empty) return null;
  await snap.docs[0].ref.set({ lifetime: { active: false, refundedAt: Date.now() } }, { merge: true });
  return snap.docs[0].id;
}

module.exports = { productId, status, checkoutUrl, grant, revokeByPaymentIntent, isLifetimeSession, tierFor, TIERS, SOLD_BEFORE };
