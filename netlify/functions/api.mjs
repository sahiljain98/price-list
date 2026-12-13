// Netlify Function: runs the same API as the Node server (server/app.js) for every /api/* request.
// Data lives in Netlify Blobs (store "price-list"): the catalog under "catalog", saved quotes under
// "quotes". The first request seeds the catalog from the data/catalog.json bundled with this deploy.
//
// Environment variables (Netlify: Project configuration → Environment variables):
//   ADMIN_PIN        PIN for editing and saved quotes (4+ characters). The only one you need.
//   SESSION_SECRET   optional: if unset, a random one is created once and kept in Blobs
//   SESSION_DAYS     how long an unlock lasts (default 30)

import { randomBytes } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { createApp } from '../../server/app.js';
import { createRepositories } from '../../server/repositories/index.js';
import seed from '../../data/catalog.json' with { type: 'json' };
const MAX_BODY = 6 * 1024 * 1024; // Netlify's request limit for synchronous functions

let appPromise; // reused while this function instance stays warm

/**
 * The login-signing secret: SESSION_SECRET if you set one, otherwise a random secret the app
 * creates once and keeps in the same private Blobs store, so every function instance agrees.
 */
async function sessionSecret(store) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  let secret = await store.get('session-secret', { consistency: 'strong' });
  if (!secret) {
    await store.set('session-secret', randomBytes(32).toString('base64url'), { onlyIfNew: true });
    secret = await store.get('session-secret', { consistency: 'strong' });
  }
  return secret;
}

function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const blobStore = getStore({ name: 'price-list', consistency: 'strong' });
      const config = {
        dataSource: 'netlify-blobs',
        adminPin: process.env.ADMIN_PIN || '',
        sessionSecret: await sessionSecret(blobStore),
        sessionDays: Number(process.env.SESSION_DAYS) || 30,
        requireSessionSecret: true,
      };
      return createApp({ repos: createRepositories(config, { blobStore, seed }), config });
    })().catch(err => { appPromise = null; throw err; });
  }
  return appPromise;
}

export default async (req, context) => {
  const url = new URL(req.url);
  let body = null;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    body = Buffer.from(await req.arrayBuffer());
    if (body.length > MAX_BODY) {
      return new Response('{"error":"Request too large"}', { status: 413, headers: { 'Content-Type': 'application/json' } });
    }
  }
  const headers = {};
  req.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });

  const out = await (await getApp()).handle({ method: req.method, url, headers, body, ip: context.ip || '' });
  const noBody = out.body === undefined || out.status === 204 || out.status === 304;
  return new Response(noBody ? null : out.body, { status: out.status, headers: out.headers });
};

export const config = { path: '/api/*' };
