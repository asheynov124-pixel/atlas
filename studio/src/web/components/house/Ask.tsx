import { useState } from 'react';
import { HOME_FIELDS, FIELDS } from '../../../server/house/maths';
import { HOMES, type ContinueHouseRequest, type Essentials, type HouseJob, type Picture, type Question } from '../../../server/house/types';
import { Button, Input } from '../ui';
import { Choice, NumberBox } from './Inputs';
import { ListingInput } from './ListingInput';

/** The question the job is waiting on, as one short form. */
export function Ask({ job, busy, onAnswer }: { job: HouseJob; busy: boolean; onAnswer: (b: ContinueHouseRequest) => void }) {
  const q = job.question;
  if (!q) return null;
  if (q.kind === 'essentials') return <EssentialsForm found={q.found} busy={busy} onAnswer={onAnswer} />;
  if (q.kind === 'which_property') return <WhichProperty q={q} busy={busy} onAnswer={onAnswer} />;
  return <PasteAgain busy={busy} onAnswer={onAnswer} />;
}

function EssentialsForm({ found, busy, onAnswer }: { found: Essentials; busy: boolean; onAnswer: (b: ContinueHouseRequest) => void }) {
  const [address, setAddress] = useState(found.address ?? '');
  const [price, setPrice] = useState(found.price);
  const [count, setCount] = useState<number | null>(found.beds.length >= HOMES.min && found.beds.length <= HOMES.max ? found.beds.length : null);
  // Always four, so changing the count and back keeps what was typed.
  const [beds, setBeds] = useState<(number | null)[]>(() => Array.from({ length: HOMES.max }, (_, i) => found.beds[i] ?? null));
  const shown = beds.slice(0, count ?? 0);
  const todo = [!address.trim() && 'the address', !price && 'the price', !count && 'how many homes', shown.includes(null) && 'the bedrooms'].filter(Boolean);
  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!todo.length) onAnswer({ essentials: { address: address.trim(), price, beds: shown } });
      }}
    >
      <label className="block text-sm font-medium">
        Address, with the town
        <Input className="mt-1.5 h-11 text-base font-normal" value={address} maxLength={200} autoComplete="off" placeholder="12 Main St, Newark, NJ 07105" onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label className="block text-sm font-medium">
        Asking price
        <NumberBox className="mt-1.5 font-normal sm:w-60" value={price} rule={{ ...FIELDS.asking, min: 1 }} onChange={setPrice} />
      </label>
      <div>
        <div className="mb-1.5 text-sm font-medium">How many homes are in it?</div>
        <div className="sm:w-60">
          <Choice label="How many homes are in it?" value={count} onChange={setCount} options={[2, 3, 4].map((n) => ({ value: n as number | null, label: n }))} />
        </div>
      </div>
      {count !== null && (
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-sm font-medium">Bedrooms in each</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {shown.map((b, i) => (
              <label key={i} className="block min-w-0 text-sm text-mute">
                <span className="block pb-1">Home {i + 1}</span>
                <NumberBox className="text-ink" value={b} rule={HOME_FIELDS.beds} onChange={(v) => setBeds(beds.map((x, j) => (j === i ? (v === null ? null : Math.round(v)) : x)))} />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Button type="submit" variant="primary" size="lg" disabled={busy || todo.length > 0} className="w-full sm:w-auto">
        Carry on
      </Button>
      {todo.length > 0 && <p className="text-xs text-mute">Still needed: {todo.join(', ')}.</p>}
    </form>
  );
}

function WhichProperty({ q, busy, onAnswer }: { q: Extract<Question, { kind: 'which_property' }>; busy: boolean; onAnswer: (b: ContinueHouseRequest) => void }) {
  return (
    <div className="mt-4 space-y-2">
      {q.choices.map((c) => (
        <button key={c.id} type="button" disabled={busy} onClick={() => onAnswer({ parcelId: c.id })} className="block min-h-11 w-full rounded-xl border border-line bg-panel2 px-4 py-2.5 text-left text-sm font-medium transition [overflow-wrap:anywhere] hover:border-faint disabled:opacity-50">
          {c.label}
        </button>
      ))}
      <Button variant="ghost" size="lg" disabled={busy} onClick={() => onAnswer({ parcelId: null })}>
        {q.choices.length === 1 ? 'No, that isn’t it' : 'None of these'}
      </Button>
    </div>
  );
}

function PasteAgain({ busy, onAnswer }: { busy: boolean; onAnswer: (b: ContinueHouseRequest) => void }) {
  const [text, setText] = useState('');
  const [pictures, setPictures] = useState<Picture[]>([]);
  return (
    <form
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        onAnswer({ listing: text.trim() || undefined, pictures: pictures.length ? pictures : undefined });
      }}
    >
      <ListingInput label="The listing’s words, or screenshots of it" text={text} onText={setText} pictures={pictures} onPictures={setPictures} />
      <Button type="submit" variant="primary" size="lg" disabled={busy || (!text.trim() && !pictures.length)} className="mt-4 w-full sm:w-auto">
        Read this instead
      </Button>
    </form>
  );
}
