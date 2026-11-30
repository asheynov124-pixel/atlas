"""Helpers shared by the workflows: one model call, and an XML-tag extractor.

Ported from the Claude Cookbook's patterns/agents/util.py, with four changes:
  * the client is built lazily, so importing this file never crashes without a key;
  * the model is Claude Opus 5.5 with effort set explicitly (its default is "medium");
  * refusals fall back server-side to another model instead of failing silently;
  * a refused or truncated answer raises instead of returning half a string.
"""

import os
import re

import anthropic

MODEL = os.environ.get("WORKFLOW_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("WORKFLOW_EFFORT", "medium")

_client = None


def _get_client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        # Resolves ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / an `ant auth login` profile.
        _client = anthropic.Anthropic()
    return _client


def llm_call(prompt: str, system_prompt: str = "", model: str = MODEL, effort: str = EFFORT) -> str:
    """Send one user prompt to Claude and return the text of the reply."""
    kwargs = dict(
        model=model,
        max_tokens=16000,
        messages=[{"role": "user", "content": prompt}],
        output_config={"effort": effort},
        # If a safety classifier declines, the API re-runs the request on a
        # fallback model chosen by refusal category, inside the same call.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    if system_prompt:
        kwargs["system"] = system_prompt

    response = _get_client().beta.messages.create(**kwargs)

    if response.stop_reason == "refusal":
        raise RuntimeError(f"Model declined the request: {response.stop_details}")
    if response.stop_reason == "max_tokens":
        raise RuntimeError("Reply hit max_tokens and was cut off.")
    return "".join(block.text for block in response.content if block.type == "text")


def extract_xml(text: str, tag: str) -> str:
    """Return the contents of <tag>...</tag> in text, or "" if the tag is absent."""
    match = re.search(f"<{tag}>(.*?)</{tag}>", text, re.DOTALL)
    return match.group(1) if match else ""
