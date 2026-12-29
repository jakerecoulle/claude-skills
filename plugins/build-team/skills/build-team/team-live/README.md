# Team Live

An animated, local dashboard of the build team: who is working, what each agent is doing,
the issues they hold, and every message between the leader and the agents.

```sh
node server.mjs --project .          # http://127.0.0.1:47950
node server.mjs --project . --session <id> --port 47951
node --test test/*.test.mjs
```

- Node 20+, zero dependencies. Binds 127.0.0.1 only and refuses other Host headers. Read-only.
- Project root: walks up from `--project` (or the cwd) to the first folder with `.team/`.
- Session: the most recently active `~/.claude/projects/<encoded path>/<session>/subagents/`
  for the cwd, the project and their parent folders. `--session <id>` overrides.
  `CLAUDE_CONFIG_DIR` and `TEAM_LIVE_PORT` are honoured.
- Reads `.team/live/leader.json`, `.team/live/messages.jsonl`, `.team/charter.md` (decision log),
  `.team/tickets.md`, `.team/status.md` and `git log`. GitHub issues and PRs come from the `gh`
  CLI when it is installed and signed in (cached 60 s; works without it).
- Message text is shown on this local page only. It is truncated and token-like strings
  (`ghp_…`, `sk-…`, long hex or base64) are replaced with `[redacted]`.

| Endpoint | |
|---|---|
| `GET /` | the page (inline CSS and JS) |
| `GET /api/state` | JSON state |
| `GET /api/message?id=` | full text of one message |
| `GET /events` | Server-Sent Events, every 2 s and on file changes |
