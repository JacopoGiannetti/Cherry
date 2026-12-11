import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocation } from 'wouter';
import '../../styles/flow-next.css';
import '../../styles/flow-v3.css';
import { Icon } from '../../components/Icon';
import { CookMode } from '../../components/CookMode';
import { PLATES, plate } from '../../components/Scenes';
import { useSession } from '../../lib/store';
import { getPreview, saveProfile, sendRegistrationEvent, startPreview } from '../../lib/api';
import { metaForServer, once, track } from '../../lib/meta';
import { takeNext } from '../../lib/next';
import { DEMO_URL, derive, hasFunnel, loadFunnel, saveFunnel, TAKEOUT_USD, type Funnel } from '../../lib/funnel';
import { journey } from '../../lib/journey';
import { ensureGuest } from '../../lib/auth';
import { isPreview } from '../../lib/preview';
import demoIg from '../../lib/demo-instagram.json';
import demoTt from '../../lib/demo-tiktok.json';
import type { Recipe } from '../../lib/types';
import { COOK_FOR, monthlySpend, nightOf, yearlyKept } from '../../lib/funnel-v3';
import { Chart, Head, Hello, Mirror, Nights, Proof, Receipt, Team, useCount, type Pick, type Picked, type Set } from './OnboardingNext';

// Onboarding v3 (IN PROVA, /app/start-v3, solo con la chiave d'anteprima).
// Un arco unico: specchio → dolore → svolta → futuro → impegno → prova → paywall.
// Tutto quello che l'utente risponde torna nel paywall (lib/funnel.ts → components/PaywallHero.tsx).
// Nessun numero inventato: le cifre sono le SUE risposte, dichiarate come stime.
//
//  hello     presentazione (come oggi)
//  saved     quante ne hai salvate (come oggi)
//  cooked    quante ne hai cucinate (come oggi)
//  reveal    "1 su N, non è colpa tua" (come oggi)
//  evening   DOLORE la serata: 6:47pm, il feed che scorre, l'ordine che parte
//  nights    quante sere vuoi cucinare (come oggi)
//  receipt   lo scontrino dell'asporto (come oggi)
//  lost      DOLORE i soldi: 12 scontrini, uno al mese, il totale di un anno
//  unmade    DOLORE il rimpianto: le salvate che diventano grigie
//  turn      SVOLTA "riavvolgi lo stesso martedì"
//  calm      FUTURO la stessa serata, con Cherry → come ti sentiresti
//  friends   FUTURO la chat del sabato → per chi cucini
//  chart     il grafico con i suoi numeri (come oggi)
//  identity  FUTURO da collezionista a cuoco (la carta si gira)
//  money     FUTURO i soldi che restano → per cosa
//  proof     recensioni (come oggi)
//  team      la nota del team (come oggi)
//  night     IMPEGNO la tua prima sera Cherry
//  platform  TikTok o Instagram? → si vede come funziona lì (loop o foto degli step)
//  paste     PROVA incolla un tuo video (o il nostro esempio, della sua piattaforma)
//  result    PROVA la tua ricetta pronta
//  account   salvala nel ricettario (→ paywall personalizzato)

const ALL = ['hello', 'saved', 'cooked', 'reveal', 'evening', 'nights', 'receipt', 'lost', 'unmade', 'turn', 'calm', 'friends', 'chart', 'identity', 'money', 'proof', 'team', 'night', 'platform', 'paste', 'result', 'account'] as const;
type Step = typeof ALL[number];
const MIRROR: Step[] = ['saved', 'cooked', 'reveal'];
const DARK: Step[] = ['hello', 'reveal', 'evening', 'unmade', 'turn'];
// Le stesse ricette che si vedono sul sito (Camembert Christmas Trees su TikTok, i ravioli con le pere su Instagram).
const DEMO: Partial<Funnel> = { recipe: demoTt as unknown as Recipe, url: (demoTt as any).sourceUrl || DEMO_URL, demo: true };
// L'esempio Instagram: niente video in loop, ogni step con la sua foto (com'è Cherry con i reel).
const DEMO_IG: Partial<Funnel> = { recipe: demoIg as unknown as Recipe, url: (demoIg as any).sourceUrl || undefined, demo: true };
const demoFor = (f: Funnel) => (f.usesOn === 'instagram' ? DEMO_IG : DEMO);
const EASE = [0.2, 0.8, 0.2, 1] as const;

const fmt = (n: number) => `$${n.toLocaleString('en-US')}`;
const clock = (mins: number) => `${Math.floor(mins / 60) - 12}:${String(mins % 60).padStart(2, '0')}`;
const buzz = (ms = 6) => navigator.vibrate?.(ms);

function answersOf(f: Funnel) {
  return {
    saved: f.saved, cooked: f.cooked, household: f.household, nights: f.nights, takeout: f.takeout,
    evening: f.evening, feel: f.feel, cookFor: f.cookFor, spendOn: f.spendOn, firstNight: f.firstNight, usesOn: f.usesOn,
    paste: f.recipe ? (f.demo ? 'demo' : 'own') : undefined,
  };
}

