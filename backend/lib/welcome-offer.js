// Il paywall dell'onboarding v3 (in prova, dal 30 nov 2026): annuale a listino $39.99,
// e una "special offer" a $29.99 l'anno per chi compra entro 5 minuti.
//
// Tutto VERO, deciso qui sul server:
//  - il listino v3 è un prezzo annuale da $39.99 che esiste già su Stripe: lo si trova da solo
//    (stesso prodotto dell'annuale attuale, altrimenti tra tutti i prezzi annuali attivi);
//  - la finestra parte la prima volta che il paywall v3 la chiede (users/{uid}.welcomeOffer.shownAt)
//    e dura VALID_MS; dentro, il checkout dell'offerta usa l'annuale attuale da $29.99
//    (STRIPE_PRICE_YEARLY, per sempre finché resta abbonato); dopo risponde 410 e resta il listino;
//  - una finestra sola a persona.
// L'offerta di abbandono ($19.99, lib/offer-mail.js) è separata e non cambia.
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const { db, FieldValue } = require('./firebase');
const { isEntitled } = require('./entitlement');

const LIST_CENTS = 3999;           // il listino annuale del paywall v3
const VALID_MS = 5 * 60 * 1000;    // quanto dura il timer
const OFFER = 'special-2999';
const stripe = () => new Stripe(keys.stripe.secretKey);

let cache = { at: 0, list: null, offer: null };
/** { list: prezzo v3 da $39.99, offer: l'annuale attuale } con id, centesimi e valuta. */
async function prices() {
  if (cache.list && Date.now() - cache.at < 10 * 60 * 1000) return cache;
  const base = await stripe().prices.retrieve(keys.stripe.priceYearly);
  const yearlyAt = (p) => p.active && p.recurring?.interval === 'year' && (p.recurring?.interval_count || 1) === 1 && p.unit_amount === LIST_CENTS && p.currency === base.currency;
  let found = (await stripe().prices.list({ product: typeof base.product === 'string' ? base.product : base.product.id, active: true, limit: 100 })).data.find(yearlyAt);
  if (!found) found = (await stripe().prices.list({ active: true, type: 'recurring', limit: 100 })).data.find(yearlyAt);
  if (!found) throw new Error(`nessun prezzo annuale attivo da ${LIST_CENTS} su Stripe`);
  cache = {
    at: Date.now(),
    list: { id: found.id, cents: found.unit_amount, currency: found.currency },
    offer: { id: base.id, cents: base.unit_amount, currency: base.currency },
  };
  return cache;
}

/** Lo stato per quell'account. show: true fa partire il timer (una volta sola). */
async function status(uid, show) {
  const { list, offer } = await prices();
  const base = { listCents: list.cents, offerCents: offer.cents, currency: list.currency };
  const ref = db().doc(`users/${uid}`);
  const user = (await ref.get()).data() || {};
  if (isEntitled(user)) return { available: false, reason: 'entitled', ...base };
  let at = user.welcomeOffer?.shownAt?.toMillis?.() || null;
  if (at && Date.now() - at > VALID_MS) return { available: false, expired: true, reason: 'expired', ...base };
  if (!at && show) {
    at = Date.now();
    await ref.set({ welcomeOffer: { shownAt: FieldValue.serverTimestamp() } }, { merge: true });
  }
  return { available: true, ...base, endsAt: at ? at + VALID_MS : null };
}

async function customerOf(uid, ref, user) {
  let customer = user.stripe?.customerId;
  if (!customer) {
    const c = await stripe().customers.create({ email: user.email || undefined, name: user.displayName || undefined, metadata: { uid } });
    customer = c.id;
    await ref.set({ stripe: { customerId: customer } }, { merge: true });
  }
  return customer;
}

/** Il checkout annuale del paywall v3: con l'offerta se la finestra è aperta, altrimenti a listino.
 *  special: true chiede l'offerta; se la finestra è chiusa ritorna null (il sito lo dice e mostra il listino). */
async function checkoutUrl(uid, { special, extra = {} }) {
  const ref = db().doc(`users/${uid}`);
  const user = (await ref.get()).data() || {};
  if (isEntitled(user)) return `${keys.web.appUrl}/app`;
  const { list, offer } = await prices();
  if (special) {
    const at = user.welcomeOffer?.shownAt?.toMillis?.() || null;
    if (!at || Date.now() - at > VALID_MS) return null;
  }
  const session = await stripe().checkout.sessions.create({
    mode: 'subscription',
    customer: await customerOf(uid, ref, user),
    client_reference_id: uid,
    line_items: [{ price: special ? offer.id : list.id, quantity: 1 }],
    subscription_data: { metadata: { uid, ...(special ? { offer: OFFER, offerFrom: 'v3' } : {}) } },
    metadata: { ...extra, uid, plan: 'yearly', ...(special ? { offer: OFFER, offerFrom: 'v3' } : { list: 'v3' }) },
    success_url: `${keys.web.appUrl}/app/welcome?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${keys.web.appUrl}/app/join?canceled=1&preview&v3`,
  });
  if (special) ref.set({ welcomeOffer: { checkoutAt: FieldValue.serverTimestamp() } }, { merge: true }).catch(() => {});
  return session.url;
}

module.exports = { status, checkoutUrl, prices, LIST_CENTS, VALID_MS, OFFER };
