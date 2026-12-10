import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useLocation } from 'wouter';
import { confirmCheckout } from '../../lib/api';
import { useSession } from '../../lib/store';
import { SetupGuide } from '../../components/SetupGuide';
import { Icon } from '../../components/Icon';
import { SUPPORT_EMAIL } from '../../lib/pwa';
import { loadFunnel } from '../../lib/funnel';
import { once, track } from '../../lib/meta';
import { journey } from '../../lib/journey';
import '../../styles/flow-next.css';
import { Logo } from '../../components/Icon';
import { EmailAuth } from '../../components/EmailAuth';
import { GoogleButton } from '../../components/GoogleButton';
import { CodeLogin } from '../../components/CodeLogin';
import { SaveLogin } from '../../components/SaveLogin';
import { loginHandled } from '../../components/SaveGate';

/** Ritorno da Stripe: si conferma l'abbonamento, festa, poi la guida (Home, comando "Add to Cherry", doppio tocco). */
export function Welcome() {
  const { user, entitled, ready, doc } = useSession();
  // Chi ha pagato da ospite sceglie qui la password per l'email data a Stripe (o usa Google).
  const [paidEmail, setPaidEmail] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [onTrial, setOnTrial] = useState(false);
  const guest = !!user?.isAnonymous && !saved;
  const email = paidEmail || doc?.stripe?.email || '';
  const [, navigate] = useLocation();
  const [stage, setStage] = useState<'confirming' | 'ready' | 'install' | 'error'>('confirming');
  const session = new URLSearchParams(location.search).get('session');
  const pending = loadFunnel().url;
  const first = pending ? `/add?u=${encodeURIComponent(pending)}` : '/add?first=1';
  const title = loadFunnel().recipe?.title;

  useEffect(() => {
    if (!user) return;
    if (entitled) { setStage((s) => (s === 'confirming' ? 'ready' : s)); return; }
    if (!session) { navigate('/join'); return; }
    let tries = 0;
    const attempt = () => confirmCheckout(session)
      .then((r) => {
        if (r.email) setPaidEmail(r.email);
        if (r.entitled && r.trial) {
          // Prova: oggi $0. Il Purchase lo manda il server al primo addebito, al terzo giorno.
          setOnTrial(true);
          void journey('trial', { session }, { once: true });
          void once(`trial-${session}`, () => track('StartTrial', { value: 0, currency: (r.currency || 'USD').toUpperCase(), content_name: 'Cherry yearly trial' }, `trial_${session}`));
        }
        if (r.entitled && r.value) {
          // Stesso id della Conversions API (la Checkout Session): Meta tiene un solo acquisto.
          void journey('paid', { plan: r.plan, value: r.value, currency: r.currency, session }, { once: true });
          const p = { value: r.value, currency: (r.currency || 'usd').toUpperCase(), content_name: `Cherry ${r.plan || ''}`.trim() };
          void once(`buy-${session}`, async () => { const ok = await track('Purchase', p, session); if (ok && r.plan !== 'lifetime') void track('Subscribe', { ...p, predicted_ltv: p.value }, session); return ok; });
        }
        if (!r.entitled && ++tries < 6) setTimeout(attempt, 1500); else if (!r.entitled) setStage('error');
      })
      .catch(() => { if (++tries < 6) setTimeout(attempt, 1500); else setStage('error'); });
    attempt();
  }, [user, entitled]);

  // La guida parte da sola dopo la festa (chi ha pagato da ospite prima salva il login).
  useEffect(() => {
    if (stage !== 'ready' || guest) return;
    const t = setTimeout(() => setStage('install'), 2600);
    return () => clearTimeout(t);
  }, [stage, guest]);

  // Chi paga dal link di un'email arriva qui in un browser dove non è loggato: il pagamento
  // c'è già, serve solo entrare. Dopo il login la conferma qui sopra riparte da sola.
  if (ready && !user && session) {
    return (
      <div className="flow nx-white">
        <section className="flow__body save">
          <Logo size={40} />
          <h1 className="display save__title" style={{ marginTop: 28 }}>Payment received</h1>
          <p className="save__lead">Enter the email you used to pay. We'll send you a code to open your cookbook.</p>
          <div className="nx-account" style={{ width: '100%' }}>
            <CodeLogin />
            <div className="nx-or"><span>or</span></div>
            <EmailAuth mode="signin" />
            <div className="nx-or"><span>or</span></div>
            <GoogleButton />
          </div>
        </section>
      </div>
    );
  }

  if (stage === 'install') return <SetupGuide onDone={() => navigate(first)} />;

  return (
    <div className="welcome">
      {stage === 'confirming' && (<><span className="spinner" style={{ width: 36, height: 36 }} /><p>Setting up your membership…</p></>)}
      {stage === 'error' && (
        <>
          <h1 className="display">Almost there</h1>
          <p>Your payment went through, we're just waiting for confirmation. This page will update by itself.</p>
          <a className="btn btn--ghost" href={`mailto:${SUPPORT_EMAIL}`}>Contact support</a>
        </>
      )}
      {stage === 'ready' && (
        <>
          <Confetti />
          <motion.img src="/assets/mascot-v2.png" alt="" className="welcome__mascot"
            initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 11 }} />
          <motion.h1 className="display" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
            {onTrial ? <>Your 3 free days <em>start now</em>.</> : <>You're <em>in</em>{user?.displayName ? `, ${user.displayName.split(' ')[0]}` : ''}.</>}
          </motion.h1>
          {guest ? (
            <>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }}>
                Choose a password so you can open Cherry on any device{email ? <> with <b>{email}</b></> : ''}.
              </motion.p>
              {/* Niente "Later" (10 dic 2026): chi pagava da ospite nel browser di Instagram non rientrava più. */}
              <SaveLogin initialEmail={email} onSaved={() => { loginHandled(); setSaved(true); }} onStuck={() => { loginHandled(); setSaved(true); }} />
            </>
          ) : (<>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }}>
            One last thing: set Cherry up on your phone. It takes a minute.
          </motion.p>
          <motion.button className="btn btn--cherry" onClick={() => setStage('install')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>
            Set up Cherry <Icon name="next" stroke={2.6} />
          </motion.button>
          <button className="flow__link" onClick={() => navigate(first)}>{title ? `Later, take me to ${title}` : 'Later, take me to my cookbook'}</button>
          </>)}
        </>
      )}
    </div>
  );
}

function Confetti() {
  const bits = Array.from({ length: 36 }, (_, i) => i);
  const colors = ['#E8334A', '#1B1313', '#DDD3C3', '#E8334A', '#FFFCF7'];
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((i) => (
        <motion.i key={i} style={{ background: colors[i % colors.length], left: `${(i * 37) % 100}%` }}
          initial={{ y: -40, rotate: 0, opacity: 1 }}
          animate={{ y: '105vh', rotate: 360 + i * 40, opacity: [1, 1, 0.6] }}
          transition={{ duration: 2.2 + (i % 5) * 0.35, delay: (i % 9) * 0.06, ease: [0.2, 0.6, 0.4, 1] }} />
      ))}
    </div>
  );
}
