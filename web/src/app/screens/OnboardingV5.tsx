import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import '../../styles/flow-v4.css';
import '../../styles/flow-v5.css';
import { Icon } from '../../components/Icon';
import { CookMode } from '../../components/CookMode';
import { Aisles, setChecked } from '../../components/Groceries';
import { mergeIntoList, minutes, section } from '../../lib/kitchen';
import { preload } from '../../lib/img';
import picks from '../../lib/onboarding-picks.json';
import type { GroceryList, Recipe } from '../../lib/types';

// Onboarding v6 (PROTOTIPO, 4 dic 2026 sera) su /app/start-v5: nessuna ad ci porta, niente Pixel, niente percorso,
// pagamento NON collegato. Ogni schermata ha una fonte: Jacopo, oppure uno dei 9 funnel visti dal vivo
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

const ALL = ['welcome', 'platform', 'cooked', 'identity', 'level', 's2', 's3', 'ob1', 's4', 's5', 's6', 'ob2', 'loop', 'list', 'book', 'build', 'plan', 'turn', 'pay'] as const;
type Step = typeof ALL[number];
const DARK: Step[] = ['ob1', 'ob2', 'plan'];
const DEMOS: Step[] = ['loop', 'list', 'book'];
const EASE = [0.2, 0.8, 0.2, 1] as const;
const buzz = (ms = 6) => navigator.vibrate?.(ms);

const PICKS: Recipe[] = (picks as unknown as Recipe[]).filter((r) => (r.segments?.length || 0) >= 2 && r.imageUrl);
// Le 3 ricette d'esempio delle demo: quelle con la foto di ogni step.
const DEMO: Recipe[] = ['Crispy Butter Chicken Tacos', 'Gnocchi alla Sorrentina', 'Creamy Coconut Noodles with Crispy Pork']
  .map((t) => PICKS.find((r) => r.title === t)).filter(Boolean) as Recipe[];
// Quante ne ha salvate: si ripete la sua risposta, mai un numero inventato.
const SAVED: Record<string, { label: string; phrase: string }> = { few: { label: 'Under 20', phrase: 'a few' }, lot: { label: '20 to 100', phrase: 'dozens of' }, tons: { label: '100+', phrase: 'more than 100' } };
const FRAMES = (r: Recipe) => (r.segments || []).slice(0, 4).map((g) => (((r as any).stepFrames || []).find((f: any) => f.step === (g.steps || [])[0] && f.frames?.[0])?.frames[0].url as string | undefined) || r.imageUrl || undefined);

const STATEMENTS: Record<string, { group: string; text: string; said: string }> = {
  s2: { group: 'My saved recipes', text: "I've scrolled my Saved folder for one recipe and given up", said: 'Recipes lost in Saved' },
  s3: { group: 'My saved recipes', text: 'When I cook from a video, I keep pausing and rewinding', said: 'Pausing and rewinding the video' },
  s4: { group: 'My groceries', text: 'I screenshot the ingredients or copy them into Notes', said: 'Ingredients in screenshots and notes' },
  s5: { group: 'My groceries', text: "I get home from the store and something's missing", said: 'Something always missing' },
  s6: { group: 'My groceries', text: 'I shop for one recipe at a time', said: 'One recipe, one trip' },
};
const LEVEL: Record<string, string> = { beginner: 'As a beginner', basics: 'Knowing the basics', confident: 'As a confident cook', chef: 'Even as the chef of the house' };

