# Wayfold

Your own AI crew. Seven Claude-powered agents, each with a job. Say what you need and the right one answers, or pick one yourself. The Portal under any answer tries another angle, asks someone else, gets three takes at once, or starts a new road: a copy of the chat that goes its own way.

## The front page

The crew is one folded strip. As you type, your words tip it: a lean widens one fold, two likely people share it, and when it's sure that fold opens and a line runs from the words that decided it to the person who will answer. When it isn't sure, Send leaves the choice to Auto, as before. "Someone else" is always one tap away.

Above the strip is at most three things: a trip that needs you, a kept answer that changed, a trip that came back, or a recent chat. The first one says why it's first, and "Set aside" clears it, with Undo. It comes back only if something new happens there.

If Back closes a screen with words still in its box, Undo brings the screen and the words back. If one screen breaks, the others carry on.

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
| `NEXT_PUBLIC_WAYFOLD_TANK_USD` | The daily limit in dollars that a new device starts with (default 5). Tap the dollar amount in the app to change it |
| `AI_GATEWAY_API_KEY` | Optional; only needed outside Vercel. Claude models need AI Gateway credit (the free tier excludes them) |
| `WAYFOLD_SKILLS_KEY` | Decrypts your bundled skills (sensitive). Without it the Skills picker is empty |
| `WAYFOLD_NAME` | Optional; what the crew calls you on a new device. You can change it in the app under About you |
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

Ask Chassis for a small web app and it runs right there: beside the chat on a wide screen, in it on a phone, or full screen. Each change is a new version, and versions share what the app has saved. If the app hits an error, one button sends it to Chassis to fix. Save gives you the app as a single HTML file.

Apps run in a locked frame (`src/lib/apps.ts`): no internet, no other sites, and no way to read Wayfold or your chats.

## Screens side by side

On a tablet or computer, the button at the top right adds a screen: two on an iPad, up to three on a wide window. Each has its own chat, message box and reply, so two can answer at once. A chat's menu can also open it on another screen. The page address holds all of them, so Back and reload work. `Wayfold.tsx` is the frame and `Pane.tsx` is one screen.

## Three takes and a verdict

After Dr. Voss, Quill and Milo answer, a fourth request weighs them and makes one call. It's shown first, with the takes folded underneath. Choose it before typing and it waits for your next question.

## Kept questions

Tap Keep under a Research answer to follow that question. In Kept, "Check for changes" searches the web again and shows only what is new since the last check, with sources. Nothing runs on its own: each check happens when you tap, and costs about as much as a Research question. A check that fails or can't tell says so; it never reports "nothing new". Kept questions live in the browser, like chats.

## Trips

For a bigger job, tap "Send the crew on a trip" on the home page and say what you want done. Claude plans up to six stops, each one crew member's part of the job. You can change, move, add or remove stops, and set the most the trip can spend. Then they work through it on the server, whether or not Wayfold is open.

