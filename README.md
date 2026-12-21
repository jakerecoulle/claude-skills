# claude-skills

Skills and agents for [Claude Code](https://code.claude.com), packaged as a plugin marketplace.

## What's inside

| Plugin | What it does | Contains |
| --- | --- | --- |
| [**build-team**](plugins/build-team) | Turns one session into a software team: architects debate the design, developer pairs build and peer-review features, quality and assurance gate every merge, a PM tracks it all on GitHub. | 1 skill, 5 agents |
| [**explain-simply**](plugins/explain-simply) | ADHD-friendly explanations: answer first, visuals over paragraphs, numbered steps, one next action. | 1 skill |

## Install — option A: plugin marketplace (recommended)

In Claude Code:

```
/plugin marketplace add jakerecoulle/claude-skills
/plugin install build-team@claude-skills
/plugin install explain-simply@claude-skills
```

Or from your shell:

```bash
claude plugin marketplace add jakerecoulle/claude-skills
```

```bash
claude plugin install build-team@claude-skills
```

```bash
claude plugin install explain-simply@claude-skills
```

Then run `/reload-plugins` (or restart Claude Code).

Update later with `claude plugin marketplace update claude-skills`.

> Plugin skills and agents are namespaced: `/build-team:build-team`, agent type `build-team:team-architect`, `/explain-simply:explain-simply`. You rarely type these — just ask ("launch the team", "explain simply").

## Install — option B: copy the folders

No plugin system needed. Copy skills into `~/.claude/skills/` and agents into `~/.claude/agents/`:

```bash
git clone https://github.com/jakerecoulle/claude-skills.git
```

```bash
mkdir -p ~/.claude/skills ~/.claude/agents
cp -R claude-skills/plugins/build-team/skills/build-team ~/.claude/skills/
cp claude-skills/plugins/build-team/agents/team-*.md ~/.claude/agents/
cp -R claude-skills/plugins/explain-simply/skills/explain-simply ~/.claude/skills/
```

For a single project instead, copy into that project's `.claude/skills/` and `.claude/agents/`.

## Layout

```
.claude-plugin/marketplace.json      ← marketplace catalog
plugins/
  build-team/
    .claude-plugin/plugin.json
    skills/build-team/SKILL.md
    agents/team-{architect,developer,quality,assurance,pm}.md
  explain-simply/
    .claude-plugin/plugin.json
    skills/explain-simply/SKILL.md
```

## Check it locally

```bash
claude plugin validate .
```

## License

[MIT](LICENSE)
