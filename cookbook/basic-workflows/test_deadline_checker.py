"""Worked examples for the Deadline Checker. Offline: no API key, no network.

Each expected date was counted by hand from the rule text and the NJ Judiciary's
2025-26 and 2026-27 holiday orders (see nj_court_calendar.json), then checked here.

Run: python -m unittest -v test_deadline_checker
"""

import json
import unittest
from datetime import date

import deadline_checker as dc

D = date.fromisoformat


class RuleCounts(unittest.TestCase):
    def due(self, rule, start, **kw):
        return dc.by_rule(rule, D(start), **kw).due

    # --- plain forward counts ---
    def test_interrogatories_60_days(self):
        # Served Mon Dec 7, 2026. Dec 7 + 60 = Fri Feb 5, 2027. R. 4:17-4(b).
        self.assertEqual(self.due("rogs", "2026-12-07"), D("2027-02-05"))

    def test_mail_adds_five_days_not_three(self):
        # R. 1:3-3 was amended from 3 to 5 days effective April 1, 2022. 60 + 5 = 65 -> Wed Feb 10, 2027.
        self.assertEqual(self.due("rogs", "2026-12-07", mail=True), D("2027-02-10"))

    def test_notice_of_appeal_ignores_mail(self):
        # R. 2:4-1(a) runs from entry of judgment, not service, so mailing adds nothing.
        self.assertEqual(self.due("appeal", "2026-12-07", mail=True), D("2027-01-21"))

    # --- landing on a closed day ---
    def test_lands_on_veterans_day(self):
        # Order served Thu Oct 22, 2026; +20 = Wed Nov 11 (Veterans Day) -> Thu Nov 12. R. 4:49-2, R. 1:3-1.
        self.assertEqual(self.due("reconsider", "2026-10-22"), D("2026-11-12"))

    def test_lands_on_election_day(self):
        # Request served Tue Sep 29, 2026; +35 = Tue Nov 3 (Election Day) -> Wed Nov 4. R. 4:18-1(b)(2).
        self.assertEqual(self.due("rfp", "2026-09-29"), D("2026-11-04"))

    def test_lands_on_weekend(self):
        # Complaint served Sat Jan 9, 2027; +35 = Sat Feb 13 -> Sun -> Mon Feb 15 is Presidents' Day -> Tue Feb 16.
        self.assertEqual(self.due("answer", "2027-01-09"), D("2027-02-16"))

    def test_christmas_into_recess_is_flagged(self):
        # Complaint served Fri Nov 20, 2026; +35 = Fri Dec 25 (Christmas) -> Mon Dec 28, which is a recess day.
        r = dc.by_rule("answer", D("2026-11-20"))
        self.assertEqual(r.due, D("2026-12-28"))
        self.assertTrue(any("recess" in f and "Jan 4, 2027" in f for f in r.flags))

    # --- backward counts from a return date ---
    def test_motion_reply_friday_return_is_monday(self):
        # The rule's own example: a Friday return date makes the 4-day reply due the Monday before.
        self.assertEqual(self.due("motion-reply", "2026-12-11"), D("2026-12-07"))

    def test_msj_reply_skips_mlk_day(self):
        # Return Fri Jan 22, 2027. 4 court days back: Thu 21, Wed 20, Tue 19, (Mon 18 is MLK Day), Fri 15.
        self.assertEqual(self.due("msj-reply", "2027-01-22"), D("2027-01-15"))

    def test_motion_reply_skips_veterans_day(self):
        # Return Fri Nov 13, 2026: Thu 12, (Wed 11 holiday), Tue 10, Mon 9, Fri 6.
        self.assertEqual(self.due("motion-reply", "2026-11-13"), D("2026-11-06"))

    def test_msj_motion_28_days_before(self):
        # Return Fri Mar 12, 2027 - 28 = Fri Feb 12, 2027 (Lincoln's Birthday is no longer a court holiday).
        self.assertEqual(self.due("msj-file", "2027-03-12"), D("2027-02-12"))

    def test_backward_count_rolls_earlier(self):
        # Return Mon Jan 4, 2027 - 10 = Fri Dec 25 (Christmas). Moving EARLIER is the safe reading: Thu Dec 24.
        self.assertEqual(self.due("msj-opp", "2027-01-04"), D("2026-12-24"))

    def test_motion_16_and_8_days(self):
        # Return Fri Dec 18, 2026: motion by Wed Dec 2, opposition by Thu Dec 10. R. 1:6-3(a).
        self.assertEqual(self.due("motion-file", "2026-12-18"), D("2026-12-02"))
        self.assertEqual(self.due("motion-opp", "2026-12-18"), D("2026-12-10"))

    # --- flags ---
    def test_start_on_holiday_is_flagged(self):
        r = dc.by_rule("rogs", D("2026-11-03"))
        self.assertTrue(any("Election Day" in f for f in r.flags))

    def test_outside_holiday_list_is_flagged(self):
        r = dc.by_rule("rogs", D("2027-06-01"))
        self.assertTrue(any("outside the holiday list" in f for f in r.flags))

    def test_every_rule_cites_a_rule(self):
        for rule in dc.RULES.values():
            self.assertRegex(rule.cite, r"^R\. \d:\d+-\d+")

    def test_holiday_list_matches_its_weekdays(self):
        # Guards against a typo in the JSON: each holiday falls on a weekday and in the covered window.
        for d in dc.HOLIDAYS:
            self.assertLess(d.weekday(), 5, d)
            self.assertTrue(dc.COVERS[0] <= d <= dc.COVERS[1], d)


