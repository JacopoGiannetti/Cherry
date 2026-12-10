// API della web app (hellocherry.app): token Firebase, niente HMAC
// (in un browser un segreto non resta segreto). Le funzioni che costano
// richiedono l'abbonamento, controllato qui sul server.
const express = require('express');
const Stripe = require('stripe');
const { keys } = require('../config/keys');
const { db, auth, FieldValue } = require('../lib/firebase');
const { verifyFirebaseUser } = require('../lib/middleware');
const { checkQuota, consumeQuota } = require('../lib/rate-limit');
const { requireEntitlement, isEntitled } = require('../lib/entitlement');
const crypto = require('crypto');
const { importInto, readRecipe, recipeDoc, findEmbed } = require('../lib/web-import');
const { detectPlatform, resolve: resolveSocial } = require('../services/social-video');
const { persistImage } = require('../services/storage');
const axios = require('axios');
const metaCapi = require('../lib/meta-capi');
const journeyLog = require('../lib/journey');
const { runWith, recordEvent, PREVIEW_UID, APP_OPEN_EVENT } = require('../lib/usage');
const portal = require('../lib/portal');

const router = express.Router();
const stripe = () => {
  if (!keys.stripe.secretKey) throw Object.assign(new Error('stripe not configured'), { status: 503 });
  return new Stripe(keys.stripe.secretKey);
};

// ---------- CORS: solo le origini della web app ----------
router.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && keys.web.origins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ---------- Prezzi (pubblici: servono a landing e paywall) ----------
let plansCache = { at: 0, value: null };
async function loadPlans() {
  if (plansCache.value && Date.now() - plansCache.at < 10 * 60 * 1000) return plansCache.value;
  const ids = [['yearly', keys.stripe.priceYearly], ['monthly', keys.stripe.priceMonthly]].filter(([, id]) => id);
  const plans = await Promise.all(ids.map(async ([plan, id]) => {
    const p = await stripe().prices.retrieve(id);
    return {
      plan,
      amount: p.unit_amount / 100,
      currency: p.currency,
      interval: p.recurring?.interval || null,
      trialDays: p.recurring?.trial_period_days || 0,
    };
  }));
  plansCache = { at: Date.now(), value: { plans } };
  return plansCache.value;
}
/** Il prezzo di listino del piano (fallback del valore per gli eventi Meta). */
const planPrice = (plan) => loadPlans().then((r) => r.plans.find((p) => p.plan === plan) || null).catch(() => null);

router.get('/plans', async (req, res) => {
  try {
    res.json(await loadPlans());
  } catch (e) {
    res.status(e.status || 500).json({ error: 'plans_unavailable' });
  }
});

// ---------- Anteprima nell'onboarding: la TUA ricetta prima di iscriverti ----------
// Pubblica, quindi con freni: poche per IP, un tetto al giorno. Il risultato
// resta in cache, così dopo l'iscrizione l'import vero è immediato e gratis.
const previews = new Map();
const previewHits = new Map();
let previewDay = { key: '', count: 0 };
const PREVIEW_PER_IP_PER_DAY = 3;
const PREVIEW_GLOBAL_PER_DAY = 400;

function previewAllowed(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  const today = new Date().toISOString().slice(0, 10);
  if (previewDay.key !== today) { previewDay = { key: today, count: 0 }; previewHits.clear(); }
  const n = previewHits.get(ip) || 0;
  if (n >= PREVIEW_PER_IP_PER_DAY || previewDay.count >= PREVIEW_GLOBAL_PER_DAY) return false;
  previewHits.set(ip, n + 1);
  previewDay.count += 1;
  return true;
}

router.post('/preview', express.json(), (req, res) => {
  const url = String((req.body || {}).url || '').trim();
  if (!/^https?:\/\//i.test(url) || detectPlatform(url) === 'unknown') {
    return res.status(400).json({ error: 'unsupported', message: 'Paste a TikTok or Instagram video link.' });
  }
  if (!previewAllowed(req)) {
    return res.status(429).json({ error: 'limit', message: 'Preview limit reached for today.' });
  }
  const id = crypto.randomUUID();
  const job = { status: 'running', stage: 'reading', recipe: null, error: null, at: Date.now() };
  previews.set(id, job);
  for (const [k, j] of previews) if (Date.now() - j.at > 3600_000) previews.delete(k);
  runWith(PREVIEW_UID, 'web.preview', () => readRecipe(url, (stage) => { job.stage = stage; }))
    .then(({ embed, entry, platform }) => {
      job.status = 'done';
      job.recipe = { id: 'preview', status: 'ready', sourceUrl: url, platform, embed, ...recipeDoc(entry) };
    })
    .catch((e) => {
      console.error(`[web] preview ${url}: ${e.message}`);
      job.status = 'error';
      job.error = e.userMessage || "We couldn't read that video.";
    });
  res.status(202).json({ id });
});

router.get('/preview/:id', (req, res) => {
  const job = previews.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'not_found' });
  res.json({ status: job.status, stage: job.stage, recipe: job.recipe, error: job.error });
});

// ---------- Il percorso anonimo del sito (per la dashboard) ----------
// Pubblico (la landing non ha login); l'uid c'è solo se il token è valido.
const journeyHits = new Map();
router.post('/journey', express.json({ limit: '8kb' }), async (req, res) => {
  const ip = String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
  const minute = Math.floor(Date.now() / 60000);
  const hit = journeyHits.get(ip);
  if (hit && hit.minute === minute && hit.n >= 120) return res.status(429).end();
  journeyHits.set(ip, { minute, n: hit && hit.minute === minute ? hit.n + 1 : 1 });
  if (journeyHits.size > 5000) journeyHits.clear();
  try {
    const b = req.body || {};
    let uid = null;
    const h = req.get('authorization') || '';
    if (h.startsWith('Bearer ')) uid = await auth().verifyIdToken(h.slice(7)).then((d) => d.uid).catch(() => null);
    // Il paese lo dice Cloudflare al sito (/api/geo), e il sito lo passa qui.
    const country = /^[A-Z]{2}$/.test(String(b.country || '')) ? b.country : null;
    await journeyLog.record({ fid: b.fid, event: b.event, data: b.data, ctx: b.ctx, test: b.test === true, uid, country, ab: b.ab });
    if (uid && /^[a-z0-9]{10,40}$/.test(String(b.fid || ''))) {
      db().doc(`users/${uid}`).set({ journey: b.fid }, { merge: true }).catch(() => {});
    }
    res.status(204).end();
  } catch (e) {
    console.warn('[journey]', e.message);
    res.status(204).end();
  }
});

