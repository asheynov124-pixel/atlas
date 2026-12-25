from __future__ import annotations

import argparse
import math
import shutil
import sys
import tempfile
from pathlib import Path

from .brain import ClaudeBrain, SpendingCapReached, UnknownModel
from .evals import load_cases, run_eval
from .improve import improve
from .memory import Queues, Workspace
from .offline import OfflineBrain
from .policy import Policy
from .runtime import run_goal

# Exit codes: 0 all good, 1 crash (Python default), 2 bad arguments (argparse, or an unknown model),
# 3 spending cap reached, 4 finished but some items failed their check.
EXIT_BAD_ARGUMENT, EXIT_SPENDING_CAP, EXIT_SOME_FAILED = 2, 3, 4

SEED = Path(__file__).resolve().parent.parent


_BRAINS: dict = {}


def make_brain(kind: str, model: str | None = None, max_dollars: float | None = None):
    """One brain per process, so spend is counted across every step of a command."""
    if kind not in _BRAINS:
        _BRAINS[kind] = ClaudeBrain(model, max_dollars=max_dollars) if kind == "claude" else OfflineBrain()
    return _BRAINS[kind]


def spend_line() -> str | None:
    b = _BRAINS.get("claude")
    if not b:
        return None
    return (f"Claude ({b.model}): {b.calls} calls, {b.input_tokens:,} input + {b.output_tokens:,} output tokens "
            f"= ${b.dollars:.2f} (measured token counts x list price)"
            + (f"; {b.refusals} refused" if b.refusals else ""))


def cmd_run(a):
    ws = Workspace(a.root)
    goal = Path(a.goal).read_text() if a.goal != "-" else sys.stdin.read()

    def show(task, result):
        st, ans, ev = result
        print(f"{st:7} {task.id:4} -> {ans!r:24} {ev.detail}", flush=True)
    rep = run_goal(ws, make_brain(a.brain, a.model, a.max_dollars), Policy.load(ws.root), goal, show=show)
    print(f"verified {rep.verified}/{rep.total}  report: runs/{rep.run_id}/report.md")
    return 0 if rep.verified == rep.total else EXIT_SOME_FAILED


def cmd_eval(a):
    ws, pol = Workspace(a.root), Policy.load(a.root)
    cases, brain = load_cases(ws.evals_path), make_brain(a.brain, a.model, a.max_dollars)
    for split in ("train", "heldout"):
        r = run_eval(brain, pol, cases[split])
        print(f"{split:8} {r.line()}  (policy v{pol.version})")
        for f in r.failures:
            print(f"   FAIL {f.task.id} {f.task.type} {f.task.input!r} got {f.got!r} want {f.task.expected!r}")
    return 0


def cmd_improve(a):
    ws, pol = Workspace(a.root), Policy.load(a.root)
    res = improve(ws, make_brain(a.brain, a.model, a.max_dollars), pol, load_cases(ws.evals_path), a.max_iterations, a.dry_run)
    for i in res.iterations:
        print(f"{'ACCEPT' if i.accepted else 'reject':6} {i.name:26} train {i.train:6} held-out {i.heldout:5}  {i.reason}")
    print(f"stopped: {res.stopped}; policy v{res.policy.version}; train {res.train.line()}, held-out {res.heldout.line()}")
    return 0


def cmd_clean(a):
    """Clean items typed on one line: 'phone: (973) 555-0142; date: March 4, 2024'."""
    goal = "\n".join(part.strip() for part in a.items.replace(";", "\n").splitlines() if part.strip())
    ws = Workspace(a.root)

    def show(task, result):
        st, ans, ev = result
        label = {"done": "OK", "failed": "FAIL"}.get(st, "SKIP")
        print(f"{label:4} {rep_input(goal, task.id):40} -> {ans}" + ("" if st == "done" else f"  ({ev.detail})"), flush=True)
    rep = run_goal(ws, make_brain(a.brain, a.model, a.max_dollars), Policy.load(ws.root), goal, show=show)
    print(f"verified {rep.verified}/{rep.total}")
    return 0 if rep.verified == rep.total else EXIT_SOME_FAILED


def rep_input(goal: str, tid: str) -> str:
    lines = [l for l in goal.splitlines() if l.strip() and not l.lstrip().startswith("#")]
    return lines[int(tid[1:]) - 1].strip()


