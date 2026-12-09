// I piani del paywall v6. Prezzi decisi da Jacopo il 4 dic 2026 sera (Obsidian "Funnel v5 Cherry"):
// solo il settimanale ha la prima settimana scontata, mensile e annuale sono a prezzo fisso.
//
//   week     $2.99 la prima settimana, poi $7.99 a settimana
//   month    $13.99 al mese
//   year     $49.99 all'anno                                 (quello già scelto sul paywall)
//   week99   $0.99 la prima settimana, poi $7.99 a settimana (downsell: è il settimanale con la prima settimana a $0.99)
//   year50   $24.99 all'anno, per sempre (paywall abandon: chi apre il pagamento e lo chiude; deciso da Jacopo il 6 dic 2026)
//   Paywall B (test A/B deciso da Jacopo il 7 dic 2026: troppi entrano col settimanale a prezzo stracciato e restano settimanali).
//   Seconda versione, stesso giorno (Jacopo):
//   month15  $14.99 al mese
//   year60f  $59.99 all'anno, pieno da subito                  (già scelto)
//   year60   $0.99 la prima settimana, poi $59.99 all'anno     (downsell: chi chiude il paywall con la X)
//   year40f  $39.99 all'anno, pieno da subito, per sempre      (offerta: chi apre il pagamento e lo chiude)
//   year40   $0.99 la prima settimana, poi $39.99 (la prima versione dell'offerta, poche ore: resta per le pagine aperte)
//   Paywall A, downsell dal 7 dic sera (Jacopo): year49d = $0.99 la prima settimana, poi $49.99 all'anno (prima era week99).
//   Paywall A dal 7 dic sera tardi (Jacopo): il settimanale non ha più la prima settimana scontata e la prima settimana
//   a $2.99 passa all'annuale. weekf = $7.99 a settimana da subito · year49t = $2.99 la prima settimana, poi $49.99 all'anno.
//   week e year restano per le pagine aperte prima.
//   Dal 7 dic notte (Jacopo) A e B si invertono: la prova sta nel paywall col prezzo più alto.
//     A: month15 $14.99 · year60t $2.99 la prima settimana poi $59.99 · X → year60 · pagamento chiuso → year40f ($39.99 subito)
//     B: month15 $14.99 · year $49.99 subito · X → year49d · pagamento chiuso → year50 ($24.99)
//   La prima settimana: $0.99 una tantum oggi e l'annuale che parte dopo 7 giorni (firstDays: prova di Stripe + riga da $0.99).
//   quarter  non è più sul paywall (c'è stato il 4 dic, poche ore): resta qui solo per chi avesse una pagina vecchia aperta
//
// Su Stripe: il prezzo pieno ricorrente (price_data, sullo stesso prodotto di Cherry) con un coupon
// "una volta sola" che porta il primo periodo al prezzo d'ingresso. Il downsell ha periodi diversi
// (settimana, poi mese): $0.99 una tantum oggi e l'abbonamento mensile che parte dopo 7 giorni. Anche la riga
// da $0.99 sta sul prodotto di Cherry: Stripe (Managed Payments) vuole il codice fiscale del prodotto.
// Il pagamento è una Checkout Session normale: webhook, Purchase a Meta (con la cifra pagata oggi),
// payments/ e percorso li gestisce routes/web.js come per ogni abbonamento.
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const { db } = require('./firebase');
const { isEntitled } = require('./entitlement');
const lifetime = require('./lifetime');

const CURRENCY = 'usd';
const PLANS = {
  week: { label: 'Cherry weekly', fullCents: 799, introCents: 299, recurring: { interval: 'week' } },
  month: { label: 'Cherry monthly', fullCents: 1399, introCents: 1399, recurring: { interval: 'month' } },
  year: { label: 'Cherry annual', fullCents: 4999, introCents: 4999, recurring: { interval: 'year' } },
  quarter: { label: 'Cherry 3 months', fullCents: 2999, introCents: 1999, recurring: { interval: 'month', interval_count: 3 } },
  week99: { label: 'Cherry weekly', fullCents: 799, introCents: 99, recurring: { interval: 'week' } },
  year50: { label: 'Cherry annual', fullCents: 2499, introCents: 2499, recurring: { interval: 'year' } },
  month15: { label: 'Cherry monthly', fullCents: 1499, introCents: 1499, recurring: { interval: 'month' } },
  year60: { label: 'Cherry annual', fullCents: 5999, introCents: 99, firstDays: 7, recurring: { interval: 'year' } },
  year40: { label: 'Cherry annual', fullCents: 3999, introCents: 99, firstDays: 7, recurring: { interval: 'year' } },
  year60f: { label: 'Cherry annual', fullCents: 5999, introCents: 5999, recurring: { interval: 'year' } },
  year40f: { label: 'Cherry annual', fullCents: 3999, introCents: 3999, recurring: { interval: 'year' } },
  year49d: { label: 'Cherry annual', fullCents: 4999, introCents: 99, firstDays: 7, recurring: { interval: 'year' } },
  weekf: { label: 'Cherry weekly', fullCents: 799, introCents: 799, recurring: { interval: 'week' } },
  year49t: { label: 'Cherry annual', fullCents: 4999, introCents: 299, firstDays: 7, recurring: { interval: 'year' } },
  year60t: { label: 'Cherry annual', fullCents: 5999, introCents: 299, firstDays: 7, recurring: { interval: 'year' } },
  // Paywall C (9 dic 2026, Jacopo, dal reel "0/10 → 10/10"): l'annuale del paywall è $0.99 la prima settimana, poi $49.99.
  // Uguale a year49d nei prezzi, ma con un nome suo: in C è il piano principale, non il downsell.
  year49c: { label: 'Cherry annual', fullCents: 4999, introCents: 99, firstDays: 7, recurring: { interval: 'year' } },
  // Test della prova gratis (10 dic 2026, Jacopo): 3 giorni gratis con la carta, poi l'annuale. freeDays = prova di Stripe
  // senza nessuna riga da pagare oggi. A Meta: StartTrial all'inizio, Purchase e Subscribe solo al primo addebito vero,
  // al terzo giorno, dentro la finestra di 7 giorni dal clic (lib/trial.js). Una prova a persona e una per carta.
  //   year49z   paywall con la prova: 3 giorni gratis, poi $49.99 all'anno
  //   year40z   la sua X: 3 giorni gratis, poi $39.99 all'anno
  //   year49zd  la X del paywall senza prova (prima $0.99 la prima settimana): 3 giorni gratis, poi $49.99 all'anno
  year49z: { label: 'Cherry annual', fullCents: 4999, introCents: 0, freeDays: 3, recurring: { interval: 'year' } },
  year40z: { label: 'Cherry annual', fullCents: 3999, introCents: 0, freeDays: 3, recurring: { interval: 'year' } },
  year49zd: { label: 'Cherry annual', fullCents: 4999, introCents: 0, freeDays: 3, recurring: { interval: 'year' } },
};
const stripe = () => new Stripe(keys.stripe.secretKey);

