// Il portale clienti di Stripe con il cambio piano (deciso da Jacopo il 7 dic 2026: "qualsiasi servizio ha questa opzione").
// È la funzione standard di Stripe (Customer Portal → subscription_update): niente di fatto in casa.
//
// - I piani tra cui scegliere sono quelli del paywall: mensile $14.99 e annuale $49.99, tasse incluse come al checkout
//   (dal 9 dic 2026, switch-v2; prima c'erano settimanale $7.99 e mensile $13.99, che restano solo a chi li ha già).
//   Sono Price veri su Stripe (il portale non accetta i price_data del checkout), creati una volta e ritrovati per lookup_key.
//   Il piano che uno ha già Stripe lo mostra comunque in più: non si può nascondere.
// - Passare a un piano più caro (settimanale → annuale) si paga subito, meno i giorni non usati del piano vecchio
//   (proration "always_invoice", come fa Stripe di default con l'upgrade).
// - Passare a un piano più economico o più corto parte alla fine del periodo già pagato.
// - La configurazione è nostra (metadata cherry=switch-v1): la predefinita dell'account non si tocca. Disdetta,
//   carta e ricevute restano come nella predefinita.
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const lifetime = require('./lifetime');

const TAG = 'switch-v2';
// plan: come lo chiede l'app ('month' | 'year') · id: il nome del piano in Firestore e in dashboard (come al checkout).
const PLANS = [
  { plan: 'month', id: 'month15', cents: 1499, interval: 'month', nickname: 'Cherry monthly' },
  { plan: 'year', id: 'year', cents: 4999, interval: 'year', nickname: 'Cherry annual' },
];
// I piani dei Price del portale, anche quelli di prima (week, month a $13.99), per tenere giusta la subscription.
const PORTAL_PLAN_IDS = new Set(['week', 'month', 'month15', 'year']);
const lookupKey = (p) => `cherry_${p.id}_${p.cents}_incl`;
const stripe = () => new Stripe(keys.stripe.secretKey);

let pricesCache = null;
async function switchPrices() {
  if (pricesCache) return pricesCache;
  const product = await lifetime.productId();
  const found = await stripe().prices.list({ lookup_keys: PLANS.map(lookupKey), active: true, limit: 10 });
  const out = {};
  for (const p of PLANS) {
    const have = found.data.find((x) => x.lookup_key === lookupKey(p));
    out[p.plan] = have || await stripe().prices.create({
      product, currency: 'usd', unit_amount: p.cents, recurring: { interval: p.interval },
      tax_behavior: 'inclusive', nickname: p.nickname, lookup_key: lookupKey(p), metadata: { plan: p.id },
    });
  }
  pricesCache = out;
  return out;
}

let configCache = null;
async function configuration() {
  if (configCache) return configCache;
  const list = await stripe().billingPortal.configurations.list({ active: true, limit: 100 });
  const mine = list.data.find((c) => c.metadata?.cherry === TAG);
  if (mine) return (configCache = mine.id);
  const def = list.data.find((c) => c.is_default) || {};
  const f = def.features || {};
  const prices = await switchPrices();
  const product = await lifetime.productId();
  const cancel = f.subscription_cancel || {};
  const c = await stripe().billingPortal.configurations.create({
    metadata: { cherry: TAG },
    ...(def.business_profile?.privacy_policy_url || def.business_profile?.terms_of_service_url ? {
      business_profile: {
        ...(def.business_profile.privacy_policy_url ? { privacy_policy_url: def.business_profile.privacy_policy_url } : {}),
        ...(def.business_profile.terms_of_service_url ? { terms_of_service_url: def.business_profile.terms_of_service_url } : {}),
      },
    } : {}),
    features: {
      invoice_history: { enabled: f.invoice_history?.enabled !== false },
      payment_method_update: { enabled: f.payment_method_update?.enabled !== false },
      customer_update: f.customer_update?.enabled
        ? { enabled: true, allowed_updates: f.customer_update.allowed_updates }
        : { enabled: false },
      subscription_cancel: {
        enabled: cancel.enabled !== false,
        mode: cancel.mode || 'at_period_end',
        ...(cancel.cancellation_reason ? { cancellation_reason: { enabled: !!cancel.cancellation_reason.enabled, options: cancel.cancellation_reason.options } } : {}),
      },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        products: [{ product, prices: PLANS.map((p) => prices[p.plan].id) }],
        proration_behavior: 'always_invoice',
        schedule_at_period_end: { conditions: [{ type: 'decreasing_item_amount' }, { type: 'shortening_interval' }] },
      },
    },
  });
  console.log('[portal] configurazione col cambio piano creata:', c.id);
  return (configCache = c.id);
}