type Answers = { count?: string; platform?: string; cooked?: string; level?: string; yes: Record<string, boolean>; others?: boolean; oneTrip?: boolean };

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
  const [name, setName] = useState<Step>(() => {
    const want = new URLSearchParams(location.search).get('step') as Step;
    return ALL.includes(want) ? want : 'welcome';
  });
  const [dir, setDir] = useState(1);
  const [a, setA] = useState<Answers>({ yes: {} });
  const [cooking, setCooking] = useState(false);
  const step = ALL.indexOf(name);
  const dark = DARK.includes(name);
  const go = (to: Step) => { setDir(ALL.indexOf(to) >= step ? 1 : -1); setName(to); window.scrollTo(0, 0); };
  const next = () => go(ALL[Math.min(ALL.length - 1, step + 1)]);
  const back = () => go(name === 'plan' ? 'book' : ALL[Math.max(0, step - 1)]);
  const answer = (k: 'count' | 'platform' | 'cooked' | 'level') => (v: string) => { setA((x) => ({ ...x, [k]: v })); setTimeout(next, 260); };
  const say = (k: string, v: boolean) => { buzz(); setA((x) => ({ ...x, yes: { ...x.yes, [k]: v } })); setTimeout(next, 220); };
  const saved = SAVED[a.count || 'lot'];

  // Tutto ciò che si vedrà dopo si scarica subito: la pila della slide d'identità, le demo, i fotogrammi degli step.
  useEffect(() => { preload([...PICKS.slice(0, 5).map((p) => p.imageUrl), ...DEMO.map((p) => p.imageUrl), ...FRAMES(DEMO[0]), ...PICKS.map((p) => p.imageUrl)]); }, []);
  useEffect(() => {
    const color = cooking ? '#1B1313' : dark ? '#160C0E' : '#FFFFFF';
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content') || '';
    meta?.setAttribute('content', color);
    document.body.style.background = color;
    document.documentElement.style.background = color;
    return () => { meta?.setAttribute('content', before); document.body.style.background = ''; document.documentElement.style.background = ''; };
  }, [dark, cooking]);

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
          : name !== 'welcome' && name !== 'pay' && name !== 'turn' && <div className="v5-prog"><i style={{ width: `${Math.round((100 * step) / (ALL.length - 2))}%` }} /></div>}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main key={name} className="v4-body"
          initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -24 }}
          transition={{ duration: dark ? 0.45 : 0.24, ease: EASE }}>
          {name === 'welcome' && <Welcome value={a.count} onPick={answer('count')} />}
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
          {st && <Statement key={name} group={st.group} n={name === 's2' || name === 's4' ? 1 : name === 's3' || name === 's5' ? 2 : 3} of={name === 's2' || name === 's3' ? 2 : 3} lead={name === 's2' && a.level ? `${LEVEL[a.level]}, does this sound like you?` : 'Does this sound like you?'} text={st.text} value={a.yes[name]} onSay={(v) => say(name, v)} />}
          {name === 'ob1' && (
            <Obstacle name="Save-and-Forget" said={['s2', 's3'].filter((k) => a.yes[k]).map((k) => STATEMENTS[k].said)}
              what="Save-and-forget is when a recipe gets saved in the moment and never reaches the stove."
              why="It isn't motivation. A Saved folder is built for watching, not for cooking." onNext={next} />
          )}
          {name === 'ob2' && (
            <Obstacle name="The Scattered List" said={['s4', 's5', 's6'].filter((k) => a.yes[k]).map((k) => STATEMENTS[k].said)}
              what="The scattered list is when your ingredients live in captions, screenshots and your memory."
              why="Shop from three places and something always stays on the shelf." onNext={next} />
          )}
          {name === 'loop' && !cooking && <Loop recipe={DEMO[0]} onTry={() => { buzz(10); setCooking(true); }} onNext={next} />}
          {name === 'list' && <ListDemo onNext={next} />}
          {name === 'book' && <Book onNext={next} />}
          {name === 'build' && <Build onAnswer={(k, v) => setA((x) => ({ ...x, [k]: v }))} onDone={() => go('plan')} />}
          {name === 'plan' && <Plan a={a} saved={saved} onNext={next} />}
          {name === 'turn' && <Turn onNext={() => { buzz(10); next(); }} />}
          {name === 'pay' && <Pay a={a} />}
        </motion.main>
      </AnimatePresence>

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
function Welcome({ value, onPick }: { value?: string; onPick: (v: string) => void }) {
  return (
    <div className="v4-q v5-welcome">
      <Fade><div className="v4-brand"><img src="/assets/apple-touch-icon-v2.png" alt="" /><span>Cherry</span></div></Fade>
      <Fade delay={0.05}><h1 className="v4-h1 v5-h1">Cook every recipe <span className="v4-magic">you save</span></h1></Fade>
      <Fade delay={0.1}><p className="v5-quiz">1-minute quiz</p></Fade>
      <Fade delay={0.16}><p className="v5-ask">How many recipe videos have you saved?</p></Fade>
      <Options value={value} onPick={onPick} options={[['few', '📌', 'A few', 'Under 20'], ['lot', '📚', 'A lot', '20 to 100'], ['tons', '🤯', 'Too many to count', '100+']]} />
    </div>
  );
}