export function OnboardingV3() {
  const [, navigate] = useLocation();
  const { user, entitled, ready } = useSession();
  const preview = useMemo(() => isPreview(), []);
  const [f, setF] = useState<Funnel>(() => {
    const cur = hasFunnel() ? loadFunnel() : { ...loadFunnel(), saved: 10 };
    // Si riparte pulito sulle risposte nuove (una prova precedente non deve trapelare).
    return { ...cur, evening: undefined, feel: undefined, cookFor: undefined, spendOn: undefined, firstNight: undefined, usesOn: undefined, recipe: undefined, url: undefined, demo: undefined };
  });
  const d = derive(f);
  // Senza asporto non ci sono soldi da far vedere: le due scene dei soldi si saltano.
  const STEPS = useMemo(() => ALL.filter((s) => (s === 'lost' ? f.takeout > 0 : s === 'money' ? d.monthly > 0 : true)), [f.takeout, d.monthly]);
  const [name, setName] = useState<Step>(() => {
    const want = new URLSearchParams(location.search).get('step') as Step;
    return ALL.includes(want) ? want : 'hello';
  });
  const step = Math.max(0, STEPS.indexOf(name));
  const [dir, setDir] = useState(1);
  const [cooking, setCooking] = useState(false);
  const [picked, setPicked] = useState<Picked>({});
  const pick: Pick = (k) => setPicked((cur) => (cur[k] ? cur : { ...cur, [k]: true }));
  const scene = MIRROR.includes(name) ? 'mirror' : name;
  const set: Set = (patch) => setF((cur) => ({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) }));

  useEffect(() => { saveFunnel(f); }, [f]);
  const dark = DARK.includes(name);
  useEffect(() => {
    const color = dark ? '#1B1313' : name === 'account' ? '#FFFFFF' : '#F4EEE4';
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = { meta: meta?.getAttribute('content') || '', body: document.body.style.background, html: document.documentElement.style.background };
    meta?.setAttribute('content', color);
    document.body.style.background = color;
    document.documentElement.style.background = color;
    return () => { meta?.setAttribute('content', before.meta); document.body.style.background = before.body; document.documentElement.style.background = before.html; };
  }, [dark, name === 'account']);
  useEffect(() => { void journey('step', { id: name, answers: answersOf(f) }); }, [name]);
  // Chi ha già pagato non rifà l'onboarding.
  useEffect(() => { if (ready && user && entitled && !preview) navigate(takeNext() || '/'); }, [ready, user, entitled]);

  const go = (to: Step) => { setDir(STEPS.indexOf(to) >= step ? 1 : -1); setName(to); window.scrollTo(0, 0); };
  const next = () => go(STEPS[Math.min(STEPS.length - 1, step + 1)]);
  const back = () => go(STEPS[Math.max(0, step - 1)]);

  function finish() {
    if (user) {
      saveProfile({
        firstName: user.displayName?.split(' ')[0],
        household: String(f.household), cookingFrequency: String(f.nights),
        saveHabit: `${f.cooked}/${f.saved}`, completed: true,
      }).catch(() => {});
    }
    void journey('account', { answers: answersOf(f) });
    if (user && !user.isAnonymous && !preview) {
      void once(`reg-${user.uid}`, async () => {
        const id = `reg_${user.uid}`;
        const meta = await metaForServer(id);
        if (meta) void sendRegistrationEvent(meta, id);
        return track('CompleteRegistration', { status: true, content_name: 'Cherry account' }, id);
      });
    }
    navigate(preview ? '/join?preview' : '/join');
  }

  return (
    <div className={`flow nx v3 ${dark ? 'flow--dark' : ''} ${name === 'account' ? 'nx--white' : ''}`}>
      <header className="flow__top">
        {name === 'hello' || name === 'turn' ? <span className="nx-top__gap" /> : (
          <>
            <button className="flow__back" onClick={back} aria-label="Back"><Icon name="back" /></button>
            <div className="flow__bar" role="progressbar" aria-valuenow={step} aria-valuemax={STEPS.length - 1}>
              <i style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }} />
            </div>
          </>
        )}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={scene}
          className="flow__body"
          initial={{ opacity: 0, x: dir * 28 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -28 }}
          transition={{ duration: 0.26, ease: EASE }}
        >
          {scene === 'hello' && <Hello onNext={next} />}
          {scene === 'mirror' && <Mirror phase={name as 'saved' | 'cooked' | 'reveal'} f={f} set={set} picked={picked} pick={pick} onNext={next} />}
          {scene === 'evening' && <Evening f={f} set={set} onNext={next} />}
          {scene === 'nights' && <Nights f={f} set={set} picked={picked} pick={pick} onNext={next} />}
          {scene === 'receipt' && <Receipt f={f} set={set} picked={picked} pick={pick} onNext={next} />}
          {scene === 'lost' && <Lost f={f} onNext={next} />}
          {scene === 'unmade' && <Unmade f={f} onNext={next} />}
          {scene === 'turn' && <Turn onNext={next} />}
          {scene === 'calm' && <Calm f={f} set={set} onNext={next} />}
          {scene === 'friends' && <Friends f={f} set={set} onNext={next} />}
          {scene === 'chart' && <Chart f={f} onNext={next} />}
          {scene === 'identity' && <Identity f={f} onNext={next} />}
          {scene === 'money' && <Money f={f} set={set} onNext={next} />}
          {scene === 'proof' && <Proof onNext={next} />}
          {scene === 'team' && <Team onNext={next} />}
          {scene === 'night' && <Night f={f} set={set} onNext={next} />}
          {scene === 'platform' && <Platform f={f} set={set} onNext={next} />}
          {scene === 'paste' && <Paste f={f} set={set} onNext={next} />}
          {scene === 'result' && <Result f={f} onTry={() => setCooking(true)} onNext={next} onRedo={() => go('paste')} />}
          {scene === 'account' && <Account f={f} signedInAs={ready && user ? (user.displayName || user.email || 'you') : null} onContinue={finish} />}
        </motion.section>
      </AnimatePresence>

      {cooking && f.recipe && (
        <CookMode recipe={f.recipe} limit={f.demo ? undefined : 1} onClose={() => setCooking(false)} onDone={() => { setCooking(false); go('account'); }} onUnlock={() => { setCooking(false); go('account'); }} />
      )}
    </div>
  );
}

// ---------- Pezzi comuni ----------

