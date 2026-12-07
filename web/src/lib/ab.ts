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

// ---------- Test A/B del paywall (dal 7 dic 2026, deciso da Jacopo) ----------
// a = il paywall di prima: mensile $13.99 (il settimanale c'è stato fino al 7 dic notte), annuale ($2.99 la prima settimana, poi $49.99; fino al
//     7 dic sera la prima settimana a $2.99 era del settimanale); X → $0.99 la prima settimana poi annuale $49.99;
//     pagamento chiuso → annuale $24.99.
// b = mensile $14.99 e annuale $59.99; X → $0.99 la prima settimana poi annuale $59.99; pagamento chiuso → annuale $39.99.
//     (I prezzi veri stanno in backend/lib/intro.js.)
// Chiunque arrivi al paywall viene assegnato una volta sola, a caso, e resta in quella metà in questo browser.
// La metà viaggia sul percorso (journeys/{fid}.pw), così la dashboard confronta incassi e conversioni.
export type PaywallHalf = 'a' | 'b';
const PW_KEY = 'cherry.ab.pw';
export function paywallHalf(): PaywallHalf {
  const q = new URLSearchParams(location.search);
  // Per provare: ?pw=a o ?pw=b, solo in sviluppo o con ?test.
  const forced = q.get('pw');
  if ((import.meta.env.DEV || q.has('test')) && (forced === 'a' || forced === 'b')) {
    try { localStorage.setItem(PW_KEY, forced); } catch { /* privato */ }
    return forced;
  }
  try {
    const v = localStorage.getItem(PW_KEY);
    if (v === 'a' || v === 'b') return v;
    const pick: PaywallHalf = Math.random() < 0.5 ? 'a' : 'b';
    localStorage.setItem(PW_KEY, pick);
    return pick;
  } catch {
    return 'a';
  }
}