// ---------- reazione d'identità (idea di Jacopo) ----------
function Identity({ saved, onNext }: { saved: { label: string; phrase: string }; onNext: () => void }) {
  return (
    <TapAnywhere onNext={onNext} after={1.4}>
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-eyebrow">{saved.label} saved recipes say one thing</p></Fade>
        <Fade delay={0.1} className="v5-stack" y={20}>
          {PICKS.slice(0, 5).map((r, i) => <img key={r.id} src={r.imageUrl || undefined} alt="" style={{ ['--i' as any]: i }} />)}
        </Fade>
        <Fade delay={0.3}><h1 className="v4-serif">You love <span className="v4-magic">good food.</span></h1></Fade>
        <Fade delay={0.5}><p className="v4-serif-sub">If you had cooked them all, you'd have learned a lot. And your friends would call you <b className="v5-ink">the chef</b>.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- affermazione Nope / Yup (Rise) ----------
function Statement({ group, n, of, lead, text, value, onSay }: { group: string; n: number; of: number; lead: string; text: string; value?: boolean; onSay: (v: boolean) => void }) {
  return (
    <div className="v5-say">
      <div className="v5-say__mid">
        <p className="v4-eyebrow">{group} · {n} of {of}</p>
        <p className="v5-say__lead">{lead}</p>
        <div className="v5-say__card v4-card"><i>“</i><h1 className="v4-serif">{text}</h1></div>
        <div className="v5-say__btns">
          <button className={value === false ? 'on' : ''} onClick={() => onSay(false)}><span>👎</span>Nope</button>
          <button className={value === true ? 'on' : ''} onClick={() => onSay(true)}><span>👍</span>Yup</button>
        </div>
      </div>
    </div>
  );
}

// ---------- SCURO: il nome dell'ostacolo (Rise "SLEEP OBSTACLE") ----------
function Obstacle({ name, said, what, why, onNext }: { name: string; said: string[]; what: string; why: string; onNext: () => void }) {
  return (
    <TapAnywhere onNext={onNext} after={2}>
      <div className="v4-story v5-ob">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">Cooking obstacle</p></Fade>
        <Fade delay={0.1}><h1 className="v4-serif v5-ob__name"><span className="v4-magic">{name}</span></h1></Fade>
        <Fade delay={0.35}><p className="v5-ob__what">{what}</p></Fade>
        {said.length > 0 && (
          <Fade delay={0.6} className="v4-glass v5-ob__said">
            <p className="v4-glass__label">You said</p>
            {said.map((s, i) => (
              <motion.div key={s} className="v4-rig__row v4-rig__row--theirs" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.75 + i * 0.14 }}>
                <span><Icon name="check" size={15} stroke={3} /></span>{s}
              </motion.div>
            ))}
          </Fade>
        )}
        <Fade delay={1.3} className="v4-story__footwrap"><p className="v4-story__foot">{why}</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- DEMO 1: la dynamic view ----------
function Loop({ recipe: r, onTry, onNext }: { recipe: Recipe; onTry: () => void; onNext: () => void }) {
  const segs = (r.segments || []).slice(0, 4);
  const [on, setOn] = useState(0);
  useEffect(() => { const t = setInterval(() => setOn((x) => (x + 1) % Math.max(1, segs.length)), 2400); return () => clearInterval(t); }, [segs.length]);
  const frames = FRAMES(r);
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">The fix for save-and-forget</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">The video waits <span className="v4-magic">for you.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Every step of a saved video becomes a card. Its clip loops until you tap next. No pausing, no rewinding.</p></Fade>
      <Fade delay={0.18} className="v5-loopcard v4-card">
        <div className="v5-loopcard__video">
          {frames.map((u, i) => <img key={i} src={u} alt="" className={i === on ? 'on' : ''} />)}
          <span className="v5-loopcard__tag"><Icon name="refresh" size={12} /> Step {on + 1} on loop</span>
        </div>
        <ol className="v5-segs">
          {segs.map((g, i) => <li key={i} className={i === on ? 'on' : ''}><span>{i + 1}</span><b>{g.title || `Step ${i + 1}`}</b><em>{fmt(g.start)}</em></li>)}
        </ol>
      </Fade>
      <Fade delay={0.3}><p className="v5-example">Example: {r.title}, from @{r.creator?.handle?.replace(/^@/, '')}'s reel</p></Fade>
      <div className="v4-cta v4-cta--sticky v4-cta--two">
        <button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button>
        <button className="v5-skip" onClick={onTry}>See it live on the video</button>
      </div>
    </div>
  );
}

// ---------- DEMO 2: la lista della spesa vera (un assaggio: 3 corsie, 3 righe l'una) ----------
function ListDemo({ onNext }: { onNext: () => void }) {
  const full = useMemo(() => mergeIntoList(null, DEMO), []);
  const aisles = useMemo(() => new Set(full.items.map((i) => section(i.section).label)).size, [full]);
  const [list, setList] = useState<GroceryList>(() => {
    const by = new Map<string, { order: number; items: typeof full.items }>();
    for (const it of full.items) { const sc = section(it.section); const g = by.get(sc.label) || { order: sc.order, items: [] }; g.items.push(it); by.set(sc.label, g); }
    const top = [...by.values()].sort((x, y) => x.order - y.order).slice(0, 3);
    return { ...full, items: top.flatMap((g) => [...g.items].sort((x, y) => (x.name.length + x.quantity.length) - (y.name.length + y.quantity.length)).slice(0, 3)) };
  });
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">The fix for the scattered list</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">3 videos. <span className="v4-magic">One trip.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Every ingredient with its amount, sorted by aisle. Tap to tick.</p></Fade>
      <Fade delay={0.15} className="v5-stats">
        <div><b>{DEMO.length}</b><small>recipes</small></div><div><b>{full.items.length}</b><small>ingredients</small></div><div><b>{aisles}</b><small>aisles</small></div><div className="on"><b>1</b><small>list</small></div>
      </Fade>
      <Fade delay={0.2} className="v5-list">
        <Aisles list={list} onToggle={(item) => setList(setChecked(item.id, !item.checked)(list))} />
        <p className="v5-more">+ {full.items.length - list.items.length} more, in the same list</p>
      </Fade>
      <div className="v4-cta v4-cta--sticky"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button></div>
    </div>
  );
}

