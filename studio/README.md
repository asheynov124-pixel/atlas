# Atlas Studio

A self-hosted AI workbench that runs permanently on your own machine. One place to:

- **Build apps** by chatting, Base44-style. Plan mode drafts a plan for you to approve; Build mode writes the code. Every app gets a live preview, its own database and AI endpoint, version history, one-click publishing, and a real Vite project you can download.
- **Research with receipts**, Perplexity-style, built so you can check every answer. Every cited sentence is re-checked by a *second* model against the exact passage it cites, and the quoted words are confirmed to really appear in the source. Case citations are checked against CourtListener so invented or mismatched cases get flagged.
- **Make documents**: memos (including a legal-memo format), slide decks (PPTX), spreadsheets with a real formula engine (XLSX), whiteboards (Excalidraw) and animations.
- **Build and test agents**, including a *recursive, self-improving AI researcher* that only promotes a new version of itself if it beats the old one in the Lab.
- **Install skills, MCP servers, plugins and templates from GitHub** in one click, with a plain-English review of what each install will do before anything runs.

### Everything you made
`/made` lists every app, race, answer, document and agent with what each one cost, and Settings → Spend shows what this month's money went on. Costs come from the `runs` table, so nothing that was paid for can drop off the list, even after it is deleted.

### A tester that uses your apps
The **Test** tab in Build opens the app in a real browser on the server at phone size, fills in the boxes, presses every button, and shows what broke with a picture of each step. No AI is involved, so it is free. It needs a browser once per machine: `npm run install-browser` (about 200 MB). The browser has no network of its own: the app's requests are answered by Atlas with pretend storage and pretend AI, and only public libraries are fetched for it. Races use the same browser for their phone test when nobody has the page open.

### Email and calendar
`/mail` connects iCloud (email and calendar) or Gmail (email) with an app password. It drafts replies and finds dates. The inbox is opened read-only, sending always takes a confirmed tap, and each date's quote is checked against the email before it is shown. No AI is given email as a tool.

### Five workflows

Each is on the Home page, starts only when you tap it, and works through to a finished result with the page closed. All five can be switched off in **Settings**.

- **App factory.** One sentence becomes a plan. Two AIs from different companies each build it, a third checks both by reading how they are made, and the problems go back to be fixed. You try both and pick one. Your page also tests each version at iPhone size while it is open. Tap **Finish it** on the one you picked, and one AI fixes what is left while an AI from another company tries to break it, until no serious problems are known or it reaches its limit. You get a list of what was fixed and what wasn't. If you change the app in Build afterwards, it says those results are out of date.
- **Arcade** (`/arcade`). A playful way into the same races. Spin for an idea, which is free. Put play chips on the car you think will pass more checks, and watch both AIs think and build side by side. Chips start at 100, live on the server so every device agrees, and can't be bought or sold. A practice race costs nothing and builds nothing. A real race spends real money, and shows the price and its limit first. Finished apps become cards on a shelf, and the metal comes from real checks: the race's, or the free app test's.
- **Clone and beat.** The same race, but the plan comes from what people complain about in an existing app's reviews. The new app has its own name and look.
- **Forecast duel.** You and three AIs each give a chance for next week's economic numbers before they come out. Code does the scoring, from the published figures. An optional switch starts one every week.
- **Buy a house or walk away.** Paste a listing for a two-to-four-family house, or add screenshots. It checks official records and the town's rent rules, then code works out the mortgage, the monthly money and a worst case. You get a yes or no, the highest price to offer, and a spreadsheet with live formulas. Built for New Jersey; elsewhere it says what it couldn't look up.
- **Kill my trade.** Name a stock you want to buy, how much, why you like it and when you'd get out. It checks each reason against company papers and news, has two rival AIs argue that it loses money, and works out what you could lose from how far that stock has really fallen before. You get one answer: killed, survived or can't tell. Weeks later it shows what the stock really did. It never places a trade.

**The price before you start.** Builds, plans, research, documents, agents and races say what they will probably cost beside the button that starts them. It comes from your own finished work of the same kind, put into the prices of the AI you picked, or from typical figures until there are three finished ones. It warns you when what is left of the month won't cover it.

**Private sharing.** **Share** in an app makes a link for one person, with its own passcode and an end date. They get their own empty copy of the app's information, or share yours. AI is off for them unless you turn it on (then 20 requests a day, paid by you). Turning a link off, changing its passcode or letting it end also stops a page that is already open.

Each race has its own spending limit ($5 unless you change it, $25 at most), and so does each run of Finish it. Each house has one too ($1, $5 at most), as does each trade ($2, $10 at most), and the monthly limit covers everything. A race carries on after a restart from its last finished step. Nothing is published unless you publish it.

#### How "Buy a house or walk away" decides

