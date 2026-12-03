from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Task:
    id: str
    type: str
    input: str
    expected: str | None = None  # only present on eval cases, never at runtime


@dataclass
class Answer:
    text: str
    tokens: int = 0


@dataclass
class Evidence:
    ok: bool
    detail: str


@dataclass
class Proposal:
    name: str
    markdown: str
    rationale: str


@dataclass
class Failure:
    task: Task
    got: str
    detail: str
