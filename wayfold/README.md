# Wayfold

Your own AI: it answers, researches with sources, and builds working apps. Say what you need and Wayfold picks the right kind of help, or pick one yourself. Another way, under any answer, tries another angle, asks for another kind of help, gets three takes at once, or copies the chat from there so you can carry on in the copy.

## The front page

A greeting and the message box come first. While you type, Wayfold guesses which kind of help fits (Research, Build, Write, Social, Second opinion, Admin or Everyday), lights it up, and says which words decided it. Press another kind to change it, or leave it on Auto. Three takes, a bigger job and your skills are in the same grid.

Under that are things to ask, different each day and by the time of day. Pressing one fills the message box with its first blank selected, and Send waits until the blanks are filled. News sits right under the box: a bigger job that needs you or has finished, or a kept answer that changed. Your latest chats are at the bottom on a phone and down the side on a bigger screen.

The round button with your initial opens the menu: spending and the daily limit, notes about you, sync, and backups. It gets a red dot when your credit is low or syncing needs a look.

## Run it

```
npm install
WAYFOLD_PASSCODE=... AI_GATEWAY_API_KEY=... npm run dev
```

On Vercel no key is needed: the app authenticates to Vercel AI Gateway with the deployment's OIDC token.

## Settings

| Variable | What it does |
|---|---|
| `WAYFOLD_PASSCODE` | The passcode that unlocks the app (required). Make it long: 16 characters or more. Letter case doesn't matter |
| `NEXT_PUBLIC_WAYFOLD_TANK_USD` | The daily limit in dollars that a new device starts with (default 5). Change it in the app, in the menu under Spending |
| `AI_GATEWAY_API_KEY` | Optional; only needed outside Vercel. Claude models need AI Gateway credit (the free tier excludes them) |
| `WAYFOLD_SKILLS_KEY` | Decrypts your bundled skills (sensitive). Without it the Skills picker is empty |
| `WAYFOLD_NAME` | Optional; what Wayfold calls you on a new device. You can change it in the app, in the menu under About you |
| `BLOB_READ_WRITE_TOKEN` | Optional; a private Vercel Blob store for syncing devices. Vercel adds it when you connect the store. Without it, Sync says it isn't set up |
| `WAYFOLD_SYNC_DIR` | Optional; keep synced data in this folder instead, to try syncing on your own computer |
| `ANTHROPIC_API_KEY` | Optional; when set, Wayfold calls the Anthropic API directly with your own key and skips the gateway |

## Before you put it online

Anyone who gets in spends your money, so set these up first:

1. **A long passcode.** Four or five random words are easy to type and hard to guess. If yours is short, the server log says so.
2. **A spending limit where the bill is.** Set a budget on your AI Gateway key in Vercel, or a spend limit in the Anthropic Console if you use `ANTHROPIC_API_KEY`. Wayfold's own daily limit is kept in each browser: it stops you from overspending by accident, not someone else.
3. **A firewall rate limit.** In Vercel, open the project's Firewall and add a rate limit rule for paths that start with `/api/`.

Wayfold also slows down wrong passcodes: after a few, that address has to wait, longer each time. A device that is already signed in is never held up. Changing the passcode or `WAYFOLD_SKILLS_KEY` signs every device out.

Pressing Stop ends the request to Claude, so it stops costing money. On Vercel that needs the `supportsCancellation` lines in `vercel.json`.

## Skills

Your own uploaded Claude skills ride along, encrypted, in `src/lib/skills-pack.ts`. To refresh them after you add or edit skills:

```bash
WAYFOLD_SKILLS_KEY=<the key> npm run sync-skills -- ~/.claude/plugins/synced/<id>
# only change the one-line descriptions:
WAYFOLD_SKILLS_KEY=<the key> npm run sync-skills -- --descriptions <file.json>
```

Pick one from the + button or by typing `/` in the message box. It stays on for that chat until you turn it off.

## Photos and files

Add them from the + button, or paste or drop them in: up to 5 in a message. Photos are shrunk to what Claude can use, which also removes hidden details such as where they were taken. PDFs up to about 2.9 MB go whole; from bigger ones, only the words are sent. Word documents and text files are read as text. Files are stored in the browser (`src/lib/files.ts`, a database of its own) and sent along with each message in that chat, newest first, as far as a request has room. When one doesn't go, the answer says so.

## Changing your mind

Retry answers again in place, and the pencil changes what you asked. What was there before folds away as an earlier version you can go back to; nothing is deleted.

