import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import '../../styles/flow-v4.css';
import '../../styles/flow-v5.css';
import '../../styles/phone.css';
import { Icon } from '../../components/Icon';
import { CookMode } from '../../components/CookMode';
import { Reviews } from '../../components/Reviews';
import { mergeIntoList, section } from '../../lib/kitchen';
import { preload } from '../../lib/img';
import picks from '../../lib/onboarding-picks.json';
// Le due schermate dell'app sono dentro il codice della pagina (data URI): quando arrivi alla slide non c'è niente da scaricare.
import { shotCookbook, shotGroceries } from '../../assets/v5/shots';
import { DRAWN } from '../../assets/v5/drawn';
import type { Recipe } from '../../lib/types';
import { Redirect, useLocation } from 'wouter';
import { useSession } from '../../lib/store';
import { ensureGuest } from '../../lib/auth';
import { saveProfile, sendRegistrationEvent, startIntroCheckout, startIntroEmbedded } from '../../lib/api';
import { journey, journeyId } from '../../lib/journey';
import { eventId, metaForServer, once, track } from '../../lib/meta';
import { isPreview } from '../../lib/preview';
import { paywallHalf } from '../../lib/ab';

// Onboarding v6: dal 4 dic 2026 sera è l'onboarding di tutti (/app/start, e il suo paywall su /app/join).
// Percorso slide per slide (lib/journey.ts, v = 6), registrazione a Meta all'arrivo sul paywall come la v4,
// pagamento su Stripe Checkout con i piani di backend/lib/intro.js. Ogni schermata ha una fonte: Jacopo, oppure uno dei 9 funnel visti dal vivo
// (Obsidian "Playbook funnel web2app": le sigle A1, B3… qui sotto sono le sue regole).
//  welcome   titolo v4 (Jacopo) + domanda a un tocco nella prima schermata (A1: 7 su 9) + durata del quiz (A2: Rise, Lasta)
//  platform  v4 (Jacopo)
//  cooked    "quante ne hai cucinate" (Jacopo, 4 dic)
//  identity  reazione d'identità: ti piace cucinare, saresti lo chef (testo: idea di Jacopo; formato B3: Fastic)
//  level     "How do you cook?" (v4, Jacopo); ripresa dopo (B2: Reframe, Flo)
//  s1-s3 → ob1, s4-s6 → ob2   affermazioni Nope/Yup a blocchi di 3, poi il nome dell'ostacolo (B4, B5: Rise, identico)
//  loop, list, book   il prodotto vero animato, come esempio, senza scegliere niente (C1: Babbel; C3-C5: Jacopo)
//  build     caricamento con i passi e 2 domande sì/no in popup (D1, D2: Noom, Flo, Reframe)
//  plan      "il tuo piano": paragrafo con le risposte + prima/dopo con le risposte (D3: Reframe)
//  turn      "Here's how YOU cook them" (v4, Jacopo)
//  pay       3 piani, mensile già scelto, primo periodo scontato, prezzo al giorno (E1: Rise, Reframe, Lasta),
//            titolo con le risposte (E5), niente email (E6), niente timer (F), downsell se chiudi (E3: Rise).
//            Prezzi: quelli della prima demo, approvati da Jacopo il 4 dic.

const ALL = ['welcome', 'saved', 'platform', 'cooked', 'identity', 'level', 'a1', 'a2', 'obA', 'b1', 'b2', 'obB', 'c1', 'c2', 'obC', 'loop', 'list', 'book', 'build', 'plan', 'reviews', 'turn', 'pay'] as const;
type Step = typeof ALL[number];
const DARK: Step[] = ['obA', 'obB', 'obC', 'plan'];
const DEMOS: Step[] = ['loop', 'list', 'book'];
const EASE = [0.2, 0.8, 0.2, 1] as const;
const buzz = (ms = 6) => navigator.vibrate?.(ms);

const PICKS: Recipe[] = (picks as unknown as Recipe[]).filter((r) => (r.segments?.length || 0) >= 2 && r.imageUrl);
// Le 3 ricette d'esempio delle demo: quelle con la foto di ogni step.
const DEMO: Recipe[] = ['Crispy Butter Chicken Tacos', 'Gnocchi alla Sorrentina', 'Creamy Coconut Noodles with Crispy Pork']
  .map((t) => PICKS.find((r) => r.title === t)).filter(Boolean) as Recipe[];
// Quante ne ha salvate: si ripete la sua risposta, mai un numero inventato.
const SAVED: Record<string, { label: string; phrase: string }> = { few: { label: 'Under 20', phrase: 'a few' }, lot: { label: '20 to 100', phrase: 'dozens of' }, tons: { label: '100+', phrase: 'more than 100' } };


// Tre problemi, ognuno con la sua soluzione (Jacopo, 4 dic notte):
//  A. seguire il video mentre cucini (pausa, rewind, saltare alla descrizione) → step by step sul video
//  B. gli ingredienti sparsi → la lista della spesa
//  C. salvate e dimenticate → il ricettario
const STATEMENTS: Record<string, { group: string; text: string; said: string }> = {
  a1: { group: 'Cooking from a video', text: 'When I cook from a video, I keep pausing and rewinding', said: 'Pausing and rewinding' },
  a2: { group: 'Cooking from a video', text: 'I jump between the video and the caption to find the amounts', said: 'Jumping to the caption' },
  b1: { group: 'My groceries', text: 'I screenshot the ingredients or copy them into Notes', said: 'Screenshots and notes' },
  b2: { group: 'My groceries', text: "I get home from the store and something's missing", said: 'Something always missing' },
  c1: { group: 'My saved recipes', text: "I've scrolled my Saved folder for one recipe and given up", said: 'Lost in Saved' },
  c2: { group: 'My saved recipes', text: "I forget what I've saved", said: 'Saved, then forgotten' },
};
const V5 = '/assets/v5/';
// I disegni dei quiz sì/no (stile dell'onboarding di Vego, maglione ciliegia), uno per domanda: stanno in assets/v5/drawn.ts.
// La registrazione vera della cook mode (la stessa del telefono della v4): lo step che gira in loop sul video.
const CLIP = '/assets/demo/clip-tiktok.mp4?v=2';
const CLIP_POSTER = '/assets/demo/clip-tiktok.jpg?v=2';
const PRELOAD = ['stack.webp', 'f0.jpg', 'f1.jpg', 'f2.jpg', 'f3.jpg', 't0.jpg', 't1.jpg', 't2.jpg', 't3.jpg', 't4.jpg', 't5.jpg'].map((f) => V5 + f).concat(CLIP_POSTER, shotGroceries, shotCookbook, ...Object.values(DRAWN));
const LEVEL: Record<string, string> = { beginner: 'As a beginner', basics: 'Knowing the basics', confident: 'As a confident cook', chef: 'Even as the chef of the house' };

type Answers = { goal?: string; count?: string; platform?: string; cooked?: string; level?: string; yes: Record<string, boolean>; others?: boolean; oneTrip?: boolean; cookFor?: string; shop?: string };
// Le risposte restano sul telefono: servono al paywall anche tornando da Stripe (/app/join).
const KEY = 'cherry.v6';
const loadAnswers = (): Answers => { try { const x = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...x, yes: x.yes || {} }; } catch { return { yes: {} }; } };
const saveAnswers = (a: Answers) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* navigazione privata */ } };
/** Le risposte come le salva il percorso (backend lib/journey.js). */
const answersOf = (a: Answers) => ({ goal: a.goal, savedBand: a.count, usesOn: a.platform, cookedBand: a.cooked, level: a.level, yes: a.yes, cookFor6: a.cookFor, shop: a.shop });
// Chi è già arrivato al paywall in questo browser: ripremendo Get started torna al paywall, non rifà le domande
// (decisione di Jacopo, 4 dic 2026). Il sito invece resta sempre visitabile (lib/ab.ts).
const DONE = 'cherry.v6.done';
const reachedPaywall = () => { try { return localStorage.getItem(DONE) === '1'; } catch { return false; } };
const markPaywall = () => { try { localStorage.setItem(DONE, '1'); } catch { /* navigazione privata */ } };
// Si può aprire una slide precisa (?step=plan) solo in prova: in sviluppo, con ?test o con l'anteprima accesa.
const canJump = () => import.meta.env.DEV || new URLSearchParams(location.search).has('test') || isPreview();

