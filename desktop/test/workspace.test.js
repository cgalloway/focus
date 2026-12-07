const {test} = require('node:test');
const assert = require('node:assert/strict');
const {
  plan,
  estimate,
  todoistMinutes,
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
