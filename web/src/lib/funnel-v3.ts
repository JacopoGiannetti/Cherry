import { derive, TAKEOUT_USD, type Funnel } from './funnel';

// Onboarding v3 (in prova): calcoli e testi condivisi tra onboarding e paywall.
// Stessa formula dello scontrino dell'onboarding attuale.
export const monthlySpend = (f: Funnel) => Math.round((f.takeout * 4.3 * f.household * TAKEOUT_USD) / 5) * 5;
export const yearlyKept = (f: Funnel) => derive(f).monthly * 12;
export const COOK_FOR: Record<NonNullable<Funnel['cookFor']>, { label: string; paywall: string }> = {
  partner: { label: 'My partner', paywall: 'for the two of you' },
  friends: { label: 'My friends', paywall: 'for your friends' },
  family: { label: 'My family', paywall: 'for your family' },
  me: { label: 'Just me. I deserve it.', paywall: 'just for you' },
};
export function nightOf(iso?: string) {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  return {
    day: d.toLocaleDateString('en-US', { weekday: 'long' }),
    short: d.toLocaleDateString('en-US', { weekday: 'short' }),
    date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  };
}
