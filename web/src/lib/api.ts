import { auth } from './firebase';

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const headers: Record<string, string> = {};
  const user = auth.currentUser;
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${BASE}/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network', "Can't reach Cherry. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'error', data.message || 'Something went wrong. Try again.');
  return data as T;
}

export { getPlans, money, type Plan } from './plans';
export const importRecipe = (url: string) => api<{ id: string; existing: boolean }>('/import', { url });
export const startCheckout = (plan: 'yearly' | 'monthly', meta?: Record<string, unknown>, fid?: string) => api<{ url: string }>('/checkout', { plan, meta, fid });
export type PaywallOffer = { available: boolean; listCents?: number; offerCents?: number; currency?: string; endsAt?: number | null };
/** L'offerta del paywall: show=true la fa partire (da lì vale 48 ore). */
export const getPaywallOffer = (show = false) => api<PaywallOffer>('/paywall-offer', { show });
// Special offer a tempo del paywall v3 (backend lib/welcome-offer.js): il timer lo decide il server.
export const getWelcome = (show = false) => api<PaywallOffer>('/paywall-welcome', { show });
export const startWelcomeCheckout = (special: boolean, meta?: Record<string, unknown>, fid?: string) => api<{ url: string }>('/checkout/welcome', { special, meta, fid });
// Paywall lifetime (backend lib/lifetime.js): scaglione e posti veri, pagamento singolo.
export type LifetimeStatus = { available: boolean; currency?: string; tier?: number; cents?: number; left?: number | null; tiers?: { cents: number; spots: number | null }[] };
export const getLifetime = () => api<LifetimeStatus>('/lifetime');
// Prova di 3 giorni con la carta, poi annuale (backend lib/trial.js).
export type TrialStatus = { available: boolean; days?: number; cents?: number; currency?: string };
export const getTrial = () => api<TrialStatus>('/trial');
export const startTrialCheckout = (meta?: Record<string, unknown>, fid?: string) => api<{ url: string }>('/checkout/trial', { meta, fid });
// Paywall v6: tre piani col primo periodo scontato + downsell (backend lib/intro.js).
export const startIntroCheckout = (plan: 'week' | 'month' | 'year' | 'quarter' | 'week99' | 'year50' | 'month15' | 'year60' | 'year40' | 'year60f' | 'year40f' | 'year49d' | 'weekf' | 'year49t' | 'year60t' | 'year49c' | 'year49z' | 'year40z' | 'year49zd', meta?: Record<string, unknown>, fid?: string) => api<{ url: string }>('/checkout/intro', { plan, meta, fid });
/** Lo stesso checkout, ma da montare dentro la pagina (modulo di Stripe nel paywall). */
export const startIntroEmbedded = (plan: 'week' | 'month' | 'year' | 'quarter' | 'week99' | 'year50' | 'month15' | 'year60' | 'year40' | 'year60f' | 'year40f' | 'year49d' | 'weekf' | 'year49t' | 'year60t' | 'year49c' | 'year49z' | 'year40z' | 'year49zd', meta?: Record<string, unknown>, fid?: string) => api<{ clientSecret: string }>('/checkout/intro', { plan, meta, fid, embedded: 'embedded_page' });
export const startLifetimeCheckout = (meta?: Record<string, unknown>, fid?: string) => api<{ url: string }>('/checkout/lifetime', { meta, fid });
export const startOfferCheckout = (meta?: Record<string, unknown>, fid?: string) => api<{ url: string }>('/checkout/offer', { meta, fid });
export const sendRegistrationEvent = (meta: Record<string, unknown>, eventId: string) => api<{ sent: boolean }>('/meta/registration', { meta, eventId, url: location.href }).catch(() => null);
export const confirmCheckout = (session: string) => api<{ entitled: boolean; trial?: boolean; value?: number; currency?: string; plan?: string; email?: string | null }>('/checkout/confirm', { session });
// Accesso con il codice via email (per chi ha pagato senza account).
export const sendLoginCode = (email: string) => api<{ found?: boolean; sent?: boolean }>('/auth/code', { email: email.trim() });
export const verifyLoginCode = (email: string, code: string, opts: { password?: string; skip?: boolean } = {}) =>
  api<{ token?: string; needsPassword?: boolean }>('/auth/verify', { email: email.trim(), code, ...opts });
export const openPortal = (opts: { change?: boolean; plan?: 'month' | 'year' } = {}) => api<{ url: string }>('/portal', opts);
export const saveProfile = (profile: Record<string, unknown>) => api('/profile', profile);
export const deleteAccount = () => api('/account/delete', {});

import type { Recipe } from './types';
export const startPreview = (url: string) => api<{ id: string }>('/preview', { url });
export const getPreview = (id: string) => api<{ status: 'running' | 'done' | 'error'; stage: string; recipe: Recipe | null; error: string | null }>(`/preview/${id}`);
export const embedFor = (url: string) => api<{ embed: import('./types').Embed; platform: string }>('/embed', { url });
export const refreshCover = (id: string) => api<{ imageUrl: string }>(`/recipes/${id}/cover`, {});
export const regenerateFrames = (id: string) => api<{ started: boolean }>(`/recipes/${id}/frames`, {});
export const resolveEmbed = (id: string) => api<{ embed: import('./types').Embed | null }>(`/recipes/${id}/embed`, {});

/**
 * Il file del video di un reel Instagram, da riprodurre in un <video> nostro (salto e loop).
 * 1) la funzione del sito, che legge la pagina embed pubblica (gratis);
 * 2) per le ricette salvate, il backend (stesso servizio dell'import).
 */
export async function instagramVideo(shortcode: string, recipeId?: string, fresh = false): Promise<string | null> {
  const site = import.meta.env.DEV ? 'https://hellocherry.app' : '';
  try {
    const r = await fetch(`${site}/api/ig/${encodeURIComponent(shortcode)}${fresh ? '?fresh=1' : ''}`);
    if (r.ok) { const d = await r.json(); if (d.url) return d.url; }
  } catch { /* si prova il backend */ }
  if (!recipeId || recipeId === 'preview' || !auth.currentUser) return null;
  try { return (await api<{ url: string }>(`/recipes/${recipeId}/video${fresh ? '?fresh=1' : ''}`)).url || null; } catch { return null; }
}
