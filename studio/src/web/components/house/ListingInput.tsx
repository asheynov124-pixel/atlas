import { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { LISTING_CHARS, PICTURES, type Picture } from '../../../server/house/types';
import { Spinner, toast } from '../ui';

/** Makes a picture small enough to send, on the phone itself. iPhone photos come out as JPEG. */
async function shrink(file: File): Promise<Picture> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let long: number = PICTURES.longSide;
    for (;;) {
      const scale = Math.min(1, long / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = canvas.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
      if (!data) throw new Error('empty picture');
      if (data.length <= PICTURES.chars) return { mediaType: 'image/jpeg', data };
      long = Math.round(long * 0.8);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One box for the listing, as text or a link, plus screenshots of it. */
export function ListingInput({ text, onText, pictures, onPictures, label }: { text: string; onText: (s: string) => void; pictures: Picture[]; onPictures: (p: Picture[]) => void; label: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const room = PICTURES.max - pictures.length;

  const add = async (files: FileList) => {
    const chosen = [...files];
    setBusy(true);
    const done = await Promise.allSettled(chosen.slice(0, room).map(shrink));
    setBusy(false);
    onPictures([...pictures, ...done.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []))]);
    if (done.some((d) => d.status === 'rejected')) toast('One of those couldn’t be opened as a picture.', 'bad');
    else if (chosen.length > room) toast(`Up to ${PICTURES.max} pictures fit. The first ${PICTURES.max} were kept.`);
  };

  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        <textarea
          value={text}
          onChange={(e) => onText(e.target.value)}
          rows={5}
          maxLength={LISTING_CHARS}
          placeholder="Paste the listing’s words, or its link"
          className="mt-1.5 block w-full resize-y rounded-xl border border-line bg-panel2 px-3 py-2.5 text-base font-normal leading-relaxed outline-none transition placeholder:text-mute focus:border-accent/70 focus:ring-2 focus:ring-accent/20"
        />
      </label>
      {pictures.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2.5">
          {pictures.map((p, i) => (
            <li key={p.data.slice(-60) + i} className="relative">
              <img src={`data:${p.mediaType};base64,${p.data}`} alt={`Screenshot ${i + 1}`} className="h-24 w-20 rounded-lg border border-line object-cover object-top" />
              <button type="button" aria-label={`Remove screenshot ${i + 1}`} onClick={() => onPictures(pictures.filter((_, j) => j !== i))} className="absolute right-0 top-0 grid size-11 place-items-start justify-items-end p-1">
                <span className="grid size-6 place-items-center rounded-full bg-black/70 text-white">
                  <X className="size-4" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) add(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" disabled={busy || room <= 0} onClick={() => file.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel2 px-4 text-sm font-medium transition hover:border-faint disabled:opacity-50">
          {busy ? <Spinner /> : <ImagePlus className="size-4" />} Add screenshots
        </button>
        <span className="text-xs text-mute">{pictures.length ? `${pictures.length} of ${PICTURES.max} added` : 'Zillow, Redfin and Realtor links usually can’t be read. Screenshots usually can.'}</span>
      </div>
    </div>
  );
}
