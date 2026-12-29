// node --test   (all data here is synthetic)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../lib.mjs';
import { GitHub, parseRemote } from '../github.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures', 'team');
// Key-shaped test strings are built at run time so none is ever stored in the repo.
const fake = (prefix, n = 24) => prefix + 'X'.repeat(n);
const T0 = Date.parse('2030-01-02T10:00:00Z');
const iso = (s) => new Date(T0 + s * 1000).toISOString();

const line = (o) => JSON.stringify(o) + '\n';
const prompt = (text, s = 0) => line({ type: 'user', timestamp: iso(s), message: { role: 'user', content: text } });
const tool = (name, input, s) => line({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name, input }] } });
const result = (s, size = 10) => line({ type: 'user', timestamp: iso(s), message: { role: 'user', content: [{ tool_use_id: 'x', type: 'tool_result', content: 'r'.repeat(size) }] } });
const text = (t, s) => line({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const coord = (t, s) => line({ type: 'attachment', timestamp: iso(s), attachment: { type: 'queued_command', prompt: t, origin: { kind: 'coordinator' }, isMeta: true } });
const typed = (t, s, lineage) => line({ type: 'attachment', timestamp: iso(s), attachment: { type: 'queued_command', prompt: t, origin: { kind: 'unclassified' }, forwardedIntent: { source: 'typed', lineage }, timestamp: iso(s) } });

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'team-live-')); }

