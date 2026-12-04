import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link, useLocation } from 'wouter';
import '../../styles/flow-v4.css';
import { Icon } from '../../components/Icon';
import { useSession } from '../../lib/store';
import { getPreview, saveProfile, sendRegistrationEvent, startPreview } from '../../lib/api';
import { metaForServer, once, track } from '../../lib/meta';
import { journey } from '../../lib/journey';
import { loadFunnel, saveFunnel, type Funnel } from '../../lib/funnel';
import { ensureGuest } from '../../lib/auth';
import { isPreview } from '../../lib/preview';
import { CookMode } from '../../components/CookMode';
import { PhoneDemo } from '../../components/PhoneDemo';
import { preload } from '../../lib/img';
import { fmtTime, guessItem, minutes, section } from '../../lib/kitchen';
import picks from '../../lib/onboarding-picks.json';
import type { Recipe } from '../../lib/types';

// Onboarding v4: in prova su /app/start-v4 dal 2 dic 2026, per tutti su /app/start dal 2 dic 2026 sera (decisione di Jacopo).
// Ogni passo va sul percorso (journeys/{fid}.steps, id qui sotto + 'cook' quando apre la modalità dinamica):
// se si aggiunge un passo, va aggiunto anche in Cherry backend/lib/journey.js e nella dashboard (Vego cherry/routes.js).
// Rifatto sul modello di ToneAdapt (Obsidian: "Case study ToneAdapt", "Design system ToneAdapt"):
// poche domande facili → il prodotto che lavora davanti a te → il risultato vero, gratis →
// SOLO DOPO il problema (il limite di quello che hai appena avuto) → la promessa → "tocca a te" → paywall.
// Bianco + ciliegia come colori principali; capitolo scuro solo per problema / differenza / promessa.
// In anteprima (chiave) il percorso è segnato come prova e non entra nei numeri (lib/journey.ts).
//
//  welcome   promessa + "Get started"
//  goal      cosa ti porta qui (un tocco)
//  platform  TikTok / Instagram (serve per la ricetta d'esempio giusta)
//  level     come cucini (un tocco)
//  start     stacco: "Start with a video."
//  pick      scegli una delle ricette di Jacopo (lib/onboarding-picks.json, 21) o incolla il tuo link
//  build     Cherry guarda il video (lavoro visibile)
//  result    GRATIS: la ricetta vera, come nell'app (foto, dosi, metodo per fasi del video) + la cook mode vera, tutto il video
//  problem   scuro · il loro video non è la tua cucina
//  different scuro · stessi passi, un altro orologio
//  promise   scuro · cuciniamo al tuo ritmo
//  turn      "Here's how YOU cook it." → paywall

const ALL = ['welcome', 'goal', 'platform', 'level', 'start', 'pick', 'build', 'result', 'problem', 'different', 'promise', 'turn'] as const;
type Step = typeof ALL[number];
const DARK: Step[] = ['problem', 'different', 'promise'];
const STORY: Step[] = ['problem', 'different', 'promise'];
const QUESTIONS: Step[] = ['goal', 'platform', 'level'];
const EASE = [0.2, 0.8, 0.2, 1] as const;
const buzz = (ms = 6) => navigator.vibrate?.(ms);

type Demo = { recipe: Recipe; url?: string };
// Le ricette del ricettario di Jacopo (esportate il 2 dic 2026 da users/{uid}/savedRecipes, 21 senza doppioni).
// Tutte le TikTok; delle Instagram solo quelle con la foto di ogni step.
const PICKS: Demo[] = (picks as unknown as Recipe[])
  .filter((r) => r.platform !== 'instagram' || ((r as any).stepFrames || []).some((f: any) => f.frames?.length))
  .map((r) => ({ recipe: r, url: r.sourceUrl || undefined }));

type Answers = { goal?: string; level?: string; usesOn?: Funnel['usesOn'] };

/** I font del modello ToneAdapt, caricati solo qui (il resto del sito resta com'è). */
function useV4Fonts() {
  useEffect(() => {
    const id = 'v4-fonts';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&display=swap';
    document.head.appendChild(l);
  }, []);
}

