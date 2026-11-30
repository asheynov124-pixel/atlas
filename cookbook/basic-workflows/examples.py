"""The cookbook's own three examples. Run: python examples.py [chain|parallel|route]"""

import sys

from workflows import chain, parallel, route

# 1. Chain: raw report -> numbers -> percentages -> sorted -> markdown table
DATA_PROCESSING_STEPS = [
    """Extract only the numerical values and their associated metrics from the text.
Format each as 'value: metric' on a new line.
Example format:
92: customer satisfaction
45%: revenue growth""",
    """Convert all numerical values to percentages where possible.
If not a percentage or points, convert to decimal (e.g., 92 points -> 92%).
Keep one number per line.
Example format:
92%: customer satisfaction
45%: revenue growth""",
    """Sort all lines in descending order by numerical value.
Keep the format 'value: metric' on each line.
Example:
92%: customer satisfaction
87%: employee satisfaction""",
    """Format the sorted data as a markdown table with columns:
| Metric | Value |
|:--|--:|
| Customer Satisfaction | 92% |""",
]

REPORT = """
Q3 Performance Summary:
Our customer satisfaction score rose to 92 points this quarter.
Revenue grew by 45% compared to last year.
Market share is now at 23% in our primary market.
Customer churn decreased to 5% from 8%.
New user acquisition cost is $43 per user.
Product adoption rate increased to 78%.
Employee satisfaction is at 87 points.
Operating margin improved to 34%.
"""

# 2. Parallel: the same impact analysis for four stakeholder groups at once
STAKEHOLDERS = [
    "Customers:\n- Price sensitive\n- Want better tech\n- Environmental concerns",
    "Employees:\n- Job security worries\n- Need new skills\n- Want clear direction",
    "Investors:\n- Expect growth\n- Want cost control\n- Risk concerns",
    "Suppliers:\n- Capacity constraints\n- Price pressures\n- Tech transitions",
]
IMPACT_PROMPT = """Analyze how market changes will impact this stakeholder group.
Provide specific impacts and recommended actions.
Format with clear sections and priorities."""

# 3. Route: support tickets to billing / technical / account / product
SUPPORT_ROUTES = {
    "billing": """You are a billing support specialist. Follow these guidelines:
1. Always start with "Billing Support Response:"
2. First acknowledge the specific billing issue
3. Explain any charges or discrepancies clearly
4. List concrete next steps with timeline
5. End with payment options if relevant
Keep responses professional but friendly.""",
    "technical": """You are a technical support engineer. Follow these guidelines:
1. Always start with "Technical Support Response:"
2. List exact steps to resolve the issue
3. Include system requirements if relevant
4. Provide workarounds for common problems
5. End with escalation path if needed
Use clear, numbered steps and technical details.""",
    "account": """You are an account security specialist. Follow these guidelines:
1. Always start with "Account Support Response:"
2. Prioritize account security and verification
3. Provide clear steps for account recovery/changes
4. Include security tips and warnings
5. Set clear expectations for resolution time
Maintain a serious, security-focused tone.""",
    "product": """You are a product specialist. Follow these guidelines:
1. Always start with "Product Support Response:"
2. Focus on feature education and best practices
3. Include specific examples of usage
4. Link to relevant documentation sections
5. Suggest related features that might help
Be educational and encouraging in tone.""",
}

TICKETS = [
    """Subject: Can't access my account
Message: Hi, I've been trying to log in for the past hour but keep getting an 'invalid password' error.
I'm sure I'm using the right password. Can you help me regain access? This is urgent as I need to
submit a report by end of day.
- John""",
    """Subject: Unexpected charge on my card
Message: Hello, I just noticed a charge of $49.99 on my credit card from your company, but I thought
I was on the $29.99 plan. Can you explain this charge and adjust it if it's a mistake?
Thanks,
Sarah""",
    """Subject: How to export data?
Message: I need to export all my project data to Excel. I've looked through the docs but can't
figure out how to do a bulk export. Is this possible? If so, could you walk me through the steps?
Best regards,
Mike""",
]


def run_chain():
    print("Input text:", REPORT)
    chain(REPORT, DATA_PROCESSING_STEPS)


def run_parallel():
    for result in parallel(IMPACT_PROMPT, STAKEHOLDERS):
        print(result, "+" * 80, sep="\n")


def run_route():
    for i, ticket in enumerate(TICKETS, 1):
        print(f"\nTicket {i}:\n{'-' * 40}\n{ticket}\n")
        print(route(ticket, SUPPORT_ROUTES, default="technical"), "+" * 80, sep="\n")


if __name__ == "__main__":
    which = sys.argv[1:] or ["chain", "parallel", "route"]
    for name in which:
        {"chain": run_chain, "parallel": run_parallel, "route": run_route}[name]()
