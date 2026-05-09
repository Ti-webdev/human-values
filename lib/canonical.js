// Канонизация state, sha-256 хеш через 12 символов base32 Crockford,
// валидация инвариантов. Работает в браузере, Node 20+, Cloudflare Workers —
// везде, где есть Web Crypto (globalThis.crypto.subtle).

export const STATE_VERSION = 1;
export const STEPS = ['select', 'top10', 'top5', 'result'];
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') {
    const out = {};
    for (const k of Object.keys(o).sort()) out[k] = sortKeys(o[k]);
    return out;
  }
  return o;
}

export function canonicalize(state) {
  const sorted = sortKeys({
    v: state.v,
    step: state.step,
    values: state.values.map(v => ({ id: v.id, name: v.name })),
    selected: [...state.selected].sort(),
    top10: [...state.top10].sort(),
    top5: [...state.top5].sort(),
  });
  return JSON.stringify(sorted);
}

export function bytesToBase32Crockford(bytes, charCount) {
  let out = '';
  let bits = 0;
  let bitCount = 0;
  let i = 0;
  while (out.length < charCount) {
    if (bitCount < 5) {
      if (i < bytes.length) {
        bits = ((bits << 8) | bytes[i++]) >>> 0;
        bitCount += 8;
      } else {
        bits = (bits << (5 - bitCount)) >>> 0;
        bitCount = 5;
      }
    }
    bitCount -= 5;
    out += CROCKFORD_ALPHABET[(bits >> bitCount) & 31];
    bits &= (1 << bitCount) - 1;
  }
  return out;
}

export async function hashFromCanonical(canonical, charCount = 12) {
  const data = new TextEncoder().encode(canonical);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return bytesToBase32Crockford(new Uint8Array(buf), charCount);
}

export function repairInvariants(state) {
  if (!state || typeof state !== 'object') {
    return { v: STATE_VERSION, step: 'select', values: [], selected: [], top10: [], top5: [] };
  }
  if (!Array.isArray(state.values)) state.values = [];

  const seen = new Set();
  state.values = state.values.filter(v => {
    if (!v || typeof v.id !== 'string' || typeof v.name !== 'string') return false;
    if (seen.has(v.id)) return false;
    seen.add(v.id);
    return true;
  }).map(v => ({ id: v.id, name: v.name }));

  const valid = new Set(state.values.map(v => v.id));
  state.selected = (Array.isArray(state.selected) ? state.selected : [])
    .filter(id => typeof id === 'string' && valid.has(id));

  const sel = new Set(state.selected);
  state.top10 = (Array.isArray(state.top10) ? state.top10 : [])
    .filter(id => typeof id === 'string' && sel.has(id));

  const t10 = new Set(state.top10);
  state.top5 = (Array.isArray(state.top5) ? state.top5 : [])
    .filter(id => typeof id === 'string' && t10.has(id));

  if (!STEPS.includes(state.step)) state.step = 'select';
  if (state.step === 'result' && state.top5.length !== 5) state.step = 'top5';
  if ((state.step === 'top5' || state.step === 'result') && state.top10.length !== 10) state.step = 'top10';
  if ((state.step === 'top10' || state.step === 'top5' || state.step === 'result') && state.selected.length <= 10) state.step = 'select';

  state.v = STATE_VERSION;
  return state;
}

export function escapeForScriptTag(json) {
  return json.replace(/<\/script/gi, '<\\/script');
}