export function OnboardingV4() {
  useV4Fonts();
  const [, navigate] = useLocation();
  const { user, ready } = useSession();
  const preview = useMemo(() => isPreview(), []);
  const [name, setName] = useState<Step>(() => {
    const want = new URLSearchParams(location.search).get('step') as Step;
    return ALL.includes(want) ? want : 'welcome';
  });
  const [dir, setDir] = useState(1);
  const [a, setA] = useState<Answers>({});
  const [recipe, setRecipe] = useState<Recipe | undefined>(() => (new URLSearchParams(location.search).get('step') ? PICKS[0].recipe : undefined));
  const [job, setJob] = useState<{ url?: string; demo?: boolean }>({});
  const step = ALL.indexOf(name);
  // Chi è già abbonato (anche da ospite) va dritto nell'app, non rifà l'onboarding.
  const { entitled } = useSession();
  useEffect(() => { if (ready && entitled && !preview) navigate('/'); }, [ready, entitled]);
  const answersOf = () => ({ goal: a.goal, level: a.level, usesOn: a.usesOn, paste: recipe ? (job.demo ? 'demo' : 'own') : undefined, pick: job.demo && recipe?.id ? recipe.id : undefined });
  useEffect(() => { void journey('step', { id: name, answers: answersOf() }); }, [name]);
  const dark = DARK.includes(name);

  // Barra di stato e fondo della pagina dello stesso colore della schermata.
  useEffect(() => {
    const color = dark ? '#160C0E' : '#FFFFFF';
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = { meta: meta?.getAttribute('content') || '', body: document.body.style.background, html: document.documentElement.style.background };
    meta?.setAttribute('content', color);
    document.body.style.background = color;
    document.documentElement.style.background = color;
    return () => { meta?.setAttribute('content', before.meta); document.body.style.background = before.body; document.documentElement.style.background = before.html; };
  }, [dark]);

  const go = (to: Step) => { setDir(ALL.indexOf(to) >= step ? 1 : -1); setName(to); window.scrollTo(0, 0); };
  const next = () => go(ALL[Math.min(ALL.length - 1, step + 1)]);
  const back = () => {
    if (name === 'result' || name === 'build') return go('pick');
    go(ALL[Math.max(0, step - 1)]);
  };

  // Le risposte vanno nel funnel che legge il paywall (la ricetta torna lì).
  useEffect(() => {
    const f = loadFunnel();
    saveFunnel({ ...f, usesOn: a.usesOn, recipe, url: job.url, demo: job.demo });
  }, [a.usesOn, recipe, job.url, job.demo]);

  // Le copertine delle ricette da scegliere si scaricano subito, così la griglia è già piena quando ci arrivi.
  useEffect(() => { preload(PICKS.map((p) => p.recipe.imageUrl)); }, []);

  const [cooking, setCooking] = useState(false);
  // Come nell'app (dove la cook mode è una pagina sua, /cook/:id): aprirla cambia l'indirizzo.
  // Safari su iOS 26 ricolora la barra in basso quando l'indirizzo cambia; senza, resta del colore di prima.
  const openCook = () => {
    void journey('step', { id: 'cook', answers: answersOf() });
    history.pushState({ ...(history.state || {}), v4cook: 1 }, '', `${location.pathname}${location.search}${location.search ? '&' : '?'}cook=1`);
    setCooking(true);
  };
  const closeCook = (then?: Step) => {
    if ((history.state as any)?.v4cook) history.replaceState({ ...(history.state || {}), v4cook: 0 }, '', location.href.replace(/[?&]cook=1/, ''));
    setCooking(false);
    if (then) go(then);
  };
  // Indietro col telefono mentre si cucina: si chiude la cook mode e si torna alla ricetta.
  useEffect(() => {
    const onPop = () => setCooking(false);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // La modalità dinamica è scura: barra di stato e zona sotto Safari dello stesso colore (--ink).
  useEffect(() => {
    if (!cooking) return;
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = { meta: meta?.getAttribute('content') || '', body: document.body.style.background, html: document.documentElement.style.background };
    meta?.setAttribute('content', '#1B1313');
    document.body.style.background = '#1B1313';
    document.documentElement.style.background = '#1B1313';
    // Safari su iOS 26 ricalcola il colore della barra solo quando la pagina scorre: un pixel giù e su.
    const nudge = requestAnimationFrame(() => { const y = window.scrollY; window.scrollTo(0, y + 1); requestAnimationFrame(() => window.scrollTo(0, y)); });
    return () => {
      cancelAnimationFrame(nudge); meta?.setAttribute('content', before.meta); document.body.style.background = before.body; document.documentElement.style.background = before.html; };
  }, [cooking]);
  const [leaving, setLeaving] = useState(false);
  async function finish() {
    buzz(10);
    setLeaving(true);
    try {
      const u = user || (await ensureGuest());
      saveProfile({ completed: true, goals: a.goal, level: a.level, usesOn: a.usesOn }).catch(() => {});
      void journey('account', { answers: answersOf() });
      // Come la v3: la registrazione a Meta (Pixel + API Conversions), una volta sola per account, mai in anteprima.
      if (u && !preview) {
        void once(`reg-${u.uid}`, async () => {
          const id = `reg_${u.uid}`;
          const meta = await metaForServer(id);
          if (meta) void sendRegistrationEvent(meta, id);
          return track('CompleteRegistration', { status: true, content_name: 'Cherry account' }, id);
        });
      }
    } catch (e) { console.warn('[guest]', e); }
    navigate(preview ? '/join?preview' : '/join');
  }

  const qIndex = QUESTIONS.indexOf(name);
  const sIndex = STORY.indexOf(name);
  return (
    <div className={`v4 ${dark ? 'v4--dark' : ''} v4--${name} ${cooking ? 'v4--cooking' : ''}`}>
      <header className="v4-top">
        {name !== 'welcome' && name !== 'build' && (
          <button className="v4-back" onClick={back} aria-label="Back"><Icon name="back" size={18} stroke={2.4} /></button>
        )}
        {qIndex >= 0 && (
          <div className="v4-dashes" aria-label={`Question ${qIndex + 1} of 3`}>
            {QUESTIONS.map((q, i) => <i key={q} className={i <= qIndex ? 'on' : ''} style={{ flexGrow: i === qIndex ? 2.4 : 1 }} />)}
          </div>
        )}
        {sIndex >= 0 && (
          <div className="v4-dots">{STORY.map((s, i) => <i key={s} className={i === sIndex ? 'on' : ''} />)}</div>
        )}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main
          key={name}
          className="v4-body"
          initial={{ opacity: 0, x: dir * 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -24 }}
          transition={{ duration: STORY.includes(name) ? 0.45 : 0.24, ease: EASE }}
        >
          {name === 'welcome' && <Welcome onNext={next} />}
          {name === 'goal' && (
            <Question title="What brings you here?" value={a.goal} onPick={(v) => { setA({ ...a, goal: v }); setTimeout(next, 260); }}
              options={[
                { id: 'cook-saved', emoji: '📌', label: 'Actually cook what I save' },
                { id: 'cook-more', emoji: '🍳', label: 'Cook more at home' },
                { id: 'easier', emoji: '🛒', label: 'Easier grocery runs' },
                { id: 'else', emoji: '👋', label: 'Something else' },
              ]} />
          )}
          {name === 'platform' && (
            <Question title="Where do you save recipes?" value={a.usesOn} onPick={(v) => { setA({ ...a, usesOn: v as Funnel['usesOn'] }); setTimeout(next, 260); }}
              options={[
                { id: 'tiktok', emoji: <TikTokLogo />, label: 'Mostly TikTok' },
                { id: 'instagram', emoji: <InstagramLogo />, label: 'Mostly Instagram' },
                { id: 'both', emoji: <span className="v4-logos"><TikTokLogo size={22} /><InstagramLogo size={22} /></span>, label: 'Both, honestly' },
              ]} />
          )}
          {name === 'level' && (
            <Question title="How do you cook?" value={a.level} onPick={(v) => { setA({ ...a, level: v }); setTimeout(next, 260); }}
              options={[
                { id: 'beginner', emoji: '🥚', label: 'Total beginner', note: 'Toast counts, right?' },
                { id: 'basics', emoji: '🍝', label: 'I know the basics', note: 'Pasta, eggs, a stir-fry' },
                { id: 'confident', emoji: '🍳', label: 'Confident cook', note: 'I follow most recipes fine' },
                { id: 'chef', emoji: '👩‍🍳', label: 'Basically a chef', note: 'I just need the recipe' },
              ]} />
          )}
          {name === 'start' && <Start onNext={next} />}
          {name === 'pick' && (
            <Pick usesOn={a.usesOn} onDemo={(d) => { setRecipe(d.recipe); setJob({ url: d.url, demo: true }); go('build'); }}
              onOwn={(url) => { setRecipe(undefined); setJob({ url, demo: false }); go('build'); }} />
          )}
          {name === 'build' && (
            <Build job={job} recipe={recipe} onRecipe={setRecipe} onDone={() => go('result')} onFail={() => go('pick')} />
          )}
          {name === 'result' && recipe && !cooking && <Result recipe={recipe} onCook={openCook} />}
          {name === 'problem' && recipe && <Problem recipe={recipe} onNext={next} />}
          {name === 'different' && recipe && <Different recipe={recipe} onNext={next} />}
          {name === 'promise' && recipe && <PromiseStep recipe={recipe} onNext={next} />}
          {name === 'turn' && <Turn recipe={recipe} busy={leaving || !ready} onNext={finish} />}
        </motion.main>
      </AnimatePresence>

      {cooking && recipe && (
        <CookMode recipe={recipe} bare onClose={() => closeCook('problem')} onDone={() => closeCook('problem')} onUnlock={() => closeCook('problem')} />
      )}
    </div>
  );
}

// ---------- pezzi comuni ----------

function Cta({ children, onClick, disabled, sub }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; sub?: React.ReactNode }) {
  return (
    <div className="v4-cta">
      <button className="v4-btn" onClick={onClick} disabled={disabled}>{children}</button>
      {sub}
    </div>
  );
}

const Fade = ({ children, delay = 0, y = 10, className }: { children: React.ReactNode; delay?: number; y?: number; className?: string }) => (
  <motion.div className={className} initial={{ opacity: 0, y }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.5, ease: EASE }}>{children}</motion.div>
);

