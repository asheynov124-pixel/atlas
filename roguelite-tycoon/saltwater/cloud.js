// The account save. A phone app may clear the browser's own storage between visits, so the lasting copy
// lives in the viewer's private part of the page's database. Browser storage is only the quick copy.
// Rules: an empty game is never written; every write first reads the account copy and gives way to a better one.
const Cloud = (() => {
  let doc = null, state = 'looking', settled = false, busy = false, dirty = false, timer = 0, wait = 4000, api = null, mine = [], theirs = [], fails = 0, why = '';
  const DEAD = /invalid_argument|revoked|not_granted|capability|transform|quota/, ua = navigator.userAgent, kind = /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'other';
  /** A short record of what saving did, kept beside the save, so a fault can be traced. */
  const note = what => { mine.push(new Date().toISOString().slice(5, 19) + ' ' + kind + ' ' + what); if (mine.length > 12) mine.shift() };
  /** A call that never answers must not hold up every later save. */
  const within = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), 15000))]);
  const set = s => { if (state !== s) { state = s; api.changed(s) } };
  const off = w => { why = w; note('off: ' + w); doc = null; clearTimeout(timer); timer = 0; set('device') };
  const failed = (e, at) => { const c = e && e.code || String(e && e.message || e).slice(0, 60); note(at + ' failed: ' + c); if (DEAD.test(c)) off(c); else { set('waiting'); wait = Math.min(wait * 2, 60000) } };
  /** Read the account copy and let the game take it if it is the better one. True when it was taken. */
  async function look(at) {
    const s = await within(doc.get()), d = s.exists ? s.data() : null; if (d && Array.isArray(d.log)) theirs = d.log.slice(-18);
    const took = d && typeof d.save === 'string' ? api.offer(d.save) : false; note(at + (d ? took ? ': took the account game' : ': kept this game' : ': account is empty') + (s.metadata && s.metadata.fromCache ? ' (cached)' : '')); return took;
  }
  async function pull() {
    if (!doc || busy) return; busy = true; clearTimeout(timer); timer = 0;
    try { const took = await look('read'); settled = true; fails = 0; wait = 4000; set('account'); if (!took) dirty = true } catch (e) { fails++; failed(e, 'read') }
    busy = false; if (doc && (dirty || !settled)) later(settled ? 0 : fails < 8 ? 5000 : 30000); // reading is cheap: keep trying
  }
  async function push() {
    clearTimeout(timer); timer = 0; if (!doc || busy) return; if (!settled) return pull(); if (!dirty) return; if (api.empty()) { dirty = false; return } busy = true; dirty = false;
    try { if (!await look('write')) { const log = theirs.concat(mine).slice(-20); await within(doc.set({ save: api.text(), log })); theirs = log; mine = [] } wait = 4000; set('account') } catch (e) { dirty = true; failed(e, 'write') }
    busy = false; if (dirty && doc) later(wait);
  }
  const later = ms => { if (!timer) timer = setTimeout(push, ms) };
  return {
    get state() { return state }, /** Why there is no account save, in a few words. */ get why() { return why }, get log() { return theirs.concat(mine) },
    /** Something worth keeping changed. Bursts of taps become one write. */
    touch() { dirty = true; if (doc) later(wait) },
    /** The page is being put away: write now. */
    leave() { dirty = true; push() },
    /** The page is back: another device may have played since. */
    back() { if (doc) pull() },
    async open(a) {
      api = a; note('open v' + a.version + (a.had ? ', game on device' : ', nothing on device'));
      // The app may hand the page its tools a moment after the page starts.
      if (!a.framed && !window.claude) return off('not in Claude'); for (let i = 0; i < 60 && !(window.claude && window.claude.use); i++) await new Promise(r => setTimeout(r, 500)); if (!(window.claude && window.claude.use)) return off('no Claude tools');
      try { const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]), id = user && await user.id(); if (!db || !id) return off(!db ? 'no database' : 'no id'); doc = db.doc('data/users/' + id + '/saltwater') } catch (e) { return off('connect ' + (e && e.code || e)) }
      await pull();
    },
  };
})();
