import { useState } from 'react';
import { saveGuestWithEmail, saveGuestWithGoogle } from '../lib/auth';

/**
 * Per chi ha pagato da ospite: una password per l'email data a Stripe (o Google), così
 * rientra da qualsiasi telefono. Stesso uid, quindi abbonamento e ricette restano.
 */
export function SaveLogin({ initialEmail = '', onSaved, onStuck }: { initialEmail?: string; onSaved: () => void; onStuck?: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Dove il login è obbligatorio (dopo il pagamento) nessuno deve restare bloccato: se l'email ha già
  // un account, o dopo due errori che non dipendono da lui, compare "Continue for now".
  const [stuck, setStuck] = useState(false);
  const [fails, setFails] = useState(0);
  const failed = (err: any) => {
    const code = String(err?.code || '').replace('auth/', '');
    if (code === 'popup-closed-by-user' || code === 'cancelled-popup-request') return;
    const n = fails + 1; setFails(n);
    if (code === 'email-already-in-use' || code === 'credential-already-in-use' || n >= 2) setStuck(true);
  };

  const explain = (err: any) => {
    const code = String(err?.code || '').replace('auth/', '');
    return code === 'email-already-in-use' || code === 'credential-already-in-use'
      ? 'This email already has a Cherry account. You can keep using Cherry here; on other devices sign in with a code sent to your email.'
      : code === 'invalid-email' ? 'Enter a valid email.'
      : code === 'weak-password' ? 'Use at least 6 characters for the password.'
      : code === 'network-request-failed' ? 'No connection. Check your internet and try again.'
      : code === 'popup-closed-by-user' || code === 'cancelled-popup-request' ? null
      : `That did not work (${code || 'unknown'}). Try again.`;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email.'); return; }
    if (password.length < 6) { setError('Use at least 6 characters for the password.'); return; }
    setBusy(true); setError(null);
    try { await saveGuestWithEmail(email, password); onSaved(); } catch (err) { setError(explain(err)); failed(err); setBusy(false); }
  };

  const google = async () => {
    setError(null);
    try { await saveGuestWithGoogle(); onSaved(); } catch (err) { setError(explain(err)); failed(err); }
  };

  return (
    <div className="nx-account" style={{ width: '100%' }}>
      <form className="nx-email" onSubmit={submit} noValidate>
        <label className="nx-email__field">
          <svg className="nx-email__ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm0 2.2V8l8 4.9L20 8v-.8l-8 4.9L4 7.2Z" /></svg>
          <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
            placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="nx-email__field">
          <svg className="nx-email__ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10V8a5 5 0 0 1 10 0v2h1a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h1Zm2.2 0h5.6V8a2.8 2.8 0 0 0-5.6 0v2Z" /></svg>
          <input type="password" autoComplete="new-password" placeholder="Choose a password" aria-label="Password" autoCapitalize="none" spellCheck={false}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <button type="submit" className="btn btn--ink btn--block" disabled={busy}>{busy ? <span className="spinner" /> : 'Save my login'}</button>
      </form>
      <div className="nx-or"><span>or</span></div>
      <button type="button" className="btn btn--ghost btn--block" onClick={google}>Use my Google account</button>
      {stuck && onStuck && <button type="button" className="flow__link" onClick={onStuck}>Continue for now</button>}
    </div>
  );
}