function useFonts() {
  useEffect(() => {
    const id = 'v4-fonts';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&display=swap';
    document.head.appendChild(l);
  }, []);
}

export function OnboardingV5() {
  useFonts();
  const resume = useMemo(() => !canJump() && reachedPaywall(), []);
  const [name, setName] = useState<Step>(() => {
    const want = new URLSearchParams(location.search).get('step') as Step;
    return canJump() && ALL.includes(want) ? want : resume ? 'pay' : 'welcome';
  });
  const { user, entitled, ready } = useSession();
  const [, navigate] = useLocation();
  const preview = useMemo(() => isPreview(), []);
  // Chi ha già l'abbonamento non rifà l'onboarding.
  useEffect(() => { if (ready && entitled && !preview) navigate('/'); }, [ready, entitled]);
  const [dir, setDir] = useState(1);
  const [a, setA] = useState<Answers>(() => (resume ? loadAnswers() : { yes: {} }));
  const [cooking, setCooking] = useState(false);
  useEffect(() => { saveAnswers(a); }, [a]);
  // Il percorso: ogni slide, con le risposte date fin lì.
  useEffect(() => { void journey('step', { id: name, v: 6, answers: answersOf(a) }); }, [name]);
  const step = ALL.indexOf(name);
  const dark = DARK.includes(name);
  const go = (to: Step) => { setDir(ALL.indexOf(to) >= step ? 1 : -1); setName(to); window.scrollTo(0, 0); };
  const next = () => go(ALL[Math.min(ALL.length - 1, step + 1)]);
  const back = () => go(name === 'plan' ? 'book' : ALL[Math.max(0, step - 1)]);
  const answer = (k: 'goal' | 'count' | 'platform' | 'cooked' | 'level') => (v: string) => { setA((x) => ({ ...x, [k]: v })); setTimeout(next, 260); };
  const say = (k: string, v: boolean) => { buzz(); setA((x) => ({ ...x, yes: { ...x.yes, [k]: v } })); setTimeout(next, 220); };
  const saved = SAVED[a.count || 'lot'];

  // Le immagini delle slide sono file piccoli del sito (public/assets/v5), montati nascosti dalla prima schermata:
  // quando arrivi alla slide sono già scaricati e decodificati.
  useEffect(() => { preload(PRELOAD); PRELOAD.forEach((u) => { const i = new Image(); i.src = u; i.decode?.().catch(() => {}); }); }, []);
  useEffect(() => {
    const color = cooking ? '#1B1313' : dark ? '#160C0E' : '#FFFFFF';
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content') || '';
    meta?.setAttribute('content', color);
    document.body.style.background = color;
    document.documentElement.style.background = color;
    // Safari su iOS 26 ricolora la zona sotto la sua barra solo quando la pagina scorre: un pixel giù e su.
    const nudge = requestAnimationFrame(() => { const y = window.scrollY; window.scrollTo(0, y + 1); requestAnimationFrame(() => window.scrollTo(0, y)); });
    return () => { cancelAnimationFrame(nudge); meta?.setAttribute('content', before); document.body.style.background = ''; document.documentElement.style.background = ''; };
  }, [dark, cooking, name]);

  const dIndex = DEMOS.indexOf(name);
  const st = STATEMENTS[name];
  return (
    <div className={`v4 v5 ${dark ? 'v4--dark' : ''} ${name === 'plan' ? 'v4--promise' : ''} v5--${name} ${cooking ? 'v4--cooking' : ''}`}>
      <header className="v4-top">
        {name !== 'welcome' && name !== 'build' && name !== 'pay' && (
          <button className="v4-back" onClick={back} aria-label="Back"><Icon name="back" size={18} stroke={2.4} /></button>
        )}
        {dIndex >= 0
          ? <div className="v5-steps">{['Step by step', 'Groceries', 'Cookbook'].map((t, i) => <span key={t} className={i === dIndex ? 'on' : i < dIndex ? 'done' : ''}>{i < dIndex ? <Icon name="check" size={11} stroke={3.4} /> : i + 1} {t}</span>)}</div>
          : name !== 'welcome' && name !== 'pay' && name !== 'turn' && name !== 'reviews' && <div className="v5-prog"><i style={{ width: `${Math.round((100 * step) / (ALL.length - 2))}%` }} /></div>}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main key={name} className="v4-body"
          initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -24 }}
          transition={{ duration: dark ? 0.45 : 0.24, ease: EASE }}>
          {name === 'welcome' && <Welcome value={a.goal} onPick={answer('goal')} />}
          {name === 'saved' && (
            <Question title="How many recipe videos have you saved?" value={a.count} onPick={answer('count')}
              options={[['few', '📌', 'A few', 'Under 20'], ['lot', '📚', 'A lot', '20 to 100'], ['tons', '🤯', 'Too many to count', '100+']]} />
          )}
          {name === 'platform' && (
            <Question title="Where do you save them?" sub="So the examples come from there." value={a.platform} onPick={answer('platform')}
              options={[['instagram', <InstagramLogo />, 'Mostly Instagram'], ['tiktok', <TikTokLogo />, 'Mostly TikTok'], ['both', <span className="v4-logos"><InstagramLogo size={22} /><TikTokLogo size={22} /></span>, 'Both, honestly']]} />
          )}
          {name === 'cooked' && (
            <Question title="How many have you actually cooked?" sub="No pressure, there's no wrong answer." value={a.cooked} onPick={answer('cooked')}
              options={[['none', '🫣', 'None of them'], ['few', '🤏', 'One or two'], ['some', '🍳', 'A handful'], ['most', '👩‍🍳', 'Most of them']]} />
          )}
          {name === 'identity' && <Identity saved={saved} onNext={next} />}
          {name === 'level' && (
            <Question title="How do you cook?" sub="So your plan matches your level." value={a.level} onPick={answer('level')}
              options={[['beginner', '🥚', 'Total beginner', 'Toast counts, right?'], ['basics', '🍝', 'I know the basics', 'Pasta, eggs, a stir-fry'], ['confident', '🍳', 'Confident cook', 'I follow most recipes fine'], ['chef', '👩‍🍳', 'Basically a chef', 'I just need the recipe']]} />
          )}
          {st && <Statement key={name} art={DRAWN[name]} group={st.group} n={name.endsWith('1') ? 1 : 2} of={2} lead={name === 'a1' && a.level ? `${LEVEL[a.level]}, does this sound like you?` : 'Does this sound like you?'} text={st.text} value={a.yes[name]} onSay={(v) => say(name, v)} />}
          {name === 'obA' && <Obstacle kind="rewind" name="The Rewind Loop" line="Pause. Rewind. Check the caption. Repeat." said={['a1', 'a2'].filter((k) => a.yes[k]).map((k) => STATEMENTS[k].said)} onNext={next} />}
          {name === 'obB' && <Obstacle kind="scatter" name="The Scattered List" line="Your ingredients live in three places." said={['b1', 'b2'].filter((k) => a.yes[k]).map((k) => STATEMENTS[k].said)} onNext={next} />}
          {name === 'obC' && <Obstacle kind="forget" name="Save-and-Forget" line="Saved in the moment. Never cooked." said={['c1', 'c2'].filter((k) => a.yes[k]).map((k) => STATEMENTS[k].said)} onNext={next} />}
          {name === 'loop' && !cooking && <Loop onTry={() => { buzz(10); void journey('step', { id: 'cook', v: 6 }); setCooking(true); }} onNext={next} />}
          {name === 'list' && <ListDemo onNext={next} />}
          {name === 'book' && <Book onNext={next} />}
          {name === 'build' && <Build onAnswer={(k, v, id) => setA((x) => ({ ...x, [k]: v, [k === 'others' ? 'cookFor' : 'shop']: id }))} onDone={() => go('plan')} />}
          {name === 'plan' && <Plan a={a} saved={saved} onNext={next} />}
          {name === 'reviews' && <Loved onNext={next} />}
          {name === 'turn' && <Turn onNext={() => { buzz(10); next(); }} />}
          {name === 'pay' && <Pay a={a} />}
        </motion.main>
      </AnimatePresence>

      <div className="v5-pre" aria-hidden="true">{PRELOAD.map((u) => <img key={u} src={u} alt="" decoding="sync" />)}<video src={CLIP} muted playsInline preload="auto" /></div>
      {cooking && <CookMode recipe={DEMO[0]} bare onClose={() => setCooking(false)} onDone={() => { setCooking(false); go('list'); }} />}
    </div>
  );
}

