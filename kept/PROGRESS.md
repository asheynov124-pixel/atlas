# PROGRESS.md — Kept build

Read this first at the start of every session, then BUILD.md and DECISIONS.md.
To resume in a new Claude Code session, say: **"Continue the Kept build. Read PROGRESS.md, BUILD.md and DECISIONS.md first."**

## Where we are (2026-12-08)

**Phase: BUILD.md §3 steps 1–4 (scaffold → keys → bare deploy → live capability check). No feature code until the live-check table is complete.**

Done:
- Scaffold in `kept/` (inside the `atlas` GitHub repo, branch `claude/amazing-davinci-bjgysc`): Next.js 16 + Tailwind 4 + TypeScript, pinned versions, PWA manifest and "K" icons, design tokens (§12 fallback palette).
- Database schema written: `supabase/migrations/0001_init.sql` (all §6 tables + helpers, RLS on every table). **Not yet applied** — waiting for the Supabase project.
- Bare-deploy code: placeholder Home, Sign-in, one-time Setup page, both webhook routes (store-and-acknowledge, signature/IP/secret checks, idempotency), keys-check and live-check endpoints + scripts.
- 21 tests pass (`npm test`); `npm run build` passes.

Waiting on Adi:
1. Approval to create the free Supabase project "kept" and the Vercel project "kept" in his accounts.
2. Step 0 section A (two firm questions) — his call, before building further.
3. Step 0 section B keys pasted into Vercel (never into chat): Anthropic, Exa, CourtListener, Resend, plus his alert email.
4. Later: register the CourtListener webhook in his CourtListener profile; create his password on the iPhone Setup page.

Next steps for Claude Code:
1. Create Supabase project → apply migration → get URL + anon key; Adi copies the service-role key into Vercel.
2. Create Vercel project (Git-connected, root `kept/`), set generated values (CRON_SECRET, ENCRYPTION_KEY, SETUP_CODE, COURTLISTENER_WEBHOOK_PATH_SECRET, COURTLISTENER_ALLOWED_IPS), deploy production, set WEBHOOK_BASE_URL, turn off Vercel Authentication for production so webhooks can reach it.
3. `npm run keys-check` → table to Adi. 4. `npm run live-check` (+ CourtListener steps) → PASS/FALLBACK table to Adi.
5. Then build all features (§7–§11), tests (§15), docs, screenshots, done-when walkthrough.

## Done when (BUILD.md §16)

- [ ] 1. Keys check PASS for Supabase, Anthropic, Exa, CourtListener, Resend.
  - Endpoint `/api/admin/keys-check` + `npm run keys-check` written; not run yet (no keys).
- [ ] 2. Bare production deploy live; `WEBHOOK_BASE_URL` set; live capability check table delivered (PASS or fallback for each item).
  - Code ready; waiting for Vercel/Supabase projects.
- [ ] 3. Installable from iPhone Safari; opens full-screen with the Kept icon; Adi signs in with email + password inside the home-screen app.
  - Manifest, icons, iOS meta tags, Setup and Sign-in screens built; first home-screen sign-in is recorded (`first_standalone_signin_at`).
- [ ] 4. General search: numbered sources; sentence-removal rule tested.
- [ ] 5. Litigator search: web + CourtListener; three citation-check tests pass; grey confidentiality line shown.
- [ ] 6. Private blocklist blocks a fictional name on the phone with no network call (verified); client-facts guard blocks a fictional fact pattern.
- [ ] 7. Every search creates a dormant Thread with its sources marked seen; the batch job checks due Threads and respects the 300-second limit.
- [ ] 8. Keep creates an Exa Monitor (and a CourtListener alert in Litigator); unkeep/mute/delete remove them; orphan sweep removes a planted orphan.
- [ ] 9. Webhooks: store-and-acknowledge under 300 ms; signature/IP/secret checks; idempotency; Exa backfill; unknown-Thread deliveries dropped.
  - Store-and-ack, signature, IP, secret path, idempotency and unknown-monitor drop are built and unit-tested. Exa backfill comes with the housekeeping job.
- [ ] 10. Test mode produces a TEST card end to end; Refresh now works on a real news Thread.
- [ ] 11. Materiality tests pass; low-confidence rule follows the 14-day lean.
- [ ] 12. Replay of 5 fictional sample questions produces baseline answers, dormant Threads and, where things changed, "since you asked" cards excluded from gates.
- [ ] 13. Strongest disagreement on kept Threads; Possible adverse authority section and Sources watched line on Litigator Threads; no all-clear wording anywhere.
- [ ] 14. Pacing: with a $0.01 budget, each degradation step triggers with its banner; kill switch pauses and restores; simulated Exa credit error shows the specific banner and one alert.
- [ ] 15. Crons run (manual trigger) and write heartbeat/health rows; alert email arrives and is deduplicated; Sunday summary arrives with a download link, no attachment.
- [ ] 16. Stats and Health pages show every metric and the four day-30 gates; Missed changes log works; Compare field works.
- [ ] 17. Memory page lists and deletes items; "Follow every search quietly" switch works; Download my data works.
- [ ] 18. Light and dark screenshots of every screen at 390px match Section 12.
- [ ] 19. All required tests pass; `npm run live-check` works.
- [ ] 20. RUNBOOK.md, ARCHITECTURE.md, DECISIONS.md, .env.example written in plain English.
  - DECISIONS.md and .env.example started.
- [ ] 21. Final message to Adi: the app link, how to install it, the five things to try first, the live capability results, and anything not done and why.
