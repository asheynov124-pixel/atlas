import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, Plus, Redo2, Undo2, X, FunctionSquare } from 'lucide-react';
import { createWorkbook, formatValue, isErr, numToCol, parseAddr, shiftFormula, checkFormula, type SheetData, type CellData } from '../../../server/docs/formula';
import { Select, cx } from '../ui';
import type { EditorProps } from './meta';

interface Book {
  sheets: SheetData[];
}

const DEFAULT_W = 104;
const ROW_H = 26;
const FORMATS = [
  ['general', 'General'],
  ['number', 'Number 1,234.50'],
  ['integer', 'Integer 1,235'],
  ['currency', 'Currency $1,234.50'],
  ['percent', 'Percent 12.5%'],
  ['date', 'Date 01/15/2026'],
  ['text', 'Plain text'],
] as const;

type Pos = { r: number; c: number };
const key = (p: Pos) => `${numToCol(p.c)}${p.r}`;

export default function SheetEditor({ content, onChange, onMeta }: EditorProps<Book>) {
  const [active, setActive] = useState(0);
  const sheet = content.sheets[Math.min(active, content.sheets.length - 1)];
  const [sel, setSel] = useState<{ a: Pos; b: Pos }>({ a: { r: 1, c: 1 }, b: { r: 1, c: 1 } });
  const [editing, setEditing] = useState<{ value: string; fromBar?: boolean } | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const undo = useRef<Book[]>([]);
  const redo = useRef<Book[]>([]);
  const clip = useRef<{ text: string; origin: Pos; rows: (CellData | undefined)[][] } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onMeta?.({ sheet: sheet.name });
  }, [sheet.name, onMeta]);

  const wb = useMemo(() => createWorkbook(content.sheets), [content]);

  const used = useMemo(() => {
    let r = 0;
    let c = 0;
    for (const k of Object.keys(sheet.cells)) {
      const p = parseAddr(k);
      if (!p) continue;
      r = Math.max(r, p.row);
      c = Math.max(c, p.col);
    }
    return { r, c };
  }, [sheet]);
  const nRows = Math.min(2000, Math.max(50, used.r + 30, sel.b.r + 10));
  const nCols = Math.min(78, Math.max(14, used.c + 4, sel.b.c + 3));

  const commit = useCallback(
    (next: Book) => {
      undo.current.push(content);
      if (undo.current.length > 80) undo.current.shift();
      redo.current = [];
      onChange(next);
    },
    [content, onChange],
  );

  const updateSheet = (fn: (s: SheetData) => SheetData) => {
    const sheets = content.sheets.slice();
    sheets[active] = fn({ ...sheet, cells: { ...sheet.cells } });
    commit({ ...content, sheets });
  };

  const setCells = (entries: [string, Partial<CellData> | null][]) =>
    updateSheet((s) => {
      for (const [k, patch] of entries) {
        if (patch === null) {
          delete s.cells[k];
          continue;
        }
        const merged = { ...s.cells[k], ...patch } as CellData;
        if (merged.v === undefined) merged.v = null;
        if ((merged.v === null || merged.v === '') && !merged.fmt && !merged.bold && !merged.align) delete s.cells[k];
        else s.cells[k] = merged;
      }
      return s;
    });

  const rawOf = (p: Pos) => {
    const v = sheet.cells[key(p)]?.v;
    return v == null ? '' : String(v);
  };

  const box = {
    r1: Math.min(sel.a.r, sel.b.r),
    r2: Math.max(sel.a.r, sel.b.r),
    c1: Math.min(sel.a.c, sel.b.c),
    c2: Math.max(sel.a.c, sel.b.c),
  };
  const inBox = (r: number, c: number) => r >= box.r1 && r <= box.r2 && c >= box.c1 && c <= box.c2;
  const eachSel = (fn: (k: string) => void) => {
    for (let r = box.r1; r <= box.r2; r++) for (let c = box.c1; c <= box.c2; c++) fn(key({ r, c }));
  };

  const finishEdit = (move?: Pos) => {
    if (editing) {
      const v = editing.value;
      const typed = v.trim() === '' ? null : v;
      setCells([[key(sel.a), { v: typed }]]);
    }
    setEditing(null);
    if (move) go(move, false);
    gridRef.current?.focus();
  };

  const go = (p: Pos, extend: boolean) => {
    const q = { r: Math.max(1, Math.min(2000, p.r)), c: Math.max(1, Math.min(78, p.c)) };
    setSel((s) => (extend ? { a: s.a, b: q } : { a: q, b: q }));
    requestAnimationFrame(() => document.getElementById(`cell-${key(q)}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };

  const copy = (cut = false) => {
    const rows: (CellData | undefined)[][] = [];
    const text: string[] = [];
    for (let r = box.r1; r <= box.r2; r++) {
      const row: (CellData | undefined)[] = [];
      const t: string[] = [];
      for (let c = box.c1; c <= box.c2; c++) {
        const cell = sheet.cells[key({ r, c })];
        row.push(cell ? { ...cell } : undefined);
        t.push(cell?.v == null ? '' : String(cell.v));
      }
      rows.push(row);
      text.push(t.join('\t'));
    }
    const s = text.join('\n');
    clip.current = { text: s, origin: { r: box.r1, c: box.c1 }, rows };
    navigator.clipboard?.writeText(s).catch(() => {});
    if (cut) {
      const entries: [string, null][] = [];
      eachSel((k) => entries.push([k, null]));
      setCells(entries);
    }
  };

  const paste = async () => {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = clip.current?.text ?? '';
    }
    const entries: [string, Partial<CellData> | null][] = [];
    const at = { r: box.r1, c: box.c1 };
    if (clip.current && clip.current.text === text) {
      // Internal paste: keep formats and shift relative references.
      const dr = at.r - clip.current.origin.r;
      const dc = at.c - clip.current.origin.c;
      clip.current.rows.forEach((row, ri) =>
        row.forEach((cell, ci) => {
          const k = key({ r: at.r + ri, c: at.c + ci });
          if (!cell) entries.push([k, null]);
          else entries.push([k, { ...cell, v: typeof cell.v === 'string' ? shiftFormula(cell.v, dr, dc) : cell.v }]);
        }),
      );
    } else {
      text
        .replace(/\r/g, '')
        .replace(/\n$/, '')
        .split('\n')
        .forEach((line, ri) => line.split('\t').forEach((v, ci) => entries.push([key({ r: at.r + ri, c: at.c + ci }), { v: v === '' ? null : v }])));
    }
    if (entries.length) setCells(entries);
  };

  const fillDown = () => {
    if (box.r2 === box.r1) return;
    const entries: [string, Partial<CellData>][] = [];
    for (let c = box.c1; c <= box.c2; c++) {
      const src = sheet.cells[key({ r: box.r1, c })];
      for (let r = box.r1 + 1; r <= box.r2; r++) {
        entries.push([key({ r, c }), src ? { ...src, v: typeof src.v === 'string' ? shiftFormula(src.v, r - box.r1, 0) : src.v } : { v: null }]);
      }
    }
    setCells(entries);
  };

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(content);
    onChange(prev);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(content);
    onChange(next);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (editing || renaming != null) return;
    const mod = e.metaKey || e.ctrlKey;
    const ext = e.shiftKey;
    const b = ext ? sel.b : sel.a;
    if (mod) {
      const k = e.key.toLowerCase();
      if (k === 'c') return e.preventDefault(), copy();
      if (k === 'x') return e.preventDefault(), copy(true);
      if (k === 'v') return e.preventDefault(), void paste();
      if (k === 'z') return e.preventDefault(), e.shiftKey ? doRedo() : doUndo();
      if (k === 'y') return e.preventDefault(), doRedo();
      if (k === 'b') return e.preventDefault(), toggleBold();
      if (k === 'd') return e.preventDefault(), fillDown();
      if (k === 'a') return e.preventDefault(), setSel({ a: { r: 1, c: 1 }, b: { r: Math.max(1, used.r), c: Math.max(1, used.c) } });
      return;
    }
    switch (e.key) {
      case 'ArrowUp':
        return e.preventDefault(), go({ r: b.r - 1, c: b.c }, ext);
      case 'ArrowDown':
        return e.preventDefault(), go({ r: b.r + 1, c: b.c }, ext);
      case 'ArrowLeft':
        return e.preventDefault(), go({ r: b.r, c: b.c - 1 }, ext);
      case 'ArrowRight':
        return e.preventDefault(), go({ r: b.r, c: b.c + 1 }, ext);
      case 'Tab':
        return e.preventDefault(), go({ r: sel.a.r, c: sel.a.c + (e.shiftKey ? -1 : 1) }, false);
      case 'Enter':
        return e.preventDefault(), go({ r: sel.a.r + (e.shiftKey ? -1 : 1), c: sel.a.c }, false);
      case 'F2':
        return e.preventDefault(), setEditing({ value: rawOf(sel.a) });
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        const entries: [string, Partial<CellData>][] = [];
        eachSel((k) => entries.push([k, { v: null }]));
        return setCells(entries);
      }
      case 'Escape':
        return setSel({ a: sel.a, b: sel.a });
    }
    if (e.key.length === 1 && !e.altKey) {
      e.preventDefault();
      setEditing({ value: e.key });
    }
  };

  const toggleBold = () => {
    const on = !sheet.cells[key(sel.a)]?.bold;
    const entries: [string, Partial<CellData>][] = [];
    eachSel((k) => entries.push([k, { bold: on || undefined }]));
    setCells(entries);
  };
  const setFmt = (fmt: string) => {
    const entries: [string, Partial<CellData>][] = [];
    eachSel((k) => entries.push([k, { fmt: fmt === 'general' ? undefined : fmt }]));
    setCells(entries);
  };
  const setAlign = (align: CellData['align']) => {
    const entries: [string, Partial<CellData>][] = [];
    eachSel((k) => entries.push([k, { align }]));
    setCells(entries);
  };

  // ——— column resize ———
  const startResize = (col: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const name = numToCol(col);
    const start = e.clientX;
    const w0 = sheet.colWidths?.[name] ?? DEFAULT_W;
    let latest = w0;
    const th = document.getElementById(`col-${name}`);
    const move = (ev: MouseEvent) => {
      latest = Math.max(40, Math.min(600, w0 + ev.clientX - start));
      if (th) th.style.width = th.style.minWidth = `${latest}px`;
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      updateSheet((s) => ({ ...s, colWidths: { ...(s.colWidths ?? {}), [name]: latest } }));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  // ——— sheets ———
  const addSheet = () => {
    let n = content.sheets.length + 1;
    while (content.sheets.some((s) => s.name.toLowerCase() === `sheet${n}`)) n++;
    commit({ ...content, sheets: [...content.sheets, { name: `Sheet${n}`, cells: {} }] });
    setActive(content.sheets.length);
  };
  const renameSheet = (idx: number, name: string) => {
    const clean = name.replace(/[\\/?*[\]:]/g, '').trim().slice(0, 31);
    setRenaming(null);
    if (!clean || content.sheets.some((s, i) => i !== idx && s.name.toLowerCase() === clean.toLowerCase())) return;
    const old = content.sheets[idx].name;
    // Rewrite references to the renamed sheet in every formula.
    const re = new RegExp(`(^|[^A-Za-z0-9_'])('?${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?)!`, 'g');
    const target = /[^A-Za-z0-9_]/.test(clean) ? `'${clean}'` : clean;
    const sheets = content.sheets.map((s, i) => {
      const cells: Record<string, CellData> = {};
      for (const [k, c] of Object.entries(s.cells)) cells[k] = typeof c.v === 'string' && c.v.startsWith('=') ? { ...c, v: c.v.replace(re, `$1${target}!`) } : c;
      return { ...s, cells, name: i === idx ? clean : s.name };
    });
    commit({ ...content, sheets });
  };
  const deleteSheet = (idx: number) => {
    if (content.sheets.length <= 1) return;
    if (!confirm(`Delete sheet “${content.sheets[idx].name}”?`)) return;
    commit({ ...content, sheets: content.sheets.filter((_, i) => i !== idx) });
    setActive(Math.max(0, idx - 1));
  };

  const activeCell = sheet.cells[key(sel.a)];
  const activeRaw = rawOf(sel.a);
  const activeErr = typeof activeCell?.v === 'string' && activeCell.v.startsWith('=') ? checkFormula(activeCell.v) : null;
  const cols = Array.from({ length: nCols }, (_, i) => i + 1);
  const rows = Array.from({ length: nRows }, (_, i) => i + 1);
  const sum = useMemo(() => {
    if (box.r1 === box.r2 && box.c1 === box.c2) return null;
    let total = 0;
    let count = 0;
    for (let r = box.r1; r <= box.r2; r++)
      for (let c = box.c1; c <= box.c2; c++) {
        const v = wb.value(sheet.name, key({ r, c }));
        if (typeof v === 'number') {
          total += v;
          count++;
        }
      }
    return count ? { total, count, avg: total / count } : null;
  }, [box.r1, box.r2, box.c1, box.c2, wb, sheet.name]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
        <TB title="Undo (⌘Z)" onClick={doUndo} disabled={!undo.current.length}>
          <Undo2 className="size-3.5" />
        </TB>
        <TB title="Redo (⌘⇧Z)" onClick={doRedo} disabled={!redo.current.length}>
          <Redo2 className="size-3.5" />
        </TB>
        <span className="mx-1 h-5 w-px bg-line" />
        <Select className="h-7 text-xs" value={activeCell?.fmt ?? 'general'} onChange={(e) => setFmt(e.target.value)}>
          {FORMATS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
        <TB title="Bold (⌘B)" onClick={toggleBold} active={!!activeCell?.bold}>
          <Bold className="size-3.5" />
        </TB>
        <TB title="Align left" onClick={() => setAlign('left')} active={activeCell?.align === 'left'}>
          <AlignLeft className="size-3.5" />
        </TB>
        <TB title="Align center" onClick={() => setAlign('center')} active={activeCell?.align === 'center'}>
          <AlignCenter className="size-3.5" />
        </TB>
        <TB title="Align right" onClick={() => setAlign('right')} active={activeCell?.align === 'right'}>
          <AlignRight className="size-3.5" />
        </TB>
        <span className="ml-auto hidden text-[11px] text-faint lg:inline">⌘C/⌘V copy · ⌘D fill down · F2 edit · = starts a formula</span>
      </div>

      {/* Formula bar */}
      <div className="flex items-center gap-2 border-b border-line px-2 py-1">
        <div className="w-16 shrink-0 rounded-md border border-line bg-panel2 px-2 py-1 text-center font-mono text-xs">{box.r1 === box.r2 && box.c1 === box.c2 ? key(sel.a) : `${key({ r: box.r1, c: box.c1 })}:${key({ r: box.r2, c: box.c2 })}`}</div>
        <FunctionSquare className="size-4 shrink-0 text-faint" />
        <input
          value={editing ? editing.value : activeRaw}
          onFocus={() => !editing && setEditing({ value: activeRaw, fromBar: true })}
          onChange={(e) => setEditing({ value: e.target.value, fromBar: true })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finishEdit({ r: sel.a.r + 1, c: sel.a.c });
            if (e.key === 'Escape') {
              setEditing(null);
              gridRef.current?.focus();
            }
          }}
          onBlur={() => editing?.fromBar && finishEdit()}
          className="h-7 min-w-0 flex-1 bg-transparent font-mono text-xs outline-none"
          placeholder="Value or =formula"
        />
        {activeErr && <span className="shrink-0 text-[11px] text-bad">{activeErr}</span>}
      </div>

      {/* Grid */}
      <div ref={gridRef} tabIndex={0} onKeyDown={onKey} className="relative min-h-0 flex-1 overflow-auto bg-panel outline-none">
        <table className="border-separate border-spacing-0 text-[13px]" style={{ tableLayout: 'fixed' }}>
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20 w-12 min-w-12 border-b border-r border-line bg-panel2" />
              {cols.map((c) => {
                const name = numToCol(c);
                const w = sheet.colWidths?.[name] ?? DEFAULT_W;
                return (
                  <th
                    key={c}
                    id={`col-${name}`}
                    style={{ width: w, minWidth: w }}
                    onClick={() => setSel({ a: { r: 1, c }, b: { r: Math.max(nRows, 1), c } })}
                    className={cx('sticky top-0 z-10 select-none border-b border-r border-line bg-panel2 px-1 text-center text-[11px] font-medium text-mute', c >= box.c1 && c <= box.c2 && 'bg-accent/15 text-ink')}
                  >
                    <div className="relative h-6 leading-6">
                      {name}
                      <span onMouseDown={(e) => startResize(c, e)} className="absolute -right-1 top-0 h-full w-2 cursor-col-resize hover:bg-accent/50" />
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r} style={{ height: ROW_H }}>
                <th
                  onClick={() => setSel({ a: { r, c: 1 }, b: { r, c: nCols } })}
                  className={cx('sticky left-0 z-10 select-none border-b border-r border-line bg-panel2 text-center text-[11px] font-medium text-mute', r >= box.r1 && r <= box.r2 && 'bg-accent/15 text-ink')}
                >
                  {r}
                </th>
                {cols.map((c) => {
                  const k = key({ r, c });
                  const cell = sheet.cells[k];
                  const isActive = sel.a.r === r && sel.a.c === c;
                  const val = cell ? wb.value(sheet.name, k) : null;
                  const shown = cell ? formatValue(val, cell.fmt) : '';
                  const align = cell?.align ?? (typeof val === 'number' || typeof val === 'boolean' ? 'right' : isErr(val) ? 'center' : 'left');
                  return (
                    <td
                      key={c}
                      id={`cell-${k}`}
                      onMouseDown={(e) => {
                        if (editing && !isActive) finishEdit();
                        if (e.shiftKey) setSel((s) => ({ a: s.a, b: { r, c } }));
                        else setSel({ a: { r, c }, b: { r, c } });
                        const move = (ev: MouseEvent) => {
                          const el = (ev.target as HTMLElement).closest('td[id^="cell-"]');
                          if (el) {
                            const p = parseAddr(el.id.slice(5));
                            if (p) setSel((s) => ({ a: s.a, b: { r: p.row, c: p.col } }));
                          }
                        };
                        const up = () => {
                          window.removeEventListener('mouseover', move);
                          window.removeEventListener('mouseup', up);
                        };
                        window.addEventListener('mouseover', move);
                        window.addEventListener('mouseup', up);
                      }}
                      onDoubleClick={() => setEditing({ value: rawOf({ r, c }) })}
                      className={cx(
                        'relative overflow-hidden whitespace-nowrap border-b border-r border-line/60 px-1.5',
                        inBox(r, c) && !isActive && 'bg-accent/10',
                        isActive && 'outline outline-2 -outline-offset-2 outline-accent',
                        cell?.bold && 'font-semibold',
                        isErr(val) && 'text-bad',
                      )}
                      style={{ textAlign: align, maxWidth: sheet.colWidths?.[numToCol(c)] ?? DEFAULT_W }}
                      title={isErr(val) ? `${val.code} — ${cell?.v}` : undefined}
                    >
                      {isActive && editing && !editing.fromBar ? (
                        <input
                          autoFocus
                          value={editing.value}
                          onChange={(e) => setEditing({ value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              finishEdit({ r: r + (e.shiftKey ? -1 : 1), c });
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              finishEdit({ r, c: c + (e.shiftKey ? -1 : 1) });
                            } else if (e.key === 'Escape') {
                              setEditing(null);
                              gridRef.current?.focus();
                            }
                          }}
                          onBlur={() => finishEdit()}
                          className="absolute inset-0 z-10 w-full bg-panel px-1.5 font-mono text-[13px] text-ink outline outline-2 -outline-offset-2 outline-accent"
                        />
                      ) : (
                        shown
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Sheet tabs + status */}
      <div className="flex items-center gap-1 overflow-x-auto border-t border-line bg-panel px-2 py-1">
        {content.sheets.map((s, idx) =>
          renaming === idx ? (
            <input
              key={idx}
              autoFocus
              defaultValue={s.name}
              onBlur={(e) => renameSheet(idx, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') renameSheet(idx, (e.target as HTMLInputElement).value);
                if (e.key === 'Escape') setRenaming(null);
              }}
              className="h-7 w-28 rounded-md border border-accent bg-panel2 px-2 text-xs outline-none"
            />
          ) : (
            <div key={idx} className={cx('group flex h-7 shrink-0 items-center rounded-md text-xs', idx === active ? 'bg-panel2 font-medium text-ink' : 'text-mute hover:text-ink')}>
              <button onClick={() => (setActive(idx), setSel({ a: { r: 1, c: 1 }, b: { r: 1, c: 1 } }))} onDoubleClick={() => setRenaming(idx)} className="px-2.5" title="Double-click to rename">
                {s.name}
              </button>
              {content.sheets.length > 1 && idx === active && (
                <button onClick={() => deleteSheet(idx)} className="pr-1.5 text-faint hover:text-bad" aria-label="Delete sheet">
                  <X className="size-3" />
                </button>
              )}
            </div>
          ),
        )}
        <button onClick={addSheet} className="grid size-7 shrink-0 place-items-center rounded-md text-mute hover:bg-panel2 hover:text-ink" aria-label="Add sheet">
          <Plus className="size-3.5" />
        </button>
        {sum && (
          <span className="ml-auto shrink-0 pl-3 text-[11px] text-mute">
            Sum {formatValue(sum.total, 'number')} · Avg {formatValue(sum.avg, 'number')} · Count {sum.count}
          </span>
        )}
      </div>
    </div>
  );
}

function TB({ children, onClick, title, active, disabled }: { children: React.ReactNode; onClick: () => void; title: string; active?: boolean; disabled?: boolean }) {
  return (
    <button title={title} aria-label={title} onClick={onClick} disabled={disabled} className={cx('rounded-md p-1.5 hover:bg-panel2 disabled:opacity-30', active ? 'bg-panel2 text-accent' : 'text-mute hover:text-ink')}>
      {children}
    </button>
  );
}
