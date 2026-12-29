#!/usr/bin/env node
// Team Live: a read-only local dashboard of the build team.
//   node server.mjs [--project <dir>] [--session <id>] [--port 47950]
// Binds 127.0.0.1 only. Zero dependencies. Read-only. Message text is redacted and truncated.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildState, claudeProjectsDir, findProjectRoot, findSession, messageText } from './lib.mjs';
import { GitHub } from './github.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const cwd = process.cwd();
const projectArg = arg('project');
const projectRoot = findProjectRoot(projectArg || cwd) || (projectArg ? path.resolve(projectArg) : null);
const sessionId = arg('session') || process.env.TEAM_LIVE_SESSION;
const port = Number(arg('port') || process.env.TEAM_LIVE_PORT || 47950);
const projectsDir = claudeProjectsDir();

let session = null;
function locateSession() {
  session = findSession({ projectsDir, cwd, projectRoot, sessionId });
  return session;
}
locateSession();

let commits = [];
function refreshCommits() {
  if (!projectRoot) return;
  execFile('git', ['-C', projectRoot, 'log', '--format=%h%x09%cI%x09%s', '-8'], { timeout: 3000 }, (err, out) => {
    if (err) return;
    commits = out.trim().split('\n').filter(Boolean).map((l) => {
      const [hash, at, ...rest] = l.split('\t');
      return { hash, at, subject: rest.join('\t').slice(0, 100) };
    });
  });
}
refreshCommits();
setInterval(refreshCommits, 15000).unref();

const github = new GitHub(projectRoot);
github.init().catch(() => {});

function state() {
  if (!session || !sessionId) locateSession(); // a newer session may have started
  return buildState({ projectRoot, session, commits, github });
}

const html = () => fs.readFileSync(path.join(HERE, 'index.html'));
const clients = new Set();

function send(res, s) { res.write(`data: ${JSON.stringify(s)}\n\n`); }

let lastSig = '';
function broadcast(force = false) {
  if (!clients.size) return;
  const s = state();
  const sig = JSON.stringify({ ...s, now: 0, agents: s.agents.map((a) => ({ ...a, durationMs: 0 })) });
  if (!force && sig === lastSig) { for (const c of clients) c.write(': ping\n\n'); return; }
  lastSig = sig;
  for (const c of clients) send(c, s);
}
setInterval(() => broadcast(true), 2000).unref();

// Push sooner when a transcript or the leader feed changes.
let debounce = null;
function poke() { clearTimeout(debounce); debounce = setTimeout(() => broadcast(false), 250); }
function watch(p) { try { fs.watch(p, { persistent: false }, poke); } catch { /* not there yet */ } }
if (session) watch(session.subagentsDir);
if (projectRoot) { watch(path.join(projectRoot, '.team')); watch(path.join(projectRoot, '.team', 'live')); }

const server = http.createServer((req, res) => {
  // local only: refuse requests whose Host is not this loopback address (DNS rebinding)
  const host = String(req.headers.host || '');
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) { res.writeHead(403); return res.end(); }
  const url = new URL(req.url, 'http://127.0.0.1');
  const sec = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
  if (req.method !== 'GET') { res.writeHead(405, sec); return res.end(); }
  if (url.pathname === '/') {
    res.writeHead(200, { ...sec, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" });
    return res.end(html());
  }
  if (url.pathname === '/api/state') {
    res.writeHead(200, { ...sec, 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(state()));
  }
  if (url.pathname === '/api/message') {
    const text = messageText(url.searchParams.get('id') || '');
    res.writeHead(text == null ? 404 : 200, { ...sec, 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ text }));
  }
  if (url.pathname === '/events') {
    res.writeHead(200, { ...sec, 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    send(res, state());
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  res.writeHead(404, sec); res.end('not found');
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Team Live  http://127.0.0.1:${port}`);
  console.log(`  project: ${projectRoot || '(no .team/ found)'}`);
  console.log(`  session: ${session ? session.sessionId : '(none found yet)'}`);
});
