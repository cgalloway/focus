const {test} = require('node:test');
const assert = require('node:assert/strict');
const {
  plan,
  estimate,
  projectQueue,
  todoistMinutes,
  sessionProgress,
  formatSessionDone,
  pickTaskByQuery,
  resolveInsertIndex,
  resolveMoveIndex,
  classifyAddCandidates
} = require('../../workspace-core');
const day = '2026-09-04';
const task = (id, minutes, extra={})=>({id,content:id,duration:{unit:'minute',amount:minutes},...extra});
test('planner prioritizes urgency then priority while respecting the budget',()=>{
 const tasks=[task('normal',10),task('today',15,{due:{date:day}}),task('priority',10,{priority:4}),task('late',20,{due:{date:'2026-09-03'}})];
 const result=plan(tasks,{},45,day);
 assert.deepEqual(result.map(t=>t.task.id),['late','today','priority']);
 assert.equal(result.reduce((s,t)=>s+t.minutes,0),45);
 assert.deepEqual(tasks.map(t=>t.id),['normal','today','priority','late']);
});
test('planner skips oversized and deleted tasks, deduplicates ids and preserves ties',()=>{
 const tasks=[task('large',90,{priority:4}),task('first',15),task('deleted',1,{is_deleted:true}),task('done',1,{checked:true}),task('first',15),task('second',10)];
 assert.deepEqual(plan(tasks,{},30,day).map(t=>t.task.id),['first','second']);
 assert.deepEqual(plan(tasks,{},0,day),[]);
});
test('saved durations override estimates even with a legacy disabled flag',()=>{
 assert.equal(estimate(task('a',20),{a:{minutes:10,enabled:true}}),10);
 assert.equal(estimate(task('a',20),{a:{minutes:10,enabled:false}}),10);
 assert.equal(estimate(task('a',-1),{},25),25);
 assert.equal(estimate({id:'a'},{},50),50);
});

test('Todoist duration takes precedence over the ten-minute fallback',()=>{
 assert.equal(estimate(task('a',35),{}),35);
 assert.equal(estimate({id:'a'},{}),10);
 assert.equal(estimate(task('a',0),{}),10);
 assert.equal(estimate(task('a',-2),{}),10);
 assert.equal(estimate(task('a','invalid'),{}),10);
 assert.equal(estimate({id:'a',duration:{unit:'day',amount:1}},{}),999);
 assert.equal(estimate(task('a',35),{a:{minutes:7}}),7);
 assert.equal(plan([{id:'a'},{id:'b'}],{},20,day).length,2);
});

test('todoistMinutes reports only the Todoist duration',()=>{
 assert.equal(todoistMinutes(task('a',35)),35);
 assert.equal(todoistMinutes({id:'a'}),null);
 assert.equal(todoistMinutes({id:'a',duration:{unit:'day',amount:1}}),999);
 assert.equal(todoistMinutes(task('a',0)),null);
});

test('sessionProgress counts the current timer plus each later task at its timer length', () => {
  const tasks = [
    task('passed', 10),
    task('current', 25),
    task('next', 40),
    { id: 'unknown', content: 'unknown' },
    task('last', 32)
  ];
  // Current task at its full length when no live seconds are given.
  const line = sessionProgress(tasks, 1);
  assert.equal(line.position, 'Task 2 of 5');
  assert.equal(line.left, '3 left');
  assert.equal(line.time, '~1h 47m'); // 25 + 40 + 10 (fallback) + 32
  assert.equal(line.text, 'Task 2 of 5 · 3 left · ~1h 47m');
  // Live timer seconds replace the current task's length, rounded up.
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 15 * 60 }).time, '~1h 37m');
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 14 * 60 + 1 }).time, '~1h 37m');
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 0 }).time, '~1h 22m');
  assert.equal(sessionProgress(tasks, 0).text, 'Task 1 of 5 · 4 left · ~1h 57m');
  // The last task still shows its own remaining time.
  assert.equal(sessionProgress(tasks, 4).text, 'Task 5 of 5 · 0 left · ~32m');
  assert.equal(sessionProgress(tasks, 4, { currentSeconds: 90 }).time, '~2m');
});

test('sessionProgress uses Focus durations first, then Todoist, then ten minutes', () => {
  const goals = { b: { minutes: 15 }, c: { minutes: 7 } };
  // b: Focus 15 beats Todoist 50; c: Focus 7 with no Todoist; d: fallback 10.
  const tasks = [task('a', 5), task('b', 50), { id: 'c' }, { id: 'd' }];
  assert.equal(sessionProgress(tasks, 0, { goals, currentSeconds: 300 }).time, '~37m');
  assert.equal(sessionProgress(tasks, 0, { currentSeconds: 300 }).time, '~1h 15m');
  assert.equal(sessionProgress([{ id: 'now' }, task('b', 1), task('c', 59)], 0, { currentSeconds: 0 }).time, '~1h');
  assert.equal(sessionProgress([task('b', 1), { id: 'a', duration: { unit: 'day', amount: 1 } }], 0).time, '~16h 40m');
  assert.equal(sessionProgress([task('a', 5)], 0), null);
  assert.equal(sessionProgress([task('a', 5), task('b', 5)], 2), null);
});

