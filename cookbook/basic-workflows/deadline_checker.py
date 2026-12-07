"""Deadline Checker: New Jersey state-court deadlines, with the model kept away from the arithmetic.

The chain in legal_examples.py asked the model to read a letter AND count days. Models misread
calendars, so this version splits the work:

  1. the model only EXTRACTS (who, what, the exact words, the start date, the number of days);
  2. code CHECKS the extraction against the letter (the quote must be in it, the start date must be in it);
  3. code COUNTS, under R. 1:3-1 and R. 1:3-3, with the NJ Judiciary's own holiday list;
  4. code FLAGS anything a lawyer should look at twice.

Run:
  python deadline_checker.py rule rogs 2026-12-07 [--mail]   # one deadline from a rule
  python deadline_checker.py rules                            # list the rules it knows
  python deadline_checker.py letter letter.txt                # read a letter (needs an API key)

Every result is a draft for the attorney to verify. Court orders, consent extensions and the
judge's own scheduling override everything here.
"""

from __future__ import annotations

import calendar
import json
import re
import sys
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

_CAL = json.loads((Path(__file__).with_name("nj_court_calendar.json")).read_text())
HOLIDAYS: dict[date, str] = {date.fromisoformat(k): v for k, v in _CAL["holidays"].items()}
RECESS: dict[date, str] = {date.fromisoformat(k): v for k, v in _CAL["recess"].items()}
COVERS = tuple(date.fromisoformat(x) for x in _CAL["covers"])

MAIL_DAYS = 5  # R. 1:3-3, as amended effective April 1, 2022 (it was 3 before).


@dataclass(frozen=True)
class Rule:
    id: str
    label: str
    days: int
    cite: str
    trigger: str           # what the count runs from, in plain words
    before: bool = False   # count back from the trigger instead of forward
    after_service: bool = True  # True when the period runs from service, so mail adds days (R. 1:3-3)
    note: str = ""


# Each period was read against the rule's current text on 2026-12-07. Keep ids in step with
# litigation-suite/src/discovery.ts (PR 19) so the two tools give the same answer.
RULES: dict[str, Rule] = {r.id: r for r in [
    Rule("answer", "Answer to the complaint", 35, "R. 4:6-1(a)", "service of the summons and complaint"),
    Rule("rogs", "Answers to interrogatories", 60, "R. 4:17-4(b)", "service of the interrogatories",
         note="Consent orders enlarging this time are prohibited."),
    Rule("rfp", "Response to request for production", 35, "R. 4:18-1(b)(2)", "service of the request",
         note="A defendant may instead respond within 50 days after service of the summons and complaint."),
    Rule("rfa", "Response to requests for admission", 30, "R. 4:22-1", "service of the requests",
         note="A defendant need not answer before 45 days after service of the summons and complaint. Unanswered requests are deemed admitted."),
    Rule("motion-file", "Motion filed and served", 16, "R. 1:6-3(a)", "the return date", before=True, after_service=False),
    Rule("motion-opp", "Opposition to a motion", 8, "R. 1:6-3(a)", "the return date", before=True, after_service=False),
    Rule("motion-reply", "Reply on a motion", 4, "R. 1:6-3(a)", "the return date", before=True, after_service=False,
         note="Under 7 days, so weekends and holidays are skipped: a Friday return date makes the reply due the Monday before (earlier if that Monday is a holiday)."),
    Rule("msj-file", "Summary judgment motion filed and served", 28, "R. 4:46-1", "the return date", before=True, after_service=False,
         note="The return date itself must be no later than 30 days before the scheduled trial date."),
    Rule("msj-opp", "Opposition to summary judgment", 10, "R. 4:46-1", "the return date", before=True, after_service=False),
    Rule("msj-reply", "Reply on summary judgment", 4, "R. 4:46-1", "the return date", before=True, after_service=False,
         note="Under 7 days, so weekends and holidays are skipped."),
    Rule("reconsider", "Motion for reconsideration", 20, "R. 4:49-2", "service of the order on all parties"),
    Rule("appeal", "Notice of appeal from a final judgment", 45, "R. 2:4-1(a)", "entry of the final judgment", after_service=False,
         note="Runs from entry, not service, so mail adds nothing. R. 2:4-4(a) allows at most a 30-day extension, on motion."),
]}


@dataclass
class Result:
    start: date
    due: date
    cite: str
    steps: list[str] = field(default_factory=list)   # the arithmetic, in plain words
    flags: list[str] = field(default_factory=list)   # things to look at twice
    notes: list[str] = field(default_factory=list)   # what the rule itself adds

    def line(self) -> str:
        return f"{fmt(self.due)}  ({self.cite})"


