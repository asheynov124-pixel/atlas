# Self-improving agent

A small agent that does a task, checks its own work, writes down what went wrong, and
changes its own instructions, but only when tests prove the change helps. Built from
the architecture in [most-capable-agent-system-prompt](https://github.com/fainir/most-capable-agent-system-prompt):
task graph, verification, file-based memory, evals, governance, self-improvement loop.

Python 3.10+, standard library only.

```
python -m agent demo      # fail -> learn -> pass, in a throwaway copy of the repo
python -m unittest discover -s tests
```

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

Add `--brain claude` (needs `ANTHROPIC_API_KEY`, optional `AGENT_MODEL`) to use the live model.

## Honest limits

- **The offline brain is a test double, not intelligence.** Its proposals come from a fixed candidate list so the loop and gates can be tested without an API key. The Claude brain writes proposals itself. **It has not been run against the live API here** (no key in the build sandbox); its request/response handling is unit-tested with a mocked transport only.
- **The domain is deliberately tiny** (phone, date, money, slug). The loop is domain-agnostic; verifiers, evals, and the `Brain` are the parts to swap for real work.
- **Verification is not truth.** Property checks cannot tell US `03/04/2024` from 4 March. Only gold-answer evals catch that, which is why both exist.
- **Gates need good evals.** A weak held-out set means weak protection. Grow it from real failures in `FAILURE.md`.

## Layout

`agent/` code · `policy/` system prompt + learned skills + history · `evals/cases.json` gold cases ·
`examples/goal.txt` · `tests/` · `AGENTS.md` operating rules.
