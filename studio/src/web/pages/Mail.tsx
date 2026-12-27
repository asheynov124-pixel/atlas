import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarSearch, Mail as Envelope, Paperclip, Reply as ReplyIcon, Search } from 'lucide-react';
import { MAIL, type Agenda, type DatesResponse, type MailList, type MailMessage, type MailStatus } from '../../server/mail/types';
import { api } from '../lib/api';
import { spendChanged } from '../lib/store';
import { Button, EmptyState, Input, PageHeader, Select, Spinner, Tabs, cx, toast } from '../components/ui';
import { Connect } from '../components/mail/Connect';
import { Dates } from '../components/mail/Dates';
import { Reply } from '../components/mail/Reply';
import { byDay, sayDay, sayTime, whenSent, zone } from '../components/mail/words';

/** Your email and calendar. Read, draft, find dates. Nothing is sent or added without a tap. */
export default function Mail() {
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [failed, setFailed] = useState('');
  const [params, setParams] = useSearchParams();
  const open = params.get('open');
  const tab = params.get('tab') === 'calendar' ? 'calendar' : 'inbox';
  const load = () => {
    setFailed('');
    api.get<MailStatus>('/mail').then(setStatus, (e) => setFailed((e as Error).message));
  };
  useEffect(load, []);
  // An email opens at its top, and going back returns to the same place in the list. The page's own area scrolls, not the window.
  const place = useRef(0);
  const area = () => document.querySelector('main');
  useLayoutEffect(() => {
    area()?.scrollTo(0, open ? 0 : place.current);
  }, [open]);
  const show = (id: string) => {
    place.current = area()?.scrollTop ?? 0;
    setParams({ open: id });
  };
  const leave = async () => {
    if (!confirm('Disconnect this account? Atlas forgets the password. Your emails aren’t touched.')) return;
    try {
      setStatus(await api.del<MailStatus>('/mail/account'));
      setParams({});
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };
  if (failed) return <EmptyState title="Your email couldn’t be loaded" action={<Button onClick={load}>Try again</Button>}>{failed}</EmptyState>;
  if (!status) return <div className="grid place-items-center py-20"><Spinner /></div>;
  return (
    <div className="mx-auto max-w-3xl">
      {!open && <PageHeader title="Email and calendar" subtitle={status.account?.email} icon={<Envelope className="size-5" />} />}
      {!status.account ? (
        <Connect onDone={setStatus} />
      ) : (
        <>
          {/* Kept in place behind an open email, so going back finds the same list. */}
          <div hidden={!!open}>
            {status.calendar && <Tabs value={tab} onChange={(t) => setParams(t === 'calendar' ? { tab: t } : {})} tabs={[{ id: 'inbox', label: 'Inbox' }, { id: 'calendar', label: 'Next two weeks' }]} className="mb-4" />}
            {tab === 'calendar' && status.calendar ? <Calendar status={status} onStatus={setStatus} /> : <Inbox status={status} onOpen={show} />}
            <button type="button" onClick={leave} className="mt-8 min-h-11 text-sm text-mute hover:text-ink">
              Disconnect {status.account.email}
            </button>
          </div>
          {open && <Message key={open} id={open} status={status} onBack={() => setParams({})} />}
        </>
      )}
    </div>
  );
}

function Inbox({ status, onOpen }: { status: MailStatus; onOpen: (id: string) => void }) {
  const [list, setList] = useState<MailList | null>(null);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [found, setFound] = useState<DatesResponse | null>(null);
  const [finding, setFinding] = useState(false);
  const latest = useRef(0);
  const load = useCallback(async (words: string, after?: MailList) => {
    const mine = ++latest.current;
    setBusy(true);
    setFailed('');
    try {
      const r = await api.get<MailList>(`/mail/messages?search=${encodeURIComponent(words)}${after?.more ? `&before=${after.more}` : ''}`);
      // A slow answer to an earlier search is no longer wanted.
      if (mine === latest.current) setList(after ? { items: [...after.items, ...r.items], more: r.more } : r);
    } catch (e) {
      if (mine === latest.current) setFailed((e as Error).message);
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, []);
  useEffect(() => void load(''), [load]);
  const some = list?.items.slice(0, MAIL.scan) ?? [];
  const find = async () => {
    setFinding(true);
    try {
      setFound(await api.post<DatesResponse>('/mail/dates', { ids: some.map((m) => m.id), tz: zone() }));
      spendChanged();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setFinding(false);
    }
  };
  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(typed.trim());
          setFound(null);
          load(typed.trim());
        }}
        className="flex gap-2"
      >
        <label className="relative block min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mute" aria-hidden />
          <Input type="search" aria-label="Search your inbox" placeholder="Search your inbox" value={typed} onChange={(e) => setTyped(e.target.value)} className="h-11 pl-9 text-base" />
        </label>
        <Button type="submit" size="lg">
          Search
        </Button>
      </form>
      {!!some.length && (
        <div className="my-4">
          <Button size="lg" icon={<CalendarSearch className="size-4" />} loading={finding} disabled={busy} onClick={find}>
            Find dates in {some.length === 1 ? 'this email' : `the first ${some.length} emails`}
          </Button>
          <p className="mt-1.5 text-sm text-mute">This sends them to {status.ai}.</p>
        </div>
      )}
      {found && (
        <div className="my-5 border-y border-line py-5">
          <Dates found={found} status={status} />
        </div>
      )}
      {failed ? (
        <EmptyState title="Your inbox couldn’t be read" action={<Button onClick={() => load(search)}>Try again</Button>}>{failed}</EmptyState>
      ) : !list ? (
        <div className="grid place-items-center py-14"><Spinner /></div>
      ) : !list.items.length ? (
        <p className="py-10 text-center text-sm text-mute">{search ? `Nothing in your inbox matches “${search}”.` : 'Your inbox is empty.'}</p>
      ) : (
        <ul className={cx('mt-2 divide-y divide-line', busy && 'opacity-60')}>
          {list.items.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onOpen(m.id)} className="block w-full rounded-lg py-3 text-left outline-accent hover:bg-panel2 focus-visible:outline-2 md:-mx-3 md:px-3">
                <span className="flex items-baseline gap-3">
                  <span className={cx('min-w-0 flex-1 truncate text-[15px]', m.unread && 'font-semibold')}>{m.from}</span>
                  <span className="shrink-0 text-[13px] text-mute">{whenSent(m.at)}</span>
                </span>
                <span className="flex items-center gap-1.5 text-sm text-mute">
                  <span className="min-w-0 truncate">{m.subject}</span>
                  {m.attachments && <Paperclip className="size-3.5 shrink-0" aria-label="Has a file" />}
                  {m.unread && <span className="sr-only">Unread</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list?.more && !failed && (
        <Button size="lg" className="mt-3" loading={busy} onClick={() => load(search, list)}>
          Show older
        </Button>
      )}
    </div>
  );
}

function Message({ id, status, onBack }: { id: string; status: MailStatus; onBack: () => void }) {
  const [m, setM] = useState<MailMessage | null>(null);
  const [failed, setFailed] = useState('');
  const [replying, setReplying] = useState(false);
  const [sent, setSent] = useState('');
  const [found, setFound] = useState<DatesResponse | null>(null);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    api.get<MailMessage>(`/mail/messages/${id}`).then(setM, (e) => setFailed((e as Error).message));
  }, [id]);
  const find = async () => {
    setFinding(true);
    try {
      setFound(await api.post<DatesResponse>('/mail/dates', { ids: [id], tz: zone() }));
      spendChanged();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setFinding(false);
    }
  };
  return (
    <article>
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-[15px] font-medium text-accent">
        <ArrowLeft className="size-4" /> Inbox
      </button>
      {failed ? (
        <EmptyState title="This email couldn’t be opened">{failed}</EmptyState>
      ) : !m ? (
        <div className="grid place-items-center py-14"><Spinner /></div>
      ) : (
        <div className="space-y-5">
          <header>
            <h1 className="font-display text-[1.5rem] leading-tight">{m.subject}</h1>
            <p className="mt-2 break-words text-sm">
              {m.from} <span className="text-mute">{m.from !== m.fromAddress && m.fromAddress}</span>
            </p>
            <p className="break-words text-sm text-mute">
              {new Date(m.at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}
              {m.to.length > 0 && `, to ${m.to.join(', ')}`}
              {m.cc.length > 0 && `, copied to ${m.cc.join(', ')}`}
            </p>
          </header>
          <div className="whitespace-pre-wrap break-words border-y border-line py-4 text-[15px] leading-relaxed">{m.text || 'This email has no words in it.'}</div>
          {m.cut && <p className="text-sm text-warn">This email is very long, so only the first part is shown. Dates further down won’t be found.</p>}
          {m.files.length > 0 && (
            <p className="text-sm text-mute">
              <Paperclip className="mr-1 inline size-3.5" aria-hidden />
              {m.files.map((f) => f.name).join(', ')}. Files aren’t opened or read here.
            </p>
          )}
          {m.replyTo !== m.fromAddress && <p className="text-sm text-warn">Replies go to {m.replyTo}, not to the address it came from.</p>}
          <div>
            <div className="flex flex-wrap gap-2">
              {!replying && (
                <Button variant="primary" size="lg" icon={<ReplyIcon className="size-4" />} onClick={() => setReplying(true)}>
                  Reply
                </Button>
              )}
              <Button size="lg" icon={<CalendarSearch className="size-4" />} loading={finding} onClick={find}>
                Find dates
              </Button>
            </div>
            <p className="mt-1.5 text-sm text-mute">Finding dates sends this email to {status.ai}.</p>
          </div>
          {found && <Dates found={found} status={status} />}
          {sent && (
            <p role="alert" className="text-[15px] text-warn">
              {sent}
            </p>
          )}
          {replying && <Reply mail={m} status={status} onSent={(note) => (note ? (setSent(note), setReplying(false)) : onBack())} />}
        </div>
      )}
    </article>
  );
}

function Calendar({ status, onStatus }: { status: MailStatus; onStatus: (s: MailStatus) => void }) {
  const cal = status.calendar!;
  const [items, setItems] = useState<Agenda | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (cal.problem) return;
    api.get<Agenda>(`/mail/agenda?tz=${encodeURIComponent(zone())}`).then(setItems, (e) => setFailed((e as Error).message));
  }, [cal.problem]);
  const why = cal.problem ?? failed;
  if (why) return <EmptyState title="Your calendar couldn’t be read">{why} Your email still works, and dates can be saved as a file.</EmptyState>;
  if (!items) return <div className="grid place-items-center py-14"><Spinner /></div>;
  return (
    <div className="space-y-5">
      {cal.calendars.length > 1 && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          New dates go in
          <Select value={cal.chosen ?? ''} onChange={(e) => api.put<MailStatus>('/mail/calendar', { id: e.target.value }).then(onStatus, (err) => toast((err as Error).message, 'bad'))} className="h-11 w-auto text-base">
            {cal.calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      {!items.items.length && !items.skipped && <p className="py-8 text-center text-sm text-mute">Nothing in the next two weeks.</p>}
      {items.skipped > 0 && <p className="text-sm text-warn">{items.skipped === 1 ? 'One entry' : `${items.skipped} entries`} couldn’t be read, so check your calendar app too.</p>}
      {byDay(items.items).map(([day, list]) => (
        <section key={day}>
          <h2 className="font-medium">{sayDay(day)}</h2>
          <ul className="mt-1 divide-y divide-line">
            {list.map((i, n) => (
              <li key={n} className="flex gap-4 py-2.5 text-[15px]">
                <span className="w-40 shrink-0 text-sm text-mute">{sayTime(i.time, i.end)}</span>
                <span className="min-w-0 break-words">
                  {i.title}
                  <span className="block text-sm text-mute">{[i.place, i.calendar].filter(Boolean).join(', ')}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