/** "Tocca ovunque per continuare", come nelle schermate di racconto di ToneAdapt. */
function TapAnywhere({ onNext, after = 1.6, children }: { onNext: () => void; after?: number; children: React.ReactNode }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { const t = setTimeout(() => setArmed(true), after * 1000); return () => clearTimeout(t); }, [after]);
  return (
    <div className="v4-tap" onClick={() => { if (armed) { buzz(); onNext(); } }} role="button" tabIndex={0} aria-label="Continue">
      {children}
      <motion.p className="v4-tap__hint" initial={{ opacity: 0 }} animate={{ opacity: armed ? 1 : 0 }}>Tap anywhere to continue</motion.p>
    </div>
  );
}

const handle = (r: Recipe) => (r.creator?.handle ? `@${r.creator.handle.replace(/^@/, '')}` : r.platform === 'instagram' ? 'the creator' : 'the creator');
const videoSeconds = (r: Recipe) => {
  const segs = (r as any).segments as { start: number; end: number }[] | undefined;
  return segs?.length ? Math.max(...segs.map((s) => s.end)) : 45;
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// ---------- benvenuto ----------
// Il telefono con l'app vera che gira (come la v3), poi "Try it free".
function Welcome({ onNext }: { onNext: () => void }) {
  return (
    <div className="v4-welcome">
      <Fade><div className="v4-brand"><img src="/assets/apple-touch-icon-v2.png" alt="" /><span>Cherry</span></div></Fade>
      <Fade delay={0.04}><h1 className="v4-h1">Cook every recipe you save</h1></Fade>
      <Fade delay={0.08}><p className="v4-lead">No more lost links or endless rewinding. Paste any TikTok or Instagram video and cook it step by step.</p></Fade>
      <motion.div className="v4-welcome__phone" initial={{ opacity: 0, y: 30, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
        <PhoneDemo />
      </motion.div>
      <Fade delay={0.3}><p className="v4-rating"><span className="v4-rating__top"><span className="v4-rating__stars" aria-label="4.7 out of 5">★★★★★</span> <b>4.7</b></span><br />Join our family of happy home chefs</p></Fade>
      <Cta onClick={() => { buzz(); onNext(); }}>Try it free</Cta>
      <p className="v4-signin">Already have an account? <Link href="/signin">Sign in</Link></p>
    </div>
  );
}

/** I loghi veri (forme semplificate di TikTok e Instagram), per le risposte sulla piattaforma. */
const TIKTOK_PATH = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
function TikTokLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-1 -1 26 26" aria-label="TikTok">
      <path d={TIKTOK_PATH} fill="#25F4EE" transform="translate(-0.9 -0.7)" />
      <path d={TIKTOK_PATH} fill="#FE2C55" transform="translate(0.9 0.7)" />
      <path d={TIKTOK_PATH} fill="#000" />
    </svg>
  );
}
function InstagramLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Instagram">
      <defs>
        <radialGradient id="v4-ig" cx="30%" cy="107%" r="150%">
          <stop offset="0" stopColor="#FDF497" /><stop offset=".05" stopColor="#FDF497" /><stop offset=".45" stopColor="#FD5949" /><stop offset=".6" stopColor="#D6249F" /><stop offset=".9" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="6.5" fill="url(#v4-ig)" />
      <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#fff" strokeWidth="1.9" />
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" strokeWidth="1.9" />
      <circle cx="16.4" cy="7.6" r="1.05" fill="#fff" />
    </svg>
  );
}

