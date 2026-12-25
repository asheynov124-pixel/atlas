# Operating rules

Any agent (or human) can continue this work from the folder alone.

1. **Done means verified.** A task is `done` only when `agent/verify.py` produced evidence. No verifier, no done.
2. **One change per improvement.** The loop proposes a single skill, evaluates it, and accepts or rejects it.
3. **Two splits.** The proposer sees train failures only. Held-out cases gate acceptance and are never shown to it.
4. **No regressions.** A previously passing case (train or held-out) that the change breaks vetoes it. Cases that decide get three tries, or five if three settle nothing. A case is failing once it is missed twice. A fix needs at most one miss and at least three more right tries than the old policy; a break is at least two fewer. Cases of the task types a skill fixes are re-run before it is accepted; other types get one try unless they miss it.
5. **Bounded autonomy.** The improver writes only `policy/skills/*.md` (names validated, 1200-char cap). `policy/system.md`, verifiers, and evals are human-owned.
6. **Everything is a file.** `runs/ledger.jsonl` (append-only events), `knowledge.md` (lessons), `FAILURE.md` (failures and rejections), `queues.json` (now / next / blocked / improve / recurring).
7. **Reversible.** Every commit snapshots the skills on disk, hand edits included, to `policy/history/`. `python -m agent rollback` undoes the last one and keeps a copy of what it replaced.
8. **Stop and say why.** Token budget or spending cap exhausted, or an error -> every task left is `blocked`, queued, reported. Never silently skipped.
