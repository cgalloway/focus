/* Loopback automation API for Focus.
 * GET  /session            -> { tasks: [{ id, content }] }
 * GET  /add?ids=1,2        -> add those Todoist ids, skip ones already in the session
 * POST /add                -> same, body {"ids":["1","2"]} or ids=1,2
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

async function idsFromRequest(req, url) {
  let ids = parseIds(url.searchParams.get('ids'));
  if (req.method === 'POST' && !ids.length) {
    const raw = (await readBody(req)).trim();
    if (!raw) return [];
    if (raw.startsWith('{')) {
      const json = JSON.parse(raw);
      ids = parseIds(json.ids);
    } else {
      ids = parseIds(new URLSearchParams(raw).get('ids') || raw);
    }
  }
  return ids;
}

async function handleAutomationRequest(req, res, { addTasks, sessionSnapshot }) {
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
      send(res, 200, { tasks: await sessionSnapshot() });
      return;
    }
    if ((req.method === 'GET' || req.method === 'POST') && path === '/add') {
      const ids = await idsFromRequest(req, url);
      const added = await addTasks(ids);
      send(res, 200, { added, tasks: await sessionSnapshot() });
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
  handleAutomationRequest,
  createAutomationServer,
  listen
};