function Cta({ children, onClick, disabled, sub }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; sub?: React.ReactNode }) {
  return (
    <div className="flow__cta">
      <button className="btn btn--cherry btn--block" onClick={onClick} disabled={disabled}>{children}</button>
      {sub}
    </div>
  );
}

/** Le risposte a scelta singola: si tocca, la scelta "si accende" con una molla. */
function Choices<T extends string>({ options, value, onPick, cols = 1, delay = 0 }: { options: { id: T; label: string; note?: string }[]; value?: T; onPick: (v: T) => void; cols?: number; delay?: number }) {
  return (
    <div className={`v3-choices v3-choices--${cols}`} role="radiogroup">
      {options.map((o, i) => {
        const on = value === o.id;
        return (
          <motion.button key={o.id} role="radio" aria-checked={on} className={`v3-choice ${on ? 'on' : ''}`} onClick={() => { buzz(); onPick(o.id); }}
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: delay + 0.06 * i, duration: 0.3, ease: EASE }} whileTap={{ scale: 0.97 }}>
            <span>{o.label}{o.note && <small>{o.note}</small>}</span>
            <i>{on && <motion.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 16 }}><Icon name="check" size={14} stroke={3.2} /></motion.span>}</i>
          </motion.button>
        );
      })}
    </div>
  );
}

