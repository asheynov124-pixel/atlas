import { useEffect, useState } from 'react';
import { BookOpen, Plug, Puzzle, Bot, LayoutTemplate, Trash2, Zap, Eye, Terminal, Globe, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, timeAgo } from '../../lib/api';
import { Badge, Button, Card, EmptyState, Modal, Spinner, Toggle, toast } from '../ui';

/** Everything installed from the Marketplace (or by hand), with enable/disable, test and remove. */
export function InstalledPanel({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [data, setData] = useState<any>(null);
  const [viewSkill, setViewSkill] = useState<{ dir: string; md: string; files: string[] } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [tools, setTools] = useState<Record<string, any[] | string>>({});

  const load = () =>
    api
      .get('/marketplace/installed')
      .then(setData)
      .catch((e) => toast(e.message, 'bad'));
  useEffect(() => {
    load();
  }, [refreshKey]);

  const toggle = async (key: string, enabled: boolean) => {
    await api.post(`/marketplace/installed/${encodeURIComponent(key)}/toggle`, { enabled });
    load();
  };
  const remove = async (key: string, label: string) => {
    if (!confirm(`Remove ${label}?`)) return;
    try {
      await api.del(`/marketplace/installed/${encodeURIComponent(key)}`);
      toast(`Removed ${label}`, 'good');
      load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };
  const test = async (id: string) => {
    setTesting(id);
    try {
      const r = await api.post(`/marketplace/mcp/${id}/test`);
      setTools((t) => ({ ...t, [id]: r.ok ? r.tools : r.error }));
      toast(r.ok ? `${r.tools.length} tools available` : r.error, r.ok ? 'good' : 'bad');
    } finally {
      setTesting(null);
    }
  };

  if (!data)
    return (
      <div className="py-10">
        <Spinner />
      </div>
    );
  const empty = !data.skills.length && !data.mcp.length && !data.plugins.length && !data.agents.length && !data.templates.length;
  if (empty) return <EmptyState icon={<Puzzle className="size-8" />} title="Nothing installed yet">Install a skill, MCP server, plugin, agent or template and it will show up here.</EmptyState>;

  const Head = ({ icon, title, n }: { icon: React.ReactNode; title: string; n: number }) => (
    <h3 className="mb-2 mt-6 flex items-center gap-2 text-sm font-semibold first:mt-0">
      {icon} {title} <span className="font-normal text-faint">({n})</span>
    </h3>
  );

  return (
    <div>
      {data.skills.length > 0 && (
        <>
          <Head icon={<BookOpen className="size-4 text-accent" />} title="Skills" n={data.skills.length} />
          <div className="grid gap-2 md:grid-cols-2">
            {data.skills.map((s: any) => (
              <Card key={s.dir} className="flex items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{s.name}</div>
                  <div className="line-clamp-2 text-xs text-mute">{s.description}</div>
                  {s.source && s.source.startsWith('http') && (
                    <a href={s.source} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-accent2">
                      source <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Toggle checked={s.enabled} onChange={(v) => toggle(`skill:${s.dir}`, v)} />
                  <Button size="sm" variant="ghost" onClick={() => api.get(`/marketplace/skills/${encodeURIComponent(s.dir)}`).then(setViewSkill)} title="View SKILL.md">
                    <Eye className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(`skill:${s.dir}`, s.name)} title="Remove">
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      {data.mcp.length > 0 && (
        <>
          <Head icon={<Plug className="size-4 text-accent" />} title="MCP servers" n={data.mcp.length} />
          <div className="grid gap-2 md:grid-cols-2">
            {data.mcp.map((s: any) => (
              <Card key={s.id} className="p-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-sm font-medium">
                      {s.transport === 'http' ? <Globe className="size-3.5 text-mute" /> : <Terminal className="size-3.5 text-mute" />}
                      {s.name}
                    </div>
                    <code className="mt-1 block truncate font-mono text-[11px] text-mute">{s.transport === 'http' ? s.url : [s.command, ...(s.args ?? [])].join(' ')}</code>
                    {(s.envKeys.length > 0 || s.headerKeys.length > 0) && <div className="mt-1 text-[11px] text-faint">Secrets set: {[...s.envKeys, ...s.headerKeys].join(', ')}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Toggle checked={s.enabled} onChange={(v) => toggle(`mcp:${s.id}`, v)} />
                    <Button size="sm" variant="ghost" onClick={() => test(s.id)} loading={testing === s.id} title="Start it and list tools">
                      <Zap className="size-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(`mcp:${s.id}`, s.name)} title="Remove">
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
                {tools[s.id] &&
                  (typeof tools[s.id] === 'string' ? (
                    <div className="mt-2 text-xs text-bad">{tools[s.id] as string}</div>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {(tools[s.id] as any[]).map((t) => (
                        <code key={t.name} title={t.description} className="rounded bg-panel2 px-1.5 py-0.5 font-mono text-[10.5px]">
                          {t.name}
                        </code>
                      ))}
                    </div>
                  ))}
              </Card>
            ))}
          </div>
        </>
      )}

      {data.plugins.length > 0 && (
        <>
          <Head icon={<Puzzle className="size-4 text-accent" />} title="Plugins" n={data.plugins.length} />
          <div className="grid gap-2 md:grid-cols-2">
            {data.plugins.map((p: any) => (
              <Card key={p.id} className="flex items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{p.meta.title ?? p.name}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {p.meta.skills?.length > 0 && <Badge>{p.meta.skills.length} skills</Badge>}
                    {p.meta.mcp?.length > 0 && <Badge>{p.meta.mcp.length} MCP</Badge>}
                    {p.meta.agents?.length > 0 && <Badge>{p.meta.agents.length} agents</Badge>}
                    <span className="text-[11px] text-faint">{timeAgo(p.created_at)}</span>
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => remove(p.id, p.meta.title ?? p.name)} title="Remove plugin and what it installed">
                  <Trash2 className="size-3.5" />
                </Button>
              </Card>
            ))}
          </div>
        </>
      )}

      {data.agents.length > 0 && (
        <>
          <Head icon={<Bot className="size-4 text-accent" />} title="Agent templates" n={data.agents.length} />
          <div className="grid gap-2 md:grid-cols-2">
            {data.agents.map((a: any) => (
              <Card key={a.id} className="flex items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{a.name}</div>
                  <div className="line-clamp-2 text-xs text-mute">{a.description}</div>
                </div>
                {a.agentId && (
                  <Link to={`/agents/${a.agentId}`} className="text-xs text-accent2">
                    Open
                  </Link>
                )}
                <Button size="sm" variant="ghost" onClick={() => remove(a.id, a.name)} title="Remove template">
                  <Trash2 className="size-3.5" />
                </Button>
              </Card>
            ))}
          </div>
        </>
      )}

      {data.templates.length > 0 && (
        <>
          <Head icon={<LayoutTemplate className="size-4 text-accent" />} title="Imported templates" n={data.templates.length} />
          <div className="grid gap-2 md:grid-cols-2">
            {data.templates.map((t: any) => (
              <Card key={t.id} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{t.name}</div>
                  <div className="text-[11px] text-faint">
                    {t.meta.framework} · {t.meta.files} files · {timeAgo(t.created_at)}
                  </div>
                </div>
                {t.meta.projectId && (
                  <Link to={`/build/${t.meta.projectId}`} className="text-xs text-accent2">
                    Open app
                  </Link>
                )}
              </Card>
            ))}
          </div>
        </>
      )}

      <Modal open={!!viewSkill} onClose={() => setViewSkill(null)} title={`SKILL.md — ${viewSkill?.dir}`} wide>
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed">{viewSkill?.md}</pre>
        {viewSkill && viewSkill.files.length > 1 && <div className="mt-3 text-xs text-faint">Files: {viewSkill.files.join(', ')}</div>}
      </Modal>
    </div>
  );
}
