// The Bridge core: one honest reading of the repository, shared by all four versions.
// It holds facts and rules only. No looks, no words a version must use.
import SNAP from './snapshot.json';
const REPO = SNAP.repo, API = `https://api.github.com/repos/${REPO}`, WEB = `https://github.com/${REPO}`;
const H = 36e5, D = 24 * H, t = s => s ? Date.parse(s) : 0;

/* ---------- storage that never throws (sandboxed frames refuse localStorage) ---------- */
const mem = {};
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem('bridge:' + k); return v == null ? (k in mem ? mem[k] : d) : JSON.parse(v); } catch { return k in mem ? mem[k] : d; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem('bridge:' + k, JSON.stringify(v)); return true; } catch { return false; } },
};
export const isPreview = (() => { try { return window.name === 'bridge-preview'; } catch { return false; } })();

/* ---------- the rules, in words. Show these to the reader. ---------- */
export const RULES = {
  moving: 'Moving: a commit in the 24 hours before the data was read.',
  slowing: 'Slowing: last commit 1 to 7 days before the data was read.',
  stopped: 'Stopped: no commit for more than 7 days.',
  landed: 'Landed: its latest pull request was merged and it holds no newer commits.',
  closed: 'Closed: its latest pull request was closed without merging.',
  adrift: 'Adrift: commits that main does not have, and no open pull request.',
  needs: 'Needs you: an open pull request that is marked ready, has a failing check, or conflicts with main. Only you can merge it, answer it or close it. Drafts are left out: they are still the build\'s job until they stop.',
  stuck: 'Stuck: an open pull request that conflicts with main, has a failing check, or has had no commit for more than 7 days.',
  score: 'Urgency: failing check +50, conflict +40, marked ready +30, review comments +10, commit in the last 7 days +20. Your own ranking always comes first.',
  checks: 'Checks: only the newest run of each named check on the newest commit counts. No checks means nobody tested it, not that it passed.',
  unseen: 'GitHub shows commits, not thoughts. A build may be working right now without having pushed anything; the Bridge cannot see that.',
};

/* ---------- live data laid over the snapshot ---------- */
let data = structuredClone(SNAP), live = { state: 'snapshot', at: SNAP.takenAt, note: 'Snapshot taken when this page was built.', remaining: null, resetAt: null };
const subs = new Set();
export const subscribe = f => (subs.add(f), () => subs.delete(f));
const tell = () => subs.forEach(f => { try { f(model()); } catch (e) { console.error(e); } });
const cached = store.get('live');
if (cached && t(cached.takenAt) > t(SNAP.takenAt)) { data = cached; live = { ...live, state: 'cached', at: cached.takenAt, note: 'Read from GitHub on your last visit.' }; }

const failing = c => ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(c.conclusion);
const newestChecks = cs => { const m = {}; for (const c of cs || []) if (!m[c.name] || t(c.at) >= t(m[c.name].at)) m[c.name] = c; return Object.values(m); };

