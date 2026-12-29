// GitHub lookups through the `gh` CLI, cached for 60 s and never blocking the caller:
// every getter returns what is cached now and refreshes in the background.
import { execFile } from 'node:child_process';

export const TTL_MS = 60 * 1000;

/** "git@github.com:o/r.git" or "https://github.com/o/r" -> "o/r". */
export function parseRemote(url) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(String(url).trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

function run(cmd, args, cwd, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : out));
  });
}

const pick = (i) => ({
  number: i.number, title: String(i.title || '').slice(0, 120), state: String(i.state || '').toLowerCase(),
  url: typeof i.url === 'string' && i.url.startsWith('https://github.com/') ? i.url : null,
  labels: Array.isArray(i.labels) ? i.labels.map((l) => String(l.name || '')).filter(Boolean).slice(0, 4) : [],
  milestone: i.milestone && i.milestone.title ? String(i.milestone.title).slice(0, 40) : null,
});

export class GitHub {
  constructor(projectRoot, { runner = run, now = () => Date.now() } = {}) {
    this.root = projectRoot;
    this.run = runner;
    this.now = now;
    this.repo = null;
    this.ghOk = null;      // null = unknown, false = no gh / not authed
    this.cache = new Map(); // key -> {at, value}
    this.inflight = new Set();
    this.queue = [];
    this.active = 0;
  }

  async init() {
    if (!this.root) return;
    const url = await this.run('git', ['-C', this.root, 'remote', 'get-url', 'origin'], this.root, 3000);
    this.repo = url ? parseRemote(url) : null;
    const v = await this.run('gh', ['auth', 'status'], this.root, 5000);
    this.ghOk = v !== null && !!this.repo;
  }

  base() { return this.repo ? `https://github.com/${this.repo}` : null; }

  /** Cached value for key; schedules a refresh with `args` when stale. Never awaits. */
  get(key, args, map) {
    const hit = this.cache.get(key);
    if (this.ghOk && (!hit || this.now() - hit.at > TTL_MS) && !this.inflight.has(key)) {
      this.inflight.add(key);
      this.queue.push(async () => {
        const out = await this.run('gh', [...args, '--repo', this.repo], this.root);
        let value = null;
        try { value = out ? map(JSON.parse(out)) : null; } catch { value = null; }
        this.cache.set(key, { at: this.now(), value });
        this.inflight.delete(key);
      });
      this.pump();
    }
    return hit ? hit.value : undefined;
  }

  pump() {
    while (this.active < 2 && this.queue.length) {
      const job = this.queue.shift();
      this.active++;
      job().catch(() => {}).finally(() => { this.active--; this.pump(); });
    }
  }

  issue(n) {
    return this.get(`i${n}`, ['issue', 'view', String(n), '--json', 'number,title,state,labels,url,milestone'], pick);
  }

  pr(n) { return this.get(`p${n}`, ['pr', 'view', String(n), '--json', 'number,title,state,url'], pick); }

  prForBranch(b) {
    return this.get(`b${b}`, ['pr', 'list', '--head', b, '--state', 'all', '--limit', '1', '--json', 'number,title,state,url'],
      (arr) => (Array.isArray(arr) && arr[0] ? pick(arr[0]) : null));
  }

  openIssues() {
    return this.get('open', ['issue', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,labels,milestone,url'],
      (arr) => (Array.isArray(arr) ? arr.map(pick) : []));
  }

  /** Turn {issues, prs, branch} into clickable chips. Falls back to plain links without gh. */
  decorate(work) {
    const base = this.base();
    const chips = [];
    for (const n of work.issues) {
      const i = this.issue(n);
      if (i === null) continue; // gh says it does not exist
      chips.push({ kind: 'issue', number: n, title: i ? i.title : null, state: i ? i.state : null,
        url: (i && i.url) || (base ? `${base}/issues/${n}` : null) });
    }
    const prNums = new Set(work.prs);
    for (const n of work.prs) {
      const p = this.pr(n);
      chips.push({ kind: 'pr', number: n, title: p ? p.title : null, state: p ? p.state : null,
        url: (p && p.url) || (base ? `${base}/pull/${n}` : null) });
    }
    if (work.branch) {
      const p = this.prForBranch(work.branch);
      if (p && !prNums.has(p.number)) chips.push({ kind: 'pr', number: p.number, title: p.title, state: p.state, url: p.url });
      else if (!p) chips.push({ kind: 'branch', number: null, title: work.branch, state: null,
        url: base ? `${base}/tree/${work.branch.split('/').map(encodeURIComponent).join('/')}` : null });
    }
    return { ...work, chips };
  }

  /** Open issues grouped by milestone (else first label), held ones flagged. */
  board(agents) {
    if (!this.ghOk) return { source: 'none', groups: [] };
    const open = this.openIssues();
    if (!open) return { source: 'gh', groups: [], loading: open === undefined };
    const held = new Map();
    for (const a of agents) for (const c of (a.work && a.work.chips) || []) if (c.kind === 'issue') held.set(c.number, a.name);
    const groups = new Map();
    for (const i of open) {
      const g = i.milestone || i.labels[0] || 'No milestone';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ ...i, heldBy: held.get(i.number) || null });
    }
    return { source: 'gh', repo: this.repo,
      groups: [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
        .map(([name, issues]) => ({ name, issues })) };
  }
}
