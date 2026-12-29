// Team Live: read-only parsing of agent transcripts, the leader feed and team files.
// Everything returned is for a 127.0.0.1-only page. Text is truncated and secrets are redacted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TAIL_BYTES = 64 * 1024;
export const WORKING_MS = 90 * 1000;
export const RECENT_DONE_MS = 30 * 60 * 1000; // done agents stay on stage (dimmed) this long
export const STALE_MS = 6 * 60 * 60 * 1000;   // unfinished but silent this long -> history
export const PREVIEW = 160;
export const FULL_TEXT = 6000;
export const MAX_MESSAGES = 300;

// ---------- discovery ----------

/** Walk up from `start` to the first directory containing `.team/`. */
export function findProjectRoot(start) {
  let dir = path.resolve(start);
  for (;;) {
    try { if (fs.statSync(path.join(dir, '.team')).isDirectory()) return dir; } catch { /* keep walking */ }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** Claude Code names a project folder after its cwd with every non-alphanumeric char as "-". */
export function encodeProjectPath(p) { return path.resolve(p).replace(/[^A-Za-z0-9]/g, '-'); }

export function claudeProjectsDir(env = process.env) {
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
}

function safeMtime(f) { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }

/**
 * The session folder: the most recently active `<session>/subagents/` among the project
 * folders for the cwd, the project root and their ancestors. `sessionId` overrides.
 */
export function findSession({ projectsDir, cwd, projectRoot, sessionId }) {
  const cands = new Set();
  for (const s of [cwd, projectRoot].filter(Boolean)) {
    let d = path.resolve(s);
    for (;;) { cands.add(encodeProjectPath(d)); const up = path.dirname(d); if (up === d) break; d = up; }
  }
  let best = null;
  for (const enc of cands) {
    const pdir = path.join(projectsDir, enc);
    let names;
    try { names = fs.readdirSync(pdir); } catch { continue; }
    for (const name of names) {
      if (sessionId && name !== sessionId) continue;
      const sub = path.join(pdir, name, 'subagents');
      let st;
      try { st = fs.statSync(sub); } catch { continue; }
      if (!st.isDirectory()) continue;
      const sessionFile = path.join(pdir, `${name}.jsonl`);
      const m = Math.max(st.mtimeMs, safeMtime(sessionFile));
      if (!best || m > best.m) best = { m, sessionId: name, sessionDir: path.join(pdir, name), subagentsDir: sub, sessionFile };
    }
  }
  if (!best) return null;
  const { m, ...rest } = best;
  return rest;
}

// ---------- text helpers ----------

const SECRET_RES = [
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b(?:eyJ[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,}/g, // JWT
  /\b[A-Fa-f0-9]{40,}\b/g,                                // long hex
  /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{40,}={0,2}/g,      // long base64-ish
];

export function redact(s) {
  let out = String(s);
  for (const re of SECRET_RES) out = out.replace(re, '[redacted]');
  return out;
}

/** Remove harness noise (system reminders) and squeeze whitespace at the ends. */
export function cleanText(s) {
  return String(s).replace(/<system-reminder[^>]*>[\s\S]*?<\/system-reminder[^>]*>/g, '').trim();
}

export function preview(s, n = PREVIEW) {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}

// ---------- verbs ----------

const VERBS = {
  Read: 'reading', NotebookRead: 'reading',
  Edit: 'writing code', Write: 'writing code', MultiEdit: 'writing code', NotebookEdit: 'writing code',
  Bash: 'running a command', BashOutput: 'running a command', Monitor: 'watching a process',
  WebSearch: 'researching', WebFetch: 'researching',
  Grep: 'searching', Glob: 'searching', LSP: 'searching',
  Agent: 'delegating', Task: 'delegating', SendMessage: 'messaging',
  ToolSearch: 'loading tools', Skill: 'loading a skill',
  SubagentHandback: 'reporting back', TodoWrite: 'planning',
};

export function verbFor(tool) {
  if (!tool) return null;
  if (VERBS[tool]) return VERBS[tool];
  if (/browser|chrome|navigate|screenshot|computer/i.test(tool)) return 'checking the browser';
  if (tool.startsWith('mcp__')) return 'using a connector';
  return 'working';
}

/** Basename of the file a tool touched, or null. Never the path or contents. */
export function fileOf(input) {
  if (!input || typeof input !== 'object') return null;
  const p = input.file_path || input.notebook_path || input.path;
  if (typeof p !== 'string' || !p) return null;
  return path.basename(p).slice(0, 80);
}

const BRANCH_RE = /git\s+(?:-C\s+\S+\s+)?(?:push\s+(?:-[-\w]+\s+)*(?:origin|upstream)\s+(?:HEAD:)?|checkout\s+-[bB]\s+|switch\s+-[cC]\s+|branch\s+)([A-Za-z0-9._\/-]+)/g;

/** Branch names a shell command creates or pushes. */
export function branchesIn(cmd) {
  const out = [];
  if (typeof cmd !== 'string') return out;
  for (const m of cmd.matchAll(BRANCH_RE)) {
    const b = m[1].replace(/^refs\/heads\//, '');
    if (b && !b.startsWith('-') && b !== 'HEAD' && !/^(main|master)$/.test(b)) out.push(b);
  }
  return out;
}

/** `#123`, `issues/123`, `pull/45` references in text. */
export function refsIn(text) {
  const issues = new Set(), prs = new Set();
  if (typeof text !== 'string') return { issues: [], prs: [] };
  for (const m of text.matchAll(/\b(issues|pull)\/(\d{1,6})\b/g)) (m[1] === 'pull' ? prs : issues).add(+m[2]);
  for (const m of text.matchAll(/(?:^|[\s(\[,])#(\d{1,6})\b/g)) issues.add(+m[1]);
  for (const p of prs) issues.delete(p);
  return { issues: [...issues].slice(0, 6), prs: [...prs].slice(0, 4) };
}

// ---------- low-level file reads ----------

function withFd(file, fn, fallback) {
  let fd;
  try { fd = fs.openSync(file, 'r'); return fn(fd); }
  catch { return fallback; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

function readTail(fd, bytes) {
  const { size } = fs.fstatSync(fd);
  const len = Math.min(size, bytes);
  const buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, size - len);
  return { text: buf.toString('utf8'), partial: len < size };
}

/** Parse the complete JSON lines among the last `bytes` of a file (bad lines skipped). */
export function tailJsonl(file, bytes = TAIL_BYTES) {
  return withFd(file, (fd) => {
    let { text, partial } = readTail(fd, bytes);
    if (partial) text = text.slice(text.indexOf('\n') + 1); // drop the cut first line
    return parseLines(text);
  }, []);
}

export function parseLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* partial or corrupt line */ }
  }
  return out;
}

function ts(e) { const t = e && e.timestamp ? Date.parse(e.timestamp) : NaN; return Number.isFinite(t) ? t : null; }

// ---------- incremental transcript scanner ----------

/**
 * Per-file running summary, updated by reading only bytes appended since the last scan.
 * Tool-result lines (the bulk of a transcript) are skipped without JSON parsing.
 */
function newSummary() {
  return { pos: 0, size: 0, rest: [], tools: 0, firstTs: null, lastTs: null, last: null,
    prompt: null, messages: [], branches: [], lastText: null, reported: false };
}

const scanCache = new Map();

export function resetScanCache() { scanCache.clear(); }

function skipLine(buf) {
  const head = buf.subarray(0, 700).toString('utf8');
  if (/"type":"(?:api-request|data-flow|progress|summary|file-history)/.test(head)) return true;
  if (head.includes('"tool_use_id"') && !head.includes('"role":"assistant"')) return true; // tool result
  if (head.includes('"type":"attachment"') && !buf.includes('"queued_command"')) return true;
  return false;
}

function addMsg(sum, m) {
  const text = redact(cleanText(m.text || ''));
  if (!text) return;
  sum.messages.push({ ...m, text: text.slice(0, FULL_TEXT) });
}

export function applyEntry(sum, e) {
  if (!e || typeof e !== 'object') return;
  const t = ts(e);
  if (t != null) { if (sum.firstTs == null) sum.firstTs = t; sum.lastTs = t; }
  if (e.type === 'attachment' && e.attachment && e.attachment.type === 'queued_command') {
    const a = e.attachment;
    const at = ts(a) || t || sum.lastTs;
    if (a.origin && a.origin.kind === 'coordinator') addMsg(sum, { ts: at, dir: 'in', kind: 'message', text: a.prompt });
    else if (a.forwardedIntent && a.forwardedIntent.source === 'typed') {
      addMsg(sum, { ts: at, dir: 'user', kind: 'user', key: a.forwardedIntent.lineage || a.source_uuid, text: a.prompt });
    }
    return;
  }
  const msg = e.message;
  if (!msg) return;
  if (e.type === 'user' && msg.role === 'user') {
    const parts = typeof msg.content === 'string' ? [msg.content]
      : Array.isArray(msg.content) ? msg.content.filter((c) => c && c.type === 'text').map((c) => c.text) : [];
    const text = cleanText(parts.join('\n'));
    if (!text) return;
    if (sum.prompt == null) { sum.prompt = redact(text).slice(0, FULL_TEXT); addMsg(sum, { ts: t, dir: 'in', kind: 'prompt', text }); }
    else addMsg(sum, { ts: t, dir: 'in', kind: 'message', text });
    return;
  }
  if (msg.role === 'assistant' && Array.isArray(msg.content)) {
    for (const item of msg.content) {
      if (!item) continue;
      if (item.type === 'tool_use') {
        sum.tools++;
        const input = item.input || {};
        sum.last = { tool: String(item.name || ''), verb: verbFor(item.name), file: fileOf(input), at: t };
        if (item.name === 'Bash') for (const b of branchesIn(input.command)) if (!sum.branches.includes(b)) sum.branches.push(b);
        if (item.name === 'SubagentHandback' && input.message) {
          sum.reported = true;
          addMsg(sum, { ts: t, dir: 'out', kind: 'report', text: input.message });
        }
        if (item.name === 'SendMessage' && (input.message || input.content)) {
          addMsg(sum, { ts: t, dir: 'out', kind: 'message', to: typeof input.to === 'string' ? input.to : null,
            text: typeof input.message === 'string' ? input.message : JSON.stringify(input.message || input.content) });
        }
      } else if (item.type === 'text' && item.text) {
        sum.last = { tool: null, verb: 'thinking', file: null, at: t };
        sum.lastText = { ts: t, text: item.text };
      } else if (item.type === 'thinking') {
        sum.last = { tool: null, verb: 'thinking', file: null, at: t };
      }
    }
  }
}

/** Scan a transcript incrementally; returns its summary (cached per file). */
export function scanTranscript(file, chunkSize = 256 * 1024) {
  return withFd(file, (fd) => {
    const { size } = fs.fstatSync(fd);
    let sum = scanCache.get(file);
    if (!sum || size < sum.size) sum = newSummary();
    const chunk = Buffer.alloc(chunkSize);
    while (sum.pos < size) {
      const n = fs.readSync(fd, chunk, 0, Math.min(chunkSize, size - sum.pos), sum.pos);
      if (n <= 0) break;
      sum.pos += n;
      let view = chunk.subarray(0, n);
      let nl;
      while ((nl = view.indexOf(10)) !== -1) {
        const piece = view.subarray(0, nl);
        const line = sum.rest.length ? Buffer.concat([...sum.rest, piece]) : piece;
        sum.rest = [];
        view = view.subarray(nl + 1);
        if (line.length && !skipLine(line)) {
          try { applyEntry(sum, JSON.parse(line.toString('utf8'))); } catch { /* corrupt line */ }
        }
      }
      if (view.length) sum.rest.push(Buffer.from(view)); // copy: chunk is reused
    }
    sum.size = size;
    scanCache.set(file, sum);
    return sum;
  }, newSummary());
}

/** Last activity from parsed entries (used on the leader's own big transcript tail). */
export function lastActivity(entries) {
  const sum = newSummary();
  for (const e of entries) applyEntry(sum, e);
  const l = sum.last || { tool: null, verb: null, file: null, at: null };
  return { ...l, lastTs: sum.lastTs };
}

export function deriveState({ finished, mtimeMs, now }) {
  if (finished) return 'done';
  return now - mtimeMs < WORKING_MS ? 'working' : 'idle';
}

// ---------- roles, tickets, status ----------

/** roles values may be a string or {role, issue, branch, pr}. */
export function normalizeRole(v) {
  if (typeof v === 'string') return { role: v.slice(0, 60) };
  if (!v || typeof v !== 'object') return {};
  const num = (x) => (Number.isInteger(+x) && +x > 0 ? +x : null);
  const out = {};
  if (typeof v.role === 'string') out.role = v.role.slice(0, 60);
  if (num(v.issue)) out.issue = num(v.issue);
  if (Array.isArray(v.issues)) out.issues = v.issues.map(num).filter(Boolean);
  if (num(v.pr)) out.pr = num(v.pr);
  if (typeof v.branch === 'string') out.branch = v.branch.slice(0, 100);
  return out;
}

/** `.team/tickets.md`: table rows `| F12 | #44 | #45, #46 | M3 |` -> {F12: {epic, stories, milestone}}. */
export function parseTickets(text) {
  const out = {};
  for (const line of String(text).split('\n')) {
    const cells = line.split('|').map((c) => c.trim()).filter((c, i, a) => i > 0 && i < a.length - 1);
    if (cells.length < 2) continue;
    const id = /^(F\d+[a-z]?)\b/i.exec(cells[0]);
    if (!id) continue;
    const nums = [...line.matchAll(/#(\d+)/g)].map((m) => +m[1]);
    if (!nums.length) continue;
    const ms = cells.find((c) => /^M\d+$/.test(c));
    out[id[1].toUpperCase()] = { epic: nums[0], stories: nums.slice(1), milestone: ms || null };
  }
  return out;
}

/** `.team/status.md` table -> [{name, stage, state}] where stage is the furthest column reached. */
export function parseStatus(text) {
  const rows = [];
  let header = null;
  for (const line of String(text).split('\n')) {
    if (!line.trim().startsWith('|')) { header = null; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!header) { header = cells; continue; }
    if (!/(✅|🔄|—|-)/.test(cells.slice(1).join(''))) continue;
    let stage = null, state = 'todo';
    cells.slice(1).forEach((c, i) => {
      if (c.includes('🔄')) { stage = header[i + 1]; state = 'active'; }
      else if (c.includes('✅') && state !== 'active') { stage = header[i + 1]; state = 'done'; }
    });
    if (state === 'done' && cells.slice(1).every((c) => c.includes('✅'))) state = 'shipped';
    rows.push({ name: cells[0].slice(0, 60), stage, state });
  }
  return rows;
}

function readText(file, max = 256 * 1024) {
  return withFd(file, (fd) => {
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, max));
    fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8');
  }, null);
}

// ---------- agents ----------

export function featureId(...texts) {
  for (const t of texts) { const m = typeof t === 'string' && /\b(F\d+[a-z]?)\b/i.exec(t); if (m) return m[1].toUpperCase(); }
  return null;
}

/** Build one agent record from its meta + transcript. */
export function readAgent(dir, id, { now = Date.now(), roles = {}, tickets = {} } = {}) {
  const logFile = path.join(dir, `agent-${id}.jsonl`);
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, `agent-${id}.meta.json`), 'utf8')) || {}; } catch { /* no meta */ }
  let st = null;
  try { st = fs.statSync(logFile); } catch { /* no transcript yet */ }
  const mtimeMs = st ? st.mtimeMs : 0;
  const sum = st ? scanTranscript(logFile) : newSummary();
  const started = sum.firstTs || (st ? st.birthtimeMs : null);
  const lastAt = sum.lastTs || mtimeMs || null;
  const state = deriveState({ finished: meta.finished === true, mtimeMs, now });
  const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : null);
  const r = normalizeRole(roles[id]);
  const description = str(meta.description, 60) || '';

  // work links: roles object > prompt refs > tickets.md feature > pushed branch
  const fromPrompt = refsIn(sum.prompt || '');
  const feat = featureId(r.role, description);
  const ticket = feat && tickets[feat];
  const issues = [...new Set([r.issue, ...(r.issues || []), ...fromPrompt.issues, ticket && ticket.epic].filter(Boolean))].slice(0, 4);
  const prs = [...new Set([r.pr, ...fromPrompt.prs].filter(Boolean))].slice(0, 3);
  const branch = r.branch || sum.branches[sum.branches.length - 1] || null;

  const messages = sum.messages.slice();
  if (state === 'done' && !sum.reported && sum.lastText) {
    const text = redact(cleanText(sum.lastText.text)).slice(0, FULL_TEXT);
    if (text) messages.push({ ts: sum.lastText.ts, dir: 'out', kind: 'report', text });
  }
  const last = sum.last || {};
  return {
    id,
    role: r.role || null,
    description,
    type: str(meta.agentType, 40),
    model: str(meta.model, 40),
    feature: feat,
    state,
    verb: state === 'done' ? 'done' : last.verb || null,
    file: state === 'done' ? null : last.file || null,
    started,
    lastAt,
    mtimeMs,
    durationMs: started && lastAt ? Math.max(0, lastAt - started) : 0,
    tools: sum.tools,
    work: { issues, prs, branch },
    _messages: messages,
  };
}

export function listAgentIds(dir) {
  try {
    return fs.readdirSync(dir)
      .map((f) => /^agent-([A-Za-z0-9_-]+)\.meta\.json$/.exec(f))
      .filter(Boolean).map((m) => m[1]);
  } catch { return []; }
}

/** On stage (big) or in the history strip? */
export function isCurrent(a, now = Date.now()) {
  if (a.state === 'working') return true;
  if (a.state === 'idle') return now - a.mtimeMs < STALE_MS;
  return now - (a.lastAt || a.mtimeMs) < RECENT_DONE_MS;
}

export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function groupHistory(agents) {
  const days = new Map();
  for (const a of agents) {
    const k = dayKey(a.started || a.mtimeMs);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push({ id: a.id, label: a.role || a.description, type: a.type, state: a.state,
      durationMs: a.durationMs, tools: a.tools });
  }
  return [...days.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, list]) => ({ day, count: list.length, agents: list }));
}

