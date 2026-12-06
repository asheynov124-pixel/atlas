# Switchboard

One private console for all your AI models. It runs on a computer you control,
you open it in a browser, and it does four things:

| | |
|---|---|
| **Chat** | Talk to any connected model, with streaming replies, a model picker, and history saved on your own disk. |
| **Duet** | Put two models to work at once: answering side by side, arguing with each other while you moderate, or co-writing a document with you. |
| **Terminal** | A real terminal on the host computer, in your browser. Models may *propose* commands; nothing runs until you approve it. |
| **Connections** | Plug in Claude, Grok, GPT, Gemini, Muse, OpenRouter, Groq, Mistral, DeepSeek, Together, or models running locally (Ollama, LM Studio). |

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
   `ant auth login` again.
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

## Duet

- **Side by side.** One question, two models, two columns. Each model sees only
  its own earlier answers. "Continue alone" carries one column into a normal
  chat.
- **Round table.** Two to six models take turns while you moderate. Formats
  include build and red-team, interviewer and expert, devil's advocate,
  draft-and-critique, a panel of three and a four-seat expert council; or
  write your own briefs. Add a note between rounds to steer them. A seat can
  join part-way through; one that has spoken stays on the record.
- **Co-write.** A document on the left, a model on the right. The model edits
  the page itself, each change is shown as a before-and-after, and Undo steps
  back through them. Your typing saves by itself.

The search box in the sidebar looks through every saved chat, duet and
co-write document, and shows where the words appear.

Any chat or duet can be exported from its **⋯** menu: as a Word file (headings,
lists, tables and code keep their formatting), as a PDF through the browser's
print dialog ("Print or save as PDF"), or as Markdown. A co-write document can
be exported on its own.

**Retry and edit.** Under the newest reply in a chat, Retry asks again; choose
another model first to hear a second opinion on the same message. Edit, under
any of your own messages, lets you reword it and send it again. Nothing is
lost either way: what was replaced is kept as a version, and the arrows
("2 of 3") bring it back.

**Web search.** With a conversation's Web switch on (it is by default), the
model can search the web and read pages on its own, and each reply shows what
it searched for and which pages it read. Both tools only read, so they do not
ask first; they are listed under Settings > Activity. Choose the search service
under Settings > Web: DuckDuckGo needs no key but often refuses automated
searches, especially from cloud servers, so for dependable search add a free
Brave or Tavily key, or point it at your own SearXNG server. Models cannot read
addresses on the host's private network unless you allow it there, and are told
to treat what a page says as information, never as instructions.

**Attach files** with the paperclip, by pasting, or by dragging them onto the
message box: images (PNG, JPEG, GIF, WebP), PDFs, and text or code files, up to
eight per message. Images and PDFs go to the model in each service's own
format; text files are folded into the message, so they work with every model.
Large photos are scaled down first. If a model turns out not to accept files,
the message is sent again without them and the reply says so. Files are stored
beside the conversation and deleted with it. They are sent again with each
later message in that conversation, which is how these services work, so a big
PDF costs tokens on every turn.

**Prompts and personas** (Settings > Prompts & personas) keep text you reuse.
A saved prompt drops into the message box from the Prompts button; a persona
gives a model a standing role for a whole chat, a co-write, or one seat at the
round table.

**Usage and cost** (Settings > Usage & cost) counts replies and tokens per
model, as each service reported them. Enter what you pay per million tokens and
it estimates the bill. Counting starts with the first reply after this feature
is installed.

A caution that belongs on the tin: two models agreeing is not proof. They share
training data and failure modes. Check anything important against the source.

## Duet recipes and the record

The Duet page opens on a gallery of ready-made sessions, grouped by what you
want out of them: Decide, Build, Write, Learn, Check. Each recipe has a written
brief for every seat and an opening message with blanks to fill in. It also
suggests which of your models should sit where, and says why: the seat that
judges gets your strongest reasoner, a critic comes from a different service
than the thing it criticises, light work goes to a quick model. Suggestions go
by each model's name, so change any of them.

The Record tab lists every session with who took part, how many replies it
ran to and whether it is open or done. Only you mark a session done. "Write
outcome" has a model sum up what was settled, what is still open and the next
step. With "Brief new sessions" switched on, the last five outcomes are given
to later sessions as background, so work carries forward.

## Channels

A channel keeps one topic's chats and Duet sessions together. Create one with
the + beside Channels in the sidebar; give it a group name to file it with
others. Each channel has:

- **Instructions**, told to every model in it on top of your general ones.
- **Reference files** (PDFs and text). They are kept as text on this computer,
  and models search and read them when a question calls for it.
