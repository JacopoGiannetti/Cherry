import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocation } from 'wouter';
import '../../styles/flow-v4.css';
import '../../styles/flow-v5.css';
import { Icon } from '../../components/Icon';
import { CookMode } from '../../components/CookMode';
import { Aisles, Progress, setChecked } from '../../components/Groceries';
import { mergeIntoList, minutes } from '../../lib/kitchen';
import { preload } from '../../lib/img';
import picks from '../../lib/onboarding-picks.json';
import type { GroceryList, Recipe } from '../../lib/types';

// Onboarding v5 (PROTOTIPO, 4 dic 2026): solo su /app/start-v5, nessuna ad ci porta, niente Pixel e niente percorso.
// Nasce dai 9 funnel web2app visti dal vivo (Obsidian "Funnel concorrenti web2app" e "Funnel v5 Cherry"):
//  - la prima schermata è già una domanda; le domande parlano di te e le reazioni riprendono le risposte;
//  - chi arriva dall'ad vuole capire cos'è, non mettersi a cucinare: il prodotto si mostra in 3 demo vere,
//    nell'ordine giusto (dynamic view → lista della spesa → ricettario), sulle ricette che sceglie lui;
//  - poi i 3 capitoli scuri (problema / cosa cambia / promessa) fatti con i suoi dati, "Here's how YOU", paywall.
// Stesso design system della v4 (ToneAdapt tradotto per Cherry): classi v4-* + poche aggiunte in flow-v5.css.

const ALL = ['welcome', 'count', 'platform', 'stack', 'who', 'hard', 'start', 'pick', 'build', 'loop', 'list', 'book', 'problem', 'different', 'promise', 'turn'] as const;
type Step = typeof ALL[number];
const DARK: Step[] = ['problem', 'different', 'promise'];
const QUESTIONS: Step[] = ['welcome', 'count', 'platform', 'who', 'hard'];
const DEMOS: Step[] = ['loop', 'list', 'book'];
const EASE = [0.2, 0.8, 0.2, 1] as const;
const buzz = (ms = 6) => navigator.vibrate?.(ms);

// Le ricette vere del ricettario di Jacopo; per le demo servono quelle con i passi sul video.
const PICKS: Recipe[] = (picks as unknown as Recipe[]).filter((r) => (r.segments?.length || 0) >= 2 && r.imageUrl);
const SAVED: Record<string, number> = { few: 15, lot: 60, tons: 150 };

