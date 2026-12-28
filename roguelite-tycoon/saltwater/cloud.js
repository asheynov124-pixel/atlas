// The account save. A phone app may clear the browser's own storage between visits, so the lasting copy
// lives in the viewer's private part of the page's database. Browser storage is only the quick copy.
// Rule: nothing is written until the account copy has been read, so a new game can never cover an old one.
const Cloud = (() => {
  let doc = null, state = 'looking', settled = false, busy = false, dirty = false, timer = 0, wait = 4000, api = null;
  const DEAD = /invalid_argument|revoked|not_granted|capability|transform|quota/;
  const set = s => { if (state !== s) { state = s; api.changed(s) } };
  const off = () => { doc = null; clearTimeout(timer); set('device') };
  const failed = e => { if (DEAD.test(e && e.code || '')) off(); else { set('waiting'); wait = Math.min(wait * 2, 60000) } };

  /** Read the account copy, and let the game take it if it is the better one. */
  async function pull() {
    if (!doc) return; settled = false; clearTimeout(timer);
    try {
      const s = await doc.get(); if (s.metadata && s.metadata.fromCache) throw { code: 'unavailable' };
      const took = s.exists ? api.offer(s.data().save) : false; settled = true; wait = 4000; set('account'); if (!took) dirty = true; if (dirty) later(took ? wait : 0);
    } catch (e) { failed(e); if (doc) timer = setTimeout(pull, wait) }
  }
  async function push() {
    clearTimeout(timer); timer = 0; if (!doc || !settled || busy || !dirty) return; busy = true; dirty = false;
    try { await doc.set({ save: api.text() }); wait = 4000; set('account') } catch (e) { dirty = true; failed(e) }
    busy = false; if (dirty && doc) later(wait);
  }
  const later = ms => { if (!timer) timer = setTimeout(push, ms) };
  return {
    get state() { return state },
    /** Something worth keeping changed. Bursts of taps become one write. */
    touch() { dirty = true; if (doc && settled) later(wait) },
    /** The page is being put away: write now. */
    leave() { dirty = true; push() },
    /** The page is back: another device may have played since. */
    back() { if (doc) pull() },
    async open(a) {
      api = a; if (!(window.claude && window.claude.use)) return off();
      try { const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]), id = user && await user.id(); if (!db || !id) return off(); doc = db.doc('data/users/' + id + '/saltwater') } catch { return off() }
      await pull();
    },
  };
})();
