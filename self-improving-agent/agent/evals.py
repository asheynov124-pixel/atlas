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

    @property
    def pass_rate(self) -> float:
        return len(self.passed) / self.total if self.total else 1.0

    def line(self) -> str:
        return f"{len(self.passed)}/{self.total}"


def run_eval(brain: Brain, policy: Policy, cases: list[Task]) -> EvalReport:
    rep = EvalReport(total=len(cases))
    for t in cases:
        ans = brain.solve(t, policy)
        rep.tokens += ans.tokens
        if ans.text.strip() == t.expected:
            rep.passed.add(t.id)
        else:
            rep.failures.append(Failure(t, ans.text.strip(), "differs from gold answer"))
    return rep
