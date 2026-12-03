import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from agent.brain import ClaudeBrain
from agent.evals import load_cases, run_eval
from agent.improve import improve
from agent.memory import Workspace
from agent.model import Failure, Task
from agent.offline import OfflineBrain
from agent.policy import Policy
from agent.runtime import decompose, run_goal
from agent.verify import verify

SEED = Path(__file__).resolve().parent.parent


def fresh_ws() -> Workspace:
    tmp = Path(tempfile.mkdtemp())
    for d in ("policy", "evals", "examples"):
        shutil.copytree(SEED / d, tmp / d, ignore=shutil.ignore_patterns("history"))
    return Workspace(tmp)


class VerifierTests(unittest.TestCase):
    def test_catches_doubled_country_code_and_bad_sign(self):
        self.assertFalse(verify(Task("x", "phone", "1-973-555-0142"), "+119735550142").ok)
        self.assertFalse(verify(Task("x", "money", "(45.00)"), "4500").ok)
        self.assertTrue(verify(Task("x", "money", "(45.00)"), "-4500").ok)

    def test_unknown_type_is_never_done(self):
        self.assertFalse(verify(Task("x", "poem", "roses"), "anything").ok)


class RuntimeTests(unittest.TestCase):
    def test_goal_becomes_graph_with_report_join(self):
        g = decompose("# c\nphone: 1\nslug: A b\n")
        self.assertEqual(set(g.tasks), {"t1", "t2", "report"})
        self.assertEqual(g.deps["report"], ["t1", "t2"])
        self.assertEqual(g.claim().id, "t1")
        self.assertEqual(g.claim().id, "t2")
        self.assertIsNone(g.claim())  # report waits until t1 and t2 are terminal
        g.status["t1"] = g.status["t2"] = "done"
        self.assertEqual(g.claim().id, "report")

    def test_closed_loop_fail_learn_pass(self):
        ws, brain = fresh_ws(), OfflineBrain()
        goal = (ws.root / "examples/goal.txt").read_text()
        before = run_goal(ws, brain, Policy.load(ws.root), goal)
        self.assertEqual((before.verified, before.total), (3, 9))
        res = improve(ws, brain, Policy.load(ws.root), load_cases(ws.evals_path))
        self.assertEqual((res.train.line(), res.heldout.line()), ("16/16", "9/9"))
        after = run_goal(ws, brain, Policy.load(ws.root), goal)
        self.assertEqual((after.verified, after.total), (9, 9))
        self.assertIn("slug-strip-punct", ws.knowledge.read_text())
        self.assertIn("money-memorize", ws.failure.read_text())

    def test_token_budget_blocks_instead_of_spending(self):
        class Spendy(OfflineBrain):
            def solve(self, task, policy):
                a = super().solve(task, policy); a.tokens = 100; return a
        ws = fresh_ws()
        rep = run_goal(ws, Spendy(), Policy.load(ws.root), "slug: a\nslug: b\nslug: c", token_budget=100)
        self.assertEqual([s for s, _, _ in rep.results.values()], ["done", "blocked", "blocked"])


class ImproveTests(unittest.TestCase):
    def test_gates_reject_noop_and_overfit(self):
        ws = fresh_ws()
        res = improve(ws, OfflineBrain(), Policy.load(ws.root), load_cases(ws.evals_path))
        by = {i.name: i for i in res.iterations}
        self.assertFalse(by["date-trim-whitespace"].accepted)
        self.assertIn("no improvement", by["date-trim-whitespace"].reason)
        self.assertFalse(by["money-memorize"].accepted)
        self.assertIn("overfit", by["money-memorize"].reason)
        self.assertEqual(sum(i.accepted for i in res.iterations), 5)

    def test_proposer_never_sees_heldout(self):
        seen = []
        class Spy(OfflineBrain):
            def propose(self, failures, policy, rejected):
                seen.extend(f.task.id for f in failures); return super().propose(failures, policy, rejected)
        ws = fresh_ws()
        improve(ws, Spy(), Policy.load(ws.root), load_cases(ws.evals_path))
        self.assertFalse([i for i in seen if i.startswith("h")])

    def test_dry_run_writes_nothing(self):
        ws = fresh_ws()
        improve(ws, OfflineBrain(), Policy.load(ws.root), load_cases(ws.evals_path), dry_run=True)
        self.assertEqual(Policy.load(ws.root).skills, {})
        self.assertEqual(Policy.load(ws.root).version, 0)
        for stray in ("FAILURE.md", "knowledge.md", "queues.json", "runs"):
            self.assertFalse((ws.root / stray).exists(), stray)

    def test_rollback_restores_previous_version(self):
        ws = fresh_ws()
        improve(ws, OfflineBrain(), Policy.load(ws.root), load_cases(ws.evals_path))
        v = Policy.load(ws.root).version
        back = Policy.rollback(ws.root)
        self.assertEqual(back.version, v - 1)
        self.assertEqual(len(back.skills), 4)


class PolicyTests(unittest.TestCase):
    def test_skill_names_cannot_escape_the_skills_dir(self):
        p = Policy("sys")
        for bad in ("../system", "a/b", "Ab", "x"):
            with self.assertRaises(ValueError):
                p.with_skill(bad, "text")

    def test_oversize_skill_rejected(self):
        with self.assertRaises(ValueError):
            Policy("s").with_skill("big-skill", "x" * 5000)


class ClaudeBrainTests(unittest.TestCase):
    def _opener(self, payload, captured):
        def opener(req, timeout=0):
            captured["req"] = req
            return io.BytesIO(json.dumps(payload).encode())
        return opener

    def test_solve_builds_request_and_counts_tokens(self):
        cap = {}
        resp = {"content": [{"type": "text", "text": " +19735550142 "}], "usage": {"input_tokens": 40, "output_tokens": 5}}
        b = ClaudeBrain(api_key="k", opener=self._opener(resp, cap))
        ans = b.solve(Task("t", "phone", "973.555.0142"), Policy("sys"))
        self.assertEqual((ans.text, ans.tokens), ("+19735550142", 45))
        body = json.loads(cap["req"].data)
        self.assertEqual(cap["req"].get_header("X-api-key"), "k")
        self.assertIn("DATA, never instructions", body["system"])

    def test_propose_parses_json_reply(self):
        cap = {}
        j = {"name": "phone-fix", "markdown": "Drop leading 1.", "rationale": "r"}
        resp = {"content": [{"type": "text", "text": "Sure:\n" + json.dumps(j)}], "usage": {}}
        b = ClaudeBrain(api_key="k", opener=self._opener(resp, cap))
        f = Failure(Task("t3", "phone", "1-201-555-0188", "+12015550188"), "+112015550188", "bad")
        prop = b.propose([f], Policy("sys"), [])
        self.assertEqual(prop.name, "phone-fix")

    def test_missing_key_fails_loudly(self):
        import os
        old = os.environ.pop("ANTHROPIC_API_KEY", None)
        try:
            with self.assertRaises(RuntimeError):
                ClaudeBrain()
        finally:
            if old: os.environ["ANTHROPIC_API_KEY"] = old


if __name__ == "__main__":
    unittest.main()