// ---------- leader feed ----------

const EMPTY_LEADER = { source: 'none', project: '', phase: '', updated: null, phases: [], waiting_on_user: [], roles: {} };

/** `.team/live/leader.json`, else a minimal feed from `.team/status.md`, else "none". */
export function readLeader(teamDir) {
  if (!teamDir) return { ...EMPTY_LEADER };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(teamDir, 'live', 'leader.json'), 'utf8'));
    const arr = (x) => (Array.isArray(x) ? x : []);
    return {
      source: 'leader.json',
      project: String(j.project || ''),
      phase: String(j.phase || ''),
      updated: j.updated || null,
      phases: arr(j.phases).map((p) => ({ name: String((p && p.name) || ''), state: String((p && p.state) || 'todo') })),
      waiting_on_user: arr(j.waiting_on_user).map((x) => redact(String(x)).slice(0, 200)),
      roles: j.roles && typeof j.roles === 'object' ? j.roles : {},
    };
  } catch { /* fall through */ }
  const text = readText(path.join(teamDir, 'status.md'));
  if (text == null) return { ...EMPTY_LEADER };
  const h = /^#\s+(.+)$/m.exec(text);
  return { ...EMPTY_LEADER, source: 'status.md', phase: h ? h[1].trim().slice(0, 120) : '' };
}