// ---------- Accesso con codice via email (pubblico: chi lo usa non è ancora dentro) ----------
// Chi ha pagato senza account (utente anonimo) rientra con l'email data a Stripe (lib/login-code.js).
const loginCode = require('../lib/login-code');
const codeHits = new Map();
function codeLimit(req, res, next) {
  const ip = String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
  const hour = Math.floor(Date.now() / 3600e3);
  const hit = codeHits.get(ip);
  if (hit && hit.hour === hour && hit.n >= 30) return res.status(429).json({ error: 'too_many', message: 'Too many attempts. Try again later.' });
  codeHits.set(ip, { hour, n: hit && hit.hour === hour ? hit.n + 1 : 1 });
  if (codeHits.size > 5000) codeHits.clear();
  next();
}
router.post('/auth/code', express.json(), codeLimit, async (req, res) => {
  try {
    const r = await loginCode.start((req.body || {}).email);
    if (r.error) return res.status(400).json({ error: r.error, message: 'Enter a valid email.' });
    res.json(r);
  } catch (e) {
    console.error('[auth/code]', e.message);
    res.status(500).json({ error: 'send_failed', message: 'We could not send the code. Try again in a moment.' });
  }
});
const CODE_ERRORS = {
  invalid_code: 'Enter the 6-digit code from the email.',
  wrong_code: 'That code is not right. Check the email and try again.',
  expired: 'This code has expired. Send a new one.',
  too_many: 'Too many wrong codes. Send a new one.',
  weak_password: 'Use at least 6 characters for the password.',
  email_taken: 'This email already has another Cherry account. Write to support@hellocherry.app and we will fix it.',
};
router.post('/auth/verify', express.json(), codeLimit, async (req, res) => {
  try {
    const b = req.body || {};
    const r = await loginCode.verify(b.email, b.code, { password: b.password, skip: b.skip === true });
    if (r.error) return res.status(400).json({ error: r.error, message: CODE_ERRORS[r.error] || 'That did not work. Try again.' });
    res.json(r);
  } catch (e) {
    console.error('[auth/verify]', e.message);
    res.status(500).json({ error: 'verify_failed', message: 'That did not work. Try again in a moment.' });
  }
});

// ---------- Paywall lifetime: scaglione e posti rimasti (pubblico, lib/lifetime.js) ----------
const lifetime = require('../lib/lifetime');
router.get('/lifetime', async (req, res) => {
  try {
    const [l, t] = await Promise.all([lifetime.status(), trial.status(null).catch(() => ({ available: false }))]);
    res.set('Cache-Control', 'no-store').json({ ...l, trial: t });
  } catch (e) {
    console.error('[lifetime] stato:', e.message);
    res.json({ available: false });
  }
});

router.use(verifyFirebaseUser);

// ---------- Profilo e onboarding ----------
// level e usesOn: le domande dell'onboarding v4 (2 dic 2026).
const PROFILE_FIELDS = ['firstName', 'diet', 'household', 'cookingFrequency', 'saveHabit', 'goals', 'referral', 'units', 'level', 'usesOn'];
router.post('/profile', express.json(), async (req, res) => {
  const body = req.body || {};
  const web = {};
  for (const k of PROFILE_FIELDS) if (body[k] !== undefined) web[k] = body[k];
  const user = await auth().getUser(req.uid).catch(() => null);
  await db().doc(`users/${req.uid}`).set({
    displayName: body.firstName || user?.displayName || null,
    email: user?.email || null,
    webProfile: web,
    onboardedWebAt: body.completed ? FieldValue.serverTimestamp() : FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  res.json({ ok: true });
});

// ---------- Import di una ricetta da link ----------
router.post('/import', express.json(), requireEntitlement, async (req, res) => {
  const url = String((req.body || {}).url || '').trim();
  if (!/^https?:\/\//i.test(url) || detectPlatform(url) === 'unknown') {
    return res.status(400).json({ error: 'unsupported', message: 'Paste a TikTok or Instagram video link.' });
  }
  if (!(await checkQuota(req.uid, 'jobs'))) {
    return res.status(429).json({ error: 'daily_limit', message: "You've imported a lot today. Try again tomorrow." });
  }
  try {
    const { id, existing } = await importInto(req.uid, url);
    if (!existing) consumeQuota(req.uid, 'jobs', 1);
    res.status(202).json({ id, existing });
  } catch (e) {
    console.error('[web] import:', e.message);
    res.status(500).json({ error: 'import_failed', message: 'Could not start the import. Try again.' });
  }
});

// ---------- Video di una ricetta salvata dall'app iOS ----------
// Quelle ricette hanno solo il link del post: per i link corti TikTok
// (vm.tiktok.com) serve seguire il rimando per sapere quale video mostrare.
router.post('/recipes/:id/embed', async (req, res) => {
  try {
    const ref = db().doc(`users/${req.uid}/savedRecipes/${req.params.id}`);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'not_found' });
    if (snap.get('embed')) return res.json({ embed: snap.get('embed') });
    const url = snap.get('sourceUrl');
    const platform = detectPlatform(url || '');
    if (!url || platform === 'unknown') return res.json({ embed: null });
    const embed = await findEmbed(url, platform);
    if (embed) await ref.update({ embed });
    res.json({ embed: embed || null });
  } catch (e) {
    console.error('[web] embed:', e.message);
    res.status(500).json({ error: 'embed_failed' });
  }
});

