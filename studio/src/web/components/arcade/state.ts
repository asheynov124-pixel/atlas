import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ArcadeResponse } from '../../../server/arcade/types';
import { api } from '../../lib/api';
import { ideaAt, KINDS, REELS, type Idea, type Stops } from './ideas';

export interface Arcade {
  data: ArcadeResponse | null;
  failed: boolean;
  refresh: () => Promise<ArcadeResponse | null>;
}
export const ArcadeContext = createContext<Arcade>({ data: null, failed: false, refresh: async () => null });
export const useArcade = () => useContext(ArcadeContext);

export function useArcadeData(): Arcade {
  const [data, setData] = useState<ArcadeResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(
    () =>
      api.get<ArcadeResponse>('/arcade').then(
        (r) => {
          setData(r);
          setFailed(false);
          return r;
        },
        () => {
          setFailed(true);
          return null;
        },
      ),
    [],
  );
  useEffect(() => void refresh(), [refresh]);
  return { data, failed, refresh };
}

/** The machine as they left it: where the reels stand, which are held, and the idea they last spun. */
export interface Machine {
  at: Stops;
  held: boolean[];
  idea: Idea | null;
}
const KEY = 'atlas-arcade-machine';
export function readMachine(raw: string | null): Machine {
  const fresh: Machine = { at: [0, 1, 2], held: [false, false, false], idea: null };
  try {
    const m = JSON.parse(raw ?? '');
    const at = REELS.map((r, i) => (Number.isInteger(m.at?.[i]) && r[m.at[i]] ? m.at[i] : fresh.at[i])) as Stops;
    const idea = typeof m.idea?.text === 'string' && KINDS.includes(m.idea.kind) ? { text: m.idea.text.slice(0, 2000), kind: m.idea.kind } : null;
    return { at, held: [0, 1, 2].map((i) => m.held?.[i] === true), idea };
  } catch {
    return fresh;
  }
}
export function useMachine() {
  const [m, set] = useState(() => {
    try {
      return readMachine(localStorage.getItem(KEY));
    } catch {
      return readMachine(null);
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(m));
    } catch {
      /* private mode */
    }
  }, [m]);
  return [m, set] as const;
}
export const landed = (m: Machine, at: Stops): Machine => ({ ...m, at, idea: ideaAt(at) });
