import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Redirect, useLocation } from 'wouter';
import '../../styles/flow-v4.css';
import { Icon } from '../../components/Icon';
import { getLifetime, getTrial, startLifetimeCheckout, startTrialCheckout, type LifetimeStatus, type TrialStatus } from '../../lib/api';
import { eventId, metaForServer, track } from '../../lib/meta';
import { useSession } from '../../lib/store';
import { journey, journeyId } from '../../lib/journey';
import { isPreview } from '../../lib/preview';

// Paywall v4: in prova dal 2 dic 2026, il paywall di tutti su /app/join dal 2 dic sera (il vecchio è su /join-classic).
// Lo stile del paywall di ToneAdapt (Obsidian: "Case study ToneAdapt") con i colori di Cherry:
// card bianca su fondo sfumato, la mascotte che sbuca, una nota del fondatore scritta a mano,
// un prezzo solo grandissimo, un pulsante. Stessi piani e stessa logica del paywall di oggi
// (Join.tsx): lifetime a scaglioni dal server, sotto la prova di 3 giorni poi annuale.
// Niente urgenza finta: i posti rimasti e il prezzo dopo vengono dal server (lib/lifetime.js).

const EASE = [0.2, 0.8, 0.2, 1] as const;
// Dal 3 dic 2026 (prova): niente lifetime, solo la prova gratuita, presentata come offerta a tempo
// (vero: l'app iPhone non avrà la prova gratuita). Con false torna il paywall con il lifetime.
const TRIAL_ONLY = true;
const usd = (cents: number) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;

function useFonts() {
  useEffect(() => {
    const id = 'v4-fonts-pw';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,700&family=Caveat:wght@600;700&display=swap';
    document.head.appendChild(l);
  }, []);
}