// Editor delle ricette: il link incollato → quale video mostrare (anche i link corti TikTok).
router.post('/embed', express.json(), async (req, res) => {
  const url = String((req.body || {}).url || '').trim();
  const platform = detectPlatform(url);
  if (!/^https?:\/\//i.test(url) || platform === 'unknown') return res.status(400).json({ error: 'unsupported', message: 'Paste a TikTok or Instagram video link.' });
  try {
    const embed = await findEmbed(url, platform);
    if (!embed) return res.status(404).json({ error: 'no_embed', message: 'We couldn’t find the video in that link.' });
    res.json({ embed, platform });
  } catch (e) {
    res.status(502).json({ error: 'embed_failed', message: 'We couldn’t read that link. Try again.' });
  }
});

// Il file video di un reel Instagram, per il player del web (che sul web, a
// differenza della WKWebView di iOS, non può comandare l'embed). Prima prova la
// Pages Function /api/ig sul sito, gratis; per i reel che la pagina embed non
// espone si chiede al servizio dell'import. Il link del CDN dura ~1-2 giorni:
// si salva sulla ricetta, così si paga al massimo una chiamata al giorno.
router.get('/recipes/:id/video', requireEntitlement, async (req, res) => {
  try {
    const ref = db().doc(`users/${req.uid}/savedRecipes/${req.params.id}`);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'not_found' });
    const url = snap.get('sourceUrl') || '';
    if (detectPlatform(url) !== 'instagram') return res.status(400).json({ error: 'not_instagram' });
    const saved = snap.get('videoSrc');
    if (saved?.url && saved.expires - Date.now() > 2 * 3600_000 && !('fresh' in req.query)) return res.json(saved);
    if (!(await checkQuota(req.uid, 'jobs'))) return res.status(429).json({ error: 'daily_limit' });
    const { videoUrls } = await runWith(req.uid, 'web.video', () => resolveSocial(url));
    const video = (videoUrls || [])[0];
    if (!video) return res.status(404).json({ error: 'no_video' });
    const oe = (video.match(/[?&]oe=([0-9A-Fa-f]+)/) || [])[1];
    const out = { url: video, expires: oe ? parseInt(oe, 16) * 1000 : Date.now() + 12 * 3600_000 };
    await ref.update({ videoSrc: out });
    res.json(out);
  } catch (e) {
    console.error('[web] video:', e.message);
    res.status(502).json({ error: 'video_failed' });
  }
});

// Riprova la copertina della ricetta dal post: per Instagram prima la pagina
// embed pubblica (gratis), altrimenti il servizio dell'import.
// Va in un file nuovo su Storage: il vecchio resterebbe in cache nel browser.
const PAGE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function freeCover(url, platform, embed) {
  try {
    // TikTok non mette la copertina nelle pagine pubbliche (e l'oEmbed non la dà più).
    if (platform === 'instagram' && embed?.shortcode) {
      const r = await axios.get(`https://www.instagram.com/p/${embed.shortcode}/embed/captioned/`, {
        timeout: 10000, headers: { 'User-Agent': PAGE_UA }, responseType: 'text',
      });
      const m = String(r.data).match(/display_url\\*":\\*"((?:[^"\\]|\\.)*?)\\*"/)
        || String(r.data).match(/class="EmbeddedMediaImage"[^>]*src="([^"]+)"/);
      let u = m && m[1];
      for (let i = 0; u && u.includes('\\') && i < 3; i++) u = JSON.parse(`"${u}"`);
      return u ? u.replace(/&amp;/g, '&') : null;
    }
  } catch (e) {
    console.log(`[web] copertina gratuita non trovata (${platform}): ${e.message}`);
  }
  return null;
}

router.post('/recipes/:id/cover', requireEntitlement, async (req, res) => {
  try {
    const ref = db().doc(`users/${req.uid}/savedRecipes/${req.params.id}`);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'not_found', message: 'Recipe not found.' });
    const url = snap.get('sourceUrl') || '';
    const platform = detectPlatform(url);
    if (platform === 'unknown') return res.status(400).json({ error: 'no_source', message: 'This recipe has no video link.' });

    const code = (url.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/) || [])[1];
    const embed = snap.get('embed') || (platform === 'instagram' && code ? { shortcode: code } : null);
    let remote = await freeCover(url, platform, embed);
    if (!remote) {
      if (!(await checkQuota(req.uid, 'jobs'))) {
        return res.status(429).json({ error: 'daily_limit', message: 'Try again tomorrow.' });
      }
      remote = (await runWith(req.uid, 'web.cover', () => resolveSocial(url))).thumbnail || null;
    }
    if (!remote) return res.status(404).json({ error: 'no_cover', message: 'We couldn’t find a cover for this video.' });

    const kept = await persistImage(remote, `covers/${req.uid}/${req.params.id}-${Date.now()}.jpg`).catch(() => null);
    if (!kept) return res.status(502).json({ error: 'cover_failed', message: 'We couldn’t save the cover. Try again.' });
    await ref.update({ imageUrl: kept, updatedAt: FieldValue.serverTimestamp() });
    res.json({ imageUrl: kept });
  } catch (e) {
    console.error('[web] cover:', e.message);
    res.status(500).json({ error: 'cover_failed', message: 'We couldn’t get the cover. Try again.' });
  }
});

// ---------- Cosa si fa nell'app (per la retention della dashboard) ----------
// Il sito ne manda al massimo uno per tipo al giorno: alla dashboard serve
// sapere in che giorni uno ha aperto, cucinato, fatto la spesa, non quante volte.
const WEB_EVENTS = new Set([
  APP_OPEN_EVENT, 'recipe.open', 'recipe.create', 'recipe.edit', 'cook.start', 'cook.done',
  'list.add', 'list.check', 'list.share', 'trip.done', 'folder.use',
]);
router.post('/event', express.json({ limit: '1kb' }), (req, res) => {
  const event = String((req.body || {}).event || '');
  if (!WEB_EVENTS.has(event)) return res.status(400).json({ error: 'unknown_event' });
  recordEvent(req.uid, event, { skipTotals: true });
  res.json({ ok: true });
});

