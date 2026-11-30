"""The three workflows from the cookbook: chain, parallel, route.

Each one trades extra calls (cost, latency) for a better answer:
  chain    - one task split into steps; each step's output feeds the next.
  parallel - one prompt run over many inputs at the same time.
  route    - one call picks which specialist prompt handles the input.
"""

from concurrent.futures import ThreadPoolExecutor

import util


def chain(input: str, prompts: list[str], verbose: bool = True) -> str:
    """Run prompts in order, passing each result into the next."""
    result = input
    for i, prompt in enumerate(prompts, 1):
        result = util.llm_call(f"{prompt}\nInput: {result}")
        if verbose:
            print(f"\nStep {i}:\n{result}")
    return result


def parallel(prompt: str, inputs: list[str], n_workers: int = 3) -> list[str]:
    """Run the same prompt over every input concurrently; results keep input order."""
    with ThreadPoolExecutor(max_workers=n_workers) as executor:
        futures = [executor.submit(util.llm_call, f"{prompt}\nInput: {x}") for x in inputs]
        return [f.result() for f in futures]


def route(input: str, routes: dict[str, str], default: str | None = None, verbose: bool = True) -> str:
    """Classify the input, then answer it with the matching specialist prompt.

    `default` names the route to use when the classifier answers with a name
    that is not in `routes` (the cookbook version raised KeyError there).
    """
    selector_prompt = f"""
Analyze the input and select the most appropriate team from these options: {list(routes.keys())}

First explain your reasoning, then provide your selection in this XML format:

<reasoning>
Brief explanation of why this input should go to a specific team.
Consider key terms, intent, and urgency.
</reasoning>

<selection>
The chosen team name
</selection>

Input: {input}""".strip()

    route_response = util.llm_call(selector_prompt, effort="low")
    reasoning = util.extract_xml(route_response, "reasoning").strip()
    route_key = util.extract_xml(route_response, "selection").strip().lower()

    if route_key not in routes:
        if default is None:
            raise ValueError(f"Classifier picked unknown route {route_key!r}; options were {list(routes)}")
        route_key = default

    if verbose:
        print(f"Routing analysis:\n{reasoning}\n\nSelected route: {route_key}")
    return util.llm_call(f"{routes[route_key]}\nInput: {input}")
