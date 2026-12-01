// Chi può usare le funzioni a pagamento. Un abbonamento vale ovunque:
// Stripe (web) o App Store (Superwall, app iOS). Letto sempre dal
// server: il client non può scriversi da solo questi campi (firestore.rules).
const { db } = require('./firebase');

const STRIPE_OK = new Set(['active', 'trialing', 'past_due']);

function isEntitled(user) {
  if (!user) return false;
  const s = user.stripe?.status;
  // A fine prova con la carta rifiutata lo stato è "past_due": niente accesso finché non paga davvero.
  // Per chi ha già pagato (rinnovo con carta scaduta) "past_due" lascia l'accesso come prima.
  if (s === 'past_due' && user.stripe?.trialEnd && !user.stripe?.paidAt) return false;
  if (STRIPE_OK.has(s)) return true;
  if (user.subscription?.status === 'active') return true;
  // Accesso a vita (paywall lifetime, lib/lifetime.js): pagato una volta, si spegne solo col rimborso.
  if (user.lifetime?.active === true) return true;
  return false;
}

async function requireEntitlement(req, res, next) {
  try {
    const snap = await db().doc(`users/${req.uid}`).get();
    if (isEntitled(snap.exists ? snap.data() : null)) return next();
    return res.status(402).json({ error: 'subscription_required', message: 'Start your membership to use Cherry.' });
  } catch (e) {
    console.error('[entitlement] lettura fallita:', e.message);
    return res.status(503).json({ error: 'unavailable' });
  }
}

module.exports = { isEntitled, requireEntitlement };