// ---------- DEMO 3: il ricettario ----------
const SHELVES: { id: string; emoji: string; name: string; test: (r: Recipe) => boolean }[] = [
  { id: 'all', emoji: '📚', name: 'All', test: () => true },
  { id: 'quick', emoji: '⚡', name: 'Under 20 min', test: (r) => !!r.cookMinutes && r.cookMinutes <= 20 },
  { id: 'pasta', emoji: '🍝', name: 'Pasta & noodles', test: (r) => /pasta|noodle|udon|gnocchi|ravioli|maniche|spaghetti/i.test(r.title) },
  { id: 'chicken', emoji: '🍗', name: 'Chicken', test: (r) => /chicken/i.test(r.title) },
  { id: 'festive', emoji: '🎄', name: 'Christmas', test: (r) => /christmas|holiday/i.test(r.title) },
];
function Book({ onNext }: { onNext: () => void }) {
  const [shelf, setShelf] = useState('all');
  const shown = PICKS.filter(SHELVES.find((s) => s.id === shelf)!.test);
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">Nothing lost in Saved</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">Every video you save, <span className="v4-magic">in one place.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Each recipe you add lands in your cookbook, ready to cook. Sort them your way, find one in a second.</p></Fade>
      <Fade delay={0.15} className="v5-shelves">
        {SHELVES.map((s) => <button key={s.id} className={`v5-shelf ${s.id === shelf ? 'on' : ''}`} onClick={() => { buzz(); setShelf(s.id); }}><span>{s.emoji}</span>{s.name}<em>{PICKS.filter(s.test).length}</em></button>)}
      </Fade>
      <motion.div layout className="v5-grid">
        <AnimatePresence mode="popLayout">
          {shown.map((r) => (
            <motion.div key={r.id} layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }} transition={{ duration: 0.25, ease: EASE }} className="v5-book">
              <span className="v5-book__img">{r.imageUrl && <img src={r.imageUrl} alt="" />}<i><Icon name="play" size={9} fill="currentColor" stroke={0} />{r.segments?.length}</i></span>
              <b>{r.title}</b><small>{[minutes(r.cookMinutes), r.cuisine].filter(Boolean).join(' · ')}</small>
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>
      <div className="v4-cta v4-cta--sticky"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Build my plan</button></div>
    </div>
  );
}

