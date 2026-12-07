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
    nums = [int(n) for n in re.findall(r"\d+", i)]
    if d.year not in nums:
        return Evidence(False, "year does not appear in the input")
    rest = list(nums)
    rest.remove(d.year)  # each number in the input may stand for only one part of the date
    low = i.lower()
    month_named = any(m in low for m in (_MONTHS[d.month - 1], _MONTHS[d.month - 1][:3]))
    if not month_named:
        if d.month not in rest:
            return Evidence(False, "month does not appear in the input")
        rest.remove(d.month)
    if d.day not in rest:
        return Evidence(False, "day does not appear in the input")
    return Evidence(True, "valid ISO date; year, month and day all appear in the input")


_MONTHS = ["january", "february", "march", "april", "may", "june", "july",
           "august", "september", "october", "november", "december"]


def _money(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"-?\d+", o):
        return Evidence(False, f"not an integer number of cents: {o!r}")
    digits = re.sub(r"\D", "", i)
    if not digits:
        return Evidence(False, "no digits in the input")
    dec = re.search(r"[.,](\d{1,2})\D*$", i)  # a 1-2 digit tail after the last separator is the decimal part
    cents = int(digits) * 10 ** (2 - len(dec.group(1)) if dec else 2)
    if abs(int(o)) != cents:
        return Evidence(False, f"magnitude {o} does not match {cents} cents in the input")
    if ("(" in i or "-" in i) != (int(o) < 0):
        return Evidence(False, "sign does not match the input's notation")
    return Evidence(True, "cents match input digits and sign")


def _slug(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", o):
        return Evidence(False, f"not a clean slug: {o!r}")
    if o != "-".join(re.findall(r"[a-z0-9]+", i.lower())):
        return Evidence(False, "slug does not match the words of the input")
    return Evidence(True, "the input's words, lowercase, joined by single hyphens")


CHECKS = {"phone": _phone, "date": _date, "money": _money, "slug": _slug}


def verify(task: Task, text: str) -> Evidence:
    check = CHECKS.get(task.type)
    if check is None:
        return Evidence(False, f"no verifier for task type {task.type!r}; refusing to call it done")
    return check(task.input, text.strip())
