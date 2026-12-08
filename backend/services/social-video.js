// Risoluzione e download dei video TikTok/Instagram per lo Swap engine.
// Provider: RapidAPI "Social Download All In One" (stesso di GutSense,
// account nuovo). Il video resta in memoria, mai su disco.
const axios = require('axios');
const { keys } = require('../config/keys');
const { recordRapid } = require('../lib/usage');

const RESOLVE_TIMEOUT_MS = 45000;
const DOWNLOAD_TIMEOUT_MS = 90000;
// Allineato al limite inline di Vertex: inutile scaricare un video
// che poi non entrerebbe nella richiesta di analisi.
const { MAX_INLINE_BYTES } = require('./gemini');
const MAX_VIDEO_BYTES = MAX_INLINE_BYTES;

class SocialVideoError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    this.userMessage = message;
    // Didascalia e copertina, quando il post si è letto ma il video no:
    // chi chiama può ancora provare a ricavarne la ricetta.
    this.caption = extra.caption || null;
    this.thumbnail = extra.thumbnail || null;
  }
}

function detectPlatform(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'instagram';
  return 'unknown';
}

function firstString(...values) {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

function pickBestMedia(data) {
  const caption = firstString(data.title, data.caption, data.description, data.text, data.meta?.title);
  const thumbnail = firstString(data.thumbnail, data.cover, data.thumb, data.picture, data.image, data.meta?.thumbnail);

  const candidates = [];
  const audioUrls = [];
  const seen = new Set();
  const add = (url, quality) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    candidates.push({ url, quality });
  };
  const collect = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const m of arr) {
      const url = firstString(m.url, m.link, m.src);
      if (!url) continue;
      // Instagram dà anche la traccia audio da sola, con un link .mp4.
      // Non è un video (niente immagini), ma resta il ripiego per leggere
      // la ricetta quando ogni versione video sfora il limite di Gemini.
      const kind = `${m.type || ''} ${m.quality || ''}`.toLowerCase();
      if (/audio/.test(kind)) {
        if (!seen.has(url)) { seen.add(url); audioUrls.push(url); }
        continue;
      }
      if (/image|photo/.test(kind)) continue;
      const isVideo = (m.type || m.videoAvailable || '').toString().toLowerCase().includes('video') || /\.mp4/i.test(url);
      if (isVideo) add(url, (m.quality || '').toString().toLowerCase());
    }
  };
  collect(data.medias);
  collect(data.links);
  collect(data.formats);
  // `url` a volte è il link del post stesso: una pagina, non un video.
  if (typeof data.url === 'string' && detectPlatform(data.url) === 'unknown') add(data.url, '');

  // Per leggere la ricetta basta la definizione normale, e l'HD di un
  // reel lungo sfora il limite inline di Gemini: prima la versione più
  // leggera, l'HD resta come seconda scelta. Senza watermark a parità.
  const score = (c) =>
    (c.quality.includes('hd') ? 0 : 2) +
    (c.quality.includes('no_watermark') || c.quality.includes('no-watermark') ? 1 : 0);
  candidates.sort((a, b) => score(b) - score(a));

  return { videoUrls: candidates.map((c) => c.url), audioUrls, caption, thumbnail };
}

// L'app chiede lo stesso link più volte nello stesso istante (anteprima,
// import in sottofondo, import all'apertura): Pro accetta 3 chiamate al
// secondo, e le altre tornavano 429. Una sola chiamata per link, la cui
// risposta vale qualche minuto (i link dei CDN durano ore).
const RESOLVE_TTL_MS = 5 * 60 * 1000;
const resolving = new Map();

function resolve(url) {
  const key = String(url || '').trim();
  const now = Date.now();
  for (const [k, v] of resolving) if (now - v.at > RESOLVE_TTL_MS) resolving.delete(k);
  const hit = resolving.get(key);
  if (hit) return hit.promise;
  const promise = resolveFresh(url);
  resolving.set(key, { at: now, promise });
  promise.catch(() => resolving.delete(key));
  return promise;
}

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

// ---------- Link di condivisione Instagram (instagram.com/share/…) ----------
// Non portano il codice del reel: bisogna chiedere a Instagram dove rimandano. Dal 7 dic 2026
// Instagram a volte rimanda il server di Render alla pagina di login (blocco per troppe
// richieste, `is_from_rle`), e l'import falliva con "no_embed". Quindi:
//  1. ogni link già risolto resta salvato (memoria + Firestore igShares/{id}): mai chiesto due volte;
//  2. se Instagram ci blocca, si prova con RapidAPI (il servizio che scarica già i video):
//     se nella sua risposta c'è il link /reel/<codice>/ si usa quello;
//  3. se niente funziona: { blocked: true }, e chi chiama dice all'utente che si riprova da soli.
const IG_CODE = /\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/;
const shareMemo = new Map();
const shareIdOf = (url) => (String(url || '').match(/\/share\/(?:reel\/|p\/)?([A-Za-z0-9_-]+)/i) || [])[1] || null;
let igDb = null;
function shares() {
  if (!igDb) { try { igDb = require('../lib/firebase').db(); } catch { igDb = false; } }
  return igDb ? igDb.collection('igShares') : null;
}


