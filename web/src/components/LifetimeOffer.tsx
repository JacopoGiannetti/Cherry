import { motion } from 'motion/react';
import { Icon } from './Icon';

// Paywall lifetime: un prezzo solo, a vita, che sale a scaglioni. Scaglioni, scaglione di
// adesso e posti rimasti arrivano dal server (backend lib/lifetime.js), che conta le vendite vere.
export type Tier = { cents: number; spots: number | null };

// Prezzi tondi ($39), i centesimi solo se ci sono.
const usd = (cents: number) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;

// trial: la seconda strada, più piccola sotto il lifetime: 3 giorni gratis con la carta, poi l'annuale.
export function LifetimeOffer({ tiers, tier, left, busy, onBuy, trial }: {
  tiers: Tier[]; tier: number; left: number | null; busy: boolean; onBuy: () => void;
  trial?: { days: number; yearlyCents: number; onStart: () => void };
}) {
  const now = tiers[Math.min(tier, tiers.length - 1)];
  const next = tiers[tier + 1];
  const taken = now.spots && left !== null ? now.spots - left : 0;
  const pct = now.spots ? (taken / now.spots) * 100 : 0;
  return (
    <div className="pwl">
      {next && now.spots && left !== null && (
        <motion.p className="pwl__spots" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <i className="pwl__dot" /> <b>Only {left} {left === 1 ? 'spot' : 'spots'} left</b> at {usd(now.cents)} <span>then {usd(next.cents)}</span>
        </motion.p>
      )}

      <div className="pwl__card">
        <span className="pwl__tag">Lifetime access</span>
        <p className="pwl__price"><b className="num">{usd(now.cents)}</b><span>once</span></p>
        <p className="pwl__sub">No subscription. Yours forever.</p>
        {/* La barra solo quando qualcuno ha già preso un posto: vuota non dice niente. */}
        {taken > 0 && <div className="pwl__bar" aria-label={`${taken} of ${now.spots} taken`}><i style={{ width: `${pct}%` }} /></div>}
        <ul className="pwl__list">
          <li><Icon name="check" size={15} stroke={3} /> Every recipe you save, with amounts</li>
          <li><Icon name="check" size={15} stroke={3} /> Cook mode that loops each step</li>
          <li><Icon name="check" size={15} stroke={3} /> Grocery list by aisle, all updates</li>
        </ul>
      </div>

      <PriceLine tiers={tiers} tier={tier} />

      <button className={`btn btn--ink btn--block btn--xl pw__cta ${busy ? 'is-busy' : ''}`} onClick={onBuy}>
        {busy ? 'Opening secure checkout' : `Get lifetime access · ${usd(now.cents)}`}
      </button>
      {trial ? (
        <>
          <div className="pwl__or"><span>or</span></div>
          <button className="btn btn--ghost btn--block pwl__trial" onClick={trial.onStart} disabled={busy}>
            Try it free for {trial.days} days
          </button>
          <p className="pw__fine">Then {usd(trial.yearlyCents)}/year. Cancel within {trial.days} days, pay $0.</p>
        </>
      ) : (
        <p className="pw__fine">One payment of {usd(now.cents)}. No renewals, ever.</p>
      )}
    </div>
  );
}

/** La linea dei prezzi che sale: piena fino a oggi (si disegna da sola), tratteggiata dopo. */
function PriceLine({ tiers, tier }: { tiers: Tier[]; tier: number }) {
  const W = 330, H = 92, padX = 34, top = 28, bottom = 62;
  const prices = tiers.map((t) => t.cents);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const pts = tiers.map((t, i) => ({
    x: padX + (i * (W - padX * 2)) / (tiers.length - 1),
    y: bottom - ((t.cents - lo) / (hi - lo || 1)) * (bottom - top),
  }));
  const path = (a: typeof pts) => a.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
  const done = pts.slice(0, tier + 1);
  const ahead = pts.slice(tier);
  const label = (i: number) => (i < tier ? 'sold out' : i === tier ? 'now' : i === tiers.length - 1 ? 'final' : 'next');
  return (
    <svg className="pwl__line" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price now ${usd(tiers[tier].cents)}, then ${tiers.slice(tier + 1).map((t) => usd(t.cents)).join(', ')}`}>
      <path d={path(ahead)} className="pwl__ahead" />
      {done.length > 1 && (
        <path d={path(done)} pathLength={1} className="pwl__done" />
      )}
      {pts.map((p, i) => (
        <g key={i} className={i < tier ? 'is-gone' : i === tier ? 'is-now' : 'is-next'}>
          {i === tier && <circle cx={p.x} cy={p.y} r={11} className="pwl__halo" />}
          <circle cx={p.x} cy={p.y} r={i === tier ? 7 : 5} className="pwl__pt" />
          <text x={p.x} y={p.y - 14} textAnchor="middle" className="pwl__price-t">{usd(tiers[i].cents)}</text>
          <text x={p.x} y={H - 8} textAnchor="middle" className="pwl__label-t">{label(i)}</text>
        </g>
      ))}
    </svg>
  );
}