// ---------- domande ----------
function Question({ title, options, value, onPick }: { title: string; options: { id: string; label: string; emoji?: React.ReactNode; note?: string }[]; value?: string; onPick: (v: string) => void }) {
  return (
    <div className="v4-q">
      <h1 className="v4-h2">{title}</h1>
      <div className="v4-options" role="radiogroup">
        {options.map((o, i) => (
          <motion.button key={o.id} role="radio" aria-checked={value === o.id} className={`v4-option ${value === o.id ? 'on' : ''} ${o.note ? 'v4-option--note' : ''}`}
            onClick={() => { buzz(); onPick(o.id); }} whileTap={{ scale: 0.98 }}
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i, duration: 0.3, ease: EASE }}>
            {o.emoji && <span className="v4-option__emoji">{o.emoji}</span>}
            <span className="v4-option__text"><b>{o.label}</b>{o.note && <small>{o.note}</small>}</span>
          </motion.button>
        ))}
      </div>
    </div>
  );
}

// ---------- stacco ----------
function Start({ onNext }: { onNext: () => void }) {
  return (
    <TapAnywhere onNext={onNext} after={1.1}>
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-eyebrow">Your first recipe</p></Fade>
        <Fade delay={0.12}><h1 className="v4-serif">Start with a video.</h1></Fade>
        <Fade delay={0.3}><p className="v4-serif-sub">Pick a recipe video you love. We'll watch it and turn it into something you can actually cook.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- scegli o incolla ----------
function Pick({ usesOn, onDemo, onOwn }: { usesOn?: Funnel['usesOn']; onDemo: (d: Demo) => void; onOwn: (url: string) => void }) {
  // Prima quelle della piattaforma che usa.
  const list = useMemo(() => (usesOn === 'tiktok' || usesOn === 'instagram'
    ? [...PICKS.filter((p) => p.recipe.platform === usesOn), ...PICKS.filter((p) => p.recipe.platform !== usesOn)]
    : PICKS), [usesOn]);
  const [chosen, setChosen] = useState<number | 'own' | null>(null);
  const [url, setUrl] = useState('');
  const valid = /^https?:\/\/\S*(tiktok\.com|instagram\.com)\S*/i.test(url.trim());
  const fromClipboard = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { setUrl(t); setChosen('own'); } } catch { /* a mano */ } };
  const ready = chosen === 'own' ? valid : chosen !== null;
  return (
    <div className="v4-pick">
      <h1 className="v4-h2">Pick a video</h1>
      <p className="v4-lead">Paste one you saved, or try one of ours.</p>
      <div className={`v4-search ${chosen === 'own' ? 'on' : ''}`}>
        <Icon name="link" size={17} />
        <input inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="TikTok or Instagram link" value={url}
          onFocus={() => setChosen('own')} onChange={(e) => { setUrl(e.target.value); setChosen('own'); }} aria-label="Video link" />
        {!url && <button className="v4-search__paste" onClick={fromClipboard}>Paste</button>}
      </div>
      <p className="v4-label"><span>🔥</span> Popular</p>
      <div className="v4-covers">
        {list.map((d, i) => {
          const r = d.recipe;
          return (
            <motion.button key={r.id || i} className={`v4-cover ${chosen === i ? 'on' : ''}`} onClick={() => { buzz(); setChosen(i); }}
              initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04, duration: 0.35, ease: EASE }} whileTap={{ scale: 0.97 }}>
              {r.imageUrl && <img src={r.imageUrl} alt="" loading={i > 5 ? 'lazy' : undefined} />}
              <span className="v4-cover__badge">{r.platform === 'instagram' ? 'Instagram' : 'TikTok'}</span>
              <span className="v4-cover__copy"><b>{r.title}</b><small>{handle(r)}</small></span>
              {chosen === i && <span className="v4-cover__check"><Icon name="check" size={14} stroke={3.2} /></span>}
            </motion.button>
          );
        })}
      </div>
      <div className="v4-cta v4-cta--sticky">
        <button className="v4-btn" disabled={!ready} onClick={() => { buzz(10); if (chosen === 'own') onOwn(url.trim()); else if (chosen !== null) onDemo(list[chosen]); }}>
          {ready ? 'Watch this video' : 'Pick a video'}
        </button>
      </div>
    </div>
  );
}