test('sessionProgress hides for an empty queue, one task, or a bad index', () => {
  assert.equal(sessionProgress([], 0), null);
  assert.equal(sessionProgress([task('a', 10)], 0), null);
  assert.equal(sessionProgress([task('a', 10), task('b', 10)], 2), null);
  assert.equal(sessionProgress([task('a', 10), task('b', 10)], -1), null);
  assert.equal(sessionProgress(null, 0), null);
});

test('sessionProgress remainingSeconds matches the same total used for the duration label', () => {
  const tasks = [
    task('passed', 10),
    task('current', 25),
    task('next', 40),
    { id: 'unknown', content: 'unknown' },
    task('last', 32)
  ];
  // Full current length when no live seconds are given: 25+40+10+32 = 107m.
  assert.equal(sessionProgress(tasks, 1).remainingSeconds, 107 * 60);
  assert.equal(sessionProgress(tasks, 1).minutes, 107);
  // Live seconds stay exact; the duration label still rounds the current task up.
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 15 * 60 }).remainingSeconds, 97 * 60);
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 14 * 60 + 1 }).remainingSeconds, 14 * 60 + 1 + 82 * 60);
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 14 * 60 + 1 }).time, '~1h 37m');
  assert.equal(sessionProgress(tasks, 1, { currentSeconds: 0 }).remainingSeconds, 82 * 60);
  assert.equal(sessionProgress(tasks, 4, { currentSeconds: 90 }).remainingSeconds, 90);
});

test('formatSessionDone uses a 12-hour local clock and labels a later day', () => {
  const afternoon = new Date(2026, 11, 31, 16, 51, 0).getTime();
  assert.equal(formatSessionDone(new Date(2026, 11, 31, 18, 19, 0).getTime(), afternoon), 'Done ~6:19 PM');
  assert.equal(formatSessionDone(new Date(2026, 11, 31, 0, 5, 0).getTime(), afternoon), 'Done ~12:05 AM');
  assert.equal(formatSessionDone(new Date(2026, 11, 31, 12, 0, 0).getTime(), afternoon), 'Done ~12:00 PM');
  assert.equal(formatSessionDone(new Date(2026, 11, 31, 9, 7, 0).getTime(), afternoon), 'Done ~9:07 AM');
  // Dec 31 2026 is Thursday; Jan 1 2027 is Friday.
  const late = new Date(2026, 11, 31, 23, 50, 0).getTime();
  assert.equal(formatSessionDone(new Date(2027, 0, 1, 1, 5, 0).getTime(), late), 'Done ~Fri 1:05 AM');
  // A paused timer keeps the same remaining seconds, so the clock moves later.
  const remainingMs = 88 * 60 * 1000;
  assert.equal(formatSessionDone(afternoon + remainingMs, afternoon), 'Done ~6:19 PM');
  assert.equal(formatSessionDone(afternoon + 60 * 1000 + remainingMs, afternoon + 60 * 1000), 'Done ~6:20 PM');
  // A running timer burns remaining seconds as the clock advances, so the finish stays put.
  assert.equal(formatSessionDone(afternoon + 5 * 1000 + remainingMs - 5 * 1000, afternoon + 5 * 1000), 'Done ~6:19 PM');
});

test('pickTaskByQuery prefers today or overdue and reports ambiguous matches',()=>{
 const tasks=[
  {id:'1',content:'Reply later',due:{date:'2026-09-10'}},
  {id:'2',content:'Reply today',due:{date:day}},
  {id:'3',content:'Morning Routine',due:{date:day}},
  {id:'4',content:'Reply overdue',due:{date:'2026-09-01'}}
 ];
 assert.equal(pickTaskByQuery('Morning',tasks,{todayKey:day}).task.id,'3');
 assert.equal(pickTaskByQuery('missing',tasks,{todayKey:day}).status,'notFound');
 const ambiguous=pickTaskByQuery('Reply',tasks,{todayKey:day});
 assert.equal(ambiguous.status,'ambiguous');
 assert.deepEqual(ambiguous.matches.map(item=>item.id),['2','4']);
 assert.equal(pickTaskByQuery('Morning',tasks,{todayKey:day,sessionIds:new Set(['3'])}).status,'skip');
 assert.equal(pickTaskByQuery('later',tasks,{todayKey:day}).task.id,'1');
});

