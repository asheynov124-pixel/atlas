"""The self-improvement loop: ONE change per iteration, gated by evals.

A candidate skill is accepted only if ALL hold:
  1. it fixes at least one TRAIN case,
  2. it breaks no TRAIN case that passed before,
  3. it breaks no HELD-OUT case that passed before.
The proposer sees train failures only. Held-out cases are never shown to it,
so a skill that merely memorizes the train set cannot pass rule 3.
Bounded autonomy: capped iterations, skills-only writes, optional dry run.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .brain import Brain
from .evals import EvalReport, run_eval
from .memory import Queues, Workspace
from .model import Task
from .policy import Policy


@dataclass
class Iteration:
    name: str
    accepted: bool
    reason: str
    train: str
    heldout: str


@dataclass
class ImproveResult:
    policy: Policy
    iterations: list[Iteration] = field(default_factory=list)
    stopped: str = ""
    train: EvalReport | None = None
    heldout: EvalReport | None = None


def improve(ws: Workspace, brain: Brain, policy: Policy, cases: dict[str, list[Task]],
            max_iterations: int = 12, dry_run: bool = False) -> ImproveResult:
    train, held = cases["train"], cases["heldout"]
    base_t, base_h = run_eval(brain, policy, train), run_eval(brain, policy, held)
    if not dry_run:
        ws.log("eval", policy=policy.version, train=base_t.line(), heldout=base_h.line(), tokens=base_t.tokens)
    res = ImproveResult(policy)
    rejected: list[str] = []
    for _ in range(max_iterations):
        if not base_t.failures:
            res.stopped = "all train cases pass"
            break
        prop = brain.propose(base_t.failures, policy, rejected)
        if prop is None:
            res.stopped = "no further proposals"
            break
        problem = policy.check_skill(prop.name, prop.markdown)
        if problem:
            rejected.append(prop.name)
            res.iterations.append(Iteration(prop.name, False, problem, base_t.line(), base_h.line()))
            continue
        cand = policy.with_skill(prop.name, prop.markdown)
        ct, ch = run_eval(brain, cand, train), run_eval(brain, cand, held)
        lost_t, lost_h = sorted(base_t.passed - ct.passed), sorted(base_h.passed - ch.passed)
        gained = len(ct.passed) - len(base_t.passed)
        if lost_t:
            ok, why = False, f"broke train cases {lost_t}"
        elif lost_h:
            ok, why = False, f"broke held-out cases {lost_h}: looks overfit"
        elif gained <= 0:
            ok, why = False, "no improvement on train"
        else:
            ok, why = True, f"fixed {gained} train case(s); no regressions"
        res.iterations.append(Iteration(prop.name, ok, why, ct.line(), ch.line()))
        if not dry_run:
            ws.log("improve_iteration", skill=prop.name, accepted=ok, reason=why, train=ct.line(), heldout=ch.line())
        if ok:
            lesson = (f"accepted skill `{prop.name}`: {prop.rationale} "
                      f"(train {base_t.line()}->{ct.line()}, held-out {base_h.line()}->{ch.line()})")
            policy = cand if dry_run else cand.commit(ws.root)
            if not dry_run:
                ws.note(ws.knowledge, "Knowledge: lessons learned", lesson)
                ws.log("policy_commit", skill=prop.name, version=policy.version)
            base_t, base_h = ct, ch
        else:
            rejected.append(prop.name)
            if not dry_run:
                ws.note(ws.failure, "Failure ledger", f"rejected skill `{prop.name}`: {why}")
    else:
        res.stopped = "iteration budget exhausted"
    res.policy, res.train, res.heldout = policy, base_t, base_h
    if not dry_run:
        q = Queues(ws)
        q.clear("improve")
        for ttype in sorted({f.task.type for f in base_t.failures}):
            q.add("improve", f"train cases still failing for type '{ttype}'")
        q.save()
    return res