function makeSession(root) {
  const dir = path.join(root, 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  // a finished architect
  fs.writeFileSync(path.join(dir, 'agent-aaa111.meta.json'), JSON.stringify({ agentType: 'team-architect', description: 'Architect: pragmatist', finished: true }));
  fs.writeFileSync(path.join(dir, 'agent-aaa111.jsonl'),
    prompt('Design the thing. See #12 and https://github.com/o/r/pull/34', 0) + tool('Read', { file_path: '/x/y/design.md' }, 5) + result(6)
    + text('Here is my design.', 60));
  // a working developer
  fs.writeFileSync(path.join(dir, 'agent-bbb222.meta.json'), JSON.stringify({ agentType: 'team-developer', description: 'Dev: widget' }));
  fs.writeFileSync(path.join(dir, 'agent-bbb222.jsonl'),
    prompt('Build F2.\n<system-reminder>noise</system-reminder>', 100) + typed('make it blue', 101, 'L1') + coord('Also add tests', 110)
    + tool('Bash', { command: 'git checkout -b team/F2-widget && git push -u origin team/F2-widget' }, 120) + result(121)
    + tool('Edit', { file_path: '/repo/src/widget.js', old_string: 'secret', new_string: 'x' }, 130) + result(131)
    + tool('SubagentHandback', { message: 'Built it. key ' + fake('s' + 'k-') }, 140));
  return dir;
}

test('verbs and file basenames', () => {
  assert.equal(L.verbFor('Read'), 'reading');
  assert.equal(L.verbFor('Write'), 'writing code');
  assert.equal(L.verbFor('Bash'), 'running a command');
  assert.equal(L.verbFor('WebFetch'), 'researching');
  assert.equal(L.verbFor('Grep'), 'searching');
  assert.equal(L.verbFor('mcp__x__thing'), 'using a connector');
  assert.equal(L.fileOf({ file_path: '/a/b/lom.js' }), 'lom.js');
  assert.equal(L.fileOf({ command: 'ls' }), null);
});

test('tailJsonl reads only the end and drops the cut first line', () => {
  const d = tmpdir();
  const f = path.join(d, 'big.jsonl');
  let s = '';
  for (let i = 0; i < 3000; i++) s += result(i, 100);
  s += tool('Read', { file_path: '/p/last.md' }, 4000);
  fs.writeFileSync(f, s);
  assert.ok(fs.statSync(f).size > L.TAIL_BYTES * 2);
  const entries = L.tailJsonl(f);
  assert.ok(entries.length < 3000 && entries.length > 10);
  const act = L.lastActivity(entries);
  assert.equal(act.verb, 'reading');
  assert.equal(act.file, 'last.md');
});

test('deriveState: working / idle / done', () => {
  const now = T0;
  assert.equal(L.deriveState({ finished: false, mtimeMs: now - 10_000, now }), 'working');
  assert.equal(L.deriveState({ finished: false, mtimeMs: now - 200_000, now }), 'idle');
  assert.equal(L.deriveState({ finished: true, mtimeMs: now, now }), 'done');
});

test('scanTranscript is incremental and counts tools across chunk boundaries', () => {
  const d = tmpdir();
  const f = path.join(d, 'a.jsonl');
  let s = prompt('go', 0);
  for (let i = 0; i < 50; i++) s += tool('Read', { file_path: `/f${i}.md` }, i + 1) + result(i + 1, 500);
  fs.writeFileSync(f, s);
  L.resetScanCache();
  const a = L.scanTranscript(f, 1000); // tiny chunks: lines straddle chunks
  assert.equal(a.tools, 50);
  assert.equal(a.last.file, 'f49.md');
  fs.appendFileSync(f, tool('Write', { file_path: '/new.js' }, 99));
  const b = L.scanTranscript(f, 1000);
  assert.equal(b.tools, 51);
  assert.equal(b.last.verb, 'writing code');
  fs.appendFileSync(f, '{"partial":'); // half-written line is held back, not lost
  assert.equal(L.scanTranscript(f, 1000).tools, 51);
  fs.appendFileSync(f, '1}\n' + tool('Grep', {}, 100));
  assert.equal(L.scanTranscript(f, 1000).tools, 52);
});

test('readAgent: roles object, branch, refs, messages, redaction', () => {
  const d = tmpdir();
  const dir = makeSession(d);
  L.resetScanCache();
  const leader = L.readLeader(path.join(FIX, '.team'));
  const tickets = L.parseTickets(fs.readFileSync(path.join(FIX, '.team', 'tickets.md'), 'utf8'));
  const now = Date.now();
  const dev = L.readAgent(dir, 'bbb222', { now, roles: leader.roles, tickets });
  assert.equal(dev.state, 'working');
  assert.equal(dev.role, 'Developer F2');
  assert.equal(dev.verb, 'reporting back');
  assert.equal(dev.tools, 3);
  assert.deepEqual(dev.work.issues, [7, 6]); // role issue, then tickets.md epic for F2
  assert.deepEqual(dev.work.prs, [9]);
  assert.equal(dev.work.branch, 'team/F2-widget');
  const kinds = dev._messages.map((m) => m.kind);
  assert.deepEqual(kinds, ['prompt', 'user', 'message', 'report']);
  assert.ok(!dev._messages[0].text.includes('noise'));
  assert.ok(dev._messages[3].text.includes('[redacted]'));
  assert.ok(!dev._messages[3].text.includes(fake('s' + 'k-')));

  const arch = L.readAgent(dir, 'aaa111', { now, roles: leader.roles });
  assert.equal(arch.state, 'done');
  assert.equal(arch.role, 'Pragmatist architect');
  assert.deepEqual(arch.work.issues, [12]);
  assert.deepEqual(arch.work.prs, [34]);
  assert.equal(arch._messages.at(-1).kind, 'report'); // final text stands in for the report
  assert.equal(arch.durationMs, 60_000);
});

test('refsIn and branchesIn', () => {
  assert.deepEqual(L.refsIn('fix #5, see issues/6 and pull/7 (#8)'), { issues: [6, 5, 8], prs: [7] });
  assert.deepEqual(L.refsIn('abc#5'), { issues: [], prs: [] });
  assert.deepEqual(L.branchesIn('git push -u origin team/F1-x'), ['team/F1-x']);
  assert.deepEqual(L.branchesIn('git checkout -b feat/y'), ['feat/y']);
  assert.deepEqual(L.branchesIn('git push origin main'), []);
});

test('redact strips token-like strings', () => {
  const r = L.redact('a ' + fake('gh' + 'p_') + ' b ' + fake('s' + 'k-') + ' c ' + 'f'.repeat(40) + ' d ' + 'Q'.repeat(50));
  assert.equal(r, 'a [redacted] b [redacted] c [redacted] d [redacted]');
  assert.equal(L.redact('/a/b/c.js and normal words'), '/a/b/c.js and normal words');
});

test('leader feed, status.md fallback, decisions, notes, tickets, status', () => {
  const team = path.join(FIX, '.team');
  const l = L.readLeader(team);
  assert.equal(l.source, 'leader.json');
  assert.equal(l.phases.length, 3);
  assert.deepEqual(l.waiting_on_user, ['Pick a colour']);
  const d = tmpdir();
  fs.mkdirSync(path.join(d, '.team'));
  fs.writeFileSync(path.join(d, '.team', 'status.md'), '# Status board (today)\n');
  assert.deepEqual([L.readLeader(path.join(d, '.team')).source, L.readLeader(path.join(d, '.team')).phase], ['status.md', 'Status board (today)']);
  assert.equal(L.readLeader(path.join(d, 'nope')).source, 'none');

  const charter = path.join(tmpdir(), 'charter.md');
  fs.writeFileSync(charter, fs.readFileSync(path.join(team, 'charter.md'), 'utf8').replace('{{TOKEN}}', fake('gh' + 'p_')));
  const dec = L.readDecisions(charter);
  assert.equal(dec.length, 2);
  assert.equal(dec[0].date, '2030-01-01');
  assert.ok(dec[1].text.includes('[redacted]'));

  const notes = L.readNotes(path.join(team, 'live', 'messages.jsonl'));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, 'Standup: F2 next');

  assert.deepEqual(L.parseTickets(fs.readFileSync(path.join(team, 'tickets.md'), 'utf8')).F1, { epic: 3, stories: [4, 5], milestone: 'M1' });
  const st = L.parseStatus(fs.readFileSync(path.join(team, 'status.md'), 'utf8'));
  assert.deepEqual(st.map((r) => r.state), ['shipped', 'active', 'todo']);
  assert.equal(st[1].stage, 'Build');
});