test('resolveInsertIndex places blocks by at/before/after with missing-anchor append', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(resolveInsertIndex(ids, { at: 'top' }), 0);
  assert.equal(resolveInsertIndex(ids, { at: 'bottom' }), 3);
  assert.equal(resolveInsertIndex(ids, {}), 3);
  assert.equal(resolveInsertIndex(ids, { at: 1 }), 1);
  assert.equal(resolveInsertIndex(ids, { at: -2 }), 0);
  assert.equal(resolveInsertIndex(ids, { at: 99 }), 3);
  assert.equal(resolveInsertIndex(ids, { at: '1.7' }), 1);
  assert.equal(resolveInsertIndex(ids, { before: 'b' }), 1);
  assert.equal(resolveInsertIndex(ids, { after: 'b' }), 2);
  assert.equal(resolveInsertIndex(ids, { before: 'missing' }), 3);
  assert.equal(resolveInsertIndex(ids, { after: 'missing' }), 3);
  assert.equal(resolveInsertIndex(ids, { before: 'c', after: 'a', at: 'top' }), 2);
  assert.equal(resolveInsertIndex([], { at: 'top' }), 0);
  assert.equal(resolveInsertIndex([], { before: 'x' }), 0);
});

test('resolveMoveIndex returns post-removal destinations for absolute and relative moves', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { to: 'top' }), 0);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { to: 'bottom' }), 3);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { to: 1 }), 1);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { before: 'e' }), 2);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { after: 'a' }), 1);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { before: 'missing' }), 3);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { after: 'c' }), 3); // moving anchor → append
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { up: 1 }), 0);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { down: 1 }), 2);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { up: 0 }), 1);
  assert.equal(resolveMoveIndex(ids, ['b', 'c'], { down: 99 }), 3);
  assert.equal(resolveMoveIndex(ids, ['c', 'a'], { to: 'bottom' }), 3); // non-contiguous → block order preserved by caller
  assert.equal(resolveMoveIndex(ids, ['c', 'a'], { up: 1 }), 0); // earliest index among movers
  assert.equal(resolveMoveIndex(ids, ['x'], { to: 'top' }), 0); // none present
  assert.equal(resolveMoveIndex(ids, [], { to: 'top' }), 0);
  assert.equal(resolveMoveIndex(ids, ['b', 'b', 'c'], { before: 'd' }), 1);
});

test('classifyAddCandidates reports already present, not found, and completed', () => {
  const catalog = {
    open: { id: 'open', content: 'Open' },
    fresh: { id: 'fresh', content: 'Fresh' },
    done: { id: 'done', content: 'Done', checked: true },
    gone: { id: 'gone', content: 'Gone', is_deleted: true }
  };
  const findTask = id => catalog[id] || null;
  const result = classifyAddCandidates(
    ['open', 'done', 'gone', 'missing', 'open', 'in-session', '  ', 'fresh'],
    { findTask, sessionIds: new Set(['in-session']) }
  );
  assert.deepEqual(result.toAdd.map(item => item.id), ['open', 'fresh']);
  assert.equal(result.toAdd[0].task, catalog.open);
  assert.deepEqual(result.skipped, [
    { id: 'done', reason: 'completed' },
    { id: 'gone', reason: 'completed' },
    { id: 'missing', reason: 'not found' },
    { id: 'open', reason: 'already present' },
    { id: 'in-session', reason: 'already present' }
  ]);
  assert.deepEqual(
    classifyAddCandidates(['open'], { findTask, sessionIds: ['open'] }).skipped,
    [{ id: 'open', reason: 'already present' }]
  );
});

test('queue projections use remaining seconds, a shared deadline and saved task time in wrap order', () => {
  const now = Date.UTC(2026,11,13,23,42);
  const input = {tasks:[{id:'a'},{id:'b'},{id:'c'}], index:1, now, seconds:898,
    goals:{a:{minutes:15}}, parked:{c:{left:120,initial:660,base:600},a:{left:20,initial:600}}};
  const at = seconds => now + seconds * 1000;
  assert.deepEqual(projectQueue(input), {ends:[at(1918),at(898),at(1018)], finish:at(1918)});
  const running = {...input, deadline:at(898), now:at(120)};
  assert.deepEqual(projectQueue(running), projectQueue(input));
  assert.equal(projectQueue({...input,now:at(120)}).finish, at(2038));
  assert.deepEqual(projectQueue({...input,tasks:[]}), {ends:[],finish:null});
});

test('projections count scheduled breaks between tasks and an active break only once', () => {
  const base = {tasks:[{id:'a'},{id:'b'},{id:'c'}],index:0,now:0,seconds:60,
    goals:{},parked:{},breaks:true,completed:3,short:300,long:900};
  const times = input => projectQueue(input).ends.map(t=>t/1000);
  assert.deepEqual(times(base),[60,1560,2460]);
  assert.deepEqual(times({...base,onBreak:true}),[660,2160,3060]);
  assert.deepEqual(times({...base,overtime:true,completed:4,pending:'a'}),[0,1500,2400]);
});
