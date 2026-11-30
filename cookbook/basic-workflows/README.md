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
- `test_workflows.py` — offline tests with a fake model, no key needed

## Run

```bash
pip install -r requirements.txt
export ANTHROPIC_API_KEY=...        # or `ant auth login`
python examples.py chain            # or parallel, route, or nothing for all three
python legal_examples.py route
python -m unittest -v               # offline
```

`WORKFLOW_MODEL` and `WORKFLOW_EFFORT` override the defaults (`claude-opus-5-5`, `medium`).

## Changes from the cookbook

1. **Importing no longer needs a key.** The cookbook built a client at import time, so a missing key crashed on `import util`.
2. **Model and effort.** Claude Opus 5.5, with effort set explicitly; the router's classify step runs at `low` because picking a label is easy.
3. **Refusal fallback.** Requests opt into the server-side fallback (`fallbacks="default"`), and a reply that still ends in `refusal` or `max_tokens` raises instead of returning a partial string to the next step.
4. **The router can't crash on a stray label.** If the classifier names a team that doesn't exist, `route` uses `default` (or raises a clear `ValueError`) instead of a bare `KeyError`.