/** Una riga che sale da sotto una maschera. */
const Rise = ({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) => (
  <span className="nx-mask"><motion.span initial={{ y: '112%' }} animate={{ y: 0 }} transition={{ duration: 0.75, delay, ease: EASE }}>{children}</motion.span></span>
);

// ---------- DOLORE 1: la serata ----------
const FEED_TITLES = ['Crispy garlic noodles', '15-min butter chicken', 'Viral feta pasta', 'Smash burger tacos', 'Hot honey salmon', 'Creamy tuscan gnocchi', 'Dumplings, from scratch', 'Spicy vodka rigatoni'];

function Evening({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  // Il tempo passa da solo: 6:47 → 7:12. Il feed scorre, a 7:12 parte l'ordine.
  const [t, setT] = useState(0);
  useEffect(() => { const id = setInterval(() => setT((x) => (x >= 25 ? x : x + 1)), 80); return () => clearInterval(id); }, []);
  const ordered = t >= 25;
  const scrolled = Math.round(t * 1.3);
  return (
    <>
      <p className="eyebrow flow__kicker">A weeknight, any weeknight</p>
      <h1 className="display v3-evening__title">
        <span className="num v3-clock">{clock(18 * 60 + 47 + t)}<small>pm</small></span>
        <em>{ordered ? 'Again.' : 'What’s for dinner?'}</em>
      </h1>
      <div className="v3-evening" aria-hidden="true">
        <div className="v3-phone">
          <div className="v3-phone__feed">
            {[...FEED_TITLES, ...FEED_TITLES].map((title, i) => (
              <div key={i} className="v3-reel">
                <img src={plate(PLATES[i % PLATES.length])} alt="" />
                <span className="v3-reel__save"><Icon name="heart" size={14} fill="currentColor" stroke={0} /></span>
                <b>{title}</b>
              </div>
            ))}
          </div>
          <AnimatePresence>
            {ordered && (
              <motion.div className="v3-notif" initial={{ y: -80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 22 }}>
                <span className="v3-notif__icon"><Icon name="cart" size={16} /></span>
                <span><b>You ordered takeout. Again.</b><small>${f.household * TAKEOUT_USD} · arriving in 45 min</small></span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="v3-evening__side">
          <div><span className="num">{scrolled}</span><small>recipes scrolled</small></div>
          <div><span className="num">0</span><small>cooked</small></div>
        </div>
      </div>
      {/* Le risposte arrivano solo dopo l'ordine: prima si deve vedere come finisce la serata. */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={ordered ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }} transition={{ delay: 0.6, duration: 0.35 }} style={{ pointerEvents: ordered ? 'auto' : 'none' }}>
        <p className="v3-q">How often is this <em className="voice">you?</em></p>
        <Choices cols={3} value={f.evening} onPick={(v) => set({ evening: v })}
          options={[{ id: 'rarely', label: 'Rarely' }, { id: 'some', label: 'Some nights' }, { id: 'most', label: 'Most nights' }]} />
      </motion.div>
      <Cta onClick={onNext} disabled={!f.evening}>{f.evening ? (f.evening === 'rarely' ? 'Continue' : 'Yeah. Continue') : 'Pick one'}</Cta>
    </>
  );
}

// ---------- DOLORE 2: un anno di asporto ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TILT = MONTHS.map((_, i) => ((i * 53) % 9) - 4);

function Lost({ f, onNext }: { f: Funnel; onNext: () => void }) {
  const month = monthlySpend(f);
  const [n, setN] = useState(0);
  useEffect(() => { const id = setInterval(() => setN((x) => (x >= 12 ? x : x + 1)), 190); return () => clearInterval(id); }, []);
  const total = useCount(month * n, 180);
  const done = n >= 12;
  return (
    <>
      <Head kicker="Now multiply it by twelve">That's <span className="v3-cherry">a year</span> of it.</Head>
      <div className="v3-pile" aria-hidden="true">
        {MONTHS.map((m, i) => (
          <div key={m} className="v3-pile__cell">
            {i < n && (
              <motion.div className="v3-slip" initial={{ y: -120, rotate: TILT[i] * 4, opacity: 0 }} animate={{ y: 0, rotate: TILT[i], opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}>
                <span>{m}</span><b>{fmt(month)}</b>
              </motion.div>
            )}
          </div>
        ))}
      </div>
      <div className="v3-total">
        <span className="num">{fmt(total)}</span>
        <motion.p initial={{ opacity: 0, y: 8 }} animate={done ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.4 }}>
          <b>gone on takeout this year.</b> Not on a trip. Not in savings. On dinners you didn't even love.
        </motion.p>
      </div>
      <p className="nx-hint v3-fine">From your answers: {f.takeout} night{f.takeout === 1 ? '' : 's'} a week, ${TAKEOUT_USD} a person.</p>
      <Cta onClick={onNext} disabled={!done}>Ouch. Keep going</Cta>
    </>
  );
}

// ---------- DOLORE 3: quelle che non assaggerai mai ----------
function Unmade({ f, onNext }: { f: Funnel; onNext: () => void }) {
  const d = derive(f);
  const cards = Math.min(24, Math.max(6, d.waiting));
  const [grey, setGrey] = useState(0);
  useEffect(() => {
    let id = 0;
    const start = window.setTimeout(() => { id = window.setInterval(() => setGrey((x) => (x >= cards ? x : x + 1)), 70); }, 700);
    return () => { clearTimeout(start); clearInterval(id); };
  }, [cards]);
  const n = useCount(d.waiting, 1400);
  return (
    <>
      <p className="eyebrow flow__kicker">And the ones you saved?</p>
      <h1 className="display v3-unmade__title"><span className="num">{n}{f.saved >= 500 ? '+' : ''}</span> dinners you'll never <em>taste.</em></h1>
      <div className="v3-grid" aria-hidden="true">
        {Array.from({ length: cards }).map((_, i) => (
          <motion.div key={i} className={`v3-grid__card ${i < grey ? 'is-grey' : ''}`} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.02 * i, duration: 0.3 }}>
            <img src={plate(PLATES[(i * 5) % PLATES.length])} alt="" />
            {i < grey && i % 4 === 1 && <motion.span className="v3-grid__stamp" initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>Someday</motion.span>}
          </motion.div>
        ))}
      </div>
      <motion.p className="v3-unmade__body" initial={{ opacity: 0 }} animate={{ opacity: grey >= cards ? 1 : 0 }} transition={{ duration: 0.5 }}>
        Each one looked amazing at 11pm. That's why you saved it.
      </motion.p>
      <Cta onClick={onNext} disabled={grey < cards}>Unless something changes</Cta>
    </>
  );
}

// ---------- SVOLTA ----------
function Turn({ onNext }: { onNext: () => void }) {
  const [t, setT] = useState(25);
  useEffect(() => {
    let id = 0;
    const wait = window.setTimeout(() => { id = window.setInterval(() => setT((x) => (x <= 0 ? 0 : x - 1)), 45); }, 500);
    return () => { clearTimeout(wait); clearInterval(id); };
  }, []);
  const back = t === 0;
  return (
    <div className="v3-turn">
      <div className="v3-turn__clock">
        <motion.span className="v3-turn__ring" animate={{ rotate: -720 }} transition={{ duration: 1.6, delay: 0.5, ease: [0.6, 0, 0.2, 1] }}><Icon name="refresh" size={30} stroke={2.4} /></motion.span>
        <span className="num">{clock(18 * 60 + 47 + t)}</span>
      </div>
      <h1 className="display v3-turn__title">
        <Rise delay={1.7}>Now replay</Rise>
        <Rise delay={1.85}>that same <em>Tuesday.</em></Rise>
      </h1>
      <motion.p className="v3-turn__sub" initial={{ opacity: 0 }} animate={{ opacity: back ? 1 : 0 }} transition={{ delay: 0.9, duration: 0.6 }}>Same fridge. Same saved folder. One difference.</motion.p>
      <motion.div className="flow__cta" initial={{ opacity: 0, y: 16 }} animate={back ? { opacity: 1, y: 0 } : {}} transition={{ delay: 1.6, duration: 0.5, ease: EASE }}>
        <button className="btn btn--cherry btn--block" onClick={onNext}><Icon name="play" fill="currentColor" size={16} /> Play it again</button>
      </motion.div>
    </div>
  );
}

// ---------- FUTURO 1: la stessa serata ----------
function Calm({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  // Emozioni, non funzioni: la stessa serata, raccontata da come ti senti. Chi non sa cos'è Cherry la capisce.
  const moments = [
    { t: '6:47', title: 'No more \u201cwhat do we eat?\u201d', note: 'Dinner is already decided: the recipe you saved.', art: <span className="plate v3-moment__plate"><img src={plate('v-fettuccine')} alt="" /></span> },
    { t: '7:00', title: 'You\u2019re never lost halfway through.', note: 'No pausing, no rewinding, no guessing what\u2019s next. You just follow along.', art: <span className="v3-steamy"><span className="plate"><img src={plate('v-curry')} alt="" /></span><i /><i /><i /></span> },
    { t: '7:30', title: 'It came out just like the video.', note: 'First try. And for the first time, you feel like a real cook.', art: <span className="v3-moment__wow"><Icon name="heart" size={22} fill="currentColor" stroke={0} /></span> },
  ];
  return (
    <>
      <Head kicker="Same Tuesday, with Cherry">Cooking stops being hard. <em>It gets fun.</em></Head>
      <ol className="v3-moments">
        {moments.map((m, i) => (
          <motion.li key={m.t} initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.35 + i * 0.55, duration: 0.45, ease: EASE }}>
            <span className="num v3-moments__t">{m.t}</span>
            <span className="v3-moments__dot" />
            <span className="v3-moments__copy"><b>{m.title}</b><small>{m.note}</small></span>
            {m.art}
          </motion.li>
        ))}
      </ol>
      <motion.p className="v3-q" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2 }}>How would that <em className="voice">feel?</em></motion.p>
      <Choices cols={2} delay={2.05} value={f.feel} onPick={(v) => set({ feel: v })}
        options={[{ id: 'calm', label: 'Calm' }, { id: 'proud', label: 'Proud' }, { id: 'relieved', label: 'Relieved' }, { id: 'shocked', label: 'Honestly? Shocked' }]} />
      <Cta onClick={onNext} disabled={!f.feel}>{f.feel ? 'I want that' : 'Pick one'}</Cta>
    </>
  );
}

