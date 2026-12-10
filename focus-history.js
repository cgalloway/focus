/* Pure helpers for Focus actual-vs-planned history. */
(function (root) {
  'use strict';

  const KNOWN_TYPES = ['CS3', 'CS2', 'CS1', 'DB', 'EAP', 'QoC'];
  const IDLE_PAUSE_SECONDS = 5 * 60;

  function asObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function roundMinutes(seconds) {
    const secs = Math.max(0, Number(seconds) || 0);
    return Math.max(0, Math.round(secs / 60));
  }

  function formatSignedMinutes(delta) {
    const n = Math.round(Number(delta) || 0);
    if (n > 0) return `+${n}m`;
    if (n < 0) return `${n}m`;
    return '0m';
  }

  // An explicit Focus duration on its own. Kept for callers that only care
  // about the Focus side.
  function plannedMinutesFromGoal(goal) {
    const minutes = Number(goal?.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) return null;
    return Math.min(999, Math.ceil(minutes));
  }

  // The task's Todoist duration in minutes, or null when it has none.
  function plannedMinutesFromTodoist(task) {
    const duration = task?.duration;
    if (!duration) return null;
    const amount = Number(duration.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const minutes = duration.unit === 'minute' ? amount
      : duration.unit === 'day' ? amount * 1440
      : NaN;
    if (!Number.isFinite(minutes) || minutes <= 0) return null;
    return Math.min(999, Math.ceil(minutes));
  }

  // Planned time is what the timer counted down from: a Focus duration first,
  // then the Todoist duration. The ten-minute default never counts as a plan.
  function plannedFor(task, goal) {
    const focus = plannedMinutesFromGoal(goal);
    if (focus != null) return { minutes: focus, source: 'focus' };
    const todoist = plannedMinutesFromTodoist(task);
    if (todoist != null) return { minutes: todoist, source: 'todoist' };
    return { minutes: null, source: null };
  }

  function parseTaskType(content) {
    const text = String(content || '').trim();
    if (!text) return 'Other';
    const sep = ' · ';
    const hasSep = text.includes(sep);
    const segment = hasSep ? text.slice(text.lastIndexOf(sep) + sep.length).trim() : '';
    const haystacks = hasSep ? [segment, text] : [text];
    for (const token of KNOWN_TYPES) {
      const re = new RegExp(`(^|[^A-Za-z0-9])${token}([^A-Za-z0-9]|$)`, 'i');
      for (const hay of haystacks) {
        if (hay && re.test(hay)) return token;
      }
    }
    if (segment) {
      const compact = segment.replace(/\s+/g, ' ').trim();
      if (/^[A-Za-z0-9][A-Za-z0-9 _/-]{0,15}$/.test(compact)) return compact;
      // Trailing notes such as "DB4 ⚠️ no reply" keep the type in front.
      const lead = compact.split(/[^A-Za-z0-9 _/-]/)[0].trim();
      if (lead && /^[A-Za-z0-9][A-Za-z0-9 _/-]{0,15}$/.test(lead)) return lead;
    }
    return 'Other';
  }

  function formatFocusComment({ actualMinutes, plannedMinutes }) {
    const actual = Math.max(0, Math.round(Number(actualMinutes) || 0));
    if (plannedMinutes == null || !Number.isFinite(Number(plannedMinutes))) {
      return `Focus: ${actual}m actual (no plan set)`;
    }
    const planned = Math.max(0, Math.round(Number(plannedMinutes)));
    const delta = actual - planned;
    return `Focus: ${actual}m actual vs ${planned}m planned (${formatSignedMinutes(delta)})`;
  }

  // Accrue open-window seconds, optionally removing an idle stretch first.
  function accrueOpenWindow(store, taskId, openedAt, now, idleSeconds = 0) {
    const next = { ...asObject(store) };
    const id = String(taskId || '');
    if (!id || !openedAt) return next;
    const raw = Math.max(0, (Number(now) - Number(openedAt)) / 1000);
    const idle = Math.max(0, Number(idleSeconds) || 0);
    const gained = Math.max(0, raw - idle);
    if (gained <= 0) return next;
    const prev = asObject(next[id]);
    next[id] = {
      seconds: Math.max(0, Number(prev.seconds) || 0) + gained,
      sittings: Math.max(0, Math.floor(Number(prev.sittings) || 0))
    };
    return next;
  }

  function markSitting(store, taskId) {
    const next = { ...asObject(store) };
    const id = String(taskId || '');
    if (!id) return next;
    const prev = asObject(next[id]);
    next[id] = {
      seconds: Math.max(0, Number(prev.seconds) || 0),
      sittings: Math.max(0, Math.floor(Number(prev.sittings) || 0)) + 1
    };
    return next;
  }

  function workTotals(store, taskId, openedAt = null, now = Date.now()) {
    const id = String(taskId || '');
    const row = asObject(asObject(store)[id]);
    let seconds = Math.max(0, Number(row.seconds) || 0);
    if (openedAt) seconds += Math.max(0, (Number(now) - Number(openedAt)) / 1000);
    return {
      seconds,
      sittings: Math.max(0, Math.floor(Number(row.sittings) || 0)),
      minutes: roundMinutes(seconds)
    };
  }

  function shouldIdlePause(idleSeconds, timerRunning, threshold = IDLE_PAUSE_SECONDS) {
    return !!timerRunning && Number(idleSeconds) >= threshold;
  }

  function buildCompletionRecord({
    task,
    projectName,
    plannedMinutes,
    plannedSource,
    actualSeconds,
    sittings,
    completedAt
  }) {
    const actualMinutes = roundMinutes(actualSeconds);
    const planned = plannedMinutes == null ? null : Math.max(0, Math.round(Number(plannedMinutes)));
    const type = parseTaskType(task?.content);
    return {
      id: String(task?.id ?? ''),
      content: String(task?.content || ''),
      project: String(projectName || 'Inbox'),
      type,
      plannedMinutes: planned,
      plannedSource: planned == null ? null : (plannedSource === 'todoist' ? 'todoist' : 'focus'),
      actualMinutes,
      differenceMinutes: planned == null ? null : actualMinutes - planned,
      completedAt: completedAt || new Date().toISOString(),
      sittings: Math.max(1, Math.floor(Number(sittings) || 0) || 1)
    };
  }

  function average(values) {
    const list = values.filter(v => Number.isFinite(v));
    if (!list.length) return null;
    return Math.round((list.reduce((sum, v) => sum + v, 0) / list.length) * 10) / 10;
  }

  function typeSummary(records, type) {
    const rows = (records || []).filter(row => row && row.type === type);
    return {
      type,
      count: rows.length,
      averageActual: average(rows.map(row => Number(row.actualMinutes))),
      averagePlanned: average(rows.filter(row => row.plannedMinutes != null).map(row => Number(row.plannedMinutes)))
    };
  }

  function summarizeHistory(records) {
    const list = Array.isArray(records) ? records.slice() : [];
    const types = ['CS1', 'CS2', 'CS3', 'DB', 'EAP', 'QoC', 'Other'];
    const seen = new Set(types);
    for (const row of list) {
      if (row?.type && !seen.has(row.type)) {
        types.push(row.type);
        seen.add(row.type);
      }
    }
    const byType = types.map(type => typeSummary(list, type)).filter(row => row.count > 0 || ['CS1', 'CS2', 'CS3', 'DB'].includes(row.type));
    const csRows = list.filter(row => row && /^CS[123]$/i.test(String(row.type || '')));
    const combinedCs = {
      type: 'CS',
      count: csRows.length,
      averageActual: average(csRows.map(row => Number(row.actualMinutes))),
      averagePlanned: average(csRows.filter(row => row.plannedMinutes != null).map(row => Number(row.plannedMinutes)))
    };
    return {
      records: list.slice().sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || ''))),
      byType,
      combinedCs
    };
  }

  // Migrate the flat elapsed map into { seconds, sittings } rows.
  function migrateWorkStore(elapsedMap, sittingsMap = {}) {
    const elapsed = asObject(elapsedMap);
    const sittings = asObject(sittingsMap);
    const next = {};
    for (const id of new Set([...Object.keys(elapsed), ...Object.keys(sittings)])) {
      next[id] = {
        seconds: Math.max(0, Number(elapsed[id]) || 0),
        sittings: Math.max(0, Math.floor(Number(sittings[id]) || 0))
      };
    }
    return next;
  }

  function flattenElapsed(store) {
    const out = {};
    for (const [id, row] of Object.entries(asObject(store))) {
      out[id] = Math.max(0, Number(asObject(row).seconds) || 0);
    }
    return out;
  }

  const api = {
    IDLE_PAUSE_SECONDS,
    KNOWN_TYPES,
    roundMinutes,
    formatSignedMinutes,
    plannedMinutesFromGoal,
    plannedMinutesFromTodoist,
    plannedFor,
    parseTaskType,
    formatFocusComment,
    accrueOpenWindow,
    markSitting,
    workTotals,
    shouldIdlePause,
    buildCompletionRecord,
    summarizeHistory,
    migrateWorkStore,
    flattenElapsed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FocusHistory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
