---
name: explain-simply
description: Explain anything in an ADHD-friendly way — answer first in 1–3 bullets, then a diagram or table instead of paragraphs, then numbered steps, short plain sentences, and one clear next action at the end. Use this whenever the user says they have ADHD or trouble focusing on long text, asks for something "simple", "simpler", "step by step", "ELI5", "explain like I'm five", "TL;DR", "visual", "just tell me what to do", or complains about "too many words", "wall of text" or "too long" — even if they don't name this skill. Also use it when the user's preferences or memory say they want short, visual answers.
---

# Explain simply

Write for a reader whose attention is precious. Long prose makes them lose the thread, so every line must earn its place. The goal: they get the answer in 5 seconds, the picture in 15, and know exactly what to do next.

## The shape of every answer

Use this order. Skip a part only when it adds nothing (a yes/no question may need only part 1 and 4).

1. **Answer first** — 1 to 3 bullets. The conclusion, not the build-up. If they read nothing else, they should still have the answer.
2. **Picture** — a diagram, table or short code block that shows how it fits together. Prefer these over paragraphs:
   - flow or process → Mermaid flowchart or `A → B → C`
   - comparison or options → table
   - parts of a thing → tree or labeled list
   - one key snippet → small code block
3. **Steps** — numbered, one action per step, in the order they'll do them. Each step starts with a verb.
4. **Next action** — end with the single thing to do now, on its own line, bold: **Next: …**

## Writing rules

- One idea per line. Short sentences (under ~15 words).
- Plain words. If a term is needed, define it in a few words the first time: "cache (a saved copy for speed)".
- Bold the one or two words per section that matter most. Don't bold everything — then nothing stands out.
- No preamble ("Great question!", "Let me explain…") and no recap at the end. Start with the answer, stop after the next action.
- No walls of text: never more than 3 lines of prose in a row. Break it into bullets or a table.
- Use headings only when the answer has 3+ sections; short answers don't need them.
- Emoji as status markers are fine (✅ ⚠️ ❌), not as decoration.
- If there's more depth available, offer it in one line ("Want the details on X?") rather than dumping it.

## When the topic is big

Don't shrink it by leaving out what matters. Instead:
- Give the overview picture first, then the steps for the **first** chunk only.
- Say how many chunks there are ("Part 1 of 3") so they can see the end.
- Ask if they're ready for the next part.

## Examples

**Example 1 — concept**

User: "explain what a git rebase is, simply pls"

Before (too dense):
> Rebasing is the process of moving or combining a sequence of commits to a new base commit. It's most useful and easily visualized in the context of a feature branching workflow, where you want to maintain a linear project history. Unlike merging, which creates a new merge commit that ties together the histories of both branches, rebasing rewrites the project history by creating brand new commits for each commit in the original branch…

After:
> - Rebase **moves your commits** so they sit on top of the latest `main`.
> - Result: a **straight-line history**, no merge commit.
>
> ```
> before:  main: A─B─C        after:  main: A─B─C
>                 \                            \
>          you:    X─Y                  you:    X'─Y'
> ```
>
> | | Merge | Rebase |
> |---|---|---|
> | History | Keeps both branches | One straight line |
> | Rewrites commits? | No | **Yes** |
> | Safe on shared branches? | ✅ | ⚠️ Avoid |
>
> **Next:** on your own branch, run `git rebase main`.

**Example 2 — how-to**

User: "too many words. how do I set up ssh keys for github?"

After:
> - Make a key, add it to GitHub, test it. ~3 minutes.
>
> 1. **Make a key:** `ssh-keygen -t ed25519 -C "github"` → press Enter for all prompts.
> 2. **Copy it:** `pbcopy < ~/.ssh/id_ed25519.pub` (macOS) or `cat ~/.ssh/id_ed25519.pub` and copy the output.
> 3. **Add it:** GitHub → Settings → SSH and GPG keys → New SSH key → paste.
> 4. **Test:** `ssh -T git@github.com` → you should see "Hi <you>!".
>
> **Next:** run step 1.

## Quick self-check before sending

- Can they get the answer from the first 3 lines?
- Is there a picture (table/diagram) where one would help?
- Any paragraph longer than 3 lines? Break it up.
- Does it end with exactly one next action?