/** Last n decision-log lines ("- 20...") from the charter, reading only its tail. */
export function readDecisions(file, n = 8) {
  const text = withFd(file, (fd) => readTail(fd, TAIL_BYTES).text, '');
  const lines = text.split('\n').filter((l) => /^- 20\d\d/.test(l)).map((l) => l.slice(2).trim());
  return lines.slice(-n).map((l) => {
    const m = /^(\d{4}-\d{2}-\d{2})\s+(.*)$/.exec(l);
    const t = redact(m ? m[2] : l).slice(0, 160);
    return { date: m ? m[1] : '', text: t };
  });
}

/** Leader notes appended to `.team/live/messages.jsonl` as {ts, from, to, text}. */
export function readNotes(file) {
  return tailJsonl(file, 256 * 1024).filter((n) => n && typeof n.text === 'string').map((n) => {
    const t = Date.parse(n.ts);
    return { ts: Number.isFinite(t) ? t : null, from: String(n.from || 'leader').slice(0, 60),
      to: String(n.to || 'team').slice(0, 60), text: redact(n.text).slice(0, FULL_TEXT) };
  });
}

/** Leader (main session) activity from its own transcript tail. */
export function readLeaderActivity(file, now = Date.now()) {
  let st;
  try { st = fs.statSync(file); } catch { return { state: 'idle', verb: null, file: null, lastAt: null }; }
  const act = lastActivity(tailJsonl(file));
  return { state: now - st.mtimeMs < WORKING_MS ? 'working' : 'idle', verb: act.verb, file: act.file,
    lastAt: act.lastTs || st.mtimeMs };
}

