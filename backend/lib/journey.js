// Il percorso anonimo di chi arriva sul sito (web/src/lib/journey.ts), in journeys/{fid}.
// Lo legge la dashboard (Jacopo Giannetti Analytics → Cherry). Un documento per browser:
//   first / last   da dove è arrivato (utm, referrer, fbclid, dispositivo, lingua)
//   steps.<passo>  quando ci è arrivato la prima volta (landing, hello…account, paywall, checkout, paid)
//   answers        le risposte dell'onboarding
//   pixel.<evento> gli eventi del Pixel partiti davvero dal browser
//   uid            se ha fatto l'account (verificato col token, mai dal corpo)
//   ab             la metà del test sulla destinazione degli annunci: 'landing' o 'onboarding' (web/src/lib/ab.ts)
// Niente IP: solo il paese, che serve al consenso e ai numeri per paese.
const { db, FieldValue } = require('./firebase');

// L'onboarding v3, online dal 30 nov 2026 (web/src/app/screens/OnboardingV3.tsx), nell'ordine in cui si vede.
// 'lost' si salta senza asporto, 'money' senza soldi da far vedere.
const STEPS_NOW = ['hello', 'saved', 'cooked', 'reveal', 'evening', 'nights', 'receipt', 'lost', 'unmade', 'turn', 'calm', 'friends', 'chart', 'identity', 'money', 'proof', 'team', 'night', 'platform', 'paste', 'result', 'account'];
// L'onboarding dal 26 al 30 nov (OnboardingNext.tsx, ora su /start-classic).
const STEPS_V2 = ['hello', 'saved', 'cooked', 'reveal', 'blockers', 'magic', 'nights', 'receipt', 'chart', 'proof', 'team', 'account'];
// I passi di prima restano validi: servono a leggere i percorsi già scritti.
// Onboarding v4 (2 dic 2026, per tutti dalla sera): domande, scelta del video, ricetta vera, modalità dinamica ('cook'),
// problema / differenza / promessa, "tocca a te". Cherry web/src/app/screens/OnboardingV4.tsx.
const STEPS_V4 = ['welcome', 'goal', 'platform', 'level', 'start', 'pick', 'build', 'result', 'cook', 'problem', 'different', 'promise', 'turn'];
// Onboarding v6 (4 dic 2026 sera, per tutti): quiz, affermazioni sì/no a coppie con il nome dell'ostacolo, le tre demo,
// caricamento, piano, recensioni, "tocca a te", paywall ('pay'). Cherry web/src/app/screens/OnboardingV5.tsx.
// Alcuni nomi sono gli stessi della v4 (welcome, platform, level, turn): i percorsi v6 si riconoscono da v = 6.
const STEPS_V6 = ['welcome', 'saved', 'platform', 'cooked', 'identity', 'level', 'a1', 'a2', 'obA', 'b1', 'b2', 'obB', 'c1', 'c2', 'obC', 'loop', 'cook', 'list', 'book', 'build', 'plan', 'reviews', 'turn', 'pay'];
const STEPS = [...new Set([...STEPS_V6, ...STEPS_V4, ...STEPS_NOW, ...STEPS_V2, 'fix', 'table', 'takeout', 'math', 'ready'])];
// offer / offer_checkout: l'offerta di abbandono del paywall (vista, e premuto il bottone).
// abandon / abandon_checkout: il paywall abandon, l'annuale a $24.99 a chi chiude il modulo di pagamento (visto, e premuto il bottone).
const EVENTS = new Set(['landing', 'step', 'account', 'paywall', 'checkout', 'trial', 'paid', 'pixel', 'consent', 'offer', 'offer_checkout', 'abandon', 'abandon_checkout']);
const YES = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const OFFER_WHY = new Set(['back', 'canceled', 'comeback']);
const PIXEL = new Set(['PageView', 'CompleteRegistration', 'InitiateCheckout', 'Purchase', 'Subscribe']);
const BLOCKERS = new Set(['rewind', 'fast', 'amounts', 'lost', 'shopping']);