- **How it runs.** `src/workflows/trip.ts` is a [Vercel Workflow](https://vercel.com/docs/workflows): one step per stop, each handing its work to the next. A stop that needs longer than a server call allows carries on in another. `src/lib/trip-server.ts` does the work with Claude, and `src/lib/trips.ts` holds the rules both sides share.
- **The limit.** Before each stop, Wayfold works out how much Claude can write for the money left, and never asks for more. At the limit the trip pauses until you raise it or end it. Reading web pages can take it a few cents over.
- **When something goes wrong.** A busy Claude is tried again by itself. Anything else pauses the trip and asks. Nothing is paid for twice without you saying so.
- **Coming back.** The result comes first, then each stop's work. Redo any stop with a note: it and the last stop run again, and the version before folds away in the chat.
- **What the server knows.** Unlike synced chats, a trip has to be readable on the server while it runs. Vercel stores it encrypted, but Wayfold's server can open it. It is deleted as soon as one of your devices has saved the result, or 14 days after the trip ends. Keep confidential things out.

Trips need no setup on Vercel and fit in its free plan. On your own computer they are kept in a local database, which a new build may clear.

## Syncing your devices

Open Sync in Chats and turn it on. You get a code: enter it once on each other device. Chats, kept questions, notes, photos, files and what your apps have saved then stay the same everywhere. The daily spending limit stays separate on each device.

- **Private.** Everything is encrypted in the browser with a key made from the code (`src/lib/locker.ts`), and the code is never sent. The server keeps records it can't read. Lose every device and the code, and nobody can open them.
- **Nothing gets overwritten.** Each device adds its changes to the shared copy, and saves only if nobody else saved in between; otherwise it takes theirs in and tries again. Messages from both sides are kept. The latest rename wins. A delete reaches every device, unless you went on with that chat somewhere after deleting it.
- **When.** After about 15 quiet seconds, when you leave the app, and when you come back to it. A photo is fetched on another device when you open its chat.
- **Within the free plan.** Vercel's free plan allows 2,000 saves a month to Blob and then locks the store for 30 days. Wayfold batches changes, counts its saves, and stops at 1,800. Chats stay on the device either way.

`src/lib/sync.ts` is the engine, `src/app/api/sync` and `src/lib/cupboard.ts` the server side.

## What's where

- `src/lib/crew.ts`: the seven agents, their prompts, models and prices
- `src/app/api/chat/route.ts`: streams a reply from Claude through AI Gateway and reports its cost
- `src/app/api/check/route.ts`: checks one kept question for changes
- `src/lib/files.ts`, `docx.ts`: reading, storing and sending what you attach (tested)
- `src/lib/you.ts`: your notes about yourself, sent with every message
- `src/lib/meter.ts`: adds up what a reply costs as it is written
- `src/lib/claude-server.ts`: how the server reaches Claude (shared by chat and checks)
- `src/components/KeptView.tsx`: the Kept list
- `src/workflows/trip.ts`, `src/lib/trips.ts`, `src/lib/trip-server.ts`, `src/app/api/trips`: trips. `TripCard`, `Leaves` and `useTrips` in `src/components` show them
- `src/lib/vault.ts`: saving chats, syncing open windows, backups
- `src/lib/merge.ts`: how two copies of a chat become one (tested)
- `src/components/Wayfold.tsx`: the app's state and layout. Its parts sit beside it: `Pane` (one screen), `Home` (the front page), `Turn` (a question and its answer), `ChatList`, `Reply`, `Sheets`, `Figures` (the crew's symbols), `Guard` (keeps one broken screen from taking the rest with it)
- `src/lib/guess.ts`: who your words point to while you type. A word list on your device: nothing is sent, and it says so when it isn't sure (tested)
- `src/lib/front.ts`, `aside.ts`: which stories the front page shows, why, and which you set aside (tested)
- `src/lib/line.ts`, `home-line.ts`, `glyphs.ts`: the line and the symbols it runs through
- `src/app/globals.css`: colors for day and night, and all the styling
- `src/lib/lists.ts`, `skills.ts`, `spend.ts`, `route.ts`: chat search and roads, skill search, the daily limit, page addresses (tested)
- `src/app/api/credits/route.ts`: what's left in your Vercel AI Gateway credit
- `src/proxy.ts`, `src/app/api/login`, `src/lib/auth.ts`, `src/lib/throttle.ts`: the passcode lock

## Where chats live

Chats and kept questions are stored in the browser, in IndexedDB (`src/lib/vault.ts`), one record each. Every save merges with the stored copy (`src/lib/merge.ts`), so two open windows add to each other's work instead of erasing it. If the browser can't save, the app says so and tries again on the next change. Deleting can be undone for a few seconds.

"Back up" in Chats saves everything as one readable JSON file, and "Restore" adds back whatever is missing.

Older versions kept chats in localStorage. They are moved over on first open, and the old copy is left in place as a safety net.
