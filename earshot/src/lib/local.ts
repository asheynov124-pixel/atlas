// The phone's own copy of each recording. Every few seconds the recorder
// writes a part here first, then uploads it; parts are deleted only after the
// server confirms the whole recording. If the tab crashes, the battery dies or
// the network drops, nothing recorded is lost.

export interface LocalRec {
  recId: string;
  noteId: string | null;
  mime: string;
  startedAt: string;
  parts: number;
  uploaded: number[];
  durationSec: number;
  bookmarks: { at: number; label?: string }[];
  state: 'recording' | 'stopped';
  title?: string;
  context?: string;
  template?: string;
}

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open('earshot2', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore('recs', { keyPath: 'recId' });
        d.createObjectStore('parts');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

const partKey = (recId: string, seq: number) => `${recId}:${String(seq).padStart(6, '0')}`;

export const local = {
  putRec: (r: LocalRec) => tx('recs', 'readwrite', (s) => s.put(r)),
  getRec: (id: string) => tx<LocalRec | undefined>('recs', 'readonly', (s) => s.get(id)),
  allRecs: () => tx<LocalRec[]>('recs', 'readonly', (s) => s.getAll()),
  putPart: (recId: string, seq: number, blob: Blob) => tx('parts', 'readwrite', (s) => s.put(blob, partKey(recId, seq))),
  getPart: (recId: string, seq: number) => tx<Blob | undefined>('parts', 'readonly', (s) => s.get(partKey(recId, seq))),
  async drop(recId: string) {
    await tx('parts', 'readwrite', (s) => s.delete(IDBKeyRange.bound(`${recId}:`, `${recId}:~`)));
    await tx('recs', 'readwrite', (s) => s.delete(recId));
  },
};