## Apps in the chat

Ask Build for a small web app. It writes the files, tries the app by using it, fixes what it finds, and shows each step as it happens. The app opens beside the chat on a wide screen, under the answer on a phone, or full screen, with its code and what changed between versions. Each change is a new version, and versions share what the app has saved. Save gives you the app as one HTML file.

An answer that has started always finishes, but a build stops at your daily limit and keeps what it has made.

Apps run in a locked frame (`src/lib/apps.ts`): no internet, no other sites, and no way to read Wayfold or your chats.

## Screens side by side

On a tablet or computer, the button at the top right adds a screen: two on an iPad, up to three on a wide window. Each has its own chat, message box and reply, so two can answer at once. A chat's menu can also open it on another screen. The page address holds all of them, so Back and reload work. `Wayfold.tsx` is the frame and `Pane.tsx` is one screen.

## Three takes and a verdict

After Research, Write and Second opinion answer, a fourth request weighs them and makes one call. It's shown under the three, which fold away to make room for it. Choose it before typing and it waits for your next question.

## The light

Every page opens under the same sky, which follows the time of day where you are: dawn, midday, dusk or night. A device set to dark always has the night. `src/lib/daylight.ts` picks the light, `src/app/light.css` draws it, and `src/components/Light.tsx` puts it behind whatever a page says first. White words only ever stand on the dark part of it.

## On it: goals it looks after

On the On it page, say what you want to happen. Claude proposes how to handle it: what each check looks into, how often, when you'll hear, and what it can't do. You set the most it can spend a month and press Start. From then on it checks by itself, whether or not Wayfold is open, and keeps a page for each goal: where it stands, what it did, and anything that needs you. Turn on alerts there and the device tells you when a goal has news, needs you, or is finished (on an iPhone, Wayfold has to be on the Home Screen).

- **How it runs.** `src/workflows/goal.ts` is the alarm. It sleeps until the next check, does one, sets the next alarm on the newest version of Wayfold, and ends. `src/lib/goal-server.ts` does the check with Claude, `src/lib/goals.ts` holds the rules, and `src/lib/goal-store.ts` keeps every goal in one private file in the Blob store that syncing uses.
- **Money.** Each goal has its own monthly limit, apart from the daily limit on a device. One check never costs more than about 20 cents. At the limit it rests until next month. The menu's Spending shows what goals came to this month.
- **When something goes wrong.** A check that fails says so, and never reports "nothing new". Three in a row stop the goal. An alarm that never went off is set again the next time you open Wayfold.
- **What it can't do.** It reads public web pages. It can't buy, book, send or sign in.
- **What the server knows.** Unlike synced chats, goals must be readable on the server. Keep client names and facts out.

**Answers you kept** are on the same page. Press the three dots under a Research answer, then Keep. "Check for changes" searches the web again when you press it, and shows only what is new. Kept answers live in the browser, like chats.

## Bigger jobs

For work with several parts, choose "A bigger job" on the front page and say what you want done. Claude plans up to six steps, each done by one kind of help. You can change, move, add or remove steps, and set the most the job can spend. Nothing starts until you press Start. Then they work through it on the server, whether or not Wayfold is open.

