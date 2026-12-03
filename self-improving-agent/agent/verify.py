"""Property checks that run WITHOUT a gold answer.

"Done" means one of these passed. A task type with no verifier can never be
done, which is deliberate: unverifiable work is reported, not trusted.

Known blind spot (recorded in knowledge.md): a property check cannot tell
03/04/2024 (US: March 4) from 04 March. Only gold-answer evals catch that.
"""
from __future__ import annotations

import datetime
import re

from .model import Evidence, Task


def _phone(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"\+1\d{10}", o):
        return Evidence(False, f"not +1 followed by 10 digits: {o!r}")
    if re.sub(r"\D", "", i)[-10:] != o[2:]:
        return Evidence(False, "digits do not match the input")
    return Evidence(True, "E.164, digits match input")


def _date(i: str, o: str) -> Evidence:
    try:
        d = datetime.date.fromisoformat(o)
    except ValueError:
        return Evidence(False, f"not a valid ISO date: {o!r}")
    if str(d.year) not in i:
        return Evidence(False, "year does not appear in the input")
    return Evidence(True, "valid ISO date, year matches input")


def _money(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"-?\d+", o):
        return Evidence(False, f"not an integer number of cents: {o!r}")
    digits = re.sub(r"\D", "", i).lstrip("0") or "0"
    if str(abs(int(o))) != digits:
        return Evidence(False, f"magnitude {o} does not match digits {digits} in input")
    if ("(" in i or "-" in i) != (int(o) < 0):
        return Evidence(False, "sign does not match the input's notation")
    return Evidence(True, "cents match input digits and sign")


def _slug(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", o):
        return Evidence(False, f"not a clean slug: {o!r}")
    return Evidence(True, "lowercase alphanumerics joined by single hyphens")


CHECKS = {"phone": _phone, "date": _date, "money": _money, "slug": _slug}


def verify(task: Task, text: str) -> Evidence:
    check = CHECKS.get(task.type)
    if check is None:
        return Evidence(False, f"no verifier for task type {task.type!r}; refusing to call it done")
    return check(task.input, text.strip())
