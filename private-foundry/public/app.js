/* Private Foundry: the phone side. Polls the Mac every 2 s, renders one bay at a time, and
 * makes every consequential action physical: hold 1.5 s to approve, hold 3 s + PIN to re-arm. */
'use strict';

const POLL_MS = 2000;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const S = {
  state: null,
  active: Number(localStorage.getItem('foundry.bay')) || 1,
  offset: 0,            // server clock minus phone clock, ms
  online: true,
  busy: false,          // a state fetch is in flight
  again: false,         // ...and another was asked for meanwhile
  hold: null,           // the press-and-hold in progress, if any
  renderQueued: false,  // a render waiting for the thumb to lift
  passOpen: new Set(),
  inflight: new Set(),
  killPending: localStorage.getItem('foundry.killPending') === '1',
  pin: '',
  cleanArmedUntil: 0,
};

/* ------------------------------------------------------------------ formatting */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowS = () => (Date.now() + S.offset) / 1000;
const money = (v) => '$' + Math.abs(Number(v) || 0).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (v, unit = 'USD') => {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  const sign = n > 0.0001 ? '+' : n < -0.0001 ? '−' : '';
  return unit === 'BB' ? `${sign}${Math.abs(n).toFixed(2)} bb` : `${sign}${money(n)}`;
};
const tone = (v) => (v > 0.0001 ? 'pos' : v < -0.0001 ? 'neg' : '');
const px = (v) => (v === null || v === undefined ? '—' : Number(v).toFixed(2));
const words = (s) => String(s || '').replace(/_/g, ' ').toLowerCase();

