import { scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import verifier from './dlp-verifier.js';

const derive = promisify(scrypt);
const windowMs = 15 * 60 * 1000;

// One request returns only costs. No admin token or persistent session is issued.
export function createDlpCheck({ salt, hash } = verifier) {
  const attempts = new Map();
  const expected = Buffer.from(hash, 'hex');
  let busy = false;
  return async (pin, ip) => {
    const now = Date.now();
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const entry = attempts.get(ip) || { count: 0, until: now + windowMs };
    if (entry.count >= 5) return 429;
    if (busy) return 503;
    attempts.set(ip, entry);
    entry.count++;
    if (typeof pin !== 'string' || !/^\d{10}$/.test(pin)) return 401;
    busy = true;
    try {
      const actual = await derive(pin, salt, 32, { N: 65536, maxmem: 128 * 1024 * 1024 });
      if (!timingSafeEqual(actual, expected)) return 401;
      attempts.delete(ip);
      return 200;
    } finally {
      busy = false;
    }
  };
}