/** Il prezzo che "rotola" fino al valore vero, come le cifre del paywall di ToneAdapt. */
function RollingPrice({ cents }: { cents: number }) {
  const target = cents / 100;
  const [v, setV] = useState(Math.max(1, Math.round(target * 1.8)));
  useEffect(() => {
    const from = Math.round(target * 1.8);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(from + (target - from) * e));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return <b className="v4pw__price-n">${v}</b>;
}

export function JoinV4() {
  useFonts();
  const { user, entitled, ready } = useSession();
  const [, navigate] = useLocation();
  const preview = useMemo(() => isPreview(), []);
  const canceled = new URLSearchParams(location.search).has('canceled');
  const [life, setLife] = useState<LifetimeStatus | null | undefined>(undefined);
  const [trialSt, setTrialSt] = useState<TrialStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { getLifetime().then(setLife).catch(() => setLife(null)); }, []);
  useEffect(() => { if (user) getTrial().then(setTrialSt).catch(() => setTrialSt(null)); }, [user?.uid]);
  useEffect(() => { if (entitled && !preview) navigate('/'); }, [entitled]);
  useEffect(() => { if (user && !preview) void journey('paywall', { canceled: canceled || undefined, v: 4 }); }, [!!user]);
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = { meta: meta?.getAttribute('content') || '', body: document.body.style.background };
    meta?.setAttribute('content', '#FFFFFF');
    document.body.style.background = '#FFFFFF';
    return () => { meta?.setAttribute('content', before.meta); document.body.style.background = before.body; };
  }, []);

  if (ready && !user && !preview) return <Redirect to="/start" />;

  const tiers = life?.tiers?.length ? life.tiers : [{ cents: 3900, spots: 10 }, { cents: 4900, spots: 25 }, { cents: 6900, spots: null }];
  const tier = life?.tier ?? 0;
  const now = tiers[Math.min(tier, tiers.length - 1)];
  // La prova: dal server; in anteprima senza risposta si mostra com'è ($39 dopo 3 giorni).
  const trial = trialSt?.available && trialSt.cents ? { days: trialSt.days || 3, cents: trialSt.cents } : preview ? { days: 3, cents: 3900 } : null;

  const buyLifetime = async () => {
    if (entitled) { setError('Preview: you already have a membership, so checkout is off.'); return; }
    if (!life?.available) { setError('Lifetime is not available right now.'); return; }
    setBusy(true); setError(null);
    try {
      const id = eventId('ic');
      void journey('checkout', { plan: 'lifetime', v: 4 });
      if (life.cents) void track('InitiateCheckout', { value: life.cents / 100, currency: (life.currency || 'usd').toUpperCase(), content_name: 'Cherry lifetime', num_items: 1 }, id);
      const { url } = await startLifetimeCheckout(await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) { setError(e.message || 'Checkout is not available right now.'); setBusy(false); }
  };
  const buyTrial = async () => {
    if (entitled) { setError('Preview: you already have a membership, so checkout is off.'); return; }
    if (!trialSt?.available) { setError('The free trial is not available on this account.'); return; }
    setBusy(true); setError(null);
    try {
      const id = eventId('ic');
      void journey('checkout', { plan: 'yearly-trial', v: 4 });
      if (trialSt.cents) void track('InitiateCheckout', { value: trialSt.cents / 100, currency: (trialSt.currency || 'usd').toUpperCase(), content_name: 'Cherry yearly trial', num_items: 1 }, id);
      const { url } = await startTrialCheckout(await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) { setError(e.message || 'Checkout is not available right now.'); setBusy(false); }
  };

  if (TRIAL_ONLY) {
    const waiting = !!user && trialSt === undefined;
    return (
      <div className="v4 v4pw">
        <Confetti />
        <motion.section className="v4pw__card" initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 150, damping: 18, delay: 0.1 }}>
          <motion.img className="v4pw__mascot" src="/assets/mascot-v2.png" alt="" initial={{ y: 40, rotate: -8 }} animate={{ y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 12, delay: 0.45 }} />
          {waiting ? <div className="v4pw__wait"><span className="spinner" /></div> : (
            <>
              <p className="v4pw__badge">Limited-time offer</p>
              <h1 className="v4pw__title">Try Cherry for free</h1>
              <div className="v4pw__price"><b className="v4pw__price-n">$0</b></div>
              <p className="v4pw__sub">{trial ? `Full access for ${trial.days} days, then ${usd(trial.cents)}/year.` : 'Full access, free to start.'}</p>
              <motion.p className="v4pw__hand" initial={{ opacity: 0, rotate: -3, y: 6 }} animate={{ opacity: 1, rotate: -1.5, y: 0 }} transition={{ delay: 0.8, duration: 0.5, ease: EASE }}>
                Our iPhone app won&rsquo;t have a free trial. Until it launches, we want you to try Cherry for free.
              </motion.p>
              {canceled && <p className="v4pw__note">Nothing was charged.</p>}
              <button className="v4-btn" onClick={buyTrial} disabled={busy}>{busy ? 'Opening checkout…' : 'Start my free trial'}</button>
              <p className="v4pw__fine">{trial ? `$0 today · Cancel within ${trial.days} days, pay nothing` : '$0 today'}</p>
              {error && <p className="v4-err" role="alert">{error}</p>}
            </>
          )}
        </motion.section>
        <p className="v4pw__links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
      </div>
    );
  }

  return (
    <div className="v4 v4pw">
      <Confetti />
      <motion.section className="v4pw__card" initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 150, damping: 18, delay: 0.1 }}>
        <motion.img className="v4pw__mascot" src="/assets/mascot-v2.png" alt="" initial={{ y: 40, rotate: -8 }} animate={{ y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 12, delay: 0.45 }} />

        {life === undefined ? <div className="v4pw__wait"><span className="spinner" /></div> : (
          <>
            <p className="v4pw__badge">Lifetime access</p>
            <h1 className="v4pw__title">A lifetime of Cherry</h1>
            <div className="v4pw__price"><RollingPrice cents={now.cents} /></div>
            <p className="v4pw__sub">One payment. Yours forever.</p>
            {/* Il prezzo sale a scaglioni: dove sei adesso e dove va dopo (dal server), senza dire quanti hanno comprato. */}
            {tiers.length > 1 && <PriceSteps tiers={tiers} tier={tier} />}
            {canceled && <p className="v4pw__note">Nothing was charged.</p>}
            <button className="v4-btn" onClick={buyLifetime} disabled={busy}>
              {busy ? 'Opening checkout…' : `Get lifetime access · ${usd(now.cents)}`}
            </button>
            {error && <p className="v4-err" role="alert">{error}</p>}
          </>
        )}
      </motion.section>

      {life !== undefined && trial && (
        <>
          <div className="v4pw__or"><span>or</span></div>
          <motion.section className="v4pw__trialbox" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, duration: 0.4, ease: EASE }}>
            <div>
              <p className="v4pw__trialtag">Free trial</p>
              <b>{trial.days} days free</b>
              <small>Then {usd(trial.cents)}/year. Cancel within {trial.days} days, pay $0.</small>
            </div>
            <button className="v4-btn v4-btn--ghost" onClick={buyTrial} disabled={busy}>Start free trial</button>
          </motion.section>
        </>
      )}
      <p className="v4pw__links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
    </div>
  );
}