- **The AIs never decide.** One reads the listing, and code checks every number against the listing's own words. One from a different company argues against buying. The sums, the highest offer and the answer are code (`src/server/house/maths.ts`), shared by the server, the page and the spreadsheet.
- **The highest offer** is the lowest of three limits: the monthly money you want left, the cash you have, and what nearby sales support.
- **"Can't say yet"** is the answer when rents are all guesses, the tax record shows fewer homes than the listing, the house needs major work with no price on it, or neither the tax record nor nearby sales could be looked up. Every other guess or failed look-up is listed under the answer.
- **Where numbers come from:** New Jersey's tax records, the government's rent figures, flood map, address finder and average mortgage rate, and the town's own page on rents. All are free and need no key. The tax records run about two years behind, so sale dates are always shown, and old sales alone never turn a house into "Walk away".
- **What leaves the machine:** the address goes to government sites, and the listing to the AI companies. The web search only gets the town. Nothing goes to a seller or agent.

#### How "Kill my trade" decides

- **The AIs never decide.** They split up your reasons, read sources and argue. The sums, the answer and the score are code. Every quote is checked by code against the page it came from, and a point with no source behind it is dropped.
- **"Killed"** means a reason the trade rests on is false, or a point against it is enough alone and has a solid source behind it. A weak source, such as a forum, a paid press release or a page with no date, never kills a trade by itself. Neither do the sums. News over a year old isn't used.
- **"Can't tell"** is the answer when no important reason could be shown to be true, neither rival could argue, nobody could judge, or there are no past prices. Guesses about the future and opinions always count as "can't tell".
- **"Survived" doesn't mean buy.** It means this check found nothing that kills it.
- **What you could lose** comes from every past day someone could have bought that stock and got out the way you plan to. One start in ten did worse than the bad case, one in fifty did worse than the very bad case, and the worst case is the worst there was.
- **Where facts come from:** the company's filings and accounts at the SEC, daily prices from Yahoo, and news searches. US-listed stocks and funds only. Funds don't file company accounts, so less can be checked.
- **What leaves the machine:** your reasons go to the AI companies, so leave out how much you'd put in. The amount box is never sent. Searches use the company's name.
- **Keeping score** starts at the first closing price after the answer, so it gets no credit for a fall that had already happened. A check left paused for more than three days starts over with new prices, and one whose last day has passed can't be carried on.
- It's a check on your thinking, not financial advice.

It works with **Claude, GPT/Codex, Grok, Gemini and Hermes**. Any feature can use any model. Builds can also be handed to **Claude Code** or **Codex**, which run inside the project folder.

---

## Quick start (any Mac or Linux box)

```bash
cd studio
npm install
npm run build
npm start            # → http://localhost:7777
```

