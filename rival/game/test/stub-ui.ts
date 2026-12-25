// The plainest interface that works. Only used while ui/ui.ts is missing.
import type { App, UI } from '../app-api.ts'
export function createUI(app: App, root: HTMLElement): UI {
  const d = document.createElement('pre'); d.style.cssText = 'position:absolute;left:18px;top:60px;margin:0;font:16px Georgia;pointer-events:none'; root.appendChild(d)
  const c = document.getElementById('city')!; let said = ''
  c.addEventListener('pointerdown', e => { const p = app.view.pick(e.clientX, e.clientY); app.view.select(p); if (p >= 0 && !app.do.tap(p)) app.do.upgrade(p) })
  let n = 0
  return { frame() { if (n++ % 12) return; const s = app.game.s; d.textContent = `${app.mode}  day ${(s.t / 240) | 0}\n${Math.floor(s.cash[0])}\n${said}` }, happen(h) { said = h.kind + ('say' in h ? ' ' + h.say.key : '') }, note(t) { said = t }, away(f) { said = f === null ? '' : 'away ' + f.toFixed(2) } }
}
