/* Persist Focus completion history under the Electron userData folder. */
const fs = require('fs');
const path = require('path');

function historyPath(userData) {
  return path.join(userData, 'focus-history.json');
}

function commentQueuePath(userData) {
  return path.join(userData, 'focus-comment-queue.json');
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data == null ? fallback : data;
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function loadHistory(userData) {
  const data = readJson(historyPath(userData), { version: 1, records: [] });
  const records = Array.isArray(data.records) ? data.records : [];
  return { version: 1, records, path: historyPath(userData) };
}

function appendHistory(userData, record) {
  const current = loadHistory(userData);
  if (!record || typeof record !== 'object') return current;
  if (record.completedAt && current.records.some(r =>
    r.id === record.id && r.completedAt === record.completedAt)) return current;
  current.records.push(record);
  writeJson(historyPath(userData), { version: 1, records: current.records });
  return current;
}

function loadCommentQueue(userData) {
  const data = readJson(commentQueuePath(userData), []);
  return Array.isArray(data) ? data : [];
}

function saveCommentQueue(userData, queue) {
  writeJson(commentQueuePath(userData), Array.isArray(queue) ? queue : []);
}

function enqueueComment(userData, item) {
  const queue = loadCommentQueue(userData);
  const entry = {
    id: String(item?.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`),
    taskId: String(item?.taskId || ''),
    content: String(item?.content || ''),
    attempts: Number(item?.attempts) || 0,
    createdAt: item?.createdAt || new Date().toISOString()
  };
  if (!entry.taskId || !entry.content) return queue;
  queue.push(entry);
  saveCommentQueue(userData, queue);
  return queue;
}

module.exports = {
  historyPath,
  commentQueuePath,
  loadHistory,
  appendHistory,
  loadCommentQueue,
  saveCommentQueue,
  enqueueComment
};
