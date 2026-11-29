import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConsentBanner } from '../components/ConsentBanner';
import { initMeta, keepClickId } from '../lib/meta';
import { journey } from '../lib/journey';
import { Landing } from './home';
import { assignDest } from '../lib/ab';

// Test A/B: metà di chi arriva da un annuncio va dritto all'onboarding, con lo stesso link (utm e fbclid restano).
if (assignDest() === 'onboarding') {
  location.replace(`/app/start${location.search}${location.hash}`);
} else {
  keepClickId();
  initMeta();
  void journey('landing', undefined, { once: true });
  createRoot(document.getElementById('root')!).render(<StrictMode><Landing /><ConsentBanner /></StrictMode>);
}
