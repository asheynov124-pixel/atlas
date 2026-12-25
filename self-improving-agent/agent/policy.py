"""The thing that self-improves: a versioned policy = system prompt + skills.

Governance: the improver may only ever write `policy/skills/<name>.md`.
`system.md` is human-owned. Every commit snapshots the skills as they are on
disk, hand edits included, so any change can be rolled back. A rollback keeps a
copy of the skills it replaces in `policy/history/undone-<n>.json`.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

SKILL_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{2,48}$")
MAX_SKILL_CHARS = 1200


@dataclass(frozen=True)
class Policy:
    system: str
    skills: dict[str, str] = field(default_factory=dict)
    version: int = 0

    @classmethod
    def load(cls, root: Path) -> "Policy":
        pdir = Path(root) / "policy"
        system = (pdir / "system.md").read_text() if (pdir / "system.md").exists() else ""
        skills = {p.stem: p.read_text() for p in sorted((pdir / "skills").glob("*.md"))}
        vfile = pdir / "VERSION"
        return cls(system, skills, int(vfile.read_text()) if vfile.exists() else 0)

    def prompt(self) -> str:
        parts = [self.system.strip()]
        for name, md in self.skills.items():
            parts.append(f"## Skill: {name}\n{md.strip()}")
        return "\n\n".join(parts)

    def techniques(self) -> set[str]:
        """Technique ids named in skills. Only the offline test double reads these."""
        return {t for md in self.skills.values() for t in re.findall(r"^technique:\s*(\S+)", md, re.M)}

    def with_skill(self, name: str, markdown: str) -> "Policy":
        problem = self.check_skill(name, markdown)
        if problem:
            raise ValueError(problem)
        return Policy(self.system, {**self.skills, name: markdown}, self.version)

    def check_skill(self, name: str, markdown: str) -> str | None:
        if not SKILL_NAME.fullmatch(name):
            return f"illegal skill name {name!r}"
        if name in self.skills:
            return f"skill {name!r} already exists"
        if not markdown.strip() or len(markdown) > MAX_SKILL_CHARS:
            return f"skill must be 1..{MAX_SKILL_CHARS} chars"
        return None

    def commit(self, root: Path) -> "Policy":
        """Write this policy to disk as the next version, snapshotting the old one."""
        pdir = Path(root) / "policy"
        (pdir / "skills").mkdir(parents=True, exist_ok=True)
        (pdir / "history").mkdir(exist_ok=True)
        current = Policy.load(root)
        current._snapshot(pdir / "history" / f"v{current.version}.json")  # a person may have edited since
        for name, md in self.skills.items():
            (pdir / "skills" / f"{name}.md").write_text(md)
        new = Policy(self.system, self.skills, current.version + 1)
        (pdir / "VERSION").write_text(str(new.version))
        new._snapshot(pdir / "history" / f"v{new.version}.json")
        return new

    def _snapshot(self, path: Path) -> None:
        path.write_text(json.dumps({"version": self.version, "skills": self.skills}, indent=2))

    @staticmethod
    def rollback(root: Path) -> "Policy":
        pdir = Path(root) / "policy"
        cur = Policy.load(root)
        prev = pdir / "history" / f"v{cur.version - 1}.json"
        if cur.version == 0 or not prev.exists():
            raise RuntimeError("nothing to roll back to")
        snap = json.loads(prev.read_text())
        n = 1
        while (pdir / "history" / f"undone-{n}.json").exists():
            n += 1
        cur._snapshot(pdir / "history" / f"undone-{n}.json")
        for f in (pdir / "skills").glob("*.md"):
            f.unlink()
        for name, md in snap["skills"].items():
            (pdir / "skills" / f"{name}.md").write_text(md)
        (pdir / "VERSION").write_text(str(snap["version"]))
        return Policy.load(root)
