import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Redirect, useLocation } from 'wouter';
import '../../styles/paywall.css';
import { Icon } from '../../components/Icon';
import { getPaywallOffer, getWelcome, startWelcomeCheckout, getPlans, money, startCheckout, startOfferCheckout, getLifetime, startLifetimeCheckout, getTrial, startTrialCheckout, type Plan, type PaywallOffer, type LifetimeStatus, type TrialStatus } from '../../lib/api';
import { perMonth as monthOf, savePct } from '../../lib/plans';
import { eventId, metaForServer, track } from '../../lib/meta';
import { useSession } from '../../lib/store';
import { journey, journeyId } from '../../lib/journey';
import { signOut } from '../../lib/firebase';
import { isPreview } from '../../lib/preview';
import { LifetimeOffer } from '../../components/LifetimeOffer';

// Onboarding v3 (in prova): paywall con la ricetta, la sera e i numeri dell'utente. Solo in anteprima con ?v3.
const PaywallHero = lazy(() => import('../../components/PaywallHero').then((m) => ({ default: m.PaywallHero })));
const v3Cta = () => import('../../components/PaywallHero').then((m) => m.paywallCta());

// Paywall rigido. In cima l'immagine fatta e finita (titolo e telefoni con l'app vera,
// public/assets/paywall/phones.jpg), poi i due piani affiancati e un bottone.
// Pagamento su Stripe Checkout (Apple Pay e Google Pay inclusi).

const EASE = [0.2, 0.8, 0.2, 1] as const;

// L'offerta compare quando uno dice "no" al paywall: torna indietro, esce da Stripe senza
// pagare, o riapre Cherry almeno 30 minuti dopo aver visto il paywall. Una volta sola a persona
// (il server la fa partire e la tiene valida 48 ore).
const SEEN_KEY = 'cherry.paywallSeenAt';
const COMEBACK_MS = 30 * 60 * 1000;
const seenAt = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };

