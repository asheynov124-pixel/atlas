# Helm

One deck for **Codex**, **Claude Code**, **Antigravity**, and **Grok Build**. A director — Hermes by default, or Claude, GPT, Grok, or Gemini — plans the work, can wait for your approval, and merges what the crew returns.

The layout stays quiet: a composer, then the mission lanes, and a library of templates, skills, and workflows.

## Run it

```bash
cd helm
npm install
npm run dev
```

Open [http://127.0.0.1:4310](http://127.0.0.1:4310). That address is this computer only. A published Helm link uses the app's own host. Opening the page sets a session cookie. Local browser writes must come from the same origin. On the published host, writes must be same-origin browser requests. Scripts can send `Authorization: Bearer $HELM_TOKEN` when `HELM_TOKEN` is set.

## Live agents

Helm uses a real CLI when it is on this computer, then an API key, then a labeled sample lane.

| Agent | CLI | Keys |
|---|---|---|
| Codex | `codex` | `CODEX_API_KEY` or `OPENAI_API_KEY` |
| Claude Code | `claude` | `ANTHROPIC_API_KEY` |
| Antigravity | `agy` | `GEMINI_API_KEY` or `GOOGLE_API_KEY` |
| Grok Build | `grok` or `agent` | `XAI_API_KEY` |

Director keys: `OPENROUTER_API_KEY` or local Ollama `hermes3` for Hermes, plus the matching key for the other directors.

CLI runs stay off on the published host. Set `HELM_ALLOW_CLI=0` to force API or sample mode locally.

Claude Code uses a signed-in `claude` CLI when no `ANTHROPIC_API_KEY` is set. With a key, Helm runs `claude --bare`. Headless runs use `--permission-mode acceptEdits` so the lane can change its workspace.

## Library

Templates cover a new app, API, bug hunt, refactor, review, UI polish, tests, docs, security, and ship check. Workflows are solo, pair, parallel, pipeline, race, review loop, and handoff. Skills attach instructions such as plan first, small diffs, tests, and security.

Parallel, pipeline, and race wait for approval after the director plan.