// ---------- pezzi comuni ----------
const Fade = ({ children, delay = 0, y = 10, className }: { children: React.ReactNode; delay?: number; y?: number; className?: string }) => (
  <motion.div className={className} initial={{ opacity: 0, y }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.5, ease: EASE }}>{children}</motion.div>
);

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

type Opt = [string, React.ReactNode, string, string?];
function Options({ options, value, onPick }: { options: Opt[]; value?: string; onPick: (v: string) => void }) {
  return (
    <div className="v4-options" role="radiogroup">
      {options.map(([id, emoji, label, note], i) => (
        <motion.button key={id} role="radio" aria-checked={value === id} className={`v4-option ${value === id ? 'on' : ''} ${note ? 'v4-option--note' : ''}`}
          onClick={() => { buzz(); onPick(id); }} whileTap={{ scale: 0.98 }}
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i, duration: 0.3, ease: EASE }}>
          <span className="v4-option__emoji">{emoji}</span>
          <span className="v4-option__text"><b>{label}</b>{note && <small>{note}</small>}</span>
        </motion.button>
      ))}
    </div>
  );
}

function Question({ title, sub, options, value, onPick }: { title: string; sub?: string; options: Opt[]; value?: string; onPick: (v: string) => void }) {
  return (
    <div className="v4-q">
      <h1 className="v4-h2">{title}</h1>
      {sub && <p className="v4-lead">{sub}</p>}
      <Options options={options} value={value} onPick={onPick} />
    </div>
  );
}

// ---------- benvenuto = la prima domanda ----------
// Dal 4 dic 2026 sera la prima domanda è l'obiettivo, a un tocco (come Reframe, Noom, Fastic; "Not sure yet" da Reframe):
// si vende la destinazione, non le funzioni. Le cinque opzioni le ha scelte Jacopo. "Quante ne hai salvate" è la seconda slide.
const GOALS: Opt[] = [['saved', '🍳', 'Cook the recipes I save'], ['faster', '⏱️', 'Get dinner done faster'], ['takeout', '💸', 'Spend less on takeout'], ['calm', '😌', 'Make cooking less stressful'], ['unsure', '🤔', 'Not sure yet']];
function Welcome({ value, onPick }: { value?: string; onPick: (v: string) => void }) {
  return (
    <div className="v4-q v5-welcome">
      <Fade><div className="v4-brand"><img src="/assets/apple-touch-icon-v2.png" alt="" /><span>Cherry</span></div></Fade>
      <Fade delay={0.05}><h1 className="v4-h1 v5-h1">Cook every recipe <span className="v4-magic">you save</span></h1></Fade>
      <Fade delay={0.1}><p className="v5-quiz">1-minute quiz</p></Fade>
      <Fade delay={0.16}><p className="v5-ask">What's your goal?</p></Fade>
      <Options value={value} onPick={onPick} options={GOALS} />
    </div>
  );
}

// ---------- reazione d'identità (idea di Jacopo) ----------
function Identity({ saved, onNext }: { saved: { label: string; phrase: string }; onNext: () => void }) {
  return (
    <TapAnywhere onNext={onNext} after={1.8}>
      <div className="v4-story v4-story--light v5-identity">
        <Fade><p className="v4-eyebrow">{saved.label} saved recipes say one thing</p></Fade>
        <Fade delay={0.1} y={20}><img className="v5-stackimg" src={V5 + 'stack.webp'} width={280} height={200} alt="" /></Fade>
        <Fade delay={0.3}><h1 className="v4-serif">You love <span className="v4-magic">good food.</span></h1></Fade>
        <Fade delay={0.5}><p className="v4-serif-sub">If you had cooked them all, you'd have learned a lot. And your friends would call you <b className="v5-ink">the chef</b>.</p></Fade>
        <Fade delay={0.7} className="v5-tool">
          <h2 className="v4-serif">You just don't have <span className="v4-magic">the right tool.</span></h2>
          <p>Instagram and TikTok are made for watching. Not for cooking.</p>
        </Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- affermazione Nope / Yup (Rise) ----------
function Statement({ art, group, n, of, lead, text, value, onSay }: { art?: string; group: string; n: number; of: number; lead: string; text: string; value?: boolean; onSay: (v: boolean) => void }) {
  return (
    <div className="v5-say">
      <div className="v5-say__mid">
        <p className="v4-eyebrow">{group} · {n} of {of}</p>
        {art ? <img className="v5-say__art" src={art} width={280} height={211} alt="" decoding="sync" /> : <p className="v5-say__lead">{lead}</p>}
        <div className={`v5-say__card v4-card ${art ? 'v5-say__card--art' : ''}`}><i>“</i><h1 className="v4-serif">{text}</h1></div>
        <div className="v5-say__btns">
          <button className={value === false ? 'on' : ''} onClick={() => onSay(false)}><span>👎</span>Nope</button>
          <button className={value === true ? 'on' : ''} onClick={() => onSay(true)}><span>👍</span>Yup</button>
        </div>
      </div>
    </div>
  );
}

// ---------- SCURO: il nome dell'ostacolo (Rise "SLEEP OBSTACLE"): un'immagine, il nome grande, una riga ----------
function Obstacle({ kind, name, line, said, onNext }: { kind: 'rewind' | 'scatter' | 'forget'; name: string; line: string; said: string[]; onNext: () => void }) {
  return (
    <TapAnywhere onNext={onNext} after={1.6}>
      <div className="v4-story v5-ob">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">Cooking obstacle</p></Fade>
        <motion.div className={`v5-art v5-art--${kind}`} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1, duration: 0.6, ease: EASE }}>
          {kind === 'rewind' && (<>
            <img src={V5 + 'f2.jpg'} alt="" />
            <motion.span className="v5-art__rw" animate={{ rotate: -360 }} transition={{ repeat: Infinity, duration: 2.4, ease: 'linear' }}><Icon name="refresh" size={34} stroke={2.6} /></motion.span>
            <i className="v5-art__bar"><motion.b animate={{ width: ['62%', '30%', '62%'] }} transition={{ repeat: Infinity, duration: 2.4, ease: 'easeInOut' }} /></i>
          </>)}
          {kind === 'scatter' && (<>
            <span className="v5-scrap v5-scrap--1"><em>📸</em><b>Screenshot</b><i /><i /><i /></span>
            <span className="v5-scrap v5-scrap--2"><em>📝</em><b>Notes</b><i /><i /><i /></span>
            <span className="v5-scrap v5-scrap--3"><em>💬</em><b>Caption</b><i /><i /><i /></span>
          </>)}
          {kind === 'forget' && (<>
            {[0, 1, 2, 3, 4, 5].map((i) => <img key={i} src={`${V5}t${i}.jpg`} alt="" />)}
            <span className="v5-art__saved"><Icon name="flag" size={15} /> Saved</span>
          </>)}
        </motion.div>
        <Fade delay={0.35}><h1 className="v4-serif v5-ob__name"><span className="v4-magic">{name}</span></h1></Fade>
        <Fade delay={0.55}><p className="v5-ob__line">{line}</p></Fade>
        {said.length > 0 && (
          <Fade delay={0.8} className="v5-ob__pills">{said.map((x) => <span key={x}><Icon name="check" size={12} stroke={3.4} />{x}</span>)}</Fade>
        )}
      </div>
    </TapAnywhere>
  );
}

