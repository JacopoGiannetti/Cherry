// Accesso con un codice via email (dal 1 dic 2026 sul sito non si crea l'account prima di pagare).
//
// Chi finisce l'onboarding entra come utente anonimo di Firebase e paga con quello: l'email la
// chiede Stripe e il webhook la salva in users/{uid}.stripe.email. Per rientrare (altro telefono,
// browser svuotato) si scrive quell'email, arriva un codice di 6 cifre, e con il codice si sceglie
// la password. Il server cerca l'account con l'abbonamento attivo legato all'email, gli mette
// l'email (se era anonimo) e restituisce un token Firebase per entrare.
const crypto = require('crypto');
const { keys } = require('../config/keys');
const { db, auth, FieldValue } = require('./firebase');
const { isEntitled } = require('./entitlement');

const TTL_MS = 10 * 60 * 1000;   // il codice vale 10 minuti
const MAX_TRIES = 5;             // poi serve un codice nuovo
const GAP_MS = 30 * 1000;        // un nuovo invio allo stesso indirizzo al massimo ogni 30 s

const norm = (email) => String(email || '').trim().toLowerCase();
const validEmail = (e) => e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const docOf = (email) => db().doc(`loginCodes/${crypto.createHash('sha256').update(email).digest('hex').slice(0, 40)}`);
const hashOf = (email, code) => crypto.createHmac('sha256', keys.hmacSecret || keys.firebase.projectId).update(`login:${email}:${code}`).digest('hex');

/** L'account di quell'email: prima quello con l'abbonamento attivo, poi quello con l'email su Firebase. */
async function ownerOf(email) {
  const uids = [];
  const fb = await auth().getUserByEmail(email).catch(() => null);
  if (fb) uids.push(fb.uid);
  const snap = await db().collection('users').where('stripe.email', '==', email).limit(5).get();
  for (const d of snap.docs) if (!uids.includes(d.id)) uids.push(d.id);
  for (const uid of uids) {
    const u = (await db().doc(`users/${uid}`).get()).data();
    if (isEntitled(u)) return uid;
  }
  return uids[0] || null;
}

function render(code) {
  const subject = `${code} is your Cherry code`;
  const text = `Your Cherry code is ${code}\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.`;
  const html = `<!doctype html><html><body style="margin:0;background:#F4EEE4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1B1313;">
<div style="max-width:420px;margin:0 auto;padding:48px 24px;text-align:center;">
<p style="font-size:20px;font-weight:800;margin:0 0 24px;">🍒 Cherry</p>
<p style="font-size:16px;margin:0 0 16px;">Your code to sign in:</p>
<p style="font-size:40px;font-weight:800;letter-spacing:8px;margin:0 0 24px;">${code}</p>
<p style="font-size:14px;line-height:1.5;color:#6F6560;margin:0;">It works for 10 minutes. If you did not ask for it, you can ignore this email.</p>
</div></body></html>`;
  return { subject, text, html };
}

async function sendMail(to, code) {
  if (!keys.mail.resendKey) throw Object.assign(new Error('mail not configured'), { status: 503 });
  const m = render(code);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${keys.mail.resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: keys.mail.from, to: [to], reply_to: 'support@hellocherry.app', subject: m.subject, html: m.html, text: m.text }),
  });
  if (!r.ok) throw new Error(`resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

/** Manda il codice. found:false se a quell'email non corrisponde nessun account. */
async function start(rawEmail) {
  const email = norm(rawEmail);
  if (!validEmail(email)) return { error: 'invalid_email' };
  const uid = await ownerOf(email);
  if (!uid) return { found: false };
  const ref = docOf(email);
  const cur = (await ref.get()).data();
  if (cur?.sentAt && Date.now() - cur.sentAt < GAP_MS && cur.exp > Date.now()) return { found: true, sent: true };
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await ref.set({ hash: hashOf(email, code), uid, exp: Date.now() + TTL_MS, tries: 0, sentAt: Date.now() });
  await sendMail(email, code);
  return { found: true, sent: true };
}

/**
 * Controlla il codice. Se l'account non ha ancora una password e non ne arriva una
 * (né skip), risponde needsPassword senza consumare il codice: il sito chiede la password
 * e richiama con lo stesso codice. Altrimenti restituisce il token per entrare.
 */
async function verify(rawEmail, rawCode, { password, skip } = {}) {
  const email = norm(rawEmail);
  const code = String(rawCode || '').replace(/\D/g, '');
  if (!validEmail(email) || code.length !== 6) return { error: 'invalid_code' };
  const ref = docOf(email);
  const cur = (await ref.get()).data();
  if (!cur || cur.exp < Date.now()) return { error: 'expired' };
  if (cur.tries >= MAX_TRIES) return { error: 'too_many' };
  if (!crypto.timingSafeEqual(Buffer.from(cur.hash), Buffer.from(hashOf(email, code)))) {
    await ref.set({ tries: FieldValue.increment(1) }, { merge: true });
    return { error: 'wrong_code' };
  }
  const user = await auth().getUser(cur.uid);
  const hasPassword = user.providerData.some((p) => p.providerId === 'password');
  if (!hasPassword && !skip && !password) return { needsPassword: true };
  if (password && String(password).length < 6) return { error: 'weak_password' };

  const update = {};
  if (!user.email) Object.assign(update, { email, emailVerified: true });
  else if (user.email === email && !user.emailVerified) update.emailVerified = true;
  if (password) update.password = String(password);
  if (Object.keys(update).length) {
    try { await auth().updateUser(cur.uid, update); } catch (e) {
      // L'email è già su un altro account Firebase (senza abbonamento): si entra lo stesso, senza password.
      console.warn('[login-code] updateUser:', e.code || e.message);
      if (update.password && !user.email) return { error: 'email_taken' };
    }
  }
  await ref.delete();
  return { token: await auth().createCustomToken(cur.uid) };
}

module.exports = { start, verify, norm };
