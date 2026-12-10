import { useSyncExternalStore } from 'react';
import { useSession } from '../lib/store';
import { Logo } from './Icon';
import { SaveLogin } from './SaveLogin';
import '../styles/flow-next.css';

// Chi ha pagato da ospite deve salvare un login prima di usare l'app (10 dic 2026): senza, chiuso il
// browser di Instagram o Facebook non rientra più, e l'abbonamento resta su un ospite che nessuno ritrova.
const KEY = 'cherry.login.handled';
let handled = (() => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } })();
const listeners = new Set<() => void>();
const sub = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** Login salvato (o impossibile da salvare adesso): per questa sessione non si chiede più. */
export function loginHandled() {
  handled = true;
  try { sessionStorage.setItem(KEY, '1'); } catch { /* niente storage */ }
  listeners.forEach((l) => l());
}
/** Vero finché chi ha pagato da ospite deve ancora salvare il login: l'app (barra compresa) resta dietro. */
export function useLoginGate() {
  const { user } = useSession();
  const done = useSyncExternalStore(sub, () => handled);
  return !!user?.isAnonymous && !done;
}

export function SaveGate({ children }: { children: React.ReactNode }) {
  const { doc } = useSession();
  const gate = useLoginGate();
  if (!gate) return <>{children}</>;
  const email = doc?.stripe?.email || '';
  const ok = loginHandled;
  return (
    <div className="welcome">
      <Logo size={40} />
      <h1 className="display">One last step</h1>
      <p>Choose a password so you can open Cherry on any device{email ? <> with <b>{email}</b></> : ''}.</p>
      <SaveLogin initialEmail={email} onSaved={ok} onStuck={ok} />
    </div>
  );
}
