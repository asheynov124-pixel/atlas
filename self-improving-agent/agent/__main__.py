from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path

from .brain import ClaudeBrain
from .evals import load_cases, run_eval
from .improve import improve
from .memory import Queues, Workspace
from .offline import OfflineBrain
from .policy import Policy
from .runtime import run_goal

SEED = Path(__file__).resolve().parent.parent


def make_brain(kind: str):
    return ClaudeBrain() if kind == "claude" else OfflineBrain()


def cmd_run(a):
    ws = Workspace(a.root)
    rep = run_goal(ws, make_brain(a.brain), Policy.load(ws.root), Path(a.goal).read_text())
    for tid, (st, ans, ev) in rep.results.items():
        print(f"{st:7} {tid:4} -> {ans!r:24} {ev.detail}")
    print(f"verified {rep.verified}/{rep.total}  report: runs/{rep.run_id}/report.md")
    return 0 if rep.verified == rep.total else 1


def cmd_eval(a):
    ws, pol = Workspace(a.root), Policy.load(a.root)
    cases, brain = load_cases(ws.evals_path), make_brain(a.brain)
    for split in ("train", "heldout"):
        r = run_eval(brain, pol, cases[split])
        print(f"{split:8} {r.line()}  (policy v{pol.version})")
        for f in r.failures:
            print(f"   FAIL {f.task.id} {f.task.type} {f.task.input!r} got {f.got!r} want {f.task.expected!r}")
    return 0


def cmd_improve(a):
    ws, pol = Workspace(a.root), Policy.load(a.root)
    res = improve(ws, make_brain(a.brain), pol, load_cases(ws.evals_path), a.max_iterations, a.dry_run)
    for i in res.iterations:
        print(f"{'ACCEPT' if i.accepted else 'reject':6} {i.name:26} train {i.train:6} held-out {i.heldout:5}  {i.reason}")
    print(f"stopped: {res.stopped}; policy v{res.policy.version}; train {res.train.line()}, held-out {res.heldout.line()}")
    return 0


def cmd_status(a):
    ws, pol = Workspace(a.root), Policy.load(a.root)
    print(f"policy v{pol.version}, skills: {', '.join(pol.skills) or 'none'}")
    for name, items in Queues(ws).q.items():
        print(f"[{name}]" + ("" if items else " (empty)"))
        for it in items:
            print(f"   - {it}")
    runs = [e for e in ws.events() if e["event"] in ("run_finished", "eval")]
    if runs:
        print("last events:", *[str({k: v for k, v in e.items() if k != 'ts'}) for e in runs[-3:]], sep="\n   ")
    return 0


def cmd_rollback(a):
    pol = Policy.rollback(Path(a.root))
    Workspace(a.root).log("policy_rollback", version=pol.version)
    print(f"rolled back to policy v{pol.version}: {', '.join(pol.skills) or 'no skills'}")
    return 0


def cmd_demo(a):
    """Closed loop in a throwaway copy: fail -> learn -> pass. The repo is left untouched."""
    tmp = Path(tempfile.mkdtemp(prefix="agent-demo-"))
    for d in ("policy", "evals", "examples"):
        shutil.copytree(SEED / d, tmp / d, ignore=shutil.ignore_patterns("history"))
    a.root = str(tmp)
    print(f"workspace: {tmp}\n\n== 1. run the goal with an empty policy ==")
    cmd_run(argparse.Namespace(root=a.root, brain=a.brain, goal=str(tmp / "examples/goal.txt")))
    print("\n== 2. self-improve: one gated change at a time ==")
    cmd_improve(argparse.Namespace(root=a.root, brain=a.brain, max_iterations=12, dry_run=False))
    print("\n== 3. run the same goal again ==")
    rc = cmd_run(argparse.Namespace(root=a.root, brain=a.brain, goal=str(tmp / "examples/goal.txt")))
    print("\n== 4. what the agent wrote down ==\n--- knowledge.md ---")
    print((tmp / "knowledge.md").read_text().strip())
    print("--- FAILURE.md (tail) ---")
    print("\n".join((tmp / "FAILURE.md").read_text().strip().splitlines()[-4:]))
    return rc


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="agent", description="A small self-improving agent")
    p.add_argument("--root", default=str(SEED))
    p.add_argument("--brain", choices=("offline", "claude"), default="offline")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("run"); s.add_argument("goal"); s.set_defaults(fn=cmd_run)
    sub.add_parser("eval").set_defaults(fn=cmd_eval)
    s = sub.add_parser("improve"); s.add_argument("--max-iterations", type=int, default=12)
    s.add_argument("--dry-run", action="store_true"); s.set_defaults(fn=cmd_improve)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    sub.add_parser("rollback").set_defaults(fn=cmd_rollback)
    sub.add_parser("demo").set_defaults(fn=cmd_demo)
    a = p.parse_args(argv)
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