// ---------- DEMO 1: la dynamic view, l'app vera che gira in un iPhone ----------
function Loop({ onTry, onNext }: { onTry: () => void; onNext: () => void }) {
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">The fix for the rewind loop</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">The video waits <span className="v4-magic">for you.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Each step loops on the video until you tap next.</p></Fade>
      <div className="v5-shot">
        <div className="phone"><div className="phone__screen"><video src={CLIP} poster={CLIP_POSTER} muted playsInline autoPlay loop preload="auto" disablePictureInPicture /></div></div>
      </div>
      <div className="v4-cta v4-cta--sticky v4-cta--two">
        <button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button>
        <button className="v5-skip" onClick={onTry}>Try it yourself</button>
      </div>
    </div>
  );
}

// ---------- DEMO 2: la lista della spesa (i numeri delle 3 ricette d'esempio + la schermata vera dell'app) ----------
function ListDemo({ onNext }: { onNext: () => void }) {
  const full = useMemo(() => mergeIntoList(null, DEMO), []);
  const aisles = useMemo(() => new Set(full.items.map((i) => section(i.section).label)).size, [full]);
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">The fix for the scattered list</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">3 videos. <span className="v4-magic">One trip.</span></h1></Fade>
            <Fade delay={0.15} className="v5-stats">
        <div><b>{DEMO.length}</b><small>recipes</small></div><div><b>{full.items.length}</b><small>ingredients</small></div><div><b>{aisles}</b><small>aisles</small></div><div className="on"><b>1</b><small>list</small></div>
      </Fade>
      <Shot src={shotGroceries} />
      <div className="v4-cta v4-cta--sticky"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button></div>
    </div>
  );
}

// ---------- DEMO 3: il ricettario ----------
function Book({ onNext }: { onNext: () => void }) {
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">The fix for save-and-forget</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">Every video you save, <span className="v4-magic">in one place.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Your own cookbook. Sorted your way, found in a second.</p></Fade>
      <Shot src={shotCookbook} />
      <div className="v4-cta v4-cta--sticky"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Build my plan</button></div>
    </div>
  );
}

/** La schermata vera dell'app dentro un iPhone, che sale dal basso. */
function Shot({ src }: { src: string }) {
  return (
    <div className="v5-shot">
      <div className="phone"><div className="phone__screen"><img src={src} alt="" decoding="sync" /></div></div>
    </div>
  );
}

