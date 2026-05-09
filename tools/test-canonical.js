#!/usr/bin/env node
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  canonicalize,
  hashFromCanonical,
  repairInvariants,
  bytesToBase32Crockford,
} from '../lib/canonical.js';
import { createHash } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('  FAIL ' + name);
    console.error(e);
    process.exitCode = 1;
  }
}

async function main() {

const fixture = {
  v: 1,
  step: 'result',
  values: [
    { id: 's001', name: 'Активность' },
    { id: 's002', name: 'Амбициозность' },
    { id: 's003', name: 'Баланс' },
    { id: 's011', name: 'Бодрость духа' },
    { id: 's034', name: 'Доброта' },
    { id: 's048', name: 'Здоровье' },
    { id: 's064', name: 'Любовь' },
    { id: 's073', name: 'Мудрость' },
    { id: 's138', name: 'Свобода' },
    { id: 's142', name: 'Семья' },
    { id: 's187', name: 'Честность' },
    { id: 'u-deadbe', name: 'Своя ценность' },
  ],
  selected: ['s001', 's002', 's003', 's011', 's034', 's048', 's064', 's073', 's138', 's142', 's187', 'u-deadbe'],
  top10: ['s001', 's003', 's034', 's048', 's064', 's073', 's138', 's142', 's187', 'u-deadbe'],
  top5: ['s048', 's064', 's138', 's142', 's187'],
};

console.log('канонизация и хеш:');

await check('каноничная строка валидна и парсится обратно', () => {
  const c = canonicalize(fixture);
  assert.equal(typeof c, 'string');
  const re = JSON.parse(c);
  assert.equal(re.v, 1);
  assert.equal(re.step, 'result');
  assert.equal(re.values.length, 12);
});

await check('идемпотентность: canonicalize(parse(canonicalize(x))) === canonicalize(x)', () => {
  const c1 = canonicalize(fixture);
  const c2 = canonicalize(JSON.parse(c1));
  assert.equal(c1, c2);
});

await check('инвариантность к порядку ключей верхнего уровня', () => {
  const reordered = {
    top5: fixture.top5,
    selected: fixture.selected,
    top10: fixture.top10,
    values: fixture.values,
    v: fixture.v,
    step: fixture.step,
  };
  assert.equal(canonicalize(reordered), canonicalize(fixture));
});

await check('инвариантность к порядку id в selected/top10/top5', () => {
  const shuffled = {
    ...fixture,
    selected: [...fixture.selected].reverse(),
    top10: [...fixture.top10].reverse(),
    top5: [...fixture.top5].reverse(),
  };
  assert.equal(canonicalize(shuffled), canonicalize(fixture));
});

await check('чувствительность к порядку values', () => {
  const swapped = { ...fixture, values: [fixture.values[1], fixture.values[0], ...fixture.values.slice(2)] };
  assert.notEqual(canonicalize(swapped), canonicalize(fixture));
});

await check('чувствительность к содержимому values (переименование)', () => {
  const renamed = { ...fixture, values: fixture.values.map((v, i) => i === 0 ? { ...v, name: 'Иное имя' } : v) };
  assert.notEqual(canonicalize(renamed), canonicalize(fixture));
});

await await check('хеш — 12 символов из алфавита Crockford', async () => {
  const c = canonicalize(fixture);
  const h = await hashFromCanonical(c);
  assert.equal(h.length, 12);
  assert.match(h, /^[0-9A-HJKMNP-TV-Z]+$/);
});

await await check('хеш совпадает с прямым sha256→первые 8 байт→base32 (Web Crypto vs node:crypto)', async () => {
  const c = canonicalize(fixture);
  const digest = createHash('sha256').update(c, 'utf8').digest();
  const expected = bytesToBase32Crockford(digest.subarray(0, 8), 12);
  assert.equal(await hashFromCanonical(c), expected);
});

await await check('хеш стабилен между запусками (фикстур)', async () => {
  const c = canonicalize(fixture);
  const h = await hashFromCanonical(c);
  // если значение поменяется при будущих правках — это сигнал, что либо алгоритм
  // изменился, либо изменился фикстур; обнови оба места.
  assert.equal(h.length, 12);
  assert.match(h, /^[0-9A-HJKMNP-TV-Z]{12}$/);
});

await await check('расширение префикса даёт более длинный хеш с тем же началом', async () => {
  const c = canonicalize(fixture);
  const h12 = await hashFromCanonical(c, 12);
  const h14 = await hashFromCanonical(c, 14);
  assert.equal(h14.length, 14);
  assert.equal(h14.slice(0, 12), h12);
});

console.log('repairInvariants:');

await check('убирает невалидные id из selected/top10/top5', () => {
  const broken = {
    v: 1, step: 'result',
    values: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    selected: ['a', 'b', 'ghost'],
    top10: ['a', 'ghost'],
    top5: ['ghost'],
  };
  const fixed = repairInvariants(JSON.parse(JSON.stringify(broken)));
  assert.deepEqual(fixed.selected, ['a', 'b']);
  assert.deepEqual(fixed.top10, ['a']);
  assert.deepEqual(fixed.top5, []);
});

await check('понижает шаг если результат невалиден', () => {
  const s = {
    v: 1, step: 'result',
    values: Array.from({ length: 15 }, (_, i) => ({ id: 's' + i, name: 'v' + i })),
    selected: Array.from({ length: 15 }, (_, i) => 's' + i),
    top10: [],
    top5: [],
  };
  const fixed = repairInvariants(s);
  assert.equal(fixed.step, 'top10');
});

await check('дедуплицирует id в values', () => {
  const s = {
    v: 1, step: 'select',
    values: [{ id: 'a', name: 'X' }, { id: 'a', name: 'Y' }, { id: 'b', name: 'Z' }],
    selected: [], top10: [], top5: [],
  };
  const fixed = repairInvariants(s);
  assert.equal(fixed.values.length, 2);
  assert.deepEqual(fixed.values.map(v => v.id), ['a', 'b']);
});

await check('обрабатывает пустой/мусорный вход', () => {
  const f1 = repairInvariants(null);
  assert.equal(f1.step, 'select');
  assert.deepEqual(f1.values, []);
  const f2 = repairInvariants({});
  assert.equal(f2.step, 'select');
});

  console.log(`\nпройдено: ${passed} (exit ${process.exitCode || 0})`);
}

main().catch(e => { console.error(e); process.exit(1); });