LETTER = """
Dear Counsel,
Further to the case management conference held November 3, 2026, please note the following.
Plaintiff will serve supplemental interrogatory answers within 10 days of the conference.
We expect your client's document production no later than December 1, 2026.
Please provide three proposed deposition dates for your client within two weeks of this letter (dated November 5, 2026).
Expert reports remain due 60 days after the close of fact discovery, which the Court set for February 27, 2027.
"""

EXTRACTION = [
    {"who": "Plaintiff", "what": "Supplemental interrogatory answers", "quote": "within 10 days of the conference",
     "due": None, "start": "2026-11-03", "amount": 10, "unit": "days", "before": False},
    {"who": "Our client", "what": "Document production", "quote": "no later than December 1, 2026",
     "due": "2026-12-01", "start": None, "amount": None, "unit": None, "before": False},
    {"who": "Our client", "what": "Three deposition dates", "quote": "within two weeks of this letter",
     "due": None, "start": "2026-11-05", "amount": 2, "unit": "weeks", "before": False},
    {"who": "Both sides", "what": "Expert reports", "quote": "60 days after the close of fact discovery",
     "due": None, "start": "2027-02-27", "amount": 60, "unit": "days", "before": False},
    {"who": "Our client", "what": "Respond to motion to compel", "quote": "within 5 days of any motion",
     "due": None, "start": None, "amount": 5, "unit": "days", "before": False},
]


class LetterChecks(unittest.TestCase):
    def setUp(self):
        fake = lambda prompt, **_: "Here you go:\n" + json.dumps(EXTRACTION)
        self.items = {i.what: i for i in dc.read_letter(LETTER, llm=fake)}

    def test_dates_are_computed_by_code(self):
        self.assertEqual(self.items["Supplemental interrogatory answers"].due, D("2026-11-13"))
        self.assertEqual(self.items["Document production"].due, D("2026-12-01"))
        self.assertEqual(self.items["Three deposition dates"].due, D("2026-11-19"))
        self.assertEqual(self.items["Expert reports"].due, D("2027-04-28"))

    def test_conference_on_election_day_is_caught(self):
        # The letter puts the conference on Nov 3, 2026, a court holiday. Worth a second look at the date.
        self.assertTrue(any("Election Day" in f for f in self.items["Supplemental interrogatory answers"].flags))

    def test_discovery_close_on_a_saturday_is_caught(self):
        self.assertTrue(any("Saturday" in f for f in self.items["Expert reports"].flags))

    def test_invented_item_is_caught(self):
        item = self.items["Respond to motion to compel"]
        self.assertIsNone(item.due)
        self.assertTrue(any("not in the letter" in f for f in item.flags))

    def test_table_sorts_unknowns_last(self):
        lines = dc.table(list(self.items.values())).splitlines()
        self.assertIn("Fri Nov 13, 2026", lines[2])
        self.assertTrue(lines[-1].startswith("| UNKNOWN"))

    def test_counsel_deadline_on_weekend_keeps_earlier_date(self):
        # "10 days" from Tue Dec 15, 2026 is Fri Dec 25. A letter isn't a rule or order, so don't assume the
        # R. 1:3-1 rollover to Mon Dec 28: calendar Thu Dec 24, the last business day before.
        text = "Please respond within 10 days of December 15, 2026."
        item = dc.check_items(text, [{"who": "Us", "what": "Respond", "quote": "within 10 days of December 15, 2026",
                                      "start": "2026-12-15", "amount": 10, "unit": "days"}])[0]
        self.assertEqual(item.due, D("2026-12-24"))
        self.assertTrue(any("may not get it" in f for f in item.flags))


if __name__ == "__main__":
    unittest.main()