const str = (v, n = 80) => (typeof v === 'string' && v ? v.slice(0, n) : undefined);
const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : undefined);
// Un id di opzione (es. 'proud', 'weekend'): corto, solo minuscole.
const word = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,20}$/.test(v) ? v : undefined);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

function cleanCtx(c, country) {
  if (!c || typeof c !== 'object') return undefined;
  const utm = {};
  for (const k of ['source', 'medium', 'campaign', 'content', 'term']) if (str(c.utm?.[k], 120)) utm[k] = str(c.utm[k], 120);
  return clean({
    path: str(c.path), ref: str(c.ref), utm, fbclid: c.fbclid === true,
    device: str(c.device, 12), browser: str(c.browser, 12), lang: str(c.lang, 10), country: str(country, 2), at: Date.now(),
  });
}

function cleanAnswers(a) {
  if (!a || typeof a !== 'object') return undefined;
  return clean({
    saved: num(a.saved, 0, 1000), cooked: num(a.cooked, 0, 1000),
    blockers: Array.isArray(a.blockers) ? a.blockers.filter((b) => BLOCKERS.has(b)).slice(0, 5) : undefined,
    household: num(a.household, 1, 20), nights: num(a.nights, 0, 7), takeout: num(a.takeout, 0, 14),
    paste: ['demo', 'own'].includes(a.paste) ? a.paste : undefined,
    platform: ['instagram', 'tiktok', 'youtube', 'other'].includes(a.platform) ? a.platform : undefined,
    // v3
    evening: ['rarely', 'some', 'most'].includes(a.evening) ? a.evening : undefined,
    feel: word(a.feel), cookFor: ['partner', 'friends', 'family', 'me'].includes(a.cookFor) ? a.cookFor : undefined,
    spendOn: word(a.spendOn), usesOn: ['tiktok', 'instagram', 'both'].includes(a.usesOn) ? a.usesOn : undefined,
    firstNight: /^\d{4}-\d{2}-\d{2}$/.test(String(a.firstNight || '')) ? a.firstNight : undefined,
    // v4
    goal: ['cook-saved', 'cook-more', 'easier', 'else', /* v6, prima slide: */ 'saved', 'faster', 'takeout', 'calm', 'unsure'].includes(a.goal) ? a.goal : undefined,
    level: ['beginner', 'basics', 'confident', 'chef'].includes(a.level) ? a.level : undefined,
    pick: typeof a.pick === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(a.pick) ? a.pick : undefined,
    // v6: quante salvate e quante cucinate a fasce, le sei affermazioni sì/no, le due domande del caricamento
    savedBand: ['few', 'lot', 'tons'].includes(a.savedBand) ? a.savedBand : undefined,
    cookedBand: ['none', 'few', 'some', 'most'].includes(a.cookedBand) ? a.cookedBand : undefined,
    yes: a.yes && typeof a.yes === 'object' ? (() => { const y = clean(Object.fromEntries(YES.map((k) => [k, bool(a.yes[k])]))); return Object.keys(y).length ? y : undefined; })() : undefined,
    cookFor6: ['me', 'partner', 'family', 'friends'].includes(a.cookFor6) ? a.cookFor6 : undefined,
    shop: ['week', 'few', 'out'].includes(a.shop) ? a.shop : undefined,
  });
}

