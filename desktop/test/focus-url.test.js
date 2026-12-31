const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseFocusUrl, focusUrlFromArgv } = require('../focus-url');

test('parseFocusUrl reads ordered Todoist ids from focus://add', () => {
  assert.deepEqual(parseFocusUrl('focus://add?ids=111,222'), {
    action: 'add',
    ids: ['111', '222'],
    q: [],
    position: {}
  });
  assert.deepEqual(parseFocusUrl('focus://add?ids= 111 , ,222 '), {
    action: 'add',
    ids: ['111', '222'],
    q: [],
    position: {}
  });
  assert.deepEqual(parseFocusUrl('focus://add?ids='), {
    action: 'add',
    ids: [],
    q: [],
    position: {}
  });
});

test('parseFocusUrl accepts position and mutating actions without clipboard side effects', () => {
  assert.deepEqual(parseFocusUrl('focus://add?ids=a,b&at=top'), {
    action: 'add',
    ids: ['a', 'b'],
    q: [],
    position: { at: 'top' }
  });
  assert.deepEqual(parseFocusUrl('focus://move?ids=a,b&before=c'), {
    action: 'move',
    ids: ['a', 'b'],
    position: { before: 'c' }
  });
  assert.deepEqual(parseFocusUrl('focus://move?ids=a&down=2'), {
    action: 'move',
    ids: ['a'],
    position: { down: 2 }
  });
  assert.deepEqual(parseFocusUrl('focus://remove?ids=1,2'), {
    action: 'remove',
    ids: ['1', '2'],
    position: {}
  });
  assert.deepEqual(parseFocusUrl('focus://clear'), { action: 'clear' });
  assert.deepEqual(parseFocusUrl('focus://refresh'), { action: 'refresh' });
  assert.deepEqual(parseFocusUrl('focus://add-local?title=Shower&minutes=15&after=abc'), {
    action: 'add-local',
    title: 'Shower',
    minutes: '15',
    position: { after: 'abc' }
  });
  assert.deepEqual(parseFocusUrl('focus://add?title=Shower&minutes=15&after=abc'), {
    action: 'add',
    ids: [],
    q: [],
    title: 'Shower',
    minutes: '15',
    position: { after: 'abc' }
  });
  assert.deepEqual(parseFocusUrl('focus://set?ids=3,1,2'), {
    action: 'set',
    ids: ['3', '1', '2'],
    position: {}
  });
});

test('parseFocusUrl accepts focus://session', () => {
  assert.deepEqual(parseFocusUrl('focus://session'), { action: 'session' });
});

test('parseFocusUrl rejects unrelated schemes and actions', () => {
  assert.equal(parseFocusUrl('https://example.com/add?ids=1'), null);
  assert.equal(parseFocusUrl('focus://rename?ids=1'), null);
  assert.equal(parseFocusUrl('not a url'), null);
  assert.equal(parseFocusUrl(''), null);
});

test('focusUrlFromArgv finds the deep link among launch arguments', () => {
  assert.equal(focusUrlFromArgv(['Focus', '--', 'focus://add?ids=9']), 'focus://add?ids=9');
  assert.equal(focusUrlFromArgv(['Focus']), null);
});
