# Switchboard

One private console for all your AI models. It runs on a computer you control,
you open it in a browser, and it does four things:

| | |
|---|---|
| **Chat** | One Claude Opus 5.5 conversation, with adaptive thinking and streaming replies. Web search, code execution, and files run through Anthropic and show up in the thread. Documents, images, video, and other files open in a column beside the conversation. No model picker in the way. |
| **Ask another model** | From inside that conversation: two models side by side, a round table you moderate, or co-writing a document. The other model is a worker. Claude stays the voice you open the app on. |
| **Terminal** | A real terminal on the host computer, in your browser. Models may *propose* commands; nothing runs until you approve it. |
| **Connections** | Plug in Claude, Grok, GPT, Gemini, Muse, OpenRouter, Groq, Mistral, DeepSeek, Together, or models running locally (Ollama, LM Studio). |
| **Bots** | One job each, on this same computer. Each bot has its own rules and a dated work log. Name, timezone, and standing preferences are shared. A routine is a scheduled task on the morning check's clock. |

Think of an old telephone switchboard: the models are the lines, and you hold
the patch cord.

Switchboard is original software. It talks to each service only through that
service's official, documented API, using your own API keys. It contains no
code, branding or private endpoints from any vendor's own chat app.

---

## Install it on a Mac (for example, a Mac mini that stays on)

Copy this `switchboard` folder onto the Mac, open the Terminal app, and run:

```sh
cd path/to/switchboard
./scripts/install-mac.sh
```

No administrator password is needed. The script finds Node.js (or downloads the
official build and checks it against the published checksum), installs the
dependencies, and registers a background service that starts when you log in
and restarts if it ever stops. When it finishes it prints two things:

- the address to open: `http://localhost:4747`
- a starter password, generated on your Mac. Change it under
  **Settings > Security**; the starter is then erased.

To make the Mac a round-the-clock host:

- **Survive restarts and power cuts:** turn on automatic login (System Settings
  > Users & Groups > "Automatically log in as"). The service starts at login.
- **Stay awake:** `sudo pmset -a sleep 0 disksleep 0 autorestart 1`
- **Folder permissions:** the first time a command touches Documents, Desktop
  or Downloads, macOS asks whether "node" may. That prompt appears on the Mac's
  own screen.
- **Tasks:** a task keeps running after you close the browser, because this
  service stays up. Open **Tasks** on the Mac, or from your phone at the
  Tailscale address. When it finishes, the reply is a file in the project
  library.
- **Checks:** the same service asks Claude Opus 5.5 once each morning, and
  again every few hours, to read open tasks and any account you have already
  connected. It messages you only when something needs you. A send, a payment,
  or a delete waits on the same approval card as a terminal command. API calls
  stop for the day at the spend ceiling under Settings (the default is $25).
  Chats, workers, research, pictures and clips all count. Where a service does
  not say what something cost, the amount is an estimate on the high side.
  Models on this computer (Ollama, LM Studio) count as free. What Claude Code
  and Codex spend is not counted, but they do not start once the day is at the
  ceiling.
  The gap stays a few hours so the check does not spend the day's credits by
  polling.
- **Bots:** each bot has one job, its own rules, and a dated work log. A short
  about-you (your name, timezone, and standing preferences) is shared by all
  of them. A routine is a scheduled task on that same morning clock. A send,
  a payment, or a delete still waits on the approval card. API keys stay in
  the key file. The bot is on this Mac. From your phone, open it at the same
  Tailscale address.

To remove it: `./scripts/uninstall-mac.sh` (your data stays unless you add
`--delete-data`).

## Reach it from your phone or another computer

Out of the box Switchboard answers only on the Mac itself. Run
`./scripts/tunnel-mac.sh` to see the three ways to open a door:

1. **Private and safest: Tailscale.** Install Tailscale on the Mac and on your
   phone or laptop, sign in on both, and run `tailscale serve --bg 4747` on the
   Mac. Only your own devices can open the address it prints. Nothing faces the
   public internet. If you are the only user, choose this.
2. **A temporary public link** for testing: `./scripts/tunnel-mac.sh quick`
3. **A permanent public address** on a domain you keep at Cloudflare (free):
   `./scripts/tunnel-mac.sh permanent chat.example.com`
   Use an address nothing else is on. If it is already in use, you are asked
   before its DNS record is replaced.

On a phone, use the browser's "Add to Home Screen" and it behaves like an app.

## Connect your models

Open **Connections & settings**, choose the service, and paste an API key. The
key is stored on the host computer and is never sent back to a browser. The
model list is fetched live from each service, so new models appear without an
update, and you can type a model id by hand for anything unlisted.

