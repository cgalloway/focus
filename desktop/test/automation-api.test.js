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
  }, res, { sessionSnapshot: async () => sessionOf([]), addTasks: async () => ({}) });
  assert.equal(res.status, 403);
});

test('GET /session and POST /add talk to the page callbacks', async () => {
  const tasks = [{ id: '1', content: 'Already here', minutes: 15 }];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async (ids, position = {}) => {
      const added = [];
      const skipped = [];
      const block = [];
      for (const id of ids) {
        if (tasks.some(task => task.id === id)) {
          skipped.push({ id, reason: 'already present' });
          continue;
        }
        const task = { id, content: `Task ${id}`, minutes: 10 };
        block.push(task);
        added.push(id);
      }
      if (block.length) {
        const index = position.at === 'top' ? 0 : tasks.length;
        tasks.splice(index, 0, ...block);
      }
      return { added, skipped, ...sessionOf(tasks) };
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
    assert.deepEqual(added.skipped, [{ id: '1', reason: 'already present' }]);
    assert.deepEqual(added.tasks.map(task => task.id), ['1', '2']);
    assert.equal(added.totalMinutes, 25);
    const viaQuery = await fetch(`http://127.0.0.1:${port}/add?ids=2,3&at=top`).then(r => r.json());
    assert.deepEqual(viaQuery.added, ['3']);
    assert.deepEqual(viaQuery.tasks.map(task => task.id), ['3', '1', '2']);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('GET /add?q matches by name and reports notFound or ambiguous', async () => {
  const tasks = [{ id: '1', content: 'Morning Routine', minutes: 15 }];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async () => ({ added: [], skipped: [], ...sessionOf(tasks) }),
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
      return { added, notFound, ambiguous, skipped: [], ...sessionOf(tasks) };
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const result = await fetch(`http://127.0.0.1:${port}/add?q=${encodeURIComponent('Watch|missing|Reply')}`).then(r => r.json());
    assert.deepEqual(result.added, [{ q: 'Watch', id: '7', content: 'Watch Zack' }]);
    assert.deepEqual(result.notFound, ['missing']);
    assert.equal(result.ambiguous.length, 1);
    assert.equal(result.totalMinutes, 35);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('GET /add-local and /add?title create a Focus-only task with position', async () => {
  const tasks = [{ id: '1', content: 'Already here', minutes: 15 }];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async () => ({ added: [], skipped: [], ...sessionOf(tasks) }),
    addLocalTask: async ({ title, minutes, position = {} }) => {
      const id = 'focus:shower';
      const task = { id, content: title, minutes: Number(minutes) || 10 };
      const index = position.after === '1' ? 1 : tasks.length;
      tasks.splice(index, 0, task);
      return { added: [id], id, ...sessionOf(tasks) };
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const created = await fetch(`http://127.0.0.1:${port}/add-local?title=Shower&minutes=15&after=1`).then(r => r.json());
    assert.equal(created.id, 'focus:shower');
    assert.deepEqual(created.added, ['focus:shower']);
    assert.deepEqual(created.tasks.map(task => task.id), ['1', 'focus:shower']);
    assert.equal(created.tasks[1].content, 'Shower');
    assert.equal(created.tasks[1].minutes, 15);
    const viaAdd = await fetch(`http://127.0.0.1:${port}/add?title=${encodeURIComponent('Walk')}&minutes=20`).then(r => r.json());
    assert.equal(viaAdd.tasks.at(-1).content, 'Walk');
    const missing = await fetch(`http://127.0.0.1:${port}/add-local`).then(r => r.json());
    assert.equal(missing.error, 'A Focus-only task needs a title.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('GET /refresh updates the catalog without changing the session', async () => {
  const tasks = [{ id: '1', content: 'Already here', minutes: 15 }];
  let refreshes = 0;
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async () => ({ added: [], skipped: [], ...sessionOf(tasks) }),
    refreshTasks: async () => {
      refreshes += 1;
      return { refreshed: true, taskCount: 4 };
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const result = await fetch(`http://127.0.0.1:${port}/refresh`).then(r => r.json());
    assert.equal(refreshes, 1);
    assert.equal(result.refreshed, true);
    assert.equal(result.taskCount, 4);
    assert.deepEqual(result.tasks.map(task => task.id), ['1']);
    assert.equal(result.totalMinutes, 15);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('move, remove, clear, and set reshape the session over GET and POST', async () => {
  let tasks = [
    { id: '1', content: 'One', minutes: 10 },
    { id: '2', content: 'Two', minutes: 20 },
    { id: '3', content: 'Three', minutes: 30 }
  ];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => sessionOf(tasks),
    addTasks: async () => ({ added: [], skipped: [], ...sessionOf(tasks) }),
    moveTasks: async (ids, position = {}) => {
      const block = ids.map(id => tasks.find(task => task.id === id)).filter(Boolean);
      const remaining = tasks.filter(task => !ids.includes(task.id));
      const index = position.to === 'top' ? 0 : position.to === 'bottom' ? remaining.length : Number(position.to) || 0;
      remaining.splice(index, 0, ...block);
      tasks = remaining;
      return { moved: block.map(task => task.id), skipped: [], ...sessionOf(tasks) };
    },
    removeTasks: async ids => {
      const removed = [];
      const skipped = [];
      for (const id of ids) {
        const before = tasks.length;
        tasks = tasks.filter(task => task.id !== id);
        if (tasks.length < before) removed.push(id);
        else skipped.push({ id, reason: 'not found' });
      }
      return { removed, skipped, ...sessionOf(tasks) };
    },
    clearSession: async () => {
      const removed = tasks.map(task => task.id);
      tasks = [];
      return { cleared: true, removed, ...sessionOf(tasks) };
    },
    setSession: async ids => {
      tasks = ids.map(id => ({ id, content: `Task ${id}`, minutes: 5 }));
      return { added: ids, skipped: [], ...sessionOf(tasks) };
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const moved = await fetch(`http://127.0.0.1:${port}/move?ids=2,3&to=top`).then(r => r.json());
    assert.deepEqual(moved.moved, ['2', '3']);
    assert.deepEqual(moved.tasks.map(task => task.id), ['2', '3', '1']);
    const removed = await fetch(`http://127.0.0.1:${port}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['3', 'missing'] })
    }).then(r => r.json());
    assert.deepEqual(removed.removed, ['3']);
    assert.deepEqual(removed.skipped, [{ id: 'missing', reason: 'not found' }]);
    const set = await fetch(`http://127.0.0.1:${port}/set?ids=9,8`).then(r => r.json());
    assert.deepEqual(set.added, ['9', '8']);
    assert.deepEqual(set.tasks.map(task => task.id), ['9', '8']);
    const cleared = await fetch(`http://127.0.0.1:${port}/clear`, { method: 'POST', body: '{}' }).then(r => r.json());
    assert.equal(cleared.cleared, true);
    assert.deepEqual(cleared.tasks, []);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