/**
 * Il link al portale. Con plan ('year', 'month') e la subscription porta dritto alla conferma
 * del cambio ("Paghi oggi $X"); con change=true alla scelta del piano; senza, alla pagina normale.
 * Se il cambio piano non si può configurare, il portale si apre comunque come prima.
 */
async function sessionUrl({ customer, subscription, returnUrl, change, plan }) {
  let config = null;
  try { config = await configuration(); } catch (e) { console.warn('[portal] cambio piano non disponibile:', e.message); }
  const base = { customer, return_url: returnUrl, ...(config ? { configuration: config } : {}) };
  if (config && subscription && (change || plan)) {
    try {
      let flow;
      if (plan && PLANS.some((p) => p.plan === plan)) {
        const sub = await stripe().subscriptions.retrieve(subscription);
        const item = sub.items.data[0];
        const price = (await switchPrices())[plan];
        flow = { type: 'subscription_update_confirm', subscription_update_confirm: { subscription, items: [{ id: item.id, price: price.id, quantity: 1 }] } };
      } else {
        flow = { type: 'subscription_update', subscription_update: { subscription } };
      }
      const s = await stripe().billingPortal.sessions.create({ ...base, flow_data: { ...flow, after_completion: { type: 'redirect', redirect: { return_url: returnUrl } } } });
      return s.url;
    } catch (e) { console.warn('[portal] link al cambio piano:', e.message); }
  }
  return (await stripe().billingPortal.sessions.create(base)).url;
}

// ---------- Offerta a chi preme per disdire (Jacopo, 10 dic 2026: "a 34.99 la disdetta") ----------
// È la funzione standard del portale Stripe (flow subscription_cancel con retention.coupon_offer): prima di
// confermare la disdetta Stripe mostra "resta con lo sconto". Vale solo per gli annuali da $49.99 senza altri
// sconti: $15 in meno sul prossimo addebito, quindi $34.99 il primo anno, poi $49.99.
const STAY = { id: 'cherry-stay-3499', amountOff: 1500, fullCents: 4999 };
let stayCache = null;
async function stayCoupon() {
  if (stayCache) return stayCache;
  try { return (stayCache = (await stripe().coupons.retrieve(STAY.id)).id); } catch (e) { if (e?.statusCode !== 404 && e?.code !== 'resource_missing') throw e; }
  const c = await stripe().coupons.create({ id: STAY.id, name: 'Stay with Cherry', amount_off: STAY.amountOff, currency: 'usd', duration: 'once' });
  console.log('[portal] coupon per chi disdice creato:', c.id);
  return (stayCache = c.id);
}
const stayEligible = (sub) => {
  const price = sub?.items?.data?.[0]?.price;
  const discounted = (sub?.discounts || []).length > 0 || !!sub?.discount;
  return price?.recurring?.interval === 'year' && price?.unit_amount === STAY.fullCents && !discounted && !sub?.cancel_at && !sub?.cancel_at_period_end;
};

/**
 * Il link per disdire: dritto alla pagina di disdetta del portale, con l'offerta dove vale. Se Stripe rifiuta
 * l'offerta (per esempio non la permette su questo account) resta la disdetta normale, poi il portale di sempre:
 * disdire deve funzionare comunque.
 */
async function cancelUrl({ customer, subscription, returnUrl }) {
  let config = null;
  try { config = await configuration(); } catch (e) { console.warn('[portal] configurazione:', e.message); }
  const base = { customer, return_url: returnUrl, ...(config ? { configuration: config } : {}) };
  const after = { after_completion: { type: 'redirect', redirect: { return_url: returnUrl } } };
  if (subscription) {
    try {
      const sub = await stripe().subscriptions.retrieve(subscription);
      if (stayEligible(sub)) {
        const coupon = await stayCoupon();
        const s = await stripe().billingPortal.sessions.create({ ...base, flow_data: { type: 'subscription_cancel', subscription_cancel: { subscription, retention: { type: 'coupon_offer', coupon_offer: { coupon } } }, ...after } });
        return { url: s.url, offer: true };
      }
    } catch (e) { console.warn('[portal] offerta alla disdetta:', e.message); }
    try {
      const s = await stripe().billingPortal.sessions.create({ ...base, flow_data: { type: 'subscription_cancel', subscription_cancel: { subscription }, ...after } });
      return { url: s.url, offer: false };
    } catch (e) { console.warn('[portal] link alla disdetta:', e.message); }
  }
  return { url: (await stripe().billingPortal.sessions.create(base)).url, offer: false };
}

/** Il piano di un Price creato qui (metadata.plan), per tenere giusta la subscription dopo un cambio. */
const planOfPrice = (price) => (PORTAL_PLAN_IDS.has(price?.metadata?.plan) ? price.metadata.plan : null);

module.exports = { configuration, switchPrices, sessionUrl, cancelUrl, stayEligible, planOfPrice };
