// Local mock for native Focus test builds. Never points at production hosts.
const http = require('http');
const user = '11111111-1111-4111-8111-111111111111';
const tasks = [
  { id: 't1', content: 'Draft spring workshop outline', project_id: 'p1', checked: false, due: { date: '2026-12-21' }, duration: { amount: 25, unit: 'minute' }, labels: ['workshop'] },
  { id: 't2', content: 'Reply to volunteer emails', project_id: 'p2', checked: false, due: { date: '2026-12-21' }, labels: ['admin'] },
  { id: 't3', content: 'Review supply budget', project_id: 'p2', checked: false, due: { date: '2026-12-20' }, duration: { amount: 15, unit: 'minute' } },
  { id: 't4', content: 'Prepare opening slides', project_id: 'p1', checked: false, due: { date: '2026-12-22' } },
  { id: 't5', content: 'Assigned to someone else', project_id: 'p1', checked: false, due: { date: '2026-12-21' }, responsible_uid: 'other' },
  { id: 't6', content: 'Evening call', project_id: 'p2', checked: false, due: { date: '2026-12-22T03:00:00.000000Z' } }
];
let row = null;
const comments = [];

function send(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': data.length });
  res.end(data);
}

function read(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/auth/v1/token') {
    return send(res, 200, {
      user: { id: user }, access_token: 'mock-access', refresh_token: 'mock-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    });
  }
  if (url.pathname === '/rest/v1/focus_sessions' && req.method === 'GET') return send(res, 200, row ? [row] : []);
  if (url.pathname === '/rest/v1/focus_sessions' && req.method === 'POST') {
    const body = JSON.parse(await read(req) || '{}');
    if (row) return send(res, 409, { message: 'exists' });
    row = { revision: 1, state: body.state };
    return send(res, 201, [row]);
  }
  if (url.pathname === '/rest/v1/focus_sessions' && req.method === 'PATCH') {
    const expected = Number((url.searchParams.get('revision') || '').replace('eq.', ''));
    const body = JSON.parse(await read(req) || '{}');
    if (!row || row.revision !== expected) return send(res, 200, []);
    row = { revision: body.revision, state: body.state };
    return send(res, 200, [row]);
  }
  if (url.pathname === '/todoist/api/v1/sync' && req.method === 'POST') {
    const raw = await read(req);
    const params = new URLSearchParams(raw);
    const commands = JSON.parse(params.get('commands') || '[]');
    const status = {};
    for (const command of commands) {
      if (command.type === 'item_close') {
        const task = tasks.find(item => item.id === command.args.id);
        if (task) task.checked = true;
        status[command.uuid] = 'ok';
      }
    }
    return send(res, 200, {
      user: { id: 'todoist-user' },
      projects: [{ id: 'p1', name: 'Workshop' }, { id: 'p2', name: 'Admin' }],
      items: tasks,
      filters: [{ name: 'Weekly Planner', query: 'today | overdue' }],
      sync_status: status
    });
  }
  if (url.pathname.startsWith('/todoist/api/v1/tasks/') && req.method === 'GET') {
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const task = tasks.find(item => item.id === id && !item.checked);
    return task ? send(res, 200, task) : send(res, 404, { error: 'missing' });
  }
  if (url.pathname === '/todoist/api/v1/tasks/filter') {
    return send(res, 200, { results: tasks.filter(task => !task.checked && task.responsible_uid !== 'other') });
  }
  if (url.pathname === '/todoist/api/v1/comments' && req.method === 'POST') {
    comments.push(JSON.parse(await read(req) || '{}'));
    return send(res, 200, { id: 'c' + comments.length });
  }
  if (url.pathname === '/mock/state') return send(res, 200, { row, comments, open: tasks.filter(task => !task.checked).map(task => task.id) });
  send(res, 404, { error: 'not mocked' });
});

server.listen(8791, '127.0.0.1', () => console.log('native mock on 8791'));