// ---------- Abbonamento (Stripe) ----------
// ---------- Offerta del paywall ----------
// Chi se ne va dal paywall (indietro, esce da Stripe senza pagare, o torna dopo un po')
// vede una volta l'annuale scontato: lo stesso prezzo e lo stesso sconto Stripe dell'email.
// Vale 48 ore da quando compare la prima volta (users/{uid}.paywallOffer.shownAt).
const offerMail = require('../lib/offer-mail');
router.post('/paywall-offer', express.json(), async (req, res) => {
  try {
    const ref = db().doc(`users/${req.uid}`);
    const user = (await ref.get()).data() || {};
    if (isEntitled(user)) return res.json({ available: false });
    const list = await offerMail.yearlyPrice();
    if (list.cents <= offerMail.OFFER_CENTS) return res.json({ available: false });
    const shownAt = user.paywallOffer?.shownAt?.toMillis?.() || null;
    if (shownAt && Date.now() - shownAt > offerMail.VALID_MS) return res.json({ available: false, expired: true });
    let at = shownAt;
    if (!at && (req.body || {}).show) {
      at = Date.now();
      await ref.set({ paywallOffer: { shownAt: FieldValue.serverTimestamp() } }, { merge: true });
    }
    res.json({ available: true, listCents: list.cents, offerCents: offerMail.OFFER_CENTS, currency: list.currency, endsAt: at ? at + offerMail.VALID_MS : null });
  } catch (e) {
    console.error('[paywall-offer]', e.message);
    res.json({ available: false });
  }
});

router.post('/checkout/offer', express.json(), async (req, res) => {
  try {
    const ref = db().doc(`users/${req.uid}`);
    const user = (await ref.get()).data() || {};
    if (isEntitled(user)) return res.json({ url: `${keys.web.appUrl}/app` });
    const shownAt = user.paywallOffer?.shownAt?.toMillis?.() || null;
    if (!shownAt || Date.now() - shownAt > offerMail.VALID_MS) return res.status(410).json({ error: 'offer_ended', message: 'This offer has ended.' });
    const body = req.body || {};
    const extra = { ...(/^[a-z0-9]{10,40}$/.test(String(body.fid || '')) ? { fid: body.fid } : {}), ...metaCapi.checkoutMetadata(body.meta, req) };
    const url = await offerMail.offerCheckoutUrl(req.uid, { from: 'paywall', extra });
    res.json({ url });
    if (body.meta?.eventId) {
      auth().getUser(req.uid).then((fb) => metaCapi.sendInitiateCheckout({ meta: body.meta, req, uid: req.uid, email: fb?.email, eventId: body.meta.eventId, value: offerMail.OFFER_CENTS / 100, currency: 'usd', plan: 'yearly' })).catch(() => {});
    }
  } catch (e) {
    console.error('[checkout/offer]', e.message);
    res.status(500).json({ error: 'checkout_failed', message: 'Checkout is not available right now.' });
  }
});

// ---------- Paywall dell'onboarding v3: annuale $39.99 e special offer $29.99 per 5 minuti (lib/welcome-offer.js) ----------
const welcome = require('../lib/welcome-offer');
router.post('/paywall-welcome', express.json(), async (req, res) => {
  try { res.json(await welcome.status(req.uid, !!(req.body || {}).show)); } catch (e) {
    console.error('[paywall-welcome]', e.message);
    res.json({ available: false });
  }
});
router.post('/checkout/welcome', express.json(), async (req, res) => {
  try {
    const body = req.body || {};
    const extra = { ...(/^[a-z0-9]{10,40}$/.test(String(body.fid || '')) ? { fid: body.fid } : {}), ...metaCapi.checkoutMetadata(body.meta, req) };
    const special = body.special === true;
    const url = await welcome.checkoutUrl(req.uid, { special, extra });
    if (!url) return res.status(410).json({ error: 'offer_ended', message: 'This offer has ended.' });
    res.json({ url });
    if (body.meta?.eventId) {
      welcome.prices().then(({ list, offer }) => auth().getUser(req.uid).then((fb) => metaCapi.sendInitiateCheckout({ meta: body.meta, req, uid: req.uid, email: fb?.email, eventId: body.meta.eventId, value: (special ? offer.cents : list.cents) / 100, currency: list.currency, plan: 'yearly' }))).catch(() => {});
    }
  } catch (e) {
    console.error('[checkout/welcome]', e.message);
    res.status(500).json({ error: 'checkout_failed', message: 'Checkout is not available right now.' });
  }
});

// ---------- Prova di 3 giorni, poi annuale (lib/trial.js) ----------
const trial = require('../lib/trial');
router.get('/trial', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json(await trial.status(req.uid)); } catch (e) {
    console.error('[trial] stato:', e.message);
    res.json({ available: false });
  }
});
router.post('/checkout/trial', express.json(), async (req, res) => {
  try {
    const body = req.body || {};
    const extra = { ...(/^[a-z0-9]{10,40}$/.test(String(body.fid || '')) ? { fid: body.fid } : {}), ...metaCapi.checkoutMetadata(body.meta, req) };
    const r = await trial.checkoutUrl(req.uid, { extra });
    if (!r.url) return res.status(410).json({ error: r.reason === 'used' ? 'trial_used' : 'trial_off', message: r.reason === 'used' ? 'You already used your free trial.' : 'The free trial is not available right now.' });
    res.json({ url: r.url });
    if (body.meta?.eventId && r.cents) {
      auth().getUser(req.uid).then((fb) => metaCapi.sendInitiateCheckout({ meta: body.meta, req, uid: req.uid, email: fb?.email, eventId: body.meta.eventId, value: r.cents / 100, currency: r.currency || 'usd', plan: 'yearly trial' })).catch(() => {});
    }
  } catch (e) {
    console.error('[checkout/trial]', e.message);
    res.status(500).json({ error: 'checkout_failed', message: 'Checkout is not available right now.' });
  }
});