type Answers = { habit?: string; count?: string; platform?: string; who?: string; hard?: string };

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
  const [, navigate] = useLocation();
  const [name, setName] = useState<Step>(() => {
    const want = new URLSearchParams(location.search).get('step') as Step;
    return ALL.includes(want) ? want : 'welcome';
  });
  const [dir, setDir] = useState(1);
  const [a, setA] = useState<Answers>({});
  const [chosen, setChosen] = useState<Recipe[]>([]);
  const [cooking, setCooking] = useState(false);
  const step = ALL.indexOf(name);
  const dark = DARK.includes(name);
  const go = (to: Step) => { setDir(ALL.indexOf(to) >= step ? 1 : -1); setName(to); window.scrollTo(0, 0); };
  const next = () => go(ALL[Math.min(ALL.length - 1, step + 1)]);
  const back = () => go(name === 'loop' || name === 'build' ? 'pick' : ALL[Math.max(0, step - 1)]);
  const answer = (k: keyof Answers) => (v: string) => { setA((x) => ({ ...x, [k]: v })); setTimeout(next, 260); };
  // Arrivando a metà (?step=...) senza scelte, si usano le prime tre.
  const week = chosen.length ? chosen : PICKS.slice(0, 3);
  const saved = SAVED[a.count || 'lot'];

  useEffect(() => { preload(PICKS.map((p) => p.imageUrl)); }, []);
  // Barra di stato e fondo dello stesso colore della schermata.
  useEffect(() => {
    const color = cooking ? '#1B1313' : dark ? '#160C0E' : '#FFFFFF';
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content') || '';
    meta?.setAttribute('content', color);
    document.body.style.background = color;
    return () => { meta?.setAttribute('content', before); document.body.style.background = ''; };
  }, [dark, cooking]);

  const qIndex = QUESTIONS.indexOf(name);
  const dIndex = DEMOS.indexOf(name);
  const sIndex = DARK.indexOf(name);
  return (
    <div className={`v4 v5 ${dark ? 'v4--dark' : ''} ${name === 'promise' ? 'v4--promise' : ''} v5--${name} ${cooking ? 'v4--cooking' : ''}`}>
      <header className="v4-top">
        {name !== 'welcome' && name !== 'build' && (
          <button className="v4-back" onClick={back} aria-label="Back"><Icon name="back" size={18} stroke={2.4} /></button>
        )}
        {qIndex > 0 && <div className="v4-dashes">{QUESTIONS.slice(1).map((q, i) => <i key={q} className={i < qIndex ? 'on' : ''} style={{ flexGrow: i === qIndex - 1 ? 2.4 : 1 }} />)}</div>}
        {dIndex >= 0 && <div className="v5-steps">{['Step by step', 'Groceries', 'Cookbook'].map((t, i) => <span key={t} className={i === dIndex ? 'on' : i < dIndex ? 'done' : ''}>{i < dIndex ? <Icon name="check" size={11} stroke={3.4} /> : i + 1} {t}</span>)}</div>}
        {sIndex >= 0 && <div className="v4-dots">{DARK.map((s, i) => <i key={s} className={i === sIndex ? 'on' : ''} />)}</div>}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main key={name} className="v4-body"
          initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -24 }}
          transition={{ duration: dark ? 0.45 : 0.24, ease: EASE }}>
          {name === 'welcome' && <Welcome value={a.habit} onPick={answer('habit')} />}
          {name === 'count' && (
            <Question title="How many recipe videos have you saved?" sub="Rough guess. Nobody's counting." value={a.count} onPick={answer('count')}
              options={[['few', '📌', 'A few', 'Under 20'], ['lot', '📚', 'A lot', '20 to 100'], ['tons', '🤯', 'Too many to count', '100+']]} />
          )}
          {name === 'platform' && (
            <Question title="Where do you save them?" sub="We'll start with recipes from there." value={a.platform} onPick={answer('platform')}
              options={[['instagram', <InstagramLogo />, 'Mostly Instagram'], ['tiktok', <TikTokLogo />, 'Mostly TikTok'], ['both', <span className="v4-logos"><InstagramLogo size={22} /><TikTokLogo size={22} /></span>, 'Both, honestly']]} />
          )}
          {name === 'stack' && <Stack saved={saved} habit={a.habit} onNext={next} />}
          {name === 'who' && (
            <Question title="Who do you cook for?" sub="So your grocery list works for your home." value={a.who} onPick={answer('who')}
              options={[['me', '🙋', 'Just me'], ['two', '💑', 'Me and my partner'], ['family', '👨‍👩‍👧', 'My family'], ['friends', '🍻', 'Friends, often']]} />
          )}
          {name === 'hard' && (
            <Question title="What's the hardest part?" sub="Of actually cooking a recipe you saved." value={a.hard} onPick={answer('hard')}
              options={[['shop', '🛒', 'Working out what to buy', 'Ingredients scattered across captions'], ['follow', '⏸️', 'Following the video while I cook', 'Pause, rewind, sticky fingers'], ['find', '🔎', 'Finding the recipe again', 'Lost somewhere in Saved'], ['decide', '🤔', 'Deciding what to make', 'Too many saved, no plan']]} />
          )}
          {name === 'start' && <Start onNext={next} />}
          {name === 'pick' && <Pick platform={a.platform} chosen={chosen} setChosen={setChosen} onNext={() => go('build')} />}
          {name === 'build' && <Build week={week} onDone={() => go('loop')} />}
          {name === 'loop' && !cooking && <Loop recipe={week[0]} onTry={() => { buzz(10); setCooking(true); }} onNext={next} />}
          {name === 'list' && <ListDemo week={week} who={a.who} onNext={next} />}
          {name === 'book' && <Book week={week} onNext={next} />}
          {name === 'problem' && <Problem saved={saved} onNext={next} />}
          {name === 'different' && <Different week={week} who={a.who} onNext={next} />}
          {name === 'promise' && <PromiseStep hard={a.hard} who={a.who} onNext={next} />}
          {name === 'turn' && <Turn week={week} onNext={() => { buzz(10); navigate('/join?preview'); }} />}
        </motion.main>
      </AnimatePresence>

      {cooking && <CookMode recipe={week[0]} bare onClose={() => { setCooking(false); go('list'); }} onDone={() => { setCooking(false); go('list'); }} />}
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

