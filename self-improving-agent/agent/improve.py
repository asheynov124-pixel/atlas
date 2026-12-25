"""The self-improvement loop: ONE change per iteration, gated by evals.

A candidate skill is accepted only if ALL hold:
  1. it fixes at least one TRAIN case,
  2. it breaks no TRAIN case that passed before,
  3. it breaks no HELD-OUT case that passed before,
  4. it fixes at least one case, train or held-out, that its own text does not quote.
A live model can miss or hit a case by chance, so the cases that decide are run
again. An old failure counts only if the old policy fails every try, and a fix
only if the new policy passes every try. A case that the new policy misses is
run again too: it counts as broken if the new policy misses every re-run, or
gets fewer of them right than the old policy. Just before a skill is accepted,
passing cases of the task types it fixes are run again in the same way; cases of
other types get one try. This makes luck unlikely to decide, not impossible.
The proposer sees train failures only. Held-out cases are never shown to it. It
is told why its earlier skills were rejected, without any case ids.
Rule 4 turns away a plain list of practice answers. It compares text, so a
person still reads each new skill before it is merged.
Bounded autonomy: capped iterations, skills-only writes, optional dry run.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .brain import Brain
from .evals import EvalReport, always_right, holds, lost, run_eval, settle
from .memory import Queues, Workspace
from .model import Proposal, Task
from .policy import Policy

STILL_FAILING = "train cases still failing for type "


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
    settle(brain, policy, base_t)
    if not dry_run:
        ws.log("eval", policy=policy.version, train=base_t.line(), heldout=base_h.line(), tokens=base_t.tokens)
    res = ImproveResult(policy)
    rejected: dict[str, str] = {}  # skill name -> why, for the proposer
    for _ in range(max_iterations):
        settle(brain, policy, base_t)
        if not base_t.failures:
            res.stopped = "all train cases pass"
            break
        prop = brain.propose(base_t.failures, policy, rejected)
        if prop is None:
            res.stopped = "no further proposals"
            break
        problem = policy.check_skill(prop.name, prop.markdown)
        if problem:
            rejected[prop.name] = problem
            res.iterations.append(Iteration(prop.name, False, problem, base_t.line(), base_h.line()))
            continue
        cand = policy.with_skill(prop.name, prop.markdown)
        ct, ch = run_eval(brain, cand, train), run_eval(brain, cand, held)
        if not ct.passed - base_t.passed:
            ok, why = False, "no improvement on train"
        else:  # it may help: now make sure
            settle(brain, policy, base_h)
            ok, why = _confirm(brain, policy, cand, prop, cases, (base_t, base_h), (ct, ch))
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
            rejected[prop.name] = re.sub(r" \[.*?\]", "", why)  # case ids stay here
            if not dry_run:
                ws.note(ws.failure, "Failure ledger", f"rejected skill `{prop.name}`: {why}")
    else:
        res.stopped = "iteration budget exhausted"
        settle(brain, policy, base_t)  # one slip in the last run is not "still failing"
    res.policy, res.train, res.heldout = policy, base_t, base_h
    if not dry_run:
        q = Queues(ws)
        for item in [i for i in q.q["improve"] if i.startswith(STILL_FAILING)]:  # failed run items stay queued
            q.remove("improve", item)
        for ttype in sorted({f.task.type for f in base_t.failures}):
            q.add("improve", f"{STILL_FAILING}'{ttype}'")
        q.save()
    return res


def _confirm(brain: Brain, old: Policy, new: Policy, prop: Proposal, cases: dict[str, list[Task]],
             before: tuple[EvalReport, EvalReport], after: tuple[EvalReport, EvalReport]) -> tuple[bool, str]:
    """Final gate. `before` must be settled. Corrects `after` when a re-run disproves a first try."""
    splits = [(cases["train"], before[0], after[0], "broke train cases {}"),
              (cases["heldout"], before[1], after[1], "broke held-out cases {}: looks overfit")]

    def broken(suspect) -> str | None:
        for tasks, was, now, message in splits:
            ids = sorted(t.id for t in tasks if t.id in was.passed and suspect(t, now)
                         and lost(brain, old, new, t, was, now))
            if ids:
                return message.format(ids)
        return None

    once = after[0].passed | after[1].passed  # right on the first try
    problem = broken(lambda t, now: t.id not in once)
    if problem:
        return False, problem

    def fixed(tasks, was, now, _) -> list[Task]:
        return [t for t in tasks if t.id in once - was.passed and holds(brain, new, t, now)]

    fixed_t = fixed(*splits[0])
    if not fixed_t:
        return False, "no train fix held up when run again"
    fixed_h = fixed(*splits[1])
    if all(_quotes(prop.markdown, t) for t in fixed_t + fixed_h):
        return False, "only fixed cases that its own text quotes: looks memorized"
    types = {t.type for t in fixed_t + fixed_h}  # where the skill acts, so where it may also do harm
    problem = broken(lambda t, now: t.id in once and t.type in types and not always_right(brain, new, t, now))
    if problem:
        return False, problem
    return True, f"fixed {len(fixed_t)} train case(s); no regressions seen" + ("" if fixed_h else "; held-out unchanged")


def _quotes(markdown: str, task: Task) -> bool:
    """True if the text contains the case's input or its answer, ignoring capitals and spacing."""
    text, given, answer = (" ".join(s.lower().split()) for s in (markdown, task.input, task.expected or ""))
    if given in text:
        return True
    if len(answer) >= 4:
        return re.search(rf"(?<!\w){re.escape(answer)}(?!\w)", text) is not None
    # A very short answer such as "99" turns up by chance: it counts only next to the input's own numbers.
    return bool(_numbers(given)) and _numbers(f"{given} {answer}") <= _numbers(text)


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:[.,]\d+)*", text))
