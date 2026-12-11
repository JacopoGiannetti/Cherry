// Import della web app: link TikTok/Instagram → ricetta divisa in passi
// sul video (la Dynamic view), salvata in users/{uid}/savedRecipes.
// Stessa pipeline dello Swap (RapidAPI, Gemini che guarda il video
// intero da Storage, pulizia degli spezzoni), con corsie per chi mangia
// di tutto: carne e pesce, latticini e uova hanno la loro.
const crypto = require('crypto');
const axios = require('axios');
const { db, FieldValue } = require('./firebase');
const { getCached, setCached } = require('./cache');
const { cleanSegments, withoutSegments } = require('./recipe-segments');
const { keepThumbnail } = require('./inbox-preview');
const { generateJSON, videoPart } = require('../services/gemini');
const { stageRemoteVideo } = require('../services/storage');
const { resolve, downloadVideo, detectPlatform, instagramShortcode } = require('../services/social-video');
const { buildExtractionPrompt, videoExtractionSchema } = require('../prompts/swap');
const { runWith, recordJob, recordJobError, newRun, finishRun } = require('./usage');
const { buildStepFrames, buildCover } = require('./step-frames');
const { findCreator } = require('./creator');

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const WEB_SECTIONS = [
  'produce', 'meat_seafood', 'dairy_eggs', 'bakery', 'grains_pasta',
  'canned_jarred', 'spices_condiments', 'frozen', 'snacks_drinks', 'other',
];

// Le cucine tra cui il modello sceglie: un elenco chiuso, così nel ricettario non nascono doppioni
// ("Japanese" e "Fusion Japanese"). Sono le cucine dell'atlante (lib/catalog/atlas.js) più la francese.
// "Other" vuol dire nessuna: la ricetta si salva senza cucina.
const CUISINES = ['Italian', 'Mexican', 'Japanese', 'Greek', 'Thai', 'Indian', 'American', 'Chinese', 'Middle Eastern', 'Korean', 'French'];

/** La cucina come si salva: una dell'elenco, oppure niente. Le ricette lette prima dell'elenco tengono la loro. */
function cuisineOf(value) {
  const c = typeof value === 'string' ? value.trim() : '';
  if (!c || c.toLowerCase() === 'other') return null;
  return CUISINES.find((k) => k.toLowerCase() === c.toLowerCase()) || c;
}

// I tag che il modello mette alla ricetta, da un elenco chiuso: sono i filtri del ricettario.
// Dieta, tipo di piatto, come si cucina. Tempo e numero di ingredienti li calcola l'app, non stanno qui.
const TAGS = ['vegan', 'vegetarian', 'gluten-free', 'dairy-free', 'breakfast', 'main', 'side', 'dessert', 'snack', 'drink', 'one-pan', 'no-cook', 'air-fryer'];

/** Solo i tag dell'elenco, senza doppioni. Una ricetta vegana è anche vegetariana. */
function tagsOf(value) {
  const set = new Set((Array.isArray(value) ? value : []).map((t) => String(t).trim().toLowerCase()).filter((t) => TAGS.includes(t)));
  if (set.has('vegan')) set.add('vegetarian');
  return TAGS.filter((t) => set.has(t));
}

/** Lo schema dello Swap con le corsie della web app. */
const webSchema = (() => {
  const s = JSON.parse(JSON.stringify(videoExtractionSchema));
  s.properties.recipe.properties.ingredients.items.properties.storeSection.enum = WEB_SECTIONS;
  s.properties.recipe.properties.cuisine = { type: 'STRING', enum: [...CUISINES, 'Other'], description: 'The closest cuisine from the list; "Other" only when none fits' };
  s.properties.recipe.properties.tags = { type: 'ARRAY', items: { type: 'STRING', enum: TAGS }, description: 'Every tag from the list that is clearly true for this recipe' };
  // La copertina: non il primo fotogramma del video, ma il momento in cui il piatto si vede meglio.
  s.properties.coverTimes = { type: 'ARRAY', items: { type: 'STRING' }, description: 'Up to 3 timestamps (MM:SS) of candidate frames for the recipe cover, best first' };
  return s;
})();

