# Wayfold

A multiverse chat app: a crew of seven Claude-powered agents, a Portal button that forks a chat into a new dimension (or asks three agents at once, or rerolls an answer), and a daily tank of portal fluid that measures spend.

## Run it

```
npm install
WAYFOLD_PASSCODE=pick-one AI_GATEWAY_API_KEY=... npm run dev
```

On Vercel no key is needed: the app authenticates to Vercel AI Gateway with the deployment's OIDC token.

## Settings

| Variable | What it does |
|---|---|
| `WAYFOLD_PASSCODE` | The passcode that unlocks the app (required) |
| `NEXT_PUBLIC_WAYFOLD_TANK_USD` | Dollars of model spend that make a full tank of portal fluid per day (default 5) |
| `AI_GATEWAY_API_KEY` | Optional; only needed outside Vercel. Claude models need AI Gateway credit (the free tier excludes them) |
| `WAYFOLD_SKILLS_KEY` | Decrypts your bundled skills (sensitive). Without it the Skills picker is empty |
| `ANTHROPIC_API_KEY` | Optional; when set, Wayfold calls the Anthropic API directly with your own key and skips the gateway |

## Skills

Your own uploaded Claude skills ride along, encrypted, in `src/lib/skills-pack.ts`. To refresh them after you add or edit skills:

```bash
WAYFOLD_SKILLS_KEY=<the key> npm run sync-skills -- ~/.claude/plugins/synced/<id>
```

Pick one with the Skills button or by typing `/` in the message box. It stays on for that chat until you turn it off.

## Kept questions

Tap Keep under a Research answer to follow that question. In Kept (the sidebar), "Check for changes" searches the web again and shows only what is new since the last check, with sources. Nothing runs on its own: each check happens when you tap, and costs portal fluid. A check that fails or can't tell says so; it never reports "nothing new". Kept questions live in the browser, like chats.

## What's where

- `src/lib/crew.ts`: the seven agents, their prompts, models and prices
- `src/app/api/chat/route.ts`: streams a reply from Claude through AI Gateway and reports its cost
- `src/app/api/check/route.ts`: checks one kept question for changes
- `src/lib/claude-server.ts`: how the server reaches Claude (shared by chat and checks)
- `src/components/KeptView.tsx`: the Kept list
- `src/lib/vault.ts`: saving chats, syncing open windows, backups
- `src/lib/merge.ts`: how two copies of a chat become one (tested)
- `src/components/Wayfold.tsx`: the whole app UI (sidebar, chat, Portal, fluid meter)
- `src/proxy.ts`, `src/app/api/login`: the passcode lock

## Where chats live

Chats and kept questions are stored in the browser, in IndexedDB (`src/lib/vault.ts`), one record each. Every save merges with the stored copy (`src/lib/merge.ts`), so two open windows add to each other's work instead of erasing it. If the browser can't save, the app says so and tries again on the next change. Deleting can be undone for a few seconds.

"Back up chats" in the sidebar saves everything as one readable JSON file, and "Restore" adds back whatever is missing. Until sync exists, that is also how to move chats to another device.

Older versions kept chats in localStorage. They are moved over on first open, and the old copy is left in place as a safety net.
