// Replaces electron-updater on macOS. Squirrel.Mac (ShipIt) refuses to install
// an unsigned build ("code object is not signed at all"). This downloads the
// zip from the desktop-latest release, checks its sha512, and — after Focus
// quits — swaps the .app in place and clears the quarantine flag.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Transform, pipeline } = require('stream');

const FEED_URL = 'https://github.com/cgalloway/focus/releases/download/desktop-latest/latest-mac.yml';

function parseLatestMacYml(text) {
  const info = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line || /^\s/.test(line)) continue;
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    info[match[1]] = match[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return {
    version: info.version || '',
    path: info.path || '',
    sha512: info.sha512 || '',
    releaseDate: info.releaseDate || ''
  };
}

function compareVersions(left, right) {
  const a = String(left || '').split('.').map(part => parseInt(part, 10) || 0);
  const b = String(right || '').split('.').map(part => parseInt(part, 10) || 0);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function isNewer(remote, current) {
  return compareVersions(remote, current) > 0;
}

function assetUrl(filePath) {
  if (/^https?:\/\//i.test(filePath)) return filePath;
  return `https://github.com/cgalloway/focus/releases/download/desktop-latest/${encodeURIComponent(filePath)}`;
}

function sha512File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    fs.createReadStream(file)
      .on('data', chunk => hash.update(chunk))
      .on('end', () => resolve(hash.digest('base64')))
      .on('error', reject);
  });
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function installScript({ pid, sourceApp, destApp }) {
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Update installer needs the running app’s process id.');
  return `#!/bin/bash
pid=${id}
src=${shellQuote(sourceApp)}
dest=${shellQuote(destApp)}
log="$HOME/Library/Logs/Focus/update.log"
mkdir -p "$(dirname "$log")"
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) replacing $dest" >> "$log"
while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
# Swap Contents inside the existing bundle so this works when the user owns
# Focus.app but cannot create a new file next to it in /Applications.
if [ ! -d "$src/Contents" ]; then echo "update is missing Contents" >> "$log"; exit 1; fi
rm -rf "$dest/Contents.bak"
if [ -d "$dest/Contents" ]; then
  mv "$dest/Contents" "$dest/Contents.bak" || { echo "could not move the current app aside" >> "$log"; exit 1; }
fi
if ! /usr/bin/ditto "$src/Contents" "$dest/Contents"; then
  rm -rf "$dest/Contents"
  mv "$dest/Contents.bak" "$dest/Contents" 2>/dev/null || true
  echo "could not copy the new app into place" >> "$log"
  exit 1
fi
xattr -cr "$dest" || true
rm -rf "$dest/Contents.bak"
open "$dest"
`;
}

function resolveFetch(fetchImpl) {
  const fetch = fetchImpl || global.fetch;
  if (typeof fetch !== 'function') throw new Error('Couldn’t check for updates.');
  return fetch;
}

async function downloadToFile(url, dest, { fetchImpl = global.fetch, onProgress, size = 0 } = {}) {
  const fetch = resolveFetch(fetchImpl);
  const response = await fetch(url, {
    redirect: 'follow',
    cache: 'no-store',
    headers: { 'User-Agent': 'Focus', Accept: 'application/octet-stream' }
  });
  if (!response.ok) throw new Error(`Download failed (${response.status}).`);
  const total = Number(response.headers.get?.('content-length')) || size || 0;
  await new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    const fail = error => { file.destroy(); fs.rm(dest, { force: true }, () => reject(error)); };
    file.on('error', fail);
    let received = 0;
    const report = chunk => {
      received += chunk.length;
      if (onProgress && total) onProgress(Math.min(1, received / total));
    };
    const reader = response.body?.getReader?.();
    if (reader) {
      const pump = () => {
        reader.read().then(({ done, value }) => {
          if (done) { file.end(resolve); return; }
          const chunk = Buffer.from(value);
          report(chunk);
          if (!file.write(chunk)) file.once('drain', pump);
          else pump();
        }).catch(fail);
      };
      pump();
      return;
    }
    const nodeStream = response.body;
    if (nodeStream && typeof nodeStream.pipe === 'function') {
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          report(chunk);
          callback(null, chunk);
        }
      });
      pipeline(nodeStream, counter, file, error => {
        if (!error) { resolve(); return; }
        fs.rm(dest, { force: true }, () => reject(error));
      });
      return;
    }
    fail(new Error('Download stream was empty.'));
  });
}

function extractZip(zipPath, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/ditto', ['-x', '-k', zipPath, destDir], { stdio: 'ignore' });
    child.on('error', () => reject(new Error('Could not unpack the update.')));
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`Could not unpack the update (${code}).`))));
  });
}

async function prepareUpdate({ currentVersion, workDir, fetchImpl, onStatus, extract = extractZip }) {
  const fetch = resolveFetch(fetchImpl);
  onStatus?.({ state: 'checking', message: 'Checking for updates…' });
  const response = await fetch(FEED_URL, {
    cache: 'no-store',
    headers: { 'User-Agent': 'Focus', Accept: 'text/yaml, text/plain, */*' }
  });
  if (!response.ok) throw new Error(`Update feed failed (${response.status}).`);
  const info = parseLatestMacYml(await response.text());
  if (!info.version || !info.path || !info.sha512) throw new Error('Update feed is missing version information.');
  if (!isNewer(info.version, currentVersion)) {
    return { state: 'current', version: currentVersion, message: `Focus ${currentVersion} is up to date.` };
  }
  const versionDir = path.join(workDir, info.version);
  const unpacked = path.join(versionDir, 'unpacked');
  const zipPath = path.join(versionDir, path.basename(info.path));
  if (fs.existsSync(unpacked) && fs.existsSync(zipPath)) {
    const cachedName = fs.readdirSync(unpacked).find(name => name.endsWith('.app'));
    const cachedHash = cachedName ? await sha512File(zipPath).catch(() => '') : '';
    if (cachedName && cachedHash === info.sha512) {
      return {
        state: 'ready',
        version: info.version,
        sourceApp: path.join(unpacked, cachedName),
        message: `Focus ${info.version} is ready to install.`
      };
    }
  }
  fs.rmSync(versionDir, { recursive: true, force: true });
  fs.mkdirSync(versionDir, { recursive: true });
  onStatus?.({ state: 'downloading', version: info.version, percent: 0, message: `Downloading Focus ${info.version}…` });
  await downloadToFile(assetUrl(info.path), zipPath, {
    fetchImpl: fetch,
    onProgress: ratio => onStatus?.({
      state: 'downloading',
      version: info.version,
      percent: Math.round(ratio * 100),
      message: `Downloading update… ${Math.round(ratio * 100)}%`
    })
  });
  const actual = await sha512File(zipPath);
  if (actual !== info.sha512) {
    fs.rmSync(zipPath, { force: true });
    throw new Error('Downloaded update did not match its checksum.');
  }
  await extract(zipPath, unpacked);
  const appName = fs.readdirSync(unpacked).find(name => name.endsWith('.app'));
  if (!appName) throw new Error('Update archive did not contain an app.');
  return {
    state: 'ready',
    version: info.version,
    sourceApp: path.join(unpacked, appName),
    message: `Focus ${info.version} is ready to install.`
  };
}

module.exports = {
  FEED_URL,
  parseLatestMacYml,
  compareVersions,
  isNewer,
  assetUrl,
  sha512File,
  shellQuote,
  installScript,
  downloadToFile,
  extractZip,
  prepareUpdate
};