// ---------- caricamento con le domande in popup (Noom, Flo, Reframe) ----------
const ASKS: { at: number; k: 'others' | 'oneTrip'; q: string }[] = [
  { at: 0.34, k: 'others', q: 'Do you cook for someone else too?' },
  { at: 0.68, k: 'oneTrip', q: 'Do you like to shop once for the whole week?' },
];
function Build({ onAnswer, onDone }: { onAnswer: (k: 'others' | 'oneTrip', v: boolean) => void; onDone: () => void }) {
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
              <div><button onClick={() => { buzz(); onAnswer(ask.k, false); setAsked(asked + 1); }}>No</button><button className="on" onClick={() => { buzz(); onAnswer(ask.k, true); setAsked(asked + 1); }}>Yes</button></div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- SCURO: il tuo piano (Reframe) ----------
function Plan({ a, saved, onNext }: { a: Answers; saved: { label: string; phrase: string }; onNext: () => void }) {
  const plat = a.platform === 'tiktok' ? 'TikTok' : a.platform === 'both' ? 'Instagram and TikTok' : 'Instagram';
  const cooked = { none: 'cooked none of them', few: 'cooked one or two', some: 'cooked a handful', most: 'cooked most of them' }[a.cooked || 'few'];
  const before = Object.keys(STATEMENTS).filter((k) => a.yes[k]).map((k) => STATEMENTS[k].said).slice(0, 3);
  if (!before.length) before.push('Recipes waiting in Saved');
  const after = ['Each step loops on the video until you tap next', a.oneTrip ? 'One grocery list for the whole week, by aisle' : 'One grocery list, sorted by aisle', ...(a.others ? ['One list shared live with who you cook for'] : ['Every recipe in one cookbook'])];
  return (
    <div className="v4-story v5-plan">
      <Fade><p className="v4-eyebrow v4-eyebrow--dim">Your Cherry plan</p></Fade>
      <Fade delay={0.1}><h1 className="v4-serif">Your plan is <span className="v4-magic">ready.</span></h1></Fade>
      <Fade delay={0.3}><p className="v5-plan__p">You've saved {saved.phrase} recipes on {plat} and {cooked}. {LEVEL[a.level || 'basics']}, you don't need more recipes. You need the ones you saved to be cookable{a.others ? ', for you and the people you cook for' : ''}.</p></Fade>
      <div className="v4-rig">
        <Fade delay={0.6}><p className="v4-rig__label v4-rig__label--theirs">Before</p></Fade>
        {before.map((t, i) => <Fade key={t} delay={0.7 + 0.12 * i} y={6} className="v4-rig__row v4-rig__row--theirs"><span><Icon name="close" size={14} stroke={2.6} /></span>{t}</Fade>)}
        <Fade delay={1.1} y={0} className="v4-vs"><i /><b>THEN</b><i /></Fade>
        <Fade delay={1.25}><p className="v4-rig__label v4-rig__label--yours">With Cherry</p></Fade>
        {after.map((t, i) => <Fade key={t} delay={1.35 + 0.12 * i} y={6} className="v4-rig__row v4-rig__row--yours"><span><Icon name="check" size={15} stroke={3} /></span>{t}</Fade>)}
      </div>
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

// ---------- paywall (Rise, Reframe, Lasta) + downsell (Rise). Pagamento non collegato. ----------
const PLANS = [
  { id: 'w', name: '1 week', sub: '$2.99 first week, then $6.99/week', day: '$0.43' },
  { id: 'm', name: '1 month', sub: '$7.49 first month, then $14.99/month', day: '$0.25' },
  { id: 'q', name: '3 months', sub: '$19.99 first 3 months, then $29.99 every 3 months', day: '$0.22' },
];
function Pay({ a }: { a: Answers }) {
  const [plan, setPlan] = useState('m');
  const [sheet, setSheet] = useState<'down' | 'note' | null>(null);
  const sel = PLANS.find((p) => p.id === plan)!;
  const lines = useMemo(() => ['Every step looping on the video', a.oneTrip ? 'One grocery list for your whole week' : 'One grocery list, sorted by aisle', a.others ? 'A list you share with who you cook for' : 'Every recipe in your cookbook'], [a.oneTrip, a.others]);
  return (
    <div className="v5-pay">
      <button className="v5-pay__x" onClick={() => setSheet('down')} aria-label="Close"><Icon name="close" size={16} stroke={2.4} /></button>
      <p className="v4-eyebrow v5-center">Your plan is ready</p>
      <h1 className="v4-h2 v5-h2">Cook every recipe <span className="v4-magic">you saved</span></h1>
      <ul className="v5-pay__lines">{lines.map((l) => <li key={l}><span><Icon name="check" size={12} stroke={3.4} /></span>{l}</li>)}</ul>
      {PLANS.map((p) => (
        <button key={p.id} className={`v5-planrow ${p.id === plan ? 'on' : ''}`} onClick={() => { buzz(); setPlan(p.id); }}>
          <span className="v5-planrow__r" /><span className="v5-planrow__t"><b>{p.name}</b><small>{p.sub}</small></span><span className="v5-planrow__d"><b>{p.day}</b><small>per day</small></span>
        </button>
      ))}
      <p className="v5-pay__terms">{sel.sub}. Renews automatically until you cancel. Cancel anytime.</p>
      <button className="v4-btn v5-apple" onClick={() => setSheet('note')}><AppleLogo /> Pay</button>
      <button className="v5-skip" onClick={() => setSheet('note')}>Other ways to pay</button>
      <p className="v4pw__links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
      <AnimatePresence>
        {sheet && (
          <motion.div className="v5-sheetwrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSheet(null)}>
            <motion.div className="v5-sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ duration: 0.35, ease: EASE }} onClick={(e) => e.stopPropagation()}>
              {sheet === 'down' ? (
                <>
                  <p className="v4-eyebrow">Still not sure?</p>
                  <h2>Try your first week for $0.99</h2>
                  <p>One week, full access. Then $14.99/month until you cancel. Cancel anytime.</p>
                  <button className="v4-btn v5-apple" onClick={() => setSheet('note')}><AppleLogo /> Pay · $0.99</button>
                  <button className="v5-skip" onClick={() => setSheet(null)}>No thanks</button>
                </>
              ) : (
                <>
                  <p className="v4-eyebrow">Preview</p>
                  <h2>Payment isn't connected yet</h2>
                  <p>This is a preview of the new flow. Nothing was charged.</p>
                  <button className="v4-btn" onClick={() => setSheet(null)}>OK</button>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- utilità ----------
const fmt = (s?: number) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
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
