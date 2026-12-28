/** The page a guest sees first. Plain HTML with no scripts: it has one job, and it must open on any phone. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Nothing may run here, load from elsewhere, or put this page inside another one. */
export const DOOR_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title>
<style>
:root{--bg:#f7f3ec;--card:#fffdf9;--ink:#26211b;--soft:#6b6257;--line:#c9bfb0;--go:#26211b;--on:#fffdf9;--bad:#a8321a;--tile:#f0b14a}
@media (prefers-color-scheme:dark){:root{--bg:#191613;--card:#24201c;--ink:#f4eee5;--soft:#b3a899;--line:#5c5347;--go:#f4eee5;--on:#191613;--bad:#ff9d85;--tile:#e0a03a}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font:17px/1.5 ui-rounded,-apple-system,system-ui,"Segoe UI",sans-serif}
main{width:100%;max-width:380px}
.tile{display:grid;place-items:center;width:64px;height:64px;border-radius:18px;background:var(--tile);color:#26211b;font-size:30px;font-weight:700}
h1{margin:20px 0 4px;font-size:30px;line-height:1.15;letter-spacing:-.02em;overflow-wrap:anywhere}
p{margin:0;color:var(--soft)}
form{margin-top:28px}
label{display:block;font-weight:600;margin-bottom:8px}
input,button{width:100%;height:54px;border-radius:14px;font:inherit}
input{padding:0 16px;border:1px solid var(--line);background:var(--card);color:var(--ink);font-size:18px}
input:focus-visible,button:focus-visible{outline:3px solid var(--tile);outline-offset:2px}
button{margin-top:12px;border:0;background:var(--go);color:var(--on);font-weight:600;cursor:pointer}
.bad{margin-top:10px;color:var(--bad);font-weight:500}
</style></head><body><main>${body}</main></body></html>`;

export function doorPage(o: { app: string; until: string; problem?: 'no' | 'wait' }) {
  const letter = [...o.app.trim()][0]?.toUpperCase() ?? 'A';
  const problem = o.problem === 'no' ? 'That isn’t the passcode. Check it and try again.' : o.problem === 'wait' ? 'Too many wrong tries. Try again later, or ask the person who shared it for a new passcode.' : '';
  return page(o.app, `<div class="tile" aria-hidden="true">${esc(letter)}</div>
<h1>${esc(o.app)}</h1>
<p>Shared with you privately, until ${esc(o.until)}.</p>
<form method="post"><label for="p">Passcode</label>
<input id="p" name="passcode" type="text" required autofocus autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="100"${problem ? ' aria-describedby="e" aria-invalid="true"' : ''}>
${problem ? `<p class="bad" id="e" role="alert">${problem}</p>` : ''}
<button>Open it</button></form>`);
}

/** The same words for a link that ended, was turned off or never was, so nobody learns which. */
export function closedPage() {
  return page('This link doesn’t work', `<div class="tile" aria-hidden="true">?</div>
<h1>This link doesn’t work any more</h1>
<p>It may have ended or been turned off. Ask the person who sent it for a new one.</p>`);
}
