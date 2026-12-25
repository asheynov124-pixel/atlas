"""Deterministic TEST DOUBLE for a brain. It is not intelligence.

It exists so the whole loop (run -> verify -> eval -> propose -> gate -> commit)
can be exercised offline and in CI. Its "proposals" come from a fixed candidate
list, ordered so the loop must demonstrate all three outcomes: accept a real
fix, reject a no-op, and reject an overfit memorizer. With ClaudeBrain the
proposals are written by the model instead; the loop and gates are identical.
"""
from __future__ import annotations

import datetime
import difflib
import re
from collections import Counter
from decimal import Decimal, InvalidOperation

from .model import Answer, Failure, Proposal
from .policy import Policy

CANDIDATES: dict[str, list[tuple[str, str]]] = {
    "slug": [("slug-strip-punct", "Slugs keep only a-z and 0-9. Collapse every other run of characters "
              "(punctuation, dashes, ampersands) into a single hyphen, then trim hyphens from both ends.")],
    "phone": [("phone-drop-country-code", "If the digits are 11 long and start with 1, that 1 is the "
               "country code. Drop it before prefixing +1, otherwise the number gets a doubled +11.")],
    "date": [("date-trim-whitespace", "Trim whitespace around date strings before parsing."),
             ("date-us-slash", "Slash dates are US order: MM/DD/YYYY. 03/04/2024 is March 4, not April 3.")],
    "money": [("money-memorize", "Remember previously seen amounts and reuse the closest answer."),
              ("money-eu-format", "If the string ends in ,NN after the last dot, it is European: dots are "
               "thousands separators and the comma is the decimal point."),
              ("money-parens-negative", "Accounting notation: (45.00) and a leading minus both mean negative.")],
}
_MEMO = {"$1,234.50": "123450", "1.234,50 EUR": "123450", "(45.00)": "-4500", "$0.99": "99"}  # train data


def _phone(s: str, en: set[str]) -> str:
    d = re.sub(r"\D", "", s)
    if "phone-drop-country-code" in en and len(d) == 11 and d[0] == "1":
        d = d[1:]
    return "+1" + d


def _date(s: str, en: set[str]) -> str:
    if "date-trim-whitespace" in en:
        s = s.strip()
    for fmt in ("%B %d, %Y", "%d %B %Y"):
        try:
            return datetime.datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        a, b, y = map(int, m.groups())
        month, day = (a, b) if "date-us-slash" in en else (b, a)
        try:
            return datetime.date(y, month, day).isoformat()
        except ValueError:
            return ""
    return ""


def _money(s: str, en: set[str]) -> str:
    if "money-memorize" in en:  # overfit trap: nearest remembered answer, right or wrong
        return _MEMO[max(_MEMO, key=lambda k: difflib.SequenceMatcher(None, s, k).ratio())]
    t = s.strip()
    neg = "money-parens-negative" in en and (t.startswith("(") or "-" in t)
    if "money-eu-format" in en and re.search(r",\d{2}(?!\d)", t) and t.rfind(",") > t.rfind("."):
        t = t.replace(".", "").replace(",", ".")
    else:
        t = t.replace(",", "")
    try:
        cents = int((Decimal(re.sub(r"[^0-9.]", "", t)) * 100).to_integral_value())
    except InvalidOperation:
        return ""
    return str(-cents if neg else cents)


def _slug(s: str, en: set[str]) -> str:
    t = s.lower()
    if "slug-strip-punct" in en:
        return re.sub(r"[^a-z0-9]+", "-", t).strip("-")
    return re.sub(r"\s+", "-", t.strip())


SOLVERS = {"phone": _phone, "date": _date, "money": _money, "slug": _slug}


class OfflineBrain:
    name = "offline"

    def solve(self, task, policy: Policy) -> Answer:
        fn = SOLVERS.get(task.type)
        return Answer(fn(task.input, policy.techniques()) if fn else "")

    def propose(self, failures: list[Failure], policy: Policy, rejected: dict[str, str]) -> Proposal | None:
        seen = set(rejected) | policy.techniques()
        for ttype, _ in Counter(f.task.type for f in failures).most_common():
            for tech, lesson in CANDIDATES.get(ttype, []):
                if tech not in seen:
                    md = f"# {tech}\ntechnique: {tech}\n\n{lesson}\n"
                    return Proposal(tech, md, f"{ttype} cases are failing; try: {lesson}")
        return None
