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
| learn from mistakes | Claude tests itself on 25 practice cases, writes a new rule for what it gets wrong, keeps a rule only if it clearly fixes something and no practice case clearly gets worse (the cases that decide are run up to five times, which makes luck unlikely, not impossible), then opens a pull request with what it learned. Read the rule: merge to keep it, close to discard. | about $0.50 to $3 per run (estimate) |

Every Claude run ends with a line like `Claude (claude-opus-5-5): 27 calls, ... = $0.14`: that is the measured
token count times list price. The **spending cap** (default $2) stops the run from starting new Claude calls once that much is spent (the last call can go over it by its own cost).

Prices (Claude API list prices per million tokens, input / output): Opus 5.5 $4 / $20 (default),
Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50. Picking Haiku makes runs roughly 40x cheaper; it may make more mistakes.
The estimates above assume a few hundred tokens per item and have not been measured against the live API yet.

## The loop

```
goal --> task graph --> worker (pull) --> brain.solve --> verify (evidence)
                                                |              |
                                          ledger.jsonl    failures -> FAILURE.md, queues.improve (to-do list for a person)

train cases missed at least twice --> brain.propose(ONE skill) --> eval (train + held-out)
                                                                 |
        gate: fixes >=1 train case, no break seen in train OR held-out,
              fixes >=1 case its own text does not quote; deciding cases get 3 to 5 tries
                        |
              accept -> policy/skills/<name>.md, knowledge.md, snapshot (rollback-able)
              reject -> FAILURE.md; the next proposal is told why
```

Demo output (offline brain): 3/9 verified -> 7 gated iterations (5 accepted, 1 rejected as a no-op,
1 rejected as an overfit memorizer caught by the held-out split) -> 9/9 verified.

## Commands

| command | what it does |
|---|---|
| `run GOAL` | decompose a goal file (`type: input` per line), execute, verify, write `runs/<id>/report.md` |
| `eval` | pass rates on train and held-out, with every failing case |
| `improve [--dry-run] [--max-iterations N]` | run the gated loop on the real policy |
| `status [--clear-improve]` | policy version, the five queues, recent events; the option then empties the improve list (`FAILURE.md` keeps the record) |
| `rollback` | restore the previous policy version, with any edits you made to it; the replaced skills are kept in `policy/history/` |
| `demo` | the full closed loop in a temp workspace |

| `clean "type: value; ..."` | clean items typed on one line |

If the spending cap or an error stops `run` or `clean`, the answers so far are already printed, and the items left are listed as blocked.

An item stays in the improve queue until a later `run` or `clean` verifies it. To drop items that never will, such as a typing mistake, use `status --clear-improve`.

Add `--brain claude` (needs `ANTHROPIC_API_KEY` and `pip install anthropic`) to use the live model; `--model` picks it (default `claude-opus-5-5`), `--max-dollars` caps spend (default 2). A model missing from the price list in `agent/brain.py` is refused, because its spend could not be capped.

## Honest limits

- **The offline brain is a test double, not intelligence.** Its proposals come from a fixed candidate list so the loop and gates can be tested without an API key. The Claude brain writes proposals itself. **It has not been run against the live API here** (no key in the build sandbox); its request handling (model, effort, refusal fallback, spending cap) is unit-tested with a fake client only.
- **The domain is deliberately tiny** (phone, date, money, slug). The loop is domain-agnostic; verifiers, evals, and the `Brain` are the parts to swap for real work.
- **Verification is not truth.** Property checks cannot tell US `03/04/2024` from 4 March. Only gold-answer evals catch that, which is why both exist.
- **A live model is not consistent.** One slip in five tries neither blocks a rule nor counts as a break. A rule counts as a fix only if it is right on at least three more tries than before, and as a break if it is right on at least two fewer. So a case that Claude gets right about half the time can still be judged wrongly, and a case that is right on its first try is not always tried again.
- **Gates need good evals.** A weak held-out set means weak protection. Grow it from real failures in `FAILURE.md`. The gate turns away a rule that only quotes practice answers, but it compares text, not meaning: read each new rule before you merge it. "held-out unchanged" next to a rule means only the practice cases show that it helps.

## Layout

`agent/` code · `policy/` system prompt + learned skills + history · `evals/cases.json` gold cases ·
`examples/goal.txt` · `tests/` · `AGENTS.md` operating rules.