// ---------- 1. benvenuto = la prima domanda ----------
function Welcome({ value, onPick }: { value?: string; onPick: (v: string) => void }) {
  return (
    <div className="v4-q v5-welcome">
      <Fade><div className="v4-brand"><img src="/assets/apple-touch-icon-v2.png" alt="" /><span>Cherry</span></div></Fade>
      <Fade delay={0.05}><h1 className="v4-h1 v5-h1">Cook every recipe <span className="v4-magic">you save</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Steps on the video, one grocery list, one cookbook. Let's see what it does with yours.</p></Fade>
      <Fade delay={0.16}><p className="v5-ask">What happens to the recipe videos you save?</p></Fade>
      <Options value={value} onPick={onPick} options={[
        ['forget', '📌', 'I save them and forget them'],
        ['shots', '📸', 'I screenshot the ingredients'],
        ['pause', '⏸️', 'I cook with the video, pausing'],
        ['new', '✨', "I'm just starting to save them"],
      ]} />
    </div>
  );
}

// ---------- reazione con il suo numero ----------
function Stack({ saved, habit, onNext }: { saved: number; habit?: string; onNext: () => void }) {
  const years = saved >= 104 ? `${Math.round(saved / 52)} years` : saved >= 52 ? 'a whole year' : `${saved} weeks`;
  const line = habit === 'shots' ? 'Plus the screenshots of the ingredients, somewhere in your camera roll.'
    : habit === 'pause' ? 'Each one cooked with a hand on the pause button.'
    : habit === 'new' ? 'And the pile only grows from here.'
    : 'Most of them never make it to the stove.';
  return (
    <TapAnywhere onNext={onNext} after={1.2}>
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-eyebrow">Your saved folder</p></Fade>
        <Fade delay={0.1} className="v5-stack" y={20}>
          {PICKS.slice(0, 5).map((r, i) => <img key={r.id} src={r.imageUrl || undefined} alt="" style={{ ['--i' as any]: i }} />)}
          <b>~{saved}</b>
        </Fade>
        <Fade delay={0.3}><h1 className="v4-serif">recipes waiting in your phone.</h1></Fade>
        <Fade delay={0.5}><p className="v4-serif-sub">Cook one a week and that's <b className="v5-ink">{years} of dinners</b> you already picked. {line}</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- stacco ----------
function Start({ onNext }: { onNext: () => void }) {
  return (
    <TapAnywhere onNext={onNext} after={1.1}>
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-eyebrow">Your week</p></Fade>
        <Fade delay={0.12}><h1 className="v4-serif">Start with your week.</h1></Fade>
        <Fade delay={0.3}><p className="v4-serif-sub">Pick up to 3 dinners you'd make. We'll show you what Cherry does with them: the steps, the shopping, the cookbook.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- scegli fino a 3 ricette ----------
function Pick({ platform, chosen, setChosen, onNext }: { platform?: string; chosen: Recipe[]; setChosen: (r: Recipe[]) => void; onNext: () => void }) {
  const list = useMemo(() => (platform === 'tiktok' || platform === 'instagram'
    ? [...PICKS.filter((p) => p.platform === platform), ...PICKS.filter((p) => p.platform !== platform)] : PICKS), [platform]);
  const toggle = (r: Recipe) => {
    buzz();
    if (chosen.some((c) => c.id === r.id)) setChosen(chosen.filter((c) => c.id !== r.id));
    else if (chosen.length < 3) setChosen([...chosen, r]);
  };
  return (
    <div className="v4-pick">
      <h1 className="v4-h2">Pick up to 3 dinners</h1>
      <p className="v4-lead">Real videos from {platform === 'tiktok' ? 'TikTok' : platform === 'instagram' ? 'Instagram' : 'TikTok and Instagram'} creators.</p>
      <p className="v4-label"><span>🍽️</span> Ready to try</p>
      <div className="v4-covers">
        {list.map((r, i) => {
          const n = chosen.findIndex((c) => c.id === r.id);
          return (
            <motion.button key={r.id} className={`v4-cover ${n >= 0 ? 'on' : ''}`} onClick={() => toggle(r)}
              initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04, duration: 0.35, ease: EASE }} whileTap={{ scale: 0.97 }}>
              {r.imageUrl && <img src={r.imageUrl} alt="" loading={i > 5 ? 'lazy' : undefined} />}
              <span className="v4-cover__badge">{r.platform === 'instagram' ? 'Instagram' : 'TikTok'}</span>
              <span className="v4-cover__copy"><b>{r.title}</b><small>{minutes(r.cookMinutes) || ''} · {r.ingredients.length} ingredients</small></span>
              {n >= 0 && <span className="v4-cover__check">{n + 1}</span>}
            </motion.button>
          );
        })}
      </div>
      <div className="v4-cta v4-cta--sticky">
        <button className="v4-btn" disabled={!chosen.length} onClick={() => { buzz(10); onNext(); }}>
          {chosen.length ? `Make ${chosen.length === 1 ? 'it' : `these ${chosen.length}`} cookable` : 'Pick a dinner'}
        </button>
      </div>
    </div>
  );
}

// ---------- il lavoro che si vede ----------
function Build({ week, onDone }: { week: Recipe[]; onDone: () => void }) {
  const ings = week.reduce((n, r) => n + r.ingredients.length, 0);
  const steps = week.reduce((n, r) => n + r.steps.length, 0);
  const STAGES = [
    { label: `Watching ${week.length === 1 ? 'the video' : `${week.length} videos`}`, line: 'Finding where every step starts…' },
    { label: 'Reading the amounts', line: `Writing out ${ings} ingredients…` },
    { label: 'Splitting into steps', line: `${steps} steps, each on its moment of the video…` },
    { label: 'Building your list', line: 'One grocery list, sorted by aisle…' },
  ];
  const [p, setP] = useState(0);
  useEffect(() => {
    const t0 = performance.now(); let raf = 0;
    const tick = (t: number) => { const v = Math.min(1, (t - t0) / 6000); setP(v); if (v < 1) raf = requestAnimationFrame(tick); else setTimeout(onDone, 450); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const at = Math.min(STAGES.length - 1, Math.floor(p * STAGES.length));
  return (
    <div className="v4-build">
      <div className="v5-fanout">
        {week.map((r, i) => (
          <motion.img key={r.id} src={r.imageUrl || undefined} alt="" style={{ zIndex: 3 - i }}
            initial={{ opacity: 0, y: 20, rotate: 0 }} animate={{ opacity: 1, y: 0, rotate: (i - (week.length - 1) / 2) * 9, x: (i - (week.length - 1) / 2) * 52 }}
            transition={{ delay: 0.1 + i * 0.12, type: 'spring', stiffness: 160, damping: 18 }} />
        ))}
      </div>
      <div className="v4-build__progress">
        <p className="v4-eyebrow">{STAGES[at].label}</p>
        <AnimatePresence mode="wait">
          <motion.p key={at} className="v4-build__line" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{STAGES[at].line}</motion.p>
        </AnimatePresence>
        <div className="v4-bar"><i style={{ width: `${Math.round(p * 100)}%` }} /></div>
      </div>
    </div>
  );
}

// ---------- DEMO 1: la dynamic view ----------
function Loop({ recipe: r, onTry, onNext }: { recipe: Recipe; onTry: () => void; onNext: () => void }) {
  const segs = (r.segments || []).slice(0, 4);
  // Lo step attivo avanza da solo, come se qualcuno toccasse "next": la clip di quello step, poi il successivo.
  const [on, setOn] = useState(0);
  useEffect(() => { const t = setInterval(() => setOn((x) => (x + 1) % Math.max(1, segs.length)), 2400); return () => clearInterval(t); }, [segs.length]);
  const frame = ((r as any).stepFrames || []).find((f: any) => f.step === (segs[on]?.steps || [])[0] && f.frames?.[0])?.frames[0].url as string | undefined;
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">Step by step, on the video</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">The video waits <span className="v4-magic">for you.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Every step of {r.creator?.handle ? `@${r.creator.handle.replace(/^@/, '')}'s` : 'the'} video becomes a card. The clip of that step loops until you tap next.</p></Fade>
      <Fade delay={0.18} className="v5-loopcard v4-card">
        <button className="v5-loopcard__video" onClick={onTry} aria-label="Try it">
          <AnimatePresence mode="wait"><motion.img key={frame || r.imageUrl || ''} src={frame || r.imageUrl || undefined} alt="" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} /></AnimatePresence>
          <span className="v5-loopcard__play"><Icon name="play" size={22} fill="currentColor" stroke={0} /></span>
          <span className="v5-loopcard__tag"><Icon name="refresh" size={12} /> Step {on + 1} on loop</span>
        </button>
        <ol className="v5-segs">
          {segs.map((g, i) => (
            <li key={i} className={i === on ? 'on' : ''}>
              <span>{i + 1}</span><b>{g.title || `Step ${i + 1}`}</b><em>{fmt(g.start)}</em>
            </li>
          ))}
        </ol>
      </Fade>
      <div className="v4-cta v4-cta--sticky v4-cta--two">
        <button className="v4-btn" onClick={onTry}><Icon name="play" size={16} fill="currentColor" stroke={0} /> Try it on this recipe</button>
        <button className="v5-skip" onClick={onNext}>Next: the groceries</button>
      </div>
    </div>
  );
}

// ---------- DEMO 2: la lista della spesa vera (corsie, unione, spunta) ----------
function ListDemo({ week, who, onNext }: { week: Recipe[]; who?: string; onNext: () => void }) {
  const [list, setList] = useState<GroceryList>(() => mergeIntoList(null, week));
  const merged = list.items.filter((i) => i.recipeIds.length > 1).length;
  const people = who === 'two' ? 'your partner' : who === 'family' ? 'your family' : who === 'friends' ? 'a friend' : null;
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">One grocery list</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">{week.length > 1 ? `${week.length} videos.` : 'One video.'} <span className="v4-magic">One trip.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Every ingredient, with its amount, sorted by aisle{merged ? `. ${merged} shared between recipes, added up` : ''}. Tap to tick.</p></Fade>
      <Fade delay={0.15} className="v5-recipes">{week.map((r) => <span key={r.id} className="v4-chip"><img src={r.imageUrl || undefined} alt="" /><em>{r.title}</em></span>)}</Fade>
      <Fade delay={0.2} className="v5-list">
        <Progress list={list} />
        <Aisles list={list} onToggle={(item) => setList(setChecked(item.id, !item.checked)(list))} />
      </Fade>
      {people && (
        <Fade delay={0.3} className="v5-share v4-card">
          <span><Icon name="people" size={18} /></span>
          <p><b>Shop with {people}</b>Send one link. You both tick the same list, live.</p>
        </Fade>
      )}
      <div className="v4-cta v4-cta--sticky"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Next: your cookbook</button></div>
    </div>
  );
}

// ---------- DEMO 3: il ricettario ----------
const SHELVES: { id: string; emoji: string; name: string; test: (r: Recipe) => boolean }[] = [
  { id: 'quick', emoji: '⚡', name: 'Under 20 min', test: (r) => !!r.cookMinutes && r.cookMinutes <= 20 },
  { id: 'pasta', emoji: '🍝', name: 'Pasta & noodles', test: (r) => /pasta|noodle|udon|gnocchi|ravioli|maniche|spaghetti/i.test(r.title) },
  { id: 'chicken', emoji: '🍗', name: 'Chicken', test: (r) => /chicken/i.test(r.title) },
  { id: 'festive', emoji: '🎄', name: 'Christmas', test: (r) => /christmas|holiday/i.test(r.title) },
];
function Book({ week, onNext }: { week: Recipe[]; onNext: () => void }) {
  const [shelf, setShelf] = useState('week');
  const ids = new Set(week.map((r) => r.id));
  const shelves = [{ id: 'week', emoji: '🗓️', name: 'This week', test: (r: Recipe) => ids.has(r.id) }, { id: 'all', emoji: '📚', name: 'All', test: () => true }, ...SHELVES];
  const cur = shelves.find((s) => s.id === shelf)!;
  const shown = PICKS.filter(cur.test);
  return (
    <div className="v5-demo">
      <Fade><p className="v4-eyebrow v5-center">Your cookbook</p></Fade>
      <Fade delay={0.05}><h1 className="v4-h2 v5-h2">Every video you save, <span className="v4-magic">in one place.</span></h1></Fade>
      <Fade delay={0.1}><p className="v4-lead">Every reel you add lands here, ready to cook. Sort them your way.</p></Fade>
      <Fade delay={0.15} className="v5-shelves">
        {shelves.map((s) => (
          <button key={s.id} className={`v5-shelf ${s.id === shelf ? 'on' : ''}`} onClick={() => { buzz(); setShelf(s.id); }}>
            <span>{s.emoji}</span>{s.name}<em>{PICKS.filter(s.test).length}</em>
          </button>
        ))}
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
      <div className="v4-cta v4-cta--sticky"><button className="v4-btn" onClick={() => { buzz(10); onNext(); }}>Continue</button></div>
    </div>
  );
}

// ---------- SCURO 1: il problema, con i suoi numeri ----------
function Problem({ saved, onNext }: { saved: number; onNext: () => void }) {
  const theirs = [{ icon: 'flag', text: `~${saved} videos lost in Saved` }, { icon: 'list', text: 'Ingredients scattered across captions' }, { icon: 'play', text: 'Steps that fly by while you cook' }];
  const yours = [{ icon: 'cart', text: 'One list for the week, by aisle' }, { icon: 'refresh', text: 'Each step waiting for you' }, { icon: 'book', text: 'Every recipe, findable in a second' }];
  return (
    <TapAnywhere onNext={onNext} after={2.6}>
      <div className="v4-story">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">The problem</p></Fade>
        <Fade delay={0.1}><h1 className="v4-serif">Saved isn't cooked.</h1></Fade>
        <div className="v4-rig">
          <Fade delay={0.45}><p className="v4-rig__label v4-rig__label--theirs">Your saved videos give you</p></Fade>
          {theirs.map((t, i) => <Fade key={t.text} delay={0.55 + 0.12 * i} y={6} className="v4-rig__row v4-rig__row--theirs"><span><Icon name={t.icon} size={16} /></span>{t.text}</Fade>)}
          <Fade delay={1.0} y={0} className="v4-vs"><i /><b>VS</b><i /></Fade>
          <Fade delay={1.2}><p className="v4-rig__label v4-rig__label--yours">Your week needs</p></Fade>
          {yours.map((t, i) => <Fade key={t.text} delay={1.3 + 0.12 * i} y={6} className="v4-rig__row v4-rig__row--yours"><span><Icon name={t.icon} size={16} /></span>{t.text}</Fade>)}
        </div>
        <Fade delay={1.9} className="v4-story__footwrap"><p className="v4-story__foot">A video is made to be watched. Not cooked from. Yet.</p></Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- SCURO 2: cosa cambia ----------
function Different({ week, who, onNext }: { week: Recipe[]; who?: string; onNext: () => void }) {
  const rows: [string, string, string][] = [
    ['Ingredients', 'In a caption', 'One list, by aisle'],
    ['Shopping', 'Recipe by recipe', week.length > 1 ? `${week.length} recipes, one trip` : 'One trip, nothing missing'],
    ['Steps', 'Gone in a blink', 'Loop till you tap next'],
    ['Next week', 'Lost in Saved', 'In your cookbook'],
  ];
  if (who && who !== 'me') rows.push(['Together', 'Screenshots in a chat', 'One live list']);
  return (
    <TapAnywhere onNext={onNext} after={2.2}>
      <div className="v4-story">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">What's different</p></Fade>
        <Fade delay={0.05}><h1 className="v4-serif v5-serif-s">Same videos. A different week.</h1></Fade>
        <Fade delay={0.1} className="v4-glass v4-table">
          <div className="v4-table__head"><span /><b className="v4-legend--theirs">Saved video</b><b className="v4-legend--yours">With Cherry</b></div>
          {rows.map(([what, x, y], i) => (
            <motion.div key={what} className="v4-table__row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 + i * 0.16 }}>
              <span>{what}</span><em>{x}</em><strong>{y}</strong>
            </motion.div>
          ))}
        </Fade>
      </div>
    </TapAnywhere>
  );
}

// ---------- SCURO 3: la promessa (prima ciò che gli pesa di più) ----------
function PromiseStep({ hard, who, onNext }: { hard?: string; who?: string; onNext: () => void }) {
  const top = hard === 'decide' ? 'find' : hard;
  const items = [
    { k: 'follow', icon: 'refresh', title: 'Each step loops on the video', note: 'It waits until you tap next' },
    { k: 'shop', icon: 'cart', title: 'One grocery list for the week', note: 'Every amount, sorted by aisle' },
    { k: 'find', icon: 'book', title: 'Every video in your cookbook', note: 'Add a reel, it lands there, sorted your way' },
    ...(who && who !== 'me' ? [{ k: 'two', icon: 'people', title: 'Shop together', note: 'One list, ticked live by both' }] : []),
  ].sort((x, y) => (y.k === top ? 1 : 0) - (x.k === top ? 1 : 0));
  return (
    <TapAnywhere onNext={onNext} after={2.4}>
      <div className="v4-story v4-story--promise">
        <Fade><p className="v4-eyebrow v4-eyebrow--dim">The promise</p></Fade>
        <Fade delay={0.1}><h1 className="v4-serif">We make it <span className="v4-magic">cookable.</span></h1></Fade>
        <Fade delay={0.45} className="v4-glass v4-paced">
          {items.map((it, i) => (
            <motion.div key={it.k} className="v4-promise__row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 + i * 0.16 }}>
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
function Turn({ week, onNext }: { week: Recipe[]; onNext: () => void }) {
  return (
    <div className="v4-turn">
      <div className="v4-story v4-story--light">
        <Fade><p className="v4-turn__kicker">Now… your turn.</p></Fade>
        <Fade delay={0.15}><h1 className="v4-serif v4-turn__title">Here's how <span className="v4-magic v4-turn__you">YOU</span> cook {week.length > 1 ? 'them' : 'it'}.</h1></Fade>
        <Fade delay={0.4} className="v5-turnchips">
          {week.map((r) => <p key={r.id} className="v4-chip v4-turn__chip"><img src={r.imageUrl || undefined} alt="" />{r.title}</p>)}
        </Fade>
      </div>
      <div className="v4-cta"><button className="v4-btn" onClick={onNext}>Cook my week</button></div>
    </div>
  );
}

// ---------- utilità ----------
const fmt = (s?: number) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);

const TIKTOK_PATH = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
function TikTokLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-1 -1 26 26" aria-label="TikTok">
      <path d={TIKTOK_PATH} fill="#25F4EE" transform="translate(-0.9 -0.7)" /><path d={TIKTOK_PATH} fill="#FE2C55" transform="translate(0.9 0.7)" /><path d={TIKTOK_PATH} fill="#000" />
    </svg>
  );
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