/** Il coupon che toglie la differenza al primo pagamento: creato una volta, poi riusato. */
const coupons = new Map();
async function couponFor(plan) {
  const p = PLANS[plan];
  const off = p.fullCents - p.introCents;
  const id = `cherry-intro-${plan}-${off}`;
  if (coupons.has(id)) return id;
  try { await stripe().coupons.retrieve(id); } catch (e) {
    if (e.code !== 'resource_missing') throw e;
    await stripe().coupons.create({ id, name: 'Intro price', amount_off: off, currency: CURRENCY, duration: 'once' });
  }
  coupons.set(id, true);
  return id;
}

async function customerOf(uid, ref, user) {
  if (user.stripe?.customerId) return user.stripe.customerId;
  const c = await stripe().customers.create({ email: user.email || undefined, name: user.displayName || undefined, metadata: { uid } });
  await ref.set({ stripe: { customerId: c.id } }, { merge: true });
  return c.id;
}

async function checkoutUrl(uid, plan, { extra = {}, embedded = false } = {}) {
  const p = PLANS[plan];
  if (!p) return { url: null };
  const ref = db().doc(`users/${uid}`);
  const user = (await ref.get()).data() || {};
  if (isEntitled(user)) return { url: `${keys.web.appUrl}/app` };
  const product = await lifetime.productId();
  // La prova gratis una volta sola: non a chi l'ha già fatta (o l'ha avuta bloccata) né a chi ha già avuto un abbonamento.
  if (p.freeDays && (user.trial?.startedAt || user.trial?.blocked || user.stripe?.subscriptionId)) return { url: null, reason: 'trial_used' };
  const meta = { uid, plan, intro: '1', ...(p.freeDays ? { trial: `${p.freeDays}d` } : {}) };
  const base = {
    mode: 'subscription',
    customer: await customerOf(uid, ref, user),
    client_reference_id: uid,
    metadata: { ...extra, ...meta },
    // In pagina (prova del 4 dic 2026): il modulo di Stripe montato dentro il paywall, senza cambiare sito.
    ...(embedded
      ? { ui_mode: embedded, return_url: `${keys.web.appUrl}/app/welcome?session={CHECKOUT_SESSION_ID}` }
      : { success_url: `${keys.web.appUrl}/app/welcome?session={CHECKOUT_SESSION_ID}`, cancel_url: `${keys.web.appUrl}/app/join?canceled=1` }),
  };
  // Tasse incluse (deciso da Jacopo il 6 dic 2026): il cliente paga esattamente la cifra del paywall, ovunque sia.
  // Prima Stripe (Managed Payments) aggiungeva l'imposta sopra e con Apple Pay il totale saliva davanti ai suoi occhi
  // (dall'Italia $49.99 → $60.99). L'imposta ora esce dall'incasso.
  const recurring = { quantity: 1, price_data: { currency: CURRENCY, product, unit_amount: p.fullCents, recurring: p.recurring, tax_behavior: 'inclusive' } };
  const session = p.freeDays
    ? await stripe().checkout.sessions.create({
      ...base,
      line_items: [recurring],
      payment_method_collection: 'always',
      subscription_data: { trial_period_days: p.freeDays, metadata: { ...extra, ...meta } },
    })
    : p.firstDays
    ? await stripe().checkout.sessions.create({
      ...base,
      line_items: [recurring, { quantity: 1, price_data: { currency: CURRENCY, unit_amount: p.introCents, product, tax_behavior: 'inclusive' } }],
      payment_method_collection: 'always',
      subscription_data: { trial_period_days: p.firstDays, metadata: { ...extra, ...meta } },
    })
    : await stripe().checkout.sessions.create({
      ...base,
      line_items: [recurring],
      // Lo sconto del primo periodo solo dove c'è (il settimanale): mensile e annuale sono a prezzo pieno da subito.
      ...(p.introCents < p.fullCents ? { discounts: [{ coupon: await couponFor(plan) }] } : {}),
      subscription_data: { metadata: { ...extra, ...meta } },
    });
  return { url: session.url, clientSecret: session.client_secret || null, cents: p.introCents, currency: CURRENCY, label: p.label };
}

/** I prezzi, per la pagina prezzi del sito (pubblici). */
const publicPlans = () => ['week', 'month', 'year'].map((id) => ({ id, introCents: PLANS[id].introCents, fullCents: PLANS[id].fullCents, currency: CURRENCY }));

module.exports = { checkoutUrl, publicPlans, PLANS, IDS: Object.keys(PLANS) };
