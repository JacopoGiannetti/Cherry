import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocation } from 'wouter';
import '../../styles/flow-v4.css';
import '../../styles/paste-v5.css';
import { Icon } from '../../components/Icon';
import { PhoneDemo } from '../../components/PhoneDemo';
import { getPreview, getTrial, sendRegistrationEvent, startPreview, startTrialCheckout, type TrialStatus } from '../../lib/api';
import { eventId, metaForServer, once, track } from '../../lib/meta';
import { journey, journeyId } from '../../lib/journey';
import { loadFunnel, saveFunnel } from '../../lib/funnel';
import { ensureGuest } from '../../lib/auth';
import { useSession } from '../../lib/store';
import { isPreview } from '../../lib/preview';
import type { Recipe } from '../../lib/types';

// Percorso v5 "alla Sherlock" (prova del 3 dic 2026, su /paste, non ancora collegato alle ad):
// la prima schermata è quella di oggi ma al posto del pulsante c'è il campo per il TUO link;
// poi l'animazione mentre l'import lavora davvero; poi la ricetta pronta ma sfocata con il paywall
// della prova sopra. Niente ricette d'esempio: la persona deve investire il suo tempo (Jacopo).
// Dopo il pagamento /app/welcome importa il link salvato nel funnel, come nel percorso v4.

const EASE = [0.2, 0.8, 0.2, 1] as const;
const usd = (cents: number) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;
const buzz = (ms = 6) => navigator.vibrate?.(ms);
const VALID = /^https?:\/\/\S*(tiktok\.com|instagram\.com)\S*/i;
const handle = (r: Recipe) => (r.creator?.handle ? `@${r.creator.handle.replace(/^@/, '')}` : r.platform === 'instagram' ? 'Instagram' : 'TikTok');

type Screen = 'paste' | 'build' | 'locked';

function useFonts() {
  useEffect(() => {
    const id = 'v4-fonts';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,700;1,8..60,600&display=swap';
    document.head.appendChild(l);
  }, []);
}

export function PasteV5() {
  useFonts();
  const [screen, setScreen] = useState<Screen>('paste');
  const [url, setUrl] = useState('');
  const [recipe, setRecipe] = useState<Recipe | undefined>();
  useEffect(() => { void journey('step', { id: `v5-${screen}`, v: 5 }); }, [screen]);
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const color = screen === 'locked' ? '#1B1313' : '#FFFFFF';
    const before = { meta: meta?.getAttribute('content') || '', body: document.body.style.background };
    meta?.setAttribute('content', color);
    document.body.style.background = color;
    return () => { meta?.setAttribute('content', before.meta); document.body.style.background = before.body; };
  }, [screen]);

  return (
    <div className={`v4 v5 v5--${screen}`}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.main key={screen} className="v4-body" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.3, ease: EASE }}>
          {screen === 'paste' && <Paste url={url} setUrl={setUrl} onGo={() => { saveFunnel({ ...loadFunnel(), url: url.trim(), demo: false, recipe: undefined }); setScreen('build'); }} />}
          {screen === 'build' && (
            <Build url={url.trim()} recipe={recipe}
              onRecipe={(r) => { setRecipe(r); saveFunnel({ ...loadFunnel(), url: url.trim(), demo: false, recipe: r }); }}
              onDone={() => setScreen('locked')} onFail={() => setScreen('paste')} />
          )}
          {screen === 'locked' && recipe && <Locked recipe={recipe} />}
        </motion.main>
      </AnimatePresence>
    </div>
  );
}

