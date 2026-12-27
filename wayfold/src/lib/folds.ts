import { calm, landing, type Box } from "./line";

// How the strip moves from one arrangement to the next. The page itself changes at once, so typing and tapping
// never wait. Only the coloured papers and what's printed on them catch up.

type Spot = { box: Box; slot: Box; clip: string };
export type Strip = { area: Box; order: string[]; spots: Map<string, Spot>; sure?: string };

const MOVE = 320;
const OPEN = 430; // the chosen paper grows over its neighbours, then turns over onto your words
const TURN = 0.44; // how far into that it turns
const EASE = "cubic-bezier(.2, .8, .25, 1)";
const GROW = "cubic-bezier(.4, 0, .75, .8)";

const box = (r: DOMRect, at: DOMRect): Box => ({ x: r.x - at.x, y: r.y - at.y, w: r.width, h: r.height, cx: r.x - at.x + r.width / 2, cy: r.y - at.y + r.height / 2 });

/** Where everything is now. */
export function lookAt(list: HTMLElement, host: HTMLElement, sure?: string): Strip {
  const at = host.getBoundingClientRect();
  const spots = new Map<string, Spot>();
  const order: string[] = [];
  for (const li of list.children as Iterable<HTMLElement>) {
    order.push(li.dataset.fold!);
    if (li.hidden) continue;
    const [bg, slot] = [li.querySelector(".bg")!, li.querySelector(".slot")!];
    spots.set(li.dataset.fold!, { box: box(bg.getBoundingClientRect(), at), slot: box(slot.getBoundingClientRect(), at), clip: getComputedStyle(bg).clipPath });
  }
  return { area: box(list.getBoundingClientRect(), at), order, spots, sure };
}

/** Folded away: no width, between the neighbours it has in this arrangement. */
function away(id: string, s: Strip, down: boolean): Box {
  const i = s.order.indexOf(id);
  const before = s.order.slice(0, i).findLast((x) => s.spots.has(x));
  const b = before && s.spots.get(before)!.box;
  const { area } = s;
  return down ? { ...area, y: b ? b.y + b.h : area.y, h: 0 } : { ...area, x: b ? b.x + b.w : area.x, w: 0 };
}

const fit = (b: Box, of: Box) => `translate(${b.x - of.x}px, ${b.y - of.y}px) scale(${b.w / (of.w || 1)}, ${b.h / (of.h || 1)})`;

/** Move from one arrangement to the next. Returns a way to stop, leaving everything in its place. */
export function move(host: HTMLElement, list: HTMLElement, layer: HTMLElement, was: Strip, now: Strip, down: boolean): () => void {
  if (calm() || !layer.animate || !now.area.w) return () => {};
  const running: Animation[] = [];
  const stop = () => {
    running.splice(0).forEach((a) => a.cancel());
    layer.replaceChildren();
    landing.clear();
  };
  const go = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => running.push(el.animate(frames, options));
  const paper = (b: Box, name: string, clip = "none") => {
    const el = document.createElement("div");
    el.className = name;
    Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, clipPath: clip });
    layer.append(el);
    return el;
  };
  const opening = !!now.sure && !was.sure;

  // Whoever is leaving folds away between the ones who stay.
  const first = opening ? OPEN * TURN : MOVE;
  for (const [id, s] of was.spots) {
    if (now.spots.has(id)) continue;
    go(paper(s.box, `paper c-${id}`, s.clip), [{ transform: "none" }, { transform: fit(away(id, now, down), s.box) }], { duration: first, easing: opening ? GROW : EASE, fill: "forwards" });
  }

  if (opening) {
    const { area } = now;
    const words: Box = down ? { ...area, x: 0, y: 0, w: area.x, h: host.clientHeight } : { ...area, x: 0, y: 0, w: host.clientWidth, h: area.y };
    layer.prepend(paper(words, "ground"));
    const from = was.spots.get(now.sure!) ?? { box: away(now.sure!, was, down), clip: "none" };
    const start = { ...from.box, w: Math.max(1, from.box.w), h: Math.max(1, from.box.h) };
    const sheet = paper(start, `paper c-${now.sure}`);
    const flat = "polygon(0 0, 100% 0, 100% 100%, 0 100%)";
    go(sheet, [{ transform: "none", clipPath: from.clip === "none" ? flat : from.clip, easing: GROW }, { offset: TURN, transform: fit(area, start), clipPath: flat, easing: "cubic-bezier(.2, .55, .3, 1)" }, { transform: fit(words, start), clipPath: flat }], { duration: OPEN, fill: "forwards" });
    const shade = document.createElement("i");
    sheet.append(shade);
    go(shade, [{ opacity: 1 }, { opacity: 0 }], { duration: OPEN, fill: "forwards" });
  }

  for (const li of list.children as Iterable<HTMLElement>) {
    const id = li.dataset.fold!;
    const to = now.spots.get(id);
    if (!to) continue;
    const from = was.spots.get(id);
    // The line has to know where a symbol will end up, not where it is on the way there.
    li.querySelectorAll(".slot").forEach((x) => landing.set(x, to.slot));
    if (!opening && !(now.sure && was.sure)) go(li.querySelector(".bg")!, [{ transform: fit(from?.box ?? away(id, was, down), to.box) }, { transform: "none" }], { duration: MOVE, easing: EASE });
    const slot = li.querySelector(".slot")!;
    if (!from) go(li.querySelector("button, .opened")!, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: MOVE });
    else if (now.sure) go(slot, [{ transform: `translate(${from.slot.cx - to.slot.cx}px, ${from.slot.cy - to.slot.cy}px) scale(${from.slot.w / to.slot.w})` }, { transform: "none" }], { duration: opening ? OPEN * 0.8 : MOVE, easing: EASE });
    else for (const part of slot.parentElement!.children) go(part, [{ transform: `translate(${from.slot.cx - to.slot.cx}px, ${from.slot.cy - to.slot.cy}px)` }, { transform: "none" }], { duration: MOVE, easing: EASE });
  }

  const mine = [...running];
  void Promise.allSettled(mine.map((a) => a.finished)).then(() => running[0] === mine[0] && running.length && stop());
  return stop;
}