// ---------- FUTURO 2: la chat del sabato ----------
const CHAT: { who: string; text?: string; photo?: boolean; me?: boolean }[] = [
  { who: 'You', photo: true, me: true },
  { who: 'Maya', text: 'WAIT you made this??' },
  { who: 'Jordan', text: 'ok who are you' },
  { who: 'Sam', text: 'send recipe pls 😭' },
  { who: 'Maya', text: 'dinner at yours saturday?' },
];

function Friends({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  const [n, setN] = useState(0);
  useEffect(() => { const id = setInterval(() => setN((x) => (x >= CHAT.length ? x : x + 1)), 650); return () => clearInterval(id); }, []);
  const typing = n < CHAT.length;
  return (
    <>
      <Head kicker="A few weeks in">Saturday. They ask for <em>the recipe.</em></Head>
      <div className="v3-chat" aria-hidden="true">
        <p className="v3-chat__head"><b>the group chat</b><small>4 people</small></p>
        <div className="v3-chat__body">
          <AnimatePresence initial={false}>
            {CHAT.slice(0, n).map((m, i) => (
              <motion.div key={i} layout className={`v3-msg ${m.me ? 'is-me' : ''}`} initial={{ opacity: 0, y: 14, scale: 0.92 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 26 }}>
                {!m.me && <small>{m.who}</small>}
                {m.photo ? <span className="v3-msg__photo"><img src={plate('v-dumplings')} alt="" /></span> : <span className="v3-msg__text">{m.text}</span>}
              </motion.div>
            ))}
          </AnimatePresence>
          {typing && n > 1 && <span className="v3-typing"><i /><i /><i /></span>}
        </div>
      </div>
      <p className="v3-q">Who'd you cook for <em className="voice">first?</em></p>
      <Choices cols={2} value={f.cookFor} onPick={(v) => set({ cookFor: v })}
        options={(Object.keys(COOK_FOR) as NonNullable<Funnel['cookFor']>[]).map((id) => ({ id, label: COOK_FOR[id].label }))} />
      <Cta onClick={onNext} disabled={!f.cookFor}>{f.cookFor ? 'Continue' : 'Pick one'}</Cta>
    </>
  );
}

// ---------- FUTURO 3: da collezionista a cuoco ----------
function Identity({ f, onNext }: { f: Funnel; onNext: () => void }) {
  const d = derive(f);
  const gain = Math.max(0, d.dinners - f.cooked);
  const [flip, setFlip] = useState(false);
  useEffect(() => { const t = setTimeout(() => setFlip(true), 1500); return () => clearTimeout(t); }, []);
  return (
    <>
      <Head kicker="The real change">From someone who saves recipes to someone who <em>cooks them.</em></Head>
      <button className="v3-flip" onClick={() => { buzz(); setFlip((x) => !x); }} aria-label="Flip the card">
        <motion.div className="v3-flip__inner" animate={{ rotateY: flip ? 180 : 0 }} transition={{ type: 'spring', stiffness: 70, damping: 13 }}>
          <div className="v3-card v3-card--front">
            <span className="v3-card__tag">Today</span>
            <b className="display">The Collector</b>
            <dl><div><dt className="num">{d.savedLabel}</dt><dd>saved</dd></div><div><dt className="num">{f.cooked}</dt><dd>cooked last month</dd></div></dl>
            <em className="voice">"I'll make it someday."</em>
          </div>
          <div className="v3-card v3-card--back">
            <span className="v3-card__tag">With Cherry</span>
            <b className="display">The Cook</b>
            <dl><div><dt className="num">{d.dinners}</dt><dd>dinners a month</dd></div><div><dt className="num">+{gain}</dt><dd>new dishes</dd></div></dl>
            <em className="voice">"I'm making it tonight."</em>
          </div>
        </motion.div>
      </button>
      <p className="nx-hint">Based on your answers. Tap the card to flip it.</p>
      <Cta onClick={onNext}>That's who I want to be</Cta>
    </>
  );
}

// ---------- FUTURO 4: i soldi che restano ----------
// Cosa farci con i soldi: le opzioni crescono con la cifra (300$ non è un viaggio, 5.000$ non è una padella).
function spendOptions(kept: number) {
  if (kept < 800) return [
    { id: 'date', label: 'A great dinner out, twice' },
    { id: 'tickets', label: 'Concert tickets' },
    { id: 'kitchen', label: 'A kitchen upgrade' },
    { id: 'keep', label: 'Just keep it' },
  ];
  if (kept < 2500) return [
    { id: 'weekend', label: 'A weekend away' },
    { id: 'phone', label: 'A new phone' },
    { id: 'gift', label: 'Spoil someone I love' },
    { id: 'savings', label: 'Straight to savings' },
  ];
  if (kept < 5000) return [
    { id: 'trip', label: 'A real vacation' },
    { id: 'laptop', label: 'A new laptop' },
    { id: 'debt', label: 'Pay off a card' },
    { id: 'savings', label: 'An emergency fund' },
  ];
  return [
    { id: 'trip', label: 'The trip of a lifetime' },
    { id: 'car', label: 'A down payment on a car' },
    { id: 'debt', label: 'Clear my debt' },
    { id: 'invest', label: 'Invest it' },
  ];
}

function Money({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  const d = derive(f);
  const kept = yearlyKept(f);
  const v = useCount(kept, 1300);
  const SPEND = spendOptions(kept);
  const fill = f.spendOn ? 0.86 : Math.min(0.86, (v / Math.max(1, kept)) * 0.6);
  return (
    <>
      <p className="eyebrow flow__kicker">Cook {d.swapped} of those takeout nights</p>
      <h1 className="display v3-money__title"><span className="num">{fmt(v)}</span> back this year.</h1>
      <div className="v3-jar" aria-hidden="true">
        <svg viewBox="0 0 160 170">
          <defs><clipPath id="v3jar"><path d="M30 40 h100 v6 c14 8 20 22 20 40 v54 c0 14 -10 24 -24 24 h-92 c-14 0 -24 -10 -24 -24 v-54 c0 -18 6 -32 20 -40 z" /></clipPath></defs>
          <g clipPath="url(#v3jar)">
            <motion.rect x="0" width="160" height="170" fill="#E8334A" initial={{ y: 170 }} animate={{ y: 170 - 130 * fill }} transition={{ type: 'spring', stiffness: 60, damping: 14 }} />
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <motion.circle key={k} r="9" cx={38 + k * 17} fill="#FFFCF7" opacity=".35" initial={{ cy: 190 }} animate={{ cy: 150 - 120 * fill + (k % 3) * 14 }} transition={{ delay: 0.2 + k * 0.08, type: 'spring', stiffness: 80, damping: 12 }} />
            ))}
          </g>
          <path d="M30 40 h100 v6 c14 8 20 22 20 40 v54 c0 14 -10 24 -24 24 h-92 c-14 0 -24 -10 -24 -24 v-54 c0 -18 6 -32 20 -40 z" fill="none" stroke="#1B1313" strokeWidth="4" />
          <rect x="24" y="22" width="112" height="20" rx="6" fill="#1B1313" />
        </svg>
        <AnimatePresence>{f.spendOn && <motion.span className="v3-jar__label" initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: -4 }} transition={{ type: 'spring', stiffness: 300, damping: 14 }}>{SPEND.find((s) => s.id === f.spendOn)?.label}</motion.span>}</AnimatePresence>
      </div>
      <p className="v3-q">What's it <em className="voice">for?</em></p>
      <Choices cols={2} value={f.spendOn} onPick={(v) => set({ spendOn: v })} options={SPEND} />
      <p className="nx-hint v3-fine">Estimate: ${TAKEOUT_USD} takeout vs about $6 cooked, per person.</p>
      <Cta onClick={onNext} disabled={!f.spendOn}>{f.spendOn ? 'Continue' : 'Pick one'}</Cta>
    </>
  );
}