// ---------- il lavoro che si vede ----------
const BUILD_MS = 6500;
const STAGES = [
  { label: 'Watching the video', line: 'Watching the whole video…' },
  { label: 'Reading the amounts', line: 'Writing out every amount…' },
  { label: 'Finding the steps', line: 'Splitting it into steps…' },
];
function Build({ job, recipe, onRecipe, onDone, onFail }: { job: { url?: string; demo?: boolean }; recipe?: Recipe; onRecipe: (r: Recipe) => void; onDone: () => void; onFail: () => void }) {
  const [p, setP] = useState(0); // 0..1 a tempo
  const [cap, setCap] = useState(job.demo ? 1 : 0.62);
  const [error, setError] = useState('');
  const alive = useRef(true);
  // In sviluppo (StrictMode) l'effetto parte, si smonta e riparte: va riacceso ogni volta.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => { setP((x) => Math.max(x, Math.min(cap, (t - start) / BUILD_MS))); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cap]);

  // Il proprio link: si legge davvero (stessa API dell'onboarding di oggi).
  useEffect(() => {
    if (job.demo || !job.url) return;
    (async () => {
      try {
        const { id } = await startPreview(job.url!);
        const started = Date.now();
        const poll = async (): Promise<void> => {
          if (!alive.current) return;
          const r = await getPreview(id);
          if (r.status === 'done' && r.recipe) { onRecipe(r.recipe); setCap(1); return; }
          if (r.status === 'error') throw new Error(r.error || "We couldn't read that video.");
          if (Date.now() - started > 120_000) throw new Error('This one is taking too long. Try another link, or one of ours.');
          if (r.stage === 'watching') setCap(0.8);
          setTimeout(() => { poll().catch((e) => alive.current && setError(e.message)); }, 1500);
        };
        await poll();
      } catch (e: any) { if (alive.current) setError(e?.message || "We couldn't read that video."); }
    })();
  }, []);

  useEffect(() => { if (p >= 1 && recipe) { const t = setTimeout(() => alive.current && onDone(), 450); return () => clearTimeout(t); } }, [p >= 1, !!recipe]);

  const at = Math.min(STAGES.length - 1, Math.floor(p * STAGES.length));
  const cover = recipe?.imageUrl || undefined;
  return (
    <div className="v4-build">
      <motion.div className="v4-build__cover" animate={{ boxShadow: ['0 20px 60px -16px rgba(232,51,74,.25)', '0 20px 70px -10px rgba(232,51,74,.45)', '0 20px 60px -16px rgba(232,51,74,.25)'] }} transition={{ repeat: Infinity, duration: 2.2 }}>
        {cover ? <img src={cover} alt="" /> : <Icon name="play" size={40} fill="currentColor" stroke={0} />}
      </motion.div>
      {recipe && <p className="v4-build__title"><b>{recipe.title}</b><small>by {handle(recipe)}</small></p>}
      {error ? (
        <>
          <p className="v4-err" role="alert">{error}</p>
          <Cta onClick={onFail}>Pick another video</Cta>
        </>
      ) : (
        <div className="v4-build__progress">
          <p className="v4-eyebrow">{STAGES[at].label}</p>
          <AnimatePresence mode="wait">
            <motion.p key={at} className="v4-build__line" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{STAGES[at].line}</motion.p>
          </AnimatePresence>
          <div className="v4-bar"><i style={{ width: `${Math.round(p * 100)}%` }} /></div>
        </div>
      )}
    </div>
  );
}

