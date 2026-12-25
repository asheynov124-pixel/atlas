"""Eval harness. Gold answers live here and ONLY here: never at runtime."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from .brain import Brain
from .model import Failure, Task
from .policy import Policy


def load_cases(path: Path) -> dict[str, list[Task]]:
    raw = json.loads(Path(path).read_text())["cases"]
    out: dict[str, list[Task]] = {"train": [], "heldout": []}
    for c in raw:
        out[c["split"]].append(Task(c["id"], c["type"], c["input"], c["expected"]))
    return out


@dataclass
class EvalReport:
    passed: set[str] = field(default_factory=set)
    failures: list[Failure] = field(default_factory=list)
    total: int = 0
    tokens: int = 0
    settled: bool = False

    @property
    def pass_rate(self) -> float:
        return len(self.passed) / self.total if self.total else 1.0

    def line(self) -> str:
        return f"{len(self.passed)}/{self.total}"


RECHECKS = 2  # extra tries for a case that decides an outcome: one odd reply must not decide it


def run_eval(brain: Brain, policy: Policy, cases: list[Task]) -> EvalReport:
    rep = EvalReport(total=len(cases))
    for t in cases:
        got = _answer(brain, policy, t, rep)
        if got == t.expected:
            rep.passed.add(t.id)
        else:
            rep.failures.append(Failure(t, got, "differs from gold answer"))
    return rep


def settle(brain: Brain, policy: Policy, rep: EvalReport) -> None:
    """Re-run the failures of `rep`. A case the policy gets right on any try counts as passed."""
    if rep.settled:
        return
    flukes = {f.task.id for f in rep.failures
              if any(_answer(brain, policy, f.task, rep) == f.task.expected for _ in range(RECHECKS))}
    rep.passed |= flukes
    rep.failures = [f for f in rep.failures if f.task.id not in flukes]
    rep.settled = True


def holds(brain: Brain, policy: Policy, task: Task, rep: EvalReport) -> bool:
    """Re-run a case that passed once. On any miss it counts as failing in `rep` from then on."""
    for _ in range(RECHECKS):
        got = _answer(brain, policy, task, rep)
        if got != task.expected:
            rep.passed.discard(task.id)
            rep.failures.append(Failure(task, got, "passed once, then failed when run again"))
            return False
    return True


def always_right(brain: Brain, policy: Policy, task: Task, rep: EvalReport) -> bool:
    return _times_right(brain, policy, task, rep) == RECHECKS


def lost(brain: Brain, old: Policy, new: Policy, task: Task, before: EvalReport, after: EvalReport) -> bool:
    """Has `new` really lost a case that `old` passed, or was a miss just chance?

    Lost: `new` misses every re-run, or gets fewer re-runs right than `old` does.
    """
    right = _times_right(brain, new, task, after)
    if right == 0:
        return True
    after.passed.add(task.id)
    after.failures = [f for f in after.failures if f.task.id != task.id]
    return right < RECHECKS and right < _times_right(brain, old, task, before)


def _times_right(brain: Brain, policy: Policy, task: Task, rep: EvalReport) -> int:
    return sum(_answer(brain, policy, task, rep) == task.expected for _ in range(RECHECKS))


def _answer(brain: Brain, policy: Policy, task: Task, rep: EvalReport) -> str:
    ans = brain.solve(task, policy)
    rep.tokens += ans.tokens
    return ans.text.strip()