| Service | Where to create a key |
|---|---|
| Claude (Anthropic) | see below |
| Grok (xAI) | console.x.ai |
| OpenAI | platform.openai.com > API keys |
| Gemini (Google) | aistudio.google.com > Get API key |
| Muse (Meta) | dev.meta.ai > Model API dashboard > API keys |
| OpenRouter, Groq, Mistral, DeepSeek, Together | each service's developer console |
| Ollama, LM Studio | no key; just have the app running on the host |
| Anything else | choose "Other", give its base address and API style |

A *base address* is the web address a service's API documentation gives,
usually ending in `/v1` (Meta's, for instance, is `https://api.meta.ai/v1`).
You only type one for "Other"; every listed service has its own built in.

API usage is billed by each service to your account with them. A ChatGPT,
Claude or Grok *subscription* does not include API access; the API is a
separate, pay-as-you-go account.

### Claude

Two ways, either is fine:

1. **Sign in on the host (no key to manage).** On the Mac:
   `brew install anthropics/tap/ant`, then `ant auth login`. A browser opens;
   sign in to the Claude Console (platform.claude.com, a separate account from
   claude.ai). Then add a Claude connection with the key box left blank. The
   sign-in lapses after some weeks; when Claude stops answering, run
   `ant auth login` again. The sign-in is only ever sent to Anthropic. A
  Claude-style connection with another address needs its own key.
2. **Paste an API key**, created at platform.claude.com > Settings > API keys.
   This is the lower-maintenance choice for a machine that runs unattended, and
   the only choice on a cloud host.

> If you also use Claude Code on that Mac: should Claude Code ever warn that its
> own login is expiring or has ended, run `/login` in Claude Code before going
> on. Otherwise it can quietly switch to the `ant` sign-in, which sends that
> conversation to your Console organization and bills it there.

**Fallback models are on by default.** Some Claude models occasionally decline
a request a sibling model will answer. Switchboard asks Anthropic to retry on
another Claude model inside the same request, and labels the reply with the
model that actually answered. Turn this off under Settings > Preferences if you
would rather see the refusal.

## Ask another model

These are actions inside a conversation, not a separate tab. Claude is the
first voice. You choose the other model when you start.

- **Side by side.** One question, two models, two columns. Each model sees only
  its own earlier answers. "Continue alone" carries one column into a normal
  chat.
- **Round table.** Two models take turns while you moderate. Formats include
  moot court (counsel and a skeptical bench), opposing counsel, devil's
  advocate, and draft-and-critique; or write your own briefs. Add a note
  between rounds to steer them.
- **Co-write.** The same conversation, with the document opened beside it.
  The model edits the page itself. Changes shows the before and the after,
  and Undo steps back through them. Your typing saves by itself. On a phone
  the conversation stays one column; the document opens over it.

A caution that belongs on the tin: two models agreeing is not proof. They share
training data and failure modes. Verify citations against the source.

## Images and video

From the conversation, Claude can make a still image or a short clip. The file
is saved on this computer and shown in the thread. A picture or clip from
anywhere else is left out of the page.

| | |
|---|---|
| Fast image, or a quick edit | OpenAI `gpt-image-2.6-flare` |
| A detailed image, or an edit guided by a markup overlay | OpenAI `gpt-image-2.6-sunburst` |
| Video | xAI `grok-imagine-video-1.5` (the request is sent, then polled, then the file is saved) |
| A clip that needs generated audio | Gemini Omni 1.2 Flash (`gemini-omni-1.2-flash`) |

OpenAI's video API is retired, so this app does not call Sora. These models do
not appear in the chat model list. If a service's live list includes the id,
that listed id is the one called.

## The terminal, and commands from models

The **Terminal** tab is a live shell on the host, running as your user. Sessions
keep running if you close the browser and are still there when you come back.

Separately, a chat with its **Terminal** switch on lets the model *propose* a
command. What happens next is fixed by the server, not left to the model's good
manners:

1. The proposal appears as a card: the command, and the model's stated reason.
2. Nothing runs. You choose **Approve and run**, **Edit first**, or **Don't run**.
3. An approved command runs once, with a time limit (two minutes by default),
   and its output goes back to the model.
4. Every proposal and decision is written to an append-only log
   (Settings > Activity).

One master switch (Settings > Terminal) removes the tool from every model.

Know the limits. An approved command runs with your account's full permissions;
the approval step is the safeguard, so read before you click. A model's
*reason* is its own description and can be wrong. And text a model reads (a web
page, a file) can try to talk it into proposing something harmful, which is
exactly why the decision stays with you.

## How it is protected

- **One password** guards everything, stored only as a salted hash. Five wrong
  guesses lock sign-in for a while, with the lockout doubling each time. The
  public address has a lock of its own. If it is locked, you can still sign in
  on the Mac at `http://localhost:4747` or at your Tailscale address.
- **Sessions** are cookies the page's scripts cannot read and other sites cannot
  send; they last 30 days. Changing the password signs every other browser out
  and closes any terminal or reply it has open. Your shells and tasks keep
  running.
- **Other websites cannot drive it.** Requests that change anything must come
  from Switchboard's own pages, and the terminal connection checks this too.
- **Model output cannot run code in your browser or phone home.** Replies are
  reduced to plain formatting. An image, video or audio element is kept only
  when this app saved the file and serves it itself. The page is forbidden
  from loading anything from another site.
- **API keys** are write-only: saved in a file only your user account can read,
  never returned to the browser, and stripped from the environment of shells.

What it does not do: there are no separate user accounts (anyone with the
password is you), the data folder is not encrypted beyond your disk's own
encryption (turn on FileVault), and it has had no outside security audit. Put a
password of real length on it before exposing it to the internet, and prefer
Tailscale if you do not need a public address.

## Run it somewhere else

Any machine with Node.js 20+:

```sh
npm ci --omit=dev
npm start                      # http://127.0.0.1:4747
```

Any host that runs containers:

```sh
docker build -t switchboard .
docker run -d -p 4747:4747 -v switchboard-data:/data \
  -e SWITCHBOARD_PASSWORD='a long password of your own' switchboard
```

On a cloud host the Terminal tab is a shell on *that* machine, not on your Mac.

**Moving house:** everything (chats, connections, settings, logs) lives in one
folder, `~/.switchboard`. Copy it to the new machine and start Switchboard
there. The folder also holds `config.json.bak`, a copy of the settings and
keys that is used if `config.json` is ever damaged. Keep it as private as the
original.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `4747` | port to listen on |
| `HOST` | `127.0.0.1` | `127.0.0.1` = this machine only; `0.0.0.0` = the network |
| `SWITCHBOARD_DATA` | `~/.switchboard` | data folder |
| `SWITCHBOARD_PASSWORD` | (none) | fix the password from outside instead of the generated one |

## For whoever maintains it

No build step. `server/` is plain Node.js; `public/` is plain HTML, CSS and
JavaScript modules.

```
server/index.js       web server, routes, live event streams, terminal socket
server/auth.js        password, sessions, lockout
server/store.js       JSON files on disk
server/providers.js   the three API styles: Anthropic SDK, Responses, chat completions
server/engine.js      chat, side by side, round table, co-write, tools and approvals
server/terminal.js    shell sessions and one-shot approved commands
server/runs.js        resumable event log for a reply in progress
server/tasks.js       tasks that keep running after the browser closes
server/scheduler.js   morning check, then again every few hours, and bot routines
server/bots.js        one-job bots, each with its own rules and work log
server/spend.js       daily API spend ceiling
server/actions.js     send, payment, and delete, each waiting on approval
public/               the front end
scripts/              Mac installer, uninstaller, tunnel helper
test/                 tests against stand-in model servers; browser walk-through
```

```sh
npm install           # includes the libraries the front end vendors
npm test              # 117 tests, no API keys needed
node test/e2e.mjs     # full walk-through in a headless browser (needs Playwright)
npm run vendor        # refresh public/vendor after updating xterm, marked or DOMPurify
```

Claude is called only through the official `@anthropic-ai/sdk`. xAI and OpenAI
use the Responses API (xAI has deprecated chat completions). Everything else
uses OpenAI-style chat completions, including Meta's Muse: its Responses
endpoint rejects replayed tool turns that lack Meta's own phase tags.

### What has and has not been verified

Verified here, automatically: every feature above against stand-in servers that
speak each provider's wire format, including the approval gate, declined
commands, the origin checks, resuming a dropped stream, and the phone layout.

Not verified, because it needs things this build environment did not have:

- **Real model services.** No API keys were available, so the first request to
  each real provider is yours. Field names follow each provider's current
  documentation; if one rejects a request, the error is shown in the chat.
- **The Mac scripts.** They were syntax-checked and the service file validated,
  but never run on a Mac. If `install-mac.sh` stops, it says why; the log is at
  `~/.switchboard/logs/switchboard.log`.
- **The Cloudflare tunnel helper**, for the same reason.