// ---------- Chiamate a RapidAPI: coda + nuovi tentativi (8 dic 2026) ----------
// Il servizio rifiuta (429) le richieste oltre il limite al secondo del piano. Prima bastava un import
// con anteprima e copertina nello stesso istante per mostrare "Too many imports" all'utente.
// Ora: 1. le chiamate partono al massimo MAX_PER_SEC al secondo, le altre aspettano il loro turno;
//      2. se arriva comunque un 429 si riprova da soli (fino a 4 volte, con attesa crescente);
//      3. l'errore arriva all'utente solo se il servizio rifiuta per più di ~6 secondi di fila.
const MAX_PER_SEC = Number(process.env.RAPIDAPI_MAX_PER_SEC) || 2;
const RETRIES_429 = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let starts = [];
async function slot() {
  for (;;) {
    const now = Date.now();
    starts = starts.filter((t) => now - t < 1000);
    if (starts.length < MAX_PER_SEC) { starts.push(now); return; }
    await sleep(1000 - (now - starts[0]) + 20);
  }
}
async function rapidPost(url) {
  let last;
  for (let i = 0; i <= RETRIES_429; i++) {
    await slot();
    try {
      const response = await axios.post(
        `https://${keys.rapidApi.socialHost}${keys.rapidApi.socialPath}`,
        { url },
        { headers: { 'x-rapidapi-key': keys.rapidApi.apiKey, 'x-rapidapi-host': keys.rapidApi.socialHost, 'content-type': 'application/json' }, timeout: RESOLVE_TIMEOUT_MS },
      );
      recordRapid(1);
      return response.data || {};
    } catch (e) {
      last = e;
      if (!e.response || e.response.status !== 429) throw e;
      // Il motivo scritto dal servizio: limite al secondo (passa da solo) o quota del mese finita (non passa).
      const why = typeof e.response.data === 'string' ? e.response.data : JSON.stringify(e.response.data || {});
      console.warn(`[social] RapidAPI 429 (tentativo ${i + 1}/${RETRIES_429 + 1}): ${why.slice(0, 200)}`);
      if (/quota|monthly|exceeded the (monthly|daily)/i.test(why)) break;
      if (i < RETRIES_429) await sleep(600 * (i + 1) + Math.floor(Math.random() * 300));
    }
  }
  throw last;
}

async function rapidRaw(url) {
  if (!keys.rapidApi.apiKey) return null;
  return rapidPost(url);
}

