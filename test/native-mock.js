// Local mock for native Focus test builds. Never points at production hosts.
const http = require('http');
const crypto = require('crypto');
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
    notice();
    return send(res, 201, [row]);
  }
  if (url.pathname === '/rest/v1/focus_sessions' && req.method === 'PATCH') {
    const expected = Number((url.searchParams.get('revision') || '').replace('eq.', ''));
    const body = JSON.parse(await read(req) || '{}');
    if (!row || row.revision !== expected) return send(res, 200, []);
    row = { revision: body.revision, state: body.state };
    notice();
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

// Minimal Realtime socket so native clients can hear a row change without
// waiting for the backup poll. This stays on the mock host only.
const listeners = new Set();

function frame(text) {
  const payload = Buffer.from(text);
  const header = payload.length < 126
    ? Buffer.from([0x81, payload.length])
    : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 255]);
  return Buffer.concat([header, payload]);
}

function notice() {
  const message = frame(JSON.stringify({
    topic: 'realtime:focus-11111111-1111-4111-8111-111111111111',
    event: 'postgres_changes',
    payload: { data: { type: 'UPDATE', table: 'focus_sessions' } },
    ref: null
  }));
  for (const socket of listeners) {
    if (socket.destroyed) { listeners.delete(socket); continue; }
    socket.write(message, error => { if (error) listeners.delete(socket); });
  }
}

function accept(socket, chunkState) {
  socket.on('data', chunk => {
    chunkState.buffer = Buffer.concat([chunkState.buffer, chunk]);
    while (chunkState.buffer.length >= 2) {
      const opcode = chunkState.buffer[0] & 0x0f;
      const second = chunkState.buffer[1];
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (chunkState.buffer.length < 4) return;
        length = chunkState.buffer.readUInt16BE(2);
        offset = 4;
      }
      const maskBytes = masked ? 4 : 0;
      if (chunkState.buffer.length < offset + maskBytes + length) return;
      const mask = masked ? chunkState.buffer.subarray(offset, offset + 4) : null;
      const start = offset + maskBytes;
      const payload = Buffer.from(chunkState.buffer.subarray(start, start + length));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      chunkState.buffer = chunkState.buffer.subarray(start + length);
      if (opcode === 8) { socket.end(); return; }
      if (opcode !== 1) continue;
      let body;
      try { body = JSON.parse(payload.toString('utf8')); } catch { continue; }
      if (body.event === 'phx_join' || body.event === 'heartbeat') {
        socket.write(frame(JSON.stringify({
          topic: body.topic, event: 'phx_reply', ref: body.ref,
          payload: { status: 'ok', response: {} }
        })));
      }
    }
  });
}

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const key = req.headers['sec-websocket-key'];
  if (url.pathname !== '/realtime/v1/websocket' || !key) { socket.destroy(); return; }
  const acceptKey = crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acceptKey + '\r\n\r\n');
  listeners.add(socket);
  socket.on('error', () => listeners.delete(socket));
  socket.on('close', () => listeners.delete(socket));
  accept(socket, { buffer: Buffer.alloc(0) });
});

server.listen(8791, '127.0.0.1', () => console.log('native mock on 8791'));
