// POST /api/save — Cloudflare Pages Function.
// Принимает JSON state, валидирует, канонизирует, хеширует, кладёт в KV.
// При коллизии расширяет префикс на 2 символа до полного sha256.

import { canonicalize, hashFromCanonical, repairInvariants } from '../../lib/canonical.js';

const MAX_BODY = 256 * 1024;

export async function onRequestPost({ request, env }) {
  if (!env.STATES) {
    return new Response('KV namespace STATES is not bound', { status: 500 });
  }

  const reader = request.body?.getReader();
  if (!reader) return new Response('No body', { status: 400 });

  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY) return new Response('Body too large', { status: 413 });
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  const text = new TextDecoder('utf-8').decode(buf);

  let parsed;
  try { parsed = JSON.parse(text); }
  catch { return new Response('Invalid JSON', { status: 400 }); }

  const repaired = repairInvariants(parsed);
  const canonical = canonicalize(repaired);

  let charCount = 12;
  while (charCount <= 32) {
    const hash = await hashFromCanonical(canonical, charCount);
    const existing = await env.STATES.get(hash);
    if (existing == null) {
      await env.STATES.put(hash, canonical);
      return jsonResponse({ hash });
    }
    if (existing === canonical) {
      return jsonResponse({ hash });
    }
    charCount += 2;
  }
  return new Response('Hash collision could not be resolved', { status: 500 });
}

export function onRequest() {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
