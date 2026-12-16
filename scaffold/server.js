#!/usr/bin/env node
/**
 * 移动原型工作室 · 零依赖本地服务
 *
 * 用法：
 *   node scaffold/server.js <PROTO_DIR> [--port 4321] [--no-open]
 *   node scaffold/server.js --watch <PROTO_DIR> [--timeout 600]
 *   node scaffold/server.js --status <PROTO_DIR>
 *
 * 能力：
 *   静态托管脚手架前端 + 原型目录（/proto/*）
 *   GET  /api/project            项目骨架
 *   GET  /api/revisions          pending 修订批次
 *   POST /api/revisions          落盘一批修订建议，SSE 广播
 *   GET  /api/events             SSE 事件流
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const HERE = __dirname;
const PUBLIC_DIR = path.join(HERE, 'public');

// ---------------------------------------------------------------- args

function parseArgs(argv) {
  const out = { dir: null, port: null, watch: false, status: false, timeout: 600, open: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--watch') out.watch = true;
    else if (a === '--status') out.status = true;
    else if (a === '--no-open') out.open = false;
    else if (a === '--port') out.port = Number(argv[++i]);
    else if (a === '--timeout') out.timeout = Number(argv[++i]);
    else if (!a.startsWith('--')) out.dir = a;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

function die(msg) {
  console.error(`\n[原型工作室] ${msg}\n`);
  process.exit(1);
}

if (!args.dir) {
  die('缺少原型目录参数。\n  例：node scaffold/server.js ./prototype\n  监听修订：node scaffold/server.js --watch ./prototype');
}

const PROTO_DIR = path.resolve(args.dir);
if (!fs.existsSync(PROTO_DIR)) die(`原型目录不存在：${PROTO_DIR}`);

const PAGES_DIR = path.join(PROTO_DIR, 'pages');
const REV_PENDING = path.join(PROTO_DIR, 'revisions', 'pending');
const REV_ARCHIVE = path.join(PROTO_DIR, 'revisions', 'archive');
const NOTES_DIR = path.join(PROTO_DIR, 'notes');

// ---------------------------------------------------------------- helpers

function ensureDirs() {
  for (const d of [PAGES_DIR, REV_PENDING, REV_ARCHIVE, NOTES_DIR]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

function mimeOf(p) {
  return MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
}

/** 只在 root 内解析，防目录穿越 */
function insideSafe(root, target) {
  const resolved = path.resolve(root, '.' + path.posix.normalize('/' + target));
  return resolved === root || resolved.startsWith(root + path.sep) ? resolved : null;
}

function sendFile(res, filePath, { noCache = false } = {}) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }
    res.writeHead(200, {
      'content-type': mimeOf(filePath),
      'cache-control': noCache ? 'no-store' : 'no-cache',
      'access-control-allow-origin': '*'
    });
    res.end(buf);
  });
}

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- revisions

async function listPending() {
  let names = [];
  try {
    names = await fsp.readdir(REV_PENDING);
  } catch {
    return [];
  }
  const batches = [];
  for (const n of names.filter((x) => x.endsWith('.json')).sort()) {
    try {
      const raw = await fsp.readFile(path.join(REV_PENDING, n), 'utf8');
      const data = JSON.parse(raw);
      data._file = n;
      batches.push(data);
    } catch {
      /* 跳过损坏文件 */
    }
  }
  return batches;
}

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ---------------------------------------------------------------- SSE

const clients = new Set();

function broadcast(type, payload) {
  const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

// ---------------------------------------------------------------- server

function nextFreePort(base) {
  return new Promise((resolve) => {
    const tryPort = (p, left) => {
      const probe = http.createServer();
      probe.once('error', () => {
        probe.close();
        if (left <= 0) resolve(p + 1);
        else tryPort(p + 1, left - 1);
      });
      probe.once('listening', () => probe.close(() => resolve(p)));
      probe.listen(p, '127.0.0.1');
    };
    tryPort(base, 20);
  });
}

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  try {
    spawn(cmd, [url], { detached: true, stdio: 'ignore', shell: process.platform === 'win32' }).unref();
  } catch {
    /* 忽略 */
  }
}