const NAMES = { 'claude/confident-darwin-0h4m94': 'Atlas Studio', 'claude/beautiful-keller-qgs7f6': 'Atlas Studio (first build)', 'sanctum-ci': 'Sanctum CI', 'claude/bridge-prototypes': 'The Bridge', 'claude/rival-studio': 'Rival Studio', 'claude/rival-league': 'Rival League', 'claude/atlas-audit': 'Atlas Audit', 'claude/kind-lovelace-jii4zs': 'Settings .gitignore', 'claude/nice-hawking-nynnpu': 'Gemini review doc', 'cursor/jarvis-os-mark-i-1f91': 'Jarvis OS', 'claude/new-session-4wwt8d': 'Sixteen Bannehr', 'claude/loving-babbage-k2hihq': 'Scroll-craft' };
const titleCase = s => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
function nameOf(b, pr) {
  if (NAMES[b.name]) return NAMES[b.name];
  if (pr) {
    const colon = pr.title.match(/^([^:]{3,28}):/); if (colon && !/^(add|fix)/i.test(colon[1])) return titleCase(colon[1]);
    const add = pr.title.match(/^Add ([A-Z][\w-]*(?: [A-Z][\w-]*){0,2})/); if (add) return add[1];
  }
  const stem = b.name.replace(/^(claude|cursor)\//, '').replace(/-[a-z0-9]*\d[a-z0-9]*$/, '');
  const f = (b.folders || []).find(x => x !== '(root)' && x[0] !== '.');
  return b.name.startsWith('cursor/') || !f ? titleCase(stem) : titleCase(f);
}

/** Everything a version needs, computed as of the moment the data was read (never as of "now"). */
export function model({ since = awaySince() } = {}) {
  const asOf = t(data.takenAt), user = store.get('user', { aside: {}, rank: [] });
  const byBranch = {}; for (const p of data.pulls) (byBranch[p.branch] ||= []).push(p);
  const builds = data.branches.map(b => {
    const prs = (byBranch[b.name] || []).sort((x, y) => y.number - x.number), pr = prs.find(p => p.state === 'open') || prs[0] || null;
    const open = pr?.state === 'open', last = t(b.at), age = asOf - last, checks = newestChecks(b.checks), bad = checks.filter(failing), running = checks.filter(c => c.status !== 'completed');
    const motion = age <= D ? 'moving' : age <= 7 * D ? 'slowing' : 'stopped';
    const conflict = open && pr.mergeable === 'dirty', remarks = open ? pr.reviewComments || 0 : 0;
    const landed = pr?.state === 'merged' && (b.ahead === 0 || b.sha === pr.sha);
    const stage = open ? (pr.draft ? 'draft' : 'ready') : landed ? 'landed' : pr?.state === 'closed' ? 'closed' : 'adrift';
    const why = []; let score = 0; const add = (n, code, text) => { score += n; why.push({ code, text, points: n }); };
    if (open) {
      if (bad.length) add(50, 'failing', `${bad.length} failing check${bad.length > 1 ? 's' : ''}: ${bad.map(c => c.name).join(', ')}`);
      if (conflict) add(40, 'conflict', 'Conflicts with main, so it cannot be merged as it stands');
      if (!pr.draft) add(30, 'ready', 'Marked ready and waiting for you to merge or close it');
      if (remarks) add(10, 'remarks', `${remarks} review comments on it`);
      if (age <= 7 * D) score += 20;
    }
    const needsYou = why.length > 0, stuckWhy = open ? [bad.length && 'a check is failing', conflict && 'it conflicts with main', age > 7 * D && `no commit for ${ago(age)}`].filter(Boolean) : [], stuck = stuckWhy.length > 0;
    const id = b.name;
    return { id, name: nameOf(b, pr), branch: b.name, maker: b.name.split('/')[0] === 'cursor' ? 'Cursor' : b.name.startsWith('claude/') ? 'Claude' : 'Unmarked', pr, prs, stage, motion, stuck, stuckWhy, needsYou, why, score,
      lastCommitAt: b.at, lastMessage: b.msg, ageMs: age, age: ago(age), ahead: b.ahead, behind: b.behind, commits: b.commits || [], folders: b.folders || [],
      checks, failing: bad, running, checksState: bad.length ? 'failing' : running.length ? 'running' : checks.some(c => c.conclusion === 'success') ? 'passing' : checks.length ? 'inconclusive' : 'none',
      conflict, mergeable: pr?.mergeable || null, aside: isAside(user.aside[id], asOf), asideUntil: user.aside[id]?.until || null,
      rank: user.rank.indexOf(id), url: open || pr ? `${WEB}/pull/${pr.number}` : `${WEB}/tree/${encodeURIComponent(b.name).replace(/%2F/g, '/')}`,
      links: { pr: pr && `${WEB}/pull/${pr.number}`, files: pr && `${WEB}/pull/${pr.number}/files`, checks: pr && `${WEB}/pull/${pr.number}/checks`, branch: `${WEB}/tree/${b.name}` } };
  });
  const order = (a, b) => (a.rank < 0) - (b.rank < 0) || (a.rank >= 0 ? a.rank - b.rank : 0) || b.score - a.score || a.ageMs - b.ageMs;
  const desk = builds.filter(b => !b.aside);
  const needs = desk.filter(b => b.needsYou).sort(order), stuck = desk.filter(b => b.stuck).sort(order);
  const moving = desk.filter(b => b.motion === 'moving').sort((a, b) => a.ageMs - b.ageMs), adrift = desk.filter(b => b.stage === 'adrift').sort((a, b) => a.ageMs - b.ageMs);
  return { repo: REPO, web: WEB, asOf: data.takenAt, live: { ...live }, since: new Date(since).toISOString(), builds, open: desk.filter(b => b.pr?.state === 'open').sort(order), needs, stuck, moving, adrift,
    aside: builds.filter(b => b.aside), landed: builds.filter(b => b.stage === 'landed'), changes: changes(builds, since), next: next(desk, needs), rules: RULES,
    counts: { branches: builds.length, open: builds.filter(b => b.pr?.state === 'open').length, needs: needs.length, stuck: stuck.length, moving: moving.length, adrift: adrift.length, merged: data.pulls.filter(p => p.state === 'merged').length } };
}
const isAside = (a, now) => !!a && (!a.until || t(a.until) > Math.max(now, Date.now()));

function changes(builds, since) {
  const out = [], of = {}; for (const b of builds) of[b.branch] = b;
  for (const p of data.pulls) {
    const b = of[p.branch], base = { build: b || null, pr: p, name: b ? b.name : p.title, url: `${WEB}/pull/${p.number}` };
    if (t(p.mergedAt) > since) out.push({ ...base, kind: 'merged', at: p.mergedAt, text: p.title });
    else if (p.state === 'closed' && t(p.closedAt) > since) out.push({ ...base, kind: 'closed', at: p.closedAt, text: p.title });
    if (t(p.createdAt) > since) out.push({ ...base, kind: 'opened', at: p.createdAt, text: p.title });
  }
  for (const b of builds) { const n = b.commits.filter(c => t(c.at) > since); if (n.length || t(b.lastCommitAt) > since) out.push({ build: b, pr: b.pr, name: b.name, url: b.url, kind: 'pushed', at: b.lastCommitAt, count: n.length || 1, text: b.lastMessage }); 
    for (const c of b.failing) if (t(c.at) > since) out.push({ build: b, pr: b.pr, name: b.name, url: c.url || b.url, kind: 'failed', at: c.at, text: `${c.name} failed` }); }
  return out.sort((a, b) => t(b.at) - t(a.at));
}
/** One suggestion with its reason: your own first pick, then finish what is closest to landing, then clear the most urgent. */
function next(desk, needs) {
  const mine = desk.filter(b => b.rank >= 0 && b.pr?.state === 'open').sort((a, b) => a.rank - b.rank)[0];
  if (mine) return { build: mine, reason: 'You ranked it first.', kind: kindFor(mine) };
  const near = desk.filter(b => b.pr?.state === 'open' && b.motion === 'moving' && b.checksState === 'passing' && !b.conflict).sort((a, b) => a.ageMs - b.ageMs)[0];
  if (near) return { build: near, reason: `Closest to landing: checks pass, no conflicts, last commit ${near.age} before this was read.`, kind: 'review' };
  if (needs[0]) return { build: needs[0], reason: needs[0].why.map(w => w.text).join('. ') + '.', kind: kindFor(needs[0]) };
  const go = desk.find(b => b.motion === 'moving'); return go ? { build: go, reason: 'Nothing needs you. This is the freshest work.', kind: 'status' } : null;
}
export const kindFor = b => b.failing.length ? 'fix' : b.conflict ? 'conflict' : b.stage === 'ready' ? (b.motion === 'stopped' ? 'revive' : 'review') : b.stage === 'adrift' ? 'openpr' : b.motion === 'stopped' ? 'revive' : b.stage === 'draft' ? 'finish' : 'status';

/* ---------- drafts. The page cannot send these; they are for copying. ---------- */
export const DRAFT_KINDS = { fix: 'Fix the failing check', conflict: 'Clear the conflict', review: 'Get it ready to merge', finish: 'Finish the draft', revive: 'Finish it or say why not', openpr: 'Open a pull request', wrap: 'Wrap up and close', status: 'Tell me where it stands' };
export function draft(b, kind = kindFor(b), extra = '') {
  const where = b.pr ? `pull request #${b.pr.number} ("${b.pr.title}"), branch ${b.branch}` : `branch ${b.branch}`;
  const facts = [`Last commit ${b.age} before ${stamp(data.takenAt)}: "${b.lastMessage}"`, b.ahead != null && `${b.ahead} commit${b.ahead === 1 ? '' : 's'} main does not have, ${b.behind} behind main`, b.pr?.state === 'open' && `${b.pr.files} files, +${b.pr.additions} / -${b.pr.deletions}`, `Checks: ${b.checksState === 'none' ? 'none have run' : b.checksState}`, b.conflict && 'It conflicts with main'].filter(Boolean);
  const ask = {
    fix: [`Fix the failing check${b.failing.length > 1 ? 's' : ''}: ${b.failing.map(c => c.name).join(', ') || 'see the checks tab'}.`, 'Read the log first and tell me the real cause in one sentence.', 'Do not skip or weaken a test to make it pass.', 'Push the fix and confirm the check is green.'],
    conflict: ['Merge main into this branch and resolve the conflicts.', `Main has moved ${b.behind ?? 'many'} commits since. If the work is already on main in another form, say so and stop.`, 'Run the project\'s tests after merging.', 'Push, and tell me anything you had to choose between.'],
    review: ['Bring this to the point where I can merge it with confidence.', 'Test it as a person would use it and fix what you find.', b.checksState === 'none' ? 'No checks have run here, so say exactly what you tested yourself.' : 'Make sure every check is green on the newest commit.', 'End with what is finished, what is not, and whether you would merge it.'],
    finish: ['Finish this draft.', 'List what is left, do it, and test it.', 'Mark the pull request ready when it is, or tell me the one decision you need from me.'],
    revive: ['This has stopped. Look at it fresh against today\'s main.', 'Tell me in three sentences: is it still worth having, what is missing, and how big is the rest?', 'If it is worth it, bring it up to date and finish it. If not, recommend that I close it. Do not close it yourself.'],
    openpr: ['This branch has work that never got a pull request.', 'Check whether main already has it. If not, bring it up to date and open a draft pull request that says what it does and what is missing.', 'If it is not worth keeping, say so and stop. Do not delete the branch.'],
    wrap: ['Stop adding to this.', 'Push anything unsaved, write down what works and what does not in the pull request, and recommend merge or close.'],
    status: ['Tell me where this stands: what works, what is broken, what you would do next, and what you need from me.', 'Do not change any code yet.'],
  }[kind];
  return `Work on ${where}, in ${REPO}.\n\n${ask.map((l, i) => `${i + 1}. ${l}`).join('\n')}${extra ? `\n\nAlso: ${extra.trim()}` : ''}\n\nWhat the repository showed at ${stamp(data.takenAt)}:\n${facts.map(f => `- ${f}`).join('\n')}`;
}
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try { const a = document.createElement('textarea'); a.value = text; a.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch { return false; }
}

/* ---------- your own marks, kept on this device ---------- */
const user = f => { const u = store.get('user', { aside: {}, rank: [] }); f(u); store.set('user', u); tell(); };
export const setAside = (id, hours = null) => user(u => { u.aside[id] = { at: new Date().toISOString(), until: hours ? new Date(Date.now() + hours * H).toISOString() : null }; });
export const bringBack = id => user(u => { delete u.aside[id]; });
export const setRank = ids => user(u => { u.rank = [...new Set(ids)]; });
export const rankFirst = id => user(u => { u.rank = [id, ...u.rank.filter(x => x !== id)]; });
export const rankMove = (id, step) => user(u => { const r = u.rank; let i = r.indexOf(id); if (i < 0) { r.push(id); i = r.length - 1; } const j = Math.max(0, Math.min(r.length - 1, i + step)); r.splice(j, 0, r.splice(i, 1)[0]); });
export const unrank = id => user(u => { u.rank = u.rank.filter(x => x !== id); });

/* ---------- "while you were away" ---------- */
const seenBefore = store.get('seen'), openedAt = Date.now();
export function awaySince() { const s = store.get('since'); if (s) return s; return seenBefore && seenBefore < openedAt - H / 2 ? Math.min(seenBefore, t(data.takenAt)) : t(SNAP.takenAt) - 12 * H; }
/** true when this device has a real earlier visit; false means the 12 hours before the snapshot are shown, and the page should say so. */
export const hasEarlierVisit = () => !!(seenBefore && seenBefore < openedAt - H / 2);
/** Choose the window yourself: hours before the data was read, or null for automatic. */
export const setWindow = hours => { store.set('since', hours ? t(data.takenAt) - hours * H : null); tell(); };
if (!isPreview) { const mark = () => store.set('seen', Date.now()); try { addEventListener('pagehide', mark); } catch {} }

/* ---------- live refresh: public interface, no sign-in, 60 requests an hour ---------- */
let busy = null;
export const MIN_GAP = 5 * 60e3;
export function refresh({ force = false } = {}) {
  if (busy) return busy;
  if (isPreview) return Promise.resolve(live);
  const lim = store.get('limit');
  if (lim && lim.remaining < 4 && lim.resetAt > Date.now()) { live = { ...live, state: 'limited', resetAt: lim.resetAt, note: `GitHub's hourly allowance is used up. It resets at ${clock(lim.resetAt)}. Showing what was read at ${stamp(data.takenAt)}.` }; tell(); return Promise.resolve(live); }
  if (!force && Date.now() - t(data.takenAt) < MIN_GAP) return Promise.resolve(live);
  live = { ...live, state: 'loading', note: 'Asking GitHub.' }; tell();
  return busy = pull().catch(e => { live = { ...live, state: e.limited ? 'limited' : 'offline', resetAt: e.resetAt || null, note: e.limited ? `GitHub's hourly allowance is used up. It resets at ${clock(e.resetAt)}. Showing what was read at ${stamp(data.takenAt)}.` : `GitHub could not be reached from here. Showing what was read at ${stamp(data.takenAt)}.` }; }).then(() => { busy = null; tell(); return live; });
}
async function get(path) {
  const c = new AbortController(), k = setTimeout(() => c.abort(), 12000);
  try {
    const r = await fetch(path.startsWith('http') ? path : API + path, { signal: c.signal, headers: { Accept: 'application/vnd.github+json' } });
    const left = +r.headers.get('x-ratelimit-remaining'), resetAt = +r.headers.get('x-ratelimit-reset') * 1000;
    if (resetAt) { live.remaining = left; store.set('limit', { remaining: left, resetAt }); }
    if (r.status === 429 || (r.status === 403 && left === 0)) throw Object.assign(new Error('limited'), { limited: true, resetAt: resetAt || Date.now() + H });
    if (!r.ok) throw new Error('GitHub ' + r.status); return await r.json();
  } finally { clearTimeout(k); }
}
const line = s => (s || '').split('\n')[0].slice(0, 140);
async function pull() {
  const startedAt = new Date().toISOString();
  const [prs, brs] = await Promise.all([get('/pulls?state=all&sort=updated&direction=desc&per_page=100'), get('/branches?per_page=100')]);
  const nx = structuredClone(data), oldPr = new Map(nx.pulls.map(p => [p.number, p])), oldBr = new Map(nx.branches.map(b => [b.name, b]));
  for (const p of prs) {
    const o = oldPr.get(p.number) || { reviews: [], additions: null, deletions: null, files: null, commits: null, comments: 0, reviewComments: 0, body: '', mergeable: null };
    const moved = o.sha !== p.head.sha;
    oldPr.set(p.number, { ...o, number: p.number, title: p.title, state: p.merged_at ? 'merged' : p.state, draft: p.draft, branch: p.head.ref, sha: p.head.sha, createdAt: p.created_at, updatedAt: p.updated_at, mergedAt: p.merged_at, closedAt: p.closed_at, ...(moved ? { mergeable: null, partial: true } : {}) });
  }
  nx.pulls = [...oldPr.values()];
  const fresh = [];
  nx.branches = brs.filter(b => b.name !== 'main').map(b => { const o = oldBr.get(b.name); if (o && o.sha === b.commit.sha) return o; const n = { ...(o || { name: b.name, ahead: null, behind: null, commits: [], folders: [], checks: [], at: null, msg: '' }), sha: b.commit.sha }; fresh.push(n); return n; });
  // Only what moved gets a closer look, newest pull requests first, so one refresh stays far below the hourly allowance.
  const openOn = new Map(prs.filter(p => p.state === 'open').map(p => [p.head.ref, p.number]));
  fresh.sort((a, b) => openOn.has(b.name) - openOn.has(a.name));
  let skipped = 0;
  await Promise.all(fresh.map(async (b, i) => {
    if (i >= 6) { skipped++; try { if (i < 14) { const c = await get(`/commits/${b.sha}`); b.at = c.commit.committer.date; b.msg = line(c.commit.message); } } catch (e) { if (e.limited) throw e; } b.checks = []; b.partial = true; return; }
    const c = await get(`/compare/main...${encodeURIComponent(b.name)}?per_page=100`).catch(e => { if (e.limited) throw e; return null; });
    if (c) { b.ahead = c.ahead_by; b.behind = c.behind_by; b.commits = c.commits.slice(-60).map(x => ({ sha: x.sha.slice(0, 7), at: x.commit.committer.date, msg: line(x.commit.message) })); b.folders = [...new Set((c.files || []).map(f => f.filename.includes('/') ? f.filename.split('/')[0] : '(root)'))].slice(0, 4); }
    const own = b.commits.at(-1); if (own && b.sha.startsWith(own.sha)) { b.at = own.at; b.msg = own.msg; } else { const x = await get(`/commits/${b.sha}`); b.at = x.commit.committer.date; b.msg = line(x.commit.message); }
  }));
  // Checks can change without a commit, so re-read them for the open pull requests that are still moving.
  const hot = nx.branches.filter(b => openOn.has(b.name) && Date.now() - t(b.at) < 3 * D).sort((a, b) => t(b.at) - t(a.at)).slice(0, 6);
  await Promise.all(hot.map(async b => {
    const r = await get(`/commits/${b.sha}/check-runs?per_page=100`); b.checks = r.check_runs.map(c => ({ name: c.name, status: c.status, conclusion: c.conclusion, at: c.completed_at || c.started_at, url: c.html_url }));
    const p = await get(`/pulls/${openOn.get(b.name)}`), o = nx.pulls.find(q => q.number === p.number); Object.assign(o, { additions: p.additions, deletions: p.deletions, files: p.changed_files, commits: p.commits, comments: p.comments, reviewComments: p.review_comments, mergeable: p.mergeable_state, partial: false });
  }));
  nx.branches = nx.branches.filter(b => b.at); nx.takenAt = startedAt; data = nx; store.set('live', nx);
  live = { ...live, state: 'live', at: startedAt, note: `Read live from GitHub at ${clock(startedAt)}.${skipped ? ` ${skipped} branches got a lighter look to stay inside the hourly allowance.` : ''}` };
}

/* ---------- words for time ---------- */
export function ago(ms) { ms = Math.max(0, ms); const m = Math.round(ms / 6e4), h = Math.round(ms / H), d = Math.round(ms / D); return m < 1 ? 'under a minute' : m < 60 ? `${m} minute${m > 1 ? 's' : ''}` : h < 36 ? `${h} hour${h > 1 ? 's' : ''}` : `${d} days`; }
export const clock = x => new Date(x).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const stamp = x => new Date(x).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** Test hook: replace the data (used by the test pages to try failing checks, empty fleets and so on). */
export const _load = d => { data = d; tell(); };
export const _snapshot = SNAP;
