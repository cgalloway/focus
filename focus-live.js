// One revisioned row per authenticated user. Realtime only invalidates the
// local copy. A conditional write prevents an old client overwriting a winner.
function createLiveSession({ client, user, read, apply, status, conflict, busy, storage }) {
  const table = 'focus_sessions';
  const key = 'focus_live_pending_' + user;
  let pending;
  try { pending = JSON.parse(storage.getItem(key) || 'null'); } catch { pending = null; }
  let revision = null, baseline = '', closed = false, online = false;
  let chain = Promise.resolve(), queued = false, claiming = false;
  const report = text => { if (!closed) status(text); };
  function remember(value) {
    pending = value;
    try {
      if (value) storage.setItem(key, JSON.stringify(value));
      else storage.removeItem(key);
    } catch { report('Local save unavailable'); }
  }
  function serial(action) {
    chain = chain.then(async () => {
      if (closed) return false;
      try { return await action(); }
      catch (error) {
        report(error.code === 'PGRST205' || error.code === '42P01' ? 'Run the Supabase setup SQL' :
          error.code === '42501' ? 'Check database permissions' :
          error.message === 'account' ? 'Check your Todoist account' : 'Reconnecting…');
        return false;
      }
    });
    return chain;
  }
  async function write(base, state) {
    const data = { state, revision: base + 1 };
    const query = base === 0 ? client.from(table).insert({ ...data, user_id:user }) :
      client.from(table).update(data).eq('user_id',user).eq('revision',base);
    const result = await query.select('revision').maybeSingle();
    if (result.error && result.error.code !== '23505') throw result.error;
    return result.data?.revision;
  }
  async function reconcile() {
    if (busy() || claiming) return false;
    if (pending && pending.state.account !== read().account) throw Error('account');
    if (pending) {
      const restoring = revision === null;
      const sent = pending;
      const next = await write(sent.base, sent.state);
      if (closed) return false;
      if (next) {
        // After a reload, read the accepted snapshot back into the UI.
        if (!restoring) revision = next;
        remember(pending === sent ? null : { ...pending, base: next });
        if (pending) return reconcile();
      }
    }
    const {data, error} = await client.from(table).select('revision,state').eq('user_id',user).maybeSingle();
    if (error) throw error;
    if (closed || busy() || claiming) return false;
    if (!data) {
      if (revision !== null) throw Error('Missing session');
      const state = read();
      baseline = JSON.stringify(state);
      revision = 0;
      remember({base:0,state});
      return reconcile();
    }
    if (data.state.account !== read().account) throw Error('account');
    if (data.state.claimUntil > Date.now()) {
      report('Completing task…');
      return false;
    }
    if (data.revision !== revision) {
      const lost = !!pending && pending.base > 0;
      const applied = await apply(data.state, () => !closed && !busy() && !claiming);
      if (!applied) {
        report('Waiting for Todoist…');
        return false;
      }
      if (closed) return false;
      revision = data.revision;
      baseline = JSON.stringify(read());
      remember(null);
      if (lost) conflict();
      if (applied === 'pruned') {
        remember({base:revision,state:read()});
        return reconcile();
      }
    }
    report(online ? 'Live' : 'Periodic sync');
    return true;
  }
  function refresh() {
    if (closed || queued) return chain;
    queued = true;
    return serial(() => { queued = false; return reconcile(); });
  }
  function changed() {
    if (closed || revision === null || claiming || busy()) return;
    const state = read(), signature = JSON.stringify(state);
    if (signature === baseline) return;
    baseline = signature;
    remember({base:revision,state});
    report('Saving…');
    refresh();
  }
  // Acquire the current revision before allowing a Todoist close command.
  // An abandoned claim expires so a crashed device cannot block the queue.
  function claim(id) {
    return serial(async () => {
      if (revision === null || pending || claiming || !read().ids.includes(id) || JSON.stringify(read()) !== baseline) return false;
      claiming = true;
      try {
        const next = await write(revision, {...read(),claimUntil:Date.now()+90000});
        if (!next || closed) { refresh(); return false; }
        revision = next;
        baseline = '';
        return true;
      } finally { claiming = false; }
    });
  }
  // A read that starts with the live notice can still see the previous
  // revision. Check again shortly so a pause is not left until the idle poll.
  function heard() {
    const seen = revision;
    Promise.resolve(refresh()).then(() => {
      if (!closed && revision === seen) setTimeout(() => { if (!closed) refresh(); }, 400);
    });
  }
  const channel = client.channel('focus-' + user)
    .on('postgres_changes',{event:'*',schema:'public',table,filter:'user_id=eq.'+user},heard)
    .subscribe(state => {
      online = state === 'SUBSCRIBED';
      refresh();
    });
  // A follower keeps counting from the shared deadline, so a missed pause
  // stays visible until the next read. Check every 2 seconds while a
  // countdown is on screen, and keep the 30 second check when idle.
  let idleChecked = Date.now();
  const interval = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const timer = read()?.timer;
    const counting = !!(timer && (timer.end || timer.overtime));
    if (!counting && Date.now() - idleChecked < 30000) return;
    if (!counting) idleChecked = Date.now();
    refresh();
  }, 2000);
  refresh();
  return { changed, refresh, claim, close() {
    closed = true;
    clearInterval(interval);
    client.removeChannel(channel);
  }};
}
if (typeof module !== 'undefined') module.exports = createLiveSession;