// ---------- GRATIS: la ricetta vera, come nell'app ----------
// Come RecipeScreen: foto, tre numeri, il creator col video originale, le dosi, il metodo diviso
// nelle fasi del video (titolo + momento), le foto degli step su Instagram. Più la cook mode vera su tutto il video.
function phasesOf(r: Recipe) {
  const n = r.steps.length;
  const video = (r.segments?.length || 0) >= 2;
  const seen = new Set<number>();
  const segs = video ? r.segments!.map((g) => {
    const steps = (g.steps || []).filter((i) => i >= 0 && i < n && !seen.has(i));
    steps.forEach((i) => seen.add(i));
    return { title: g.title || '', at: g.start as number | null, steps };
  }).filter((g) => g.steps.length) : [];
  const loose = r.steps.map((_, i) => i).filter((i) => !seen.has(i));
  if (!segs.length) return { video, phases: [{ title: '', at: null as number | null, steps: loose }] };
  return { video, phases: [...segs, ...(loose.length ? [{ title: '', at: null as number | null, steps: loose }] : [])].sort((a, b) => Math.min(...a.steps) - Math.min(...b.steps)) };
}

function Result({ recipe: r, onCook }: { recipe: Recipe; onCook: () => void }) {
  const { video, phases } = useMemo(() => phasesOf(r), [r]);
  const thumbs = useMemo(() => new Map<number, string>(((r as any).stepFrames || []).filter((f: any) => f.frames?.[0]).map((f: any) => [f.step, f.frames[0].url as string])), [r]);
  const facts: [string, string][] = [
    [minutes(r.cookMinutes) || '—', 'Time'],
    [String(r.ingredients.length), 'Ingredients'],
    [String(video ? r.segments!.length : r.steps.length), video ? 'Video steps' : 'Steps'],
  ];
  return (
    <div className="v4-real">
      <Fade><p className="v4-real__ready"><span><Icon name="check" size={12} stroke={3.4} /></span>Ready · from {handle(r)}'s video</p></Fade>
      <Fade delay={0.05} className="v4-real__hero">{r.imageUrl && <img src={r.imageUrl} alt="" />}</Fade>
      <Fade delay={0.1}>
        {r.cuisine && <p className="v4-eyebrow v4-real__kicker">{r.cuisine}</p>}
        <h1 className="v4-real__title">{r.title}</h1>
      </Fade>
      <Fade delay={0.15} className="v4-real__facts">
        {facts.map(([v, l]) => <div key={l}><small>{l}</small><b>{v}</b></div>)}
      </Fade>
      {r.creator && (
        <Fade delay={0.2} className="v4-real__credit">
          <span className="v4-real__pic">{r.creator.avatar ? <img src={r.creator.avatar} alt="" /> : r.creator.handle.slice(0, 1).toUpperCase()}</span>
          <span>@{r.creator.handle.replace(/^@/, '')}</span>
          {r.sourceUrl && <a href={r.sourceUrl} target="_blank" rel="noopener">Original video <Icon name="external" size={12} /></a>}
        </Fade>
      )}

      <h2 className="v4-real__sec">Ingredients <small>every amount</small></h2>
      <ul className="v4-card v4-ings">
        {r.ingredients.map((g, i) => (
          <li key={i}>
            <span className="v4-ings__emoji">{(g as any).emoji || guessItem(g.name).emoji || section(g.storeSection).emoji}</span>
            <span className="v4-ings__name">{g.name}</span>
            <b>{g.quantity || 'to taste'}</b>
          </li>
        ))}
      </ul>

      <h2 className="v4-real__sec">Method <small>{r.steps.length} steps{video ? ' · each one on video' : ''}</small></h2>
      {phases.map((ph, n) => (
        <section key={n} className="v4-phase">
          {ph.title && <h3><em>{ph.title}</em>{ph.at !== null && <span>{fmtTime(ph.at)}</span>}</h3>}
          <ol>
            {ph.steps.map((i) => (
              <li key={i}>
                <span className="v4-phase__n">{i + 1}</span>
                <p>{r.steps[i]}</p>
                {thumbs.get(i) && <img src={thumbs.get(i)} alt="" loading="lazy" />}
              </li>
            ))}
          </ol>
        </section>
      ))}

      <div className="v4-cta v4-cta--sticky">
        <button className="v4-btn" onClick={() => { buzz(10); onCook(); }}><Icon name="play" size={16} fill="currentColor" stroke={0} /> Start cooking</button>
      </div>
    </div>
  );
}