export function Join() {
  const { user, entitled, ready } = useSession();
  const [, navigate] = useLocation();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [choice, setChoice] = useState<'yearly' | 'monthly'>('yearly');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canceled = new URLSearchParams(location.search).has('canceled');
  const first = user?.displayName?.split(' ')[0];

  // In sviluppo, o con l'anteprima accesa (lib/preview.ts): /app/join?preview mostra il paywall
  // anche senza account e anche a chi è già abbonato (che però non può pagare due volte).
  const devPreview = (import.meta.env.DEV || isPreview()) && new URLSearchParams(location.search).has('preview');
  const v3 = !new URLSearchParams(location.search).has('classic');
  const qs = new URLSearchParams(location.search);
  // ---- Lifetime (dal 1 dic 2026): se il server lo tiene acceso è il paywall di tutti; ?subs mostra quello annuale ----
  const [life, setLife] = useState<LifetimeStatus | null | undefined>(undefined);
  useEffect(() => { getLifetime().then(setLife).catch(() => setLife(null)); }, []);
  const lifetime = !qs.has('subs') && (!!life?.available || (devPreview && qs.has('lifetime')));
  const lifeKnown = life !== undefined;
  const lifeOn = useRef<boolean | null>(null);
  lifeOn.current = lifeKnown ? lifetime : null;
  // In anteprima si può vedere un altro scaglione: ?tier=2&left=7.
  const lifeTier = devPreview && qs.has('tier') ? Number(qs.get('tier')) : life?.tier ?? 1;
  const lifeLeft = devPreview && qs.has('left') ? Number(qs.get('left')) : life?.left ?? null;
  // ---- Prova di 3 giorni, poi annuale: sotto il lifetime, solo a chi non l'ha già fatta (lo decide il server) ----
  const [trialSt, setTrialSt] = useState<TrialStatus | null>(null);
  useEffect(() => { if (user) getTrial().then(setTrialSt).catch(() => setTrialSt(null)); }, [user?.uid]);
  const lifeTiers = life?.tiers?.length ? life.tiers : [{ cents: 3999, spots: 10 }, { cents: 4999, spots: 10 }, { cents: 6999, spots: 25 }, { cents: 9999, spots: null }];
  // ---- Special offer a tempo (solo v3): finestra di 5 minuti decisa dal server ----
  const [welcome, setWelcome] = useState<PaywallOffer | null>(null);
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    // Anteprima senza account: la special offer si vede com'è (il pagamento senza account non parte comunque).
    if (v3 && !user && devPreview && !qs.has('lifetime')) { setWelcome({ available: true, listCents: 3999, offerCents: 2999, currency: 'usd', endsAt: Date.now() + 5 * 60e3 }); return; }
    if (!v3 || !user || !lifeKnown || lifetime) return;
    // In anteprima anche chi è già abbonato (Jacopo) deve vedere il timer: il server non gliela dà,
    // quindi qui si mostra com'è, con il pagamento spento (un abbonato non può pagare due volte).
    const fake = (r?: PaywallOffer | null) => setWelcome({ available: true, listCents: r?.listCents || 3999, offerCents: r?.offerCents || 2999, currency: r?.currency || 'usd', endsAt: Date.now() + 5 * 60e3 });
    getWelcome(!entitled).then((r) => {
      if (devPreview && (entitled || (r as any)?.reason === 'entitled')) fake(r); else setWelcome(r);
    }).catch((e) => { console.warn('[paywall-welcome]', e); setWelcome(null); if (devPreview) setError(`Preview: special offer not available from the server (${e?.message || 'error'}).`); });
  }, [v3, !!user, entitled, lifeKnown, lifetime]);
  useEffect(() => { if (!welcome?.endsAt) return; const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, [welcome?.endsAt]);
  const left = welcome?.available && welcome.endsAt ? Math.max(0, welcome.endsAt - tick) : 0;
  const special = left > 0 && !!welcome?.offerCents;
  const [v3Label, setV3Label] = useState<string | null>(null);
  useEffect(() => { if (v3) void v3Cta().then(setV3Label); }, [v3]);
  useEffect(() => { getPlans().then((r) => setPlans(r.plans)).catch(() => setPlans([])); }, []);
  useEffect(() => { if (entitled && !devPreview) navigate('/'); }, [entitled]);
  useEffect(() => { if (user) void journey('paywall', { canceled: canceled || undefined }); }, [!!user]);

  // ---- Offerta di abbandono ----
  const [offer, setOffer] = useState<PaywallOffer | null>(null);
  const [showOffer, setShowOffer] = useState(false);
  const forceOffer = devPreview && new URLSearchParams(location.search).has('offer');
  const armed = useRef(false);
  const openOffer = async (why: 'back' | 'canceled' | 'comeback') => {
    if (showOffer) return;
    if (forceOffer) { setShowOffer(true); return; }
    // L'offerta di abbandono è sull'annuale: col lifetime (o finché non si sa) niente.
    if (!user || entitled || lifeOn.current !== false) return;
    const o = await getPaywallOffer(true).catch(() => null);
    if (!o?.available) return;
    setOffer(o);
    setShowOffer(true);
    void journey('offer', { why });
  };
  const openRef = useRef(openOffer);
  openRef.current = openOffer;
  useEffect(() => {
    if ((!user && !forceOffer) || armed.current) return;
    armed.current = true;
    // Torna dopo almeno mezz'ora, o esce da Stripe senza pagare: l'offerta subito.
    const before = seenAt();
    if (forceOffer) setShowOffer(true);
    else if (canceled) void openOffer('canceled');
    else if (before && Date.now() - before > COMEBACK_MS) void openOffer('comeback');
    try { if (!before) localStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* niente storage: pazienza */ }
    // Indietro (tasto o swipe): una voce in più nella cronologia con lo stesso indirizzo,
    // così il primo "indietro" resta qui e apre l'offerta; il secondo esce davvero.
    history.pushState({ cherryOffer: 1 }, '', location.href);
  }, [!!user]);
  useEffect(() => {
    let done = false;
    const onBack = () => { if (done || !armed.current) return; done = true; void openRef.current('back'); };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  // Il paywall è bianco (come la foto dei telefoni): la barra del browser e lo sfondo lo seguono.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#FEFEFE');
    const before = document.body.style.background;
    document.body.style.background = '#FEFEFE';
    return () => { document.body.style.background = before; };
  }, []);

  if (ready && !user && !devPreview) return <Redirect to="/start" />;

  const yearly = plans?.find((p) => p.plan === 'yearly');
  const monthly = plans?.find((p) => p.plan === 'monthly');
  const selected = choice === 'yearly' ? yearly : monthly;
  // v3: l'annuale è a listino $39.99 (dal server); durante la special offer $29.99.
  const v3Yearly = v3 && welcome?.listCents ? (special ? welcome.offerCents! : welcome.listCents) / 100 : null;
  const yearAmount = v3Yearly ?? yearly?.amount ?? 0;
  const save = yearly && monthly ? savePct(yearAmount, monthly.amount) : 0;
  const perMonth = yearly ? monthOf(yearAmount) : null;

  const buyTrial = async () => {
    if (entitled) { setError('Preview: you already have a membership, so checkout is off.'); return; }
    if (!trialSt?.available) return;
    setBusy(true);
    setError(null);
    try {
      const id = eventId('ic');
      void journey('checkout', { plan: 'yearly-trial' });
      if (trialSt.cents) void track('InitiateCheckout', { value: trialSt.cents / 100, currency: (trialSt.currency || 'usd').toUpperCase(), content_name: 'Cherry yearly trial', num_items: 1 }, id);
      const { url } = await startTrialCheckout(await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) {
      setError(e.message || 'Checkout is not available right now.');
      setBusy(false);
    }
  };

  const buyLifetime = async () => {
    if (entitled) { setError('Preview: you already have a membership, so checkout is off.'); return; }
    if (!life?.available) { setError('Preview: lifetime is off on the server.'); return; }
    setBusy(true);
    setError(null);
    try {
      const id = eventId('ic');
      void journey('checkout', { plan: 'lifetime' });
      if (life.cents) void track('InitiateCheckout', { value: life.cents / 100, currency: (life.currency || 'usd').toUpperCase(), content_name: 'Cherry lifetime', num_items: 1 }, id);
      const { url } = await startLifetimeCheckout(await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) {
      setError(e.message || 'Checkout is not available right now.');
      setBusy(false);
    }
  };

  const checkout = async () => {
    if (entitled) { setError('Preview: you already have a membership, so checkout is off.'); return; }
    setBusy(true);
    setError(null);
    try {
      // Stesso id nel browser e nell'API Conversions (che parte dal server al checkout).
      const id = eventId('ic');
      void journey('checkout', { plan: choice });
      if (selected) void track('InitiateCheckout', { value: selected.amount, currency: (selected.currency || 'usd').toUpperCase(), content_name: `Cherry ${choice}`, num_items: 1 }, id);
      if (v3Yearly !== null && choice === 'yearly') {
        const { url } = await startWelcomeCheckout(special, await metaForServer(id), journeyId());
        location.href = url;
        return;
      }
      const { url } = await startCheckout(choice, await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) {
      setError(e.message || 'Checkout is not available right now.');
      setBusy(false);
    }
  };

  const claimOffer = async () => {
    if (entitled || forceOffer) { setError('Preview: checkout is off here.'); return; }
    setBusy(true);
    setError(null);
    try {
      const id = eventId('ic');
      void journey('offer_checkout');
      if (offer?.offerCents) void track('InitiateCheckout', { value: offer.offerCents / 100, currency: (offer.currency || 'usd').toUpperCase(), content_name: 'Cherry yearly offer', num_items: 1 }, id);
      const { url } = await startOfferCheckout(await metaForServer(id), journeyId());
      location.href = url;
    } catch (e: any) {
      setError(e.message || 'Checkout is not available right now.');
      setBusy(false);
    }
  };

  const fine = !selected ? '' : selected.plan === 'yearly' && v3Yearly !== null
    ? `Billed ${money(v3Yearly, selected.currency)} per year${special ? ', at this price for as long as you stay' : ''}. Cancel anytime.`
    : selected.plan === 'yearly'
    ? `Billed as ${money(selected.amount, selected.currency)} per year${perMonth !== null ? ` (${money(perMonth, selected.currency)}/mo)` : ''}`
    : `Billed ${money(selected.amount, selected.currency)} every month`;

  return (
    <div className="pw">
      <header className="pw__bar">
        <span className="pw__logo"><img src="/assets/mascot.png" alt="" /><b className="display">Cherry</b></span>
        {user && !user.isAnonymous && <button className="pw__out" onClick={() => signOut()}>Not {first || 'you'}?</button>}
      </header>

      {v3 ? <Suspense fallback={<div className="pwh" />}><PaywallHero lifetime={lifetime || (!lifeKnown && !qs.has('subs'))} /></Suspense> : (
        <motion.div className="pw__phones" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 80, damping: 16, delay: 0.15 }}>
          <img src="/assets/paywall/phones.jpg" alt="Always know what to eat. Meal planning just got unfairly easy." />
        </motion.div>
      )}

      <section className={`pw__body ${v3 ? "pw__body--v3" : ""}`}>
        {canceled && <p className="pw__note">{lifetime ? 'Nothing was charged. Come back whenever you’re ready.' : 'Nothing was charged. Pick a plan whenever you’re ready.'}</p>}
        {/* Paywall lifetime: scaglione e posti dal server (lib/lifetime.js). Finché non risponde, uno spazio vuoto. */}
        {!lifeKnown && !qs.has('subs') ? <div className="pw__plan shimmer" style={{ height: 420 }} /> : lifetime ? (
          <>
            <LifetimeOffer tiers={lifeTiers} tier={lifeTier} left={lifeLeft} busy={busy} onBuy={buyLifetime}
              trial={trialSt?.available && trialSt.cents ? { days: trialSt.days || 3, yearlyCents: trialSt.cents, onStart: buyTrial } : undefined} />
            {error && <p className="err" role="alert">{error}</p>}
            <p className="pw__links"><Icon name="lock" size={12} /> Secure checkout by Stripe · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p>
          </>
        ) : (<>

        {special && (
          <p className="pw__timer" role="timer"><span>Special offer</span> <s className="pw__was">{money(welcome!.listCents! / 100, welcome!.currency || 'usd')}</s> {money(welcome!.offerCents! / 100, welcome!.currency || 'usd')}/yr · ends in <b className="num">{String(Math.floor(left / 60e3)).padStart(2, '0')}:{String(Math.floor((left % 60e3) / 1e3)).padStart(2, '0')}</b></p>
        )}
        <div className="pw__plans" role="radiogroup" aria-label="Choose a plan">
          {plans === null && <><div className="pw__plan shimmer" /><div className="pw__plan shimmer" /></>}
          {monthly && (
            <button role="radio" aria-checked={choice === 'monthly'} className={`pw__plan ${choice === 'monthly' ? 'on' : ''}`} onClick={() => setChoice('monthly')}>
              <span className="pw__planName">Monthly</span>
              <span className="pw__price"><b className="num">{money(monthly.amount, monthly.currency)}</b>/month</span>
              <span className="pw__billed">Billed monthly</span>
              <i className="pw__radio">{choice === 'monthly' && <Icon name="check" size={13} stroke={3.4} />}</i>
            </button>
          )}
          {yearly && (
            <button role="radio" aria-checked={choice === 'yearly'} className={`pw__plan ${choice === 'yearly' ? 'on' : ''}`} onClick={() => setChoice('yearly')}>
              {save > 0 && <span className="pw__save">Save {save}%</span>}
              <span className="pw__planName">Yearly</span>
              {/* L'annuale si mostra al mese, come sulla pagina prezzi; il totale sta sotto. */}
              {v3 && monthly
                // v3: il mensile vero barrato davanti al prezzo al mese dell'annuale; sotto niente (il totale sta sotto il bottone).
                ? <span className="pw__price"><s className="pw__was">{money(monthly.amount, monthly.currency)}</s> <b className="num">{money(perMonth ?? yearAmount, yearly.currency)}</b>/month</span>
                : <>
                    <span className="pw__price"><b className="num">{money(perMonth ?? yearly.amount, yearly.currency)}</b>{perMonth !== null ? '/month' : '/year'}</span>
                    {perMonth !== null && <span className="pw__billed">{money(yearly.amount, yearly.currency)} billed yearly</span>}
                  </>}
              <i className="pw__radio">{choice === 'yearly' && <Icon name="check" size={13} stroke={3.4} />}</i>
            </button>
          )}
        </div>
        {plans && !plans.length && <p className="err">Plans are not available right now. Please try again in a moment.</p>}

        <p className="pw__cancel"><Icon name="check" size={15} stroke={3} /> Cancel anytime. No hidden fees.</p>

        <button className={`btn btn--ink btn--block btn--xl pw__cta ${busy ? 'is-busy' : ''}`} onClick={checkout} disabled={!selected}>
          {busy ? 'Opening secure checkout' : selected?.trialDays ? `Start ${selected.trialDays} days free` : v3 ? 'Make cooking unfairly easy' : 'Start today'}
        </button>
        {error && <p className="err" role="alert">{error}</p>}

        <p className="pw__fine">{fine}</p>
        <p className="pw__links"><Icon name="lock" size={12} /> Secure checkout by Stripe · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p>
        </>)}
      </section>

      <AnimatePresence>
        {showOffer && (
          <OfferSheet
            listCents={offer?.listCents ?? Math.round((yearly?.amount ?? 29.99) * 100)}
            offerCents={offer?.offerCents ?? 1999}
            currency={offer?.currency ?? yearly?.currency ?? 'usd'}
            endsAt={offer?.endsAt ?? Date.now() + 48 * 3600e3}
            busy={busy}
            error={error}
            onClaim={claimOffer}
            onClose={() => { setShowOffer(false); setError(null); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/** Il foglio dell'offerta: il prezzo di prima barrato, quello nuovo grande, quanto viene al mese,
 *  il tempo che resta, un bottone. "No thanks" torna al paywall normale. */
function OfferSheet({ listCents, offerCents, currency, endsAt, busy, error, onClaim, onClose }: {
  listCents: number; offerCents: number; currency: string; endsAt: number; busy: boolean; error: string | null; onClaim: () => void; onClose: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, endsAt - now);
  const hh = Math.floor(left / 3600e3), mm = Math.floor((left % 3600e3) / 60e3), ss = Math.floor((left % 60e3) / 1e3);
  const pad = (n: number) => String(n).padStart(2, '0');
  const pct = Math.round((1 - offerCents / listCents) * 100);
  const month = Math.floor((offerCents / 12)) / 100;
  return (
    <motion.div className="pwo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
      <motion.div className="pwo__sheet" role="dialog" aria-modal="true" aria-label="One-time offer"
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
        <span className="pwo__pill">One-time offer</span>
        <h2 className="display pwo__title">Wait. Here's <em>{pct}% off</em>, just for you.</h2>
        <div className="pwo__price">
          <s className="num">{money(listCents / 100, currency)}</s>
          <b className="num">{money(offerCents / 100, currency)}</b><span>/year</span>
        </div>
        <p className="pwo__sub">That's {money(month, currency)} a month, at this price for as long as you stay.</p>
        <p className="pwo__timer">Offer ends in <b className="num">{pad(hh)}:{pad(mm)}:{pad(ss)}</b></p>
        <button className={`btn btn--ink btn--block btn--xl pwo__cta ${busy ? 'is-busy' : ''}`} onClick={onClaim} disabled={busy || left === 0}>
          {busy ? 'Opening secure checkout' : 'Claim my offer'}
        </button>
        {error && <p className="err" role="alert">{error}</p>}
        <p className="pwo__fine">Billed {money(offerCents / 100, currency)} per year. Cancel anytime.</p>
        <button className="pwo__no" onClick={onClose}>No thanks</button>
      </motion.div>
    </motion.div>
  );
}
