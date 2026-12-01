// Prezzi pubblici: la landing li legge senza caricare Firebase.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export type Plan = { plan: 'yearly' | 'monthly'; amount: number; currency: string; interval: string | null; trialDays: number };

export async function getPlans(): Promise<{ plans: Plan[] }> {
  const res = await fetch(`${BASE}/v1/plans`);
  if (!res.ok) throw new Error('plans_unavailable');
  return res.json();
}

/** Quanto costa al mese l'annuale, arrotondato per difetto al centesimo. */
export const perMonth = (yearly: number) => Math.floor((yearly / 12) * 100) / 100;

/** Di quanto l'annuale costa meno di 12 mesi del mensile, in percentuale intera. */
export const savePct = (yearly: number, monthly: number) => Math.round((1 - yearly / (monthly * 12)) * 100);

export function money(amount: number, currency = 'usd') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: amount % 1 ? 2 : 0 }).format(amount);
}

// Lifetime (backend lib/lifetime.js): pubblico, serve alla pagina prezzi. Senza Firebase, come i piani.
export type Lifetime = { available: boolean; currency?: string; tier?: number; cents?: number; left?: number | null; tiers?: { cents: number; spots: number | null }[]; trial?: { available: boolean; days?: number; cents?: number } };
export async function getLifetimePublic(): Promise<Lifetime> {
  const res = await fetch(`${BASE}/v1/lifetime`);
  if (!res.ok) return { available: false };
  return res.json();
}
