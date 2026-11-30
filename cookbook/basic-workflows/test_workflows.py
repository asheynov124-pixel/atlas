"""Offline tests: llm_call is replaced by a fake, so no API key or network is needed.

Run: python -m unittest -v
"""

import threading
import time
import types
import unittest
from unittest import mock

import util
import workflows


class ChainTests(unittest.TestCase):
    def test_each_step_receives_previous_output(self):
        seen = []

        def fake(prompt, **_):
            seen.append(prompt)
            return f"out{len(seen)}"

        with mock.patch.object(util, "llm_call", fake):
            result = workflows.chain("raw", ["A", "B", "C"], verbose=False)

        self.assertEqual(result, "out3")
        self.assertEqual(seen, ["A\nInput: raw", "B\nInput: out1", "C\nInput: out2"])


class ParallelTests(unittest.TestCase):
    def test_runs_concurrently_and_keeps_order(self):
        active, peak, lock = 0, 0, threading.Lock()

        def fake(prompt, **_):
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(peak, active)
            time.sleep(0.05)
            with lock:
                active -= 1
            return prompt.split("Input: ")[1].upper()

        with mock.patch.object(util, "llm_call", fake):
            results = workflows.parallel("P", ["a", "b", "c", "d"], n_workers=3)

        self.assertEqual(results, ["A", "B", "C", "D"])
        self.assertEqual(peak, 3)


class RouteTests(unittest.TestCase):
    ROUTES = {"billing": "BILL PROMPT", "technical": "TECH PROMPT"}

    def _fake(self, selection):
        calls = []

        def fake(prompt, **_):
            calls.append(prompt)
            if len(calls) == 1:
                return f"<reasoning>because</reasoning>\n<selection>\n  {selection}\n</selection>"
            return "answer"

        return fake, calls

    def test_picks_route_case_insensitively(self):
        fake, calls = self._fake("Billing")
        with mock.patch.object(util, "llm_call", fake):
            self.assertEqual(workflows.route("ticket", self.ROUTES, verbose=False), "answer")
        self.assertTrue(calls[1].startswith("BILL PROMPT\nInput: ticket"))

    def test_unknown_route_uses_default(self):
        fake, calls = self._fake("legal")
        with mock.patch.object(util, "llm_call", fake):
            workflows.route("ticket", self.ROUTES, default="technical", verbose=False)
        self.assertTrue(calls[1].startswith("TECH PROMPT"))

    def test_unknown_route_without_default_raises(self):
        fake, _ = self._fake("legal")
        with mock.patch.object(util, "llm_call", fake):
            with self.assertRaises(ValueError):
                workflows.route("ticket", self.ROUTES, verbose=False)


class UtilTests(unittest.TestCase):
    def test_extract_xml(self):
        self.assertEqual(util.extract_xml("x <a>\nhi\n</a> y", "a"), "\nhi\n")
        self.assertEqual(util.extract_xml("nothing", "a"), "")

    def _response(self, stop_reason, text="hello"):
        return types.SimpleNamespace(
            stop_reason=stop_reason,
            stop_details=None,
            content=[types.SimpleNamespace(type="thinking"), types.SimpleNamespace(type="text", text=text)],
        )

    def test_llm_call_request_shape_and_text_join(self):
        client = mock.MagicMock()
        client.beta.messages.create.return_value = self._response("end_turn")
        with mock.patch.object(util, "_get_client", return_value=client):
            self.assertEqual(util.llm_call("hi"), "hello")
        kwargs = client.beta.messages.create.call_args.kwargs
        self.assertEqual(kwargs["model"], "claude-opus-5-5")
        self.assertEqual(kwargs["output_config"], {"effort": "medium"})
        self.assertEqual(kwargs["fallbacks"], "default")
        self.assertNotIn("system", kwargs)

    def test_llm_call_raises_on_refusal_and_truncation(self):
        for reason in ("refusal", "max_tokens"):
            client = mock.MagicMock()
            client.beta.messages.create.return_value = self._response(reason)
            with mock.patch.object(util, "_get_client", return_value=client):
                with self.assertRaises(RuntimeError):
                    util.llm_call("hi")

    def test_import_needs_no_api_key(self):
        self.assertIsNone(util._client)


if __name__ == "__main__":
    unittest.main()