function fmtDur(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (d) return `${d}d ${h}h ${String(m).padStart(2, '0')}m`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
function ago(sec) {
  if (sec < 60) return `${Math.max(0, Math.round(sec))}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}
function clock(ts) {
  const d = new Date(ts * 1000), today = new Date(Date.now() + S.offset);
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------------------ network */

async function api(path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const opts = body === undefined
      ? { cache: 'no-store', signal: ctl.signal }
      : { method: 'POST', cache: 'no-store', signal: ctl.signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const res = await fetch(path, opts);
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function refresh() {
  if (S.busy) { S.again = true; return; }
  S.busy = true;
  try {
    if (S.killPending) await sendKill(true);
    const r = await api('./api/state');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    S.state = r.data;
    S.offset = r.data.server_time * 1000 - Date.now();
    setOnline(true);
    try { localStorage.setItem('foundry.last', JSON.stringify(r.data)); } catch { /* full */ }
  } catch {
    setOnline(false);
    if (!S.state) {
      try { S.state = JSON.parse(localStorage.getItem('foundry.last') || 'null'); } catch { /* bad */ }
    }
  } finally {
    S.busy = false;
  }
  render();
  if (S.again) { S.again = false; refresh(); }
}

function setOnline(on) {
  S.online = on;
  $('#offline').hidden = on;
  document.body.classList.toggle('is-offline', !on);
}

/* ------------------------------------------------------------------ icons */

const ICONS = {
  'wsop-dojo': '<path d="M12 3c-3 4-7 6.5-7 10a4 4 0 0 0 6.2 3.3L10 21h4l-1.2-4.7A4 4 0 0 0 19 13c0-3.5-4-6-7-10Z" fill="currentColor"/>',
  'schwab-desk': '<path d="M3 20h18M5 16l4-5 4 3 6-8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  'bid-dissector': '<rect x="5" y="4" width="14" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9 3.5h6v3H9zM8.5 11h7M8.5 15h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  'piano-coach': '<path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="17.5" cy="16" r="2.5" fill="currentColor"/>',
  'parcel-radar': '<path d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11Z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.2" fill="currentColor"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.7"/>',
};
const icon = (slug) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[slug] || ICONS.lock}</svg>`;

/* ------------------------------------------------------------------ render */

function render() {
  if (S.hold) { S.renderQueued = true; return; }
  S.renderQueued = false;
  const st = S.state;
  if (!st) return;
  renderHeader(st);
  renderHalt(st);
  renderTabs(st);
  renderBay(st);
  tick();
}

function renderHeader(st) {
  const badge = $('#badge');
  const unlocked = st.bays.filter((b) => b.mode !== 'LOCKED');
  const armed = unlocked.filter((b) => b.mode === 'SHADOW' || b.mode === 'LIVE_CAPPED');
  // Fixed strings only (no server text), so innerHTML is safe here.
  let text = 'ARMED · SHADOW', short = 'SHADOW', cls = 'armed';
  if (st.global_halted) { text = 'SAFE HALT'; short = 'HALT'; cls = 'halted'; }
  else if (!armed.length) { text = 'ALL PAUSED'; short = 'PAUSED'; cls = 'paused'; }
  else if (armed.some((b) => b.mode === 'LIVE_CAPPED')) { text = 'ARMED · LIVE CAP'; short = 'LIVE CAP'; cls = 'paused'; }
  badge.innerHTML = `<span class="bl">${text}</span><span class="bs" aria-hidden="true">${short}</span>`;
  badge.className = `badge ${cls}`;
}

function renderHalt(st) {
  $('#halt').hidden = !st.global_halted;
  if (st.global_halted && st.halt) {
    $('#halt-detail').textContent =
      `Halted at ${clock(st.halt.halted_at)} · ${words(st.halt.reason)}. Every bay is stopped.`;
  }
}

function renderTabs(st) {
  const counts = {};
  st.pending_cards.forEach((c) => { counts[c.bay_id] = (counts[c.bay_id] || 0) + 1; });
  $('#tabs').innerHTML = st.bays.map((b) => {
    const locked = b.mode === 'LOCKED';
    const n = counts[b.id] || 0;
    return `<button type="button" class="tab${locked ? ' is-locked' : ''}" data-tab="${b.id}"
      ${b.id === S.active ? 'aria-current="page"' : ''} aria-label="${esc(b.name)}${locked ? ' (locked)' : ''}${n ? `, ${n} pending` : ''}">
      ${icon(locked ? 'lock' : b.slug)}<span>${esc(b.short_name)}</span>
      ${n ? `<span class="count">${n}</span>` : ''}${b.mode === 'HALTED' ? '<span class="count halted">!</span>' : ''}
    </button>`;
  }).join('');
}

function renderBay(st) {
  const bay = st.bays.find((b) => b.id === S.active) || st.bays[0];
  S.active = bay.id;
  const root = $('#bay');
  if (bay.mode === 'LOCKED') {
    root.innerHTML = lockedView(bay, st);
  } else {
    const cards = st.pending_cards.filter((c) => c.bay_id === bay.id);
    root.innerHTML = `
      <div class="bay-head">
        <h1>${esc(bay.name)}</h1>
        <p>${esc(bay.mission)}</p>
        <span class="mode-chip ${esc(bay.mode)}">${esc(bay.mode.replace('_', ' '))}</span>
        ${bay.post_session_only ? '<div class="legal-note">Post-session only. Phone off the table during play (NRS 465.075).</div>' : ''}
      </div>
      ${healthWidget(bay)}
      ${scoreWidget(bay)}
      ${queueWidget(bay, cards, st)}
      ${breakerWidget(bay, st)}`;
  }
  $$('[data-frac]', root).forEach((el) => el.style.setProperty('--frac', el.dataset.frac));
}

function lockedView(bay, st) {
  const g = st.gate;
  const frac = Math.min(1, g.days / Math.max(1, g.target));
  return `<section class="widget locked">
    ${icon('lock')}
    <h1>${esc(bay.name)}</h1>
    <p>${esc(bay.mission)}</p>
    <p class="dim">${esc(bay.unlock_rule)}</p>
    <div class="gate meter">
      <div class="meter-label"><span>Bay 1 progress</span><span class="num">${g.days} / ${g.target} profitable days</span></div>
      <div class="meter-bar"><div class="meter-fill" data-frac="${frac}"></div></div>
    </div>
  </section>`;
}

function healthWidget(bay) {
  const oauth = bay.oauth_label
    ? (bay.oauth_expires_at
      ? `<span class="pill" data-oauth="${bay.oauth_expires_at}" data-label="${esc(bay.oauth_label)}"></span>`
      : `<span class="pill amber">${esc(bay.oauth_label)}: not reported yet</span>`)
    : '';
  const worker = bay.worker_pid ? `worker PID ${bay.worker_pid}` : 'no worker registered';
  return `<section class="widget">
    <div class="w-head"><h2>Sensor &amp; token health</h2><span class="meta num">${bay.sensor_latency_ms} ms</span></div>
    <div class="health" data-hb="${bay.last_heartbeat_at || ''}">
      <span class="dot"></span><span class="line1">…</span>
      <span class="line2">${esc(bay.sensor_name || 'No sensor configured')} · ${worker}</span>
    </div>
    ${oauth}
  </section>`;
}

function scoreWidget(bay) {
  const sb = bay.scoreboard, unit = bay.unit_label;
  const days = bay.shadow_days_passed, target = bay.shadow_days_target;
  const R = 32, C = 2 * Math.PI * R, frac = Math.min(1, days / Math.max(1, target));
  const rows = bay.recent_ledger.map((r) => {
    const fill = r.worst_fill_price === null ? '' :
      ` · fill ${px(r.worst_fill_price)} (${r.side === 'SELL' ? 'bid' : 'ask'})`;
    const lat = r.human_latency_sec === null ? '' : ` · ${r.human_latency_sec}s`;
    const est = r.human_action === 'APPROVED' ? r.approved_delta : r.raw_system_delta;
    const outcome = r.outcome_net === null
      ? '<span class="dim">open</span>'
      : `<span class="${tone(r.outcome_net)}">${signed(r.outcome_net, unit)}</span>`;
    return `<tr><td><span class="t">${esc(r.title)}</span>
      <span class="s"><span class="tag ${r.human_action}">${r.human_action}</span>${fill}${lat} · est ${signed(est, unit)}${r.quote_source === 'signal-only' && r.human_action === 'APPROVED' && r.worst_fill_price !== null ? ' · no fresh quote' : ''}</span></td>
      <td>${outcome}</td></tr>`;
  }).join('');
  return `<section class="widget">
    <div class="w-head"><h2>${sb.window_days}-day shadow scoreboard</h2><span class="meta num">${sb.proposals} proposals</span></div>
    <div class="score-top">
      <svg class="ring" viewBox="0 0 76 76" role="img" aria-label="${days} of ${target} profitable shadow days">
        <circle class="track" cx="38" cy="38" r="${R}" fill="none" stroke-width="7"/>
        <circle class="arc" cx="38" cy="38" r="${R}" fill="none" stroke-width="7"
          stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - frac)).toFixed(2)}" transform="rotate(-90 38 38)"/>
        <text x="38" y="38" text-anchor="middle" dominant-baseline="central">${days}/${target}</text>
      </svg>
      <div class="score-copy"><b>Day ${days} of ${target}</b> toward the live gate. A day counts only
        when your approved, <em>settled</em> shadow trades made money. Estimates never count.</div>
    </div>
    <div class="metrics">
      <div class="metric"><span>Net (settled)</span><b class="${tone(sb.net_settled)}">${signed(sb.net_settled, unit)}</b><small>${sb.settled} settled</small></div>
      <div class="metric"><span>Win rate</span><b>${sb.win_rate === null ? '—' : sb.win_rate.toFixed(0) + '%'}</b><small>max drawdown ${signed(-sb.max_drawdown, unit)}</small></div>
      <div class="metric"><span>Raw system edge</span><b class="${tone(sb.raw_system_edge)}">${signed(sb.raw_system_edge, unit)}</b><small>est., every proposal</small></div>
      <div class="metric"><span>Your approved edge</span><b class="${tone(sb.approved_edge)}">${signed(sb.approved_edge, unit)}</b><small>${sb.median_latency_sec === null ? 'est.' : `est. · median ${sb.median_latency_sec}s to decide`}</small></div>
    </div>
    ${sb.left_on_table ? `<p class="footnote">Cards you passed on or let expire went on to make
      <b class="${tone(sb.left_on_table)}">${signed(sb.left_on_table, unit)}</b>. That is your filter's report card.</p>` : ''}
    ${rows ? `<details class="ledger-wrap"><summary>Recent shadow ledger</summary>
      <table class="ledger"><tbody>${rows}</tbody></table></details>` : ''}
  </section>`;
}

function cardView(c) {
  const unit = c.unit_label;
  const spread = c.signal_bid !== null && c.signal_ask !== null ? (c.signal_ask - c.signal_bid).toFixed(2) : '—';
  const ev = c.risk_usd * c.edge_pct / 100 - c.fee_drag_usd;
  const chips = [];
  if (c.signal_bid !== null || c.signal_ask !== null) {
    chips.push(c.side === 'SELL' ? `Sell at the bid ${px(c.signal_bid)}` : `Buy at the ask ${px(c.signal_ask)}`);
  }
  chips.push(`<span class="${tone(ev)}">EV ${signed(ev, unit)}</span>`);
  let gov = '';
  if (c.governor) {
    const warns = c.governor.findings.filter((f) => f.level === 'WARN').length;
    gov = `<span class="chip ${warns ? 'warn' : 'ok'}">Governor: ${warns ? `${warns} warning${warns > 1 ? 's' : ''}` : 'clear'}</span>`;
  }
  if (c.session_ended_at) chips.push(`Session ended ${ago(nowS() - c.session_ended_at)}`);
  const open = S.passOpen.has(c.id);
  return `<article class="card" data-card="${c.id}" data-expires="${c.expires_at}" data-created="${c.created_at}">
    <div class="card-top"><h3>${esc(c.title)}</h3><span class="ttl-left">—</span></div>
    <div class="ttl-bar"><div class="ttl-fill"></div></div>
    <p class="thesis">${esc(c.thesis)}</p>
    <div class="math">
      <div><span>EDGE</span><b>${c.edge_pct.toFixed(1)}%</b></div>
      <div><span>FEE DRAG</span><b>${unit === 'BB' ? '—' : money(c.fee_drag_usd)}</b></div>
      <div><span>SPREAD</span><b>${spread}</b></div>
      <div><span>RISK</span><b>${unit === 'BB' ? `${c.risk_usd.toFixed(0)} bb` : money(c.risk_usd)}</b></div>
    </div>
    ${c.deterministic_summary ? `<p class="det">${esc(c.deterministic_summary)}</p>` : ''}
    <div class="chips">${chips.map((x) => (x.startsWith('<span class="chip') ? x : `<span class="chip">${x}</span>`)).join('')}${gov}</div>
    ${open ? `<div class="reasons" role="group" aria-label="Why pass?">
      <button type="button" data-reason="THIN_EDGE" data-card="${c.id}">Thin edge</button>
      <button type="button" data-reason="BAD_TIMING" data-card="${c.id}">Bad timing</button>
      <button type="button" data-reason="BAD_DATA" data-card="${c.id}">Bad data</button></div>` : ''}
    <div class="actions">
      <button type="button" class="btn-pass" data-pass="${c.id}" aria-expanded="${open}">PASS</button>
      <button type="button" class="hold" data-hold="approve" data-card="${c.id}" data-hold-ms="1500"
        aria-label="Press and hold for 1.5 seconds to approve">
        <span class="hold-fill" aria-hidden="true"></span><span class="hold-label">HOLD 1.5s TO APPROVE</span></button>
    </div>
  </article>`;
}

function queueWidget(bay, cards) {
  return `<section class="widget">
    <div class="w-head"><h2>Approval queue</h2><span class="meta num">${cards.length} pending</span></div>
    <div class="queue">${cards.length ? cards.map(cardView).join('')
      : `<div class="empty">${bay.mode === 'HALTED' ? 'Bay paused. New cards are refused until you resume it.'
        : 'Nothing to decide. Engines post to /api/cards/ingest; Settings → Simulate to try the hold.'}</div>`}</div>
  </section>`;
}

function breakerWidget(bay, st) {
  const armed = bay.mode === 'SHADOW' || bay.mode === 'LIVE_CAPPED';
  const used = bay.daily_used_usd, cap = bay.daily_cap_usd, frac = Math.min(1, used / Math.max(1, cap));
  const meter = bay.unit_label === 'USD'
    ? `<div class="meter"><div class="meter-label"><span>Risk approved today</span><span>${money(used)} / ${money(cap)} cap</span></div>
       <div class="meter-bar"><div class="meter-fill ${frac >= 0.9 ? 'red' : frac >= 0.6 ? 'amber' : ''}" data-frac="${frac}"></div></div></div>`
    : '<p class="footnote">Drill bay: no dollars at risk, so no dollar cap applies.</p>';
  const feed = bay.recent_events.map((e) =>
    `<li class="${e.severity}"><time>${clock(e.created_at)}</time><span class="msg">${esc(e.message)}</span></li>`).join('');
  return `<section class="widget">
    <div class="w-head"><h2>Circuit breaker</h2><span class="meta">${esc(bay.mode)}</span></div>
    <div class="switch-row">
      <span class="lbl">${armed ? 'Bay armed' : 'Bay paused'}
        <small>${armed ? 'Switch off to pause this bay and kill its pending cards.' : 'New cards are refused while paused.'}</small></span>
      <button type="button" class="switch" role="switch" aria-checked="${armed}" data-toggle="${bay.id}"
        aria-label="Bay armed" ${st.global_halted ? 'disabled' : ''}></button>
    </div>
    ${meter}
    <ul class="feed">${feed || '<li><time></time><span class="msg dim">No events yet.</span></li>'}</ul>
  </section>`;
}

/* ------------------------------------------------------------------ live clocks */

function tick() {
  const st = S.state;
  if (!st) return;
  const t = nowS();
  $$('[data-expires]').forEach((el) => {
    const exp = +el.dataset.expires, made = +el.dataset.created;
    const left = Math.max(0, exp - t);
    el.style.setProperty('--frac', String(Math.min(1, left / Math.max(1, exp - made))));
    const lab = $('.ttl-left', el);
    if (lab) lab.textContent = left > 0 ? fmtDur(left) : 'expired';
    el.classList.toggle('ttl-warn', left > 0 && left < 60);
    el.classList.toggle('ttl-dead', left <= 0);
  });
  $$('[data-hb]').forEach((el) => {
    const hb = Number(el.dataset.hb);
    const dot = $('.dot', el), l1 = $('.line1', el);
    let cls = 'stale', text = 'No heartbeat yet';
    if (hb) {
      const age = t - hb;
      if (age < 10) { cls = 'ok'; text = `Live · beat ${ago(age)}`; }
      else if (age < 60) { cls = 'lag'; text = `Lagging · beat ${ago(age)}`; }
      else { text = `Stale · last beat ${ago(age)}`; }
    }
    dot.className = `dot ${cls}`;
    l1.textContent = text;
  });
  $$('[data-oauth]').forEach((el) => {
    const left = Number(el.dataset.oauth) - t;
    el.className = `pill ${left <= 0 ? 'dead' : left < 86400 ? 'red' : left < 172800 ? 'amber' : ''}`;
    el.textContent = left <= 0 ? `${el.dataset.label}: expired, re-authorize`
      : `${el.dataset.label}: ${fmtDur(left)}`;
  });
  const live = st.bays.filter((b) => b.mode !== 'LOCKED' && b.last_heartbeat_at && t - b.last_heartbeat_at < 60).length;
  const feeds = st.bays.filter((b) => b.mode !== 'LOCKED').length;
  $('#workers').textContent = `${live}/${feeds} feeds live`;
}

/* ------------------------------------------------------------------ press and hold */

function startHold(btn, pointerId, x, y) {
  if (S.hold || btn.disabled || !S.online) return;
  const ms = Number(btn.dataset.holdMs) || 1500;
  const t0 = performance.now();
  S.hold = { btn, pointerId, x, y, done: false, raf: 0 };
  btn.classList.add('holding');
  haptic(8);
  const step = (now) => {
    if (!S.hold || S.hold.btn !== btn) return;
    const p = Math.min(1, (now - t0) / ms);
    btn.style.setProperty('--p', String(p));
    if (p >= 1) { S.hold.done = true; finishHold(btn); return; }
    S.hold.raf = requestAnimationFrame(step);
  };
  S.hold.raf = requestAnimationFrame(step);
}

function endHold() {
  const h = S.hold;
  if (!h) return;
  cancelAnimationFrame(h.raf);
  if (!h.done) {
    h.btn.classList.remove('holding');
    h.btn.style.setProperty('--p', '0');
  }
  S.hold = null;
  if (S.renderQueued) render();
}

function finishHold(btn) {
  btn.classList.remove('holding');
  btn.classList.add('done');
  haptic(30);
  const kind = btn.dataset.hold;
  S.hold = null;
  if (kind === 'approve') {
    const card = S.state.pending_cards.find((c) => c.id === Number(btn.dataset.card));
    if (card) decide(card, 'APPROVE');
  } else if (kind === 'rearm') {
    btn.style.setProperty('--p', '0');
    btn.classList.remove('done');
    openSheet('pin');
  }
  if (S.renderQueued) render();
}

document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('[data-hold]');
  if (!btn) return;
  e.preventDefault();
  try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  startHold(btn, e.pointerId, e.clientX, e.clientY);
});
document.addEventListener('pointermove', (e) => {
  const h = S.hold;
  if (h && e.pointerId === h.pointerId && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 36) endHold();
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) =>
  document.addEventListener(t, (e) => { if (S.hold && e.pointerId === S.hold.pointerId) endHold(); }));
document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-hold]')) e.preventDefault(); });
document.addEventListener('keydown', (e) => {
  const btn = e.target.closest && e.target.closest('[data-hold]');
  if (btn && (e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startHold(btn, 'key', 0, 0); }
  if (e.key === 'Escape') closeSheets();
});
document.addEventListener('keyup', (e) => {
  if (S.hold && S.hold.pointerId === 'key' && (e.key === ' ' || e.key === 'Enter')) endHold();
});

/* ------------------------------------------------------------------ actions */

async function decide(card, action, reason = null) {
  if (S.inflight.has(card.id)) return;
  S.inflight.add(card.id);
  const el = $(`[data-card="${card.id}"].card`);
  if (el) el.classList.add('busy');
  try {
    const r = await api(`./api/cards/${card.id}/decide`,
      { action, idempotency_key: card.idempotency_key, pass_reason: reason });
    if (r.ok) {
      const l = r.data.ledger || {};
      if (action === 'APPROVE') {
        toast(card.unit_label === 'BB'
          ? `Approved: into the drill deck · est ${signed(l.approved_delta, 'BB')}`
          : `Approved · scored at the ${card.side === 'SELL' ? 'bid' : 'ask'} ${px(l.worst_fill_price)} · est ${signed(l.approved_delta)}`, 'ok');
      } else {
        toast(`Passed (${words(reason) || 'no reason'}). Still graded in the ledger.`, 'ok');
      }
    } else {
      toast(r.data.error || `Refused (${r.status}).`, 'bad');
    }
  } catch {
    toast('Connection dropped. Safe to retry: a card can never be approved twice.', 'bad');
  } finally {
    S.inflight.delete(card.id);
    S.passOpen.delete(card.id);
    await refresh();
  }
}

async function sendKill(silent = false) {
  try {
    const r = await api('./api/kill', {});
    if (r.ok) {
      S.killPending = false;
      localStorage.removeItem('foundry.killPending');
      const w = (r.data.workers || []).length;
      toast(`Halted. ${r.data.cards_killed ?? 0} card(s) killed, ${w} worker(s) signalled.`, 'bad');
      return true;
    }
    if (!silent) toast(r.data.error || `Kill refused (${r.status}).`, 'bad');
  } catch {
    if (!silent) toast('Kill NOT delivered: no connection. Retrying every 2 s until it lands.', 'bad');
  }
  return false;
}

async function doKill() {
  closeSheets();
  haptic(40);
  S.killPending = true;
  localStorage.setItem('foundry.killPending', '1');
  if (await sendKill()) refresh();
}

async function submitPin() {
  const pin = S.pin;
  S.pin = '';
  const r = await api('./api/rearm', { pin }).catch(() => ({ ok: false, status: 0, data: {} }));
  if (r.ok) {
    closeSheets();
    toast(`Re-armed. ${r.data.bays_restored} bay(s) back in SHADOW.`, 'ok');
    refresh();
    return;
  }
  const dots = $('#pin-dots');
  dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
  haptic(60);
  $('#pin-msg').textContent = r.status === 403
    ? `Wrong PIN. ${r.data.attempts_left} ${r.data.attempts_left === 1 ? 'try' : 'tries'} before a 10-minute lockout.`
    : r.status === 429 ? `Locked out. Try again in ${fmtDur(r.data.retry_after || 600)}.`
      : (r.data.error || 'No connection.');
  renderPin();
}

function renderPin() {
  $$('#pin-dots i').forEach((d, i) => d.classList.toggle('on', i < S.pin.length));
}

async function toggleBay(id) {
  const r = await api(`./api/bays/${id}/toggle`, {}).catch(() => ({ ok: false, data: { error: 'No connection.' } }));
  toast(r.ok ? (r.data.mode === 'HALTED' ? 'Bay paused. Its pending cards were killed.' : 'Bay armed in SHADOW.') : r.data.error, r.ok ? 'ok' : 'bad');
  refresh();
}

/* ------------------------------------------------------------------ sheets */

function openSheet(name) {
  closeSheets(false);
  clearTimeout(toastTimer); $('#toast').hidden = true;   // a stale toast has no business over a sheet
  if (name === 'settings') renderSettings();
  if (name === 'pin') { S.pin = ''; $('#pin-msg').textContent = ''; renderPin(); }
  $('#scrim').hidden = false;
  $(`#sheet-${name}`).hidden = false;
  document.body.classList.add('sheet-open');
}

function closeSheets() {
  $$('.sheet').forEach((s) => { s.hidden = true; });
  $('#scrim').hidden = true;
  document.body.classList.remove('sheet-open');
  S.pin = '';
}

function renderSettings() {
  const st = S.state || {};
  const bay = (st.bays || []).find((b) => b.id === S.active);
  const armedBay = bay && (bay.mode === 'SHADOW' || bay.mode === 'LIVE_CAPPED') ? bay
    : (st.bays || []).find((b) => b.mode === 'SHADOW' || b.mode === 'LIVE_CAPPED');
  const local = st.local_api || 'http://127.0.0.1:8420';
  const slug = armedBay ? armedBay.slug : 'schwab-desk';
  const curl = `curl -X POST ${local}/api/cards/ingest \\
  -H 'Content-Type: application/json' \\
  -d '{"bay_slug":"${slug}","idempotency_key":"engine-0001",
       "title":"Filing vs. price divergence","thesis":"Two plain sentences.",
       "side":"BUY","qty":100,"signal_bid":0.41,"signal_ask":0.43,
       "edge_pct":6.5,"risk_usd":43,"fee_drag_usd":0.70,"ttl_sec":300}'`;
  const a = st.audit || {};
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller ? 'active' : (window.isSecureContext ? 'starting' : 'off (needs https)');
  $('#settings-body').innerHTML = `
    <div class="set-group"><h3>Feed it a card</h3>
      <p>Any engine on the Mac posts here. Bay 1 cards also need <code>session_ended_at</code>; cards that name an <code>order</code> or <code>related_symbols</code> go through the trade governor.</p>
      <pre class="code">${esc(curl)}</pre></div>
    <div class="set-group"><h3>Test the controls</h3>
      <button class="btn" type="button" data-sim="${armedBay ? armedBay.id : ''}" ${armedBay && !st.global_halted ? '' : 'disabled'}>
        Simulate a card in ${esc(armedBay ? armedBay.short_name : '—')}</button></div>
    <div class="set-group"><h3>Start real tracking</h3>
      <p>Clean Slate deletes the sample cards and seeded history. Your own cards, your ledger rows, and the audit trail stay.</p>
      <button class="btn danger" type="button" data-clean>Clean slate</button></div>
    <div class="set-group"><h3>Out-of-band kill</h3>
      <p>No phone? From any terminal on the Mac: <code>touch data/FOUNDRY_HALT.lock</code>. The server obeys within a second.</p></div>
    <div class="set-group"><h3>This install</h3>
      <dl class="kv">
        <dt>Audit chain</dt><dd class="${a.ok ? 'pos' : 'neg'}">${a.ok ? 'intact' : `BROKEN at event ${a.broken_at}`} · ${a.events ?? 0} events · head ${esc(a.head || '')}</dd>
        <dt>Re-arm PIN</dt><dd class="${st.pin_is_default ? 'neg' : ''}">${st.pin_is_default ? 'public default: set FOUNDRY_PIN' : 'custom'}</dd>
        <dt>Secure context</dt><dd>${window.isSecureContext ? 'yes' : 'no: use tailscale serve'}</dd>
        <dt>Installed app</dt><dd>${standalone ? 'yes' : 'no: Share → Add to Home Screen'}</dd>
        <dt>Service worker</dt><dd>${sw}</dd>
        <dt>Version</dt><dd>${esc(st.version || '')}</dd>
      </dl></div>`;
}

/* ------------------------------------------------------------------ clicks */

document.addEventListener('click', async (e) => {
  const t = e.target;
  const tab = t.closest('[data-tab]');
  if (tab) {
    S.active = Number(tab.dataset.tab);
    localStorage.setItem('foundry.bay', String(S.active));
    render();
    window.scrollTo({ top: 0 });
    return;
  }
  if (t.closest('#gear')) return openSheet('settings');
  if (t.closest('#kill-btn')) return openSheet('kill');
  if (t.closest('#kill-confirm')) return doKill();
  if (t.closest('[data-close]') || t.closest('#scrim')) return closeSheets();
  const pass = t.closest('[data-pass]');
  if (pass) {
    const id = Number(pass.dataset.pass);
    if (S.passOpen.has(id)) S.passOpen.delete(id); else S.passOpen.add(id);
    return render();
  }
  const reason = t.closest('[data-reason]');
  if (reason) {
    const card = S.state.pending_cards.find((c) => c.id === Number(reason.dataset.card));
    if (card) decide(card, 'PASS', reason.dataset.reason);
    return;
  }
  const tog = t.closest('[data-toggle]');
  if (tog && !tog.disabled) return toggleBay(Number(tog.dataset.toggle));
  const digit = t.closest('[data-digit]');
  if (digit && S.pin.length < 4) {
    S.pin += digit.dataset.digit;
    renderPin();
    if (S.pin.length === 4) submitPin();
    return;
  }
  if (t.closest('[data-del]')) { S.pin = S.pin.slice(0, -1); renderPin(); return; }
  const sim = t.closest('[data-sim]');
  if (sim && !sim.disabled) {
    const r = await api('./api/admin/simulate-card', { bay_id: Number(sim.dataset.sim) })
      .catch(() => ({ ok: false, data: { error: 'No connection.' } }));
    closeSheets();
    if (r.ok) { S.active = r.data.card.bay_id; toast('Simulated card added. Hold to approve, or pass.', 'ok'); }
    else toast(r.data.error, 'bad');
    return refresh();
  }
  const clean = t.closest('[data-clean]');
  if (clean) {
    if (Date.now() > S.cleanArmedUntil) {
      S.cleanArmedUntil = Date.now() + 4000;
      clean.textContent = 'Tap again to delete the sample data';
      clean.classList.add('armed-danger');
      setTimeout(() => { if (clean.isConnected) { clean.textContent = 'Clean slate'; clean.classList.remove('armed-danger'); } }, 4000);
      return;
    }
    S.cleanArmedUntil = 0;
    const r = await api('./api/admin/clean-slate', {}).catch(() => ({ ok: false, data: { error: 'No connection.' } }));
    closeSheets();
    toast(r.ok ? `Clean slate: ${r.data.cards_deleted} sample card(s) and ${r.data.ledger_rows_deleted} ledger row(s) removed.` : r.data.error, r.ok ? 'ok' : 'bad');
    return refresh();
  }
});

/* ------------------------------------------------------------------ odds and ends */

let toastTimer = 0;
function toast(msg, kind = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

/* Android vibrates. iOS Safari has no navigator.vibrate at all; toggling an <input switch> is the
 * one haptic tick iOS 17.4+ gives a web page, and only inside a user gesture. Best effort. */
function haptic(ms = 12) {
  try {
    if (navigator.vibrate) { navigator.vibrate(ms); return; }
    const l = $('#haptic');
    if (l) l.click();
  } catch { /* no haptics here */ }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('online', refresh);
window.addEventListener('offline', () => setOnline(false));
window.addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* still works, just not offline */ });
}

(function loop() {
  if (!document.hidden) refresh();
  setTimeout(loop, POLL_MS);
}());
setInterval(tick, 250);
