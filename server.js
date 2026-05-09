#!/usr/bin/env node
// Локальный dev-сервер на стандартной библиотеке Node.js.
// Для продакшена на Cloudflare используются functions/ — см. README.

import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

import {
  canonicalize,
  hashFromCanonical,
  repairInvariants,
  escapeForScriptTag,
} from './lib/canonical.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = resolve(__dirname, 'data');
const TEMPLATE_PATH = resolve(__dirname, 'index.html');
const MAX_BODY = 256 * 1024;

const HASH_PATH_RE = /^\/([A-Za-z0-9]{8,32})$/;
const APP_STATE_RE = /(<script id="app-state" type="application\/json">)[\s\S]*?(<\/script>)/;

const IS_MAIN = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

let TEMPLATE = '';
if (IS_MAIN) {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(TEMPLATE_PATH)) {
    console.error('Не найден index.html рядом с server.js');
    process.exit(1);
  }
  TEMPLATE = readFileSync(TEMPLATE_PATH, 'utf8');
}

function renderIndex(stateJson) {
  if (!stateJson) return TEMPLATE;
  const safe = escapeForScriptTag(stateJson);
  return TEMPLATE.replace(APP_STATE_RE, (_m, a, b) => a + safe + b);
}

function sendHtml(res, html, status = 200) {
  const body = Buffer.from(html, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}
function sendJson(res, obj, status = 200) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
  });
  res.end(body);
}
function sendText(res, text, status = 200) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
  });
  res.end(body);
}

async function readLimitedBody(req, limit) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const e = new Error('Body too large');
      e.code = 'BODY_TOO_LARGE';
      throw e;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleSave(req, res) {
  let raw;
  try {
    raw = await readLimitedBody(req, MAX_BODY);
  } catch (e) {
    if (e.code === 'BODY_TOO_LARGE') return sendText(res, 'Body too large', 413);
    return sendText(res, 'Read error', 400);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return sendText(res, 'Invalid JSON', 400);
  }

  const repaired = repairInvariants(parsed);
  const canonical = canonicalize(repaired);

  let charCount = 12;
  while (charCount <= 32) {
    const hash = await hashFromCanonical(canonical, charCount);
    const file = join(DATA_DIR, hash + '.json');
    if (!existsSync(file)) {
      writeFileSync(file, canonical, 'utf8');
      return sendJson(res, { hash });
    }
    const existing = readFileSync(file, 'utf8');
    if (existing === canonical) {
      return sendJson(res, { hash });
    }
    charCount += 2;
  }
  return sendText(res, 'Hash collision could not be resolved', 500);
}

if (IS_MAIN) {
  const server = createServer((req, res) => {
    try {
      if (req.method === 'GET') {
        if (req.url === '/' || req.url === '') {
          return sendHtml(res, renderIndex(''));
        }
        if (req.url === '/robots.txt') {
          const robots = readFileSync(resolve(__dirname, 'robots.txt'), 'utf8');
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end(robots);
        }
        const m = HASH_PATH_RE.exec(req.url);
        if (m) {
          const file = join(DATA_DIR, m[1] + '.json');
          if (!existsSync(file)) return sendText(res, 'Not Found', 404);
          const json = readFileSync(file, 'utf8');
          return sendHtml(res, renderIndex(json));
        }
        return sendText(res, 'Not Found', 404);
      }

      if (req.method === 'POST' && req.url === '/api/save') {
        return handleSave(req, res);
      }

      return sendText(res, 'Method Not Allowed', 405);
    } catch (e) {
      console.error('Ошибка обработки запроса:', e);
      if (!res.headersSent) sendText(res, 'Internal Server Error', 500);
    }
  });

  server.listen(PORT, HOST, () => {
    console.log(`http://${HOST}:${PORT}`);
  });
}