async function startServer() {
  ensureDirs();

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);

    // --- SSE
    if (pathname === '/api/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      });
      res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      clients.add(res);
      const ping = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          /* ignore */
        }
      }, 15000);
      req.on('close', () => {
        clearInterval(ping);
        clients.delete(res);
      });
      return;
    }

    // --- API
    if (pathname === '/api/project') {
      const file = path.join(PROTO_DIR, 'project.json');
      try {
        const raw = await fsp.readFile(file, 'utf8');
        json(res, 200, JSON.parse(raw));
      } catch (e) {
        json(res, 404, { error: 'project.json 缺失或格式错误', detail: String(e.message) });
      }
      return;
    }

    if (pathname === '/api/revisions' && req.method === 'GET') {
      json(res, 200, { batches: await listPending() });
      return;
    }

    if (pathname === '/api/revisions' && req.method === 'POST') {
      let payload;
      try {
        payload = JSON.parse(await readBody(req));
      } catch (e) {
        json(res, 400, { error: '请求体不是合法 JSON', detail: String(e.message) });
        return;
      }
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (!items.length) {
        json(res, 400, { error: '没有可提交的修订条目' });
        return;
      }
      const batchId = payload.batchId || `rev-${Date.now()}`;
      const batch = {
        batchId,
        createdAt: new Date().toISOString(),
        project: payload.project || '',
        items: items.map((it) => ({
          pageId: it.pageId || '',
          pageTitle: it.pageTitle || '',
          state: it.state || 'default',
          selector: it.selector || '',
          hit: it.hit || '',
          label: it.label || '',
          text: it.text || '',
          outerHTML: (it.outerHTML || '').slice(0, 300),
          rect: it.rect || null,
          comment: String(it.comment || '').trim(),
          kind: ['change', 'remove', 'add', 'question'].includes(it.kind) ? it.kind : 'change',
          status: 'pending',
          createdAt: it.createdAt || new Date().toISOString()
        }))
      };

      ensureDirs();
      const file = path.join(REV_PENDING, `${stamp()}-${batchId}.json`);
      await fsp.writeFile(file, JSON.stringify(batch, null, 2), 'utf8');

      broadcast('revision', batch);
      console.log(
        `\n[修订提交] ${batch.items.length} 条 · ${batchId}\n` +
          batch.items.map((i) => `  · [${i.pageTitle}] ${i.label || i.selector} — ${i.comment}`).join('\n') +
          '\n'
      );
      json(res, 200, { ok: true, batchId, file: path.relative(PROTO_DIR, file), count: batch.items.length });
      return;
    }

    // --- 原型目录静态资源
    if (pathname.startsWith('/proto/')) {
      const rel = pathname.slice('/proto/'.length);
      const target = insideSafe(PROTO_DIR, rel);
      if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('404');
        return;
      }
      sendFile(res, target, { noCache: true });
      return;
    }

    // --- 脚手架前端
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const target = insideSafe(PUBLIC_DIR, rel);
    if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
      sendFile(res, target, { noCache: true });
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  };

  let port = args.port || 4321;
  port = await nextFreePort(port);

  const server = http.createServer((req, res) => {
    handler(req, res).catch((e) => {
      console.error('[请求异常]', e);
      try {
        json(res, 500, { error: String(e.message) });
      } catch {
        /* ignore */
      }
    });
  });

  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/`;
    console.log(`
  移动原型工作室已启动
  ────────────────────────────────
  地址    ${url}
  原型    ${PROTO_DIR}
  修订    ${REV_PENDING}
  ────────────────────────────────
  提交的修订会写入 revisions/pending/，Agent 可在此目录感知。
  停止服务：Ctrl+C
`);
    if (args.open) openBrowser(url);
  });

  server.on('error', (e) => die(`服务启动失败：${e.message}`));
}

// ---------------------------------------------------------------- watch mode

async function watchRevisions() {
  ensureDirs();
  const seen = new Set();
  try {
    for (const n of await fsp.readdir(REV_PENDING)) {
      if (n.endsWith('.json')) seen.add(n);
    }
  } catch {
    /* ignore */
  }

  const initial = seen.size;
  console.log(`[监听] 目录 ${REV_PENDING}`);
  console.log(`[监听] 已有待处理批次 ${initial} 个，等待新提交…`);

  if (initial > 0) {
    const batches = await listPending();
    emitBatches(batches, 'EXISTING');
    if (args.timeout > 0) process.exit(0);
  }

  const deadline = args.timeout > 0 ? Date.now() + args.timeout * 1000 : Infinity;
  const timer = setInterval(async () => {
    let names = [];
    try {
      names = await fsp.readdir(REV_PENDING);
    } catch {
      /* ignore */
    }
    const fresh = names.filter((n) => n.endsWith('.json') && !seen.has(n));
    if (fresh.length) {
      clearInterval(timer);
      const batches = [];
      for (const n of fresh) {
        try {
          const data = JSON.parse(await fsp.readFile(path.join(REV_PENDING, n), 'utf8'));
          batches.push(data);
        } catch {
          /* ignore */
        }
      }
      emitBatches(batches, 'NEW');
      process.exit(0);
    }
    if (Date.now() > deadline) {
      clearInterval(timer);
      console.log(`\n[监听] ${args.timeout}s 内没有新的修订提交。\n`);
      process.exit(2);
    }  }, 800);
}

function emitBatches(batches, tag) {
  console.log(`\n===== REVISIONS ${tag} ${batches.length} batch(es) =====`);
  for (const b of batches) {
    console.log(JSON.stringify(b, null, 2));
  }
  console.log(`===== END REVISIONS =====\n`);
}

async function printStatus() {
  ensureDirs();
  const batches = await listPending();
  if (!batches.length) {
    console.log('没有待处理的修订批次。');
    return;
  }
  console.log(`待处理修订：${batches.length} 批，共 ${batches.reduce((n, b) => n + (b.items || []).length, 0)} 条\n`);
  for (const b of batches) {
    console.log(`· ${b._file}  (${(b.items || []).length} 条)`);
    for (const it of b.items || []) {
      console.log(`    [${it.pageTitle}] ${it.label || it.selector} — ${it.comment}`);
    }
  }
  console.log('');
}

// ---------------------------------------------------------------- main

if (args.status) {
  printStatus().catch((e) => die(e.message));
} else if (args.watch) {
  watchRevisions().catch((e) => die(e.message));
} else {
  startServer().catch((e) => die(e.message));
}