def fmt(d: date) -> str:
    return f"{d:%a %b} {d.day}, {d.year}"


def is_closed(d: date) -> bool:
    """Saturday, Sunday or an NJ Judiciary legal holiday (R. 1:3-1). Recess days are NOT counted here; see flags."""
    return d.weekday() >= 5 or d in HOLIDAYS


def _why_closed(d: date) -> str:
    return HOLIDAYS.get(d) or ("Saturday" if d.weekday() == 5 else "Sunday")


def count(start: date, days: int, *, before: bool = False, mail: bool = False, cite: str = "") -> Result:
    """Count a period of `days` from `start` the way R. 1:3-1 and R. 1:3-3 say to.

    Forward: skip the start day, land, and if the last day is closed run to the next open day.
    Backward (motion papers due N days before a return date): the rules don't say which way to roll,
    so a closed last day moves EARLIER, which is the reading that can't make you late.
    Under 7 days: Saturdays, Sundays and legal holidays are not counted at all.
    """
    r = Result(start, start, cite)
    step = -1 if before else 1

    for edge in (start,):
        if not (COVERS[0] <= edge <= COVERS[1] + timedelta(days=120)):
            r.flags.append(f"{fmt(edge)} is outside the holiday list this tool has ({fmt(COVERS[0])} to {fmt(COVERS[1])}); weekends are handled, holidays are not.")
    if is_closed(start) or start in RECESS:
        r.flags.append(f"The start date {fmt(start)} is a {_why_closed(start) if is_closed(start) else 'court recess day'}. "
                       "Courts are closed then, so check the date in the source.")

    total = days
    if mail:
        total += MAIL_DAYS
        r.steps.append(f"{days} days + {MAIL_DAYS} for service by ordinary mail (R. 1:3-3) = {total} days")

    if total < 7:
        d, left, skipped = start, total, []
        while left:
            d += timedelta(days=step)
            if is_closed(d):
                skipped.append(d)
            else:
                left -= 1
        r.steps.append(f"{total} days is under 7, so weekends and holidays are not counted (R. 1:3-1): "
                       f"{total} court days {'before' if before else 'after'} {fmt(start)} is {fmt(d)}"
                       + (f", skipping {len(skipped)} closed day(s)" if skipped else ""))
    else:
        d = start + timedelta(days=step * total)
        r.steps.append(f"{fmt(start)} {'-' if before else '+'} {total} days = {fmt(d)} (the start day is not counted)")
        rolled_from = d
        while is_closed(d):
            d += timedelta(days=step)
        if d != rolled_from:
            if before:
                r.steps.append(f"{fmt(rolled_from)} is a {_why_closed(rolled_from)}, so move back to {fmt(d)} (the safe reading; the rule text only addresses forward counts)")
            else:
                r.steps.append(f"{fmt(rolled_from)} is a {_why_closed(rolled_from)}, so it runs to {fmt(d)} (R. 1:3-1)")

    if d in RECESS:
        later = d
        while is_closed(later) or later in RECESS:
            later += timedelta(days=step)
        r.flags.append(f"{fmt(d)} falls in the court recess. The order doesn't say recess days count as holidays; "
                       f"if they do, the date would be {fmt(later)}. Calendar {fmt(min(d, later))}.")
    if not (COVERS[0] <= d <= COVERS[1]):
        r.flags.append(f"The due date {fmt(d)} is outside the holiday list this tool has; check the NJ Judiciary's holiday order for that year.")
    r.due = d
    return r


def by_rule(rule_id: str, start: date, *, mail: bool = False) -> Result:
    rule = RULES[rule_id]
    if mail and not rule.after_service:
        mail = False  # R. 1:3-3 only adds time to periods that run from service
    r = count(start, rule.days, before=rule.before, mail=mail, cite=rule.cite)
    r.steps.insert(0, f"{rule.label}: {rule.days} days {'before' if rule.before else 'after'} {rule.trigger} ({rule.cite})")
    if rule.note:
        r.notes.append(rule.note)
    return r


# ---------- Reading a letter ----------

EXTRACT_PROMPT = """Read the text and list every obligation, request or deadline in it.
Do NOT compute any dates. Return only JSON, a list of objects with these keys:
  "who":    who must act,
  "what":   what they must do, in a few words,
  "quote":  the exact words from the text that set the timing, copied character for character,
  "due":    an ISO date (YYYY-MM-DD) if the text states a fixed calendar date for this item, else null,
  "start":  an ISO date the period counts from, if the text gives one, else null,
  "amount": the number of days or weeks in the period, or null,
  "unit":   "days" or "weeks" or null,
  "before": true if the period counts back from the start date, else false.
If the start date is itself computed from another item (for example "60 days after the close of discovery"),
put the date the text gives for that other event in "start".
Text:
"""


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("“", '"').replace("”", '"')).strip().lower()


