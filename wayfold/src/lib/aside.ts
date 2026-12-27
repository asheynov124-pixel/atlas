// News you've seen or set aside, on this device.

const KEY = "wf_aside_v1";
const MOST = 200;

export function loadAside(): ReadonlySet<string> {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(x) ? x.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveAside(keys: ReadonlySet<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...keys].slice(-MOST)));
  } catch {
    // The worst that happens is seeing the same news twice.
  }
}