- **Its conversations**. Start one from the channel page, or move an existing
  one in from its ⋯ menu. Deleting a channel keeps its conversations.

Session outcomes are recalled within a channel: sessions in a channel are
briefed on that channel's earlier outcomes only.

## Make

The Make page is where finished work lands as files instead of scrolling away in a chat.

- **Ask from the page.** Describe what you want, pick a kind (report, table, web page, dashboard, plan, script, diagram) and press Make it. A tile shows the job as it runs: what the model is searching, reading and writing, with a clock. When the file is delivered it drops onto the shelf marked New. Any chat can also deliver files: ask for a report or a table and the model hands it over.
- **The shelf.** Each file type has a colour and a thumbnail of what is inside. Filter by type or search by name.
- **Opening a file.** Documents are shown formatted. Tables sort when you press a heading and narrow as you type. JSON opens as a tree that folds. Web pages and drawings run live in a preview, with Full screen to give them the whole tab.
- **The live preview is sealed.** A page a model wrote runs in a sandbox with an origin of its own and no network access: it cannot read this app's cookies or pages, and cannot load or send anything. It can only run what is written inside the file.

## Models and thinking levels

**Settings > Models** sets where each kind of work starts: one overall default model, then a model and a thinking level for Chat, Side by side, Round table, Co-write and Helpers. Helpers are jobs done for you behind the scenes; today that is the write-up of what a Duet session came to. Anything left blank falls back to the overall default. These apply to conversations started afterwards.

Thinking levels (Low to Max) are offered for models that report them, which today means Claude models. In a chat, the level sits next to the model picker. The two highest levels are slower and cost more, so the app makes them visible: the message box wears the level before you send, and while the model works a live panel shows a clock and the line it is reasoning about. Extra high is a calm single colour; Max is the full show.

## How replies arrive

Replies are sent to the browser over a WebSocket as the model produces them, and typed out at a steady pace a little behind what has been received. (Some hosting services hold back an ordinary event stream until it ends, which makes a reply land all at once; they pass WebSocket frames straight through. The event stream is still there as a fallback.) A dropped connection resumes where it left off.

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
  guesses lock that address out, with the lockout doubling each time.
- **Sessions** are cookies the page's scripts cannot read and other sites cannot
  send; they last 30 days. Changing the password signs every other browser out.
- **Other websites cannot drive it.** Requests that change anything must come
  from Switchboard's own pages, and the terminal connection checks this too.
- **Model output cannot run code in your browser or phone home.** Replies are
  reduced to plain formatting, and the page is forbidden from loading anything
  from another site.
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
there.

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
server/engine.js      chat, the three duet modes, tools and approvals
server/terminal.js    shell sessions and one-shot approved commands
server/web.js         web search and the guarded page reader
server/runs.js        resumable event log for a reply in progress
public/               the front end
scripts/              Mac installer, uninstaller, tunnel helper
test/                 tests against stand-in model servers; browser walk-through
```

```sh
npm install           # includes the libraries the front end vendors
npm test              # no API keys needed
node test/e2e.mjs     # full walk-through in a headless browser (needs Playwright)
npm run vendor        # refresh public/vendor after updating xterm, marked or DOMPurify
```

Claude is called only through the official `@anthropic-ai/sdk`. xAI, OpenAI and
Meta use the Responses API (xAI has deprecated chat completions). Everything
else uses OpenAI-style chat completions.

Muse gets extra care on the Responses API, following Meta's documentation: its
reasoning is requested in sealed form and handed back on the next step, so it
does not start thinking from scratch after every tool result; text before a
tool call is labelled the way Meta requires; and if Meta refuses a request in
both the full and the plain form, the reply comes through chat completions with
a note saying so. A Muse connection can be switched between the two styles from
its row under Settings > Connections.

### What has and has not been verified

Verified here, automatically: every feature above against stand-in servers that
speak each provider's wire format, including the approval gate, declined
commands, the origin checks, resuming a dropped stream, and the phone layout.

Not verified, because it needs things this build environment did not have:

- **Real model services.** No API keys were available, so the first request to
  each real provider is yours. Muse's handling was tested against a stand-in
  that enforces the rules in Meta's documentation, not against Meta itself. Field names follow each provider's current
  documentation; if one rejects a request, the error is shown in the chat.
- **The Mac scripts.** They were syntax-checked and the service file validated,
  but never run on a Mac. If `install-mac.sh` stops, it says why; the log is at
  `~/.switchboard/logs/switchboard.log`.
- **The Cloudflare tunnel helper**, for the same reason.