// ---------- Paywall v6: tre piani col primo periodo scontato + downsell (lib/intro.js) ----------
const intro = require('../lib/intro');
router.post('/checkout/intro', express.json(), async (req, res) => {
  try {
    const body = req.body || {};
    const plan = intro.IDS.includes(body.plan) ? body.plan : null;
    if (!plan) return res.status(400).json({ error: 'bad_plan', message: 'Checkout is not available right now.' });
    const extra = { ...(/^[a-z0-9]{10,40}$/.test(String(body.fid || '')) ? { fid: body.fid } : {}), ...metaCapi.checkoutMetadata(body.meta, req) };
    const embedded = ['embedded', 'embedded_page'].includes(body.embedded) ? body.embedded : false;
    const r = await intro.checkoutUrl(req.uid, plan, { extra, embedded });
    if (!r.url && !r.clientSecret) return res.status(410).json({ error: 'intro_off', message: 'Checkout is not available right now.' });
    res.json(embedded ? { clientSecret: r.clientSecret } : { url: r.url });
    if (body.meta?.eventId && r.cents) {
      auth().getUser(req.uid).then((fb) => metaCapi.sendInitiateCheckout({ meta: body.meta, req, uid: req.uid, email: fb?.email, eventId: body.meta.eventId, value: r.cents / 100, currency: r.currency, plan })).catch(() => {});
    }
  } catch (e) {
    console.error('[checkout/intro]', e.message);
    res.status(500).json({ error: 'checkout_failed', message: 'Checkout is not available right now.', detail: String(e.message || '').slice(0, 300) });
  }
});

router.post('/checkout/lifetime', express.json(), async (req, res) => {
  try {
    const body = req.body || {};
    const extra = { ...(/^[a-z0-9]{10,40}$/.test(String(body.fid || '')) ? { fid: body.fid } : {}), ...metaCapi.checkoutMetadata(body.meta, req) };
    const r = await lifetime.checkoutUrl(req.uid, { extra });
    if (!r.url) return res.status(410).json({ error: 'lifetime_off', message: 'Checkout is not available right now.' });
    res.json({ url: r.url });
    if (body.meta?.eventId && r.cents) {
      auth().getUser(req.uid).then((fb) => metaCapi.sendInitiateCheckout({ meta: body.meta, req, uid: req.uid, email: fb?.email, eventId: body.meta.eventId, value: r.cents / 100, currency: 'usd', plan: 'lifetime' })).catch(() => {});
    }
  } catch (e) {
    console.error('[checkout/lifetime]', e.message);
    res.status(500).json({ error: 'checkout_failed', message: 'Checkout is not available right now.' });
  }
});

router.post('/checkout', express.json(), async (req, res) => {
  try {
    const plan = (req.body || {}).plan === 'monthly' ? 'monthly' : 'yearly';
    const price = plan === 'monthly' ? keys.stripe.priceMonthly : keys.stripe.priceYearly;
    if (!price) return res.status(503).json({ error: 'plan_unavailable' });
    const ref = db().doc(`users/${req.uid}`);
    const user = (await ref.get()).data() || {};
    if (isEntitled(user)) return res.json({ url: `${keys.web.appUrl}/app` });

    let customer = user.stripe?.customerId;
    if (!customer) {
      const fb = await auth().getUser(req.uid).catch(() => null);
      const c = await stripe().customers.create({
        email: fb?.email || undefined,
        name: fb?.displayName || undefined,
        metadata: { uid: req.uid },
      });
      customer = c.id;
      await ref.set({ stripe: { customerId: customer } }, { merge: true });
    }
    const session = await stripe().checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: req.uid,
      line_items: [{ price, quantity: 1 }],
      subscription_data: { metadata: { uid: req.uid } },
      metadata: { uid: req.uid, plan, ...(/^[a-z0-9]{10,40}$/.test(String((req.body || {}).fid || '')) ? { fid: req.body.fid } : {}), ...metaCapi.checkoutMetadata((req.body || {}).meta, req) },
      allow_promotion_codes: true,
      success_url: `${keys.web.appUrl}/app/welcome?session={CHECKOUT_SESSION_ID}`,
      cancel_url: `${keys.web.appUrl}/app/join?canceled=1`,
    });
    res.json({ url: session.url });
    // Stesso event_id dell'InitiateCheckout del browser: Meta lo conta una volta.
    const meta = (req.body || {}).meta;
    if (meta?.eventId) {
      planPrice(plan).then(async (pp) => {
        const fb = await auth().getUser(req.uid).catch(() => null);
        metaCapi.sendInitiateCheckout({ meta, req, uid: req.uid, email: fb?.email, eventId: meta.eventId, value: pp?.amount || 0, currency: pp?.currency, plan });
      });
    }
  } catch (e) {
    console.error('[stripe] checkout:', e.message);
    res.status(e.status || 500).json({ error: 'checkout_failed' });
  }
});

/** CompleteRegistration dal server (stesso event_id del browser). Una volta per account. */
router.post('/meta/registration', express.json(), async (req, res) => {
  const { meta, eventId, url } = req.body || {};
  if (!meta || meta.consent !== true || typeof eventId !== 'string') return res.json({ sent: false });
  try {
    const ref = db().doc(`users/${req.uid}`);
    const first = await db().runTransaction(async (t) => {
      const u = (await t.get(ref)).data() || {};
      if (u.meta?.registrationSent) return false;
      t.set(ref, { meta: { registrationSent: Date.now() } }, { merge: true });
      return true;
    });
    if (!first) return res.json({ sent: false, already: true });
    const fb = await auth().getUser(req.uid).catch(() => null);
    const n = await metaCapi.sendRegistration({ meta, req, uid: req.uid, email: fb?.email, eventId, url });
    res.json({ sent: n > 0 });
  } catch (e) {
    console.error('[meta] registrazione:', e.message);
    res.json({ sent: false });
  }
});

