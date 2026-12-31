/* Parse the focus:// deep-link scheme used by automation.
 * focus://session copies the current session to the clipboard.
 * focus://add|add-local|move|remove|clear|set|refresh mutate or refresh the session and never touch the clipboard.
 */
function parseIds(value) {
  if (Array.isArray(value)) return value.map(id => String(id).trim()).filter(Boolean);
  return String(value || '').split(',').map(id => id.trim()).filter(Boolean);
}

function parsePosition(params) {
  const position = {};
  if (!params) return position;
  const get = key => (typeof params.get === 'function' ? params.get(key) : params[key]);
  const at = get('at');
  const to = get('to');
  const before = get('before');
  const after = get('after');
  const up = get('up');
  const down = get('down');
  if (at != null && at !== '') position.at = /^\d+$/.test(String(at)) ? Number(at) : String(at);
  if (to != null && to !== '') position.to = /^\d+$/.test(String(to)) ? Number(to) : String(to);
  if (before != null && before !== '') position.before = String(before);
  if (after != null && after !== '') position.after = String(after);
  if (up != null && up !== '') position.up = Number(up);
  if (down != null && down !== '') position.down = Number(down);
  return position;
}

function parseFocusUrl(raw) {
  try {
    const url = new URL(String(raw || ''));
    if (url.protocol !== 'focus:') return null;
    const action = (url.hostname || url.pathname.replace(/^\/+/, '').split('/')[0] || '').toLowerCase();
    if (action === 'session') return { action: 'session' };
    if (action === 'clear') return { action: 'clear' };
    if (action === 'refresh') return { action: 'refresh' };
    if (!['add', 'add-local', 'move', 'remove', 'set'].includes(action)) return null;
    const ids = parseIds(url.searchParams.get('ids'));
    const position = parsePosition(url.searchParams);
    const title = String(url.searchParams.get('title') || '').trim();
    const minutes = url.searchParams.get('minutes');
    if (action === 'add-local') return { action: 'add-local', title, minutes, position };
    if (action === 'add') {
      const q = String(url.searchParams.get('q') || '').split('|').map(part => part.trim()).filter(Boolean);
      const parsed = { action: 'add', ids, q, position };
      if (title) parsed.title = title;
      if (minutes != null && minutes !== '') parsed.minutes = minutes;
      return parsed;
    }
    return { action, ids, position };
  } catch {
    return null;
  }
}

function focusUrlFromArgv(argv = []) {
  return argv.map(String).find(arg => /^focus:/i.test(arg)) || null;
}

module.exports = { parseFocusUrl, focusUrlFromArgv, parseIds, parsePosition };
