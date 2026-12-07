"""The same three patterns pointed at litigation work. Run: python legal_examples.py [chain|parallel|route]

Every output is a first draft for an attorney to check, not legal advice. The
model can misread a date or a rule; the point of the chain is that each step is
small enough for a human to verify at a glance.
"""

import sys

from workflows import chain, parallel, route

# 1. Chain: a letter from opposing counsel -> obligations -> dates -> a docket table.
# `run_chain` now uses deadline_checker.py, which takes the arithmetic away from the model.
DEADLINE_STEPS = [
    """List every obligation, request, or deadline in the text, one per line,
as 'who: what: when (exactly as written)'. Quote the timing words verbatim; do not compute dates yet.""",
    """For each line, compute a calendar date where the text gives enough to do so.
Show the arithmetic in brackets, e.g. [Nov 3 + 10 days]. If a date cannot be computed, write UNKNOWN and say what is missing.
Do not apply any court rule the text does not mention.""",
    """Sort the lines from earliest date to latest; UNKNOWN lines go last.""",
    """Format as a markdown table: | Due | Who | Obligation | Source words | Math |""",
]

LETTER = """
Dear Counsel,
Further to the case management conference held November 3, 2026, please note the following.
Plaintiff will serve supplemental interrogatory answers within 10 days of the conference.
We expect your client's document production no later than December 1, 2026.
Please provide three proposed deposition dates for your client within two weeks of this letter (dated November 5, 2026).
Expert reports remain due 60 days after the close of fact discovery, which the Court set for February 27, 2027.
Finally, we reserve the right to move to compel if the production is not received.
"""

# 2. Parallel: one draft argument, read by three different critics at once
ARGUMENT = """Defendant's motion to dismiss should be denied because the complaint alleges that
Defendant's foreman told Plaintiff the scaffold "had been inspected that morning," that no inspection
occurred, and that Plaintiff fell when a plank gave way. Those facts, accepted as true, state a claim."""

CRITICS = [
    "You are opposing counsel. Find the three weakest points in this argument and the strongest reply to each.",
    "You are a busy motion judge with 40 motions today. What, if anything, would make you stop reading? What one question would you ask at oral argument?",
    "You are a legal writing editor. Mark every sentence that could be shorter, vaguer word that could be more concrete, and any claim without a citation hook.",
]

# 3. Route: inbound client and counsel emails to the right desk
INTAKE_ROUTES = {
    "deadline": """You handle anything with a court or discovery deadline. Start with "DEADLINE:"
then state the date, the source of the date, and what must be filed or served. Flag if the date is not stated.""",
    "discovery": """You handle discovery requests, objections, and productions. Start with "DISCOVERY:"
then list what was requested, the response due date if stated, and possible objections to consider.""",
    "client": """You handle client relations. Start with "CLIENT:" then draft a short, plain-English reply
acknowledging the concern and listing next steps. Never promise an outcome.""",
    "billing": """You handle fees and invoices. Start with "BILLING:" then summarize the question and
which records the billing partner should pull.""",
}

EMAILS = [
    "Hi, I got your invoice but it lists two calls on Oct 14 I don't remember. Can someone explain? - M. Ruiz",
    "Counsel: attached is Plaintiff's Second Request for Production. Responses are due within 35 days of service.",
    "I'm really anxious about the deposition next week. What should I wear and what do I say if I don't remember something?",
]


def run_chain():
    """The checked version: the model only extracts, code verifies the quotes and counts the days."""
    from deadline_checker import read_letter, table
    print(table(read_letter(LETTER)))


def run_chain_unchecked():
    """The original cookbook-style chain, where the model does the arithmetic. Kept for comparison."""
    chain(LETTER, DEADLINE_STEPS)


def run_parallel():
    inputs = [f"Role: {critic}\n\nArgument:\n{ARGUMENT}" for critic in CRITICS]
    reviews = parallel("Review this argument from your assigned role.", inputs)
    for critic, review in zip(CRITICS, reviews):
        print(f"\n== {critic.split('.')[0]} ==\n{review}")


def run_route():
    for email in EMAILS:
        print(f"\n{'-' * 40}\n{email}\n")
        print(route(email, INTAKE_ROUTES, default="client"))


if __name__ == "__main__":
    which = sys.argv[1:] or ["chain", "parallel", "route"]
    for name in which:
        {"chain": run_chain, "chain-unchecked": run_chain_unchecked, "parallel": run_parallel, "route": run_route}[name]()