/** Scrive un passo. uid solo se verificato. Non lancia. */
async function record({ fid, event, data, ctx, test, uid, country, ab }) {
  if (!/^[a-z0-9]{10,40}$/.test(String(fid || '')) || !EVENTS.has(event)) return false;
  data = data && typeof data === 'object' ? data : {};
  const ref = db().doc(`journeys/${fid}`);
  await db().runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() || {};
    const now = Date.now();
    const patch = { updatedAt: now };
    if (!cur.createdAt) patch.createdAt = now;
    if (test) patch.test = true;
    // La versione dell'onboarding: resta la più recente vista (la dashboard separa i percorsi v6 dai precedenti).
    if (data.v === 6 && cur.v !== 6) patch.v = 6;
    if (uid && !cur.uid) patch.uid = uid;
    // La metà del test resta quella della prima volta.
    if ((ab === 'landing' || ab === 'onboarding') && !cur.ab) patch.ab = ab;
    const c = cleanCtx(ctx, country);
    if (c) { if (!cur.first) patch.first = c; patch.last = c; }
    if (country && !cur.country) patch.country = str(country, 2);
    const steps = {};
    const mark = (k) => { if (!cur.steps?.[k]) steps[k] = now; };
    if (event === 'step') { if (STEPS.includes(data.id)) mark(data.id); } else if (event !== 'pixel' && event !== 'consent') mark(event);
    if (Object.keys(steps).length) patch.steps = steps;
    const answers = cleanAnswers(data.answers);
    if (answers && Object.keys(answers).length) patch.answers = answers;
    if (event === 'checkout' && ['yearly', 'monthly', 'lifetime', 'yearly-trial', 'week', 'month', 'year', 'quarter', 'week99', 'year50', 'month15', 'year60', 'year40', 'year60f', 'year40f', 'year49d', 'weekf', 'year49t', 'year60t', 'year49c', 'year49z', 'year40z', 'year49zd'].includes(data.plan)) {
      patch.plan = data.plan;
      // Tutti i piani aperti, non solo l'ultimo (dal 7 dic 2026): la dashboard conta quali pagamenti si aprono.
      if (!cur.opened?.[data.plan]) patch.opened = { [data.plan]: now };
    }
    if (event === 'abandon' && !cur.abandon) patch.abandon = { from: ['week', 'month', 'year', 'week99', 'month15', 'year60', 'year60f', 'year49d', 'weekf', 'year49t', 'year60t', 'year49c', 'year49z', 'year40z', 'year49zd'].includes(data.from) ? data.from : 'other', at: now };
    // Test A/B del paywall (dal 7 dic 2026): a = quello di prima, b = mensile $14.99 + annuale $59.99 (vedi lib/intro.js). Resta la prima metà vista.
    if ((data.pw === 'a' || data.pw === 'b' || data.pw === 'c' || data.pw === 'd') && !cur.pw) patch.pw = data.pw;
    if (event === 'offer' && !cur.offer) patch.offer = { why: OFFER_WHY.has(data.why) ? data.why : 'other', at: now };
    if (event === 'paid') patch.paid = clean({ plan: str(data.plan, 10), value: num(data.value, 0, 10000), currency: str(data.currency, 3), at: cur.paid?.at || now });
    if (event === 'pixel' && PIXEL.has(data.name)) {
      patch.pixel = { [data.name]: { first: cur.pixel?.[data.name]?.first || now, n: FieldValue.increment(1) } };
    }
    if (event === 'consent' && ['granted', 'denied'].includes(data.value)) patch.consent = data.value;
    t.set(ref, patch, { merge: true });
  });
  return true;
}

/** Dal webhook di Stripe: il pagamento arriva sul percorso anche se il browser non torna. */
async function markPaid(fid, { plan, value, currency, uid, live, offer, offerFrom }) {
  if (!/^[a-z0-9]{10,40}$/.test(String(fid || ''))) return;
  const now = Date.now();
  await db().doc(`journeys/${fid}`).set({
    steps: { paid: now }, paid: clean({ plan, value, currency, at: now, live, offer: offer ? str(offer, 20) : undefined, offerFrom: offerFrom ? str(offerFrom, 10) : undefined }), ...(uid ? { uid } : {}), updatedAt: now,
  }, { merge: true }).catch((e) => console.warn('[journey] paid:', e.message));
}

/** Prova iniziata (dal webhook): il passo "trial" del percorso. */
async function markTrial(fid, { uid, live }) {
  if (!/^[a-z0-9]{10,40}$/.test(String(fid || ''))) return;
  const now = Date.now();
  await db().doc(`journeys/${fid}`).set({ steps: { trial: now }, trial: { at: now, live: !!live }, ...(uid ? { uid } : {}), updatedAt: now }, { merge: true }).catch((e) => console.warn('[journey] trial:', e.message));
}

module.exports = { markTrial, record, markPaid, STEPS, STEPS_V6, STEPS_V4, STEPS_NOW, STEPS_V2 };