// ---------- caricamento con le domande in popup (Noom, Flo, Reframe) ----------
const ASKS: { at: number; k: 'others' | 'oneTrip'; q: string; opts: [string, string, boolean, string][] }[] = [
  { at: 0.34, k: 'others', q: 'Who do you cook for?', opts: [['🙋', 'Just me', false, 'me'], ['💑', 'Me and my partner', true, 'partner'], ['👨‍👩‍👧', 'My family', true, 'family'], ['🍻', 'Friends, often', true, 'friends']] },
  { at: 0.68, k: 'oneTrip', q: 'How do you shop for food?', opts: [['🗓️', 'Once for the whole week', true, 'week'], ['🛒', 'A few times a week', false, 'few'], ['🏃', 'When I run out', false, 'out']] },
];
function Build({ onAnswer, onDone }: { onAnswer: (k: 'others' | 'oneTrip', v: boolean, id: string) => void; onDone: () => void }) {
  const STAGES = ['Reading your answers', 'Matching your level', 'Building your plan'];
  const [p, setP] = useState(0);
  const [asked, setAsked] = useState(0);
  const ask = asked < ASKS.length && p >= ASKS[asked].at ? ASKS[asked] : null;
  useEffect(() => {
    if (ask) return;
    if (p >= 1) { const t = setTimeout(onDone, 500); return () => clearTimeout(t); }
    const t = setTimeout(() => setP((x) => Math.min(1, x + 0.012)), 60);
    return () => clearTimeout(t);
  }, [p, ask]);
  return (
    <div className="v4-build">
      <p className="v4-eyebrow">Building your plan</p>
      <h1 className="v4-serif v5-serif-s">One moment…</h1>
      <div className="v5-bars">
        {STAGES.map((s, i) => { const v = Math.max(0, Math.min(1, p * 3 - i)); return (
          <div key={s} className={v >= 1 ? 'done' : ''}><p><span>{s}</span><b>{v >= 1 ? <Icon name="check" size={13} stroke={3.2} /> : `${Math.round(v * 100)}%`}</b></p><i><em style={{ width: `${v * 100}%` }} /></i></div>
        ); })}
      </div>
      <AnimatePresence>
        {ask && (
          <motion.div className="v5-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="v4-card" initial={{ scale: 0.92, y: 10 }} animate={{ scale: 1, y: 0 }}>
              <b>{ask.q}</b>
              <div>{ask.opts.map(([e, label, v, id]) => <button key={label} onClick={() => { buzz(); onAnswer(ask.k, v, id); setAsked(asked + 1); }}><span>{e}</span>{label}</button>)}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- SCURO: il tuo piano (Reframe): le sue risposte in alto, poi tre righe grandi prima → dopo ----------
function Plan({ a, saved, onNext }: { a: Answers; saved: { label: string; phrase: string }; onNext: () => void }) {
  const plat = a.platform === 'tiktok' ? 'TikTok' : a.platform === 'both' ? 'Instagram + TikTok' : 'Instagram';
  const level = { beginner: 'Beginner', basics: 'Knows the basics', confident: 'Confident cook', chef: 'Chef of the house' }[a.level || 'basics'];
  const rows = [
    { icon: 'refresh', was: 'Pause, rewind, repeat', now: 'Every step waits for you' },
    { icon: 'cart', was: 'Screenshots and notes', now: a.others ? 'One list, shared live' : a.oneTrip ? 'One list for the week' : 'One list, by aisle' },
    { icon: 'book', was: 'Lost in Saved', now: 'One cookbook, sorted' },
  ];
  return (
    <div className="v4-story v5-plan">
      <Fade><p className="v4-eyebrow v4-eyebrow--dim">Your Cherry plan</p></Fade>
      <Fade delay={0.1}><h1 className="v4-serif">Your plan is <span className="v4-magic">ready.</span></h1></Fade>
      <Fade delay={0.3} className="v5-plan__chips"><span>{saved.label} saved</span><span>{plat}</span><span>{level}</span></Fade>
      <div className="v5-plan__rows">
        {rows.map((r, i) => (
          <motion.div key={r.now} className="v5-plan__row" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 + i * 0.18, duration: 0.45, ease: EASE }}>
            <span><Icon name={r.icon} size={22} /></span>
            <p><s>{r.was}</s><b>{r.now}</b></p>
          </motion.div>
        ))}
      </div>
      <div className="v4-cta"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button></div>
    </div>
  );
}

// ---------- le recensioni vere dei primi tester, che scorrono (componente del sito) ----------
function Loved({ onNext }: { onNext: () => void }) {
  return (
    <div className="v5-loved">
      <Fade><p className="v4-rating v5-loved__stars"><span className="v4-rating__stars" aria-label="4.7 out of 5">★★★★★</span><b>4.7</b></p></Fade>
      <Fade delay={0.08}><h1 className="v4-h2 v5-h2">Join our family of <span className="v4-magic">happy home chefs</span></h1></Fade>
      <Fade delay={0.2} className="v5-loved__rows"><Reviews /></Fade>
      <div className="v4-cta"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button></div>
    </div>
  );
}

// ---------- tocca a te (v4) ----------
function Turn({ onNext }: { onNext: () => void }) {
  return (
    <div className="v4-turn">
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-turn__kicker">Now… your turn.</p></Fade>
        <Fade delay={0.15}><h1 className="v4-serif v4-turn__title">Here's how <span className="v4-magic v4-turn__you">YOU</span> cook them.</h1></Fade>
      </div>
      <div className="v4-cta"><button className="v4-btn" onClick={onNext}>Cook what I saved</button></div>
    </div>
  );
}

// ---------- paywall (Rise, Reframe, Lasta) + downsell (Rise). I prezzi veri stanno in backend/lib/intro.js. ----------
// Dal 4 dic 2026 sera (Jacopo, sul modello del paywall di Calm): settimanale "Try it out" con la prima settimana
// scontata, mensile e annuale a prezzo fisso, annuale già scelto. Il prezzo al giorno è quello definitivo
// ($7.99/7, $13.99/30, $49.99/365) e scende a ogni piano. Il barrato dell'annuale è 12 mesi al prezzo mensile.
type PlanId = 'week' | 'month' | 'year' | 'week99' | 'year50' | 'month15' | 'year60' | 'year40' | 'year60f' | 'year40f' | 'year49d' | 'weekf' | 'year49t' | 'year60t' | 'year49c' | 'year49z' | 'year40z' | 'year49zd';
// free = giorni di prova gratis (test del 10 dic 2026): oggi non si paga niente.
type Plan = { id: PlanId; name: string; tag?: string; strike?: string; sub: string; day: string; today: number; terms?: string; billed?: string; lead?: string; free?: number };
// Dal 7 dic notte (Jacopo) A e B si invertono: la prima settimana di prova sta nel paywall con l'annuale più caro.
// Mensile $14.99 in tutti e due. Il barrato dell'annuale è 12 mesi di mensile (12 × $14.99 = $179.88).
// A: annuale $2.99 la prima settimana, poi $59.99 (67% off) · pulsante "Try for $2.99".
const PLANS: Plan[] = [
  { id: 'month15', name: 'Monthly', sub: '$14.99/month', day: '$0.50', today: 14.99, billed: 'Billed as $14.99 per month (just $0.50/day)' },
  { id: 'year60t', name: 'Annual', tag: 'Save 67%', strike: '$179.88', lead: '$2.99', sub: '$59.99/year', day: '$0.16', today: 2.99, billed: 'Then billed as $59.99 per year (just $5.00/month)' },
];
// B: annuale $49.99 pagato subito (72% off) · pulsante "Pay".
const PLANS_B: Plan[] = [
  { id: 'month15', name: 'Monthly', sub: '$14.99/month', day: '$0.50', today: 14.99, billed: 'Billed as $14.99 per month (just $0.50/day)' },
  { id: 'year', name: 'Annual', tag: 'Save 72%', strike: '$179.88', sub: '$49.99/year', day: '$0.14', today: 49.99, billed: 'Billed as $49.99 per year (just $4.17/month)' },
];
// C (9 dic 2026, Jacopo): mensile $14.99 sempre · annuale $0.99 la prima settimana poi $49.99 · pulsante "Try for $0.99".
const PLANS_C: Plan[] = [
  { id: 'month15', name: 'Monthly', sub: '$14.99/month', day: '$0.50', today: 14.99, billed: 'Billed as $14.99 per month (just $0.50/day)' },
  { id: 'year49c', name: 'Annual', tag: 'Save 72%', strike: '$179.88', lead: '$0.99', sub: '$49.99/year', day: '$0.14', today: 0.99, billed: 'Then billed as $49.99 per year (just $4.17/month)' },
];
// D (10 dic 2026, Jacopo; per lui è "B"): uguale a B, ma l'annuale ha 3 giorni gratis con la carta, poi $49.99.
const PLANS_D: Plan[] = [
  { id: 'month15', name: 'Monthly', sub: '$14.99/month', day: '$0.50', today: 14.99, billed: 'Billed as $14.99 per month (just $0.50/day)' },
  { id: 'year49z', name: 'Annual', tag: 'Save 72%', strike: '$179.88', free: 3, sub: '$49.99/year', day: '$0.14', today: 0, billed: '$0 today. Then $49.99 per year after 3 days (just $4.17/month)' },
];
// Le offerte, una per metà e per momento (Jacopo, 7 dic notte):
//   down    = chi chiude il paywall con la X: $0.99 la prima settimana, poi l'annuale del suo paywall (A $59.99, B $49.99)
//   abandon = chi apre il pagamento e lo chiude: l'annuale scontato per sempre, pagato subito (A $39.99, B $24.99).
//             In A chi chiude non ha paura dei $2.99 ma dei $59.99 dopo: l'offerta abbassa quelli.
type Offer = { plan: PlanId; today: number; eyebrow: string; title: [string, string]; strike?: string; price: string; per: string; pill: string; line: string };
const OFFERS: Record<'a' | 'b' | 'c' | 'd', Record<'down' | 'abandon', Offer>> = {
  a: {
    down: { plan: 'year60', today: 0.99, eyebrow: 'Still not sure?', title: ['Try a full ', 'week first'], price: '$0.99', per: '/first week', pill: 'Full access for 7 days', line: 'Then $59.99/year · cancel anytime' },
    abandon: { plan: 'year40f', today: 39.99, eyebrow: 'Wait! A special offer', title: ['A full year for ', '$20 less'], strike: '$59.99', price: '$39.99', per: '/year', pill: '33% off, forever', line: 'Just $0.11 a day · cancel anytime' },
  },
  b: {
    // Dal 10 dic 2026 (Jacopo: "metti il downsell di A gratis"): la X porta a 3 giorni gratis, poi $49.99 (prima $0.99 la prima settimana).
    down: { plan: 'year49zd', today: 0, eyebrow: 'Still not sure?', title: ['Try it ', 'free first'], price: '$0', per: '/3 days', pill: 'Full access for 3 days', line: 'Then $49.99/year · cancel anytime' },
    abandon: { plan: 'year50', today: 24.99, eyebrow: 'Wait! A special offer', title: ['A full year for ', 'half price'], strike: '$49.99', price: '$24.99', per: '/year', pill: '50% off, forever', line: 'Just $0.07 a day · cancel anytime' },
  },  // C (Jacopo, 9 dic sera): la X porta a $0.99 la prima settimana poi $39.99 all'anno (year40, l'offerta scelta da Jacopo per A il 7 dic),
  // diversa dal piano principale ($0.99 poi $49.99); il pagamento chiuso porta all'annuale a $24.99 come in B. Niente prova gratis:
  // il primo incasso arriverebbe all'ottavo giorno, fuori dalla finestra di 7 giorni di Meta.
  c: {
    down: { plan: 'year40', today: 0.99, eyebrow: 'Still not sure?', title: ['Try a full ', 'week first'], price: '$0.99', per: '/first week', pill: 'Then $39.99/year instead of $49.99', line: 'Full access for 7 days · cancel anytime' },
    abandon: { plan: 'year50', today: 24.99, eyebrow: 'Wait! A special offer', title: ['A full year for ', 'half price'], strike: '$49.99', price: '$24.99', per: '/year', pill: '50% off, forever', line: 'Just $0.07 a day · cancel anytime' },
  },
  // D (10 dic 2026, Jacopo): la X porta a 3 giorni gratis poi $39.99 invece di $49.99; il pagamento chiuso all'annuale a $24.99 come in B.
  d: {
    down: { plan: 'year40z', today: 0, eyebrow: 'Still not sure?', title: ['Try it free, ', 'then pay less'], price: '$0', per: '/3 days', pill: 'Then $39.99/year instead of $49.99', line: 'Full access for 3 days · cancel anytime' },
    abandon: { plan: 'year50', today: 24.99, eyebrow: 'Wait! A special offer', title: ['A full year for ', 'half price'], strike: '$49.99', price: '$24.99', per: '/year', pill: '50% off, forever', line: 'Just $0.07 a day · cancel anytime' },
  },
};
// year40 non è più un'offerta abandon (lo era il 7 dic, poche ore): dal 9 dic è il downsell di C, quindi chi ne chiude il pagamento vede l'abandon.
const ABANDON_PLANS: PlanId[] = ['year50', 'year40f'];
// Il pagamento dentro la pagina: il modulo di Stripe (con Apple Pay) montato in un foglio sopra il paywall.
// Si accende solo se il sito ha la chiave pubblica di Stripe (VITE_STRIPE_PK); senza, si va su Stripe Checkout.
// IN_PAGE_ONLY_TEST: finché è true il foglio si apre solo in prova (?test, anteprima, sviluppo); gli altri vanno su Stripe Checkout.
const IN_PAGE_ONLY_TEST = false;
const STRIPE_PK = IN_PAGE_ONLY_TEST && !canJump() ? '' : (import.meta.env.VITE_STRIPE_PK as string | undefined) || '';
let stripeJs: Promise<any> | null = null;
function loadStripe(): Promise<any> {
  if (!stripeJs) {
    stripeJs = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = 'https://js.stripe.com/clover/stripe.js';
      el.onload = () => resolve((window as any).Stripe(STRIPE_PK));
      el.onerror = () => { stripeJs = null; reject(new Error('Checkout is not available right now.')); };
      document.head.appendChild(el);
    });
  }
  return stripeJs;
}
// Stripe vuole un solo modulo alla volta ("You cannot have multiple Embedded Checkout objects"): chi chiude il
// pagamento e apre subito l'offerta abandon ne creerebbe un secondo mentre il primo nasce ancora. In fila.
let checkoutQueue: Promise<unknown> = Promise.resolve();
function EmbeddedCheckout({ secret, onFail }: { secret: () => Promise<string>; onFail: (m: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let checkout: any; let off = false;
    checkoutQueue = checkoutQueue.then(async () => {
      if (off) return;
      try {
        const stripe = await loadStripe();
        const make = stripe.createEmbeddedCheckoutPage || stripe.initEmbeddedCheckout;
        checkout = await make.call(stripe, { fetchClientSecret: secret });
        if (off) { checkout.destroy?.(); return; }
        checkout.mount(box.current);
      } catch (e: any) { if (!off) onFail(e?.message || 'Checkout is not available right now.'); }
    });
    return () => { off = true; try { checkout?.destroy?.(); } catch { /* già smontato */ } };
  }, []);
  return <div ref={box} className="v5-co__box" />;
}

