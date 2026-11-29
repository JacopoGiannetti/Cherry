// Test A/B sulla destinazione degli annunci (dal 29 nov 2026).
// Chi arriva da un annuncio Meta sulla landing viene assegnato, una volta sola e a caso, a metà:
//   landing     resta sulla landing (hellocherry.app)
//   onboarding  va subito alla prima schermata dell'onboarding (/app/start), senza vedere la landing
// La scelta resta in questo browser e viaggia con ogni passo del percorso (lib/journey.ts → journeys/{fid}.ab),
// così la dashboard confronta le due metà fino al pagamento.
// Chi non arriva da un annuncio (sito diretto, ricerca, organico) non entra nel test.

export type Dest = 'landing' | 'onboarding';
const KEY = 'cherry.ab.dest';

/** La metà di questo browser, se è già stato assegnato. */
export function currentDest(): Dest | undefined {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'landing' || v === 'onboarding' ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Assegna la metà a chi arriva da un annuncio (o la rilegge). Senza memoria del browser: niente test, resta sulla landing. */
export function assignDest(): Dest | undefined {
  const q = new URLSearchParams(location.search);
  // Per provare: ?ab=onboarding o ?ab=landing, solo in sviluppo o con ?test.
  const forced = q.get('ab');
  if ((import.meta.env.DEV || q.has('test')) && (forced === 'landing' || forced === 'onboarding')) {
    try { localStorage.setItem(KEY, forced); } catch { /* privato */ }
    return forced;
  }
  const cur = currentDest();
  if (cur) return cur;
  const fromAd = q.has('fbclid') || (q.get('utm_source') || '').toLowerCase() === 'meta';
  if (!fromAd) return undefined;
  const v: Dest = crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'landing' : 'onboarding';
  try { localStorage.setItem(KEY, v); } catch { return undefined; }
  return v;
}
