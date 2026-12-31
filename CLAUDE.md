# CLAUDE.md: the map of this repo

Every Claude Code session in this repo reads this file first. It lists every project here and the house
rules, so a new session doesn't start from zero.

## Who this is for

Adi is a New Jersey litigator in Newark (admitted 2023; Rutgers economics and Rutgers Law Newark). He is not a programmer.

- Talk in plain English, one step at a time. Never ask him to edit code.
- When something only he can do comes up (an account, a password, a click in a dashboard), give exact
  click-by-click steps and a direct link. Then wait.
- Do everything else yourself.
- Never ask him to paste a password or API key into chat. Keys go straight into the service's own
  settings page (for example Vercel → Project → Settings → Environment Variables).
- **No client information, ever.** No real client names, case facts or matter details in code,
  tests, sample data or screenshots. Use made-up examples.

## The projects

| Folder | What it is, in one line | Status |
|---|---|---|
| `kept/claude-app/` | **Kept (Claude app, the one in use)**: the same idea rebuilt as a Claude artifact. No keys: Claude supplies the AI, web search and storage, and the CourtListener connector supplies case law. Re-checks run when the page is opened. Artifact: https://claude.ai/artifact/8jE2jzQgLt9SjnoKVv1SzT. Tests: `node kept/claude-app/test-harness.mjs`. | Live |
| `kept/` | **Kept (website version, parked)**: a personal AI search engine. Answers carry numbered sources, and saved questions get re-checked over time, with Litigator mode for NJ/3d Cir./SCOTUS case law. | Parked: waiting on keys Adi chose not to add. Read `kept/PROGRESS.md`. |
| `litigation-suite/` | Litigation workbench (Word task pane, PDF workspace, command line). Every sentence cites a page and line of the record or an opinion. | Earlier project, v0.3 |
| `switchboard/` | One private console for all AI models: chat, side-by-side models, a terminal, bots. | Earlier project |
| `earshot/` | Records anything and turns it into the document you need (notes, memo). | Earlier project |
| `atlas-code/` | Control panel for coding agents (Claude Code, Codex and others) on the web, desktop and phone. | Earlier project |
| `proving-ground/` | Projects that must show a real-world number: a trading copilot with a risk governor, a WSOP poker coach, and others. | Has CI (`.github/workflows/proving-ground.yml`) |
| `self-improving-agent/` | Small agent that checks its own work and rewrites its instructions only when tests prove it helps. | Has CI |
| `cookbook/basic-workflows/` | Claude Cookbook workflow patterns (chain, parallel, route) plus litigation versions and an NJ deadline checker. | Reference |
| `jelly-loop/` | Phone puzzle game. | Side project |
| *(artifact, not in repo)* | **Helm**: phone chat app with editable memory, jobs and a six-seat build council. https://claude.ai/artifact/5beCMZj9m8qDi7t935hSfq | Earlier project |
| `src/`, `HOP.md` | The original Atlas "knowledge explorer" Expo app (hop policy, Odyssey demo). | Earlier project |

Each folder has its own README. Projects don't share code. Work inside the one folder the task is about.

## Kept's accounts (no secrets here)

- **Supabase:** project `kept`, ref `uuhlnyriugcribjppccm`, us-east-1, free plan.
- **Vercel:** project `kept` on the free team `asheynov124-2433`. Live at https://kept-asheynov124-2433.vercel.app
- Production deploys straight from this public repo (`main`, root folder `kept`). Vercel's GitHub app isn't installed.
- Keys live only in Vercel's Environment Variables. Never in the repo or the chat.

## Permissions

`.claude/settings.json` pre-approves the few actions the Kept build repeats: deploying to Vercel, setting
Vercel environment variables, and changing the Kept database. Anything else still asks Adi first. Don't
widen that list without his say-so.

## Safety rules that are enforced

A seatbelt hook blocks commands that would print secret files: `.env`, `.env.*`, `.dev.vars`, `*.pem`. Don't
read, copy or `cat` those files, and don't print environment variables. If the hook blocks something, tell
Adi in plain English and don't work around it.
