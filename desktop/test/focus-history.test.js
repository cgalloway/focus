const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  parseTaskType,
  formatFocusComment,
  plannedMinutesFromGoal,
  plannedMinutesFromTodoist,
  plannedFor,
  accrueOpenWindow,
  markSitting,
  workTotals,
  shouldIdlePause,
  buildCompletionRecord,
  summarizeHistory,
  migrateWorkStore,
  IDLE_PAUSE_SECONDS
} = require('../../focus-history');
const store = require('../focus-history-store');

test('parseTaskType reads the segment after the last middle dot and known tokens', () => {
  assert.equal(parseTaskType('Whitney Pele · CS2'), 'CS2');
  assert.equal(parseTaskType('Grade Concordia DB set'), 'DB');
  assert.equal(parseTaskType('CS1 warm-up'), 'CS1');
  assert.equal(parseTaskType('Student · CS3'), 'CS3');
  assert.equal(parseTaskType('Echo · EAP'), 'EAP');
  assert.equal(parseTaskType('Notes · QoC'), 'QoC');
  assert.equal(parseTaskType('Random errand'), 'Other');
  assert.equal(parseTaskType('Name · Midterm'), 'Midterm');
});

test('parseTaskType keeps the type when a note follows it', () => {
  assert.equal(parseTaskType('Jenna Weiss · DB4'), 'DB4');
  assert.equal(parseTaskType('Benjamin Sparks · DB4 ⚠️ no reply'), 'DB4');
  assert.equal(parseTaskType('Izabella Om · DB4 ⚠️ missing'), 'DB4');
  assert.equal(parseTaskType('Whitney Pele · CS2 ⚠️ late'), 'CS2');
  assert.equal(parseTaskType('Name · ⚠️ only a note'), 'Other');
});

test('plannedFor prefers a Focus duration, then the Todoist duration, never the default', () => {
  const todoist8 = { id: '1', duration: { amount: 8, unit: 'minute' } };
  assert.deepEqual(plannedFor(todoist8, null), { minutes: 8, source: 'todoist' });
  assert.deepEqual(plannedFor(todoist8, { minutes: 12 }), { minutes: 12, source: 'focus' });
  assert.deepEqual(plannedFor({ id: '2' }, null), { minutes: null, source: null });
  assert.deepEqual(plannedFor({ id: '3', duration: null }, { minutes: 0 }), { minutes: null, source: null });
  assert.equal(plannedMinutesFromTodoist({ duration: { amount: 1, unit: 'day' } }), 999);
  assert.equal(plannedMinutesFromTodoist({ duration: { amount: 0, unit: 'minute' } }), null);
  assert.equal(plannedMinutesFromTodoist({ duration: { amount: 5, unit: 'hour' } }), null);
});

test('plannedMinutesFromGoal reads only an explicit Focus duration', () => {
  assert.equal(plannedMinutesFromGoal({ minutes: 8 }), 8);
  assert.equal(plannedMinutesFromGoal(null), null);
  assert.equal(plannedMinutesFromGoal({ minutes: 0 }), null);
  assert.equal(plannedMinutesFromGoal({ minutes: -2 }), null);
});

test('formatFocusComment covers over, under, and no-plan cases', () => {
  assert.equal(formatFocusComment({ actualMinutes: 12, plannedMinutes: 8 }), 'Focus: 12m actual vs 8m planned (+4m)');
  assert.equal(formatFocusComment({ actualMinutes: 6, plannedMinutes: 10 }), 'Focus: 6m actual vs 10m planned (-4m)');
  assert.equal(formatFocusComment({ actualMinutes: 12, plannedMinutes: null }), 'Focus: 12m actual (no plan set)');
  assert.equal(formatFocusComment({ actualMinutes: 8, plannedMinutes: 8 }), 'Focus: 8m actual vs 8m planned (0m)');
});

test('work store accumulates across sittings and can subtract idle time', () => {
  let work = {};
  work = markSitting(work, 'a');
  work = accrueOpenWindow(work, 'a', 1_000, 1_000 + 120_000); // 2 minutes
  assert.equal(workTotals(work, 'a').sittings, 1);
  assert.equal(workTotals(work, 'a').seconds, 120);
  work = markSitting(work, 'a');
  work = accrueOpenWindow(work, 'a', 2_000, 2_000 + 300_000, 180); // 5 minutes open, subtract 3 idle
  assert.equal(workTotals(work, 'a').sittings, 2);
  assert.equal(workTotals(work, 'a').seconds, 120 + 120);
  assert.equal(shouldIdlePause(IDLE_PAUSE_SECONDS, true), true);
  assert.equal(shouldIdlePause(IDLE_PAUSE_SECONDS - 1, true), false);
  assert.equal(shouldIdlePause(IDLE_PAUSE_SECONDS, false), false);
});

test('buildCompletionRecord and summarizeHistory keep CS types separate and combined', () => {
  const first = buildCompletionRecord({
    task: { id: '1', content: 'A · CS1' },
    projectName: 'School',
    plannedMinutes: 10,
    actualSeconds: 12 * 60,
    sittings: 2,
    completedAt: '2026-12-08T10:00:00.000Z'
  });
  const second = buildCompletionRecord({
    task: { id: '2', content: 'B · CS2' },
    projectName: 'School',
    plannedMinutes: null,
    actualSeconds: 8 * 60,
    sittings: 1,
    completedAt: '2026-12-08T11:00:00.000Z'
  });
  assert.equal(first.type, 'CS1');
  assert.equal(first.differenceMinutes, 2);
  assert.equal(second.plannedMinutes, null);
  const summary = summarizeHistory([first, second]);
  assert.equal(summary.records[0].id, '2');
  assert.equal(summary.combinedCs.count, 2);
  assert.equal(summary.combinedCs.averageActual, 10);
  assert.equal(summary.combinedCs.averagePlanned, 10);
  const cs1 = summary.byType.find(row => row.type === 'CS1');
  const cs2 = summary.byType.find(row => row.type === 'CS2');
  assert.equal(cs1.count, 1);
  assert.equal(cs2.averagePlanned, null);
});

test('migrateWorkStore preserves elapsed seconds while adding sittings', () => {
  assert.deepEqual(migrateWorkStore({ a: 90 }, { a: 2 }), { a: { seconds: 90, sittings: 2 } });
});

test('history store appends records and queues comments under userData', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-history-'));
  const record = { id: '1', content: 'A · CS2', actualMinutes: 12, plannedMinutes: 8 };
  store.appendHistory(dir, record);
  const loaded = store.loadHistory(dir);
  assert.equal(loaded.records.length, 1);
  assert.equal(loaded.records[0].content, 'A · CS2');
  assert.ok(loaded.path.endsWith('focus-history.json'));
  store.enqueueComment(dir, { taskId: '1', content: 'Focus: 12m actual vs 8m planned (+4m)' });
  const queue = store.loadCommentQueue(dir);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].taskId, '1');
});
