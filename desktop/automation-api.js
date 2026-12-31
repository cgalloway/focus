/* Loopback automation API for Focus.
 * GET  /session                      -> { tasks: [{ id, content, minutes }], totalMinutes }
 * GET|POST /add                      -> append/insert by ids or q= (name match).
 *                                       Unknown ids or names refresh Todoist first
 *                                       so a task created after launch can be added
 *                                       without restarting Focus or the timer.
 *                                       title=&minutes= creates a Focus-only task.
 * GET|POST /add-local                -> create a Focus-only task (title, minutes)
 *                                       with the same position params as /add.
 * GET|POST /refresh                  -> pull the latest Todoist catalog; session,
 *                                       current task, and timer stay unchanged
 * GET|POST /move                     -> move a block already in the session
 * GET|POST /remove                   -> drop ids from the session only
 * GET|POST /clear                    -> empty the session
 * GET|POST /set                      -> replace the session with these ids
 *                                       (unknown ids refresh Todoist first)
 * GET|POST /reorder                  -> reorder existing session ids (legacy)
 * Only 127.0.0.1 is accepted. The default port is 47321.
 */
const http = require('http');
const { parseIds, parsePosition } = require('./focus-url');

const DEFAULT_PORT = 47321;

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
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

function mergeParams(url, body) {
  const params = Object.create(null);
  for (const [key, value] of url.searchParams.entries()) {
    if (params[key] == null) params[key] = value;
  }
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const [key, value] of Object.entries(body)) {
      if (params[key] == null) params[key] = value;
    }
  }
  return params;
}

async function requestParams(req, url) {
  let body = null;
  if (req.method === 'POST') {
    const raw = (await readBody(req)).trim();
    if (raw) {
      if (raw.startsWith('{')) body = JSON.parse(raw);
      else body = Object.fromEntries(new URLSearchParams(raw).entries());
    }
  }
  return mergeParams(url, body);
}

function mutationResult(result, snapshot) {
  const session = withTotals(result && result.tasks ? result : snapshot);
  const payload = {
    tasks: session.tasks,
    totalMinutes: session.totalMinutes
  };
  for (const key of ['added', 'moved', 'removed', 'skipped', 'notFound', 'ambiguous', 'cleared', 'id']) {
    if (result && result[key] !== undefined) payload[key] = result[key];
  }
  return payload;
}

async function handleAutomationRequest(req, res, handlers) {
  const {
    addTasks,
    addTasksByQuery,
    addLocalTask,
    moveTasks,
    removeTasks,
    clearSession,
    setSession,
    reorderSession,
    sessionSnapshot,
    refreshTasks
  } = handlers;
  if (!isLoopback(req.socket.remoteAddress)) {
    send(res, 403, { error: 'This endpoint only accepts loopback connections.' });
    return;
  }
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); }
  catch { send(res, 400, { error: 'Bad request.' }); return; }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const allowWrite = req.method === 'GET' || req.method === 'POST';
  try {
    if (req.method === 'GET' && path === '/session') {
      send(res, 200, withTotals(await sessionSnapshot()));
      return;
    }
    if (allowWrite && path === '/refresh') {
      if (typeof refreshTasks !== 'function') throw new Error('Refresh is unavailable.');
      await requestParams(req, url);
      const result = await refreshTasks();
      const session = withTotals(await sessionSnapshot());
      const refreshed = result === true || (result && result.refreshed !== false);
      const payload = {
        refreshed,
        tasks: session.tasks,
        totalMinutes: session.totalMinutes
      };
      if (result && Number.isFinite(result.taskCount)) payload.taskCount = result.taskCount;
      send(res, 200, payload);
      return;
    }
    if (allowWrite && (path === '/add' || path === '/add-local')) {
      const params = await requestParams(req, url);
      const ids = parseIds(params.ids);
      const queries = parseQueries(params.q);
      const position = parsePosition(params);
      const title = String(params.title || '').trim();
      if (path === '/add-local' || (title && !ids.length && !queries.length)) {
        if (typeof addLocalTask !== 'function') throw new Error('Focus-only adds are unavailable.');
        if (!title) {
          send(res, 400, { error: 'A Focus-only task needs a title.' });
          return;
        }
        if (params.minutes != null && params.minutes !== '') {
          const minutes = Number(params.minutes);
          if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 999) {
            send(res, 400, { error: 'Minutes must be between 1 and 999.' });
            return;
          }
        }
        const result = await addLocalTask({ title, minutes: params.minutes, position });
        send(res, 200, mutationResult(result, await sessionSnapshot()));
        return;
      }
      if (path === '/add-local') {
        send(res, 400, { error: 'A Focus-only task needs a title.' });
        return;
      }
      if (ids.length) {
        const result = await addTasks(ids, position);
        send(res, 200, mutationResult(result, await sessionSnapshot()));
        return;
      }
      if (queries.length) {
        if (typeof addTasksByQuery !== 'function') throw new Error('Name-based adds are unavailable.');
        const result = await addTasksByQuery(queries, position);
        send(res, 200, mutationResult(result, await sessionSnapshot()));
        return;
      }
      send(res, 200, mutationResult({ added: [], skipped: [] }, await sessionSnapshot()));
      return;
    }
    if (allowWrite && path === '/move') {
      if (typeof moveTasks !== 'function') throw new Error('Move is unavailable.');
      const params = await requestParams(req, url);
      const result = await moveTasks(parseIds(params.ids), parsePosition(params));
      send(res, 200, mutationResult(result, await sessionSnapshot()));
      return;
    }
    if (allowWrite && path === '/remove') {
      if (typeof removeTasks !== 'function') throw new Error('Remove is unavailable.');
      const params = await requestParams(req, url);
      const result = await removeTasks(parseIds(params.ids));
      send(res, 200, mutationResult(result, await sessionSnapshot()));
      return;
    }
    if (allowWrite && path === '/clear') {
      if (typeof clearSession !== 'function') throw new Error('Clear is unavailable.');
      await requestParams(req, url);
      const result = await clearSession();
      send(res, 200, mutationResult(result && typeof result === 'object' ? result : { cleared: true }, await sessionSnapshot()));
      return;
    }
    if (allowWrite && path === '/set') {
      if (typeof setSession !== 'function') throw new Error('Set is unavailable.');
      const params = await requestParams(req, url);
      const result = await setSession(parseIds(params.ids));
      send(res, 200, mutationResult(result, await sessionSnapshot()));
      return;
    }
    if (allowWrite && path === '/reorder') {
      if (typeof reorderSession !== 'function') throw new Error('Reorder is unavailable.');
      const params = await requestParams(req, url);
      const result = await reorderSession(parseIds(params.ids));
      send(res, 200, mutationResult(result, await sessionSnapshot()));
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
  parsePosition,
  withTotals,
  handleAutomationRequest,
  createAutomationServer,
  listen
};