// ---------- SCURO 1: il problema ----------
function Problem({ recipe: r, onNext }: { recipe: Recipe; onNext: () => void }) {
  const secs = videoSeconds(r);
  const theirs = [
    { icon: 'play', text: `${r.steps.length} steps in a ${mmss(secs)} video, sped up` },
    { icon: 'sparkle', text: 'Amounts on screen for a second' },
    { icon: 'flag', text: 'Lost in your Saved folder' },
  ];
  const yours = [
    { icon: 'list', text: 'Every step written out and explained' },
    { icon: 'check', text: 'Every amount, before you start' },
    { icon: 'search', text: 'Easy to find again next week' },
  ];
  return (
    <TapAnywhere onNext={onNext} after={2.6}>
      <div className="v4-story">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">The problem</p></Fade>
        <Fade delay={0.1}><h1 className="v4-serif">Their video isn't your kitchen.</h1></Fade>
        <div className="v4-rig">
          <Fade delay={0.45}><p className="v4-rig__label v4-rig__label--theirs">Their video gives you</p></Fade>
          {theirs.map((t, i) => (
            <Fade key={t.text} delay={0.55 + 0.12 * i} y={6} className="v4-rig__row v4-rig__row--theirs"><span><Icon name={t.icon} size={16} /></span>{t.text}</Fade>
          ))}
          <Fade delay={1.0} y={0} className="v4-vs"><i /><b>VS</b><i /></Fade>
          <Fade delay={1.2}><p className="v4-rig__label v4-rig__label--yours">Your kitchen needs</p></Fade>
          {yours.map((t, i) => (
            <Fade key={t.text} delay={1.3 + 0.12 * i} y={6} className="v4-rig__row v4-rig__row--yours"><span><Icon name={t.icon} size={16} /></span>{t.text}</Fade>
          ))}
        </div>
        <Fade delay={1.9} className="v4-story__footwrap"><p className="v4-story__foot">A great video isn't a recipe you can cook from. Yet.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- SCURO 2: cosa cambia ----------
// Una tabella: per ogni cosa che serve in cucina, cosa dà il video e cosa ti serve.
function Different({ recipe: r, onNext }: { recipe: Recipe; onNext: () => void }) {
  const secs = videoSeconds(r);
  const rows: [string, string, string][] = [
    ['Steps', 'Shown fast', 'Written, explained'],
    ['Amounts', 'Flash on screen', 'Every one, listed'],
    ['Pace', `${Math.round(secs)} seconds`, `About ${r.cookMinutes || 20} min`],
    ['Each step', 'Gone in a blink', 'A photo to check'],
    ['Next week', 'Lost in Saved', 'In a category'],
  ];
  return (
    <TapAnywhere onNext={onNext} after={2.2}>
      <div className="v4-story">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">What's different</p></Fade>
        <Fade delay={0.1} className="v4-glass v4-table">
          <div className="v4-table__head"><span /><b className="v4-legend--theirs">Their video</b><b className="v4-legend--yours">You need</b></div>
          {rows.map(([what, a, b], i) => (
            <motion.div key={what} className="v4-table__row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 + i * 0.16 }}>
              <span>{what}</span><em>{a}</em><strong>{b}</strong>
            </motion.div>
          ))}
        </Fade>
        <Fade delay={1.9} className="v4-story__footwrap"><p className="v4-story__foot">Same recipe. Different needs.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- SCURO 3: la promessa ----------
// Tutto quello che Cherry fa, non solo il loop.
function PromiseStep({ recipe: r, onNext }: { recipe: Recipe; onNext: () => void }) {
  const items = [
    { icon: 'list', title: 'Clear steps, explained', note: `${r.steps.length} steps, in plain words` },
    { icon: 'check', title: 'Every amount', note: `${r.ingredients.length} ingredients, ready before you start` },
    { icon: 'image', title: 'A photo for every step', note: 'See what it should look like' },
    { icon: 'refresh', title: 'Each step loops on the video', note: 'It waits until you tap next' },
    { icon: 'book', title: 'Saved in categories', note: 'Find it again in a second' },
  ];
  return (
    <TapAnywhere onNext={onNext} after={2.4}>
      <div className="v4-story v4-story--promise">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">The promise</p></Fade>
        <Fade delay={0.1}><h1 className="v4-serif">We make it <span className="v4-magic">cookable.</span></h1></Fade>
        <Fade delay={0.45} className="v4-glass v4-paced">
          {items.map((it, i) => (
            <motion.div key={it.title} className="v4-promise__row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 + i * 0.16 }}>
              <span className="v4-promise__icon"><Icon name={it.icon} size={15} /></span>
              <span><b>{it.title}</b><small>{it.note}</small></span>
            </motion.div>
          ))}
        </Fade>
        <Fade delay={1.9} className="v4-story__footwrap"><p className="v4-story__foot">The creator's recipe, made for your kitchen.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- tocca a te ----------
function Turn({ recipe, busy, onNext }: { recipe?: Recipe; busy: boolean; onNext: () => void }) {
  return (
    <div className="v4-turn">
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-turn__kicker">Now… your turn.</p></Fade>
        <Fade delay={0.15}><h1 className="v4-serif v4-turn__title">Here's how <span className="v4-magic v4-turn__you">YOU</span> cook it.</h1></Fade>
        {recipe && <Fade delay={0.4}><p className="v4-chip v4-turn__chip"><img src={recipe.imageUrl || undefined} alt="" />{recipe.title}</p></Fade>}
      </div>
      <Cta onClick={onNext} disabled={busy}>{busy ? 'One moment…' : 'Cook it at my pace'}</Cta>
    </div>
  );
}

/** Solo TikTok: un telefono che si gira, "Turn your phone". Sparisce appena il telefono è in orizzontale
 *  (la cook mode lì mette il video a sinistra e i passi a destra) o con "Keep it upright". */
function RotateHint() {
  const [landscape, setLandscape] = useState(() => window.matchMedia('(orientation: landscape)').matches);
  const [skip, setSkip] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape)');
    const on = () => setLandscape(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return (
    <AnimatePresence>
      {!landscape && !skip && (
        <motion.div className="v4-rotate" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={() => setSkip(true)}>
          <motion.div className="v4-rotate__phone" animate={{ rotate: [0, 0, 90, 90, 0] }} transition={{ duration: 2.4, times: [0, 0.2, 0.5, 0.85, 1], repeat: Infinity, ease: EASE }}>
            <i />
          </motion.div>
          <p className="v4-rotate__title">Turn your phone</p>
          <p className="v4-rotate__sub">The video on one side, the steps on the other.</p>
          <button className="v4-rotate__skip" onClick={() => setSkip(true)}>Keep it upright</button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
