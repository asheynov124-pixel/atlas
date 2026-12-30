# Shelf

Track the PS5 games you own, how far you are in each one, and Remote Play sessions when you connect from somewhere else.

This folder is a separate app. It lives in the Atlas repository so the source is kept with the other projects.

## What it does

- **Library.** Add PS5 games, or PS4 games you play on a PS5. Record status, story percent, hours, trophies, and notes.
- **Progress.** See what you are playing, log a session, and keep a history of time spent.
- **Connect.** Save the console name and whether Remote Play and rest-mode wake are set up. Start a remote session, then open Sony’s PS Remote Play app for phone, tablet, PC, or Mac.

The shelf does not stream the console. Remote Play is Sony’s app. This tool keeps the checklist, the game you meant to play, and the session log.

Play data stays with the signed-in viewer. There is no PlayStation Network login: trophy counts are entered by hand.

## Run

```
cd ps5-shelf
npm install
npm test
npm run dev
```

Open http://localhost:3000. Local runs keep data in `.pglite/`. A published copy uses its own Postgres database.

## Checks

```
npm test
npm run typecheck
npm run build
```
