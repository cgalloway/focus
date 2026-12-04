/* Parse the focus:// deep-link scheme used by automation.
 * focus://add?ids=<todoistId>,<todoistId> appends those tasks in order.
 * focus://session copies the current session to the clipboard.
 */
function parseFocusUrl(raw) {
  try {
    const url = new URL(String(raw || ''));
    if (url.protocol !== 'focus:') return null;
    const action = (url.hostname || url.pathname.replace(/^\/+/, '').split('/')[0] || '').toLowerCase();
    if (action === 'session') return { action: 'session' };
    if (action !== 'add') return null;
    const ids = String(url.searchParams.get('ids') || '')
      .split(',')
      .map(id => id.trim())
      .filter(Boolean);
    return { action: 'add', ids };
  } catch {
    return null;
  }
}

function focusUrlFromArgv(argv = []) {
  return argv.map(String).find(arg => /^focus:/i.test(arg)) || null;
}

module.exports = { parseFocusUrl, focusUrlFromArgv };