- **How it runs.** `src/workflows/trip.ts` is a [Vercel Workflow](https://vercel.com/docs/workflows) in which each step of the job hands its work to the next. One that needs longer than a server call allows carries on in another. `src/lib/trip-server.ts` does the work with Claude, and `src/lib/trips.ts` holds the rules both sides share. In the code a job is a `trip` and its steps are `stops`: saved chats use those names, so they stay.
- **The limit.** Before each step, Wayfold works out how much Claude can write for the money left, and never asks for more. At the limit the job pauses until you raise it or end the job. Reading web pages can take it a few cents over.
- **When something goes wrong.** A busy Claude is tried again by itself. Anything else pauses the job and asks. Nothing is paid for twice without you saying so.
- **When it's finished.** The result comes first, then the work behind it. Redo any step with a note: it and the last step run again, and the version before folds away in the chat.
- **What the server knows.** Unlike synced chats, a job has to be readable on the server while it runs. Vercel stores it encrypted, but Wayfold's server can open it. It is deleted as soon as one of your devices has saved the result, or 14 days after the job ends. Keep confidential things out.

Bigger jobs need no setup on Vercel and fit in its free plan. On your own computer they are kept in a local database, which a new build may clear.

## Syncing your devices

Open Sync in the menu and turn it on. You get a code: enter it once on each other device. Chats, kept questions, notes, photos, files and what your apps have saved then stay the same everywhere. The daily spending limit stays separate on each device.

- **Private.** Everything is encrypted in the browser with a key made from the code (`src/lib/locker.ts`), and the code is never sent. The server keeps records it can't read. Lose every device and the code, and nobody can open them.
- **Nothing gets overwritten.** Each device adds its changes to the shared copy, and saves only if nobody else saved in between; otherwise it takes theirs in and tries again. Messages from both sides are kept. The latest rename wins. A delete reaches every device, unless you went on with that chat somewhere after deleting it.
- **When.** After about 15 quiet seconds, when you leave the app, and when you come back to it. A photo is fetched on another device when you open its chat.
- **Within the free plan.** Vercel's free plan allows 2,000 saves a month to Blob and then locks the store for 30 days. Wayfold batches changes, counts its saves, and stops at 1,800. Chats stay on the device either way.

`src/lib/sync.ts` is the engine, `src/app/api/sync` and `src/lib/cupboard.ts` the server side.

## What's where

- `src/lib/crew.ts`: the seven kinds of help, their prompts, models and prices
- `src/app/api/chat/route.ts`: streams a reply from Claude through AI Gateway and reports its cost
- `src/app/api/check/route.ts`: checks one kept question for changes
- `src/lib/files.ts`, `docx.ts`: reading, storing and sending what you attach (tested)
- `src/lib/you.ts`: your notes about yourself, sent with every message
- `src/lib/meter.ts`: adds up what a reply costs as it is written
- `src/lib/claude-server.ts`: how the server reaches Claude (shared by chat and checks)
- `src/components/KeptView.tsx`: the Kept list
- `src/components/AppsView.tsx`, `src/lib/apps.ts`: Your apps: every app you've made, and one by itself. It saves to the same place as in its chat (tested)
- `src/lib/word.ts`: an answer as a Word document, written on your device. Source numbers become footnotes (tested)
- `src/workflows/trip.ts`, `src/lib/trips.ts`, `src/lib/trip-server.ts`, `src/app/api/trips`: bigger jobs. `TripCard` and `useTrips` in `src/components` show them
- `src/lib/vault.ts`: saving chats, syncing open windows, backups
- `src/lib/merge.ts`: how two copies of a chat become one (tested)
- `src/components/Wayfold.tsx`: the app's state and layout. Its parts sit beside it: `Pane` (one screen), `Home` (the front page), `Composer` (the message box), `Question`, `Reply`, `Work` (what was done for an answer), `Takes` (three takes and the verdict), `Bench` and `AppView` (an app, its code and its changes), `ChatList`, `Sheets`, `Figures` (the symbols), `Guard` (keeps one broken screen from taking the rest with it)
- `src/lib/builder.ts`, `build-*.ts`: how Build makes an app: its tools, the files, and trying the app out (tested)
- `src/lib/work.ts`, `work-log.ts`: what a reply really did, step by step (tested)
- `src/lib/guess.ts`: who your words point to while you type. A word list on your device: nothing is sent, and it says so when it isn't sure (tested)
- `src/lib/front.ts`, `aside.ts`: what news the front page shows, and what you set aside (tested)
- `src/lib/ideas.ts`: the things to ask on the front page, and what to ask next under an answer (tested)
- `src/lib/glyphs.ts`: the symbol of each kind of help
- `src/app/globals.css`: colors for day and night, and what everything shares. `box`, `home`, `chat`, `bench` and `more` beside it style their own parts
- `src/lib/lists.ts`, `skills.ts`, `spend.ts`, `route.ts`: chat search and copies, skill search, the daily limit, page addresses (tested)
- `src/app/api/credits/route.ts`: what's left in your Vercel AI Gateway credit
- `src/proxy.ts`, `src/app/api/login`, `src/lib/auth.ts`, `src/lib/throttle.ts`: the passcode lock

## Where chats live

Chats and kept questions are stored in the browser, in IndexedDB (`src/lib/vault.ts`), one record each. Every save merges with the stored copy (`src/lib/merge.ts`), so two open windows add to each other's work instead of erasing it. If the browser can't save, the app says so and tries again on the next change. Deleting can be undone for a few seconds.

"Back up" in the menu saves everything as one readable JSON file, and "Restore" adds back whatever is missing.

Older versions kept chats in localStorage. They are moved over on first open, and the old copy is left in place as a safety net.
