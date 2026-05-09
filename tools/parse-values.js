#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, '..', 'Список из 200 ценностей.txt');

const text = readFileSync(SRC, 'utf8');
const re = /^(\d+)\.\s*(.+?)\.?\s*$/;
const items = [];

for (const raw of text.split(/\r?\n/)) {
  const line = raw.trim();
  if (!line) continue;
  const m = re.exec(line);
  if (!m) continue;
  items.push({ n: Number(m[1]), name: m[2].trim() });
}

items.sort((a, b) => a.n - b.n);

const seen = new Set();
const out = [];
for (const it of items) {
  if (seen.has(it.n)) continue;
  seen.add(it.n);
  const id = 's' + String(it.n).padStart(3, '0');
  out.push({ id, name: it.name });
}

if (out.length !== 200) {
  console.error(`warning: parsed ${out.length} items, expected 200`);
}

process.stdout.write(JSON.stringify(out));
process.stdout.write('\n');
