# Operating rules

Any agent (or human) can continue this work from the folder alone.

1. **Done means verified.** A task is `done` only when `agent/verify.py` produced evidence. No verifier, no done.
2. **One change per improvement.** The loop proposes a single skill, evaluates it, and accepts or rejects it.
3. **Two splits.** The proposer sees train failures only. Held-out cases gate acceptance and are never shown to it.
4. **No regressions.** Any previously passing case (train or held-out) that fails vetoes the change.
5. **Bounded autonomy.** The improver writes only `policy/skills/*.md` (names validated, 1200-char cap). `policy/system.md`, verifiers, and evals are human-owned.
6. **Everything is a file.** `runs/ledger.jsonl` (append-only events), `knowledge.md` (lessons), `FAILURE.md` (failures and rejections), `queues.json` (now / next / blocked / improve / recurring).
7. **Reversible.** Every commit snapshots to `policy/history/`. `python -m agent rollback` undoes the last one.
8. **Stop and say why.** Token budget exhausted -> task `blocked`, queued, reported. Never silently skipped.