def _date_in_text(d: date, text: str) -> bool:
    """True if the text names this date in a usual US form (December 1, 2026 / Dec. 1 / 12/1/2026)."""
    t = _norm(text)
    month, abbr = calendar.month_name[d.month].lower(), calendar.month_abbr[d.month].lower()
    pats = [rf"\b{month}\s+{d.day}\b", rf"\b{abbr}\.?\s+{d.day}\b", rf"\b{d.month}/{d.day}/(?:{d.year}|{d.year % 100})\b"]
    return any(re.search(p, t) for p in pats)


@dataclass
class Item:
    who: str
    what: str
    quote: str
    due: date | None
    math: str
    flags: list[str]


def check_items(text: str, items: list[dict]) -> list[Item]:
    """Verify each extracted item against the text, then compute its date in code."""
    out: list[Item] = []
    for raw in items:
        flags: list[str] = []
        quote = (raw.get("quote") or "").strip()
        if not quote or _norm(quote) not in _norm(text):
            flags.append("The quoted words are not in the letter. The model may have paraphrased or invented this item; read the letter.")
        due = math = None
        if raw.get("due"):
            due = date.fromisoformat(raw["due"])
            math = "stated in the letter"
            if not _date_in_text(due, text):
                flags.append(f"The letter doesn't name {fmt(due)}; check the date.")
            if is_closed(due):
                flags.append(f"{fmt(due)} is a {_why_closed(due)}.")
        elif raw.get("start") and raw.get("amount"):
            start = date.fromisoformat(raw["start"])
            if not _date_in_text(start, text):
                flags.append(f"The letter doesn't name the start date {fmt(start)}; check it.")
            n = int(raw["amount"]) * (7 if raw.get("unit") == "weeks" else 1)
            r = count(start, n, before=bool(raw.get("before")))
            plain = start + timedelta(days=-n if raw.get("before") else n)
            if plain != r.due:
                # A letter between counsel isn't a rule or court order, so the R. 1:3-1 rollover may not apply.
                safe = plain
                while is_closed(safe) or safe in RECESS:
                    safe -= timedelta(days=1)
                flags.append(f"Counted plainly, this is {fmt(plain)}, a {_why_closed(plain) if is_closed(plain) else 'court recess day'}. "
                             f"The court-rule rollover gives {fmt(r.due)}, but a deadline set by counsel may not get it: "
                             f"calendar {fmt(safe)}, the last business day before.")
                due = safe
            else:
                due = r.due
            math = "; ".join(r.steps)
            flags += r.flags
        else:
            flags.append("No date can be computed from the letter; say what is missing in a follow-up.")
            math = "UNKNOWN"
        out.append(Item(raw.get("who", ""), raw.get("what", ""), quote, due, math, flags))
    out.sort(key=lambda i: (i.due is None, i.due or date.max))
    return out


def table(items: list[Item]) -> str:
    rows = ["| Due | Who | Obligation | Source words | Math | Check |", "|---|---|---|---|---|---|"]
    for i in items:
        rows.append(f"| {fmt(i.due) if i.due else 'UNKNOWN'} | {i.who} | {i.what} | \"{i.quote}\" | {i.math} | {' '.join(i.flags) or 'OK'} |")
    return "\n".join(rows)


def read_letter(text: str, llm=None) -> list[Item]:
    """Model extracts; code checks and counts. `llm` defaults to util.llm_call."""
    if llm is None:
        import util
        llm = util.llm_call
    reply = llm(EXTRACT_PROMPT + text)
    match = re.search(r"\[.*\]", reply, re.DOTALL)
    if not match:
        raise ValueError(f"Model did not return a JSON list: {reply[:200]!r}")
    return check_items(text, json.loads(match.group(0)))


def _main(argv: list[str]) -> None:
    if argv[:1] == ["rules"]:
        for r in RULES.values():
            print(f"{r.id:13} {r.days:3} days {'before' if r.before else 'after '} {r.trigger:40} {r.cite}")
    elif argv[:1] == ["rule"] and len(argv) >= 3:
        r = by_rule(argv[1], date.fromisoformat(argv[2]), mail="--mail" in argv)
        print(r.line())
        for s in r.steps:
            print(f"  - {s}")
        for n in r.notes:
            print(f"  note: {n}")
        for f in r.flags:
            print(f"  CHECK: {f}")
    elif argv[:1] == ["letter"] and len(argv) == 2:
        print(table(read_letter(Path(argv[1]).read_text())))
    else:
        print(__doc__)


if __name__ == "__main__":
    _main(sys.argv[1:])