def cmd_status(a):
    ws, pol, queues = Workspace(a.root), Policy.load(a.root), Queues(Workspace(a.root))
    print(f"policy v{pol.version}, skills: {', '.join(pol.skills) or 'none'}")
    for name, items in queues.q.items():
        print(f"[{name}]" + ("" if items else " (empty)"))
        for it in items:
            print(f"   - {it}")
    runs = [e for e in ws.events() if e["event"] in ("run_finished", "eval")]
    if runs:
        print("last events:", *[str({k: v for k, v in e.items() if k != 'ts'}) for e in runs[-3:]], sep="\n   ")
    if a.clear_improve:
        ws.log("improve_queue_cleared", items=queues.q["improve"])
        print(f"cleared {len(queues.q['improve'])} item(s) from the improve list")
        queues.q["improve"] = []
        queues.save()
    return 0


def cmd_rollback(a):
    pol = Policy.rollback(Path(a.root))
    Workspace(a.root).log("policy_rollback", version=pol.version)
    print(f"rolled back to policy v{pol.version}: {', '.join(pol.skills) or 'no skills'}")
    print("the skills it replaced are kept in policy/history/ (newest undone-*.json)")
    return 0


def cmd_demo(a):
    """Closed loop in a throwaway copy: fail -> learn -> pass. The repo is left untouched."""
    tmp = Path(tempfile.mkdtemp(prefix="agent-demo-"))
    for d in ("policy", "evals", "examples"):
        shutil.copytree(SEED / d, tmp / d, ignore=shutil.ignore_patterns("history"))
    a.root = str(tmp)
    print(f"workspace: {tmp}\n\n== 1. run the goal with an empty policy ==")
    cmd_run(argparse.Namespace(root=a.root, brain=a.brain, model=a.model, max_dollars=a.max_dollars,
                               goal=str(tmp / "examples/goal.txt")))
    print("\n== 2. self-improve: one gated change at a time ==")
    cmd_improve(argparse.Namespace(root=a.root, brain=a.brain, model=a.model, max_dollars=a.max_dollars,
                                   max_iterations=12, dry_run=False))
    print("\n== 3. run the same goal again ==")
    rc = cmd_run(argparse.Namespace(root=a.root, brain=a.brain, model=a.model, max_dollars=a.max_dollars,
                                    goal=str(tmp / "examples/goal.txt")))
    print("\n== 4. what the agent wrote down ==\n--- knowledge.md ---")
    k, f = tmp / "knowledge.md", tmp / "FAILURE.md"
    print(k.read_text().strip() if k.exists() else "(no lessons recorded)")
    print("--- FAILURE.md (tail) ---")
    print("\n".join(f.read_text().strip().splitlines()[-4:]) if f.exists() else "(no failures recorded)")
    return rc


def dollars(text: str) -> float:
    value = float(text)
    if not 0 <= value < math.inf:  # nan and inf would mean no cap at all
        raise argparse.ArgumentTypeError(f"must be a number of dollars, 0 or more, not {text!r}")
    return value


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="agent", description="A small self-improving agent")
    p.add_argument("--root", default=str(SEED))
    p.add_argument("--brain", choices=("offline", "claude"), default="offline")
    p.add_argument("--model", default=None, help="Claude model id (default claude-opus-5-5)")
    p.add_argument("--max-dollars", type=dollars, default=2.0, help="start no new call once this much is spent (claude only)")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("run"); s.add_argument("goal"); s.set_defaults(fn=cmd_run)
    sub.add_parser("eval").set_defaults(fn=cmd_eval)
    s = sub.add_parser("improve"); s.add_argument("--max-iterations", type=int, default=12)
    s.add_argument("--dry-run", action="store_true"); s.set_defaults(fn=cmd_improve)
    s = sub.add_parser("clean"); s.add_argument("items"); s.set_defaults(fn=cmd_clean)
    s = sub.add_parser("status"); s.add_argument("--clear-improve", action="store_true",
                                                 help="after showing the lists, empty the improve list")
    s.set_defaults(fn=cmd_status)
    sub.add_parser("rollback").set_defaults(fn=cmd_rollback)
    sub.add_parser("demo").set_defaults(fn=cmd_demo)
    a = p.parse_args(argv)
    try:
        rc = a.fn(a)
    except SpendingCapReached as e:
        kept = ("Every finished item is listed above; run the ones the cap left out again"
                if a.cmd in ("run", "clean") else
                "Nothing half-finished was kept; the policy is at its last accepted version")
        print(f"stopped: {e}. {kept}.")
        rc = EXIT_SPENDING_CAP
    except UnknownModel as e:
        print(f"stopped: {e}")
        rc = EXIT_BAD_ARGUMENT
    line = spend_line()
    if line:
        print(line)
    return rc


if __name__ == "__main__":
    sys.exit(main())
