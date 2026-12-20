// Adapter for the shared web/Electron timer. Only the device that started
// a countdown books elapsed time, sends alerts and runs completion effects.
(() => {
  const project = 'https://mjavqbfzscoaettdeoei.supabase.co';
  const key = 'sb_publishable_RD09pcZOYeTn1CSWk8IrlQ_pSxKqj6f';
  const enabled = 'focus_live_enabled';
  const login = $('liveLogin'), logout = $('liveLogout');
  let client, live, connecting = false, applying = false, queued = false;
  let owner = null, account = null;
  const device = () => FocusSync.deviceId();
  const following = () => !!owner && owner !== device();
  function status(text) {
    $('liveStatus').textContent = text;
    window.refreshWorkspace?.();
  }
  // Retain a bounded transfer window. Local History is the durable archive.
  let recent = [];
  function completed(record, task, seconds) {
    if (!live || account !== currentUserId) return;
    const receipt = {task:record.id, completedAt:record.completedAt,
      actual:Math.max(0,Math.round(seconds)), planned:record.plannedMinutes == null ? null : record.plannedMinutes*60,
      sittings:record.sittings};
    if (task.focusOnly) receipt.focusTitle = task.content.slice(0,300);
    recent = [...recent,receipt].slice(-100);
  }

  async function importHistory(receipts, valid) {
    if (!receipts.length || !History) return;
    const local = await loadFocusHistoryRecords();
    const seen = new Set(local.map(r => r.id+'|'+r.completedAt));
    for (const r of receipts) {
      if (!valid() || account !== currentUserId) return;
      const key = r.task+'|'+r.completedAt;
      if (seen.has(key)) continue;
      seen.add(key);
      const task = tasks.find(t => String(t.id) === r.task) || itemsById[r.task] ||
        {id:r.task,content:r.focusTitle || 'Todoist · '+r.task.slice(-6),focusOnly:r.task.startsWith('focus:')};
      const record = History.buildCompletionRecord({
        task, projectName:task.focusOnly ? 'Focus only' : projects[task.project_id]?.name || 'Todoist',
        actualSeconds:r.actual, plannedMinutes:r.planned == null ? null : r.planned/60,
        plannedSource:goalFor(task) ? 'focus' : 'todoist',
        completedAt:r.completedAt,sittings:r.sittings
      });
      await saveFocusHistoryRecord(record);
    }
  }
  function read() {
    const running = timerRunning || inOvertime;
    return {
      v:1, account, ids:tasks.map(t => String(t.id)), index:currentIndex,
      focusTitles:Object.fromEntries(tasks.filter(t => t.focusOnly).map(t => [t.id,t.content])),
      recent,
      estimates:Object.fromEntries(tasks.map(t => [t.id,FocusWorkspaceCore.estimate(t,taskGoals)*60])),
      plans:Object.fromEntries(tasks.flatMap(t => {
        const minutes = History?.plannedFor(t,goalFor(t)).minutes;
        return minutes == null ? [] : [[t.id,Math.round(minutes*60)]];
      })),
      breaks:pomodoroEnabled ? {completed:pomodoroCount,short:SHORT_BREAK,long:LONG_BREAK} : null,
      day:sessionDay || localDateKey(), parked:taskTimeLeft,
      timer:{
        owner:running ? owner || device() : null,
        end:timerRunning ? timerEndTime : null,
        overtime:inOvertime ? overtimeStart : null,
        left:running ? null : timerSeconds, initial:initialTimerSeconds,
        extra:timerExtraSeconds, manual:timerManuallySet, idle:_idlePaused,
        rest:isOnBreak, pendingBreak:_breakPendingTaskId
      }
    };
  }
  function changed() {
    if (!live || applying || queued || _completing) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!timerRunning && !inOvertime) owner = null;
      if (account === currentUserId) live?.changed();
    });
  }
  function mirrorTick() {
    if (timerRunning) timerSeconds = Math.max(0,Math.round((timerEndTime-Date.now())/1000));
    // A suspended phone may miss zero. Keep showing elapsed overtime on
    // the mirror without duplicating the owner's alerts or statistics.
    if (following() && timerRunning && Date.now() >= timerEndTime + 1500) {
      clearInterval(timerInterval);
      timerRunning = false;
      if (isOnBreak) {
        isOnBreak = false;
        timerSeconds = initialTimerSeconds = taskWorkSeconds();
        timerExtraSeconds = 0;
        hideBreakOverlay();
      } else if (currentTask()) {
        inOvertime = true;
        overtimeStart = timerEndTime;
        _overtimeTaskId = String(currentTask().id);
        if (pomodoroEnabled) _breakPendingTaskId = _overtimeTaskId;
        overtimeInterval = setInterval(mirrorTick,1000);
      }
    }
    if (inOvertime) overtimeSeconds = Math.max(0,Math.round((Date.now()-overtimeStart)/1000));
    updateTimerDisplay(false);
  }
  async function apply(state, valid) {
    const {ids,index} = state;
    let t = state.timer;
    if (state.v !== 1 || !Array.isArray(ids) || !Number.isInteger(index) ||
        index < 0 || index >= Math.max(ids.length,1) || !Number.isFinite(t?.initial)) return false;
    const receipts = Array.isArray(state.recent) ? state.recent.slice(-100).filter(r =>
      typeof r?.task === 'string' && typeof r.completedAt === 'string' &&
      Number.isInteger(r.actual) && r.actual >= 0 && Number.isFinite(Date.parse(r.completedAt))) : [];
    await importHistory(receipts,valid);
    const resolve = id => {
      if (!String(id).startsWith('focus:')) return itemsById[id];
      const title = state.focusTitles?.[id];
      return typeof title === 'string' && title.trim() ? focusOnlyTask(id,title) : null;
    };
    if (ids.some(id => !resolve(id))) {
      if (!await syncNow({force:true})) return false;
      allTasks = Object.values(itemsById);
    }
    if (!valid() || currentUserId !== account) return false;
    // Only prune after a successful Todoist read. A deleted task must
    // neither block future sync nor transfer its timer to another task.
    const next = ids.map(resolve).filter(Boolean);
    const pruned = next.length !== ids.length;
    const selected = next.findIndex(task => String(task.id) === ids[index]);
    const nextIndex = selected < 0 ? Math.min(index, Math.max(0,next.length-1)) : selected;
    applying = true;
    try {
      const sameClock = currentTask()?.id === next[nextIndex]?.id && (owner || device()) === t.owner &&
        ((timerRunning && timerEndTime === t.end) || (inOvertime && overtimeStart === t.overtime));
      if (!sameClock) {
        clearInterval(timerInterval);
        clearInterval(overtimeInterval);
        if (!following()) {
          flushElapsed();
          if (timerRunning) cancelScheduledPush();
        }
        timerRunning = inOvertime = false;
      }
      const known = new Set(recent.map(r => r.task+'|'+r.completedAt));
      const removed = new Set(tasks.map(t => String(t.id)).filter(id => !ids.includes(id)));
      for (const r of receipts) {
        if (removed.has(r.task) && !known.has(r.task+'|'+r.completedAt)) clearTaskTracking(r.task);
      }
      recent = receipts;
      tasks = next;
      currentIndex = nextIndex;
      if (pruned && selected < 0 && !t.rest) {
        const initial = taskWorkSeconds();
        t = {left:initial,initial,manual:false,idle:false,rest:false,extra:0,
          pendingBreak:null,owner:null,end:null,overtime:null};
      }
      sessionDay = state.day;
      taskTimeLeft = state.parked || {};
      if (sessionSignature() !== _sessionSig) persistSession();
      else persistTimeLeft();
      owner = t.owner;
      isOnBreak = t.rest;
      _breakPendingTaskId = t.pendingBreak;
      initialTimerSeconds = t.initial;
      timerExtraSeconds = t.extra;
      timerManuallySet = t.manual;
      _idlePaused = t.idle;
      timerEndTime = t.end;
      timerSeconds = t.end ? Math.max(0, Math.round((t.end-Date.now())/1000)) : t.left ?? 0;
      if (!sameClock) {
        overtimeSeconds = 0;
        overtimeStart = t.overtime;
        _overtimeTaskId = t.overtime ? ids[index] : null;
        if (t.owner === device() && t.end) {
          timerSeconds = Math.max(1,timerSeconds);
          startTimer(true,t.end);
        }
        else if (t.end || t.overtime) {
          timerRunning = !!t.end;
          inOvertime = !!t.overtime;
          if (inOvertime) {
            if (!following()) beginElapsed();
            overtimeInterval = setInterval(mirrorTick,1000);
          } else timerInterval = setInterval(mirrorTick,1000);
        }
      }
      if (isOnBreak) showBreakOverlay(t.initial === LONG_BREAK);
      else hideBreakOverlay();
      persistTimerState();
      renderCurrentTask(true);
      mirrorTick();
      return pruned ? 'pruned' : true;
    } finally { applying = false; }
  }
  function sdk() {
    return client ||= supabase.createClient(project,key,{auth:{detectSessionInUrl:false}});
  }
  function controls(on) {
    $('liveCredentials').hidden = on;
    logout.hidden = !on;
  }
  async function connect() {
    if (!localStorage.getItem(enabled) || connecting) return;
    controls(true);
    if (!currentUserId || !apiToken) return status('Waiting for Todoist…');
    if (live) {
      if (account !== currentUserId) await disconnect();
      return;
    }
    connecting = true;
    status('Connecting…');
    try {
      const {data,error} = await sdk().auth.getSession();
      if (error || !data.session) { localStorage.removeItem(enabled); controls(false); return status('Sign in again'); }
      if (!localStorage.getItem(enabled)) return;
      account = currentUserId;
      _sessionRefill = null;
      live = createLiveSession({
        client, user:data.session.user.id, read, apply, status, storage:localStorage,
        busy:() => _completing || account !== currentUserId,
        conflict:() => showToast('Another device changed the session. Loaded its latest version.')
      });
    } catch { status('Connection failed'); }
    finally { connecting = false; }
  }
  async function disconnect() {
    localStorage.removeItem(enabled);
    live?.close();
    live = null;
    recent = [];
    if (following()) {
      clearInterval(timerInterval);
      clearInterval(overtimeInterval);
      timerRunning = inOvertime = false;
      updateTimerDisplay();
    }
    owner = null;
    account = null;
    controls(false);
    status('Off');
    if (client) await client.auth.signOut({scope:'local'});
  }
  login.onclick = async () => {
    if (!apiToken || !currentUserId) return status('Connect and sync Todoist first');
    login.disabled = true;
    status('Signing in…');
    try {
      const {error} = await sdk().auth.signInWithPassword({
        email:$('liveEmail').value.trim(), password:$('livePassword').value
      });
      if (error) return status('Check email and password');
      localStorage.setItem(enabled,'1');
      await connect();
    } catch { status('Unable to sign in'); }
    finally { $('livePassword').value = ''; login.disabled = false; }
  };
  logout.onclick = disconnect;
  const refresh = () => live ? live.refresh() : connect();
  window.liveFocus = {
    get active() { return !!localStorage.getItem(enabled); },
    get following() { return following(); },
    takeControl() { owner = null; },
    completed, changed, connect, disconnect, refresh, claim:id => live?.claim(id) ?? false
  };
  window.addEventListener('online',refresh);
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh(); });
})();