// ---------- messages ----------

const fullText = new Map(); // message id -> full text, served by /api/message

export function messageText(id) { return fullText.get(id) || null; }

/** Merge every agent's messages and the leader's notes into one chronological feed. */
export function buildMessages(agents, notes, nameOf) {
  const out = [];
  const seenUser = new Set();
  for (const a of agents) {
    a._messages.forEach((m, i) => {
      let from, to, fromId = null, toId = null;
      if (m.dir === 'user') {
        if (seenUser.has(m.key)) return;
        seenUser.add(m.key);
        from = 'you'; to = 'Leader';
      } else if (m.dir === 'in') { from = 'Leader'; to = nameOf(a); toId = a.id; }
      else { from = nameOf(a); fromId = a.id; to = m.to && m.to !== 'leader' ? m.to : 'Leader'; }
      const id = `${a.id}:${i}`;
      fullText.set(id, m.text);
      out.push({ id, ts: m.ts, kind: m.kind, from, to, fromId, toId, agentId: m.dir === 'user' ? null : a.id,
        preview: preview(m.text), long: m.text.length > PREVIEW });
    });
  }
  notes.forEach((n, i) => {
    const id = `note:${i}`;
    fullText.set(id, n.text);
    out.push({ id, ts: n.ts, kind: 'note', from: n.from, to: n.to, fromId: null, toId: null, agentId: null,
      preview: preview(n.text), long: n.text.length > PREVIEW });
  });
  out.sort((x, y) => (x.ts || 0) - (y.ts || 0));
  return out.slice(-MAX_MESSAGES);
}

