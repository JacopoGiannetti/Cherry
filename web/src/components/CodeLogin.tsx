import { useState } from 'react';
import { sendLoginCode, verifyLoginCode } from '../lib/api';
import { signInWithLoginToken } from '../lib/auth';

/**
 * Entrare con l'email data al pagamento: arriva un codice di 6 cifre, poi (se l'account
 * non ce l'ha ancora) si sceglie la password. Dopo il login ci pensa chi osserva l'utente
 * (SignIn, Welcome) a portarlo avanti.
 */
export function CodeLogin({ initialEmail = '' }: { initialEmail?: string }) {
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim());

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!validEmail) { setError('Enter a valid email.'); return; }
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await sendLoginCode(email);
      if (!r.found) { setError('We could not find a Cherry membership with this email. Use the email you entered when you paid.'); return; }
      setStep('code');
      setNote(`We sent a 6-digit code to ${email.trim()}. Check spam if you don't see it.`);
    } catch (err: any) {
      setError(err.message || 'We could not send the code. Try again.');
    } finally { setBusy(false); }
  };

  const enter = async (opts: { password?: string; skip?: boolean } = {}) => {
    setBusy(true); setError(null);
    try {
      const r = await verifyLoginCode(email, code, opts);
      if (r.needsPassword) { setStep('password'); setNote(null); setBusy(false); return; }
      if (r.token) { await signInWithLoginToken(r.token); return; }
      throw new Error('That did not work. Try again.');
    } catch (err: any) {
      setError(err.message || 'That did not work. Try again.');
      setBusy(false);
    }
  };

  if (step === 'email') return (
    <form className="nx-email" onSubmit={send} noValidate>
      <label className="nx-email__field">
        <svg className="nx-email__ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm0 2.2V8l8 4.9L20 8v-.8l-8 4.9L4 7.2Z" /></svg>
        <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
          placeholder="Email you used to pay" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <button type="submit" className="btn btn--ink btn--block" disabled={busy}>{busy ? <span className="spinner" /> : 'Email me a code'}</button>
    </form>
  );

  if (step === 'code') return (
    <form className="nx-email" onSubmit={(e) => { e.preventDefault(); if (!busy) void enter(); }} noValidate>
      {note && <p className="nx-email__note">{note}</p>}
      <label className="nx-email__field">
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="Code"
          style={{ letterSpacing: '0.3em', fontVariantNumeric: 'tabular-nums' }} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <button type="submit" className="btn btn--ink btn--block" disabled={busy || code.length !== 6}>{busy ? <span className="spinner" /> : 'Continue'}</button>
      <button type="button" className="nx-email__forgot" onClick={() => { setCode(''); void send(); }}>Send a new code</button>
    </form>
  );

  return (
    <form className="nx-email" onSubmit={(e) => { e.preventDefault(); if (busy) return; if (password.length < 6) { setError('Use at least 6 characters for the password.'); return; } void enter({ password }); }} noValidate>
      <p className="nx-email__note">Choose a password, so next time you can sign in with {email.trim()} and your password.</p>
      <label className="nx-email__field">
        <input type="password" autoComplete="new-password" placeholder="New password" aria-label="New password" autoCapitalize="none" spellCheck={false}
          value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <button type="submit" className="btn btn--ink btn--block" disabled={busy}>{busy ? <span className="spinner" /> : 'Save and sign in'}</button>
      <button type="button" className="nx-email__forgot" onClick={() => { if (!busy) void enter({ skip: true }); }}>Skip, sign in with codes</button>
    </form>
  );
}
