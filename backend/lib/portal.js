// Il portale clienti di Stripe con il cambio piano (deciso da Jacopo il 7 dic 2026: "qualsiasi servizio ha questa opzione").
// È la funzione standard di Stripe (Customer Portal → subscription_update): niente di fatto in casa.
//
// - I piani tra cui scegliere: settimanale $7.99, mensile $13.99, annuale $49.99, tasse incluse come al checkout.
//   Sono Price veri su Stripe (il portale non accetta i price_data del checkout), creati una volta e ritrovati per lookup_key.
// - Passare a un piano più caro (settimanale → annuale) si paga subito, meno i giorni non usati del piano vecchio
//   (proration "always_invoice", come fa Stripe di default con l'upgrade).
// - Passare a un piano più economico o più corto parte alla fine del periodo già pagato.
// - La configurazione è nostra (metadata cherry=switch-v1): la predefinita dell'account non si tocca. Disdetta,
//   carta e ricevute restano come nella predefinita.
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const lifetime = require('./lifetime');

const TAG = 'switch-v1';
const PLANS = [
  { plan: 'week', cents: 799, interval: 'week', nickname: 'Cherry weekly' },
  { plan: 'month', cents: 1399, interval: 'month', nickname: 'Cherry monthly' },
  { plan: 'year', cents: 4999, interval: 'year', nickname: 'Cherry annual' },
];
const lookupKey = (p) => `cherry_${p.plan}_${p.cents}_incl`;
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
      tax_behavior: 'inclusive', nickname: p.nickname, lookup_key: lookupKey(p), metadata: { plan: p.plan },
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
 * Il link al portale. Con plan ('year', 'month', 'week') e la subscription porta dritto alla conferma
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

/** Il piano di un Price creato qui (metadata.plan), per tenere giusta la subscription dopo un cambio. */
const planOfPrice = (price) => (price?.metadata?.plan && PLANS.some((p) => p.plan === price.metadata.plan) ? price.metadata.plan : null);

module.exports = { configuration, switchPrices, sessionUrl, planOfPrice };
