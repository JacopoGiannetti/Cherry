// Cherry vive fuori dall'App Store: l'installazione sulla Home è ciò che
// la fa sentire un'app (icona, schermo intero, niente barra di Safari).

export const SUPPORT_EMAIL = 'support@hellocherry.app';

let deferred: any = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
});

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

export function platform(): 'ios' | 'android' | 'desktop' {
  // Solo in sviluppo: ?os=ios mostra le schermate come su un iPhone (per controllare la guida dal computer).
  const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get('os') : null;
  if (forced === 'ios' || forced === 'android' || forced === 'desktop') return forced;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

/** Il Comando rapido "Add to Cherry" (Share sheet e doppio tocco sul retro): apre /app/add?u=<link>. */
export const SHORTCUT_URL = 'https://www.icloud.com/shortcuts/3e79b044e62e416eab51fce08b3ad945';

export const isIOSSafari = () => platform() === 'ios' && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);

/** Dentro il browser di Instagram, Facebook, TikTok…: da lì non si può aggiungere alla Home. */
export const isInAppBrowser = () => /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|Line\/|Snapchat|LinkedInApp/i.test(navigator.userAgent);

/** Lo stesso indirizzo, da aprire in Safari: lo schema x-safari-https esce dal browser delle app (iOS 17+). */
export const inSafari = (path = location.pathname + location.search) => `x-safari-https://${location.host}${path}`;

export const canPromptInstall = () => !!deferred;

export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const choice = await deferred.userChoice.catch(() => null);
  deferred = null;
  return choice?.outcome === 'accepted';
}
