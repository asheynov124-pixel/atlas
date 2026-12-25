// Portraits come from the interface; until a face exists there, a figure stands against its own lit window.
let maker: ((m: number, tone?: string) => string) | null = null
export function setPortraits(f: (mogul: number, tone?: string) => string): void { maker = f }
export function portrait(m: number): string {
  if (maker) return maker(m)
  return `<svg viewBox="0 0 100 120" aria-hidden="true"><defs><radialGradient id="mopg" cx=".7" cy=".3" r=".9"><stop offset="0" stop-color="#5d86a6"/><stop offset=".45" stop-color="#223a52"/><stop offset="1" stop-color="#0a1220"/></radialGradient><clipPath id="moov"><ellipse cx="50" cy="60" rx="45" ry="55"/></clipPath></defs><ellipse cx="50" cy="60" rx="49" ry="59" fill="#0a111c"/><ellipse cx="50" cy="60" rx="47" ry="57" fill="none" stroke="#a9d5f5" stroke-width="1.2"/><g clip-path="url(#moov)"><rect width="100" height="120" fill="url(#mopg)"/><path d="M4 124C6 100 24 92 38 88L62 88C78 92 92 100 96 124Z" fill="#0c1420"/><path d="M36 50C36 30 64 30 64 50 64 66 58 76 50 76S36 66 36 50Z" fill="#0c1420"/><path d="M62 42C66 54 62 70 52 76M66 90C80 94 90 104 93 120" fill="none" stroke="#c5e4f8" stroke-width="1.400"/></g></svg>`
}
