import { useState } from 'react';
import { GitBranch, Plug } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Field, Input, Modal, Select, Tabs, Textarea, toast } from '../ui';
import type { ItemType, MarketItem } from './types';

/**
 * Two escape hatches: paste any GitHub URL (type auto-detected, then the normal review flow),
 * or register an MCP server by command / URL.
 */
export function AddManually({ open, onClose, onInspect, onAdded }: { open: boolean; onClose: () => void; onInspect: (item: MarketItem) => void; onAdded: () => void }) {
  const [tab, setTab] = useState<'url' | 'mcp'>('url');
  const [url, setUrl] = useState('');
  const [hint, setHint] = useState<'' | ItemType>('');
  const [busy, setBusy] = useState(false);
  const [mcp, setMcp] = useState({ name: '', transport: 'stdio', command: 'npx', args: '', url: '', env: '' });

  const inspect = async () => {
    setBusy(true);
    try {
      const r = await api.post('/marketplace/inspect', { url, type: hint || undefined });
      onClose();
      onInspect(r.item);
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  const addMcp = async () => {
    setBusy(true);
    try {
      const env: Record<string, string> = {};
      for (const line of mcp.env.split('\n')) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (m) env[m[1]] = m[2];
      }
      const r = await api.post('/marketplace/mcp', {
        name: mcp.name,
        transport: mcp.transport,
        command: mcp.command,
        args: mcp.args,
        url: mcp.url,
        ...(mcp.transport === 'http' ? { headers: env } : { env }),
      });
      toast(r.testError ? `Saved “${r.name}”, but it failed to start: ${r.testError}` : `Added “${r.name}” with ${r.tools.length} tools`, r.testError ? 'bad' : 'good');
      onAdded();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add manually">
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'url', label: 'From a GitHub URL', icon: <GitBranch className="size-3.5" /> },
          { id: 'mcp', label: 'MCP server', icon: <Plug className="size-3.5" /> },
        ]}
      />
      {tab === 'url' ? (
        <div className="space-y-3">
          <Field label="GitHub URL" hint="A repo, or a folder link (…/tree/main/skills/pdf). We’ll detect whether it’s a template, skill, MCP server, plugin or agent and show you exactly what installing it would do.">
            <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo" onKeyDown={(e) => e.key === 'Enter' && url && inspect()} />
          </Field>
          <Field label="Treat as">
            <Select value={hint} onChange={(e) => setHint(e.target.value as any)}>
              <option value="">Auto-detect</option>
              <option value="template">Template / app</option>
              <option value="skill">Skill</option>
              <option value="mcp">MCP server</option>
              <option value="plugin">Plugin</option>
              <option value="agent">Agent(s)</option>
            </Select>
          </Field>
          <div className="flex justify-end">
            <Button variant="primary" onClick={inspect} loading={busy} disabled={!url}>
              Review
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Name">
            <Input value={mcp.name} onChange={(e) => setMcp({ ...mcp, name: e.target.value })} placeholder="my-server" />
          </Field>
          <Field label="Transport">
            <Select value={mcp.transport} onChange={(e) => setMcp({ ...mcp, transport: e.target.value })}>
              <option value="stdio">Local command (stdio)</option>
              <option value="http">Remote URL (Streamable HTTP)</option>
            </Select>
          </Field>
          {mcp.transport === 'stdio' ? (
            <div className="grid grid-cols-[110px_1fr] gap-2">
              <Field label="Command">
                <Input value={mcp.command} onChange={(e) => setMcp({ ...mcp, command: e.target.value })} />
              </Field>
              <Field label="Arguments">
                <Input value={mcp.args} onChange={(e) => setMcp({ ...mcp, args: e.target.value })} placeholder="-y @scope/server" />
              </Field>
            </div>
          ) : (
            <Field label="URL">
              <Input value={mcp.url} onChange={(e) => setMcp({ ...mcp, url: e.target.value })} placeholder="https://example.com/mcp" />
            </Field>
          )}
          <Field label={mcp.transport === 'http' ? 'Headers (one per line, Name=value)' : 'Environment (one per line, NAME=value)'} hint="Stored encrypted. API keys are never shared with other servers.">
            <Textarea rows={3} value={mcp.env} onChange={(e) => setMcp({ ...mcp, env: e.target.value })} placeholder={mcp.transport === 'http' ? 'Authorization=Bearer …' : 'API_KEY=…'} className="font-mono text-xs" />
          </Field>
          <p className="text-xs text-warn">A local command runs on this machine with your user’s permissions. Only add servers you trust.</p>
          <div className="flex justify-end">
            <Button variant="primary" onClick={addMcp} loading={busy} disabled={!mcp.name || (mcp.transport === 'http' ? !mcp.url : !mcp.command)}>
              Add & test
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
