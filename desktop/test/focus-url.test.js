const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseFocusUrl, focusUrlFromArgv } = require('../focus-url');

test('parseFocusUrl reads ordered Todoist ids from focus://add', () => {
  assert.deepEqual(parseFocusUrl('focus://add?ids=111,222'), { action: 'add', ids: ['111', '222'] });
  assert.deepEqual(parseFocusUrl('focus://add?ids= 111 , ,222 '), { action: 'add', ids: ['111', '222'] });
  assert.deepEqual(parseFocusUrl('focus://add?ids='), { action: 'add', ids: [] });
});

test('parseFocusUrl accepts focus://session', () => {
  assert.deepEqual(parseFocusUrl('focus://session'), { action: 'session' });
});

test('parseFocusUrl rejects unrelated schemes and actions', () => {
  assert.equal(parseFocusUrl('https://example.com/add?ids=1'), null);
  assert.equal(parseFocusUrl('focus://remove?ids=1'), null);
  assert.equal(parseFocusUrl('not a url'), null);
  assert.equal(parseFocusUrl(''), null);
});

test('focusUrlFromArgv finds the deep link among launch arguments', () => {
  assert.equal(focusUrlFromArgv(['Focus', '--', 'focus://add?ids=9']), 'focus://add?ids=9');
  assert.equal(focusUrlFromArgv(['Focus']), null);
});
