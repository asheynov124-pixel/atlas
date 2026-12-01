import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config.js';
import { all } from '../db.js';
import type { Tool } from './loop.js';
import { resolveInside } from '../util.js';

/**
 * Agent Skills: folders with a SKILL.md (YAML front matter: name, description) plus any
 * supporting files. Installed from GitHub via the Marketplace or written by hand.
 * Agents see only names + descriptions up front and load a skill's full instructions on
 * demand — the same progressive-disclosure design Claude uses, so 200 installed skills
 * don't cost 200 skills' worth of tokens.
 */
export interface SkillMeta {
  name: string;
  description: string;
  dir: string;
  source?: string;
  enabled: boolean;
}

export function parseFrontMatter(md: string): { meta: Record<string, string>; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  let key = '';
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      key = kv[1];
      meta[key] = kv[2].replace(/^["']|["']$/g, '').trim();
    } else if (key && /^\s+/.test(line)) {
      meta[key] = `${meta[key]} ${line.trim()}`.trim();
    }
  }
  return { meta, body: m[2] };
}

export function listSkills(): SkillMeta[] {
  if (!fs.existsSync(paths.skills)) return [];
  const disabled = new Set(
    all<{ name: string }>("SELECT name FROM installs WHERE kind = 'skill' AND enabled = 0").map((r) => r.name),
  );
  const sources = new Map(all<{ name: string; source: string }>("SELECT name, source FROM installs WHERE kind = 'skill'").map((r) => [r.name, r.source]));
  const out: SkillMeta[] = [];
  for (const d of fs.readdirSync(paths.skills, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const file = path.join(paths.skills, d.name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const { meta } = parseFrontMatter(fs.readFileSync(file, 'utf8'));
    out.push({
      name: meta.name || d.name,
      description: meta.description || '(no description)',
      dir: d.name,
      source: sources.get(d.name),
      enabled: !disabled.has(d.name),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function skillsPrompt(filter?: string[]): string {
  const skills = listSkills().filter((s) => s.enabled && (!filter || filter.includes(s.dir)));
  if (!skills.length) return '';
  return [
    '## Skills',
    'You have specialised skills available. When a task matches a skill, call load_skill with its name BEFORE doing the task and follow its instructions.',
    ...skills.map((s) => `- ${s.dir}: ${s.description}`),
  ].join('\n');
}

export function skillTools(filter?: string[]): Tool[] {
  const allowed = () => listSkills().filter((s) => s.enabled && (!filter || filter.includes(s.dir)));
  if (!allowed().length) return [];
  return [
    {
      readOnly: true,
      def: {
        name: 'load_skill',
        description: 'Load the full instructions of an installed skill by name. Optionally read a supporting file inside the skill folder.',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' }, file: { type: 'string', description: 'Optional file inside the skill, e.g. reference.md' } },
          required: ['name'],
        },
      },
      async run({ name, file }) {
        const s = allowed().find((x) => x.dir === name || x.name === name);
        if (!s) return { content: `No skill named "${name}". Available: ${allowed().map((x) => x.dir).join(', ')}`, isError: true };
        const root = path.join(paths.skills, s.dir);
        const target = resolveInside(root, file ?? 'SKILL.md');
        if (!fs.existsSync(target)) return { content: `No file ${file} in skill ${s.dir}`, isError: true };
        const body = fs.readFileSync(target, 'utf8');
        const extras = fs.readdirSync(root).filter((f) => f !== 'SKILL.md');
        return `${body}${!file && extras.length ? `\n\n(Supporting files in this skill: ${extras.join(', ')})` : ''}`;
      },
    },
  ];
}
