# Self-improving agent

A small agent that does a task, checks its own work, writes down what went wrong, and
changes its own instructions, but only when tests prove the change helps. Built from
the architecture in [most-capable-agent-system-prompt](https://github.com/fainir/most-capable-agent-system-prompt):
task graph, verification, file-based memory, evals, governance, self-improvement loop.

Python 3.10+. The offline brain needs only the standard library; the Claude brain uses the official `anthropic` package.

```
python -m agent demo      # fail -> learn -> pass, in a throwaway copy of the repo
python -m unittest discover -s tests
```

## How to use it (no coding)

Everything runs on GitHub from your phone or computer. Nothing to install.

**One-time setup (2 minutes):** in this repository open **Settings -> Secrets and variables -> Actions -> New repository secret**.
Name it `ANTHROPIC_API_KEY` and paste a key from [platform.claude.com](https://platform.claude.com) (Settings -> API keys).
The key stays inside GitHub; the agent never prints it. The free demo works without it.

**To run:** open the **Actions** tab -> **Self-improving agent** -> **Run workflow**, pick a job, tap the green button.
When it finishes (about a minute), tap the run and read its **Summary**.

| job | what happens | cost |
|---|---|---|
| demo (free, no Claude) | the full fail -> learn -> pass loop with the built-in practice brain | free |
| clean my list | type items like `phone: (973) 555-0142; date: March 4, 2024; money: (45.00)`; each comes back cleaned and checked | about 1 cent per item (estimate) |
| learn from mistakes | Claude tests itself on 25 practice cases, writes a new rule for what it gets wrong, keeps a rule only if it fixes something and breaks nothing, then opens a pull request with what it learned. Merge to keep it, close to discard. | about $0.50 to $3 per run (estimate) |

Every Claude run ends with a line like `Claude (claude-opus-5-5): 27 calls, ... = $0.14`: that is the measured
token count times list price. The **spending cap** (default $2) stops the run from starting new Claude calls once that much is spent (the last call can tip it over by a cent or so).

Prices (Claude API list prices per million tokens, input / output): Opus 5.5 $4 / $20 (default),
Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50. Picking Haiku makes runs roughly 40x cheaper; it may make more mistakes.
The estimates above assume a few hundred tokens per item and have not been measured against the live API yet.

## The loop

```
goal --> task graph --> worker (pull) --> brain.solve --> verify (evidence)
                                                |              |
                                          ledger.jsonl    failures -> FAILURE.md, queues.improve
                                                                 |
              eval (train + held-out) <-- brain.propose(ONE skill) <--+
                        |
        gate: fixes >=1 train case, breaks nothing in train OR held-out
                        |
              accept -> policy/skills/<name>.md, knowledge.md, snapshot (rollback-able)
              reject -> FAILURE.md, never retried
```

Demo output (offline brain): 3/9 verified -> 7 gated iterations (5 accepted, 1 rejected as a no-op,
1 rejected as an overfit memorizer caught by the held-out split) -> 9/9 verified.

## Commands

| command | what it does |
|---|---|
| `run GOAL` | decompose a goal file (`type: input` per line), execute, verify, write `runs/<id>/report.md` |
| `eval` | pass rates on train and held-out, with every failing case |
| `improve [--dry-run] [--max-iterations N]` | run the gated loop on the real policy |
| `status` | policy version, the five queues, recent events |
| `rollback` | restore the previous policy version |
| `demo` | the full closed loop in a temp workspace |

| `clean "type: value; ..."` | clean items typed on one line |

Add `--brain claude` (needs `ANTHROPIC_API_KEY` and `pip install anthropic`) to use the live model; `--model` picks it (default `claude-opus-5-5`), `--max-dollars` caps spend (default 2).

## Honest limits

- **The offline brain is a test double, not intelligence.** Its proposals come from a fixed candidate list so the loop and gates can be tested without an API key. The Claude brain writes proposals itself. **It has not been run against the live API here** (no key in the build sandbox); its request handling (model, effort, refusal fallback, spending cap) is unit-tested with a fake client only.
- **The domain is deliberately tiny** (phone, date, money, slug). The loop is domain-agnostic; verifiers, evals, and the `Brain` are the parts to swap for real work.
- **Verification is not truth.** Property checks cannot tell US `03/04/2024` from 4 March. Only gold-answer evals catch that, which is why both exist.
- **Gates need good evals.** A weak held-out set means weak protection. Grow it from real failures in `FAILURE.md`.

## Layout

`agent/` code · `policy/` system prompt + learned skills + history · `evals/cases.json` gold cases ·
`examples/goal.txt` · `tests/` · `AGENTS.md` operating rules.
