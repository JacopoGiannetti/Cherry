import { motion } from 'motion/react';
import '../styles/paywall-v3.css';
import { loadFunnel } from '../lib/funnel';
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

/** Paywall lifetime: un titolo e una riga sola presa dalle risposte (quanto spende oggi in asporto),
 *  così tutto il paywall sta in una schermata. */
function LifetimeHero() {
  const kept = yearlyKept(loadFunnel());
  return (
    <div className="pwh pwh--lifetime">
      <motion.p className="eyebrow pwh__kicker" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Your plan is ready</motion.p>
      <h1 className="display pwh__title">
        <motion.span initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05, ease: EASE }}>Cook what you save.</motion.span>{' '}
        <motion.em initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, ease: EASE }}>Pay once.</motion.em>
      </h1>
      {kept > 0 && (
        <motion.p className="pwh__kept" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
          By your answers, that's about <b>${kept.toLocaleString('en-US')} a year</b> back from takeout.
        </motion.p>
      )}
    </div>
  );
}

export function PaywallHero({ lifetime = false }: { lifetime?: boolean }) {
  if (lifetime) return <LifetimeHero />;
  const f = loadFunnel();
  const r = f.recipe;
  const night = nightOf(f.firstNight);
  const kept = yearlyKept(f);
  const waiting = Math.max(0, f.saved - 1);
  const who = f.cookFor ? COOK_FOR[f.cookFor].paywall : null;
  return (
    <div className="pwh">
      <motion.p className="eyebrow pwh__kicker" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Your plan is ready</motion.p>
      <h1 className="display pwh__title">
        <motion.span initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05, ease: EASE }}>{night ? `${night.day}:` : 'Tonight:'}</motion.span>{' '}
        <motion.em initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, ease: EASE }}>{r?.title || 'the one you saved'}</motion.em>
        {who && <motion.span initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, ease: EASE }}>, {who}.</motion.span>}
      </h1>
      <motion.div className="pwh__card" initial={{ opacity: 0, y: 30, rotate: 2 }} animate={{ opacity: 1, y: 0, rotate: -1.5 }} transition={{ type: 'spring', stiffness: 140, damping: 15, delay: 0.3 }}>
        <span className="plate pwh__plate"><img src={r?.imageUrl || plate('v-fettuccine')} alt="" /></span>
        <ul>
          <li><Icon name="check" size={15} stroke={3} /> <span><b>{r ? `${r.ingredients.length} ingredients` : 'Every ingredient'}</b>, with amounts</span></li>
          <li><Icon name="check" size={15} stroke={3} /> <span><b>{r ? `${r.steps.length} steps` : 'Every step'}</b> that loop while you cook</span></li>
          <li><Icon name="check" size={15} stroke={3} /> <span>One grocery list, by aisle</span></li>
        </ul>
        {night && <span className="pwh__stamp">{night.short} · {night.date}</span>}
      </motion.div>
      <motion.div className="pwh__stats" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }}>
        <div><b className="num">+{waiting >= 499 ? '499' : waiting}</b><span>saved recipes waiting, all cookable</span></div>
        {kept > 0 && <div><b className="num">${kept.toLocaleString('en-US')}</b><span>back a year, by your answers</span></div>}
      </motion.div>
    </div>
  );
}
