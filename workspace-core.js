/* Pure planning helpers, shared by the renderer and regression tests. */
(function (root) {
  'use strict';
  function estimate(task, goals, fallback = 10) {
    const goal = goals[String(task.id)];
    const value = Number.isFinite(goal?.minutes) && goal.minutes > 0 ? goal.minutes
      : task.duration?.unit === 'minute' ? Number(task.duration.amount)
      : task.duration?.unit === 'day' ? Number(task.duration.amount) * 1440 : fallback;
    return Number.isFinite(value) && value > 0 ? Math.min(999, Math.ceil(value)) : fallback;
  }

  // Completion selects the row below, wrapping to the first row at the end.
  // Use the shared absolute deadline while running, even after the tab sleeps.
  function projectQueue({ tasks, index, goals, parked, now, deadline, seconds,
                          onBreak, overtime, breaks, completed, pending, short, long }) {
    const ends = [];
    if (!tasks[index]) return { ends, finish: null };
    let cursor = overtime ? now : Math.max(now, deadline ?? now + seconds * 1000);
    for (let offset = 0; offset < tasks.length; offset++) {
      const i = (index + offset) % tasks.length;
      const task = tasks[i];
      if (offset || onBreak) {
        const base = estimate(task, goals) * 60;
        const saved = parked[String(task.id)];
        const resume = offset && Number.isFinite(saved?.left) && saved.left > 0 &&
          (saved.base ?? saved.initial) === base;
        cursor += (resume ? Math.round(saved.left) : base) * 1000;
      }
      ends[i] = cursor;
      if (breaks && offset + 1 < tasks.length) {
        // A pending break has already been counted at zero.
        if (String(task.id) !== pending) completed++;
        cursor += (completed % 4 === 0 ? long : short) * 1000;
      }
    }
    return { ends, finish: cursor };
  }

  // Todoist duration only — Focus goals and the ten-minute fallback stay out.
  function todoistMinutes(task) {
    const amount = Number(task?.duration?.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    if (task.duration.unit === 'minute') return Math.min(999, Math.ceil(amount));
    if (task.duration.unit === 'day') return Math.min(999, Math.ceil(amount * 1440));
    return null;
  }

  function formatHoursMinutes(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    if (hours && mins) return `${hours}h ${mins}m`;
    if (hours) return `${hours}h`;
    return `${mins}m`;
  }

  // Compact-bar line for the session queue. Hidden for an empty queue or a
  // single task. Position is 1-based. "left" counts the tasks after the
  // current one. The time is what the Focus timer will actually run: the
  // current task's remaining timer seconds (rounded up to a minute; pass 0
  // during overtime), plus each later task at the length its timer would
  // start at (Focus duration, then Todoist duration, then ten minutes — see
  // estimate). With no currentSeconds the current task counts at its full
  // length. remainingSeconds is that same total kept in seconds so a finish
  // clock can be added to the current time. Returns null, or
  // { position, left, time, text, minutes, remainingSeconds }.
  function sessionProgress(tasks, currentIndex, { goals = {}, currentSeconds } = {}) {
    const list = Array.isArray(tasks) ? tasks : [];
    if (list.length < 2) return null;
    const index = Number(currentIndex);
    if (!Number.isInteger(index) || index < 0 || index >= list.length) return null;
    const position = `Task ${index + 1} of ${list.length}`;
    const left = `${list.length - index - 1} left`;
    const secs = Number(currentSeconds);
    const currentMinutes = Number.isFinite(secs) ? Math.ceil(Math.max(0, secs) / 60)
      : estimate(list[index] || {}, goals || {});
    let remainingSeconds = Number.isFinite(secs) ? Math.max(0, secs)
      : currentMinutes * 60;
    let minutes = currentMinutes;
    for (let i = index + 1; i < list.length; i++) {
      const extra = estimate(list[i] || {}, goals || {});
      minutes += extra;
      remainingSeconds += extra * 60;
    }
    const time = `~${formatHoursMinutes(minutes)}`;
    return { position, left, time, text: [position, left, time].join(' · '), minutes, remainingSeconds };
  }

  // Mini-bar finish clock: local 12-hour time, no leading zero. A finish on a
  // later calendar day gets a short weekday, e.g. "Done ~Tue 1:05 AM".
  function formatSessionDone(finishMs, nowMs = Date.now()) {
    const finish = new Date(finishMs);
    const now = new Date(nowMs);
    if (!Number.isFinite(finish.getTime()) || !Number.isFinite(now.getTime())) return '';
    const hours = finish.getHours();
    const clock = `${hours % 12 || 12}:${String(finish.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
    if (finish.toDateString() === now.toDateString()) return `Done ~${clock}`;
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `Done ~${days[finish.getDay()]} ${clock}`;
  }

  function dueDateKey(task) {
    return task?.due?.date?.slice(0, 10) || task?.dueDateKey || '';
  }

  // Case-insensitive content substring. Prefer today/overdue when that set is
  // non-empty; otherwise use every open match. Multiple equally preferred hits
  // are ambiguous. A unique hit already in the session is a skip.
  function pickTaskByQuery(query, tasks, { todayKey = '', sessionIds = new Set() } = {}) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { status: 'notFound' };
    const open = (tasks || []).filter(task => {
      if (!task || task.id == null || task.checked || task.is_deleted) return false;
      return String(task.content || '').toLowerCase().includes(q);
    });
    if (!open.length) return { status: 'notFound' };
    const preferred = todayKey
      ? open.filter(task => {
          const due = dueDateKey(task);
          return due && due <= todayKey;
        })
      : [];
    const pool = preferred.length ? preferred : open;
    if (pool.length > 1) {
      return {
        status: 'ambiguous',
        matches: pool.map(task => ({ id: String(task.id), content: String(task.content || '') }))
      };
    }
    const task = pool[0];
    if (sessionIds.has(String(task.id))) return { status: 'skip', task };
    return { status: 'match', task };
  }

  // Stable, explainable ranking: overdue, today, priority, original order.
  // Greedy fit deliberately skips oversized tasks so a small block stays useful.
  function plan(tasks, goals, budget, today, fallback = 10) {
    const seen = new Set();
    const ranked = tasks.filter(t => {
      if (!t || t.id == null || t.checked || t.is_deleted || seen.has(String(t.id))) return false;
      seen.add(String(t.id)); return true;
    }).map((task, index) => {
      const due = task.due?.date?.slice(0, 10);
      const urgency = due && due < today ? 2 : due === today ? 1 : 0;
      return { task, index, urgency, minutes: estimate(task, goals, fallback),
        reason: urgency === 2 ? 'Overdue' : urgency === 1 ? 'Due today' : Number(task.priority) > 1 ? 'Priority' : 'Fits your time' };
    }).sort((a, b) => b.urgency - a.urgency || (Number(b.task.priority) || 1) - (Number(a.task.priority) || 1) || a.index - b.index);
    let remaining = Math.max(0, Number(budget) || 0);
    return ranked.filter(item => {
      if (item.minutes > remaining) return false;
      remaining -= item.minutes; return true;
    });
  }

  function asIdList(ids) {
    return (Array.isArray(ids) ? ids : []).map(id => String(id));
  }

  function clampIndex(value, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return max;
    return Math.max(0, Math.min(max, Math.floor(n)));
  }

  function indexOfId(ids, id) {
    const needle = String(id);
    for (let i = 0; i < ids.length; i++) if (String(ids[i]) === needle) return i;
    return -1;
  }

  // Insert index for a new contiguous block. before/after win over at.
  // Missing before/after anchors append (same as bottom).
  function resolveInsertIndex(sessionIds, position = {}) {
    const ids = asIdList(sessionIds);
    const len = ids.length;
    const pos = position || {};
    if (pos.before != null && String(pos.before) !== '') {
      const i = indexOfId(ids, pos.before);
      return i < 0 ? len : i;
    }
    if (pos.after != null && String(pos.after) !== '') {
      const i = indexOfId(ids, pos.after);
      return i < 0 ? len : i + 1;
    }
    const at = pos.at;
    if (at === 'top') return 0;
    if (at === 'bottom' || at == null || at === '') return len;
    return clampIndex(at, len);
  }

  // Destination index after removing the moving block. movingIds keep their
  // given order as one block. before/after must name a non-moving id; missing
  // or moving anchors append. Numeric `to` is an index into the remaining list.
  function resolveMoveIndex(sessionIds, movingIds, position = {}) {
    const ids = asIdList(sessionIds);
    const moving = [];
    const movingSet = new Set();
    for (const raw of asIdList(movingIds)) {
      if (!raw || movingSet.has(raw)) continue;
      if (indexOfId(ids, raw) < 0) continue;
      moving.push(raw);
      movingSet.add(raw);
    }
    if (!moving.length) return 0;

    let start = ids.length;
    for (const id of moving) {
      const i = indexOfId(ids, id);
      if (i >= 0 && i < start) start = i;
    }
    const remaining = ids.filter(id => !movingSet.has(String(id)));
    const pos = position || {};

    if (pos.before != null && String(pos.before) !== '') {
      const anchor = String(pos.before);
      if (movingSet.has(anchor)) return remaining.length;
      const i = indexOfId(remaining, anchor);
      return i < 0 ? remaining.length : i;
    }
    if (pos.after != null && String(pos.after) !== '') {
      const anchor = String(pos.after);
      if (movingSet.has(anchor)) return remaining.length;
      const i = indexOfId(remaining, anchor);
      return i < 0 ? remaining.length : i + 1;
    }
    if (pos.up != null || pos.down != null) {
      const raw = pos.up != null ? pos.up : pos.down;
      const places = Number.isFinite(Number(raw)) ? Math.max(0, Math.floor(Number(raw))) : 0;
      const dest = pos.up != null ? start - places : start + places;
      return clampIndex(dest, remaining.length);
    }
    const to = pos.to;
    if (to === 'top') return 0;
    if (to === 'bottom' || to == null || to === '') return remaining.length;
    return clampIndex(to, remaining.length);
  }

  // Split candidate ids into addable tasks vs skips. Reasons match automation
  // responses: already present | not found | completed (checked/deleted).
  function classifyAddCandidates(ids, { findTask, sessionIds } = {}) {
    const present = sessionIds instanceof Set
      ? new Set([...sessionIds].map(String))
      : new Set(asIdList(sessionIds));
    const toAdd = [];
    const skipped = [];
    const queued = new Set(present);
    for (const raw of (Array.isArray(ids) ? ids : [])) {
      const id = String(raw ?? '').trim();
      if (!id) continue;
      if (queued.has(id)) {
        skipped.push({ id, reason: 'already present' });
        continue;
      }
      const task = typeof findTask === 'function' ? findTask(id) : null;
      if (!task) {
        skipped.push({ id, reason: 'not found' });
        continue;
      }
      if (task.checked || task.is_deleted) {
        skipped.push({ id, reason: 'completed' });
        continue;
      }
      queued.add(id);
      toAdd.push({ id, task });
    }
    return { toAdd, skipped };
  }

  const api = {
    estimate,
    projectQueue,
    todoistMinutes,
    sessionProgress,
    formatSessionDone,
    pickTaskByQuery,
    plan,
    resolveInsertIndex,
    resolveMoveIndex,
    classifyAddCandidates
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FocusWorkspaceCore = api;
})(globalThis);
