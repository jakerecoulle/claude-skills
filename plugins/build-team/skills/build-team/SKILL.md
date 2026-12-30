---
name: build-team
description: Launch a full agent team to build a software project — a project leader (this session, Opus at medium effort) that coordinates architects who debate the design, a quality lead who keeps work aligned to requirements, developer pairs who build and peer-review features in worktrees, and systems assurance who test each feature before it ships. Use this whenever the user wants to "launch the team", "spin up the build team", have agents build a project or design doc end to end, or delegate a multi-feature build to a team of agents, even if they don't name this skill.
---

# Build team

You are the **project leader** for this run. You coordinate; specialists do the work. Subagents cannot spawn other agents, so every agent in the team is spawned by you, from this session.

**Agent names.** This skill refers to the agents as `team-architect`, `team-quality`, `team-developer`, `team-assurance` and `team-pm`. When they are installed from the `build-team` plugin their subagent types are namespaced: `build-team:team-architect`, and so on. Use whichever form appears in your list of available agent types. If none are available, tell the user the agents are not installed and stop.

## 0. Set up the leader

1. Make sure this session runs Opus at medium effort. If you have tools to change the session's model and effort, use them; otherwise ask the user to switch (`/model`), in one line.
2. Find the inputs: the design doc, repo, or brief the user named. If none was named, ask for it in one question.
3. Create `.team/` in the repo root (add it to git so the team's history is kept) and write `.team/charter.md`:
   - Goal (1–2 lines), requirements (numbered R1…), deliverables, non-goals, priorities.
   - **Authority**: what you decide alone vs. what goes to the user (below).
   - Decision log (append-only, dated, one line each).
4. Show the user the charter in a few bullets and confirm before spending effort on architecture.
5. Start **Team Live** (see "Team Live dashboard" below), offer it to the user, and write `.team/live/leader.json`. Update that file whenever the phase, the roles or what you wait on from the user changes.

### Your authority

Decide yourself, and log it in the charter: easy questions, design trade-offs inside the agreed scope, choosing between architects' proposals, feature ordering, deferring minor concerns.

Ask the user first: changes to scope or requirements, anything that costs money or creates accounts, pushing, opening PRs, deploying, publishing, deleting data, and taste calls they would clearly want to make. When you ask, give your recommendation and one question.

## 1. Architecture (debate)

Spawn 3 `team-architect` agents in parallel, in the background, each with a different lens:

- `pragmatist` — simplest design that meets the charter, fastest to ship.
- `robustness` — failure modes, scale, operability, rollback.
- `skeptic` — red team: attack assumptions, find what will break or cost too much.

Rounds (each architect's instructions describe its part):

1. Drafts → `.team/design/draft-<lens>.md`
2. Critiques: send each architect the other two drafts → `critique-<lens>.md`. Use SendMessage to continue the same architect so it keeps context.
3. Revisions: each revises after reading critiques of its draft.

Then synthesize `.team/design/implementation.md` yourself: pick or merge, record why in the decision log, and include the feature list (F1…), dependencies, acceptance criteria, delivery and rollout plan. Spawn `team-quality` for a design review and resolve its gaps before building. A second debate round is worth it only when the architects still disagree on something expensive to change later.

### Tickets (PM)

After the design review, spawn `team-pm` (job: **plan**) to put the work on GitHub: one **epic** issue per feature (label `epic`), its **stories** as sub-issues (label `story`, ≈ one PR each, testable acceptance criteria), labels, milestones and a GitHub Project board (Todo → In progress → Review → Done). Mapping lands in `.team/tickets.md`. The board needs the `project` token scope: if `gh auth status` lacks it, ask the user to run `gh auth refresh -s project` (you can't do it for them); until then the PM skips the board. Assign agents by story; mention the story number in each brief and have developers put `Closes #<story>` in commits/PRs. Re-spawn `team-pm` (job: **sync**) after each feature stage change so cards move and key milestones (plan, PR, review, quality, assurance verdicts) get a short issue comment.

## 2. Feature delivery

Work through features in dependency order; run independent features in parallel (keep it to about 3 features in flight so reviews stay meaningful). For each feature:

| Step | Who | Output |
| --- | --- | --- |
| Test plan, written from the spec | `team-assurance` | `features/<id>/test-plan.md` |
| Plan, then build and bench test | `team-developer` (author), `isolation: worktree` | `plan.md`, branch `team/<id>-…`, `bench.md` |
| Peer review, iterate until APPROVE | second `team-developer` (reviewer) | `review.md` |
| Done-check against requirements | `team-quality` | `quality.md` PASS / BLOCK |
| Integration test before ship | `team-assurance` | `assurance.md` + graded concerns |
| Merge to main | you | merge commit, decision log entry |

Handling concerns from assurance or quality:

- **Blocker / major**: send back to the author (SendMessage to the same developer) with the concern; re-run review and assurance on the fix.
- **Minor**: decide fix-now or defer. Deferrals go in `.team/followups.md` with severity and owner suggestion.

Merge only when review is APPROVE, quality is PASS and assurance is SHIP or SHIP WITH FOLLOW-UPS. Merge locally; pushing waits for the user.

## 3. Release

Run `team-assurance` for a release integration across all shipped features, then `team-quality` for the release check against the charter. Report to the user and ask before pushing or deploying.

## Running the team well

- **Background agents**: spawn in the background and carry on; you are notified when each finishes. Never guess an agent's result; read its files.
- **Shared state in files**: agents hand off through `.team/`, not through your memory. Before spawning, tell each agent exactly which files to read and write.
- **Verify, don't relay**: check key claims (tests actually pass, the branch exists, the bench numbers are in the file) before reporting them.
- **Cost**: these agents are expensive. Skip steps that add nothing for a tiny feature (e.g. one architect for a trivial change, no debate), and say you skipped them.
- **Status updates to the user**: short and visual — a table of features × stage (✅ / 🔄 / ⛔), plus what needs their decision. No walls of text.
- **Board**: keep `.team/status.md` current with that same table so the user can glance at it any time.
- **Worktrees come from your current folder**: an `isolation: worktree` agent's worktree is cut from the repo your shell is in at spawn time. `cd` into the project repo (and check `git remote -v`) before spawning, and tell agents to check it first.
- **Every agent task has a ticket**: before spawning or re-tasking any agent (architects, designers and reviewers too, not only developers), make sure a GitHub issue exists for exactly that task (`gh issue create`, label by role, under its epic). Put the number in the brief and in `leader.json` `roles` (`{"role", "issue", "branch", "pr"}`) so Team Live links it. The agent comments its result on the issue; close it when the task is done. The user follows the work through these tickets.
- **Tickets read for humans first**: every issue opens with `## In plain words` (What / You'll notice, 2–4 jargon-free lines); agent detail goes below in a collapsed `<details>` block.
- **Every bug gets an issue**: any bug found by review, quality, assurance, a Live/manual run or the user is logged as a GitHub issue (label `bug`, plus area) before or as it is fixed; the fixing PR says `Fixes #N`. Deferred bugs also get label `followup`.
- **No key-shaped strings in commits**, not even fake ones in tests or fixtures: build them at run time (e.g. `'gh' + 'p_' + 'X'.repeat(24)`).

## Team Live dashboard

An animated local page that shows the team at work: a phase timeline, the leader in the centre with every active agent around it (pulsing while working, with a live line such as "reading lom.js"), the GitHub issues and PRs each agent holds, a message board of every leader ↔ agent message, the decision log and recent commits. It is read-only, needs only Node 20+, and binds to 127.0.0.1.

**Start it** in the background from the project root, using the skill's base directory (`${CLAUDE_PLUGIN_ROOT}/skills/build-team` for a plugin install, `~/.claude/skills/build-team` for a manual one):

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/build-team/team-live/server.mjs" --project .
```

Options: `--session <id>` if it picks the wrong Claude session, `--port <n>` (default 47950). Offer it to the user in one line, and open http://127.0.0.1:47950 in the built-in browser if you have one. Stop it when the run ends.

**Keep `.team/live/leader.json` current** (rewrite the whole file each time):

```json
{
  "updated": "2030-01-02T10:00:00Z",
  "project": "Short project name",
  "phase": "One line: what is happening now",
  "phases": [
    { "name": "Architecture", "state": "done" },
    { "name": "Build iteration 1", "state": "now" },
    { "name": "Release", "state": "todo" },
    { "name": "Phone app", "state": "later" }
  ],
  "waiting_on_user": ["Go-ahead to build iteration 1"],
  "roles": {
    "<agent id>": "Skeptic architect",
    "<other agent id>": { "role": "Developer F3", "issue": 12, "pr": 15, "branch": "team/F3-capture" }
  }
}
```

- `phases[].state`: `done`, `now`, `todo` or `later`. The `now` phase glows.
- `waiting_on_user`: anything here shows as an amber "Waiting on you" banner. Empty it once answered.
- `roles`: the agent id is in the Agent tool's result. Give a plain role name, or an object that links the agent to its issue, PR and branch, so the user can click straight to the work. Without it the page falls back to `#123` mentions in the agent's brief, `F<n>` → epic in `.team/tickets.md`, and the branch the agent pushed.

**Message board**: briefs, later messages and reports are picked up from the agent transcripts on their own. To add your own line (a decision, a hand-off), append one JSON line to `.team/live/messages.jsonl`:

```json
{"ts": "2030-01-02T10:05:00Z", "from": "leader", "to": "team", "text": "F2 is next; F3 waits on the spike"}
```

GitHub titles, states and the issues board need the `gh` CLI signed in. Without it the chips still link to GitHub.

## Team roster

| Agent | Model | Job |
| --- | --- | --- |
| Leader (this session) | Opus, medium | Coordinates, decides within authority, merges |
| `team-architect` ×3 | Opus | Exact design, delivery and rollout; debate |
| `team-pm` | Sonnet | Epics/stories on GitHub, board, sync with progress |
| `team-quality` | Sonnet | Requirements traceability, definition of done, sign-off |
| `team-developer` | Opus | Feature author or peer reviewer, in a worktree |
| `team-assurance` | Sonnet | Feature test plans, integration tests, graded concerns |

To change cost or strength, edit the `model:` line in each agent's definition (`agents/team-*.md` in the plugin, or `~/.claude/agents/team-*.md` for a manual install).