router.post('/portal', async (req, res) => {
  try {
    const user = (await db().doc(`users/${req.uid}`).get()).data() || {};
    if (!user.stripe?.customerId) return res.status(404).json({ error: 'no_customer' });
    // change: alla scelta del piano · plan: dritto alla conferma di quel piano (es. 'year'). Vedi lib/portal.js.
    const live = user.stripe.subscriptionId && ['active', 'trialing', 'past_due'].includes(user.stripe.status);
    // cancel: dritto alla disdetta, con l'offerta per restare dove vale (lib/portal.js).
    if (req.body?.cancel) {
      const r = await portal.cancelUrl({ customer: user.stripe.customerId, subscription: live ? user.stripe.subscriptionId : null, returnUrl: `${keys.web.appUrl}/app/settings` });
      console.log(`[portal] disdetta aperta uid=${req.uid} offerta=${r.offer}`);
      return res.json({ url: r.url });
    }
    const url = await portal.sessionUrl({
      customer: user.stripe.customerId,
      subscription: live ? user.stripe.subscriptionId : null,
      returnUrl: `${keys.web.appUrl}/app/settings`,
      change: !!req.body?.change,
      plan: typeof req.body?.plan === 'string' ? req.body.plan : null,
    });
    res.json({ url });
  } catch (e) {
    console.error('[stripe] portal:', e.message);
    res.status(500).json({ error: 'portal_failed' });
  }
});

// ---------- Cancellazione account: prima si ferma l'abbonamento ----------
router.post('/account/delete', async (req, res, next) => {
  try {
    const user = (await db().doc(`users/${req.uid}`).get()).data() || {};
    const sub = user.stripe?.subscriptionId;
    if (sub && keys.stripe.secretKey && user.stripe?.status !== 'canceled') {
      await stripe().subscriptions.cancel(sub);
    }
  } catch (e) {
    console.error('[stripe] abbonamento non cancellato:', e.message);
    return res.status(500).json({ error: 'cancel_failed', message: 'Could not cancel your membership. Try again or contact support.' });
  }
  next();
});
router.use('/account', require('./account'));

/** Dopo il pagamento: se il webhook non è ancora arrivato, si legge da Stripe. */
router.post('/checkout/confirm', express.json(), async (req, res) => {
  try {
    const sessionId = String((req.body || {}).session || '');
    if (!sessionId) return res.status(400).json({ error: 'missing_session' });
    const s = await stripe().checkout.sessions.retrieve(sessionId, { expand: ['subscription'] });
    if (s.client_reference_id !== req.uid) return res.status(403).json({ error: 'not_yours' });
    if (s.subscription && typeof s.subscription === 'object') await writeSubscription(req.uid, s.subscription);
    if (lifetime.isLifetimeSession(s) && await lifetime.grant(s)) afterLifetime(s);
    if (trial.isTrialSession(s)) await trial.onStarted(s).catch((e) => console.warn('[trial] start:', e.message));
    const email = await saveCheckoutEmail(req.uid, s);
    const user = (await db().doc(`users/${req.uid}`).get()).data() || {};
    // Il valore serve all'evento Purchase del browser (stesso id della Conversions API).
    // Prova: oggi non si paga niente, quindi niente Purchase dal browser (arriva dal server al primo addebito).
    if (trial.isTrialSession(s)) return res.json({ entitled: isEntitled(user), trial: true, value: 0, currency: String(s.currency || 'usd').toUpperCase(), plan: 'yearly-trial', email });
    const { value, currency } = metaCapi.purchaseValue(s, await planPrice(s.metadata?.plan));
    res.json({ entitled: isEntitled(user), value, currency, plan: s.metadata?.plan || null, email });
  } catch (e) {
    console.error('[stripe] confirm:', e.message);
    res.status(500).json({ error: 'confirm_failed' });
  }
});

/** L'email scritta su Stripe al pagamento: per chi ha pagato senza account è l'unico modo di ritrovarlo. */
async function saveCheckoutEmail(uid, s) {
  const email = loginCode.norm(s.customer_details?.email || s.customer_email || '');
  if (!email) return null;
  await db().doc(`users/${uid}`).set({ stripe: { email } }, { merge: true }).catch((e) => console.warn('[stripe] email:', e.message));
  return email;
}

async function writeSubscription(uid, sub) {
  const item = sub.items?.data?.[0];
  await db().doc(`users/${uid}`).set({
    stripe: {
      customerId: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id,
      subscriptionId: sub.id,
      status: sub.status,
      priceId: item?.price?.id || null,
      interval: item?.price?.recurring?.interval || null,
      // Per la dashboard: quale piano è (week, month, quarter, week99…) e ogni quanti intervalli rinnova (3 = trimestrale).
      intervalCount: item?.price?.recurring?.interval_count || null,
      ...(sub.metadata?.plan ? { plan: String(sub.metadata.plan).slice(0, 20) } : {}),
      currentPeriodEnd: (item?.current_period_end || sub.current_period_end || 0) * 1000 || null,
      // Dal portale Stripe la disdetta arriva come data di fine (cancel_at), con cancel_at_period_end falso.
      cancelAtPeriodEnd: !!(sub.cancel_at_period_end || sub.cancel_at),
      cancelReason: sub.cancellation_details?.feedback || null,
      // Ha accettato l'offerta per restare (o ha un altro sconto): il prossimo addebito non è a prezzo pieno.
      discounted: (sub.discounts || []).length > 0 || !!sub.discount,
      trialEnd: sub.trial_end ? sub.trial_end * 1000 : null,
      updatedAt: Date.now(),
    },
  }, { merge: true });
}

/** payments/{id}: entrate di Cherry per la dashboard (primo pagamento, rinnovi, rimborsi). */
async function recordPayment(id, p, ref) {
  await db().doc(`payments/${id}`).set({ ...p, recordedAt: Date.now() }, { merge: true }).catch((e) => console.warn('[stripe] payments:', e.message));
  if (ref) fillNet(id, ref);
}