// ---------- IMPEGNO: la prima sera ----------
function nextDays(n = 7) {
  const out: string[] = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return out;
}

function Night({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  const days = useMemo(() => nextDays(7), []);
  const chosen = nightOf(f.firstNight);
  return (
    <>
      <Head kicker="Make it real">Pick your first <em>Cherry night.</em></Head>
      <div className="v3-days" role="radiogroup" aria-label="First night">
        {days.map((iso, i) => {
          const n = nightOf(iso)!;
          const on = f.firstNight === iso;
          return (
            <motion.button key={iso} role="radio" aria-checked={on} className={`v3-day ${on ? 'on' : ''}`} onClick={() => { buzz(); set({ firstNight: iso }); }}
              initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }} whileTap={{ scale: 0.92 }}>
              <small>{i === 0 ? 'Today' : i === 1 ? 'Tmrw' : n.short}</small>
              <b className="num">{Number(iso.slice(8))}</b>
            </motion.button>
          );
        })}
      </div>
      <div className="v3-cal">
        <AnimatePresence mode="wait">
          {chosen ? (
            <motion.div key={f.firstNight} className="v3-cal__card" initial={{ opacity: 0, y: 30, rotate: -3 }} animate={{ opacity: 1, y: 0, rotate: -1.5 }} exit={{ opacity: 0, y: -20 }} transition={{ type: 'spring', stiffness: 220, damping: 18 }}>
              <span className="v3-cal__ring" /><span className="v3-cal__ring" />
              <small>{chosen.date} · 6:47pm</small>
              <b className="display">{chosen.day}</b>
              <p><Icon name="check" size={15} stroke={3} /> Dinner: one you saved{f.cookFor ? `, ${COOK_FOR[f.cookFor].paywall}` : ''}.</p>
              <motion.span className="v3-cal__stamp" initial={{ scale: 2, opacity: 0, rotate: 12 }} animate={{ scale: 1, opacity: 1, rotate: -8 }} transition={{ delay: 0.25, type: 'spring', stiffness: 400, damping: 14 }}>It's a date</motion.span>
            </motion.div>
          ) : (
            <motion.p key="empty" className="v3-cal__empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>Tap a day. We'll keep it for you.</motion.p>
          )}
        </AnimatePresence>
      </div>
      <Cta onClick={onNext} disabled={!chosen}>{chosen ? `${chosen.day} it is` : 'Pick a day'}</Cta>
    </>
  );
}

// ---------- TikTok o Instagram: come funziona lì ----------
const PLATFORMS: { id: NonNullable<Funnel['usesOn']>; label: string; note: string }[] = [
  { id: 'tiktok', label: 'Mostly TikTok', note: 'Each step loops its own moment of the video.' },
  { id: 'instagram', label: 'Mostly Instagram', note: 'Each step comes with photos from the reel.' },
  { id: 'both', label: 'Both, honestly', note: 'Loops on TikTok, step photos on Instagram.' },
];