/** Link Instagram → { code } (codice del reel), { blocked: true } o { code: null }. */
async function instagramShortcode(url) {
  const direct = (String(url || '').match(IG_CODE) || [])[1];
  if (!/\/share\//i.test(url)) return { code: direct || null };
  const id = shareIdOf(url);
  if (id && shareMemo.has(id)) return { code: shareMemo.get(id) };
  const col = shares();
  if (id && col) {
    const hit = await col.doc(id).get().catch(() => null);
    if (hit && hit.exists && hit.get('code')) { shareMemo.set(id, hit.get('code')); return { code: hit.get('code') }; }
  }
  const save = (code, via) => {
    if (id) shareMemo.set(id, code);
    if (id && col) col.doc(id).set({ code, via, url, at: Date.now() }).catch(() => {});
    return { code };
  };
  const r = await axios.get(url, { maxRedirects: 5, timeout: 10000, headers: { 'User-Agent': UA }, validateStatus: () => true }).catch(() => null);
  const final = r?.request?.res?.responseUrl || '';
  const found = (final.match(IG_CODE) || decodeURIComponent(final).match(IG_CODE) || [])[1];
  if (found && !/\/accounts\/login/.test(final)) return save(found, 'instagram');
  const blocked = /\/accounts\/login/.test(final) || !r;
  console.log(`[social] instagram ${blocked ? 'ci blocca' : 'senza reel'}: ${url} → ${final || 'niente'}; provo RapidAPI`);
  try {
    const data = await rapidRaw(url);
    const text = JSON.stringify(data || {});
    const viaRapid = (text.match(/instagram\.com\\?\/(?:reel|reels|p|tv)\\?\/([A-Za-z0-9_-]{5,})/) || [])[1]
      || (typeof data?.shortcode === 'string' && data.shortcode) || (typeof data?.code === 'string' && /^[A-Za-z0-9_-]{8,}$/.test(data.code) && data.code) || null;
    console.log(`[social] RapidAPI per ${url}: ${viaRapid ? `reel ${viaRapid}` : 'nessun codice'} (chiavi: ${Object.keys(data || {}).join(',')}; url: ${String(data?.url || '').slice(0, 120)})`);
    if (viaRapid) return save(viaRapid, 'rapidapi');
  } catch (e) {
    console.log(`[social] RapidAPI per ${url} fallito: ${e.response?.status || e.message}`);
  }
  return blocked ? { blocked: true } : { code: null };
}

/** Link classico /reel/<codice>/ al posto di quello di condivisione (il servizio dei video non li capisce). */
async function canonicalInstagram(url) {
  if (detectPlatform(url) !== 'instagram' || !/\/share\//i.test(url)) return url;
  const { code } = await instagramShortcode(url);
  return code ? `https://www.instagram.com/reel/${code}/` : url;
}

async function resolveFresh(url) {
  if (!keys.rapidApi.apiKey) {
    throw new SocialVideoError('not_configured', 'Video import is not set up yet.');
  }
  url = await canonicalInstagram(url);
  try {
    const data = await rapidPost(url);
    const medias = [...(data.medias || []), ...(data.links || []), ...(data.formats || [])];
    console.log(`[social] ${url} → ${medias.length} media: ${medias
      .map((m) => `${m.type || '?'}/${m.quality || '?'}/${m.extension || '?'}`)
      .join(', ') || 'nessuno'}`);
    return pickBestMedia(data);
  } catch (e) {
    const status = e.response && e.response.status;
    if (status === 429) throw new SocialVideoError('provider_rate_limited', 'Too many imports right now. Try again in a minute.');
    throw new SocialVideoError('provider_error', 'Could not read that link. Make sure it is a public TikTok or Instagram post.');
  }
}

/**
 * Ritorna { buffer, mimeType, caption, thumbnail, platform, hasPicture, videoUrls }.
 * `hasPicture` false: è arrivata solo la traccia audio, buona per leggere
 * la ricetta ma non per la vista dinamica. `videoUrls`: i link del video
 * intero, anche quelli troppo pesanti da mandare dentro la richiesta.
 */
async function downloadVideo(url) {
  const platform = detectPlatform(url);
  if (platform === 'unknown') {
    throw new SocialVideoError('unsupported_platform', 'Only TikTok and Instagram links are supported for now.');
  }

  const { videoUrls, audioUrls, caption, thumbnail } = await resolve(url);
  if (!videoUrls.length && !audioUrls.length) {
    // Post di sole foto, o carosello: niente video, ma la didascalia c'è.
    throw new SocialVideoError('no_media', 'No video found at that link.', { caption, thumbnail });
  }

  // Si provano tutte le versioni: una può sforare il limite o avere il
  // link del CDN già scaduto, e la successiva andare benissimo.
  console.log(`[social] ${url}: ${videoUrls.length} versioni video, ${audioUrls.length} audio`);
  const reasons = [];
  const attempts = [
    ...videoUrls.map((u) => ({ u, kind: 'video', hasPicture: true })),
    ...audioUrls.map((u) => ({ u, kind: 'audio', hasPicture: false })),
  ];
  for (const [i, a] of attempts.entries()) {
    try {
      const file = await fetchVideo(a.u);
      console.log(`[social] tentativo ${i + 1}/${attempts.length} (${a.kind}): OK ${mb(file.buffer.length)} ${file.contentType}`);
      return { buffer: file.buffer, mimeType: file.mimeType, caption, thumbnail, platform, hasPicture: a.hasPicture, videoUrls };
    } catch (e) {
      console.log(`[social] tentativo ${i + 1}/${attempts.length} (${a.kind}): FALLITO ${e.message}`);
      reasons.push(e.message);
    }
  }
  console.warn(`[social] nessun video scaricabile per ${url}: ${reasons.join(' | ')}`);
  const tooLarge = reasons.every((r) => /maxContentLength|troppo grande/i.test(r));
  throw tooLarge
    ? new SocialVideoError('too_large', 'That video is too long for us to read. Try a shorter post.', { caption, thumbnail })
    : new SocialVideoError('download_failed', 'Could not download that video. Try again.', { caption, thumbnail });
}

async function fetchVideo(videoUrl) {
  // Il peso dichiarato, prima di scaricare: dice se il file sfora il
  // limite senza doverlo tirare giù.
  const head = await axios.head(videoUrl, {
    timeout: 15000,
    headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' },
  }).catch(() => null);
  const declared = parseInt(head?.headers?.['content-length'] || '0', 10);
  if (declared > MAX_VIDEO_BYTES) throw new Error(`troppo grande: ${mb(declared)} (limite ${mb(MAX_VIDEO_BYTES)})`);

  const response = await axios.get(videoUrl, {
    responseType: 'arraybuffer',
    timeout: DOWNLOAD_TIMEOUT_MS,
    maxContentLength: MAX_VIDEO_BYTES,
    maxBodyLength: MAX_VIDEO_BYTES,
    headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' },
  });
  const buffer = Buffer.from(response.data);
  if (!buffer.length) throw new Error('video vuoto');
  if (buffer.length > MAX_VIDEO_BYTES) throw new Error(`video troppo grande: ${buffer.length} byte`);

  const contentType = String(response.headers['content-type'] || 'video/mp4').split(';')[0];
  // Un CDN che risponde con una pagina d'errore non è un video.
  if (/^(text|application\/json)/.test(contentType)) throw new Error(`non è un video: ${contentType}`);
  const mimeType = contentType.startsWith('video/') ? contentType : 'video/mp4';
  return { buffer, mimeType, contentType };
}

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

module.exports = { downloadVideo, resolve, detectPlatform, instagramShortcode, SocialVideoError };
