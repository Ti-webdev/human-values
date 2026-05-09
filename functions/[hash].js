// GET /<hash> — Cloudflare Pages Function.
// Достаёт state из KV по хешу и встраивает в index.html.
// Если хеш не подходит под регекс — отдаёт обычный index.html (как будто это не хеш-маршрут).

import { escapeForScriptTag } from '../lib/canonical.js';

const HASH_RE = /^[A-Za-z0-9]{8,32}$/;
const APP_STATE_RE = /(<script id="app-state" type="application\/json">)[\s\S]*?(<\/script>)/;

export async function onRequestGet({ params, request, env }) {
  const hash = params.hash;
  if (!HASH_RE.test(hash)) {
    return new Response('Not Found', { status: 404 });
  }
  if (!env.STATES) {
    return new Response('KV namespace STATES is not bound', { status: 500 });
  }

  const json = await env.STATES.get(hash);
  if (json == null) return new Response('Not Found', { status: 404 });

  const url = new URL(request.url);
  url.pathname = '/index.html';
  const assetReq = new Request(url.toString(), { method: 'GET', headers: request.headers });
  const assetRes = await env.ASSETS.fetch(assetReq);
  if (!assetRes.ok) {
    return new Response('Template not available', { status: 500 });
  }
  let html = await assetRes.text();

  const safe = escapeForScriptTag(json);
  html = html.replace(APP_STATE_RE, (_m, a, b) => a + safe + b);

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Robots-Tag': 'index,follow',
    },
  });
}
