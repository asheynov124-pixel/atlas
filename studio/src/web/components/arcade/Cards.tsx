import { useEffect, useRef, useState } from 'react';
import type { ArcadeCard } from '../../../server/arcade/types';
import { PROBE_SIZE } from '../../../server/factory/types';
import { previewUrl } from '../factory/probe';
import { cx } from '../ui';
import { METAL } from './art';

const COLORS = ['#d1495b', '#2e8b57', '#2b7a9b', '#c9611a', '#8a3b7c', '#0f8a83', '#3f4b8c', '#7a4b2a'];
const colorOf = (id: string) => COLORS[[...id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % COLORS.length];

export function CardFace({ card, live }: { card: ArcadeCard; live?: boolean }) {
  return (
    <span className={cx('card-face', card.metal)}>
      <span className="metal">{METAL[card.metal]}</span>
      <span className="window" style={{ background: `${colorOf(card.projectId)}66` }}>
        <Screen card={card} live={live} />
      </span>
      <b>{card.name}</b>
      <small>{card.by ? `Built by ${card.by}` : 'Built by you and Atlas'}</small>
    </span>
  );
}

/** The app itself, or the picture its last test took, or its first letter until there is one. */
function Screen({ card, live }: { card: ArcadeCard; live?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(0);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!live) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / PROBE_SIZE.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [live]);
  return (
    <span ref={box} className="screen">
      {live ? (
        scale > 0 && <iframe src={previewUrl(card.projectId)} title={card.name} tabIndex={-1} sandbox="allow-scripts allow-forms" style={{ width: PROBE_SIZE.width, height: PROBE_SIZE.height, transform: `scale(${scale})` }} />
      ) : card.picture && !broken ? (
        <img src={card.picture} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="letter" style={{ background: colorOf(card.projectId) }}>
          {card.name.trim()[0]?.toUpperCase() ?? 'A'}
        </span>
      )}
    </span>
  );
}

/** Face down until it is tapped. The app inside only loads once it is face up. */
export function FlipCard({ card, live, open, onOpen }: { card: ArcadeCard; live: boolean; open: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={cx('flip', open && 'open')} aria-label={open ? `${card.name}. ${METAL[card.metal]} card.` : 'Turn over the card'} disabled={open} onClick={onOpen}>
      <span>
        <span className="back">Atlas</span>
        <span className="front">{open && <CardFace card={card} live={live} />}</span>
      </span>
    </button>
  );
}
