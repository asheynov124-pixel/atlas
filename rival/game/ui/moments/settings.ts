// The back room: sound, light, and the city's papers. Nothing in here can lose a city: every way out can be walked back.
import { el, swap, clamp, isCalm, shutMark } from '../kit.ts'
import { type App, Layer, later, paint, store, money, hours, cap } from './common.ts'
import { dayOf } from '../../../core/solo.ts'

const SPARE = 'hc.moments.spare'
/** Volume as a string of lamps: tap one, slide along them, or use the arrow keys. */
function lamps(label: string, value: number, set: (v: number) => void): HTMLElement {
  const n = 10, bulbs = Array.from({ length: n }, () => el('i')), said = el('span.val')
  const row = el('div.lamps', { role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '10' }, bulbs)
  let v = Math.round(clamp(value, 0, 1) * n)
  const draw = (): void => { bulbs.forEach((b, i) => b.classList.toggle('on', i < v)); row.setAttribute('aria-valuenow', String(v)); said.textContent = v === 0 ? 'off' : v === n ? 'full' : '' }
  const to = (x: number): void => { x = clamp(x, 0, n); if (x === v) return; v = x; draw(); set(v / n) }
  let on = false
  const at = (e: PointerEvent): void => { const r = row.getBoundingClientRect(), k = (e.clientX - r.left) / r.width; to(k < 0.035 ? 0 : Math.ceil(k * n)) }
  row.addEventListener('pointerdown', e => { on = true; try { row.setPointerCapture(e.pointerId) } catch { /* gone */ } const was = v; at(e); if (was === v && v === 1) to(0) })
  row.addEventListener('pointermove', e => { if (on) at(e) }); for (const k of ['pointerup', 'pointercancel'] as const) row.addEventListener(k, () => { on = false })
  row.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); to(v + d) } })
  draw()
  return el('div.set', el('span.name', label, said), row)
}
/** One of a few words, the chosen one underlined in ox. */
function words(label: string, list: [string, string][], at: string, pick: (v: string) => void): HTMLElement {
  const b = list.map(([v, t]) => el('button', { role: 'radio', 'aria-checked': String(v === at), onclick: () => { for (const x of b) x.setAttribute('aria-checked', String(x === b[list.findIndex(y => y[0] === v)])); pick(v) } }, t))
  return el('div.set', el('span.name', label), el('div.pickone', { role: 'radiogroup', 'aria-label': label }, b))
}
export async function settings(app: App): Promise<void> {
  const L = new Layer('back', { label: 'Settings' }), end = later<void>(), shut = (): void => end.done()
  L.onescape = shut
  const page = el('article.act.paper.room'), msg = el('p.msg', { role: 'status', hidden: true })
  const tell = (t: string, bad = false, undo?: () => void): void => { swap(msg, t, undo ? [' ', el('button.phrase', { onclick: undo }, 'Undo it')] : null); msg.hidden = false; msg.classList.toggle('bad', bad); msg.scrollIntoView({ block: 'nearest', behavior: isCalm() ? 'auto' : 'smooth' }) }
  const st = app.settings
  const ago = (): string => { const s = app.saved; return s.note ? s.note : !s.at ? 'Not saved yet.' : Date.now() - s.at < 60000 ? 'Saved a moment ago.' : `Saved ${hours((Date.now() - s.at) / 1000)} ago.` }

  // ---- the papers of the city
  const papers = el('div.papers')
  function resting(): void {
    swap(papers, el('p.prose', `Day ${(dayOf(app.game) + 1).toLocaleString('en-GB')}, ${money(app.game.s.cash[0])} in hand. ${ago()} It lives in this browser only, so keep a copy somewhere else now and then.`),
      el('div.wordsrow', el('button.phrase', { onclick: take }, 'Take a copy'), el('button.phrase', { onclick: bring }, 'Bring one in'), store.get(SPARE) ? el('button.phrase', { onclick: () => void back() }, 'Put the last city back') : null))
  }
  async function take(): Promise<void> {
    const box = el<HTMLTextAreaElement>('textarea', { readonly: true, rows: 4, 'aria-label': 'Your city as text', spellcheck: 'false' })
    box.value = 'One moment.'
    swap(papers, el('p.prose', 'This is your whole city, folded small. Keep it as a file, or copy the text into a note.'), box, el('div.wordsrow', el('button.phrase', { onclick: () => void copy() }, 'Copy the text'), el('button.phrase', { onclick: file }, 'Save a file'), el('button.phrase', { onclick: resting }, 'Done')))
    let t = ''; try { t = await app.exportText() } catch { tell('The city could not be folded just now. It is still saved here.', true); return }
    box.value = t; box.onfocus = () => box.select()
    async function copy(): Promise<void> { let ok = false; try { await navigator.clipboard.writeText(t); ok = true } catch { box.focus(); box.setSelectionRange(0, t.length); try { ok = document.execCommand('copy') } catch { ok = false } } tell(ok ? 'Copied. Paste it somewhere safe.' : 'The browser would not copy it. The text is selected: copy it by hand.', !ok) }
    function file(): void { const d = new Date(), a = document.createElement('a'), u = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.href = u; a.download = `half-the-city-day-${dayOf(app.game) + 1}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.txt`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 20000); tell('Saved as a file.') }
  }
  function bring(): void {
    const box = el<HTMLTextAreaElement>('textarea', { rows: 4, placeholder: 'Paste the text here', 'aria-label': 'Text of a saved city', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' })
    const pick = el<HTMLInputElement>('input', { type: 'file', accept: '.txt,text/plain', hidden: true, onchange: async () => { const f = pick.files && pick.files[0]; if (!f) return; if (f.size > 4e6) { tell('That file is far too big to be a city.', true); return } box.value = await f.text(); tell(`Read ${f.name}. Now open it.`) } })
    swap(papers, el('p.prose', 'The city on the table is set aside first, so you can always go back to it.'), box, pick, el('div.wordsrow', el('button.phrase', { onclick: () => void open(box.value) }, 'Open this city'), el('button.phrase', { onclick: () => pick.click() }, 'Choose a file'), el('button.phrase', { onclick: resting }, 'Never mind')))
  }
  async function open(t: string): Promise<void> {
    t = t.trim()
    if (!t) { tell('There is nothing in the box yet.', true); return }
    let now = ''; try { now = await app.exportText() } catch { /* the app keeps its own spare as well */ }
    const no = await app.importText(t)
    if (no) { app.sound('deny'); tell(no.replace(/\.?$/, '.') + ' Your city is untouched.', true); return }
    if (now) { spare = now; store.set(SPARE, now) }
    app.sound('take'); resting(); tell('Opened. This is the city now.', false, () => void back())
  }
  let spare = ''
  async function back(): Promise<void> {
    const t = spare || store.get(SPARE) || ''; if (!t) return
    let now = ''; try { now = await app.exportText() } catch { /* as above */ }
    const no = await app.importText(t)
    if (no) { tell(no, true); return }
    spare = now; if (now) store.set(SPARE, now); else store.del(SPARE)
    app.sound('take'); resting(); tell('Your earlier city is back.', false, now ? () => void back() : undefined)
  }
  // ---- the end of a city
  const over = el('div.papers')
  function calmly(): void { swap(over, el('div.wordsrow', el('button.phrase', { onclick: raze }, 'Start again from one kiosk'))) }
  function raze(): void {
    const box = el<HTMLInputElement>('input.typed', { type: 'text', 'aria-label': 'Type the word one', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', oninput: () => go.setAttribute('aria-disabled', String(box.value.trim().toLowerCase() !== 'one')) })
    const go = el('button.btn.ox', { 'aria-disabled': 'true', onclick: async () => {
      if (box.value.trim().toLowerCase() !== 'one') { app.sound('deny'); box.focus(); return }
      try { const t = await app.exportText(); store.set(SPARE, t) } catch { tell('A copy could not be set aside, so nothing was changed.', true); return }
      if (!store.get(SPARE)) { tell('There is no room for a spare copy, so nothing was changed. Take a copy first.', true); return }
      end.done(); app.restart()
    } }, 'Start again')
    swap(over, el('p.prose', `All ${Math.max(1, app.game.s.cnt[0])} of your places go dark. A copy is set aside, and the back room can bring it back. Type the word `, el('b', 'one'), ' to go on.'), el('div.typedrow', box, go), el('div.wordsrow', el('button.phrase', { onclick: calmly }, 'Never mind')))
    box.focus({ preventScroll: true })
  }
  resting(); calmly()
  const made = el('div.made', { hidden: true }, el('p.prose', 'Half the City is one file. Every building, coin and note of music in it is worked out by arithmetic while you watch; there is not a single picture or recording inside.'), el('p.prose', 'The rivals were raised in a league. Hundreds of small minds played this city against each other for sixty days at a time, many thousands of times over, and the ones that won were asked to stay. The last of them is your lodger.'), el('p.prose', 'Nothing you do here leaves this browser. There is no account, no shop, and nobody counting.'))
  page.append(shutMark(shut), el('p.kick', 'The back room'), el('h1', 'Settings'),
    el('section', lamps('City sounds', st.sound, v => { app.set({ sound: v }); app.sound('collect') }), lamps('Music', st.music, v => app.set({ music: v }))),
    el('section', words('Picture', [['auto', 'Automatic'], ['high', 'Finest'], ['low', 'Lightest']], st.quality, v => app.set({ quality: v as any })), words('Motion', [['full', 'Full'], ['calm', 'Calm']], st.calm ? 'calm' : 'full', v => app.set({ calm: v === 'calm' })), 'vibrate' in navigator ? words('Vibration', [['on', 'On'], ['off', 'Off']], st.haptics ? 'on' : 'off', v => app.set({ haptics: v === 'on' })) : null),
    el('h2', 'The city\u2019s papers'), papers, msg,
    el('h2', 'Another beginning'), over,
    el('h2', 'How it was made'), el('div.wordsrow', el('button.phrase', { onclick: (e: Event) => { made.hidden = false; (e.currentTarget as HTMLElement).remove() } }, 'Read about it')), made,
    el('footer', el('button.btn.plain', { onclick: shut }, 'Close the door')))
  L.el.append(el('div.veil', { onclick: shut }), el('div.table', { onclick: (e: Event) => { if (e.target === e.currentTarget) shut() } }, page))
  app.sound('open'); await paint(); page.classList.add('leaf', 'down')
  await end.p; app.sound('close'); await L.close(380)
  void cap
}
