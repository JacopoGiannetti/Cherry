import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Icon } from './Icon';
import { canPromptInstall, inSafari, isInAppBrowser, isStandalone, platform, promptInstall, SHORTCUT_URL } from '../lib/pwa';
import '../styles/setup.css';

/*
 * "Set up Cherry": come far diventare Cherry un'app sul telefono, un passo per schermata.
 * Ogni passo ha una registrazione vera dell'iPhone (public/assets/setup/<passo>.mp4, dal simulatore,
 * con un cerchio rosso su ogni tocco), una frase e un pulsante grande. Pensato per chi non ha mai
 * aggiunto un sito alla Home. Dove manca la registrazione, i passi sono scritti uno per riga.
 *
 * iPhone:
 *   safari    solo nel browser di Instagram/Facebook: da lì non si può aggiungere alla Home
 *   home      Cherry sulla Home, con la sua icona
 *   shortcut  il comando "Add to Cherry" (menu Condividi)
 *   backtap   doppio tocco sul retro = Add to Cherry
 * Android: solo l'installazione.
 */

type StepId = 'safari' | 'home' | 'shortcut' | 'backtap' | 'android';
/** I passi con la registrazione vera; gli altri hanno i tocchi scritti. */
const CLIPS: Partial<Record<StepId, true>> = { home: true, shortcut: true };
const TAPS: Partial<Record<StepId, string[]>> = {
  safari: ['Tap ⋯ at the top right', 'Tap “Open in external browser”', 'Sign in with the same account'],
  backtap: ['Open the Settings app', 'Tap Accessibility', 'Tap Touch', 'Scroll down, tap Back Tap', 'Tap Double Tap', 'Scroll to Shortcuts, pick “Add To Cherry”'],
};
const SAY: Partial<Record<StepId, string>> = {
  // Safari su iOS 26 cambia barra a seconda dell'impostazione (Compatta / In basso / In alto) e della
  // versione: il Condividi a volte è nella barra, a volte dietro ⋯. Il Condividi aperto dal sito
  // (navigator.share) non ha "Aggiungi alla Home" (provato sul simulatore, 2 dic 2026): serve quello di Safari.
  home: 'Tap Safari’s Share button (□↑). Don’t see it? Tap ⋯ first. Then View More, Add to Home Screen, Add.',
  shortcut: 'Tap Install below, then Add Shortcut.',
};
const TITLES: Record<StepId, string> = {
  safari: 'First, open Cherry in Safari',
  home: 'Put Cherry on your Home Screen',
  shortcut: 'Add the “Add to Cherry” button',
  backtap: 'Save recipes with a double tap',
  android: 'Put Cherry on your Home Screen',
};

function stepsFor(): StepId[] {
  const os = platform();
  if (os === 'android') return isStandalone() ? [] : ['android'];
  if (os !== 'ios') return [];
  const list: StepId[] = [];
  if (isInAppBrowser()) list.push('safari');
  if (!isStandalone()) list.push('home');
  list.push('shortcut', 'backtap');
  return list;
}

export function SetupGuide({ onDone }: { onDone: () => void }) {
  const steps = useMemo(stepsFor, []);
  const [i, setI] = useState(0);
  const next = () => (i + 1 < steps.length ? setI(i + 1) : onDone());

  if (!steps.length) {
    return (
      <div className="setup setup--end">
        <h1 className="display setup__title">You’re all set</h1>
        <p className="setup__line">On your computer Cherry works right here. To cook, open <b>hellocherry.app</b> on your phone.</p>
        <button className="btn btn--cherry btn--block" onClick={onDone}>Continue</button>
      </div>
    );
  }
  const id = steps[i];
  return (
    <div className="setup">
      <header className="setup__top">
        <div className="setup__dots" aria-label={`Step ${i + 1} of ${steps.length}`}>
          {steps.map((s, n) => <i key={s} className={n < i ? 'done' : n === i ? 'on' : ''} />)}
        </div>
        <button className="setup__skip" onClick={onDone}>Skip</button>
      </header>
      <AnimatePresence mode="wait">
        <motion.section key={id} className="setup__step" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.25 }}>
          <p className="setup__n">Step {i + 1} of {steps.length}</p>
          <h1 className="display setup__title">{TITLES[id]}</h1>
          {SAY[id] && <p className="setup__line">{SAY[id]}</p>}
          {CLIPS[id] && (
            <div className="setup__demo">
              <div className="setup__phone">
                <video key={id} src={`/assets/setup/${id}.mp4`} poster={`/assets/setup/${id}.jpg`} autoPlay muted loop playsInline disablePictureInPicture />
              </div>
            </div>
          )}
          {TAPS[id] && (
            <ol className="setup__taps">{TAPS[id]!.map((t, n) => <li key={t}><span>{n + 1}</span>{t}</li>)}</ol>
          )}
          <Actions id={id} onNext={next} last={i + 1 === steps.length} />
        </motion.section>
      </AnimatePresence>
    </div>
  );
}

function Actions({ id, onNext, last }: { id: StepId; onNext: () => void; last: boolean }) {
  const doneLabel = last ? 'Done' : 'Done, next step';
  if (id === 'safari') {
    return (
      <div className="setup__actions">
        <a className="btn btn--cherry btn--block" href={inSafari()}>Open in Safari <Icon name="external" size={18} /></a>
        <button className="flow__link" onClick={onNext}>I’m already in Safari</button>
      </div>
    );
  }
  if (id === 'home') {
    return (
      <div className="setup__actions">
        <button className="btn btn--cherry btn--block" onClick={onNext}>{doneLabel} <Icon name="next" stroke={2.6} /></button>
      </div>
    );
  }
  if (id === 'shortcut') {
    return (
      <div className="setup__actions">
        <a className="btn btn--cherry btn--block" href={SHORTCUT_URL} target="_blank" rel="noopener">Install <Icon name="external" size={18} /></a>
        <button className="flow__link" onClick={onNext}>I added it, next step</button>
      </div>
    );
  }
  if (id === 'backtap') {
    return (
      <div className="setup__actions">
        <button className="btn btn--cherry btn--block" onClick={onNext}>{doneLabel} <Icon name="check" stroke={2.6} /></button>
      </div>
    );
  }
  return (
    <div className="setup__actions">
      <p className="setup__line">Tap Install below. If nothing happens, open Chrome’s <b>⋮</b> menu and tap <b>Add to Home screen</b>.</p>
      {canPromptInstall() && <button className="btn btn--ink btn--block" onClick={async () => { if (await promptInstall()) onNext(); }}><Icon name="plus" stroke={2.6} /> Install Cherry</button>}
      <button className="btn btn--cherry btn--block" onClick={onNext}>{doneLabel}</button>
    </div>
  );
}
