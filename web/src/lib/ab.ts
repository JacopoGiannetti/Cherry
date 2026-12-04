// Test A/B sulla destinazione degli annunci (dal 29 nov 2026, chiuso il 2 dic 2026 sera: ora tutti all'onboarding).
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
  // Dal 2 dic 2026 sera il test è finito (decisione di Jacopo): chi arriva da un annuncio va SEMPRE alla
  // prima slide dell'onboarding (v4), anche se prima era finito nella metà "landing".
  const fromAd = q.has('fbclid') || (q.get('utm_source') || '').toLowerCase() === 'meta';
  if (fromAd) {
    try { localStorage.setItem(KEY, 'onboarding'); } catch { /* privato: si va all'onboarding lo stesso */ }
    return 'onboarding';
  }
  // Chi apre il sito senza venire da un annuncio vede sempre il sito, anche se in passato è arrivato da un annuncio:
  // prima la metà salvata lo rimandava all'onboarding a ogni visita (corretto il 4 dic 2026). La metà salvata
  // resta solo come etichetta sul percorso (currentDest).
  return undefined;
}