const PROFILE = { dietaryIdentity: 'omnivore', language: 'en', units: 'us', currency: 'USD' };
const LANGS = ['en', 'it', 'es', 'fr', 'de', 'pt'];

/** Lingua e misure scelte nell'account: il modello scrive la ricetta così. */
function profileFor(prefs = {}) {
  const language = LANGS.includes(prefs.language) ? prefs.language : 'en';
  const units = prefs.units === 'metric' || prefs.units === 'us' ? prefs.units : (language === 'en' ? 'us' : 'metric');
  return { ...PROFILE, language, units, currency: language === 'en' ? 'USD' : 'EUR' };
}

// Quando Instagram blocca il server (e neanche RapidAPI trova il reel): si riprova più tardi.
const IG_BUSY = 'Instagram is busy right now. Try again in a few minutes.';

function userError(code, message) {
  return Object.assign(new Error(message), { code, userMessage: message });
}

function normalizeUrl(url) {
  try {
    const u = new URL(url.trim());
    u.search = '';
    u.hash = '';
    return u.toString().toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/** Id stabile per link: lo stesso post incollato due volte è la stessa ricetta. */
function recipeIdFor(url) {
  return 'w' + crypto.createHash('sha256').update(normalizeUrl(url)).digest('hex').slice(0, 24);
}

function cacheKey(url, profile = PROFILE) {
  // In inglese con misure US la chiave resta quella di prima: la cache esistente vale ancora.
  const variant = profile.language === 'en' && profile.units === 'us' ? 'en' : `${profile.language}-${profile.units}`;
  return crypto.createHash('sha256').update(`web::${normalizeUrl(url)}::${variant}`).digest('hex');
}

// ---------- Il video da mostrare ----------

function tiktokId(link) {
  const s = String(link || '');
  const m = s.match(/\/(?:video|photo|v)\/(\d{8,})/) || s.match(/[?&]item_id=(\d{8,})/);
  return m ? m[1] : null;
}

async function findEmbed(url, platform) {
  if (platform === 'instagram') {
    // I link di condivisione (instagram.com/share/…) non hanno il codice del reel: lo trova
    // instagramShortcode (cache, rimando di Instagram, RapidAPI se Instagram ci blocca).
    const { code, blocked } = await instagramShortcode(url);
    if (blocked) throw userError('ig_busy', IG_BUSY);
    return code ? { type: 'instagram', shortcode: code } : null;
  }
  let id = tiktokId(url);
  if (!id) {
    // Link corti (vm.tiktok.com/…): si segue il rimando fino al link completo.
    const r = await axios.get(url, {
      maxRedirects: 5, timeout: 10000, headers: { 'User-Agent': UA }, validateStatus: () => true,
    }).catch(() => null);
    const final = r?.request?.res?.responseUrl || '';
    id = tiktokId(final) || tiktokId(decodeURIComponent(final));
  }
  return id ? { type: 'tiktok', postId: id } : null;
}

// ---------- Estrazione ----------

async function extract(url, profile = PROFILE) {
  const t0 = Date.now();
  const post = await resolve(url);
  const request = {
    prompt: buildExtractionPrompt({ sourceType: 'video', caption: post.caption, profile, segments: true })
      + `\nAlso return the cuisine: exactly one of ${CUISINES.join(', ')}. Pick the closest one (a fusion dish goes to its main cuisine); answer "Other" only when none fits.`
      + `\nAlso return tags: every one of ${TAGS.join(', ')} that is clearly true for this recipe as written.`
      + ' Diet tags only when every ingredient allows it (vegan: no meat, fish, dairy, eggs or honey; vegetarian: no meat or fish; gluten-free: no wheat, barley, rye or regular soy sauce; dairy-free: no milk, butter, cream, cheese or yogurt); when unsure, leave the tag out.'
      + ' Exactly one of breakfast, main, side, dessert, snack, drink. one-pan, no-cook and air-fryer only when the recipe is really made that way.'
      + '\nAlso return coverTimes: up to 3 timestamps (MM:SS), best first, of clearly different moments that could be the cover photo of this recipe.'
      + ' Each must show the finished dish (plated or in the pan, ready to eat) in close-up, sharp and well lit, filling the frame, so that anyone understands at a glance what the recipe is.'
      + ' Never a moment where a person or face is in frame, nor raw ingredients, on-screen titles or a transition.',
    schema: webSchema,
    temperature: 0.2,
    label: 'web-extract-video',
    thinkingLevel: 'LOW',
  };
  let extraction = null;
  for (const remote of post.videoUrls || []) {
    let staged;
    try {
      staged = await stageRemoteVideo(remote);
    } catch (e) {
      console.log(`[web] ${url}: video non caricato su Storage: ${e.message}`);
      continue;
    }
    try {
      extraction = await generateJSON({ ...request, parts: [{ fileData: { fileUri: staged.gsUri, mimeType: 'video/mp4' } }] });
      break;
    } catch (e) {
      console.log(`[web] ${url}: Gemini da Storage fallito: ${e.message}`);
    } finally {
      await staged.discard();
    }
  }
  if (!extraction) {
    const video = await downloadVideo(url);
    if (!video.hasPicture) throw userError('no_video', 'This post has no video we can turn into steps.');
    extraction = await generateJSON({ ...request, parts: [videoPart(video.buffer, video.mimeType)] });
  }
  if (!extraction.found || !extraction.recipe) {
    throw userError('no_recipe', "We couldn't find a recipe in that video.");
  }
  const recipe = withoutSegments(extraction.recipe);
  const segments = cleanSegments(extraction.recipe.segments, recipe);
  if (segments) recipe.segments = segments;
  const thumbnail = (await keepThumbnail(url, post.thumbnail)) || post.thumbnail || null;
  console.log(`[web] ${url}: ${recipe.steps?.length || 0} step, spezzoni ${segments?.length || 0},`
    + ` ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const creator = await findCreator(url, detectPlatform(url));
  return { recipe, thumbnail, caption: post.caption || null, creator, coverTimes: Array.isArray(extraction.coverTimes) ? extraction.coverTimes.slice(0, 3) : null };
}

/** Link → { embed, entry }: dalla cache se c'è, altrimenti Gemini guarda il video. */
async function readRecipe(url, onStage = () => {}, profile = PROFILE) {
  const platform = detectPlatform(url);
  const embed = await findEmbed(url, platform);
  if (!embed) throw userError('no_embed', "We couldn't find the video in that link.");
  await onStage('watching', embed);
  const key = cacheKey(url, profile);
  let entry = await getCached('sourceRecipes', key);
  if (!entry) {
    entry = await extract(url, profile);
    await setCached('sourceRecipes', key, entry);
  } else if (entry.creator === undefined) {
    // Ricette lette prima che si salvasse il creatore: si aggiunge ora (dati pubblici, gratis).
    entry.creator = await findCreator(url, platform);
    await setCached('sourceRecipes', key, entry);
  }
  return { embed, entry, platform };
}

/** I fotogrammi degli step, una volta per link e lingua: si salvano anche in cache. */
async function addStepFrames(url, entry, profile) {
  const post = await resolve(url);
  const videoUrl = (post.videoUrls || [])[0];
  if (!videoUrl) return null;
  const key = cacheKey(url, profile);
  const { frames, segments, cover } = await buildStepFrames({ videoUrl, recipe: entry.recipe, key: key.slice(0, 24), coverTimes: entry.coverDone ? null : entry.coverTimes });
  if (segments) entry.recipe = { ...entry.recipe, segments };
  if (cover) Object.assign(entry, { thumbnail: cover, coverDone: true });
  if (frames || segments || cover) await setCached('sourceRecipes', key, { ...entry, ...(frames ? { stepFrames: frames } : {}) });
  return { frames, segments, cover };
}

/** La copertina scelta da Gemini, per i video senza foto degli step (TikTok). Una volta per link. */
async function addCover(url, entry, profile) {
  const post = await resolve(url);
  const videoUrl = (post.videoUrls || [])[0];
  if (!videoUrl) return null;
  const key = cacheKey(url, profile);
  const cover = await buildCover({ videoUrl, coverTimes: entry.coverTimes, key: key.slice(0, 24) });
  if (cover) await setCached('sourceRecipes', key, Object.assign(entry, { thumbnail: cover, coverDone: true }));
  return cover;
}

/** La forma che la web app mostra e salva. */
function recipeDoc(entry) {
  const r = entry.recipe;
  return {
    title: r.title || 'Untitled recipe',
    cuisine: cuisineOf(r.cuisine),
    tags: tagsOf(r.tags),
    servings: r.servings || 2,
    cookMinutes: r.cookMinutes || 0,
    costUsd: (r.ingredients || []).reduce((sum, g) => sum + (g.costUsd || 0), 0),
    ingredients: r.ingredients || [],
    steps: r.steps || [],
    segments: r.segments || null,
    stepFrames: entry.stepFrames || null,
    creator: entry.creator || null,
    imageUrl: entry.thumbnail || null,
  };
}

/**
 * Il lavoro completo, scritto man mano sul documento della ricetta:
 * la pagina lo ascolta in tempo reale (status importing → ready/failed).
 */

// ---------- Coda degli import (7 dic 2026) ----------
// Ogni import tiene in memoria il video e fa girare ffmpeg: 150–300 MB a testa (grafico di Render).
// Senza limite, 2 import insieme bastavano a far cadere il server da 512 MB. Ora al massimo
// IMPORT_SLOTS import insieme sul server e PER_USER per persona; gli altri aspettano in fila
// (la ricetta mostra "In queue"). La fila vive in memoria: con un riavvio si perde (vedi sotto).
const IMPORT_SLOTS = Math.max(1, parseInt(process.env.IMPORT_SLOTS, 10) || 4);
const PER_USER = Math.max(1, parseInt(process.env.IMPORT_PER_USER, 10) || 2);
let running = 0;
const runningBy = new Map();
const waiting = [];
function pump() {
  for (let i = 0; i < waiting.length && running < IMPORT_SLOTS;) {
    const w = waiting[i];
    if ((runningBy.get(w.uid) || 0) >= PER_USER) { i += 1; continue; }
    waiting.splice(i, 1);
    running += 1;
    runningBy.set(w.uid, (runningBy.get(w.uid) || 0) + 1);
    Promise.resolve().then(w.task).then(w.resolve, w.reject).finally(() => {
      running -= 1;
      const n = (runningBy.get(w.uid) || 1) - 1;
      if (n) runningBy.set(w.uid, n); else runningBy.delete(w.uid);
      pump();
    });
  }
}
/** Mette in fila un lavoro pesante: parte subito se c'è posto, sennò quando si libera. */
function inQueue(uid, task, onWait) {
  return new Promise((resolve, reject) => {
    waiting.push({ uid, task, resolve, reject });
    pump();
    if (onWait && waiting.some((w) => w.task === task)) onWait();
  });
}
const queueState = () => ({ running, waiting: waiting.length, slots: IMPORT_SLOTS, perUser: PER_USER });

async function importInto(uid, url) {
  const platform = detectPlatform(url);
  const id = recipeIdFor(url);
  const ref = db().doc(`users/${uid}/savedRecipes/${id}`);

  const existing = await ref.get();
  if (existing.exists && existing.get('status') !== 'failed' && existing.get('status') !== 'importing') {
    return { id, existing: true };
  }
  // Lo stesso reel con un link diverso: Instagram crea un link /share/… nuovo a ogni condivisione,
  // e i link TikTok cambiano con i parametri. Si riconosce dal codice del video (embed) e si apre
  // la ricetta che c'è già invece di rileggerla.
  const embed = await findEmbed(url, platform).catch(() => null);
  const field = embed?.type === 'instagram' ? 'embed.shortcode' : embed?.type === 'tiktok' ? 'embed.postId' : null;
  const value = embed?.shortcode || embed?.postId || null;
  if (field && value) {
    const same = await db().collection(`users/${uid}/savedRecipes`).where(field, '==', value).limit(5).get().catch(() => null);
    const keep = same?.docs.find((d) => d.id !== id && d.get('status') !== 'failed');
    if (keep) return { id: keep.id, existing: true };
  }

  await ref.set({
    title: 'Reading the video…',
    status: 'importing',
    importStage: 'reading',
    sourceUrl: url,
    platform,
    ...(embed ? { embed } : {}),
    origin: 'imported',
    ingredients: [],
    steps: [],
    // Se la ricetta c'era già (fallita, o ripresa dopo un riavvio) resta al suo posto nel ricettario.
    createdAt: existing.exists && existing.get('createdAt') ? existing.get('createdAt') : FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: false });
  const flight = db().doc(`importsInFlight/${uid}_${id}`);
  await flight.set({ uid, recipeId: id, url, at: Date.now() }, { merge: true }).catch(() => {});

  // Dentro runWith: Gemini e RapidAPI scrivono il loro costo su questo account (feature web.import)
  // e su questa run (una riga in usageRuns, con il costo diviso tra ricetta, foto e video).
  const run = newRun({ uid, feature: 'web.import', platform, url, recipeId: id });
  let photos = 0;
  inQueue(uid, () => runWith(uid, 'web.import', async () => {
    await ref.update({ importStage: 'reading', updatedAt: FieldValue.serverTimestamp() }).catch(() => {});
    const user = await db().doc(`users/${uid}`).get();
    const profile = profileFor(user.get('recipePrefs') || {});
    const { entry } = await readRecipe(url, (stage, embed) =>
      ref.update({ embed, importStage: stage, updatedAt: FieldValue.serverTimestamp() }), profile);
    // Senza foto degli step in cache: si preparano dopo, e la pagina lo fa vedere.
    // Per Instagram prendono il posto del video; per TikTok si aggiungono al video in loop.
    const needsFrames = !entry.stepFrames;
    await ref.set({
      ...recipeDoc(entry),
      ...(needsFrames ? { stepFramesStatus: 'working', stepFramesSince: Date.now() } : {}),
      status: 'ready',
      importStage: 'done',
      caption: entry.caption ? entry.caption.slice(0, 2000) : null,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    recordJob(uid, 'web.import');
    // Le foto di ogni step, prese dal video.
    // Dopo il "ready": la ricetta si apre subito, le immagini arrivano in pochi secondi.
    if (needsFrames) {
      const { frames, segments, cover } = await addStepFrames(url, entry, profile)
        .catch((e) => { console.warn(`[frames] ${url}: ${e.message}`); return {}; });
      await ref.set({
        ...(cover ? { imageUrl: cover } : {}),
        ...(frames ? { stepFrames: frames } : {}),
        ...(segments ? { segments } : {}),
        stepFramesStatus: frames ? 'done' : 'none',
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      photos = (frames || []).reduce((n, f) => n + f.frames.length, 0);
    } else if (entry.coverTimes?.length && !entry.coverDone) {
      const cover = await addCover(url, entry, profile).catch((e) => { console.warn(`[cover] ${url}: ${e.message}`); return null; });
      if (cover) await ref.set({ imageUrl: cover, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    finishRun(run, { ok: true, photos, steps: (entry.recipe.steps || []).length });
  }, { run }), () => ref.update({ importStage: 'queued', updatedAt: FieldValue.serverTimestamp() }).catch(() => {})).catch(async (e) => {
    finishRun(run, { ok: false, error: e.code || 'error' });
    recordJobError(uid, 'web.import');
    console.error(`[web] import ${url}: ${e.message}`);
    await ref.set({
      status: 'failed',
      error: e.userMessage || 'Something went wrong reading that video. Try again.',
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }).catch(() => {});
  }).finally(() => flight.delete().catch(() => {}));

  return { id, existing: false };
}

/**
 * Rifà i fotogrammi di una ricetta Instagram già salvata (anche le vecchie,
 * di prima che esistessero). Scrive lo stato sul documento: la pagina mostra
 * il caricamento e poi le immagini. Se non riesce, restano quelle di prima.
 */
async function regenerateFrames(uid, id) {
  const ref = db().doc(`users/${uid}/savedRecipes/${id}`);
  const r = (await ref.get()).data();
  if (!r) throw userError('not_found', 'Recipe not found.');
  const platform = detectPlatform(r.sourceUrl || '');
  if (!r.sourceUrl || !platform) throw userError('not_instagram', 'Step photos need a recipe saved from a video.');
  if (r.stepFramesStatus === 'working' && Date.now() - (r.stepFramesSince || 0) < 6 * 60e3) return { started: false };
  await ref.set({ stepFramesStatus: 'working', stepFramesSince: Date.now() }, { merge: true });
  const run = newRun({ uid, feature: 'web.frames', platform, url: r.sourceUrl, recipeId: id });
  inQueue(uid, () => runWith(uid, 'web.frames', async () => {
    const post = await resolve(r.sourceUrl);
    const videoUrl = (post.videoUrls || [])[0];
    if (!videoUrl) throw new Error('nessun video dal link');
    return buildStepFrames({ videoUrl, recipe: r, key: `u${uid.slice(0, 10)}-${id}` });
  }, { run })).catch((e) => { console.warn(`[frames] rifai ${id}: ${e.message}`); return {}; })
    .then(({ frames, segments } = {}) => {
      finishRun(run, { ok: !!frames, photos: (frames || []).reduce((n, f) => n + f.frames.length, 0), steps: (r.steps || []).length });
      return ref.set({
        ...(frames ? { stepFrames: frames } : {}),
        // I tempi degli step erano sbagliati oltre il minuto: si salvano quelli corretti.
        ...(segments ? { segments } : {}),
        stepFramesStatus: frames ? 'done' : 'none',
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    })
    .catch(() => {});
  return { started: true };
}

// ---------- Ripartenza: gli import rimasti a metà ----------
// La fila vive in memoria: con un riavvio (deploy o crash) le ricette in fila o in lettura
// restavano per sempre su "In queue"/"Reading". Ogni import è segnato in importsInFlight finché
// non finisce; quando il server riparte li rimette in fila. Al massimo 2 volte: se un video
// fa cadere il server ogni volta, al terzo giro la ricetta diventa "failed" invece di ricominciare.
async function recoverImports() {
  const snap = await db().collection('importsInFlight').get();
  if (!snap.size) return;
  console.log(`[recover] ${snap.size} import rimasti a metà`);
  for (const doc of snap.docs) {
    const f = doc.data();
    const ref = db().doc(`users/${f.uid}/savedRecipes/${f.recipeId}`);
    const r = (await ref.get()).data();
    if (!r) { await doc.ref.delete(); continue; }
    if ((f.recoveries || 0) >= 2) {
      await ref.set({ status: r.status === 'ready' ? 'ready' : 'failed', ...(r.status === 'ready' ? { stepFramesStatus: 'none' } : { error: 'Something went wrong reading that video. Try again.' }), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      await doc.ref.delete();
      continue;
    }
    await doc.ref.set({ recoveries: (f.recoveries || 0) + 1 }, { merge: true });
    if (r.status === 'importing') {
      await importInto(f.uid, f.url).catch((e) => console.error('[recover]', e.message));
    } else if (r.status === 'ready' && r.stepFramesStatus === 'working') {
      // La ricetta era pronta, mancavano le foto degli step.
      await ref.set({ stepFramesSince: 0 }, { merge: true });
      await regenerateFrames(f.uid, f.recipeId).catch((e) => console.error('[recover]', e.message));
      await doc.ref.delete();
    } else {
      await doc.ref.delete();
    }
  }
}

module.exports = { recoverImports, inQueue, queueState,
  profileFor, importInto, readRecipe, recipeDoc, recipeIdFor, findEmbed, addStepFrames, regenerateFrames, WEB_SECTIONS };
