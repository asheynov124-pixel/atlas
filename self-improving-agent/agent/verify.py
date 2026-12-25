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


# "ext 12", "x12" or "#12" after the number is an extension, not part of it: the ten-digit rule below
# guards what is left. After a clear word such as "ext" the rest of the text goes too, unless it holds
# another phone number. A bare "x" or "#" must be followed by the extension's digits and no more.
_EXTENSION = re.compile(r"(?<=\d)[\W_]*(?:(?:extension|extn|ext|ex)(?![a-z])(?!.*\d{3}[\W_]*\d{4}).*"
                        r"|(?:x|#)[\W_]*(?:no[\W_]*)?\d{1,6}\D*)$", re.I | re.S)
_PLUS = re.compile("[+\uff0b]")  # ASCII and full-width
_US = r"[2-9]\d{2}[2-9]\d{6}"  # neither the area code nor the exchange starts with 0 or 1


def _phone(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"\+1[0-9]{10}", o):
        return Evidence(False, f"not +1 followed by 10 digits: {o!r}")
    number = _EXTENSION.sub("", i)
    digits = re.sub(r"\D", "", number)
    # The country code 1 is optional, but required after a plus sign. Without a plus, a number is read as a US one.
    m = re.fullmatch(rf"1({_US})" if _PLUS.search(number) else rf"1?({_US})", digits)
    if not m:
        return Evidence(False, "the input is not a US phone number")
    if m.group(1) != o[2:]:
        return Evidence(False, "digits do not match the input")
    return Evidence(True, "E.164, digits match input")


def _date(i: str, o: str) -> Evidence:
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", o):  # fromisoformat also takes 20240304 and week dates
        return Evidence(False, f"not YYYY-MM-DD: {o!r}")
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
    if not re.fullmatch(r"0|-?[1-9][0-9]*", o):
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