// ---------- whole state ----------

export function buildState({ projectRoot, session, commits = [], github = null, now = Date.now() }) {
  const teamDir = projectRoot ? path.join(projectRoot, '.team') : null;
  const { roles, ...leader } = readLeader(teamDir);
  const ticketsText = teamDir ? readText(path.join(teamDir, 'tickets.md')) : null;
  const statusText = teamDir ? readText(path.join(teamDir, 'status.md')) : null;
  const tickets = ticketsText ? parseTickets(ticketsText) : {};
  const dir = session && session.subagentsDir;
  const all = dir ? listAgentIds(dir).map((id) => readAgent(dir, id, { now, roles, tickets })) : [];
  const nameOf = (a) => a.role || a.description || a.type || a.id;
  const notes = teamDir ? readNotes(path.join(teamDir, 'live', 'messages.jsonl')) : [];
  const messages = buildMessages(all, notes, nameOf);
  const agents = all.map(({ _messages, ...a }) => ({ ...a, name: nameOf(a) }));
  const current = agents.filter((a) => isCurrent(a, now)).sort((a, b) => (a.started || 0) - (b.started || 0));
  const past = agents.filter((a) => !isCurrent(a, now));
  if (github) {
    for (const a of current) a.work = github.decorate(a.work);
  }
  return {
    now,
    project: projectRoot ? path.basename(projectRoot) : null,
    session: { found: !!session },
    leader: { ...leader, activity: session ? readLeaderActivity(session.sessionFile, now) : null },
    agents: current,
    history: groupHistory(past),
    totals: { all: agents.length, working: agents.filter((a) => a.state === 'working').length },
    decisions: teamDir ? readDecisions(path.join(teamDir, 'charter.md')) : [],
    commits,
    messages,
    board: github ? github.board(current) : { source: 'none', groups: [] },
    features: statusText ? parseStatus(statusText).slice(0, 40) : [],
  };
}