// Il netto: quello che Stripe accredita davvero, tolte le commissioni (come i proceeds di Superwall).
// Lo prende dalla balance transaction, che a volte arriva qualche minuto dopo il pagamento.
async function balanceOfCharge(chargeId) {
  const ch = await stripe().charges.retrieve(chargeId, { expand: ['balance_transaction'] });
  return ch.balance_transaction && typeof ch.balance_transaction === 'object' ? ch.balance_transaction : null;
}
async function chargeOfInvoice(invoiceId) {
  const list = await stripe().invoicePayments.list({ invoice: invoiceId, limit: 5 });
  const paid = list.data.find((x) => x.status === 'paid') || list.data[0];
  const pay = paid?.payment || {};
  if (pay.charge) return typeof pay.charge === 'string' ? pay.charge : pay.charge.id;
  if (pay.payment_intent) {
    const pi = await stripe().paymentIntents.retrieve(typeof pay.payment_intent === 'string' ? pay.payment_intent : pay.payment_intent.id);
    return typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id || null;
  }
  return null;
}
async function netOf(ref) {
  if (ref.refundOfCharge) {
    const refunds = await stripe().refunds.list({ charge: ref.refundOfCharge, limit: 20, expand: ['data.balance_transaction'] });
    const bts = refunds.data.map((r) => r.balance_transaction).filter((b) => b && typeof b === 'object');
    if (!bts.length) return null;
    return { net: bts.reduce((s, b) => s + b.net, 0) / 100, fee: bts.reduce((s, b) => s + b.fee, 0) / 100, netCurrency: bts[0].currency };
  }
  let chargeId = ref.chargeId || null;
  if (!chargeId && ref.sessionId) {
    const s = await stripe().checkout.sessions.retrieve(ref.sessionId);
    if (s.invoice) chargeId = await chargeOfInvoice(typeof s.invoice === 'string' ? s.invoice : s.invoice.id);
    else if (s.payment_intent) {
      const pi = await stripe().paymentIntents.retrieve(typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent.id);
      chargeId = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id || null;
    }
  }
  if (!chargeId && ref.invoiceId) chargeId = await chargeOfInvoice(ref.invoiceId);
  if (!chargeId) return null;
  const bt = await balanceOfCharge(chargeId);
  return bt ? { net: bt.net / 100, fee: bt.fee / 100, netCurrency: bt.currency } : null;
}
function fillNet(id, ref, tries = 0) {
  setTimeout(async () => {
    try {
      const n = await netOf(ref);
      if (n) return void (await db().doc(`payments/${id}`).set(n, { merge: true }));
    } catch (e) { console.warn('[stripe] netto', id, e.message); }
    if (tries < 6) fillNet(id, ref, tries + 1);
  }, tries === 0 ? 20000 : 120000 * tries);
}

// All'avvio: il netto anche per i pagamenti registrati prima (una volta sola, poi restano).
setTimeout(async () => {
  try {
    if (!keys.stripe?.secretKey) return;
    const snap = await db().collection('payments').get();
    let n = 0;
    for (const d of snap.docs) {
      const p = d.data();
      if (p.net !== undefined || !p.live) continue;
      const ref = p.kind === 'refund' ? { refundOfCharge: d.id.replace(/_refund$/, '') }
        : d.id.startsWith('cs_') ? { sessionId: d.id } : d.id.startsWith('in_') ? { invoiceId: d.id } : null;
      if (!ref) continue;
      const r = await netOf(ref).catch(() => null);
      if (r) { await d.ref.set(r, { merge: true }); n += 1; }
    }
    if (n) console.log(`[stripe] netto aggiunto a ${n} pagamenti`);
  } catch (e) { console.warn('[stripe] netto (avvio):', e.message); }
}, 15000);

/** Dopo il primo via libera di un acquisto lifetime (webhook o conferma): Meta, dashboard, percorso. */
function afterLifetime(s) {
  const uid = s.client_reference_id || s.metadata?.uid;
  metaCapi.sendPurchase(s, { uid, plan: 'lifetime', appUrl: keys.web.appUrl, subscribe: false }).catch(() => {});
  recordPayment(s.id, {
    uid, fid: s.metadata?.fid || null, plan: 'lifetime', kind: 'first',
    amount: (s.amount_total || 0) / 100, currency: s.currency, live: !!s.livemode, ts: (s.created || 0) * 1000 || Date.now(),
    source: s.metadata?.meta_fbc ? 'meta_click' : null,
  }, s.livemode ? { sessionId: s.id } : null).catch(() => {});
  if (s.metadata?.fid) journeyLog.markPaid(s.metadata.fid, { plan: 'lifetime', value: (s.amount_total || 0) / 100, currency: s.currency, uid, live: !!s.livemode });
}

