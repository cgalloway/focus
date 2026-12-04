const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '../../focus-sync.js'), 'utf8');

function harness() {
  const store = new Map([
    ['focus_device_id_v1', 'test-device'],
    ['focus_sync_ids_v1', JSON.stringify({ projectId: 'p', taskId: 't' })]
  ]);
  const h = {
    blob: { v: 1, devices: {}, stats: {}, elapsed: {}, session: null, goals: null, settings: null },
    writes: 0,
    local: { stats: {}, elapsed: {}, session: { at: 1, taskIds: ['a'], currentIndex: 0 }, goals: null, settings: null }
  };
  const context = vm.createContext({
    URL, AbortSignal, console, navigator: { userAgent: 'test' },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
    setTimeout, clearTimeout,
    fetch: async (url, opts = {}) => {
      if (h.beforeRead && (!opts.method || opts.method === 'GET')) await h.beforeRead();
      if (opts.method === 'POST') {
        h.writes++;
        const description = JSON.parse(opts.body).description;
        assert.ok(/^FS\d+:/.test(description), 'sync blob must be version-prefixed');
        if (description.startsWith('FS0:')) h.blob = JSON.parse(description.slice(4));
      }
      return { ok: true, status: 200, json: async () => ({ description: 'FS0:' + JSON.stringify(h.blob) }) };
    }
  });
  vm.runInContext(source, context);
  h.sync = context.FocusSync.init({ getToken: () => 'test-token', getLocalState: () => h.local, log: () => {} });
  return h;
}

test('status() reports health and unchanged remotes skip a second write', async () => {
  const h = harness();
  assert.equal(typeof h.sync.status, 'function');
  assert.equal(await h.sync.sync(), true);
  assert.equal(h.writes, 1);
  assert.equal(h.sync.status().failures, 0);
  assert.equal(await h.sync.sync(), true);
  assert.equal(h.writes, 1);
});

test('a concurrent flush shares the in-flight sync and queues a follow-up', async () => {
  const h = harness();
  let release;
  h.beforeRead = () => new Promise(resolve => { release = resolve; });
  const first = h.sync.sync();
  await new Promise(setImmediate);
  const flushed = h.sync.flush();
  assert.equal(first, flushed);
  assert.equal(h.sync.status().inFlight, true);
  release();
  assert.equal(await first, true);
});

test('a failed read releases the lock and allows a retry', async () => {
  const h = harness();
  h.beforeRead = () => { throw new Error('offline'); };
  assert.equal(await h.sync.sync({ force: true }), false);
  assert.ok(h.sync.status().failures >= 1);
  h.beforeRead = null;
  assert.equal(await h.sync.sync({ force: true }), true);
  assert.equal(h.sync.status().failures, 0);
});