test('discovery: project root and session folder', () => {
  const d = tmpdir();
  const proj = path.join(d, 'work', 'proj');
  fs.mkdirSync(path.join(proj, '.team'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'src', 'deep'), { recursive: true });
  assert.equal(L.findProjectRoot(path.join(proj, 'src', 'deep')), proj);
  const projects = path.join(d, 'claude', 'projects');
  const enc = L.encodeProjectPath(path.join(d, 'work')); // session started in the parent folder
  fs.mkdirSync(path.join(projects, enc, 'old-session', 'subagents'), { recursive: true });
  fs.mkdirSync(path.join(projects, enc, 'new-session', 'subagents'), { recursive: true });
  fs.mkdirSync(path.join(projects, enc, 'no-agents'), { recursive: true });
  const past = new Date(Date.now() - 3600_000);
  fs.utimesSync(path.join(projects, enc, 'old-session', 'subagents'), past, past);
  const s = L.findSession({ projectsDir: projects, cwd: proj, projectRoot: proj });
  assert.equal(s.sessionId, 'new-session');
  assert.equal(L.findSession({ projectsDir: projects, cwd: proj, projectRoot: proj, sessionId: 'old-session' }).sessionId, 'old-session');
  assert.equal(L.findSession({ projectsDir: projects, cwd: '/', projectRoot: null }), null);
});

test('buildState merges messages chronologically with role names and dedupes user lines', () => {
  const d = tmpdir();
  const dir = makeSession(d);
  // the same user line forwarded to two agents shows once
  fs.appendFileSync(path.join(dir, 'agent-aaa111.jsonl'), typed('make it blue', 101, 'L1'));
  L.resetScanCache();
  const s = L.buildState({ projectRoot: FIX, session: { subagentsDir: dir, sessionFile: path.join(d, 'none.jsonl') }, now: Date.now() });
  assert.equal(s.leader.project, 'Demo project');
  assert.equal(s.leader.roles, undefined);
  const users = s.messages.filter((m) => m.kind === 'user');
  assert.equal(users.length, 1);
  const ts = s.messages.map((m) => m.ts);
  assert.deepEqual(ts, [...ts].sort((a, b) => a - b));
  const brief = s.messages.find((m) => m.kind === 'prompt' && m.toId === 'bbb222');
  assert.equal(brief.from, 'Leader');
  assert.equal(brief.to, 'Developer F2');
  assert.ok(L.messageText(brief.id).startsWith('Build F2.'));
  assert.ok(s.messages.some((m) => m.kind === 'note'));
  assert.ok(s.agents.every((a) => !('_messages' in a)));
  assert.equal(s.features.length, 3);
});

test('GitHub: parseRemote, decorate without gh, cached lookups never block', async () => {
  assert.equal(parseRemote('git@github.com:o/r.git'), 'o/r');
  assert.equal(parseRemote('https://github.com/o/r'), 'o/r');
  assert.equal(parseRemote('https://gitlab.com/o/r'), null);

  const calls = [];
  const runner = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    if (cmd === 'git') return 'git@github.com:o/r.git\n';
    if (args[0] === 'auth') return 'ok';
    if (args[0] === 'issue' && args[1] === 'view') return JSON.stringify({ number: +args[2], title: 'T' + args[2], state: 'OPEN', url: `https://github.com/o/r/issues/${args[2]}`, labels: [{ name: 'bug' }] });
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify([{ number: 9, title: 'PR', state: 'OPEN', url: 'https://github.com/o/r/pull/9' }]);
    if (args[0] === 'issue' && args[1] === 'list') return JSON.stringify([{ number: 7, title: 'Seven', labels: [], milestone: { title: 'M1' }, url: 'https://github.com/o/r/issues/7' }]);
    return null;
  };
  const gh = new GitHub('/tmp/x', { runner });
  await gh.init();
  const first = gh.decorate({ issues: [7], prs: [], branch: 'team/b' });
  assert.equal(first.chips[0].url, 'https://github.com/o/r/issues/7'); // link works before gh answers
  assert.equal(first.chips[0].title, null);
  await new Promise((r) => setTimeout(r, 20));
  const second = gh.decorate({ issues: [7], prs: [], branch: 'team/b' });
  assert.equal(second.chips[0].title, 'T7');
  assert.equal(second.chips[1].kind, 'pr');
  const n = calls.length;
  gh.decorate({ issues: [7], prs: [], branch: 'team/b' });
  assert.equal(calls.length, n); // cached for 60 s
  gh.board([]);
  await new Promise((r) => setTimeout(r, 20));
  const board = gh.board([{ name: 'Dev', work: second }]);
  assert.equal(board.groups[0].name, 'M1');
  assert.equal(board.groups[0].issues[0].heldBy, 'Dev');

  const none = new GitHub('/tmp/x', { runner: async () => null });
  await none.init();
  assert.equal(none.board([]).source, 'none');
  assert.deepEqual(none.decorate({ issues: [1], prs: [], branch: null }).chips[0].url, null);
});
