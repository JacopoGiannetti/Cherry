import { useLocation } from 'wouter';
import { SetupGuide } from '../../components/SetupGuide';

/** /setup: il tutorial per far diventare Cherry un'app sul telefono. Dopo il pagamento, o da Impostazioni. */
export function Setup() {
  const [, navigate] = useLocation();
  const next = new URLSearchParams(location.search).get('next');
  // Solo percorsi interni: niente salti verso altri siti.
  const to = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  return <SetupGuide onDone={() => navigate(to, { replace: true })} />;
}
