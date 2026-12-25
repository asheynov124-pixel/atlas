// The conductor: takes the big events from the app, one at a time, and gives everything else back to the everyday interface.
//   const stage = conduct(app, ui)      once, right after createUI(...)
// It shows the title, then the first lessons or the homecoming; arrivals, falls, ages, the last table, and duels watched again follow by themselves.
import { type App, style } from './common.ts'
import { title } from './title.ts'
import { firstRun, arrival, type FirstRun } from './firstrun.ts'
import { homecoming } from './homecoming.ts'
import { eraTurn, eraPreview } from './era.ts'
import { rivalFalls, successorArrives } from './fall.ts'
import { invitation, DuelHud, duelOver, replayDeck, theClub } from './finale.ts'
import { settings } from './settings.ts'
import { openPaper } from './newspaper.ts'
import { canTurn } from '../../../core/solo.ts'
import type { Happening } from '../../app-api.ts'
import type { UI } from '../ui.ts'
export { title, firstRun, arrival, homecoming, eraTurn, eraPreview, rivalFalls, successorArrives, invitation, DuelHud, duelOver, replayDeck, theClub, settings, openPaper }

export class Stage {
  private app: App; private ui: UI | null; private line: Promise<void> = Promise.resolve(); private waiting = 0; private hud: DuelHud | null = null; private deck = false; private lessons: FirstRun | null = null; private alive = true; private last = 0
  /** resolves when the title has been answered */
  begun: Promise<void>
  constructor(app: App, ui: UI | null = null, o: { title?: boolean } = {}) {
    style(); this.app = app; this.ui = ui
    if (ui) {
      // what the lessons will say is not said twice, not even while the title is still going
      if (app.game.era === 1 && app.game.s.t < 3600) for (const k of ['collect', 'build', 'runners']) (ui as any).hinted[k] = 1
      ui.takers.push(h => this.happen(h))
      ui.club = () => { void this.club() }; ui.backroom = () => { void this.settings() }
      ui.turn = () => { this.turn() } // the slip "Turn the era" opens the real thing
    }
    this.begun = o.title === false ? Promise.resolve() : title(app)
    this.line = this.begun.catch(() => {})
    void this.line.then(() => { if (this.lessons === null) this.teach() })
    const tick = (now: number): void => { if (!this.alive) return; requestAnimationFrame(tick); this.frame(now) }
    requestAnimationFrame(tick)
  }
  /** Nothing of ours is showing or waiting. */
  get idle(): boolean { return this.waiting === 0 }
  /** One moment after another, never two, and never on top of an open paper. */
  queue(f: () => Promise<unknown>, patient = true): Promise<void> {
    this.waiting++
    this.line = this.line.then(async () => {
      if (patient) for (let i = 0; i < 60 && this.ui && this.ui.panel; i++) await new Promise(r => setTimeout(r, 250)) // up to 15 s for whoever is reading
      this.ui?.panel?.sheet.close()
      try { await f() } catch (e) { console.error(e); document.documentElement.classList.remove('in-moment') } finally { this.waiting-- }
    })
    return this.line
  }
  private teach(): void { if (this.app.mode === 'city' && this.app.game.era === 1 && this.app.game.s.t < 3600) { this.lessons?.stop(); this.lessons = firstRun(this.app, this.ui || undefined) } }
  /** True when the event is ours. */
  happen(h: Happening): boolean {
    const app = this.app
    switch (h.kind) {
      case 'begin': if (this.lessons) this.teach(); return true
      case 'return': void this.queue(async () => { if (app.mode === 'city') await homecoming(app, h.report) }, false); return true
      case 'say':
        if (h.say.key === 'arrive' || h.say.key === 'arrive-memory') { if (app.mode !== 'city') return false; void this.queue(() => arrival(app, h.say)); return true }
        return h.say.key === 'defeat' || h.say.key === 'era'
      case 'defeat': void this.queue(() => rivalFalls(app, h.mogul, h.how)); return true
      case 'era': return true
      case 'canTurn': return true // the slip in the interface stays until it is opened
      case 'canFinale': void this.invite(); return true
      case 'finaleOver': void this.queue(async () => { const r = h.record, x = await duelOver(app, r); app.leaveFinale(); if (x === 'watch') await replayDeck(app, r.id); else if (x === 'again') await invitation(app, r.rival) }, false); return true
    }
    return false
  }
  // ---- doors for the interface
  /** The whole ceremony when the age can be turned, otherwise what is still missing. */
  turn(): void { void this.queue(() => (canTurn(this.app.game) ? eraTurn(this.app) : eraPreview(this.app)), false) }
  invite(id?: string): Promise<void> { return this.queue(() => invitation(this.app, id), !id) }
  club(): Promise<void> { return this.queue(async () => { const x = await theClub(this.app); if (!x) return; if ('sit' in x) await invitation(this.app, x.sit); else await replayDeck(this.app, x.watch) }, false) }
  settings(): Promise<void> { return this.queue(() => settings(this.app), false) }
  paper(): Promise<void> { return this.queue(() => openPaper(this.app), false) }
  frame(now: number): void {
    const { app } = this, dt = Math.min(100, now - this.last); this.last = now
    if (app.mode === 'finale' && !app.game.s.over) { if (!this.hud) this.hud = new DuelHud(app); this.hud.frame(dt) } else if (this.hud) { this.hud.dispose(); this.hud = null }
    // a duel opened from anywhere else gets the same deck
    const id = app.mode === 'watch' && app.playback?.duel?.id
    if (id && !this.deck && !document.documentElement.classList.contains('watching') && this.idle) { this.deck = true; void replayDeck(app, id).then(() => { this.deck = false }) }
  }
  dispose(): void { this.alive = false; this.hud?.dispose(); this.lessons?.stop() }
}
/** ui: the UI object, or what createUI() returned. */
export function conduct(app: App, ui: UI | { ui: UI } | null = null, o: { title?: boolean } = {}): Stage { return new Stage(app, ui && 'ui' in ui ? ui.ui : (ui as UI | null), o) }
