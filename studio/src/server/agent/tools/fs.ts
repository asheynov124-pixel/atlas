import fs from 'node:fs';
import path from 'node:path';
import type { Tool } from '../loop.js';
import { resolveInside } from '../../util.js';

const IGNORED = new Set(['node_modules', '.git', 'dist', '.next', '.cache', '.atlas']);
const TEXT_LIMIT = 400_000;

export function walk(root: string, max = 2000): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    if (out.length >= max) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (IGNORED.has(e.name) || e.name === '.DS_Store') continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) visit(abs);
      else if (e.isFile()) out.push(path.relative(root, abs).split(path.sep).join('/'));
      if (out.length >= max) return;
    }
  };
  if (fs.existsSync(root)) visit(root);
  return out;
}

function isBinary(buf: Buffer) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/**
 * Workspace file tools. Every path goes through `resolveInside`, so a model can't read or
 * write outside its project — not with `../`, not with an absolute path, not via a symlink.
 */
export function fsTools(root: string, opts: { readOnly?: boolean; onWrite?: (rel: string, kind: 'write' | 'delete') => void } = {}): Tool[] {
  const tools: Tool[] = [
    {
      readOnly: true,
      def: {
        name: 'list_files',
        description: 'List files in the project (relative paths). Skips node_modules, .git and build output.',
        schema: { type: 'object', properties: { dir: { type: 'string', description: 'Optional sub-directory' } } },
      },
      async run({ dir }) {
        const base = dir ? resolveInside(root, dir) : root;
        const files = walk(base).map((f) => (dir ? `${dir.replace(/\/$/, '')}/${f}` : f));
        return files.length ? files.join('\n') : '(no files)';
      },
    },
    {
      readOnly: true,
      def: {
        name: 'read_file',
        description: 'Read a text file. Optionally a 1-based line range. Output has line numbers.',
        schema: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            start_line: { type: 'integer' },
            end_line: { type: 'integer' },
          },
          required: ['path'],
        },
      },
      async run({ path: rel, start_line, end_line }) {
        const abs = resolveInside(root, rel);
        if (!fs.existsSync(abs)) return { content: `File not found: ${rel}`, isError: true };
        const buf = fs.readFileSync(abs);
        if (isBinary(buf)) return `(binary file, ${buf.length} bytes)`;
        const lines = buf.toString('utf8').slice(0, TEXT_LIMIT).split('\n');
        const s = Math.max(1, start_line ?? 1);
        const e = Math.min(lines.length, end_line ?? lines.length);
        return lines
          .slice(s - 1, e)
          .map((l, i) => `${String(s + i).padStart(4)}  ${l}`)
          .join('\n');
      },
    },
    {
      readOnly: true,
      def: {
        name: 'search_files',
        description: 'Search file contents with a regular expression. Returns path:line: text matches.',
        schema: {
          type: 'object',
          properties: { pattern: { type: 'string' }, glob: { type: 'string', description: 'Optional filename filter, e.g. ".tsx"' } },
          required: ['pattern'],
        },
      },
      async run({ pattern, glob }) {
        let re: RegExp;
        try {
          re = new RegExp(pattern, 'i');
        } catch {
          return { content: 'Invalid regular expression', isError: true };
        }
        const hits: string[] = [];
        for (const f of walk(root)) {
          if (glob && !f.endsWith(glob.replace(/^\*/, ''))) continue;
          const buf = fs.readFileSync(path.join(root, f));
          if (isBinary(buf)) continue;
          buf
            .toString('utf8')
            .split('\n')
            .forEach((line, i) => {
              if (hits.length < 200 && re.test(line)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 200)}`);
            });
        }
        return hits.length ? hits.join('\n') : 'No matches.';
      },
    },
  ];
  if (opts.readOnly) return tools;

  tools.push(
    {
      def: {
        name: 'write_file',
        description: 'Create or overwrite a file with the full contents. Creates folders as needed. Prefer edit_file for small changes to existing files.',
        schema: {
          type: 'object',
          properties: { path: { type: 'string' }, content: { type: 'string', description: 'Complete file contents' } },
          required: ['path', 'content'],
        },
      },
      async run({ path: rel, content }) {
        const abs = resolveInside(root, rel);
        const existed = fs.existsSync(abs);
        const before = existed ? fs.readFileSync(abs, 'utf8') : '';
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content);
        opts.onWrite?.(rel, 'write');
        const lines = content.split('\n').length;
        return {
          content: `${existed ? 'Updated' : 'Created'} ${rel} (${lines} lines)`,
          display: { kind: 'file', path: rel, action: existed ? 'update' : 'create', lines, before: before.slice(0, 20000), after: content.slice(0, 20000) },
        };
      },
    },
    {
      def: {
        name: 'edit_file',
        description:
          'Replace an exact, unique snippet in a file. old_string must match the file exactly (including whitespace) and appear once, unless replace_all is true.',
        schema: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            old_string: { type: 'string' },
            new_string: { type: 'string' },
            replace_all: { type: 'boolean' },
          },
          required: ['path', 'old_string', 'new_string'],
        },
      },
      async run({ path: rel, old_string, new_string, replace_all }) {
        const abs = resolveInside(root, rel);
        if (!fs.existsSync(abs)) return { content: `File not found: ${rel}`, isError: true };
        const src = fs.readFileSync(abs, 'utf8');
        const count = old_string ? src.split(old_string).length - 1 : 0;
        if (count === 0) return { content: `old_string not found in ${rel}. Read the file and copy the text exactly.`, isError: true };
        if (count > 1 && !replace_all)
          return { content: `old_string appears ${count} times in ${rel}. Add surrounding context to make it unique, or set replace_all.`, isError: true };
        const next = replace_all ? src.split(old_string).join(new_string) : src.replace(old_string, () => new_string);
        fs.writeFileSync(abs, next);
        opts.onWrite?.(rel, 'write');
        return {
          content: `Edited ${rel} (${count} replacement${count > 1 ? 's' : ''})`,
          display: { kind: 'edit', path: rel, before: old_string.slice(0, 8000), after: new_string.slice(0, 8000) },
        };
      },
    },
    {
      def: {
        name: 'delete_file',
        description: 'Delete a file.',
        schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      },
      async run({ path: rel }) {
        const abs = resolveInside(root, rel);
        if (!fs.existsSync(abs)) return { content: `Not found: ${rel}`, isError: true };
        if (abs === root) return { content: 'Refusing to delete the workspace root.', isError: true };
        fs.rmSync(abs, { recursive: true, force: true });
        opts.onWrite?.(rel, 'delete');
        return { content: `Deleted ${rel}`, display: { kind: 'file', path: rel, action: 'delete' } };
      },
    },
  );
  return tools;
}
