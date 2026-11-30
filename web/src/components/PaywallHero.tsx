import { motion } from 'motion/react';
import '../styles/paywall-v3.css';
import { derive, loadFunnel } from '../lib/funnel';
import { COOK_FOR, nightOf, yearlyKept } from '../lib/funnel-v3';
import { plate } from './Scenes';
import { Icon } from './Icon';

// Paywall dell'onboarding v3 (in prova): al posto della foto dei telefoni, quello che
// l'utente ha appena costruito. La sua ricetta, la sua sera, per chi cucina, i suoi numeri.
// Il messaggio: se non continui, perdi una cena che hai già scelto.

const EASE = [0.2, 0.8, 0.2, 1] as const;

export function paywallCta() {
  const night = nightOf(loadFunnel().firstNight);
  return night ? `Keep my ${night.day} dinner` : 'Start cooking what I saved';
}

/** Il grafico piccolo: il suo ritmo di oggi contro quello con Cherry, in 4 settimane. */
function MiniChart({ now, goal }: { now: number; goal: number }) {
  const W = 300, H = 92, top = Math.max(goal, 4) * 1.15;
  const y = (v: number) => H - 8 - ((H - 20) * v) / top;
  const ramp = [0, 0.17, 0.42, 0.71, 1].map((r, i) => [6 + (i * (W - 12)) / 4, y(goal * r)]);
  const flat = [0, 1, 2, 3, 4].map((i) => [6 + (i * (W - 12)) / 4, y((Math.min(now, goal) * i) / 4)]);
  const path = (pts: number[][]) => pts.map(([px, py], i) => (i ? `C${(pts[i - 1][0] + px) / 2},${pts[i - 1][1]} ${(pts[i - 1][0] + px) / 2},${py} ${px},${py}` : `M${px},${py}`)).join(' ');
  return (
    <svg className="pwh__chart" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path d={path(flat)} className="pwh__chart-today" />
      <motion.path d={path(ramp)} className="pwh__chart-line" initial={{ pathLength: 0 } as any} animate={{ pathLength: 1 } as any} transition={{ duration: 1.2, delay: 0.3, ease: EASE }} />
      <motion.circle cx={ramp[4][0]} cy={ramp[4][1]} r="6" className="pwh__chart-dot" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 1.4, type: 'spring', stiffness: 300, damping: 14 }} />
    </svg>
  );
}

export function PaywallHero() {
  const f = loadFunnel();
  const r = f.recipe;
  const night = nightOf(f.firstNight);
  const kept = yearlyKept(f);
  const waiting = Math.max(0, f.saved - 1);
  const who = f.cookFor ? COOK_FOR[f.cookFor].paywall : null;
  const d = derive(f);
  const by = new Date(Date.now() + 30 * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return (
    <div className="pwh">
      <motion.p className="eyebrow pwh__kicker" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Your plan is ready</motion.p>
      <h1 className="display pwh__title">
        <motion.span initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05, ease: EASE }}>By {by}: </motion.span>
        <motion.em initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, ease: EASE }}>{d.dinners} dinners cooked</motion.em>
        {d.monthly > 0 && <motion.span initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, ease: EASE }}>, about ${d.monthly} kept.</motion.span>}
      </h1>
      <motion.div className="pwh__plot" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
        <div className="pwh__legend"><span className="is-cherry"><i />With Cherry</span><span><i />Your pace today ({f.cooked}/mo)</span></div>
        <MiniChart now={f.cooked} goal={d.dinners} />
        <p className="pwh__est">Estimate from your answers.</p>
      </motion.div>
      <motion.div className="pwh__card" initial={{ opacity: 0, y: 30, rotate: 2 }} animate={{ opacity: 1, y: 0, rotate: -1.5 }} transition={{ type: 'spring', stiffness: 140, damping: 15, delay: 0.3 }}>
        <span className="plate pwh__plate"><img src={r?.imageUrl || plate('v-fettuccine')} alt="" /></span>
        <div className="pwh__cardbody">
        <p className="pwh__first"><small>{night ? `${night.day}, your first Cherry night` : 'Your first Cherry night'}</small><b>{r?.title || 'The one you saved'}</b>{who && <span>{who}</span>}</p>
        <ul>
          <li><Icon name="check" size={15} stroke={3} /> <span><b>{r ? `${r.ingredients.length} ingredients` : 'Every ingredient'}</b>, with amounts</span></li>
          <li><Icon name="check" size={15} stroke={3} /> <span><b>{r ? `${r.steps.length} steps` : 'Every step'}</b> that loop while you cook</span></li>
          <li><Icon name="check" size={15} stroke={3} /> <span>One grocery list, by aisle</span></li>
        </ul>
        </div>
        {night && <span className="pwh__stamp">{night.short} · {night.date}</span>}
      </motion.div>
      <motion.div className="pwh__stats" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }}>
        <div><b className="num">+{waiting >= 499 ? '499' : waiting}</b><span>saved recipes waiting, all cookable</span></div>
        {kept > 0 && <div><b className="num">${kept.toLocaleString('en-US')}</b><span>back a year, by your answers</span></div>}
      </motion.div>
    </div>
  );
}
