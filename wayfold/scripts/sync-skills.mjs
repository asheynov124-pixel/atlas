// Bundles your own uploaded Claude skills into Wayfold so the crew can run them.
// Usage: node scripts/sync-skills.mjs <synced-plugins-dir> [descriptions.json]
// The optional file holds plain-English descriptions, { "<skill id>": "What you get." }. They travel inside
// the encrypted pack, so later syncs keep them. Keep the file itself out of git.
//    or: node scripts/sync-skills.mjs --descriptions <descriptions.json>   (leaves the skills themselves alone)
// Writes src/lib/skills-pack.ts: the skills, encrypted, safe to commit to a public repo.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const src = process.argv[2];
const only = src === "--descriptions";
if (only ? !process.argv[3] : !src || !fs.existsSync(src)) {
  console.error("Pass the synced plugins folder, e.g. ~/.claude/plugins/synced/<id>");
  process.exit(1);
}

const PINNED = [
  "elephant-goldfish-planning", "meta-orchestrator", "reframe-engine", "judgment-ledger", "counterargument-auditor",
  "prose-apex", "ai-tells-linter", "plain-english-builder", "claim-provenance-audit", "venture-plan-builder",
  "ghost-opinion", "case-theory-engine",
];
const GROUPS = {
  "Think & plan": ["elephant-goldfish-planning", "meta-orchestrator", "reframe-engine", "judgment-ledger", "counterargument-auditor",
    "claim-provenance-audit", "board-director-factory", "director-scalia", "move-set", "venture-plan-builder", "graham-investment-workbench",
    "outline-builder", "skill-linter", "agent-guide-craft", "weekly-synthesis", "story-radar"],
  "Write & voice": ["prose-apex", "ai-tells-linter", "prose-scalia-sowell", "prose-voice-library", "voice-fingerprint", "first-draft-from-outline",
    "point-made", "point-made-pass", "evidence-standard-chapter", "textualist-interpreter", "canon-sweep"],
  "Build apps": ["plain-english-builder", "one-shot-build-package", "relay-build", "app-taste-quiz", "app-parts-assembler", "expo-app-from-spec",
    "game-idea-to-build-kit", "new-app", "ship", "phone-test", "live-map", "project-handoff", "foundry-agent-studio", "hermes-pocket-dev",
    "base44-portfolio-audit", "app-audit-to-launch-plan", "app-store-launch-kit", "shelf-gallery-patch", "sidebar-template-designer", "savee-fetch"],
  "Create & media": ["dark-story-episode-prompt", "true-crime-case-scout", "gameplay-capture-to-upload", "sim-battle-to-blender",
    "room-remodel-3d-renders", "photo-opening-mockup", "bannehr-twin-update"],
};
const groupOf = (id) => Object.entries(GROUPS).find(([, ids]) => ids.includes(id))?.[0] ?? "Litigation";
const PER_SKILL_MAX = 90_000;

function frontMatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  const lines = m[1].split("\n");
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v === ">" || v === ">-" || v === "|" || v === "|-") {
      const parts = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(" ");
    }
    meta[kv[1]] = v.replace(/^["']|["']$/g, "");
  }
  return { meta, body: text.slice(m[0].length) };
}

function blurb(desc) {
  const d = desc.replace(/\s+/g, " ").replace(/^(Use (this skill )?(when|whenever)[^.]*?(to|—)\s*)/i, "").trim();
  const first = d.split(/(?<=\.)\s/)[0];
  return (first.length > 150 ? first.slice(0, 147).trimEnd() + "…" : first).replace(/^./, (c) => c.toUpperCase());
}

function titleCase(id) {
  const small = new Set(["and", "to", "from", "of", "after", "a", "the"]);
  const caps = { nj: "NJ", msj: "MSJ", mtd: "MTD", sumf: "SUMF", ai: "AI", fl: "FL", "3d": "3D", dna: "DNA" };
  return id.split("-").map((w, i) => caps[w] ?? (i && small.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ");
}

// The key stays out of git:
// it lives in WAYFOLD_SKILLS_KEY (Vercel, sensitive) and in a local key file.
const keyFile = process.env.WAYFOLD_SKILLS_KEY_FILE || path.join(process.env.HOME || ".", ".wayfold-skills.key");
let keyHex = process.env.WAYFOLD_SKILLS_KEY || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, "utf8").trim() : "");
if (!/^[0-9a-f]{64}$/.test(keyHex)) {
  keyHex = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(keyFile, keyHex + "\n", { mode: 0o600 });
  console.log(`New key written to ${keyFile}. Set it as WAYFOLD_SKILLS_KEY in Vercel.`);
}
const outFile = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "src", "lib", "skills-pack.ts");