// ---------- Webhook Stripe (montato fuori da questo router, senza token) ----------
async function stripeWebhook(req, res) {
  let event;
  try {
    if (!keys.stripe.webhookSecret) return res.status(503).end();
    event = stripe().webhooks.constructEvent(req.rawBody, req.get('stripe-signature'), keys.stripe.webhookSecret);
  } catch (e) {
    console.warn('[stripe] webhook rifiutato:', e.message);
    return res.status(400).send('bad signature');
  }
  try {
    const obj = event.data.object;
    if (event.type.startsWith('customer.subscription.')) {
      const uid = obj.metadata?.uid;
      // Cambio piano dal portale: il piano nuovo sta sul Price (metadata.plan). Lo si scrive anche sulla subscription,
      // così rinnovi, dashboard e app vedono "year" e non più "week".
      const switched = portal.planOfPrice(obj.items?.data?.[0]?.price);
      if (switched && obj.metadata?.plan !== switched && obj.status !== 'canceled') {
        await stripe().subscriptions.update(obj.id, { metadata: { plan: switched, switchedFrom: obj.metadata?.plan || '', switchedAt: String(Date.now()) } })
          .then(() => { obj.metadata = { ...obj.metadata, plan: switched }; })
          .catch((e) => console.warn('[portal] piano sulla subscription:', e.message));
      }
      if (uid) await writeSubscription(uid, obj);
      // Da "trialing" ad "active": il primo addebito vero dopo la prova (Purchase a Meta, pagamento in dashboard).
      if (event.type === 'customer.subscription.updated') {
        const paid = await trial.onUpdated(event).catch((e) => { console.warn('[trial] conversione:', e.message); return null; });
        if (paid) {
          await recordPayment(paid.id, { uid: paid.uid, fid: paid.fid, plan: trial.PLAN, kind: 'first', amount: paid.amount, currency: paid.currency, live: paid.live, ts: paid.ts, source: paid.source },
            paid.live && paid.invoiceId ? { invoiceId: paid.invoiceId } : null);
        }
      }
    } else if (event.type === 'checkout.session.completed' && obj.subscription && obj.client_reference_id && trial.isTrialSession(obj)) {
      // Prova iniziata: oggi $0. Niente Purchase e niente pagamento: arrivano al primo addebito.
      const sub = await stripe().subscriptions.retrieve(obj.subscription);
      await writeSubscription(obj.client_reference_id, sub);
      await saveCheckoutEmail(obj.client_reference_id, obj);
      await trial.onStarted(obj);
    } else if (event.type === 'checkout.session.completed' && obj.subscription && obj.client_reference_id) {
      const sub = await stripe().subscriptions.retrieve(obj.subscription);
      await writeSubscription(obj.client_reference_id, sub);
      await saveCheckoutEmail(obj.client_reference_id, obj);
      planPrice(obj.metadata?.plan).then((pp) => metaCapi.sendPurchase(obj, { uid: obj.client_reference_id, plan: obj.metadata?.plan, appUrl: keys.web.appUrl, planPrice: pp }));
      // Per la dashboard: il primo pagamento e il percorso che l'ha portato.
      await recordPayment(obj.id, {
        uid: obj.client_reference_id, fid: obj.metadata?.fid || null, plan: obj.metadata?.plan || null, kind: 'first',
        amount: (obj.amount_total || 0) / 100, currency: obj.currency, live: !!obj.livemode, ts: (obj.created || 0) * 1000 || Date.now(),
        source: obj.metadata?.meta_fbc ? 'meta_click' : null,
      }, obj.livemode ? { sessionId: obj.id } : null);
      if (obj.metadata?.fid) journeyLog.markPaid(obj.metadata.fid, { plan: obj.metadata?.plan, value: (obj.amount_total || 0) / 100, currency: obj.currency, uid: obj.client_reference_id, live: !!obj.livemode, offer: obj.metadata?.offer, offerFrom: obj.metadata?.offerFrom });
    } else if ((event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') && lifetime.isLifetimeSession(obj)) {
      // Lifetime: un pagamento solo. grant() conta il posto una volta sola anche se arriva prima la conferma.
      await saveCheckoutEmail(obj.client_reference_id, obj);
      if (await lifetime.grant(obj)) afterLifetime(obj);
    } else if (event.type === 'invoice.paid' && obj.billing_reason === 'subscription_cycle') {
      // I rinnovi, e il primo addebito dopo la prova (invoice.paid aggiunto al webhook il 2 dic 2026).
      const md = obj.subscription_details?.metadata || obj.parent?.subscription_details?.metadata || {};
      const uid = md.uid || null;
      let kind = 'renewal';
      // Il primo addebito dopo la prova di 3 giorni è una vendita nuova, non un rinnovo. Lo registra anche
      // trial.onUpdated con lo stesso id (la fattura): qui lo si segna uguale, così l'ordine non conta.
      if (md.plan === trial.PLAN && uid) {
        const prev = await db().collection('payments').where('uid', '==', uid).where('plan', '==', trial.PLAN).get().catch(() => null);
        if (!prev || !prev.docs.some((d) => d.id !== obj.id)) kind = 'first';
      }
      await recordPayment(obj.id, {
        uid, plan: md.plan ? String(md.plan).slice(0, 20) : null, kind, amount: (obj.amount_paid || 0) / 100, currency: obj.currency, live: !!obj.livemode, ts: (obj.created || 0) * 1000 || Date.now(),
        ...(kind === 'first' ? { fid: md.fid || null, source: md.meta_fbc ? 'meta_click' : null } : {}),
      }, obj.livemode ? { invoiceId: obj.id } : null);
    } else if (event.type === 'invoice.paid' && obj.billing_reason === 'subscription_update' && (obj.amount_paid || 0) > 0) {
      // Il cambio piano pagato subito (es. da settimanale ad annuale, meno i giorni non usati): soldi di un cliente
      // che c'era già, quindi in dashboard sta coi rinnovi, segnato come cambio.
      const md = obj.subscription_details?.metadata || obj.parent?.subscription_details?.metadata || {};
      const prices = await portal.switchPrices().catch(() => ({}));
      const ids = Object.fromEntries(Object.values(prices).map((v) => [v.id, v.metadata?.plan]));
      const line = (obj.lines?.data || []).find((l) => (l.amount || 0) > 0 && ids[l.price?.id || l.pricing?.price_details?.price]);
      const plan = line ? ids[line.price?.id || line.pricing?.price_details?.price] : (md.plan || null);
      await recordPayment(obj.id, {
        uid: md.uid || null, plan: plan ? String(plan).slice(0, 20) : null, kind: 'renewal', change: true, from: md.plan || null,
        amount: (obj.amount_paid || 0) / 100, currency: obj.currency, live: !!obj.livemode, ts: (obj.created || 0) * 1000 || Date.now(),
      }, obj.livemode ? { invoiceId: obj.id } : null);
    } else if (event.type === 'charge.refunded') {
      const pi = typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id;
      if (obj.refunded) lifetime.revokeByPaymentIntent(pi).catch((e) => console.warn('[lifetime] rimborso:', e.message));
      await recordPayment(`${obj.id}_refund`, { uid: obj.metadata?.uid || null, kind: 'refund', amount: -((obj.amount_refunded || 0) / 100), currency: obj.currency, live: !!obj.livemode, ts: Date.now() }, obj.livemode ? { refundOfCharge: obj.id } : null);
    }
    res.json({ received: true });
  } catch (e) {
    console.error('[stripe] webhook:', e.message);
    res.status(500).end();
  }
}

module.exports = { router, stripeWebhook };
