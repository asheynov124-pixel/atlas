import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Volume2, VolumeX } from 'lucide-react';
import { GOLDS_FOR_LOOK } from '../../server/arcade/types';
import { cx } from '../components/ui';
import { Garage } from '../components/arcade/Garage';
import { LiveRace } from '../components/arcade/LiveRace';
import { Practice } from '../components/arcade/Practice';
import { Shelf } from '../components/arcade/Shelf';
import { beep, useSound } from '../components/arcade/sound';
import { Spin } from '../components/arcade/Spin';
import { ArcadeContext, useArcadeData } from '../components/arcade/state';
import '../components/arcade/arcade.css';

export type Room = 'spin' | 'garage' | 'race' | 'practice' | 'shelf';
const LOOK = 'atlas-arcade-look';

/** The playful way in: spin for an idea, race two AIs to build it, and keep the finished app on the shelf. */
export default function Arcade({ room }: { room: Room }) {
  const arcade = useArcadeData();
  const [sound, toggleSound] = useSound();
  const [wants, setWants] = useState(() => {
    try {
      return localStorage.getItem(LOOK) === 'high';
    } catch {
      return false;
    }
  });
  const high = wants && (arcade.data?.cards.filter((c) => c.metal === 'gold').length ?? 0) >= GOLDS_FOR_LOOK;
  const setHigh = (on: boolean) => {
    setWants(on);
    try {
      localStorage.setItem(LOOK, on ? 'high' : 'red');
    } catch {
      /* private mode */
    }
  };
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  // In braces, because newer browsers answer scrollTo with a promise, which isn't a clean-up.
  useEffect(() => {
    box.current?.scrollTo(0, 0);
  }, [pathname]);
  const tab = (to: string, label: string, on: boolean) => (
    <NavLink to={to} end aria-current={on ? 'page' : undefined} className={cx('room', on && 'on')} onClick={() => beep(420, 0.05)}>
      {label}
    </NavLink>
  );
  return (
    <ArcadeContext.Provider value={arcade}>
      <div ref={box} className={cx('arcade', high && 'high')}>
        <nav aria-label="Arcade" className="top">
          {tab('/arcade', 'Spin', room === 'spin')}
          {tab('/arcade/race', 'Race', room === 'garage' || room === 'race' || room === 'practice')}
          {tab('/arcade/shelf', 'Shelf', room === 'shelf')}
          <button type="button" className="ml-auto grid size-11 place-items-center" aria-label={sound ? 'Turn sound off' : 'Turn sound on'} onClick={toggleSound}>
            {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
          </button>
          <span className="chips" title="Play chips. They can’t be bought.">
            <i aria-hidden />
            <b aria-label={`${arcade.data?.chips ?? ''} play chips`}>{arcade.data?.chips ?? ''}</b>
          </span>
        </nav>
        {room === 'spin' ? <Spin /> : room === 'garage' ? <Garage /> : room === 'race' ? <LiveRace /> : room === 'practice' ? <Practice /> : <Shelf high={high} onHigh={setHigh} />}
      </div>
    </ArcadeContext.Provider>
  );
}