/** What's in the pack now. A key that can't open it stops here: packing with a different key signs every device out. */
function openPack() {
  if (!fs.existsSync(outFile)) return {};
  const raw = Buffer.from(fs.readFileSync(outFile, "utf8").match(/"([A-Za-z0-9+/=]+)"/)[1], "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(-16));
  try {
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()])));
  } catch {
    console.error("This key doesn't open the current pack. Nothing was changed.");
    process.exit(1);
  }
}
const old = openPack();

const index = only ? old.index : [];
const bodies = only ? { ...old.bodies } : {};
for (const metaFile of (only ? [] : fs.readdirSync(src)).filter((f) => f.endsWith(".meta.json"))) {
  const kind = JSON.parse(fs.readFileSync(path.join(src, metaFile), "utf8")).marketplace_kind;
  if (kind !== "account_uploads") continue;
  const skillsDir = path.join(src, metaFile.replace(/\.meta\.json$/, ""), "skills");
  if (!fs.existsSync(skillsDir)) continue;
  for (const id of fs.readdirSync(skillsDir)) {
    const dir = path.join(skillsDir, id);
    const skillMd = path.join(dir, "SKILL.md");
    if (!fs.existsSync(skillMd)) continue;
    const { meta, body } = frontMatter(fs.readFileSync(skillMd, "utf8"));
    let text = body.trim();
    // Reference docs ride along; scripts, templates and images don't (Wayfold can't run them).
    const extras = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (!["templates", "scripts"].includes(e.name)) walk(p); }
        else if (e.name.endsWith(".md") && p !== skillMd) extras.push(p);
      }
    };
    walk(dir);
    for (const p of extras.sort()) {
      const add = `\n\n<reference file="${path.relative(dir, p)}">\n${fs.readFileSync(p, "utf8").trim()}\n</reference>`;
      if (text.length + add.length > PER_SKILL_MAX) continue;
      text += add;
    }
    index.push({ id, name: titleCase(meta.name || id), blurb: blurb(meta.description || ""), group: groupOf(id), pinned: PINNED.includes(id) });
    bodies[id] = text;
  }
}
index.sort((a, b) => a.name.localeCompare(b.name));

const plain = { ...(old.plain ?? {}), ...(process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], "utf8")) : {}) };
for (const s of index) s.blurb = plain[s.id] ?? s.blurb;

// Encrypt the whole pack so it can sit in a public repo.
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
const packed = zlib.gzipSync(JSON.stringify({ index, bodies, plain }), { level: 9 });
const enc = Buffer.concat([iv, cipher.update(packed), cipher.final(), cipher.getAuthTag()]).toString("base64");
fs.writeFileSync(outFile,
  "// Your skills, encrypted (AES-256-GCM). Regenerate with: npm run sync-skills -- <synced-plugins-dir>\n" +
  "// Unreadable without WAYFOLD_SKILLS_KEY, which is never committed.\n" +
  `export const SKILLS_PACK = "${enc}";\n`);
const kb = Math.round(Object.values(bodies).reduce((n, b) => n + b.length, 0) / 1024);
console.log(`Bundled ${index.length} skills (${kb} KB of instructions, ${Math.round(enc.length / 1024)} KB encrypted).`);
const had = Object.keys(old.bodies ?? {});
const names = (list) => `${list.length}${list.length ? ` (${list.join(", ")})` : ""}`;
console.log(`Added: ${names(index.map((k) => k.id).filter((id) => !had.includes(id)))}. Removed: ${names(had.filter((id) => !bodies[id]))}. Changed instructions: ${names(had.filter((id) => bodies[id] && bodies[id] !== old.bodies[id]))}.`);
console.log(`Plain-English descriptions: ${index.filter((k) => plain[k.id]).length} of ${index.length}.`);
