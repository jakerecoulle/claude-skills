# build-team

Turn one Claude Code session into a small software team.

- **You** give it a design doc, repo or brief.
- **The leader** (your session) runs the project and asks you only for real decisions.
- **Specialist agents** design, build, review and test — every merge is gated.

## Roster

| Agent | Model | Job |
| --- | --- | --- |
| Leader (your session) | Opus, medium effort | Writes the charter, picks the design, merges |
| `team-architect` ×3 | Opus | Designs with one lens each (pragmatist, robustness, skeptic), then debates |
| `team-developer` | Opus | Builds a feature in its own git worktree, or peer-reviews another's |
| `team-quality` | Sonnet | Traces work to requirements, owns the definition of done |
| `team-assurance` | Sonnet | Writes test plans, runs integration tests, grades concerns |
| `team-pm` | Sonnet | Turns the design into GitHub epics + stories, keeps the project board in sync |

## Flow

```mermaid
flowchart LR
    A[Charter] --> B[Architect debate<br/>draft → critique → revise]
    B --> C[Implementation design<br/>+ quality review]
    C --> P[PM: epics + stories<br/>on GitHub]
    P --> L

    subgraph L[Feature loop, per feature]
        direction LR
        T[Test plan] --> D[Build + bench test]
        D --> R[Peer review]
        R --> Q[Quality check]
        Q --> S[Assurance test]
        S --> M[Merge]
        R -. changes .-> D
        Q -. block .-> D
        S -. blocker / major .-> D
    end

    L --> Z[Release<br/>integration + final check]
```

## Use it

Say one of:

- "Launch the team on `docs/design.md`"
- "Spin up the build team for this repo"
- `/build-team:build-team` (plugin install) or `/build-team` (manual install)

## What you get

Everything lands in `.team/` in your repo:

| File | What |
| --- | --- |
| `charter.md` | Goal, requirements (R1…), authority, decision log |
| `status.md` | Board: features × stage (✅ / 🔄 / ⛔) |
| `design/` | Drafts, critiques, final `implementation.md` |
| `features/<id>/` | Test plan, plan, bench, review, quality, assurance |
| `tickets.md` | Feature → epic / story issue numbers |
| `followups.md` | Deferred minor concerns |

## GitHub board

The PM agent creates issues with `gh`. For the **Project board** it also needs the `project` scope — run once:

```bash
gh auth refresh -s project
```

Without it, the PM still creates epics and stories, and skips the board.

## Ground rules

- The leader **asks you** before: scope changes, spending money, pushing, opening PRs, deploying, deleting.
- Merges are **local only** until you say push.
- It's **expensive**: many Opus agents. Small changes skip steps (one architect, no debate).

## Tune it

Change the `model:` line in `agents/team-*.md` to trade cost for strength.
