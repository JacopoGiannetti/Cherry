import { useRef, useState } from 'react';
import { goBack } from '../../lib/nav';
import { useLocation } from 'wouter';
import { motion } from 'motion/react';
import { Icon } from '../../components/Icon';
import { toast } from '../../components/Toast';
import { Sheet, originOf, type Origin } from '../../components/Sheet';
import { LANGUAGES, recipePrefsOf, setRecipePrefs, useSession } from '../../lib/store';
import { deleteAccount, openPortal } from '../../lib/api';
import { signOut } from '../../lib/firebase';
import { SUPPORT_EMAIL } from '../../lib/pwa';
import { openCookiePrefs } from '../../lib/meta';
import { SaveLogin } from '../../components/SaveLogin';

export function Settings() {
  const { user, doc } = useSession();
  // Chi ha pagato da ospite e non ha ancora scelto la password: qui la può salvare.
  const [saved, setSaved] = useState(false);
  const guest = !!user?.isAnonymous && !saved;
  const [, navigate] = useLocation();
  const [sheet, setSheet] = useState<'delete' | 'lang' | null>(null);
  const [from, setFrom] = useState<Origin>(null);
  const [busy, setBusy] = useState(false);
  const deleteBtn = useRef<HTMLButtonElement>(null);
  const langBtn = useRef<HTMLButtonElement>(null);
  const prefs = recipePrefsOf(doc);
  const lang = LANGUAGES.find(([c]) => c === prefs.language) || LANGUAGES[0];
  const stripe = doc?.stripe;
  const fromApple = !stripe?.status && doc?.subscription?.status === 'active';
  const life = doc?.lifetime?.active === true;
  const date = stripe?.currentPeriodEnd ? new Date(stripe.currentPeriodEnd).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : null;
  const plan = life ? 'Lifetime' : stripe?.interval === 'week' ? 'Weekly' : stripe?.interval === 'month' ? 'Monthly' : stripe?.interval === 'year' ? 'Yearly' : 'Member';
  // Cambio piano dal portale di Stripe: dritto alla conferma dell'altro piano del paywall (annuale ↔ mensile $14.99).
  // Chi ha il settimanale o il mensile passa all'annuale. Solo con un abbonamento attivo pagato qui.
  const switchTo: 'month' | 'year' = stripe?.interval === 'year' ? 'month' : 'year';
  const canChange = !fromApple && !life && !!stripe?.subscriptionId && ['active', 'trialing', 'past_due'].includes(stripe?.status || '');
  const status = life ? 'Paid once, yours forever' : fromApple ? 'Billed through the App Store'
    : stripe?.cancelAtPeriodEnd ? `Ends ${date}`
    // year60/year40 (paywall B): la prima settimana è pagata $0.99, non è una prova gratis.
    : stripe?.status === 'trialing' && /^year(60|40|49d|49t|60t)$/.test(String((stripe as any)?.plan || '')) ? `First week · yearly from ${date}`
    : stripe?.status === 'trialing' ? `Free trial · renews ${date}`
    : date ? `Renews ${date}` : 'Active';

  const [busyOn, setBusyOn] = useState<'manage' | 'change' | 'cancel' | null>(null);
  const manage = async (change = false, cancel = false) => {
    setBusy(true); setBusyOn(cancel ? 'cancel' : change ? 'change' : 'manage');
    try { location.href = (await openPortal(cancel ? { cancel: true } : change ? { plan: switchTo } : {})).url; } catch (e: any) { toast(e.message, 'close'); setBusy(false); setBusyOn(null); }
  };

  return (
    <main className="page">
      <header className="bar">
        <button className="bar__btn" onClick={() => (history.length > 1 ? goBack() : navigate('/'))} aria-label="Back"><Icon name="back" /></button>
        <h1 className="bar__title bar__title--center">Account</h1>
        <span className="bar__spacer" />
      </header>

      <section className="profile">
        <span className="profile__avatar">{user?.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <Icon name="user" />}</span>
        <div><b>{user?.displayName || 'Your account'}</b><small>{guest ? 'Login not saved yet' : user?.email}</small></div>
      </section>
      {guest && (
        <>
          <p className="group-label">Save your login</p>
          <p className="settings__hint" style={{ margin: '0 0 12px', color: 'var(--muted, #6F6560)' }}>So you can open Cherry on any device{doc?.stripe?.email ? ` with ${doc.stripe.email}` : ''}.</p>
          <SaveLogin initialEmail={doc?.stripe?.email || ''} onSaved={() => { setSaved(true); toast('Login saved', 'check'); }} />
        </>
      )}

      <p className="group-label">Membership</p>
      <div className="group">
        <div className="group__row"><span>Cherry {plan}</span><em>{status}</em></div>
        {canChange && (
          <button className={`group__row group__row--btn ${busyOn === 'change' ? 'is-busy' : ''}`} disabled={busy} onClick={() => manage(true)}>
            <span>{switchTo === 'year' ? 'Switch to yearly' : 'Switch to monthly'}</span><em>{switchTo === 'year' ? '$49.99/year' : '$14.99/month'}</em><Icon name="next" size={18} />
          </button>
        )}
        {!fromApple && !life && stripe?.customerId && (
          <button className={`group__row group__row--btn ${busyOn === 'manage' ? 'is-busy' : ''}`} disabled={busy} onClick={() => manage()}>
            <span>Manage billing</span><Icon name="next" size={18} />
          </button>
        )}
        {/* Disdetta: dritto alla pagina di Stripe, che prima propone di restare a $34.99 (solo annuali a prezzo pieno). */}
        {canChange && !stripe?.cancelAtPeriodEnd && (
          <button className={`group__row group__row--btn ${busyOn === 'cancel' ? 'is-busy' : ''}`} disabled={busy} onClick={() => manage(false, true)}>
            <span>Cancel membership</span><Icon name="next" size={18} />
          </button>
        )}
      </div>

      <p className="group-label">Recipes</p>
      <div className="group">
        <button ref={langBtn} className="group__row group__row--btn" onClick={() => { setFrom(originOf(langBtn.current)); setSheet('lang'); }}>
          <span>Language</span><em>{lang[2]} {lang[1]} · {prefs.units === 'metric' ? 'Metric' : 'US'}</em><Icon name="next" size={18} />
        </button>
      </div>

      <p className="group-label">App</p>
      <div className="group">
        {/* La guida completa (Home, comando "Add to Cherry", doppio tocco sul retro): la stessa di dopo il pagamento. */}
        <button className="group__row group__row--btn" onClick={() => navigate('/setup?next=/settings')}>
          <span>Set up Cherry on your phone</span><Icon name="next" size={18} />
        </button>
        <a className="group__row group__row--btn" href={`mailto:${SUPPORT_EMAIL}`}><span>Help & feedback</span><Icon name="next" size={18} /></a>
        <button className="group__row group__row--btn" onClick={openCookiePrefs}><span>Cookie preferences</span><Icon name="next" size={18} /></button>
        <a className="group__row group__row--btn" href="/privacy"><span>Privacy Policy</span><Icon name="external" size={16} /></a>
        <a className="group__row group__row--btn" href="/terms"><span>Terms of Service</span><Icon name="external" size={16} /></a>
      </div>

      <div className="group">
        {!guest && <button className="group__row group__row--btn" onClick={() => signOut().then(() => { location.href = '/'; })}><span>Sign out</span></button>}
        <button ref={deleteBtn} className="group__row group__row--btn group__row--danger" onClick={() => { setFrom(originOf(deleteBtn.current)); setSheet('delete'); }}>
          <span>Delete account</span>
        </button>
      </div>

      <Sheet open={sheet === 'lang'} onClose={() => setSheet(null)} from={from} label="Recipe language">
        <div className="add">
          <h2 className="add__title">Recipe language</h2>
          <p className="add__lead">Cherry writes your next recipes in this language, translating from the video. Recipes you already saved stay as they are.</p>
          <div className="langs" role="radiogroup" aria-label="Language">
            {LANGUAGES.map(([code, name, flag]) => (
              <button key={code} role="radio" aria-checked={prefs.language === code} className={`langs__row ${prefs.language === code ? 'is-on' : ''}`}
                onClick={() => { navigator.vibrate?.(6); setRecipePrefs(user!.uid, { language: code, units: code === 'en' ? 'us' : 'metric' }); }}>
                <span aria-hidden="true">{flag}</span>{name}
                {prefs.language === code && <motion.span layoutId="lang-on" className="langs__tick"><Icon name="check" size={16} stroke={2.8} /></motion.span>}
              </button>
            ))}
          </div>
          <p className="group-label" style={{ marginTop: 10 }}>Measurements</p>
          <div className="rseg rseg--flat" role="radiogroup" aria-label="Measurements">
            {(['metric', 'us'] as const).map((u) => (
              <button key={u} role="radio" aria-checked={prefs.units === u} className={prefs.units === u ? 'is-on' : ''} onClick={() => setRecipePrefs(user!.uid, { units: u })}>
                {prefs.units === u && <motion.span layoutId="units-on" className="rseg__bg" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span>{u === 'metric' ? 'Metric · g, ml' : 'US · cups, oz'}</span>
              </button>
            ))}
          </div>
          <button className="btn btn--cherry btn--block" style={{ marginTop: 8 }} onClick={() => setSheet(null)}>Done</button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'delete'} onClose={() => setSheet(null)} from={from} label="Delete account">
        <div className="menu">
          <p className="menu__ask">
            Delete your account? Your cookbook and grocery list are erased{stripe?.subscriptionId ? ' and your membership is cancelled right away' : ''}. This can’t be undone.
          </p>
          <button className={`btn btn--danger btn--block ${busy ? 'is-busy' : ''}`} onClick={async () => {
            setBusy(true);
            try { await deleteAccount(); await signOut(); location.href = '/'; } catch (e: any) { toast(e.message, 'close'); setBusy(false); }
          }}>Delete everything</button>
          <button className="btn btn--ghost btn--block" onClick={() => setSheet(null)}>Keep my account</button>
        </div>
      </Sheet>
    </main>
  );
}
