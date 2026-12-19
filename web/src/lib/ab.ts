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
// Dal 7 dic notte (Jacopo) A e B si sono invertiti: la prova sta nel paywall con l'annuale più caro.
// a = mensile $14.99 · annuale $2.99 la prima settimana poi $59.99 · X → $0.99 poi annuale $59.99 · pagamento chiuso → annuale $39.99
// b = mensile $14.99 · annuale $49.99 subito · X → $0.99 poi annuale $49.99 · pagamento chiuso → annuale $24.99
// (I prezzi veri stanno in backend/lib/intro.js.)
// Chiunque arrivi al paywall viene assegnato una volta sola, a caso, e resta in quella metà in questo browser.
// La metà viaggia sul percorso (journeys/{fid}.pw), così la dashboard confronta incassi e conversioni.
export type PaywallHalf = 'a' | 'b' | 'c';
const PW_KEY = 'cherry.ab.pw';
// Dal 9 dic 2026 (Jacopo) nuovo test: B (quello di adesso) contro C, il paywall rifatto seguendo il reel
// "What would you rate your paywall out of 10?" (charles.unemployed): traguardo con data, risultati al posto delle
// funzioni, recensioni, confronto di costo, domande, pulsante rosso sempre in vista. C = mensile $14.99 · annuale
// $0.99 la prima settimana poi $49.99 (year49c).
// Acceso il 9 dic 2026 sera. Chi era già finito in B prima del test (o in A) resta in B; chi arriva al paywall la prima volta va a caso in B o in C.
// Spento il 19 dic 2026 (Jacopo: "leva la prova di 0.99, lascia 14.99 mese o 49.99 anno"): tutti sul paywall B.
const PW_TEST_C = false; // acceso il 9 dic 2026 (Jacopo: "Accendi il test")
export function paywallHalf(): PaywallHalf {
  const q = new URLSearchParams(location.search);
  // Per provare: ?pw=a, ?pw=b o ?pw=c, solo in sviluppo o con ?test.
  const forced = q.get('pw');
  if ((import.meta.env.DEV || q.has('test')) && (forced === 'a' || forced === 'b' || forced === 'c')) {
    try { localStorage.setItem(PW_KEY, forced); } catch { /* privato */ }
    return forced;
  }
  let saved: string | null = null;
  try { saved = localStorage.getItem(PW_KEY); } catch { /* privato */ }
  if (saved === 'c' && PW_TEST_C) return 'c';
  if (saved === 'a' || saved === 'b' || saved === 'c') { try { localStorage.setItem(PW_KEY, 'b'); } catch { /* privato */ } return 'b'; }
  const h: PaywallHalf = PW_TEST_C && Math.random() < 0.5 ? 'c' : 'b';
  try { localStorage.setItem(PW_KEY, h); } catch { /* privato: a ogni visita si ritira a sorte */ }
  return h;
}
