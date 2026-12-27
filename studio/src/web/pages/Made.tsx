import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LayoutGrid, Pencil, Search } from 'lucide-react';
import type { LibraryResponse, Made as Item } from '../../server/library';
import { api, dollars, money } from '../lib/api';
import { useSpendLimit } from '../lib/store';
import { Button, EmptyState, Input, Modal, PageHeader, Spinner, cx, toast } from '../components/ui';
import { MadeRow } from '../components/made/Row';
import { filtersFor, pick, type Filter, type Order } from '../components/made/words';

/** Everything made in Atlas, in one place, with what each thing cost. */
export default function Made() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<LibraryResponse | null>(null);
  const [failed, setFailed] = useState('');
  const [search, setSearch] = useState('');
  const [renaming, setRenaming] = useState<Item | null>(null);
  const filter = (params.get('show') ?? 'all') as Filter;
  const order: Order = params.get('sort') === 'cost' ? 'cost' : 'new';
  const limit = useSpendLimit('/made');
  const load = () => {
    setFailed('');
    api.get<LibraryResponse>('/library').then(setData, (e) => setFailed((e as Error).message));
  };
  useEffect(load, []);
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  const shown = data ? pick(data.items, filter, order, search) : [];
  const sum = shown.reduce((t, m) => t + m.spentUsd, 0);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Everything you made" subtitle="Every app, race, document, answer and agent, and what each one cost." icon={<LayoutGrid className="size-5" />} />
      {failed ? (
        <EmptyState title="Your list couldn’t be loaded" action={<Button onClick={load}>Try again</Button>}>
          {failed}
        </EmptyState>
      ) : !data ? (
        <div className="grid place-items-center py-16">
          <Spinner />
        </div>
      ) : !data.items.length ? (
        <EmptyState icon={<LayoutGrid className="size-8" />} title="Nothing yet" action={<Link to="/" className="inline-flex min-h-11 items-center font-medium text-accent">Make something</Link>}>
          Whatever you make shows up here.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm">
            <b className="font-semibold">{money(data.monthUsd)}</b> spent this month{limit?.on && <span className="text-mute"> of your {dollars(limit.usd)} limit</span>}.{' '}
            <Link to="/settings#spend" className="inline-flex min-h-11 items-center font-medium text-accent">
              Change limit
            </Link>
          </p>
          <label className="relative mt-2 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mute" aria-hidden />
            <Input type="search" aria-label="Search everything you made" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} className="h-11 pl-9 text-base" />
          </label>
          <div role="group" aria-label="Show" className="mt-3 flex flex-wrap gap-2">
            {filtersFor(data.items).map((f) => (
              <Choice key={f.id} on={filter === f.id} onClick={() => set('show', f.id === 'all' ? null : f.id)}>
                {f.label}
              </Choice>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
            <span className="text-sm text-mute" role="status">
              {shown.length} {shown.length === 1 ? 'thing' : 'things'}, {money(sum)} in all
            </span>
            <div role="group" aria-label="Order" className="flex gap-1">
              <Choice on={order === 'new'} onClick={() => set('sort', null)}>
                Newest
              </Choice>
              <Choice on={order === 'cost'} onClick={() => set('sort', 'cost')}>
                Cost the most
              </Choice>
            </div>
          </div>
          {shown.length ? (
            <ul className="mt-1 divide-y divide-line">
              {shown.map((m) => (
                <MadeRow
                  key={m.key}
                  made={m}
                  usd={m.spentUsd}
                  detail
                  action={
                    m.projectId && (
                      <button type="button" onClick={() => setRenaming(m)} aria-label={`Rename ${m.name}`} className="grid size-11 shrink-0 place-items-center rounded-lg text-mute hover:text-ink">
                        <Pencil className="size-4" />
                      </button>
                    )
                  }
                />
              ))}
            </ul>
          ) : (
            <p className="py-10 text-center text-sm text-mute">Nothing matches that.</p>
          )}
          <p className="mt-4 text-xs text-mute">Amounts are estimates, so they can differ from the monthly total by a few cents.</p>
        </>
      )}
      {renaming && (
        <Rename
          item={renaming}
          onClose={() => setRenaming(null)}
          onDone={() => {
            setRenaming(null);
            load();
          }}
        />
      )}
    </div>
  );
}

const Choice = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cx('min-h-11 rounded-xl border px-3.5 text-sm', on ? 'border-accent/50 bg-accent/10 font-medium' : 'border-line text-mute hover:text-ink')}>
    {children}
  </button>
);

function Rename({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/projects/${item.projectId}`, { name: name.trim() });
      onDone();
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Rename this app">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save();
        }}
        className="space-y-3"
      >
        {item.detail && <p className="text-sm text-mute">{item.detail}</p>}
        <Input autoFocus aria-label="Name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="h-11 text-base" />
        <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!name.trim()} className="w-full">
          Save
        </Button>
      </form>
    </Modal>
  );
}
