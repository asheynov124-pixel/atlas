import { useEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Trophy, X } from 'lucide-react';
import { PROBE_SIZE, type FactoryJob, type Side } from '../../../server/factory/types';
import { Button, cx } from '../ui';
import { previewUrl } from './probe';
import { isBusy, letter } from './words';

/** The small phones test and show the app but are never used, so it gets no pop-ups or downloads there. */
const LOOK_ONLY = 'allow-scripts allow-forms';
const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';

/** A small live phone. The app inside is always laid out at iPhone size and only drawn smaller. */
export function MiniPhone({ src, frameKey, frame, title, onOpen, children }: { src: string | null; frameKey: string; frame: Ref<HTMLIFrameElement>; title: string; onOpen?: () => void; children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / PROBE_SIZE.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="mx-auto w-full max-w-72 rounded-[1.75rem] border border-line bg-panel2 p-1.5 shadow-[0_20px_50px_-30px_var(--c-accent)]">
      <div ref={box} className="relative overflow-hidden rounded-[1.4rem] bg-bg" style={{ aspectRatio: `${PROBE_SIZE.width} / ${PROBE_SIZE.height}` }}>
        {src && scale > 0 ? (
          <iframe
            key={frameKey}
            ref={frame}
            src={src}
            title={title}
            tabIndex={-1}
            sandbox={LOOK_ONLY}
            className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white"
            style={{ width: PROBE_SIZE.width, height: PROBE_SIZE.height, transform: `scale(${scale})` }}
          />
        ) : (
          children
        )}
        {src && onOpen && <button type="button" onClick={onOpen} aria-label={`Try ${title} full screen`} className="absolute inset-0 rounded-[1.4rem]" />}
      </div>
    </div>
  );
}

/** Full-screen try-out with an A/B switch. Both stay open while he compares, so nothing he typed is lost. */
export function TryMode({ job, side, onSide, onClose, onPick, canPick }: { job: FactoryJob; side: Side; onSide: (s: Side) => void; onClose: () => void; onPick: (s: Side) => void; canPick: boolean }) {
  const sides = (['a', 'b'] as const).filter((s) => job.sides[s].opens && job.sides[s].projectId);
  const [opened, setOpened] = useState<Side[]>([side]);
  if (!opened.includes(side)) setOpened([...opened, side]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Trying version ${letter(side)}`} className="fixed inset-0 z-50 flex flex-col bg-bg pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1.5">
        <div role="group" aria-label="Which version" className="flex min-w-0 flex-1 gap-1 rounded-xl border border-line bg-panel2 p-1">
          {sides.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === side}
              onClick={() => onSide(s)}
              className={cx('min-h-11 min-w-0 flex-1 rounded-lg px-2 text-sm font-medium leading-tight', s === side ? 'grad-bg text-white' : 'text-mute')}
            >
              <span className="block">Version {letter(s)}</span>
              <span className="block truncate text-xs font-normal">{job.sides[s].builderName}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-mute hover:text-ink" aria-label="Close">
          <X className="size-5" />
        </button>
      </div>
      <div className="relative min-h-0 flex-1 md:py-4">
        {!sides.includes(side) && <p className="mx-auto max-w-sm px-6 pt-20 text-center text-sm text-mute">{isBusy(job, side) ? `Version ${letter(side)} is being worked on right now. It opens here again when this round is done.` : `Version ${letter(side)} doesn’t open right now.`}</p>}
        {sides
          .filter((s) => opened.includes(s))
          .map((s) => (
            <iframe
              key={`${s}:${job.sides[s].build}`}
              src={previewUrl(job.sides[s].projectId!)}
              title={`Version ${letter(s)}`}
              sandbox={SANDBOX}
              className={cx('absolute inset-0 mx-auto h-full w-full border-0 bg-white md:my-auto md:h-[calc(100%-2rem)] md:max-h-[844px] md:max-w-[390px] md:rounded-3xl md:border md:border-line', s !== side && 'invisible')}
            />
          ))}
      </div>
      {canPick && (
        <div className="flex shrink-0 justify-center border-t border-line p-2">
          <Button variant="primary" size="lg" className="w-full max-w-sm" icon={<Trophy className="size-4" />} onClick={() => onPick(side)}>
            Pick version {letter(side)}
          </Button>
        </div>
      )}
    </div>,
    document.body,
  );
}
