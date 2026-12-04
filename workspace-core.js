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

  // Todoist duration only — Focus goals and the ten-minute fallback stay out.
  function todoistMinutes(task) {
    const amount = Number(task?.duration?.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    if (task.duration.unit === 'minute') return Math.min(999, Math.ceil(amount));
    if (task.duration.unit === 'day') return Math.min(999, Math.ceil(amount * 1440));
    return null;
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
  const api = { estimate, todoistMinutes, pickTaskByQuery, plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FocusWorkspaceCore = api;
})(globalThis);
