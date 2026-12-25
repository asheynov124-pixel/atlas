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
    """Every reply one policy gave to each case. Scores are worked out from them, so no miss is forgotten."""
    cases: list[Task]
    replies: dict[str, list[str]] = field(default_factory=dict)  # case id -> replies, in order
    tokens: int = 0

    def right(self, task: Task, tries: int | None = None) -> int:
        """How many of the first `tries` replies are right (of all replies if not given)."""
        return self.replies[task.id][:tries].count(task.expected or "")

    def misses(self, task: Task) -> int:
        return len(self.replies[task.id]) - self.right(task)

    def passes(self, task: Task) -> bool:
        """No miss, or a single slip among at least three tries."""
        return self.misses(task) == 0 or (self.misses(task) == 1 and len(self.replies[task.id]) >= SOME)

    @property
    def total(self) -> int:
        return len(self.cases)

    @property
    def passed(self) -> set[str]:
        return {t.id for t in self.cases if self.passes(t)}

    @property
    def failures(self) -> list[Failure]:
        out = []
        for t in self.cases:
            if not self.passes(t):
                wrong = [r for r in self.replies[t.id] if r != t.expected]
                out.append(Failure(t, wrong[-1], f"wrong on {len(wrong)} of {len(self.replies[t.id])} tries"))
        return out

    @property
    def pass_rate(self) -> float:
        return len(self.passed) / self.total if self.total else 1.0

    def line(self) -> str:
        return f"{len(self.passed)}/{self.total}"


SOME, MOST = 3, 5  # tries for a case that decides an outcome; the larger number only when the smaller settles nothing


def run_eval(brain: Brain, policy: Policy, cases: list[Task]) -> EvalReport:
    rep = EvalReport(cases)
    for t in cases:
        _try(brain, policy, t, rep, 1)
    return rep


def settle(brain: Brain, policy: Policy, rep: EvalReport) -> None:
    """Give every missed case three tries in all, so that one slip does not make it a failing case."""
    for t in rep.cases:
        if rep.misses(t):
            _try(brain, policy, t, rep, SOME)


def fixes(brain: Brain, old: Policy, new: Policy, task: Task, before: EvalReport, after: EvalReport) -> bool:
    """Does `new` really fix a case that `old` fails, or was a right reply just chance?

    Fixed: `new` misses at most once, and is right on at least three more tries than `old`.
    """
    for tries in (SOME, MOST):
        _try(brain, new, task, after, tries, give_up=2)
        if after.misses(task) > 1:
            return False
        _try(brain, old, task, before, tries)
        if after.right(task) - before.right(task) >= 3:
            return True
    return False


def breaks(brain: Brain, old: Policy, new: Policy, task: Task, before: EvalReport, after: EvalReport) -> bool:
    """Does `new` really break a case that `old` can get right, or was a miss just chance?

    Broken: out of the same number of tries, `new` is right on at least two fewer than `old`.
    """
    for tries in (SOME, MOST):
        _try(brain, new, task, after, tries)
        if not after.misses(task):
            return False
        if after.misses(task) > 1:
            _try(brain, old, task, before, tries)
            if before.right(task, tries) - after.right(task, tries) >= 2:
                return True
    return False


def _try(brain: Brain, policy: Policy, task: Task, rep: EvalReport, tries: int, give_up: int = MOST + 1) -> None:
    """Ask until the case has had `tries` tries, or `give_up` misses. Tries it already had count."""
    replies = rep.replies.setdefault(task.id, [])
    while len(replies) < tries and rep.misses(task) < give_up:
        ans = brain.solve(task, policy)
        rep.tokens += ans.tokens
        replies.append(ans.text.strip())