function Platform({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  const show = f.usesOn === 'instagram' ? 'instagram' : 'tiktok';
  return (
    <>
      <Head kicker="One quick thing">Where do you save <em>recipes?</em></Head>
      <div className="v3-plat">
        <AnimatePresence mode="wait">
          <motion.div key={show} className="v3-plat__phone" initial={{ opacity: 0, y: 18, rotate: -2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.35, ease: EASE }}>
            <video src={`/assets/demo/clip-${show}.mp4?v=16`} poster={`/assets/demo/clip-${show}.jpg?v=16`} autoPlay muted loop playsInline />
          </motion.div>
        </AnimatePresence>
        <AnimatePresence mode="wait">
          <motion.p key={f.usesOn || 'none'} className="v3-plat__note" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
            {f.usesOn ? PLATFORMS.find((p) => p.id === f.usesOn)!.note : 'Pick one and see how Cherry cooks from it.'}
          </motion.p>
        </AnimatePresence>
      </div>
      <Choices value={f.usesOn} onPick={(v) => set({ usesOn: v })} options={PLATFORMS.map(({ id, label }) => ({ id, label }))} />
      <Cta onClick={onNext} disabled={!f.usesOn}>{f.usesOn ? 'Show me with my recipe' : 'Pick one'}</Cta>
    </>
  );
}

// ---------- PROVA 1: incolla un tuo video ----------
type Job = { state: 'idle' | 'working' | 'error'; stage: string; error?: string };

function Paste({ f, set, onNext }: { f: Funnel; set: Set; onNext: () => void }) {
  const [url, setUrl] = useState('');
  const [job, setJob] = useState<Job>({ state: 'idle', stage: '' });
  const [tab, setTab] = useState<'tiktok' | 'instagram'>(f.usesOn === 'instagram' ? 'instagram' : 'tiktok');
  const t0 = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const valid = /^https?:\/\/\S*(tiktok\.com|instagram\.com)\S*/i.test(url.trim());

  const fromClipboard = async () => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) setUrl(t);
    } catch { /* il browser non lo permette: si incolla a mano */ }
  };

  const run = async () => {
    buzz(10);
    t0.current = Date.now();
    setJob({ state: 'working', stage: 'reading' });
    try {
      const { id } = await startPreview(url.trim());
      const started = Date.now();
      const poll = async (): Promise<void> => {
        if (!alive.current) return;
        const r = await getPreview(id);
        if (r.status === 'done' && r.recipe) {
          set({ recipe: r.recipe, url: url.trim(), demo: false });
          setJob({ state: 'working', stage: 'done' });
          // Il lavoro si deve vedere: mai meno di ~7 secondi in tutto.
          setTimeout(() => alive.current && onNext(), Math.max(1200, BUILD_MS - (Date.now() - t0.current)));
          return;
        }
        if (r.status === 'error') throw new Error(r.error || "We couldn't read that video.");
        if (Date.now() - started > 120_000) throw new Error('This one is taking too long. Try another link, or use ours.');
        setJob({ state: 'working', stage: r.stage || 'reading' });
        setTimeout(() => { poll().catch((e) => alive.current && setJob({ state: 'error', stage: '', error: e.message })); }, 1500);
      };
      await poll();
    } catch (e: any) {
      setJob({ state: 'error', stage: '', error: e?.message || "We couldn't read that video." });
    }
  };

  const useOurs = () => {
    set(demoFor(f));
    setJob({ state: 'working', stage: 'demo' });
    setTimeout(() => alive.current && onNext(), BUILD_MS + 600);
  };

  if (job.state === 'working') return <Building stage={job.stage} />;

  const guide = tab === 'tiktok'
    ? ['Open a recipe you saved', 'Tap Share', 'Tap Copy link']
    : ['Open the reel you saved', 'Tap the paper plane', 'Tap Copy link'];

  return (
    <>
      <Head kicker={f.firstNight ? `For ${nightOf(f.firstNight)!.day}` : 'Your first one'}>Paste one you <em>saved.</em></Head>
      <p className="nx-lead">Any TikTok or Instagram recipe. Cherry watches it and writes it out, with every amount.</p>
      <div className="v3-guide">
        <div className="v3-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'tiktok'} className={tab === 'tiktok' ? 'on' : ''} onClick={() => setTab('tiktok')}>TikTok</button>
          <button role="tab" aria-selected={tab === 'instagram'} className={tab === 'instagram' ? 'on' : ''} onClick={() => setTab('instagram')}>Instagram</button>
        </div>
        <ol>
          {guide.map((g, i) => (
            <motion.li key={tab + i} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.08 * i }}>
              <span className="num">{i + 1}</span>{g}
              <Icon name={i === 0 ? 'play' : i === 1 ? 'share' : 'link'} size={16} />
            </motion.li>
          ))}
        </ol>
      </div>
      <div className={`v3-paste ${valid ? 'is-valid' : ''}`}>
        <Icon name="link" size={18} />
        <input inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={tab === 'instagram' ? 'instagram.com/reel/…' : 'tiktok.com/@…/video/…'} value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Video link" />
        {!url && <button className="v3-paste__btn" onClick={fromClipboard}><Icon name="paste" size={15} /> Paste</button>}
      </div>
      {job.state === 'error' && <p className="err" role="alert">{job.error}</p>}
      <Cta onClick={run} disabled={!valid} sub={<button className="flow__link" onClick={useOurs}>No link handy? Use one of ours</button>}>
        <Icon name="sparkle" size={17} /> Turn it into a recipe
      </Cta>
    </>
  );
}

