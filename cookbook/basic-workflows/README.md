# Basic multi-LLM workflows

A runnable copy of the Claude Cookbook's
[Basic workflows](https://platform.claude.com/cookbook/patterns-agents-basic-workflows) notebook,
plus a litigation version of each example.

| Pattern | Shape | Use it when |
|---|---|---|
| `chain` | A → B → C | One task breaks into fixed steps, and each step is easier to check than the whole |
| `parallel` | same prompt × N inputs, at once | The inputs don't depend on each other |
| `route` | classify, then hand off to one specialist prompt | Inputs fall into kinds that need different handling |

Each one spends extra calls (money and time) to get a better answer than one big prompt would.

## Files

- `util.py` — `llm_call` (one Claude request) and `extract_xml`
- `workflows.py` — `chain`, `parallel`, `route`
- `examples.py` — the cookbook's three examples (Q3 metrics table, stakeholder analysis, support tickets)
- `legal_examples.py` — the same patterns on a deadline letter, a draft argument, and client intake email
- `deadline_checker.py` — the Deadline Checker: NJ court-rule deadlines counted in code, and a letter reader where the model only extracts (see below)
- `nj_court_calendar.json` — the NJ Judiciary's legal holidays and recess days, Jan 2026 to June 2027, with the source orders
- `test_workflows.py`, `test_deadline_checker.py` — offline tests with a fake model, no key needed

## Run

```bash
pip install -r requirements.txt
export ANTHROPIC_API_KEY=...        # or `ant auth login`
python examples.py chain            # or parallel, route, or nothing for all three
python legal_examples.py route
python -m unittest -v               # offline
```

`WORKFLOW_MODEL` and `WORKFLOW_EFFORT` override the defaults (`claude-opus-5-5`, `medium`).

## Deadline Checker

```bash
python deadline_checker.py rules                          # the rules it knows, with citations
python deadline_checker.py rule rogs 2026-12-07 --mail    # interrogatories served by mail on Dec 7
python deadline_checker.py letter letter.txt              # read a letter (needs a key)
```

The model never counts days. It lists each obligation with the exact words and the start date; code then
checks those words and that date actually appear in the letter, and counts:

- **R. 1:3-1.** The start day isn't counted. A last day on a Saturday, Sunday or legal holiday runs to the next open day. Periods under 7 days skip weekends and holidays entirely (so a 4-day reply before a Friday return date is due Monday).
- **R. 1:3-3.** Ordinary mail adds **5** days (it was 3 until April 1, 2022), and only to periods that run from service.
- **Counting back from a return date,** a closed last day moves *earlier*. The rule text only addresses forward counts, so this is the reading that can't make you late.
- **Holidays** come from the Supreme Court's annual orders. Recess days (Dec 28-31, 2026) are flagged rather than assumed closed, because the order doesn't say they count.
- **Deadlines set by counsel** in a letter aren't rules or orders, so the checker calendars the last business day *before* a weekend or holiday and flags it.

It also flags a start date that falls on a closed day (a "conference held November 3, 2026" was held on Election Day) and anything outside the holiday list's years.

The rule ids and counts match `litigation-suite/src/discovery.ts` (PR 19); given the same holiday list, both give the same dates on every worked example.

## Changes from the cookbook

1. **Importing no longer needs a key.** The cookbook built a client at import time, so a missing key crashed on `import util`.
2. **Model and effort.** Claude Opus 5.5, with effort set explicitly; the router's classify step runs at `low` because picking a label is easy.
3. **Refusal fallback.** Requests opt into the server-side fallback (`fallbacks="default"`), and a reply that still ends in `refusal` or `max_tokens` raises instead of returning a partial string to the next step.
4. **The router can't crash on a stray label.** If the classifier names a team that doesn't exist, `route` uses `default` (or raises a clear `ValueError`) instead of a bare `KeyError`.
