// Prova di 3 giorni con la carta, poi annuale a $39 (dal 3 dic 2026; prima $49 dal 2 dic). Sul paywall è la seconda strada,
// sotto il lifetime (lib/lifetime.js).
//
// - Una prova a persona: non a chi l'ha già fatta o ha già avuto un abbonamento, e non due volte
//   con la stessa carta (trialCards/{impronta della carta}).
// - Meta: all'inizio StartTrial ($0, solo per i report); Purchase SOLO al primo addebito vero, quando
//   l'abbonamento passa da "trialing" ad "active" (customer.subscription.updated: il webhook non riceve
//   invoice.paid). I dati per abbinare l'annuncio stanno nei metadata dell'abbonamento.
// - Niente email nostre: Stripe/Link manda da solo la conferma della prova (non si spegne); il
//   promemoria di fine prova lo manda solo per prove oltre 7 giorni.
// - Accesso: "trialing" vale come abbonato; se a fine prova la carta non passa ("past_due") l'accesso
//   si chiude (lib/entitlement.js), finché Stripe non riesce ad addebitare.
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const { db, FieldValue } = require('./firebase');
const { isEntitled } = require('./entitlement');
const lifetime = require('./lifetime');
const metaCapi = require('./meta-capi');
const journeyLog = require('./journey');

const ON = process.env.TRIAL !== 'off';
const DAYS = 3;
const PLAN = 'yearly-trial';
const stripe = () => new Stripe(keys.stripe.secretKey);

// L'annuale dopo la prova: $39 tondi (dal 3 dic 2026, prima $49), creato nel checkout sullo stesso prodotto di Cherry
// (price_data), senza un prezzo fisso su Stripe. Il lifetime da $39 costa meno: è lo sconto per chi paga subito.
const YEARLY_CENTS = 3900;
const CURRENCY = 'usd';
async function price() {
  return { cents: YEARLY_CENTS, currency: CURRENCY };
}

function eligible(user) {
  if (!ON) return false;
  if (!user) return true;
  if (isEntitled(user)) return false;
  if (user.trial?.startedAt || user.trial?.blocked) return false;
  if (user.stripe?.subscriptionId) return false; // ha già avuto un abbonamento
  return true;
}

async function status(uid) {
  if (!ON) return { available: false };
  const p = await price();
  const user = uid ? (await db().doc(`users/${uid}`).get()).data() || {} : {};
  return { available: eligible(user), days: DAYS, cents: p.cents, currency: p.currency };
}

async function customerOf(uid, ref, user) {
  if (user.stripe?.customerId) return user.stripe.customerId;
  const c = await stripe().customers.create({ email: user.email || undefined, name: user.displayName || undefined, metadata: { uid } });
  await ref.set({ stripe: { customerId: c.id } }, { merge: true });
  return c.id;
}

async function checkoutUrl(uid, { extra = {} } = {}) {
  if (!ON) return { url: null };
  const ref = db().doc(`users/${uid}`);
  const user = (await ref.get()).data() || {};
  if (isEntitled(user)) return { url: `${keys.web.appUrl}/app` };
  if (!eligible(user)) return { url: null, reason: 'used' };
  const p = await price();
  const meta = { uid, plan: PLAN, trial: `${DAYS}d` };
  const session = await stripe().checkout.sessions.create({
    mode: 'subscription',
    customer: await customerOf(uid, ref, user),
    client_reference_id: uid,
    line_items: [{ quantity: 1, price_data: { currency: p.currency, product: await lifetime.productId(), unit_amount: p.cents, recurring: { interval: 'year' } } }],
    payment_method_collection: 'always',
    // I dati dell'annuncio anche sull'abbonamento: servono al Purchase del terzo giorno.
    subscription_data: { trial_period_days: DAYS, metadata: { ...extra, ...meta } },
    metadata: { ...extra, ...meta },
    success_url: `${keys.web.appUrl}/app/welcome?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${keys.web.appUrl}/app/join?canceled=1`,
  });
  return { url: session.url, cents: p.cents, currency: p.currency };
}

// Prove gratis: la vecchia 'yearly-trial' e i piani di lib/intro.js con freeDays (test del 10 dic 2026).
const introPlans = () => require('./intro').PLANS;
const isFreePlan = (plan) => plan === PLAN || !!(plan && introPlans()[plan]?.freeDays);
const isTrialSession = (s) => s?.mode === 'subscription' && isFreePlan(s?.metadata?.plan);
/** Il prezzo dopo la prova, per il valore atteso di StartTrial. */
async function priceOf(plan) {
  const p = plan && introPlans()[plan];
  return p?.freeDays ? { cents: p.fullCents, currency: CURRENCY } : price();
}