/** Il lavoro che si vede: tre righe che si riempiono una dopo l'altra (~7 s), mai oltre la fase vera del server. */
const BUILD_MS = 7200;
function Building({ stage }: { stage: string }) {
  const rows = ['Watching the whole video', 'Writing out every amount', 'Splitting it into steps'];
  const cap = stage === 'done' || stage === 'demo' ? 3 : stage === 'watching' ? 1.9 : 0.9;
  const [p, setP] = useState(0);
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const byTime = ((t - start) / BUILD_MS) * 3;
      setP((x) => Math.max(x, Math.min(cap, byTime)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cap]);
  const pct = Math.min(100, Math.round((p / 3) * 100));
  return (
    <div className="v3-build">
      <div className="v3-build__ring">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" className="v3-build__track" /><circle cx="60" cy="60" r="52" className="v3-build__arc" style={{ strokeDashoffset: 327 - (327 * pct) / 100 }} /></svg>
        <span className="num">{pct}%</span>
      </div>
      <h1 className="display nx-q v3-build__title">Making it <em>cookable.</em></h1>
      <ul className="v3-build__rows">
        {rows.map((r, i) => {
          const v = Math.max(0, Math.min(1, p - i));
          return (
            <li key={r} className={v >= 1 ? 'is-done' : v > 0 ? 'is-on' : ''}>
              <span>{r}</span>
              <i><b style={{ width: `${v * 100}%` }} /></i>
              {v >= 1 && <motion.em initial={{ scale: 0 }} animate={{ scale: 1 }}><Icon name="check" size={12} stroke={3.4} /></motion.em>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- PROVA 2: la tua ricetta, pronta ----------
function Result({ f, onTry, onNext, onRedo }: { f: Funnel; onTry: () => void; onNext: () => void; onRedo: () => void }) {
  const r = f.recipe;
  const night = nightOf(f.firstNight);
  if (!r) return <Cta onClick={onRedo}>Paste a recipe</Cta>;
  const img = r.imageUrl || plate('v-fettuccine');
  const creator = r.creator?.handle ? `@${r.creator.handle.replace(/^@/, '')}` : r.platform === 'instagram' ? 'From Instagram · step photos' : 'From TikTok · steps loop';
  return (
    <>
      <motion.p className="eyebrow flow__kicker" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{f.demo ? 'Here’s one of ours' : 'From your saved folder'}</motion.p>
      <h1 className="display nx-q">It's <em>ready.</em></h1>
      <motion.article className="v3-recipe" initial={{ opacity: 0, y: 40, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 140, damping: 16, delay: 0.1 }}>
        <div className="v3-recipe__img"><img src={img} alt="" />
          {night && <motion.span className="v3-recipe__stamp" initial={{ scale: 2, opacity: 0, rotate: 14 }} animate={{ scale: 1, opacity: 1, rotate: 6 }} transition={{ delay: 0.6, type: 'spring', stiffness: 380, damping: 14 }}>{night.day}</motion.span>}
        </div>
        <div className="v3-recipe__body">
          <small>{creator}</small>
          <b className="display">{r.title}</b>
          <p className="v3-recipe__meta">
            <span><b className="num">{r.ingredients.length}</b> ingredients</span>
            <span><b className="num">{r.steps.length}</b> steps</span>
            {!!r.cookMinutes && <span><b className="num">{r.cookMinutes}</b> min</span>}
          </p>
          <ul className="v3-recipe__ing">
            {r.ingredients.slice(0, 3).map((g, i) => (
              <motion.li key={i} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 + 0.08 * i }}>
                <span>{g.name}</span><i /><b>{g.quantity || 'to taste'}</b>
              </motion.li>
            ))}
            {r.ingredients.length > 3 && <li className="is-more">+{r.ingredients.length - 3} more, all with amounts</li>}
          </ul>
        </div>
      </motion.article>
      <div className="flow__cta">
        <button className="btn btn--ink btn--block v3-try" onClick={onTry}><Icon name="play" fill="currentColor" size={15} /> {f.demo ? 'Open it in cook mode' : 'Try step 1 now'}</button>
        <button className="btn btn--cherry btn--block" onClick={onNext}>Save it to my cookbook</button>
      </div>
    </>
  );
}

// ---------- Salva nel ricettario ----------
// Dal 1 dic 2026 niente account prima di pagare: qui si entra come ospite (utente anonimo,
// lib/auth.ts ensureGuest) e si va dritti al paywall. L'email la chiede Stripe; dopo il
// pagamento si sceglie la password (Welcome). Chi è già dentro prosegue e basta.
function Account({ f, onContinue }: { f: Funnel; signedInAs?: string | null; onContinue: () => void }) {
  const night = nightOf(f.firstNight);
  const r = f.recipe;
  const { user, ready } = useSession();
  const [failed, setFailed] = useState(false);
  const went = useRef(false);
  useEffect(() => {
    if (!ready || went.current) return;
    if (user) { went.current = true; onContinue(); return; }
    ensureGuest().catch((e) => { console.warn('[guest]', e); setFailed(true); });
  }, [ready, user]);
  return (
    <div className="account nx-account v3-account">
      {r && (
        <motion.div className="v3-chip" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
          <span className="plate"><img src={r.imageUrl || plate('v-fettuccine')} alt="" /></span>
          <span><b>{r.title}</b><small>{night ? `${night.day} · 6:47pm` : 'Ready to cook'}</small></span>
          <Icon name="check" size={16} stroke={3} />
        </motion.div>
      )}
      <h1 className="display nx-q">Save it to your <em>cookbook.</em></h1>
      <p className="nx-lead">{night ? `So it's right there on ${night.day}, with the other ${Math.max(0, f.saved - 1)} waiting.` : 'So it’s there when you cook.'}</p>
      {failed
        ? <>
            <p className="err" role="alert">Something went wrong saving your plan.</p>
            <button className="btn btn--cherry btn--block nx-account__go" onClick={() => { setFailed(false); ensureGuest().catch(() => setFailed(true)); }}>Try again</button>
          </>
        : <p className="nx-lead" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span className="spinner" /> Saving your plan…</p>}
    </div>
  );
}
