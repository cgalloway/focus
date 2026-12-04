/* Loopback automation API for Focus.
 * GET  /session                 -> { tasks: [{ id, content, minutes }], totalMinutes }
 * GET  /add?ids=1,2             -> add those Todoist ids, skip ones already in the session
 * POST /add                     -> same, body {"ids":["1","2"]} or ids=1,2
 * GET  /add?q=text|text         -> add by content match (see below)
 * POST /add                     -> same, body {"q":["text","text"]} or q=text|text
 * GET  /remove?ids=1,2          -> drop those ids from the session
 * GET  /clear                   -> empty the session
 * GET  /reorder?ids=3,1,2       -> set the full session order
 * Only 127.0.0.1 is accepted. The default port is 47321.
 */
const http = require('http');

const DEFAULT_PORT = 47321;

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function parseIds(value) {
  if (Array.isArray(value)) return value.map(id => String(id).trim()).filter(Boolean);
  return String(value || '').split(',').map(id => id.trim()).filter(Boolean);
}

function parseQueries(value) {
  if (Array.isArray(value)) return value.map(q => String(q)).filter(q => String(q).trim());
  return String(value || '').split('|').map(q => q.trim()).filter(Boolean);
}

function readBody(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, status, body) {
  if (res.writableEnded) return;
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store'
  });
  res.end(json);
}

function withTotals(snapshot) {
  if (snapshot && Array.isArray(snapshot.tasks)) return snapshot;
  const tasks = Array.isArray(snapshot) ? snapshot : [];
  const totalMinutes = tasks.reduce((sum, task) => sum + (Number(task.minutes) || 0), 0);
  return { tasks, totalMinutes };
}

async function addPayloadFromRequest(req, url) {
  let ids = parseIds(url.searchParams.get('ids'));
  let queries = parseQueries(url.searchParams.get('q'));
  if (req.method === 'POST' && !ids.length && !queries.length) {
    const raw = (await readBody(req)).trim();
    if (!raw) return { type: 'ids', ids: [] };
    if (raw.startsWith('{')) {
      const json = JSON.parse(raw);
      ids = parseIds(json.ids);
      queries = parseQueries(json.q);
    } else {
      const form = new URLSearchParams(raw);
      ids = parseIds(form.get('ids'));
      queries = parseQueries(form.get('q') || (!form.has('ids') ? raw : ''));
    }
  }
  // Prefer ids when both are present so existing /add?ids= callers stay stable.
  if (ids.length) return { type: 'ids', ids };
  if (queries.length) return { type: 'q', queries };
  return { type: 'ids', ids: [] };
}

async function idsFromRequest(req, url) {
  const payload = await addPayloadFromRequest(req, url);
  return payload.type === 'ids' ? payload.ids : [];
}

async function handleAutomationRequest(req, res, handlers) {
  const {
    addTasks,
    addTasksByQuery,
    removeTasks,
    clearSession,
    reorderSession,
    sessionSnapshot
  } = handlers;
  if (!isLoopback(req.socket.remoteAddress)) {
    send(res, 403, { error: 'This endpoint only accepts loopback connections.' });
    return;
  }
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); }
  catch { send(res, 400, { error: 'Bad request.' }); return; }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (req.method === 'GET' && path === '/session') {
      send(res, 200, withTotals(await sessionSnapshot()));
      return;
    }
    if ((req.method === 'GET' || req.method === 'POST') && path === '/add') {
      const payload = await addPayloadFromRequest(req, url);
      if (payload.type === 'q') {
        if (typeof addTasksByQuery !== 'function') throw new Error('Name-based adds are unavailable.');
        const result = await addTasksByQuery(payload.queries);
        const session = withTotals(result && result.tasks ? result : await sessionSnapshot());
        send(res, 200, {
          added: result.added || [],
          notFound: result.notFound || [],
          ambiguous: result.ambiguous || [],
          tasks: session.tasks,
          totalMinutes: session.totalMinutes
        });
        return;
      }
      const added = await addTasks(payload.ids);
      send(res, 200, { added, ...withTotals(await sessionSnapshot()) });
      return;
    }
    if (req.method === 'GET' && path === '/remove') {
      if (typeof removeTasks !== 'function') throw new Error('Remove is unavailable.');
      const ids = parseIds(url.searchParams.get('ids'));
      const removed = await removeTasks(ids);
      send(res, 200, { removed, ...withTotals(await sessionSnapshot()) });
      return;
    }
    if (req.method === 'GET' && path === '/clear') {
      if (typeof clearSession !== 'function') throw new Error('Clear is unavailable.');
      await clearSession();
      send(res, 200, { cleared: true, ...withTotals(await sessionSnapshot()) });
      return;
    }
    if (req.method === 'GET' && path === '/reorder') {
      if (typeof reorderSession !== 'function') throw new Error('Reorder is unavailable.');
      const ids = parseIds(url.searchParams.get('ids'));
      await reorderSession(ids);
      send(res, 200, withTotals(await sessionSnapshot()));
      return;
    }
    send(res, 404, { error: 'Not found.' });
  } catch (error) {
    send(res, error.status || (error instanceof SyntaxError ? 400 : 500), { error: error.message || 'Request failed.' });
  }
}

function createAutomationServer(handlers) {
  return http.createServer((req, res) => {
    handleAutomationRequest(req, res, handlers).catch(error => {
      send(res, 500, { error: error.message || 'Request failed.' });
    });
  });
}

function listen(server, { host = '127.0.0.1', port = DEFAULT_PORT, attempts = 10 } = {}) {
  return new Promise((resolve, reject) => {
    const attempt = (nextPort, left) => {
      const onError = err => {
        server.removeListener('listening', onListening);
        if (err.code === 'EADDRINUSE' && left > 1 && nextPort !== 0) attempt(nextPort + 1, left - 1);
        else reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const actual = server.address().port;
        resolve({ port: actual, url: `http://${host}:${actual}` });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(nextPort, host);
    };
    attempt(port, attempts);
  });
}

module.exports = {
  DEFAULT_PORT,
  isLoopback,
  parseIds,
  parseQueries,
  withTotals,
  handleAutomationRequest,
  createAutomationServer,
  listen
};