On first visit you choose a passcode. Then open **Settings** and add at least one model key. To run Hermes free and private with no key, install [Ollama](https://ollama.com) and run `ollama pull hermes3`.

Development (hot reload for server and UI): `npm run dev` → http://localhost:5173.

## Always on: Mac mini (recommended)

```bash
cd studio
./deploy/macos/install.sh                       # LaunchAgent: starts at login, restarts on crash
./deploy/macos/tunnel.sh atlas.yourdomain.com   # HTTPS from anywhere, no open ports
ATLAS_PUBLIC_URL=https://atlas.yourdomain.com ./deploy/macos/install.sh
```

Why a Mac mini rather than Cloudflare Workers? Atlas runs coding agents (Claude Code, Codex), shell commands, Python experiments, MCP servers and long research jobs. Those need a real computer with a file system, which Workers don't have. Cloudflare is still used for what it does best: the **Tunnel** for secure remote access, optional **Access** as a second lock, and **Pages** for one-click deploys of the apps you build.

Recommended energy settings so it never sleeps and comes back after a power cut:
`sudo pmset -a sleep 0 disksleep 0 autorestart 1 womp 1`.

Other scripts: `update.sh` (backs up, then pulls, rebuilds and restarts), `backup.sh` (back up now), `restore.sh <file>` (put a backup back; the replaced data is moved aside, not deleted).

### Backups

Every night at 3:00 Atlas saves the database, encryption key, projects, skills and plugins into one file in `~/AtlasBackups`. If the machine was off, it catches up when it's back. Turn this off, back up now, or limit how many are kept in **Settings → Backups**. Every backup is kept unless you choose a limit.

- The files contain your saved API keys *and* the key that unlocks them. Keep them private.
- They sit on the same machine by default, so they don't protect against losing it. Set `ATLAS_BACKUP_DIR` to a folder on another drive.

### Docker / VPS / Cloudflare Containers

```bash
docker compose -f deploy/docker/docker-compose.yml up -d          # Atlas + private SearXNG search
CLOUDFLARE_TUNNEL_TOKEN=… docker compose -f deploy/docker/docker-compose.yml --profile tunnel up -d
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ATLAS_PORT` | `7777` | HTTP port |
| `ATLAS_HOST` | `0.0.0.0` (`127.0.0.1` under launchd) | Bind address |
| `ATLAS_DATA_DIR` | `~/.atlas-studio` | Database, projects, skills, encryption key |
| `ATLAS_BACKUP_DIR` | `~/AtlasBackups` (`backups` inside a custom data folder) | Where backups are saved |
| `ATLAS_PUBLIC_URL` | — | Your tunnel URL; used for published apps and deploys |
| `ATLAS_PASSCODE` | — | Set the passcode from the environment instead of the UI |
| `ATLAS_AUTH` | `on` | `off` only on a machine nobody else can reach |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, `GEMINI_API_KEY`, `NOUS_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY`, `BRAVE_API_KEY`, `SERPER_API_KEY`, `GITHUB_TOKEN`, `COURTLISTENER_TOKEN`, `CLOUDFLARE_API_TOKEN` | — | Optional: env vars override keys saved in Settings |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434/v1` | Local models (Hermes) |
| `ATLAS_ESM_CDN` | `https://esm.sh` | CDN used by app previews |

## How it works

```
studio/
  src/server/          Node 22 + Hono + SQLite (node:sqlite)
    llm/               one streaming interface over Anthropic, OpenAI Responses, and every
                       OpenAI-compatible API (xAI, Gemini, Nous, OpenRouter, Ollama, custom)
    agent/             the shared agent loop, tools, skills, and the Claude Code / Codex engines
    builder/           projects on disk, instant esbuild previews, sandboxed serving, plan/build agent
    research/          search engines, page/PDF reading, passage ranking, verification, case-cite checks
    docs/              document models, AI generators, DOCX/PPTX/XLSX exporters, formula engine
    arcade/            play chips, race results and card metals for the Arcade
    factory/, duel/, house/, trade/
                       the five workflows: app factory, clone and beat, forecast duel, buy a house, kill my trade
    marketplace/       GitHub / MCP-registry search and install handlers
    agents/, lab/      agent store, runner, scheduler, recursive researcher; eval suites, graders, arena
    mcp/               MCP client manager (stdio + Streamable HTTP)
    hub.ts             long-running Runs with replayable event streams (SSE)
  src/web/             React 19 + Vite + Tailwind v4 dashboard
  deploy/              launchd, Cloudflare Tunnel, Docker
  test/                node:test suites (run offline against a scripted mock model)
```

**Runs survive the browser.** Builds, research, agent runs and evals run on the server and stream events over SSE. Close the laptop, open your phone, and the run replays from the start and keeps streaming.

**Model roles.** Settings maps roles to models: default, build, plan, fast, research, verifier, documents. Make the *verifier* a different model family from the *research* model. An independent checker catches far more errors than a model grading its own homework.

**When a key stops working.** Atlas remembers whether each company's key works, was refused or is out of credit, and Settings shows it. If the chosen company can't be used, another working one does the job until the key is fixed; saved choices don't change. Turn this off under **Settings → Default models**.

### Security model

- Passcode (scrypt) and a signed `HttpOnly`, `SameSite=Strict` session cookie. Login attempts are rate limited.
- Every state-changing API call needs an `x-atlas: 1` header. Browsers can't send that cross-site without a CORS preflight that Atlas never grants, which blocks CSRF.
- API keys are encrypted with AES-256-GCM. The key file sits next to the database with mode 0600. The UI only ever sees the last four characters.
- **Generated and imported apps are untrusted code.** They're served with `Content-Security-Policy: sandbox`, which gives them an opaque origin even when opened in their own tab, so they can never use your session. Each app reaches only its own data, through a per-app token.
- Agent file tools are confined to their workspace, and symlink escapes are blocked. App previews can't import files from outside their own project. Apps from the workflows can't use AI until you pick them, and the Builder can't run commands for them unless you allow it in that app's Settings tab. On macOS, shell commands run under a Seatbelt profile that blocks writes outside the workspace. Every child process has its API keys stripped from the environment.
- URL fetching refuses private, loopback and link-local addresses at every redirect hop (SSRF), so a prompt-injected agent can't probe your home network.
- Budgets: a monthly spending limit ($50 and on by default; change it or turn it off in **Settings → Spend**) that pauses model calls, Claude Code, Codex and schedules when reached, per-turn and per-run dollar caps, step limits, and recursion depth limits for sub-agents.
- Marketplace installs show the files, commands, required keys and risk before anything is written. Skills and MCP servers can be disabled or removed at any time.

## Tests

```bash
npm test          # offline: scripted mock model, local HTTP fixtures
npm run typecheck
```

## Model IDs

Defaults ship for each provider. **Settings → Refresh models** pulls each provider's live model list, so new releases appear without an update. Prices for cost tracking are estimates; a paid model with no known price is counted at a cautious $5 / $25 per million tokens in / out. You can override them per model in settings (`pricing`).
