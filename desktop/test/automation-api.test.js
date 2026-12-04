const { test } = require('node:test');
const assert = require('node:assert/strict');
const automation = require('../automation-api');

function mockRes() {
  return {
    status: 0,
    body: '',
    writableEnded: false,
    writeHead(status) { this.status = status; },
    end(body) { this.body = body; this.writableEnded = true; }
  };
}

function sessionOf(tasks) {
  const rows = tasks.map(task => ({
    id: String(task.id),
    content: String(task.content || ''),
    minutes: task.minutes == null ? null : task.minutes
  }));
  return {
    tasks: rows,
    totalMinutes: rows.reduce((sum, task) => sum + (Number(task.minutes) || 0), 0)
  };
}

test('parseIds keeps order and drops blanks', () => {
  assert.deepEqual(automation.parseIds(' 111 , ,222 '), ['111', '222']);
  assert.deepEqual(automation.parseIds(['9', ' 8 ']), ['9', '8']);
});

test('parseQueries splits on pipes and arrays', () => {
  assert.deepEqual(automation.parseQueries('Morning|Reply|  '), ['Morning', 'Reply']);
  assert.deepEqual(automation.parseQueries([' A ', '', 'B']), [' A ', 'B']);
});

test('a non-loopback caller is refused', async () => {
  const res = mockRes();
  await automation.handleAutomationRequest({
    method: 'GET',
    url: '/session',
    socket: { remoteAddress: '10.0.0.8' }
  }, res, { sessionSnapshot: async () => sessionOf([]), addTasks: async () => [] });
  assert.equal(res.status, 403);
});

test('GET /session and POST /add talk to the page callbacks', async () => {
  const tasks = [{ id: '1', content: 'Already here', minutes: 15 }];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async ids => {
      const added = [];
      for (const id of ids) {
        if (tasks.some(task => task.id === id)) continue;
        tasks.push({ id, content: `Task ${id}`, minutes: 10 });
        added.push(id);
      }
      return added;
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const session = await fetch(`http://127.0.0.1:${port}/session`).then(r => r.json());
    assert.deepEqual(session, {
      tasks: [{ id: '1', content: 'Already here', minutes: 15 }],
      totalMinutes: 15
    });
    const added = await fetch(`http://127.0.0.1:${port}/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['1', '2'] })
    }).then(r => r.json());
    assert.deepEqual(added.added, ['2']);
    assert.deepEqual(added.tasks.map(task => task.id), ['1', '2']);
    assert.equal(added.totalMinutes, 25);
    const viaQuery = await fetch(`http://127.0.0.1:${port}/add?ids=2,3`).then(r => r.json());
    assert.deepEqual(viaQuery.added, ['3']);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('GET /add?q matches by name and reports notFound or ambiguous', async () => {
  const tasks = [{ id: '1', content: 'Morning Routine', minutes: 15 }];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async () => [],
    addTasksByQuery: async queries => {
      const added = [];
      const notFound = [];
      const ambiguous = [];
      for (const q of queries) {
        if (q === 'missing') { notFound.push(q); continue; }
        if (q === 'Reply') {
          ambiguous.push({ q, matches: [{ id: '8', content: 'Reply A' }, { id: '9', content: 'Reply B' }] });
          continue;
        }
        if (q === 'Watch' && !tasks.some(task => task.id === '7')) {
          tasks.push({ id: '7', content: 'Watch Zack', minutes: 20 });
          added.push({ q, id: '7', content: 'Watch Zack' });
        }
      }
      return { added, notFound, ambiguous, ...sessionOf(tasks) };
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const result = await fetch(`http://127.0.0.1:${port}/add?q=${encodeURIComponent('Watch|missing|Reply')}`).then(r => r.json());
    assert.deepEqual(result.added, [{ q: 'Watch', id: '7', content: 'Watch Zack' }]);
    assert.deepEqual(result.notFound, ['missing']);
    assert.equal(result.ambiguous.length, 1);
    assert.equal(result.ambiguous[0].q, 'Reply');
    assert.equal(result.totalMinutes, 35);
    const posted = await fetch(`http://127.0.0.1:${port}/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: ['missing'] })
    }).then(r => r.json());
    assert.deepEqual(posted.notFound, ['missing']);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('remove, clear, and reorder reshape the session', async () => {
  let tasks = [
    { id: '1', content: 'One', minutes: 10 },
    { id: '2', content: 'Two', minutes: 20 },
    { id: '3', content: 'Three', minutes: 30 }
  ];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async () => [],
    removeTasks: async ids => {
      const removed = [];
      for (const id of ids) {
        const before = tasks.length;
        tasks = tasks.filter(task => task.id !== id);
        if (tasks.length < before) removed.push(id);
      }
      return removed;
    },
    clearSession: async () => { tasks = []; return true; },
    reorderSession: async ids => {
      const byId = new Map(tasks.map(task => [task.id, task]));
      tasks = ids.map(id => byId.get(id)).filter(Boolean);
      return sessionOf(tasks);
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const removed = await fetch(`http://127.0.0.1:${port}/remove?ids=2`).then(r => r.json());
    assert.deepEqual(removed.removed, ['2']);
    assert.deepEqual(removed.tasks.map(task => task.id), ['1', '3']);
    const reordered = await fetch(`http://127.0.0.1:${port}/reorder?ids=3,1`).then(r => r.json());
    assert.deepEqual(reordered.tasks.map(task => task.id), ['3', '1']);
    assert.equal(reordered.totalMinutes, 40);
    const cleared = await fetch(`http://127.0.0.1:${port}/clear`).then(r => r.json());
    assert.equal(cleared.cleared, true);
    assert.deepEqual(cleared.tasks, []);
    assert.equal(cleared.totalMinutes, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
