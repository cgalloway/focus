const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyAddCandidates } = require('../../workspace-core');

// Simulate the launch cache missing a task that Todoist later returns.
test('a mid-session Todoist id is addable after the catalog refreshes', () => {
  const catalog = {
    '9001': { id: '9001', content: 'Write the report' }
  };
  const sessionIds = new Set(['9001']);
  const findTask = id => catalog[id] || null;

  const before = classifyAddCandidates(['9002'], { findTask, sessionIds });
  assert.deepEqual(before.toAdd, []);
  assert.deepEqual(before.skipped, [{ id: '9002', reason: 'not found' }]);

  catalog['9002'] = { id: '9002', content: 'Created midstream' };
  const after = classifyAddCandidates(['9002'], { findTask, sessionIds });
  assert.deepEqual(after.toAdd.map(item => item.id), ['9002']);
  assert.deepEqual(after.skipped, []);
  assert.deepEqual([...sessionIds], ['9001']);
});