/** L'impronta della carta usata per la prova (uguale per la stessa carta su account diversi). */
async function cardFingerprint(sub) {
  let pm = sub.default_payment_method;
  if (pm && typeof pm === 'string') pm = await stripe().paymentMethods.retrieve(pm).catch(() => null);
  if (!pm) {
    const cust = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
    const list = cust ? await stripe().paymentMethods.list({ customer: cust, limit: 1 }).catch(() => null) : null;
    pm = list?.data?.[0] || null;
  }
  return pm?.card?.fingerprint || null;
}

/**
 * Prova iniziata (checkout completato). Idempotente. Se la stessa carta ha già fatto una prova
 * su un altro account, l'abbonamento si cancella subito (nessun addebito) e torna il paywall senza prova.
 */
async function onStarted(session) {
  if (!isTrialSession(session)) return false;
  const uid = session.client_reference_id || session.metadata?.uid;
  if (!uid || !session.subscription) return false;
  const ref = db().doc(`users/${uid}`);
  const cur = (await ref.get()).data() || {};
  if (cur.trial?.startedAt) return false;
  const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
  const sub = await stripe().subscriptions.retrieve(subId, { expand: ['default_payment_method'] });
  const fp = await cardFingerprint(sub);
  if (fp) {
    const cardRef = db().doc(`trialCards/${fp}`);
    const seen = (await cardRef.get()).data();
    if (seen && seen.uid !== uid) {
      await stripe().subscriptions.cancel(subId).catch((e) => console.warn('[trial] cancel:', e.message));
      await ref.set({ trial: { blocked: true, reason: 'card_used', at: Date.now() } }, { merge: true });
      return false;
    }
    await cardRef.set({ uid, at: Date.now() }, { merge: true });
  }
  await ref.set({ trial: { startedAt: Date.now(), endsAt: (sub.trial_end || 0) * 1000 || null, subscription: subId } }, { merge: true });
  const pp = await priceOf(session.metadata?.plan);
  metaCapi.sendStartTrial(session, { uid, value: pp.cents / 100, currency: pp.currency, appUrl: keys.web.appUrl }).catch(() => {});
  if (session.metadata?.fid) Promise.resolve(journeyLog.markTrial(session.metadata.fid, { uid, live: !!session.livemode })).catch(() => {});
  return true;
}

/**
 * Abbonamento aggiornato: se è passato da "trialing" ad "active" è il primo addebito vero.
 * Ritorna i dati del pagamento (per payments/) la prima volta, altrimenti null.
 */
async function onUpdated(event) {
  const sub = event.data.object;
  const before = event.data.previous_attributes || {};
  if (!isFreePlan(sub.metadata?.plan) || before.status !== 'trialing' || sub.status !== 'active') return null;
  const uid = sub.metadata?.uid;
  if (!uid) return null;
  const ref = db().doc(`users/${uid}`);
  const first = await db().runTransaction(async (t) => {
    const u = (await t.get(ref)).data() || {};
    if (u.trial?.convertedAt) return false;
    t.set(ref, { trial: { convertedAt: Date.now() }, stripe: { paidAt: Date.now() } }, { merge: true });
    return true;
  });
  if (!first) return null;
  let inv = sub.latest_invoice;
  if (inv && typeof inv === 'string') inv = await stripe().invoices.retrieve(inv).catch(() => null);
  const amount = inv?.amount_paid || 0;
  const currency = inv?.currency || sub.currency || 'usd';
  // Lo stesso formato di una Checkout Session, per riusare sendPurchase (id dell'evento = la fattura).
  const like = {
    id: inv?.id || `${sub.id}_first`, created: inv?.created || Math.floor(Date.now() / 1000), livemode: !!sub.livemode,
    metadata: sub.metadata || {}, amount_total: amount, currency,
    customer_details: { email: inv?.customer_email || null, address: inv?.customer_address || null },
  };
  const plan = sub.metadata?.plan === PLAN ? 'yearly' : sub.metadata.plan;
  // Purchase + Subscribe a Meta con la cifra addebitata: è l'unico momento in cui la prova conta per la campagna.
  metaCapi.sendPurchase(like, { uid, plan, appUrl: keys.web.appUrl }).catch(() => {});
  if (sub.metadata?.fid) journeyLog.markPaid(sub.metadata.fid, { plan, value: amount / 100, currency, uid, live: !!sub.livemode, offer: 'trial', offerFrom: 'trial' });
  return { id: like.id, plan: sub.metadata.plan, uid, fid: sub.metadata?.fid || null, amount: amount / 100, currency, live: !!sub.livemode, ts: like.created * 1000, invoiceId: inv?.id || null, source: sub.metadata?.meta_fbc ? 'meta_click' : null };
}

module.exports = { status, checkoutUrl, onStarted, onUpdated, isTrialSession, isFreePlan, eligible, DAYS, PLAN };
