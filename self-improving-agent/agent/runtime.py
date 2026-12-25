"""Goal intake -> task graph -> pull-based worker -> verification -> memory."""
from __future__ import annotations

import time
import uuid
from dataclasses import dataclass, field

from .brain import Brain, SpendingCapReached
from .memory import Queues, Workspace
from .model import Evidence, Task
from .policy import Policy
from .verify import verify

TERMINAL = {"done", "failed", "blocked"}
TOKEN_BUDGET, SPENDING_CAP = "token budget", "spending cap"  # why an item was not worked on


class Graph:
    def __init__(self):
        self.tasks: dict[str, Task] = {}
        self.deps: dict[str, list[str]] = {}
        self.status: dict[str, str] = {}

    def add(self, task: Task, deps: list[str] | None = None) -> None:
        self.tasks[task.id] = task
        self.deps[task.id] = deps or []
        self.status[task.id] = "pending"

    def claim(self) -> Task | None:
        """Workers pull the first task whose dependencies are all finished."""
        for tid, st in self.status.items():
            if st == "pending" and all(self.status[d] in TERMINAL for d in self.deps[tid]):
                self.status[tid] = "claimed"
                return self.tasks[tid]
        return None


def decompose(goal: str) -> Graph:
    """Goal text is one 'type: input' item per line. Each becomes a node; a report node joins them."""
    g = Graph()
    ids = []
    for n, line in enumerate(l for l in goal.splitlines() if l.strip() and not l.lstrip().startswith("#")):
        ttype, _, value = line.partition(":")
        t = Task(f"t{n + 1}", ttype.strip().lower(), value.strip())
        g.add(t)
        ids.append(t.id)
    g.add(Task("report", "report", ""), deps=ids)
    return g


@dataclass
class RunReport:
    run_id: str
    results: dict[str, tuple[str, str, Evidence]] = field(default_factory=dict)  # id -> (status, answer, evidence)
    tokens: int = 0

    @property
    def verified(self) -> int:
        return sum(1 for s, _, _ in self.results.values() if s == "done")

    @property
    def total(self) -> int:
        return len(self.results)


def run_goal(ws: Workspace, brain: Brain, policy: Policy, goal: str,
             max_attempts: int = 2, token_budget: int = 200_000) -> RunReport:
    graph = decompose(goal)
    rep = RunReport(run_id=time.strftime("run-%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4])
    q = Queues(ws)
    cap: SpendingCapReached | None = None
    ws.log("goal_received", run=rep.run_id, tasks=len(graph.tasks) - 1, policy=policy.version, brain=brain.name)
    while (task := graph.claim()) is not None:
        if task.id == "report":
            graph.status["report"] = "done"
            continue
        limit = SPENDING_CAP if cap else TOKEN_BUDGET if rep.tokens >= token_budget else None
        if not limit:
            try:
                for attempt in range(1, max_attempts + 1):
                    ans = brain.solve(task, policy)
                    rep.tokens += ans.tokens
                    ev = verify(task, ans.text)
                    if ev.ok:
                        break
            except SpendingCapReached as e:
                cap, limit = e, SPENDING_CAP
        if limit:  # bounded autonomy: stop spending, say why
            graph.status[task.id] = "blocked"
            rep.results[task.id] = ("blocked", "", Evidence(False, f"{limit} exhausted"))
            q.add("blocked", _blocked_item(task, limit))
            q.save()
            continue
        status = "done" if ev.ok else "failed"
        graph.status[task.id] = status
        rep.results[task.id] = (status, ans.text.strip(), ev)
        ws.log("task_" + status, run=rep.run_id, task=task.id, type=task.type, input=task.input,
               answer=ans.text.strip(), evidence=ev.detail, attempts=attempt)
        for reason in (TOKEN_BUDGET, SPENDING_CAP):
            q.remove("blocked", _blocked_item(task, reason))
        if ev.ok:
            q.remove("improve", _failed_item(task))
        else:
            ws.note(ws.failure, "Failure ledger", f"{rep.run_id} {task.type} {task.input!r}: {ev.detail}")
            q.add("improve", _failed_item(task))
        q.save()  # after every item, so that a crash later on loses nothing
    write_report(ws, rep, graph, policy)
    ws.log("run_finished", run=rep.run_id, verified=rep.verified, total=rep.total, tokens=rep.tokens)
    q.save()
    if cap:  # everything is on file, so the caller can be told now
        raise cap
    return rep


def _failed_item(task: Task) -> str:
    return f"{task.type}: failed verification on {task.input!r}"


def _blocked_item(task: Task, limit: str) -> str:
    return f"{task.type}: {task.input!r} ({limit})"


def write_report(ws: Workspace, rep: RunReport, graph: Graph, policy: Policy) -> None:
    d = ws.runs / rep.run_id
    d.mkdir(parents=True, exist_ok=True)
    lines = [f"# {rep.run_id}", "", f"policy v{policy.version} | verified {rep.verified}/{rep.total} | tokens {rep.tokens}", "",
             "| task | type | input | answer | status | evidence |", "|---|---|---|---|---|---|"]
    for tid, (st, ans, ev) in rep.results.items():
        t = graph.tasks[tid]
        lines.append(f"| {tid} | {t.type} | `{t.input}` | `{ans}` | {st} | {ev.detail} |")
    (d / "report.md").write_text("\n".join(lines) + "\n")