// ---------- 1. come il benvenuto di oggi, ma con il campo del link ----------
function Paste({ url, setUrl, onGo }: { url: string; setUrl: (v: string) => void; onGo: () => void }) {
  const valid = VALID.test(url.trim());
  const [tried, setTried] = useState(false);
  const fromClipboard = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) setUrl(t); } catch { /* a mano */ } };
  const go = () => { setTried(true); if (!valid) return; buzz(10); onGo(); };
  return (
    <div className="v4-welcome v5-paste">
      <div className="v4-brand"><img src="/assets/apple-touch-icon-v2.png" alt="" /><span>Cherry</span></div>
      <h1 className="v4-h1">Cook every recipe you save</h1>
      <p className="v4-lead">No more lost links or endless rewinding. Paste any TikTok or Instagram video and cook it step by step.</p>
      <motion.div className="v4-welcome__phone" initial={{ opacity: 0, y: 30, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
        <PhoneDemo />
      </motion.div>
      <p className="v4-rating"><span className="v4-rating__top"><span className="v4-rating__stars" aria-label="4.7 out of 5">★★★★★</span> <b>4.7</b></span><br />Join our family of happy home chefs</p>
      <div className="v5-paste__box">
        <div className={`v4-search ${url ? 'on' : ''}`}>
          <Icon name="link" size={17} />
          <input inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Paste a TikTok or Instagram link" value={url}
            onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} aria-label="Recipe video link" />
          {!url && <button className="v4-search__paste" onClick={fromClipboard}>Paste</button>}
        </div>
        {tried && url && !valid ? <p className="v4-err" role="alert">That's not a TikTok or Instagram link.</p>
          : <p className="v5-paste__hint">Open TikTok or Instagram → Share → Copy link</p>}
        <button className="v4-btn" onClick={go} disabled={!url}>Make my recipe</button>
      </div>
    </div>
  );
}

// ---------- 2. l'animazione, mentre l'import lavora davvero ----------
const MIN_MS = 7000;
function Build({ url, recipe, onRecipe, onDone, onFail }: { url: string; recipe?: Recipe; onRecipe: (r: Recipe) => void; onDone: () => void; onFail: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const t0 = performance.now(); let raf = 0;
    const tick = (t: number) => { setElapsed(t - t0); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    (async () => {
      try {
        const { id } = await startPreview(url);
        const started = Date.now();
        const poll = async (): Promise<void> => {
          if (!alive.current) return;
          const r = await getPreview(id);
          if (r.status === 'done' && r.recipe) { onRecipe(r.recipe); return; }
          if (r.status === 'error') throw new Error(r.error || "We couldn't read that video.");
          if (Date.now() - started > 120_000) throw new Error('This one is taking too long. Try another link.');
          setTimeout(() => { poll().catch((e) => alive.current && setError(e.message)); }, 1200);
        };
        await poll();
      } catch (e: any) { if (alive.current) setError(e?.message || "We couldn't read that video."); }
    })();
  }, []);

  const done = !!recipe && elapsed >= MIN_MS;
  useEffect(() => { if (done) { buzz(20); const t = setTimeout(() => alive.current && onDone(), 1100); return () => clearTimeout(t); } }, [done]);

  // Quattro passi che si spuntano: a tempo finché la ricetta non arriva, i numeri veri quando c'è.
  const timeAt = Math.min(3, Math.floor(elapsed / (MIN_MS / 4)));
  const at = recipe ? (done ? 4 : Math.max(timeAt, 2)) : Math.min(timeAt, 1);
  const steps = [
    { t: 'Watching the video', d: 'every second of it' },
    { t: 'Finding the ingredients', d: recipe ? `${recipe.ingredients.length} found` : 'with every amount' },
    { t: 'Writing the steps', d: recipe ? `${recipe.steps.length} steps` : 'in the right order' },
    { t: 'Matching each step to the video', d: 'so you never rewind' },
  ];
  const pct = recipe ? Math.min(100, 70 + (elapsed / MIN_MS) * 30) : Math.min(88, (1 - Math.exp(-elapsed / 9000)) * 100);
  const cover = recipe?.imageUrl;
  return (
    <div className="v5-build">
      <div className="v5-scan">
        <div className="v5-scan__frame">
          {cover ? <motion.img src={cover} alt="" initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6 }} />
            : <div className="v5-scan__wait"><Icon name="play" size={38} fill="currentColor" stroke={0} /></div>}
          {!done && !error && <i className="v5-scan__line" />}
          <span className="v5-scan__c v5-scan__c--tl" /><span className="v5-scan__c v5-scan__c--tr" /><span className="v5-scan__c v5-scan__c--bl" /><span className="v5-scan__c v5-scan__c--br" />
          {done && <motion.span className="v5-scan__ok" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 14 }}><Icon name="check" size={26} stroke={3.2} /></motion.span>}
        </div>
        {recipe && <motion.p className="v5-build__title" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}><b>{recipe.title}</b><small>from {handle(recipe)}'s video</small></motion.p>}
      </div>
      {error ? (
        <div className="v5-build__err">
          <p className="v4-err" role="alert">{error}</p>
          <button className="v4-btn" onClick={onFail}>Try another link</button>
        </div>
      ) : (
        <>
          <ul className="v5-checks">
            {steps.map((s, i) => (
              <li key={i} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}>
                <span className="v5-checks__dot">{i < at ? <Icon name="check" size={13} stroke={3.4} /> : i === at ? <i /> : null}</span>
                <span><b>{s.t}</b><small>{s.d}</small></span>
              </li>
            ))}
          </ul>
          <div className="v4-bar v5-bar"><i style={{ width: `${Math.round(pct)}%` }} /></div>
        </>
      )}
    </div>
  );
}

