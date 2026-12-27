import { useState } from 'react';
import { CalendarPlus, Check, Download } from 'lucide-react';
import type { DatesResponse, FoundDate, MailStatus } from '../../../server/mail/types';
import { api, download } from '../../lib/api';
import { Button, Input, Select, toast } from '../ui';
import { notesFor, sayDay, zone } from './words';

/** What was found, each to be checked, changed if need be, and added by hand. */
export function Dates({ found, status }: { found: DatesResponse; status: MailStatus }) {
  return (
    <section aria-label="Dates found" className="space-y-3">
      <p className="text-[15px]" role="status">
        {found.dates.length ? `${found.dates.length === 1 ? 'One date' : `${found.dates.length} dates`} found. Nothing is in your calendar until you add it.` : 'No upcoming dates found.'}
      </p>
      <ul className="space-y-3">
        {found.dates.map((d) => (
          <DateCard key={d.key} d={d} status={status} />
        ))}
      </ul>
      {found.dropped > 0 && <p className="text-sm text-mute">{found.dropped === 1 ? 'One more was' : `${found.dropped} more were`} left out, because the words it was said to come from aren’t in the email.</p>}
      {!!found.gone && <p className="text-sm text-warn">{found.gone === 1 ? 'One email wasn’t' : `${found.gone} emails weren’t`} read, because {found.gone === 1 ? 'it has' : 'they have'} been moved or deleted.</p>}
      <p className="text-sm text-mute">These are only dates written in your emails. Deadlines set by court rules aren’t worked out, and attachments aren’t read.</p>
    </section>
  );
}

function DateCard({ d, status }: { d: FoundDate; status: MailStatus }) {
  const [title, setTitle] = useState(d.title);
  const [date, setDate] = useState(d.date);
  const [time, setTime] = useState(d.time ?? '');
  const [remind, setRemind] = useState('1');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const event = { title, date, time: time || null, end: time === d.time ? d.end : null, place: d.place, notes: notesFor(d), remind: remind === '' ? null : Number(remind), tz: zone() };
  const usable = !!status.calendar?.chosen;
  const add = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ added: boolean; calendar: string }>('/mail/events', event);
      setDone(r.added ? `Added to ${r.calendar}` : `Already in ${r.calendar}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const save = () => download('/mail/event-file', 'event.ics', 'POST', event).catch((e) => toast((e as Error).message, 'bad'));
  return (
    <li className="space-y-3 rounded-xl border border-line p-4">
      <Input aria-label="Name" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className="h-11 text-base font-medium" />
      <div className="flex flex-wrap gap-2">
        <Input type="date" aria-label="Day" value={date} onChange={(e) => setDate(e.target.value)} className="h-11 w-auto text-base" />
        <Input type="time" aria-label="Time, or empty for all day" value={time} onChange={(e) => setTime(e.target.value)} className="h-11 w-auto text-base" />
        <Select aria-label="Reminder" value={remind} onChange={(e) => setRemind(e.target.value)} className="h-11 w-auto text-base">
          <option value="0">Remind me that day</option>
          <option value="1">Remind me the day before</option>
          <option value="7">Remind me a week before</option>
          <option value="">No reminder</option>
        </Select>
      </div>
      <blockquote className="border-l-2 border-line pl-3 text-sm">
        “{d.quote}”<span className="block text-mute">{d.from}</span>
      </blockquote>
      <p className="text-sm text-mute">{date ? sayDay(date) : 'Pick a day'}</p>
      {d.notes.map((n) => (
        <p key={n} className="text-sm text-warn">
          {n}
        </p>
      ))}
      {done ? (
        <p className="flex min-h-11 items-center gap-2 text-[15px] font-medium text-good" role="status">
          <Check className="size-4" /> {done}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {usable && (
            <Button variant="primary" size="lg" icon={<CalendarPlus className="size-4" />} loading={busy} disabled={!title.trim() || !date} onClick={add}>
              Add to calendar
            </Button>
          )}
          <Button variant={usable ? 'outline' : 'primary'} size="lg" icon={<Download className="size-4" />} disabled={!title.trim() || !date} onClick={save}>
            Save as a file
          </Button>
        </div>
      )}
    </li>
  );
}