/** La curva dei prezzi: un punto per scaglione, il pallino pieno su quello di adesso, gli altri tratteggiati. */
function PriceSteps({ tiers, tier }: { tiers: { cents: number }[]; tier: number }) {
  const W = 290, H = 104, padX = 30, top = 30, bottom = 70;
  const lo = Math.min(...tiers.map((t) => t.cents)), hi = Math.max(...tiers.map((t) => t.cents));
  const pts = tiers.map((t, i) => ({ x: padX + (i * (W - padX * 2)) / (tiers.length - 1), y: bottom - ((t.cents - lo) / (hi - lo || 1)) * (bottom - top) }));
  // Una curva morbida che sale da un prezzo all'altro (niente gradini).
  // Catmull-Rom → Bézier: passa per tutti i prezzi senza appiattirsi su ognuno.
  const at = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const stairs = pts.map((p, i) => {
    if (!i) return `M${p.x} ${p.y}`;
    const p0 = at(i - 2), p1 = at(i - 1), p3 = at(i + 1);
    const c1 = { x: p1.x + (p.x - p0.x) / 6, y: p1.y + (p.y - p0.y) / 6 };
    const c2 = { x: p.x - (p3.x - p1.x) / 6, y: p.y - (p3.y - p1.y) / 6 };
    return `C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p.x} ${p.y}`;
  }).join(' ');
  const label = (i: number) => (i === tier ? 'Now' : i === tiers.length - 1 ? 'Later' : 'Next');
  return (
    <svg className="v4pw__steps" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price now ${usd(tiers[tier].cents)}, then ${tiers.slice(tier + 1).map((t) => usd(t.cents)).join(', ')}`}>
      <path d={stairs} className="v4pw__steps-ahead" />
      {pts.map((p, i) => (
        <g key={i} className={i === tier ? 'is-now' : i < tier ? 'is-gone' : 'is-next'}>
          {i === tier && <motion.circle cx={p.x} cy={p.y} r={13} className="v4pw__steps-halo" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: [0.6, 1.15, 1], opacity: 1 }} transition={{ delay: 0.9, duration: 0.6 }} />}
          <circle cx={p.x} cy={p.y} r={i === tier ? 7 : 5} className="v4pw__steps-pt" />
          <text x={p.x} y={p.y - 15} textAnchor="middle" className="v4pw__steps-price">{usd(tiers[i].cents)}</text>
          <text x={p.x} y={H - 6} textAnchor="middle" className="v4pw__steps-label">{label(i)}</text>
        </g>
      ))}
    </svg>
  );
}

/** Coriandoli che cadono di continuo dall'alto e passano dietro le card, come nel paywall di ToneAdapt.
 *  Solo CSS (keyframes infinite), posizioni e tempi fissi per pezzo così non cambiano a ogni render. */
function Confetti() {
  const bits = useMemo(() => Array.from({ length: 30 }, (_, i) => {
    const r = (n: number) => ((i * 9301 + n * 49297) % 233280) / 233280;
    return {
      left: `${Math.round(r(1) * 100)}%`,
      dur: `${(6 + r(2) * 5).toFixed(1)}s`,
      delay: `-${(r(3) * 11).toFixed(1)}s`,
      sway: `${Math.round((r(4) - 0.5) * 60)}px`,
      spin: `${Math.round(360 + r(5) * 540)}deg`,
      w: 6 + Math.round(r(6) * 5),
      c: ['#E8334A', '#F5A524', '#F25C70', '#D6246F', '#FFC6CF'][i % 5],
      round: i % 4 === 0,
    };
  }), []);
  return (
    <div className="v4pw__confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i key={i} style={{
          left: b.left, width: b.w, height: b.round ? b.w : b.w * 0.45, background: b.c, borderRadius: b.round ? 99 : 2,
          animationDuration: b.dur, animationDelay: b.delay, ['--sway' as any]: b.sway, ['--spin' as any]: b.spin,
        }} />
      ))}
    </div>
  );
}
