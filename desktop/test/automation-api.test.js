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

test('parseIds keeps order and drops blanks', () => {
  assert.deepEqual(automation.parseIds(' 111 , ,222 '), ['111', '222']);
  assert.deepEqual(automation.parseIds(['9', ' 8 ']), ['9', '8']);
});

test('a non-loopback caller is refused', async () => {
  const res = mockRes();
  await automation.handleAutomationRequest({
    method: 'GET',
    url: '/session',
    socket: { remoteAddress: '10.0.0.8' }
  }, res, { sessionSnapshot: async () => [], addTasks: async () => [] });
  assert.equal(res.status, 403);
});

test('GET /session and POST /add talk to the page callbacks', async () => {
  const tasks = [{ id: '1', content: 'Already here' }];
  const server = automation.createAutomationServer({
    sessionSnapshot: async () => tasks.slice(),
    addTasks: async ids => {
      const added = [];
      for (const id of ids) {
        if (tasks.some(task => task.id === id)) continue;
        tasks.push({ id, content: `Task ${id}` });
        added.push(id);
      }
      return added;
    }
  });
  const { port } = await automation.listen(server, { port: 0 });
  try {
    const session = await fetch(`http://127.0.0.1:${port}/session`).then(r => r.json());
    assert.deepEqual(session, { tasks: [{ id: '1', content: 'Already here' }] });
    const added = await fetch(`http://127.0.0.1:${port}/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['1', '2'] })
    }).then(r => r.json());
    assert.deepEqual(added.added, ['2']);
    assert.deepEqual(added.tasks.map(task => task.id), ['1', '2']);
    const viaQuery = await fetch(`http://127.0.0.1:${port}/add?ids=2,3`).then(r => r.json());
    assert.deepEqual(viaQuery.added, ['3']);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
