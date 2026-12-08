// The audio bar at the bottom of a note. Anything on the page can ask it to
// play from a moment, and the transcript follows along with it.
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clock } from '../../shared/format';

interface PlayerApi {
  seek: (sec: number, play?: boolean) => void;
  time: number;
  playing: boolean;
}
const Ctx = createContext<PlayerApi>({ seek: () => undefined, time: 0, playing: false });
export const usePlayer = () => useContext(Ctx);

const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];

export function PlayerProvider({ src, duration, children }: { src: string | null; duration: number; children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [len, setLen] = useState(duration);
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem('earshot.speed') ?? 1) || 1);
  const [error, setError] = useState('');

  useEffect(() => setLen((l) => (duration > 0 ? duration : l)), [duration]);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed, src]);

  const seek = useCallback((sec: number, play = true) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, sec);
    setTime(a.currentTime);
    if (play) void a.play().catch(() => undefined);
  }, []);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch((e) => setError(e?.message ?? 'Could not play.'));
    else a.pause();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'Space' && audio.current && src) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const value = useMemo(() => ({ seek, time, playing }), [seek, time, playing]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {src && (
        <div className="player no-print">
          <audio
            ref={audio}
            src={src}
            preload="metadata"
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setLen(d);
              e.currentTarget.playbackRate = speed;
            }}
            onError={() => setError('The audio could not be loaded.')}
          />
          <div className="player-inner">
            <button className="icon-btn" onClick={() => seek(time - 15, playing)} aria-label="Back 15 seconds">
              <RotateCcw size={19} />
            </button>
            <button className="play-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
            </button>
            <button className="icon-btn" onClick={() => seek(time + 15, playing)} aria-label="Forward 15 seconds">
              <RotateCw size={19} />
            </button>
            <div className="scrub">
              <input type="range" min={0} max={Math.max(1, len)} step={0.1} value={Math.min(time, len)} onChange={(e) => seek(Number(e.target.value), playing)} aria-label="Position" />
              <div className="times">
                <span>{clock(time)}</span>
                <span>{error ? <span style={{ color: 'var(--bad)' }}>{error}</span> : clock(len)}</span>
              </div>
            </div>
            <button
              className="speed"
              onClick={() => {
                const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
                setSpeed(next);
                localStorage.setItem('earshot.speed', String(next));
              }}
              aria-label="Playback speed"
            >
              {speed}×
            </button>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