function Pay({ a }: { a: Answers }) {
  const half = useMemo(paywallHalf, []);
  const plans = half === 'd' ? PLANS_D : half === 'c' ? PLANS_C : half === 'b' ? PLANS_B : PLANS;
  const [plan, setPlan] = useState<PlanId>(half === 'd' ? 'year49z' : half === 'c' ? 'year49c' : half === 'b' ? 'year' : 'year60t');
  // sheet: 'down' = il downsell da $0.99 (chi preme la X del paywall); 'abandon' = il paywall abandon, l'annuale a
  // $24.99 per sempre (chi apre il modulo di pagamento e lo chiude, ogni volta). Due offerte diverse, decise da Jacopo il 6 dic 2026.
  const [sheet, setSheet] = useState<'down' | 'abandon' | null>(() => (new URLSearchParams(location.search).has('canceled') ? 'abandon' : null));
  const [paying, setPaying] = useState<PlanId | null>(null);
  if (STRIPE_PK) void loadStripe().catch(() => {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { entitled } = useSession();
  const preview = useMemo(() => isPreview(), []);
  const sel = plans.find((p) => p.id === plan)!;
  // All'arrivo sul paywall: l'account ospite (serve a Stripe), il passo "account" e la registrazione a Meta
  // (Pixel + API Conversions, una volta sola per account, mai in anteprima), poi il passo "paywall". Come la v4.
  useEffect(() => {
    let off = false;
    if (!preview) markPaywall();
    (async () => {
      try {
        const u = await ensureGuest();
        if (off) return;
        saveProfile({ completed: true, level: a.level, usesOn: a.platform }).catch(() => {});
        await journey('account', { v: 6, pw: half, answers: answersOf(a) }, { once: true });
        if (u && !preview) {
          void once(`reg-${u.uid}`, async () => {
            const id = `reg_${u.uid}`;
            const meta = await metaForServer(id);
            if (meta) void sendRegistrationEvent(meta, id);
            return track('CompleteRegistration', { status: true, content_name: 'Cherry account' }, id);
          });
        }
      } catch (e) { console.warn('[guest]', e); }
      if (!off) void journey('paywall', { v: 6, pw: half, canceled: new URLSearchParams(location.search).has('canceled') || undefined });
    })();
    return () => { off = true; };
  }, []);
  const evRef = useRef('');
  const openDown = () => { void journey('offer', { why: 'back', v: 6, pw: half }); setSheet('down'); };
  // Chiude il modulo di pagamento: sale il paywall abandon (tranne se stavano già pagando l'offerta).
  const closePay = () => {
    const was = paying;
    setPaying(null);
    if (was && !ABANDON_PLANS.includes(was)) { void journey('abandon', { from: was, v: 6, pw: half }); setSheet('abandon'); }
  };
  useEffect(() => { if (sheet === 'abandon' && !paying && new URLSearchParams(location.search).has('canceled')) void journey('abandon', { from: 'other', v: 6 }); }, []);
  const buy = async (id: PlanId, value: number) => {
    if (busy) return;
    if (entitled) { setError('Preview: you already have a membership, so checkout is off.'); return; }
    buzz(10); setBusy(true); setError(null);
    try {
      await ensureGuest();
      const ev = eventId('ic');
      // Dai fogli: il downsell (X) conta come offer_checkout, l'abandon (pagamento chiuso) come abandon_checkout.
      const fromSheet = sheet === 'down' ? 'offer_checkout' : sheet === 'abandon' ? 'abandon_checkout' : null;
      void journey(fromSheet || 'checkout', { plan: id, v: 6, pw: half });
      if (fromSheet) void journey('checkout', { plan: id, v: 6, pw: half });
      void track('InitiateCheckout', { value, currency: 'USD', content_name: `Cherry ${id}`, num_items: 1 }, ev);
      if (STRIPE_PK) { evRef.current = ev; setSheet(null); setPaying(id); setBusy(false); return; }
      const { url } = await startIntroCheckout(id, await metaForServer(ev), journeyId());
      location.href = url;
    } catch (e: any) { setError(e.message || 'Checkout is not available right now.'); setBusy(false); }
  };
  const lines = useMemo(() => ['Any recipe, broken into steps', a.oneTrip ? 'One grocery list for your whole week' : 'One grocery list, sorted by aisle', a.others ? 'A list you share with who you cook for' : 'Every recipe in your cookbook'], [a.oneTrip, a.others]);
  const sheets = (
    <>
      <AnimatePresence>
        {paying && (
          <motion.div className="v5-sheetwrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closePay}>
            <motion.div className="v5-co" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ duration: 0.35, ease: EASE }} onClick={(e) => e.stopPropagation()}>
              <button className="v5-co__x" onClick={closePay} aria-label="Close"><Icon name="close" size={16} stroke={2.4} /></button>
              <EmbeddedCheckout key={paying}
                secret={async () => (await startIntroEmbedded(paying, await metaForServer(evRef.current), journeyId())).clientSecret}
                onFail={(m) => { setPaying(null); setError(m); }} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {sheet && (() => {
          const o = OFFERS[half][sheet];
          return (
            <motion.div className="v5-sheetwrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSheet(null)}>
              <motion.div className="v5-sheet v5-sheet--deal v5-sheet--big" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ duration: 0.35, ease: EASE }} onClick={(e) => e.stopPropagation()}>
                <div className="v5-big__body">
                  <img className="v5-big__mascot" src="/assets/mascot-v2.png" alt="" width={96} height={96} />
                  <p className="v4-eyebrow">{o.eyebrow}</p>
                  <h2>{o.title[0]}<span className="v4-magic">{o.title[1]}</span></h2>
                  <p className="v5-deal">{o.strike && <s>{o.strike}</s>} <b>{o.price}</b><span>{o.per}</span></p>
                  <p className="v5-big__pill"><em>{o.pill}</em></p>
                  <p className="v5-big__line">{o.line}</p>
                </div>
                {error && <p className="v5-pay__error" role="alert">{error}</p>}
                <button className="v4-btn v5-apple" onClick={() => buy(o.plan, o.today)} disabled={busy}>{busy ? 'Opening checkout…' : <><AppleLogo /> {o.today === 0 ? 'Start my free trial' : `Pay · ${o.price}`}</>}</button>
                <button className="v5-skip" onClick={() => setSheet(null)}>No thanks</button>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>
    </>
  );
  // C (Jacopo, 9 dic sera): la prima schermata è identica a B, cambiano solo i prezzi; le parti del reel stanno sotto, scorrendo,
  // e il pulsante resta in fondo mentre si scorre.
  // Dal 9 dic sera (Jacopo: "anche in B") le parti nuove stanno sotto anche in B: il test misura solo il prezzo dell'annuale.
  const isC = half === 'c' || half === 'b' || half === 'd';
  return (
    <div className={`v5-pay ${isC ? 'v6c' : ''}`}>
      <button className="v5-pay__x" onClick={openDown} aria-label="Close"><Icon name="close" size={16} stroke={2.4} /></button>
      <div className={isC ? 'v6c-fold' : 'v5-pay__fold'}>
      <div className="v5-pay__head">
      <motion.img className="v5-pay__mascot" src="/assets/mascot-v2.png" alt="" width={68} height={68} initial={{ y: 18, rotate: -8, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 14 }} />
      {/* Titolo e sottotitolo del paywall (Jacopo, 7 dic notte): "make" per non ripetere cook sotto; il sottotitolo vende la sensazione. */}
      <h1 className="v4-h2 v5-h2">Make every recipe <span className="v4-magic">you save</span></h1>
      <p className="v5-pay__sub">Being good at cooking just got unfairly easy</p>
      <p className="v4-rating v5-pay__rating"><span className="v4-rating__top"><span className="v4-rating__stars" aria-label="4.7 out of 5">★★★★★</span> <b>4.7</b></span></p>
      <ul className="v5-pay__lines">{lines.map((l) => <li key={l}><span><Icon name="check" size={12} stroke={3.4} /></span>{l}</li>)}</ul>
      </div>
      <div className="v5-pay__plans">
      {plans.map((p) => (
        <button key={p.id} className={`v5-planrow ${p.id === plan ? 'on' : ''} ${p.tag ? 'v5-planrow--tag' : ''}`} onClick={() => { buzz(); setPlan(p.id); }}>
          {p.tag && <span className="v5-planrow__tag">{p.tag}</span>}
          <span className="v5-planrow__r" /><span className="v5-planrow__t"><b>{p.name}</b><small>{p.free ? <b className="v5-planrow__lead">{p.free} days free</b> : p.lead && <b className="v5-planrow__lead">{p.lead} first week</b>}{(p.lead || p.free) && <br />}{(p.lead || p.free) && 'then '}{p.strike && <><s>{p.strike}</s> </>}{p.sub}</small></span><span className="v5-planrow__d"><b>{p.day}</b><small>per day</small></span>
        </button>
      ))}
      <p className="v5-pay__terms v5-pay__promise">Cancel anytime. No hidden fees.</p>
      {error && <p className="v5-pay__error" role="alert">{error}</p>}
      </div>
      </div>
      {isC && <CMore a={a} trial={half === 'c' ? 'paid' : half === 'd' ? 'free' : null} />}
      <div className={`v5-pay__foot ${isC ? 'v6c-foot' : ''}`}>
      {/* Un pulsante solo (Jacopo, 7 dic sera): apre il modulo di Stripe con tutti i metodi attivi (Apple Pay, Google Pay, carta). */}
      {/* Con l'annuale di A il pulsante dice "Try for $2.99"; con gli altri piani "Pay" (Jacopo, 7 dic). */}
      <button className="v4-btn v5-apple" onClick={() => buy(plan, sel.today)} disabled={busy}>{busy ? 'Opening checkout…' : <><AppleLogo /> {sel.free ? 'Start my free trial' : sel.lead ? `Try for ${sel.lead}` : 'Pay'}</>}</button>
      <p className="v5-pay__billed">{sel.billed || sel.terms || sel.sub}</p>
      <p className="v4pw__links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
      </div>
      {sheets}
    </div>
  );
}

// ---------- paywall C (9 dic 2026, Jacopo) ----------
// Rifatto seguendo il reel "What would you rate your paywall out of 10?" (Instagram, charles.unemployed), poi corretto da Jacopo (9 dic sera):
//   in alto il titolo di B ("Make every recipe you save", gli piaceva di più) e al posto della data il conto, vero, di quanto
//   si risparmia cucinando a casa invece di ordinare; i risultati sono i quattro obiettivi della slide 1 (i problemi che risolviamo),
//   con quello scelto per primo; recensioni che non si fermano sotto il dito; risposte che convincono; prima schermata pulita
//   (titolo, risparmio, piani e pulsante: il resto parte sotto, scorrendo).
// Dal reel restano: mensile accanto all'annuale, "What people say", "What it costs", "Questions", "Cancel before … and pay
// nothing more" sopra il pulsante, pulsante nel colore del marchio sempre in vista.
// Il conto: un pasto a domicilio ~$21 (LendingTree; Forbes/Wellio: $20–30), uno fatto in casa ~$6 a porzione (USDA: $4–7),
// quindi ~$15 a persona per ogni cena cucinata invece che ordinata. Si contano 2 cene a settimana, per le persone per cui cucina.
const C_SAVE_PER_MEAL = 15;
const C_NIGHTS = 2;
const C_PEOPLE: Record<string, [number, string]> = { me: [1, ''], partner: [2, 'for the two of you'], family: [3, 'for your family'], friends: [2, 'for you and a friend'] };
const C_WINS: Record<string, [string, string]> = {
  saved: ['Cook the recipes you save', 'Your saved videos finally turn into dinners'],
  faster: ['Dinner done faster', 'Open it, follow along, eat. No pausing, no guessing'],
  takeout: ['Spend less on takeout', 'Cooking at home costs a fraction of delivery'],
  calm: ['Cooking without the stress', 'Every step waits for you, at your pace'],
};
const C_COST: [string, boolean, boolean, boolean][] = [
  ['Your saved videos, as recipes', true, false, false],
  ['Step by step, at your pace', true, false, false],
  ['Good for your wallet', true, false, false],
];
const day = (d: number) => { const x = new Date(); x.setDate(x.getDate() + d); return x; };
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', o);
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

function CMore({ a, trial }: { a: Answers; trial: 'paid' | 'free' | null }) {
  const ends = useMemo(() => fmt(day(trial === 'free' ? 3 : 7), { month: 'short', day: 'numeric' }), [trial]);
  const [open, setOpen] = useState<number | null>(null);
  const [people, forWho] = C_PEOPLE[a.cookFor || 'me'] || C_PEOPLE.me;
  const perYear = C_SAVE_PER_MEAL * C_NIGHTS * 52 * people;
  const order = ['saved', 'faster', 'takeout', 'calm'];
  const wins = a.goal && order.includes(a.goal) ? [a.goal, ...order.filter((g) => g !== a.goal)] : order;
  const faq: [string, string][] = [
    ['What do I get?', 'Every recipe you’ve saved, ready to cook: steps that wait for you, the exact amounts written out, and one grocery list for the week. Your saves finally turn into dinners.'],
    trial === 'free'
      ? ['What if I forget to cancel?', `Your first 3 days are free. Cancel before ${ends} in two taps and you pay nothing. If you keep it, it’s $49.99 a year, $0.14 a day, less than one delivery fee.`]
      : trial === 'paid'
      ? ['What if I forget to cancel?', `You’re only paying $0.99 to try it. Cancel before ${ends} in two taps and the $49.99 is never charged. And if you keep it, it’s $0.14 a day, less than one delivery fee.`]
      : ['What if I change my mind?', 'Cancel any time in two taps from Account. You keep Cherry until the end of the period you paid for. At $0.14 a day, it costs less than one delivery fee.'],
    ['How do I cancel?', 'In the app: Account, then Manage or cancel. Two taps. No emails, no calls, no questions.'],
    ['Is it for beginners?', 'It’s made for them. One step at a time, every amount written out, and the exact moment of the video for each step, on repeat.'],
    ['Does it work with my videos?', 'Yes. Paste a link from TikTok or Instagram and the recipe is ready in seconds.'],
    ['When will I see results?', 'Tonight. Pick one video you saved and you’ll be cooking it in minutes.'],
    ['What if I miss a day?', 'Nothing is lost. Your recipes and your list wait for you. No streaks, no guilt.'],
    ['Can I get a refund?', 'If something isn’t right, write to support@hellocherry.app. A real person reads every message and we’ll look at it fairly.'],
  ];
  return (
    <div className="v6c-more">
      <section className="v6c-sec v6c-sec--first">
        <div className="v6c-save">
          <p className="v6c-save__k">Cook {C_NIGHTS} takeout nights at home each week</p>
          <p className="v6c-save__v"><b>{money(perYear)}</b> a year</p>
          <p className="v6c-save__s">{forWho ? `That’s ${money(perYear / 12)} a month, ${forWho}` : `That’s ${money(perYear / 12)} a month back in your pocket`}</p>
        </div>
      </section>
      <section className="v6c-sec">
        <h2 className="v6c-h">What changes</h2>
        <ul className="v6c-wins">{wins.map((g) => <li key={g}><span><Icon name="check" size={12} stroke={3.4} /></span><p><b>{C_WINS[g][0]}</b>{C_WINS[g][1]}</p></li>)}</ul>
      </section>
      <section className="v6c-sec">
        <h2 className="v6c-h">What people say</h2>
        <p className="v4-rating v6c-rating"><span className="v4-rating__top"><span className="v4-rating__stars" aria-label="4.7 out of 5">★★★★★</span> <b>4.7</b></span></p>
        <Reviews className="v6c-reviews" />
      </section>
      <section className="v6c-sec">
        <h2 className="v6c-h">What it costs</h2>
        <div className="v6c-table" role="table">
          <div className="v6c-tr v6c-tr--head" role="row"><span role="columnheader" /><b className="v6c-us" role="columnheader">Cherry</b><b role="columnheader">Coffee</b><b role="columnheader">Takeout</b></div>
          <div className="v6c-tr" role="row"><span role="rowheader">Cost</span><b className="v6c-us">$0.14<small>a day</small></b><b>$5<small>a day</small></b><b>$21<small>a meal</small></b></div>
          {C_COST.map(([label, ...cols]) => (
            <div className="v6c-tr" role="row" key={label}><span role="rowheader">{label}</span>
              {cols.map((on, i) => <b key={i} className={i === 0 ? 'v6c-us' : ''}>{on ? <i className="v6c-yes"><Icon name="check" size={13} stroke={3.4} /></i> : <i className="v6c-no">–</i>}</b>)}
            </div>
          ))}
        </div>
        <p className="v6c-note">Delivery averages about $21 a meal; the same dinner cooked at home is about $6 a serving.</p>
      </section>
      <section className="v6c-sec">
        <h2 className="v6c-h">Questions</h2>
        <div className="v6c-faq">
          {faq.map(([q, ans], i) => (
            <div key={q} className={`v6c-q ${open === i ? 'on' : ''}`}>
              <button onClick={() => { buzz(); setOpen(open === i ? null : i); }} aria-expanded={open === i}><span>{q}</span><i>{open === i ? '×' : '+'}</i></button>
              {open === i && <p>{ans}</p>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------- utilità ----------
const AppleLogo = () => (<svg width="17" height="20" viewBox="0 0 17 20" aria-hidden="true"><path fill="#fff" d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.8 1.2 1.8 2.6 3.1 2.5 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.6-1-2.6-4.2zM11.6 3c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.1-.6 2.8-1.4z" /></svg>);
const TIKTOK_PATH = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
function TikTokLogo({ size = 26 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="-1 -1 26 26" aria-label="TikTok"><path d={TIKTOK_PATH} fill="#25F4EE" transform="translate(-0.9 -0.7)" /><path d={TIKTOK_PATH} fill="#FE2C55" transform="translate(0.9 0.7)" /><path d={TIKTOK_PATH} fill="#000" /></svg>);
}
function InstagramLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Instagram">
      <defs><radialGradient id="v5-ig" cx="30%" cy="107%" r="150%"><stop offset="0" stopColor="#FDF497" /><stop offset=".05" stopColor="#FDF497" /><stop offset=".45" stopColor="#FD5949" /><stop offset=".6" stopColor="#D6249F" /><stop offset=".9" stopColor="#285AEB" /></radialGradient></defs>
      <rect x="1" y="1" width="22" height="22" rx="6.5" fill="url(#v5-ig)" /><rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#fff" strokeWidth="1.9" />
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" strokeWidth="1.9" /><circle cx="16.4" cy="7.6" r="1.05" fill="#fff" />
    </svg>
  );
}


/** Il paywall da solo, su /app/join: chi torna da Stripe senza pagare, o chi ha un account senza abbonamento. */
export function JoinV6() {
  useFonts();
  const { user, entitled, ready } = useSession();
  const [, navigate] = useLocation();
  const preview = useMemo(() => isPreview(), []);
  const a = useMemo(loadAnswers, []);
  useEffect(() => { if (entitled && !preview) navigate('/'); }, [entitled]);
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content') || '';
    meta?.setAttribute('content', '#FFFFFF');
    document.body.style.background = '#FFFFFF';
    document.documentElement.style.background = '#FFFFFF';
    return () => { meta?.setAttribute('content', before); document.body.style.background = ''; document.documentElement.style.background = ''; };
  }, []);
  if (!ready) return null;
  if (!user && !preview) return <Redirect to="/start" />;
  return (
    <div className="v4 v5 v5--pay">
      <header className="v4-top" />
      <main className="v4-body"><Pay a={a} /></main>
    </div>
  );
}
