"""File-based memory: transparent, append-only where it matters."""
from __future__ import annotations

import json
import time
from pathlib import Path


class Workspace:
    def __init__(self, root: Path | str):
        self.root = Path(root)
        self.runs = self.root / "runs"
        self.ledger_path = self.runs / "ledger.jsonl"
        self.knowledge = self.root / "knowledge.md"
        self.failure = self.root / "FAILURE.md"
        self.queues_path = self.root / "queues.json"
        self.evals_path = self.root / "evals" / "cases.json"

    def log(self, event: str, **data) -> None:
        self.runs.mkdir(parents=True, exist_ok=True)
        with self.ledger_path.open("a") as f:
            f.write(json.dumps({"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "event": event, **data}) + "\n")

    def events(self) -> list[dict]:
        if not self.ledger_path.exists():
            return []
        return [json.loads(l) for l in self.ledger_path.read_text().splitlines() if l.strip()]

    def note(self, path: Path, title: str, line: str) -> None:
        if not path.exists():
            path.write_text(f"# {title}\n\n")
        with path.open("a") as f:
            f.write(f"- [{time.strftime('%Y-%m-%d')}] {line}\n")


class Queues:
    """now / next / blocked / improve / recurring: the live momentum queues."""
    NAMES = ("now", "next", "blocked", "improve", "recurring")

    def __init__(self, ws: Workspace):
        self.ws = ws
        if ws.queues_path.exists():
            self.q = json.loads(ws.queues_path.read_text())
        else:
            self.q = {n: [] for n in self.NAMES}
            self.q["now"] = ["Prove one closed loop: goal -> verify -> memory -> lesson"]
            self.q["next"] = ["Run the Claude brain live against the eval suite",
                              "Add a real task domain with its own verifiers"]
            self.q["recurring"] = ["Re-run regression evals after every policy change"]

    def add(self, name: str, item: str) -> None:
        if item not in self.q[name]:
            self.q[name].append(item)

    def remove(self, name: str, item: str) -> None:
        if item in self.q[name]:
            self.q[name].remove(item)

    def save(self) -> None:
        self.ws.queues_path.write_text(json.dumps(self.q, indent=2))
