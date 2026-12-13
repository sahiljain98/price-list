/**
 * PIN-based login for editing and saved quotes.
 * - The PIN comes from the ADMIN_PIN environment variable. Without it, editing is off.
 * - A correct PIN returns a signed token (HMAC-SHA256) that the browser sends as
 *   "Authorization: Bearer <token>". Tokens expire after SESSION_DAYS (default 30).
 * - Wrong PINs are rate limited per IP.
 */
import crypto from 'node:crypto';

function createAuth({ pin, secret, ttlDays = 30, requireSecret = false }) {
  // Serverless hosts (Netlify) run many short-lived copies, so a random key would log you
  // out at random: there a fixed SESSION_SECRET is required before editing turns on.
  const pinOk = typeof pin === 'string' && pin.length >= 4;
  const enabled = pinOk && (!requireSecret || (typeof secret === 'string' && secret.length >= 16));
  const disabledReason = enabled ? null
    : !pinOk ? 'Set ADMIN_PIN (4 or more characters) on the server to turn on editing.'
    : 'Set SESSION_SECRET (16 or more random characters) on the server to turn on editing.';
  const key = secret ? Buffer.from(secret) : crypto.randomBytes(32);
  const attempts = new Map(); // ip -> { count, resetAt }
  const MAX_TRIES = 5, WINDOW_MS = 15 * 60 * 1000;

  const b64 = buf => Buffer.from(buf).toString('base64url');
  const sign = data => crypto.createHmac('sha256', key).update(data).digest('base64url');
  const sameSecret = (a, b) => {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
  };

  function login(givenPin, ip) {
    if (!enabled) return { ok: false, status: 503, error: `Editing is turned off. ${disabledReason}` };
    const now = Date.now();
    const a = attempts.get(ip);
    if (a && a.resetAt > now && a.count >= MAX_TRIES) {
      return { ok: false, status: 429, error: 'Too many wrong PINs. Try again in a few minutes.' };
    }
    if (!sameSecret(givenPin, pin)) {
      const next = a && a.resetAt > now ? { count: a.count + 1, resetAt: a.resetAt } : { count: 1, resetAt: now + WINDOW_MS };
      attempts.set(ip, next);
      return { ok: false, status: 401, error: 'Wrong PIN' };
    }
    attempts.delete(ip);
    const expiresAt = now + ttlDays * 86400000;
    const payload = b64(JSON.stringify({ exp: expiresAt }));
    return { ok: true, token: `${payload}.${sign(payload)}`, expiresAt };
  }

  function verify(req) {
    if (!enabled) return false;
    const m = /^Bearer ([\w-]+)\.([\w-]+)$/.exec(req.headers.authorization || '');
    if (!m) return false;
    const [, payload, sig] = m;
    const expected = sign(payload);
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
    try {
      return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now();
    } catch { return false; }
  }

  return { enabled, disabledReason, login, verify };
}

export { createAuth };
