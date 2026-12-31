// Runs the real Wayfold screen without a browser: a small stand-in for React's hooks, plus the few
// browser objects the app touches. Tests read the elements it returns and press its buttons.
import { registerHooks } from "node:module";
import "./load.mjs";

const HOOKS = `
let cells = [], at = 0, waiting = false, effects = [], spots = new Map(), seen = new Set();
export let view = null;
let App;
const cell = (make) => (cells[at] ??= make(), cells[at++]);
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const redraw = () => { if (!waiting) { waiting = true; queueMicrotask(draw); } };
// Wayfold's own parts are drawn too, each keeping its state while it stays on screen. Markdown is left as it is.
const LEAVE = new Set(["Markdown", "Sources"]);
function expand(node, path) {
  if (Array.isArray(node)) return node.map((n, i) => expand(n, path + "/" + (n?.key ?? i)));
  if (!node || typeof node !== "object") return node;
  if (node.type?.prototype?.render) return expand(node.props.children, path + ":" + node.type.name + (node.key ?? "")); // only the guard around a screen
  if (typeof node.type === "function" && !LEAVE.has(node.type.name)) {
    const spot = path + ":" + node.type.name + (node.key ?? "");
    seen.add(spot);
    if (!spots.has(spot)) spots.set(spot, []);
    [cells, at] = [spots.get(spot), 0];
    return expand(node.type(node.props), spot);
  }
  const children = node.props?.children;
  return children === undefined ? node : { ...node, props: { ...node.props, children: expand(children, path + ">") } };
}
export function draw() {
  waiting = false; effects = []; seen = new Set();
  view = expand({ type: App, props: {} }, "");
  for (const [spot, gone] of spots) if (!seen.has(spot)) { spots.delete(spot); for (const c of gone) c.off?.(); }
  for (const run of effects) run();
}
export const mount = (app) => { App = app; draw(); };
export const useState = (first) => {
  const c = cell(() => { const c = { v: typeof first === "function" ? first() : first }; c.set = (x) => { const v = typeof x === "function" ? x(c.v) : x; if (!Object.is(v, c.v)) { c.v = v; redraw(); } }; return c; });
  return [c.v, c.set];
};
export const useRef = (v) => cell(() => ({ current: v }));
export const useMemo = (make, deps) => { const c = cell(() => ({})); if (!same(c.deps, deps)) { c.v = make(); c.deps = deps; } return c.v; };
export const useCallback = (fn, deps) => useMemo(() => fn, deps);
export const useEffect = (fn, deps) => { const c = cell(() => ({})); if (!same(c.deps, deps)) { c.deps = deps; effects.push(() => { c.off?.(); c.off = fn(); }); } };
export const useLayoutEffect = useEffect;
export const useDeferredValue = (v) => v;
export const useId = () => "id";
export const memo = (part) => part;
export const Fragment = Symbol("Fragment");
export class Component { constructor(props) { this.props = props; } setState() {} }
export const useSyncExternalStore = (listen, get) => { const c = cell(() => ({})); useEffect(() => listen(redraw), []); return (c.v = get()); };
`;
const REACT = "data:text/javascript," + encodeURIComponent(HOOKS);
registerHooks({
  resolve: (spec, context, next) => (spec === "react" && context.parentURL?.includes("/src/") ? { url: REACT, shortCircuit: true } : next(spec, context)),
});

const every = globalThis.setInterval;
globalThis.setInterval = (...a) => every(...a).unref(); // the app's clock shouldn't keep a finished test running

const stored = new Map();
globalThis.localStorage ??= { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => void stored.set(k, String(v)), removeItem: (k) => void stored.delete(k) };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver ??= globalThis.ResizeObserver;
globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: {}, scrollY: 0 });
globalThis.document = Object.assign(new EventTarget(), {
  visibilityState: "visible",
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  documentElement: { dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} } },
});

/** Requests to /api/chat, newest last. Each can be answered a line at a time. */
export const requests = [];
globalThis.fetch = async (url, init) => {
  if (url !== "/api/chat") return Response.json({ skills: [] });
  let out;
  const body = new ReadableStream({ start: (c) => (out = c) });
  const line = (obj) => out.enqueue(new TextEncoder().encode(JSON.stringify(obj) + "\n"));
  const request = {
    body: JSON.parse(init.body),
    stopped: false,
    say: (...lines) => lines.forEach(line),
    close: () => out.close(),
    drop: () => out.error(new TypeError("network error")),
    finish: (...lines) => (lines.forEach(line), out.close()),
  };
  init.signal.addEventListener("abort", () => {
    request.stopped = true;
    out.error(new DOMException("Aborted", "AbortError"));
  });
  requests.push(request);
  return new Response(body);
};

const react = await import(REACT);
const { default: Wayfold } = await import("../../src/components/Wayfold.tsx");
export const TANK_KEY = "wf_fluid_v1";
react.mount(Wayfold);

/** Let everything in flight arrive and be drawn. */
export const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

function* walk(node) {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (node && typeof node === "object") {
    yield node;
    yield* walk(node.props?.children);
  }
}
const textOf = (node) => {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node == null || typeof node === "boolean") return "";
  if (typeof node !== "object") return String(node);
  return typeof node.props?.text === "string" ? node.props.text : textOf(node.props?.children);
};

export const all = (match) => [...walk(react.view)].filter(match);
export const byClass = (name) => all((n) => typeof n.props?.className === "string" && n.props.className.split(" ").includes(name)).map(textOf);
export const button = (name, which) => all((n) => n.type === "button" && (n.props["aria-label"] === name || n.props.title === name || textOf(n).startsWith(name))).at(which === "last" ? -1 : 0);
export const box = () => all((n) => n.type === "textarea")[0];

/** Presses the last button with this name when `which` is "last", such as Portal under the newest answer. */
export async function press(name, which) {
  const b = button(name, which);
  if (!b) throw new Error(`No “${name}” button on screen`);
  if (!b.props.disabled) b.props.onClick();
  await settle();
}
export async function type(text) {
  box().props.onChange({ target: { value: text } });
  await settle();
}
export async function enter() {
  box().props.onKeyDown({ key: "Enter", nativeEvent: {}, preventDefault() {} });
  await settle();
}
await settle();
