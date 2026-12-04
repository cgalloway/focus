const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const update = require('../app-update.js');

const YML = `version: 3.0.17
files:
  - url: Focus-3.0.17-universal-mac.zip
    sha512: abcdef==
    size: 10
path: Focus-3.0.17-universal-mac.zip
sha512: top-level-hash==
releaseDate: '2026-12-04T05:52:12.172Z'
`;

test('parseLatestMacYml reads the top-level zip, not the nested file list', () => {
  const info = update.parseLatestMacYml(YML);
  assert.equal(info.version, '3.0.17');
  assert.equal(info.path, 'Focus-3.0.17-universal-mac.zip');
  assert.equal(info.sha512, 'top-level-hash==');
});

test('isNewer compares dotted versions and ignores an older or equal release', () => {
  assert.equal(update.isNewer('3.0.17', '3.0.16'), true);
  assert.equal(update.isNewer('3.0.16', '3.0.16'), false);
  assert.equal(update.isNewer('3.0.15', '3.0.16'), false);
  assert.equal(update.compareVersions('3.1', '3.0.9'), 1);
});

test('assetUrl points at the desktop-latest release asset', () => {
  assert.equal(
    update.assetUrl('Focus-3.0.17-universal-mac.zip'),
    'https://github.com/cgalloway/focus/releases/download/desktop-latest/Focus-3.0.17-universal-mac.zip'
  );
});

test('install script swaps the bundle, clears quarantine, and relaunches', () => {
  const script = update.installScript({
    pid: 4242,
    sourceApp: "/tmp/Focus update/Focus.app",
    destApp: '/Applications/Focus.app'
  });
  assert.match(script, /pid=4242/);
  assert.match(script, /xattr -cr "\$dest"/);
  assert.match(script, /\/usr\/bin\/ditto "\$src\/Contents" "\$dest\/Contents"/);
  assert.match(script, /open "\$dest"/);
  assert.match(script, /Focus update/);
  assert.doesNotMatch(script, /ShipIt|electron-updater|quitAndInstall/);
});

test('prepareUpdate uses global fetch when the app does not pass one', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-update-'));
  const previous = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return { ok: true, status: 200, text: async () => 'version: 1.0.0\npath: a.zip\nsha512: abc\n' };
  };
  try {
    const prepared = await update.prepareUpdate({ currentVersion: '1.0.0', workDir: work });
    assert.equal(prepared.state, 'current');
    assert.equal(calls, 1);
  } finally {
    global.fetch = previous;
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('downloadToFile accepts a Node stream body', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-update-'));
  const dest = path.join(work, 'update.zip');
  const payload = Buffer.from('streamed-update');
  await update.downloadToFile('https://example.test/update.zip', dest, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => String(payload.length) },
      body: Readable.from([payload])
    })
  });
  assert.equal(fs.readFileSync(dest).toString(), 'streamed-update');
  fs.rmSync(work, { recursive: true, force: true });
});

test('prepareUpdate downloads the zip, checks sha512, and returns the unpacked app', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-update-'));
  const payload = Buffer.from('focus-update-bytes');
  const sha512 = crypto.createHash('sha512').update(payload).digest('base64');
  const yml = `version: 9.9.9\npath: Focus-9.9.9-universal-mac.zip\nsha512: ${sha512}\n`;
  const fetchImpl = async url => ({
    ok: true,
    status: 200,
    headers: { get: () => String(payload.length) },
    text: async () => yml,
    body: { getReader: () => ({ read: async () => fetchImpl.read ? { done: true } : (fetchImpl.read = true, { done: false, value: payload }) }) }
  });
  const statuses = [];
  const prepared = await update.prepareUpdate({
    currentVersion: '3.0.16',
    workDir: work,
    fetchImpl,
    onStatus: status => statuses.push(status.state),
    extract: async (_zip, dest) => {
      fs.mkdirSync(path.join(dest, 'Focus.app'), { recursive: true });
    }
  });
  assert.equal(prepared.state, 'ready');
  assert.equal(prepared.version, '9.9.9');
  assert.equal(prepared.sourceApp, path.join(work, '9.9.9', 'unpacked', 'Focus.app'));
  assert.ok(fs.existsSync(prepared.sourceApp));
  assert.deepEqual(statuses, ['checking', 'downloading', 'downloading']);
  fs.rmSync(work, { recursive: true, force: true });
});

test('prepareUpdate rejects a zip whose checksum does not match the feed', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-update-'));
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => '4' },
    text: async () => 'version: 9.9.9\npath: Focus.zip\nsha512: not-the-hash\n',
    body: { getReader: () => ({ read: async () => fetchImpl.sent ? { done: true } : (fetchImpl.sent = true, { done: false, value: Buffer.from('nope') }) }) }
  });
  await assert.rejects(
    () => update.prepareUpdate({ currentVersion: '1.0.0', workDir: work, fetchImpl, extract: async () => { throw new Error('should not unpack'); } }),
    /checksum/
  );
  fs.rmSync(work, { recursive: true, force: true });
});