// ---------- 3. la ricetta pronta ma sfocata, con il paywall della prova ----------
function Locked({ recipe: r }: { recipe: Recipe }) {
  const [, navigate] = useLocation();
  const { user, entitled } = useSession();
  const preview = useMemo(() => isPreview(), []);
  const [trialSt, setTrialSt] = useState<TrialStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Arrivare qui è la "registrazione" (come la fine dell'onboarding v4): account ospite + Meta.
  useEffect(() => {
    (async () => {
      try {
        const u = user || (await ensureGuest());
        void journey('paywall', { v: 5 });
        if (u && !preview) {
          void once(`reg-${u.uid}`, async () => {
            const id = `reg_${u.uid}`;
            const meta = await metaForServer(id);
            if (meta) void sendRegistrationEvent(meta, id);
            return track('CompleteRegistration', { status: true, content_name: 'Cherry account' }, id);
          });
        }
        setTrialSt(await getTrial().catch(() => null));
      } catch { setTrialSt(null); }
    })();
  }, []);

  const trial = trialSt?.available && trialSt.cents ? { days: trialSt.days || 3, cents: trialSt.cents } : { days: 3, cents: 3900 };
  const start = async () => {
    if (entitled) { navigate('/'); return; }
    if (!trialSt?.available) { setError('The free trial is not available on this account.'); return; }
    setBusy(true); setError(null);
    try {
      const id = eventId('ic');
      void journey('checkout', { plan: 'yearly-trial', v: 5 });
      if (trialSt.cents) void track('InitiateCheckout', { value: trialSt.cents / 100, currency: (trialSt.currency || 'usd').toUpperCase(), content_name: 'Cherry yearly trial', num_items: 1 }, id);
      const { url } = await startTrialCheckout(await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) { setError(e.message || 'Checkout is not available right now.'); setBusy(false); }
  };

  const ings = r.ingredients;
  return (
    <div className="v5-lock">
      {r.imageUrl && <div className="v5-lock__bg" style={{ backgroundImage: `url(${r.imageUrl})` }} />}
      <motion.p className="v5-lock__badge" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}><i />Recipe ready</motion.p>
      <motion.div className="v5-lock__card" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1, duration: 0.5, ease: EASE }}>
        <div className="v5-lock__head">
          {r.imageUrl && <img src={r.imageUrl} alt="" />}
          <div><b>{r.title}</b><small>from {handle(r)} · {ings.length} ingredients · {r.steps.length} steps</small></div>
        </div>
        <div className="v5-lock__peek">
          <p className="v5-lock__sec">Ingredients</p>
          <ul>
            {ings.slice(0, 6).map((g, i) => <li key={i} className={i >= 2 ? 'is-blur' : ''}><span>{g.name}</span><b>{g.quantity || 'to taste'}</b></li>)}
          </ul>
          <p className="v5-lock__sec">Step 1</p>
          <p className="v5-lock__step">{r.steps[0]}</p>
          <div className="v5-lock__more is-blur">{r.steps.slice(1, 3).map((s, i) => <p key={i}><b>{i + 2}</b>{s}</p>)}</div>
          <span className="v5-lock__lock"><Icon name="lock" size={16} stroke={2.4} /> {r.steps.length - 1} more steps</span>
        </div>
      </motion.div>
      <motion.div className="v5-lock__pay" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.45, ease: EASE }}>
        <h1>Your recipe is ready.<br /><span>Cook every step.</span></h1>
        <p className="v5-lock__offer">Try Cherry free for {trial.days} days, then {usd(trial.cents)}/year.</p>
        <button className="v4-btn" onClick={start} disabled={busy || trialSt === undefined}>{busy ? 'Opening checkout…' : 'Start free trial'}</button>
        <p className="v5-lock__fine">$0 today · Cancel within {trial.days} days, pay nothing</p>
        {error && <p className="v4-err" role="alert">{error}</p>}
        <p className="v5-lock__links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
      </motion.div>
    </div>
  );
}
