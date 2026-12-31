// Browser smoke test: boots index.html in headless Chromium against a mocked
// Todoist and checks the reliability/performance behaviours end to end.
//
// Run: npm run test:browser   (needs `npx playwright install chromium` once)
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ROOT = path.join(__dirname, '..');
const PORT = 8777;
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const TASK = { id: '9001', content: 'Write the report', project_id: 'P1', labels: [], due: null, duration: null, checked: false, is_deleted: false };
const PROJECTS = [{ id: 'P1', name: 'Work', color: 'blue' }];

// `state` is mutable so a test can flip the mock mid-page (e.g. outage → recovery).
async function boot(browser, { localStorage: ls, state = {}, items = [TASK], beforeLoad }) {
  state.syncStatus = state.syncStatus || 200;
  state.items = state.items || items;
  state.requests = [];
  state.syncBodies = [];
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route('https://api.todoist.com/**', async r => {
    const u = r.request().url();
    state.requests.push(u);
    if (state.syncStatus !== 200) return r.fulfill({ status: state.syncStatus, contentType: 'application/json', body: '{}' });
    if (u.endsWith('/api/v1/sync')) {
      const body = r.request().postData() || '';
      state.syncBodies.push(body);
      if (body.includes('"filters"')) return r.fulfill({ json: { filters: [] } });
      if (state.deltaOnlyWhenToken && !body.includes('sync_token=*') && !body.includes('sync_token=%2A')) {
        return r.fulfill({ json: { full_sync: false, sync_token: 'tok-delta', items: [], projects: [], user: { id: 'U1' } } });
      }
      return r.fulfill({ json: { full_sync: true, sync_token: 'tok2', items: state.items, projects: PROJECTS, user: { id: 'U1' } } });
    }
    if (u.includes('/api/v1/projects')) return r.fulfill({ json: { results: PROJECTS, next_cursor: null } });
    if (u.includes('/api/v1/tasks?project_id')) return r.fulfill({ json: { results: [{ id: 'T1', content: 'focus-state' }], next_cursor: null } });
    if (u.endsWith('/api/v1/tasks/T1')) return r.fulfill({ json: { id: 'T1', description: '' } });
    return r.fulfill({ json: {} });
  });
  await page.addInitScript(vals => {
    if (!sessionStorage.getItem('booted')) {
      for (const [k, v] of Object.entries(vals)) localStorage.setItem(k, v);
      sessionStorage.setItem('booted','1');
    }
  }, ls);
  if (beforeLoad) await beforeLoad(page);
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.waitForTimeout(700);
  return { ctx, page, errors, state };
}

const readIdbItemCount = page => page.evaluate(() => new Promise(res => {
  const r = indexedDB.open('focus', 1);
  r.onsuccess = () => {
    try {
      const g = r.result.transaction('kv').objectStore('kv').get('items');
      g.onsuccess = () => res(g.result ? Object.keys(g.result).length : -1);
      g.onerror = () => res(-2);
    } catch (e) { res(-4); }
  };
  r.onerror = () => res(-3);
}));

const base = {
  todoist_api_token: 'test-token',
  focus_session: JSON.stringify({ tasks: [TASK], currentIndex: 0, day: new Date().toISOString().slice(0, 10) }),
  focus_session_at: String(Date.now() - 60000)
};

(async () => {
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    await require("./live-browser")(browser, boot, base, TASK);
    // The same session should fit a phone and desktop, with cumulative local times.
    {
      const items = [{...TASK, duration:{amount:15, unit:'minute'}}, {...TASK,id:'9002',content:'Get dressed'}];
      const {ctx,page} = await boot(browser, {items, localStorage:{...base,
        focus_session: JSON.stringify({...JSON.parse(base.focus_session), tasks:items})}});
      await page.evaluate(() => {
        const anchor = new Date().setHours(11,42,0,0);
        Date.now = () => anchor;
        refreshWorkspace();
      });
      await page.waitForFunction(() => document.querySelector('#queueFinish').textContent.includes('12:07'));
      const ends = () => page.locator('.queue-end').allTextContents();
      assert.match((await ends())[0], /11:57/);
      assert.match((await ends())[1], /12:07/);
      for (const width of [390,320,1280]) {
        await page.setViewportSize({width,height:850});
        assert.ok(await page.locator('.queue-actions').evaluateAll(rows =>
          rows.length === 2 && rows.every(row => row.scrollWidth <= row.clientWidth &&
          row.querySelector('.queue-end').getBoundingClientRect().left >= row.querySelector('.queue-duration').getBoundingClientRect().right)));
      }
      await page.evaluate(() => selectTaskDuration(5));
      await page.waitForFunction(() => document.querySelector('#queueFinish').textContent.includes('11:57'));
      await page.click('[data-move-task="9001"][data-direction="down"]');
      await page.waitForFunction(() => document.querySelector('.queue-row').dataset.queueId === '9002');
      assert.match((await ends())[0], /11:57/);
      assert.match((await ends())[1], /11:47/);
      await ctx.close();
    }

    // Focus-only rows survive a full Todoist refresh and browser restart.
    {
      const {ctx,page,state,errors} = await boot(browser,{localStorage:base});
      await page.setViewportSize({width:390,height:844});
      await page.fill('#quickTitle','   ');
      await page.click('#quickTask button');
      assert.equal(await page.evaluate(()=>tasks.length),1);
      const title = 'Take the trash out <today> & recycle';
      await page.fill('#quickTitle',title);
      await page.fill('#quickMinutes','15');
      await page.press('#quickTitle','Enter');
      await page.click('[data-queue-id^="focus:"] .queue-select');
      const localId = await page.evaluate(() => tasks.find(task => task.focusOnly).id);
      assert.equal(await page.evaluate(id => taskGoals[id]?.minutes, localId), 15);
      assert.equal(await page.evaluate(() => window.focusSessionSnapshot().tasks.find(task => task.id.startsWith('focus:')).minutes), 15);
      await page.evaluate(()=>refreshTaskData({force:true,full:true}));
      await page.reload();
      await page.waitForSelector('.focus-only-title');
      assert.equal(await page.textContent('.focus-only-title'),title);
      assert.equal(await page.locator('#taskLink').count(),0);
      assert.deepEqual(await page.evaluate(()=>collectLocalState().session.taskIds),['9001']);
      const restoredId = await page.evaluate(() => tasks.find(task => task.focusOnly).id);
      assert.equal(restoredId, localId);
      assert.equal(await page.evaluate(id => taskGoals[id]?.minutes, restoredId), 15);
      const moved = await page.evaluate(id => window.focusMoveTasks([id], { to: 'top' }), restoredId);
      assert.deepEqual(moved.tasks.map(task => task.id), [restoredId, '9001']);
      const set = await page.evaluate(id => window.focusSetSession(['9001', id]), restoredId);
      assert.deepEqual(set.tasks.map(task => task.id), ['9001', restoredId]);
      await page.click(`[data-queue-id="${restoredId}"] .queue-select`);
      await page.evaluate(()=>{startTimer(true);pauseTimer();});
      await page.click('#completeBtn');
      assert.deepEqual(await page.evaluate(()=>tasks.map(t=>t.id)),['9001']);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.focus_history_v1).records[0].content),title);
      const created = await page.evaluate(() => window.focusAddLocalTask({ title: 'Shower', minutes: 15, position: { after: '9001' } }));
      assert.ok(String(created.id).startsWith('focus:'));
      assert.equal(created.tasks.at(-1).content, 'Shower');
      assert.equal(created.tasks.at(-1).minutes, 15);
      const removed = await page.evaluate(id => window.focusRemoveTasksByIds([id]), created.id);
      assert.deepEqual(removed.removed, [created.id]);
      assert.deepEqual(removed.tasks.map(task => task.id), ['9001']);
      assert.ok(!state.syncBodies.some(body=>new URLSearchParams(body).has('commands')));
      assert.ok(!state.requests.some(url=>url.includes('/comments') || url.includes('focus%3A')));
      assert.deepEqual(errors,[]);
      await ctx.close();
    }
    // Tomorrow uses the local calendar date, including for timed tasks.
    {
      const day = new Date();
      day.setHours(22, 30, 0, 0);
      const key = () => [day.getFullYear(), String(day.getMonth()+1).padStart(2,'0'), String(day.getDate()).padStart(2,'0')].join('-');
      const today = key();
      day.setDate(day.getDate() + 1);
      const tomorrow = key(), timed = day.toISOString();
      day.setDate(day.getDate() + 1);
      const items = [TASK, ...[today, tomorrow, timed, key()].map((date,i) =>
        ({...TASK,id:'due'+i,content:'Plan '+i,due:{date}}))];
      const {ctx,page,errors} = await boot(browser,{localStorage:base,items});
      await page.click('#queueAdd');
      await page.selectOption('#pickerScope','tomorrow');
      const ids = () => page.locator('#pickerResults [data-picker-task]').evaluateAll(rows => rows.map(r=>r.dataset.pickerTask).sort());
      assert.deepEqual(await ids(), ['due1','due2']);
      await page.fill('#pickerSearch','Plan');
      assert.deepEqual(await ids(), ['due1','due2']);
      await page.fill('#pickerSearch','Plan 2');
      assert.deepEqual(await ids(), ['due2']);
      await page.click('#pickerResults [data-add-task="due2"]');
      await page.waitForSelector('#pickerResults [data-remove-task="due2"]');
      assert.deepEqual(await page.evaluate(()=>tasks.map(t=>[t.id,t.due?.date || null])), [['9001',null],['due2',timed]]);
      await page.click('#pickerResults [data-remove-task="due2"]');
      await page.waitForSelector('#pickerResults [data-add-task="due2"]');
      await page.fill('#pickerSearch','');
      await page.selectOption('#pickerScope','due-today');
      assert.deepEqual(await ids(), ['due0']);
      assert.deepEqual(errors,[]);
      await ctx.close();
    }
    // Refresh cached titles on launch, skip empty deltas, and page broad searches.
    {
      const items = [{ ...TASK, content: 'Updated report' },
        ...Array.from({ length: 105 }, (_, i) => ({ ...TASK, id: 'p' + i, content: 'Example ' + i }))];
      const { ctx, page, state } = await boot(browser, { localStorage: base, items, state: { deltaOnlyWhenToken: true } });
      assert.strictEqual(await page.textContent('#taskLink'), 'Updated report');
      assert.strictEqual(await page.evaluate(async () => {
        const link = document.getElementById('taskLink');
        await refreshTaskData();
        return link === document.getElementById('taskLink');
      }), true);
      await page.click('#queueAdd');
      await page.waitForFunction(() => !document.getElementById('pickerRefresh')?.disabled);
      const calls = state.syncBodies.length;
      await page.fill('#pickerSearch', 'Example');
      const rows = page.locator('#pickerResults [data-picker-task]');
      assert.strictEqual(await rows.count(), 50);
      await page.click('#pickerMore');
      await page.click('#pickerMore');
      assert.strictEqual(await rows.count(), 105);
      await page.fill('#pickerSearch', 'Example 104');
      assert.strictEqual(await rows.count(), 1);
      assert.strictEqual(state.syncBodies.length, calls);
      await page.click('#pickerDone');
      await page.evaluate(async () => { startTimer(true); timerSeconds -= 10; await pauseForIdle('sleep'); });
      assert.strictEqual(await page.textContent('#sessionStatus'), 'Paused · idle');
      await ctx.close();
    }

    // A. Timer was running when the app died, 100s left → resumes RUNNING at ~1:40.
    {
      const { ctx, page, errors } = await boot(browser, { localStorage: {
        ...base,
        focus_timer_v1: JSON.stringify({ endTime: Date.now() + 100000, initial: 1500, onBreak: false, taskId: '9001', elapsedStamp: Date.now() - 1400000 })
      } });
      const cls = await page.getAttribute('#timerDisplay', 'class');
      const txt = await page.textContent('#timerDisplay');
      assert.ok(cls.includes('running'), 'timer resumed running, classes: ' + cls);
      assert.match(txt.replace(/\s+/g, ''), /^1:(39|40)$/, 'resumed at true remaining time, got ' + txt);
      const elapsed = await page.evaluate(() => JSON.parse(localStorage.getItem('focus_elapsed_v1') || '{}'));
      assert.ok(elapsed['9001'] > 1390 && elapsed['9001'] < 1410, 'time on task credited for the closed stretch: ' + elapsed['9001']);
      const chk = await page.evaluate(() => JSON.parse(localStorage.getItem('focus_timer_v1')));
      assert.ok(chk && chk.endTime > Date.now(), 'checkpoint re-armed for the resumed run');
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

    // B. Timer ran out while the app was closed → banked, fresh countdown armed, toast.
    {
      const { ctx, page, errors } = await boot(browser, { localStorage: {
        ...base,
        focus_timer_v1: JSON.stringify({ endTime: Date.now() - 5000, initial: 600, onBreak: false, taskId: '9001', elapsedStamp: Date.now() - 605000 })
      } });
      const cls = await page.getAttribute('#timerDisplay', 'class');
      assert.ok(!cls.includes('running') && !cls.includes('paused'), 'not running, not mid-countdown: ' + cls);
      const txt = (await page.textContent('#timerDisplay')).replace(/\s+/g, '');
      assert.strictEqual(txt, '10:00', 'fresh countdown armed for the task, got ' + txt);
      const toast = await page.textContent('#toastPill');
      assert.match(toast, /finished while you were away/);
      const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('focus_stats_v1')));
      assert.strictEqual(Object.values(stats)[0].focusSeconds, 600, 'the full countdown was banked');
      assert.strictEqual(await page.evaluate(() => localStorage.getItem('focus_timer_v1')), null, 'checkpoint consumed');
      const elapsed = await page.evaluate(() => JSON.parse(localStorage.getItem('focus_elapsed_v1') || '{}'));
      assert.ok(elapsed['9001'] > 595 && elapsed['9001'] <= 600, 'elapsed credited only up to the end time: ' + elapsed['9001']);
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

    // C. Checkpoint for a DIFFERENT task than the one now in focus → ignored.
    {
      const { ctx, page } = await boot(browser, { localStorage: {
        ...base,
        focus_timer_v1: JSON.stringify({ endTime: Date.now() + 100000, initial: 1500, onBreak: false, taskId: 'someone-else', elapsedStamp: Date.now() })
      } });
      const cls = await page.getAttribute('#timerDisplay', 'class');
      assert.ok(!cls.includes('running'), 'stale checkpoint not applied');
      await ctx.close();
    }

    // D. Plain boot: no errors, empty status line, shared in-flight sync,
    //    projects arrive via the items sync (no REST projects request).
    {
      // The cross-device engine lists projects once on a brand-new device to
      // find its store; pre-seed its cached ids so that lookup is out of the
      // picture and any projects request here would be the removed REST path.
      const { ctx, page, errors, state } = await boot(browser, { localStorage: {
        ...base, focus_sync_ids_v1: JSON.stringify({ projectId: 'P9', taskId: 'T1' })
      } });
      assert.deepStrictEqual(errors, [], 'no page errors on plain boot');
      assert.strictEqual((await page.textContent('#syncStatus')).trim(), '');
      const shared = await page.evaluate(() => { const a = syncNow({ force: true }), b = syncNow(); return a === b; });
      assert.strictEqual(shared, true, 'a mid-flight syncNow shares the running promise');
      const proj = await page.evaluate(() => projects['P1'] && projects['P1'].name);
      assert.strictEqual(proj, 'Work', 'projects populated from the sync response');
      assert.ok(await page.$('#filterSelect option[value="P1"]'), 'project picker lists the synced project');
      assert.strictEqual(state.requests.filter(u => u.includes('/api/v1/projects')).length, 0,
        'no separate projects request at launch; saw: ' + JSON.stringify(state.requests));
      const syncCalls = state.requests.filter(u => u.endsWith('/api/v1/sync')).length;
      assert.ok(syncCalls <= 3, 'launch coalesces into few sync calls, saw ' + JSON.stringify(state.requests));
      await ctx.close();
    }

    // E. Todoist down (500s): failures back off exponentially and the status line speaks up.
    {
      const { ctx, page } = await boot(browser, { localStorage: base, state: { syncStatus: 500 } });
      const r = await page.evaluate(async () => {
        const a = await syncNow({ force: true });
        const skipped = await syncNow();          // inside backoff → false, no request
        const f = _syncFailures, until = _syncBackoffUntil - Date.now();
        renderSyncStatus();
        return { a, skipped, f, until, status: document.getElementById('syncStatus').textContent };
      });
      assert.strictEqual(r.a, false);
      assert.strictEqual(r.skipped, false);
      assert.ok(r.f >= 2, 'failures counted: ' + r.f);
      assert.ok(r.until > 20000, 'backoff grew past the first step: ' + r.until);
      assert.match(r.status, /Can't reach Todoist — retrying in \d+s/);
      await ctx.close();
    }

    // F. Revoked token (401): auth error surfaced, not retried as a full sync storm.
    {
      const { ctx, page } = await boot(browser, { localStorage: base, state: { syncStatus: 401 } });
      const r = await page.evaluate(async () => {
        await syncNow({ force: true });
        renderSyncStatus();
        return { auth: _authError, status: document.getElementById('syncStatus').textContent, warn: document.getElementById('syncStatus').classList.contains('warn') };
      });
      assert.strictEqual(r.auth, true);
      assert.match(r.status, /rejected your API token/);
      assert.strictEqual(r.warn, true);
      await ctx.close();
    }

    // G. Item store: legacy localStorage copy is read offline, then migrated to
    //    IndexedDB on the first successful sync.
    {
      const TASK2 = { ...TASK, id: '9002', content: 'Second task' };
      const { ctx, page, state } = await boot(browser, {
        localStorage: { ...base, todoist_items_v1: JSON.stringify({ 9001: TASK, 9002: TASK2 }), todoist_sync_token_v1: 'legacy' },
        state: { syncStatus: 500 }
      });
      assert.strictEqual(await page.evaluate(() => allTasks.length), 2, 'legacy store readable while offline');
      state.syncStatus = 200;
      await page.evaluate(() => syncNow({ force: true }));
      await page.waitForTimeout(400);
      assert.strictEqual(await readIdbItemCount(page), 1, 'items now live in IndexedDB');
      assert.strictEqual(await page.evaluate(() => localStorage.getItem('todoist_items_v1')), null, 'legacy copy removed');
      assert.strictEqual(await page.evaluate(() => localStorage.getItem('todoist_sync_token_v1')), 'tok2', 'token written after items');
      await ctx.close();
      // Relaunch reads it back from IndexedDB with no network.
      const second = await boot(browser, { localStorage: base, state: { syncStatus: 500 } });
      // (fresh context = fresh IndexedDB, so seed it via one good sync first)
      second.state.syncStatus = 200;
      await second.page.evaluate(() => syncNow({ force: true }));
      await second.page.waitForTimeout(300);
      second.state.syncStatus = 500;
      await second.page.reload();
      await second.page.waitForTimeout(500);
      assert.strictEqual(await second.page.evaluate(() => allTasks.length), 1, 'store restored from IndexedDB on relaunch');
      // G2. Stale IndexedDB snapshot (without a matching token, e.g. after a
      //     localStorage-only build advanced the sync token) must NOT be paired
      //     with the newer delta token — relaunch must force a full sync (*).
      await second.page.evaluate(() => new Promise((res, rej) => {
        const r = indexedDB.open('focus', 1);
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readwrite');
          const store = tx.objectStore('kv');
          store.put({ stale1: { id: 'stale1', content: 'Old ghost task', due: { date: '2026-09-01' }, checked: false, is_deleted: false } }, 'items');
          store.delete('items_sync_token');
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
        r.onerror = () => rej(r.error);
      }));
      await second.page.evaluate(() => localStorage.setItem('todoist_sync_token_v1', 'newer-dec-token'));
      second.state.syncBodies = [];
      second.state.deltaOnlyWhenToken = true;
      second.state.syncStatus = 200;
      await second.page.reload();
      await second.page.waitForTimeout(500);
      assert.ok(second.state.syncBodies.some(b => b.includes('sync_token=*') || b.includes('sync_token=%2A')),
        'stale IDB snapshot triggered a full sync; saw: ' + JSON.stringify(second.state.syncBodies));
      const liveIds = await second.page.evaluate(() => allTasks.map(t => String(t.id)));
      assert.deepStrictEqual(liveIds, ['9001'], 'stale ghost task replaced by live Todoist items: ' + JSON.stringify(liveIds));
      // Explicit full refresh must also send sync_token=* even when a valid token exists.
      second.state.syncBodies = [];
      await second.page.evaluate(() => syncNow({ force: true, full: true }));
      assert.ok(second.state.syncBodies.some(b => b.includes('sync_token=*') || b.includes('sync_token=%2A')),
        'explicit full refresh sent sync_token=*');
      await second.ctx.close();
    }

    // H. Search caps its rendering and still adds via the delegated click.
    // The workspace UI hides #reorderBtn visually; the Manage Tasks overlay
    // engine is still what backs search, so open it programmatically.
    {
      const many = [TASK];
      for (let i = 0; i < 299; i++) many.push({ ...TASK, id: String(10000 + i), content: `Task ${i} alpha` });
      const { ctx, page } = await boot(browser, { localStorage: base, items: many });
      await page.evaluate(() => document.getElementById('reorderBtn').click());
      await page.fill('#taskSearchInput', 'alpha');
      await page.waitForTimeout(500);
      const rows = await page.$$('.search-result-item');
      assert.strictEqual(rows.length, 150, 'results capped, got ' + rows.length);
      assert.match(await page.textContent('#searchResults'), /Showing 150 of 299/);
      await page.click('.search-result-item:not(.in-session)');
      assert.strictEqual(await page.evaluate(() => tasks.length), 2, 'delegated click added the task');
      await ctx.close();
    }

    // I. Closing Manage Tasks lands on the first task — unless a timer is running.
    {
      const T2 = { ...TASK, id: '9002', content: 'Second' }, T3 = { ...TASK, id: '9003', content: 'Third' };
      const { ctx, page } = await boot(browser, {
        localStorage: { ...base, focus_session: JSON.stringify({ tasks: [TASK, T2, T3], currentIndex: 2, day: new Date().toISOString().slice(0, 10) }) },
        items: [TASK, T2, T3]
      });
      assert.strictEqual(await page.evaluate(() => currentIndex), 2, 'starts focused on the third task');
      await page.evaluate(() => document.getElementById('reorderBtn').click());
      await page.click('#closeTaskOrder');
      await page.waitForTimeout(100);
      assert.strictEqual(await page.evaluate(() => currentIndex), 0, 'idle timer: closing the list jumps to the first task');
      assert.match(await page.textContent('#taskCounter'), /^1 of 3/);
      // Now focus the third task again, start its timer, and repeat: focus must stay.
      await page.evaluate(() => switchFocusedTask(2));
      await page.click('#timerStartBtn');
      assert.strictEqual(await page.evaluate(() => timerRunning), true);
      await page.evaluate(() => document.getElementById('reorderBtn').click());
      await page.click('#closeTaskOrder');
      await page.waitForTimeout(100);
      assert.strictEqual(await page.evaluate(() => currentIndex), 2, 'running timer: closing the list keeps the current task');
      assert.strictEqual(await page.evaluate(() => timerRunning), true, 'and the timer is still running');
      await ctx.close();
    }

    // J. The Todoist picker is an in-window dialog whose controls stay in the
    // accessibility tree, and session rows keep stable accessible names.
    {
      const extra = { id: 'cs1', content: 'Jaden Pugh · CS1', project_id: 'P1', labels: [], due: { date: new Date().toISOString().slice(0, 10) }, checked: false, is_deleted: false };
      const { ctx, page, errors } = await boot(browser, { localStorage: base, items: [TASK, extra] });
      const labels = await page.evaluate(() => {
        const row = document.querySelector('[data-queue-id="9001"]');
        return {
          reorder: row.querySelector('[data-drag-task]').getAttribute('aria-label'),
          up: row.querySelector('[data-direction="up"]').getAttribute('aria-label'),
          down: row.querySelector('[data-direction="down"]').getAttribute('aria-label'),
          remove: row.querySelector('.queue-remove').getAttribute('aria-label'),
          duration: row.querySelector('[data-edit-duration]').getAttribute('aria-label'),
          addName: document.getElementById('queueAdd').getAttribute('aria-label')
        };
      });
      assert.strictEqual(labels.addName, 'Add Todoist tasks');
      assert.strictEqual(labels.reorder, 'Reorder Write the report; use up and down arrow keys');
      assert.strictEqual(labels.up, 'Move Write the report up');
      assert.strictEqual(labels.down, 'Move Write the report down');
      assert.strictEqual(labels.remove, 'Remove Write the report from session');
      assert.strictEqual(labels.duration, 'Set duration for Write the report');
      await page.evaluate(task => { itemsById[task.id] = task; allTasks = Object.values(itemsById); }, extra);
      await page.click('#queueAdd');
      await page.waitForSelector('#pickerSearch');
      const dialogInfo = await page.evaluate(() => {
        const dialog = document.getElementById('workspaceDialog');
        return {
          tag: dialog.tagName,
          role: dialog.getAttribute('role'),
          modal: dialog.getAttribute('aria-modal'),
          label: dialog.getAttribute('aria-label'),
          hidden: dialog.getAttribute('aria-hidden'),
          inert: dialog.inert,
          containerInert: document.querySelector('.container').inert,
          open: dialog.hasAttribute('open'),
          topLayer: dialog.matches(':modal'),
          parent: dialog.parentElement === document.body,
          search: document.getElementById('pickerSearch').getAttribute('aria-label'),
          done: document.getElementById('pickerDone').getAttribute('aria-label'),
          searchTag: document.getElementById('pickerSearch').tagName,
          doneTag: document.getElementById('pickerDone').tagName
        };
      });
      assert.strictEqual(dialogInfo.tag, 'DIV');
      assert.strictEqual(dialogInfo.role, 'dialog');
      assert.strictEqual(dialogInfo.modal, 'true');
      assert.strictEqual(dialogInfo.label, 'Add Todoist tasks');
      assert.strictEqual(dialogInfo.hidden, null);
      assert.strictEqual(dialogInfo.inert, false);
      assert.strictEqual(dialogInfo.containerInert, true);
      assert.strictEqual(dialogInfo.open, true);
      assert.strictEqual(dialogInfo.topLayer, false);
      assert.strictEqual(dialogInfo.parent, true);
      assert.strictEqual(dialogInfo.search, 'Search Todoist tasks');
      assert.strictEqual(dialogInfo.searchTag, 'INPUT');
      assert.strictEqual(dialogInfo.done, 'Done');
      assert.strictEqual(dialogInfo.doneTag, 'BUTTON');
      await page.fill('#pickerSearch', 'CS1');
      const addButton = page.locator('#pickerResults button[aria-label="Add to session: Jaden Pugh · CS1"]');
      await addButton.waitFor();
      const tree = await page.locator('#workspaceDialog').ariaSnapshot();
      assert.match(tree, /Search Todoist tasks/);
      assert.match(tree, /Add to session: Jaden Pugh · CS1/);
      assert.match(tree, /Done/);
      await addButton.focus();
      await page.keyboard.press('Enter');
      await page.waitForSelector('#pickerResults button[aria-label="Remove from session: Jaden Pugh · CS1"]');
      assert.strictEqual(await page.evaluate(() => tasks.some(task => String(task.id) === 'cs1')), true);
      const snapshot = await page.evaluate(() => window.focusSessionSnapshot());
      assert.deepStrictEqual(snapshot.tasks.map(task => task.id), ['9001', 'cs1']);
      assert.strictEqual(snapshot.tasks[1].content, 'Jaden Pugh · CS1');
      assert.ok('minutes' in snapshot.tasks[0]);
      assert.ok('totalMinutes' in snapshot);
      const byIds = await page.evaluate(() => window.focusAddTasksByIds(['9001', 'cs1', 'missing']));
      assert.deepStrictEqual(byIds.added, []);
      assert.deepStrictEqual(byIds.skipped.map(item => [item.id, item.reason]), [
        ['9001', 'already present'],
        ['cs1', 'already present'],
        ['missing', 'not found']
      ]);
      const byName = await page.evaluate(() => window.focusAddTasksByQuery(['Jaden', 'missing name']));
      assert.deepStrictEqual(byName.added, []);
      assert.deepStrictEqual(byName.notFound, ['missing name']);
      assert.deepStrictEqual(byName.tasks.map(task => task.id), ['9001', 'cs1']);
      const moved = await page.evaluate(() => window.focusMoveTasks(['cs1'], { to: 'top' }));
      assert.deepStrictEqual(moved.moved, ['cs1']);
      assert.deepStrictEqual(moved.tasks.map(task => task.id), ['cs1', '9001']);
      const set = await page.evaluate(() => window.focusSetSession(['9001']));
      assert.deepStrictEqual(set.added, ['9001']);
      assert.deepStrictEqual(set.tasks.map(task => task.id), ['9001']);
      await page.click('#pickerDone');
      await page.waitForFunction(() => !document.getElementById('workspaceDialog').hasAttribute('open'));
      assert.strictEqual(await page.evaluate(() => document.querySelector('.container').inert), false);
      await page.click('#planOpen');
      await page.waitForSelector('#blockBudget');
      assert.strictEqual(await page.evaluate(() => document.getElementById('workspaceDialog').getAttribute('aria-labelledby')), 'workspaceDialogTitle');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.getElementById('workspaceDialog').hasAttribute('open'));
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

    // A Todoist task created after launch can join the session on the first
    // /add, without relaunching Focus or touching the running timer.
    {
      const created = {
        id: '9002', content: 'Created midstream', project_id: 'P1', labels: [],
        due: null, duration: { unit: 'minute', amount: 12 }, checked: false, is_deleted: false
      };
      const { ctx, page, errors, state } = await boot(browser, { localStorage: base, items: [TASK] });
      await page.click('#timerStartBtn');
      assert.strictEqual(await page.evaluate(() => timerRunning), true);
      const before = await page.evaluate(() => ({
        running: timerRunning,
        seconds: timerSeconds,
        current: String(tasks[currentIndex].id),
        order: tasks.map(task => String(task.id)),
        cached: !!itemsById['9002']
      }));
      assert.strictEqual(before.cached, false, 'new Todoist id is absent from the launch cache');
      state.items = [TASK, created];
      const added = await page.evaluate(() => window.focusAddTasksByIds(['9002']));
      assert.deepStrictEqual(added.added, ['9002']);
      assert.deepStrictEqual(added.skipped, []);
      assert.deepStrictEqual(added.tasks.map(task => task.id), ['9001', '9002']);
      const after = await page.evaluate(() => ({
        running: timerRunning,
        seconds: timerSeconds,
        current: String(tasks[currentIndex].id),
        order: tasks.map(task => String(task.id))
      }));
      assert.strictEqual(after.running, true, 'adding a task leaves the timer running');
      assert.strictEqual(after.current, before.current, 'current task is unchanged');
      assert.deepStrictEqual(after.order, ['9001', '9002']);
      assert.ok(after.seconds <= before.seconds && after.seconds >= before.seconds - 3, 'countdown keeps the same remaining time');
      await page.click('#queueAdd');
      await page.waitForSelector('#pickerSearch');
      await page.selectOption('#pickerScope', 'all');
      await page.waitForSelector('#pickerResults button[aria-label="Remove from session: Created midstream"]');
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

    // Session progress line under the compact task name. Counts tasks after the
    // current one, sums the timer lengths (current timer + later tasks), and follows navigation,
    // focus://add, skip, and the empty queue.
    {
      const row = (id, content, minutes) => ({
        id, content, project_id: 'P1', labels: [], due: null,
        duration: minutes == null ? null : { unit: 'minute', amount: minutes },
        checked: false, is_deleted: false
      });
      const queued = [
        row('a', 'Whitney Pele · CS2', 8),
        row('b', 'Second', 15),
        row('c', 'Third', 20),
        row('d', 'Fourth', 37),
        row('e', 'No duration', null)
      ];
      const extra = row('extra', 'Added later', 5);
      const { ctx, page, errors } = await boot(browser, {
        items: [...queued, extra],
        localStorage: {
          ...base,
          focus_session: JSON.stringify({ tasks: queued, currentIndex: 0, day: new Date().toISOString().slice(0, 10) }),
          focus_session_at: String(Date.now())
        }
      });
      await page.setViewportSize({ width: 960, height: 80 });
      await page.evaluate(() => { if (!document.body.classList.contains('compact-mode')) toggleCompactMode(); });
      const expectedDone = () => page.evaluate(() => {
        const progress = FocusWorkspaceCore.sessionProgress(tasks, currentIndex, {
          goals: taskGoals,
          currentSeconds: inOvertime ? 0 : isOnBreak ? undefined : timerSeconds
        });
        const now = Date.now();
        return progress ? FocusWorkspaceCore.formatSessionDone(now + progress.remainingSeconds * 1000, now) : '';
      });
      await page.waitForFunction(() => {
        const meta = document.getElementById('compactSessionMeta');
        return meta && !meta.hidden && /^Task 1 of 5 · 4 left · Done ~/.test(meta.textContent);
      });
      const readLine = () => page.evaluate(() => {
        const meta = document.getElementById('compactSessionMeta');
        const status = document.querySelector('.compact-status');
        const taskRect = compactTask.getBoundingClientRect();
        const metaRect = meta.getBoundingClientRect();
        const barRect = document.querySelector('.compact-bar').getBoundingClientRect();
        const complete = document.getElementById('compactComplete').getBoundingClientRect();
        const strong = meta.querySelector('strong');
        const eta = meta.querySelector('.compact-session-eta');
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
        return {
          text: meta.hidden ? '' : meta.textContent,
          hidden: meta.hidden,
          title: compactTask.textContent,
          tooltip: meta.title,
          strong: strong ? strong.textContent : '',
          weight: strong ? getComputedStyle(strong).fontWeight : '',
          eta: eta ? eta.textContent : '',
          etaWeight: eta ? getComputedStyle(eta).fontWeight : '',
          etaColor: eta ? getComputedStyle(eta).color : '',
          accent,
          metaColor: getComputedStyle(meta).color,
          statusColor: getComputedStyle(status).color,
          metaSize: getComputedStyle(meta).fontSize,
          statusSize: getComputedStyle(status).fontSize,
          below: meta.hidden || metaRect.top >= taskRect.bottom - 2,
          aligned: meta.hidden || Math.abs(metaRect.left - taskRect.left) < 3,
          withinTitle: meta.hidden || metaRect.right <= taskRect.right + 2,
          insideBar: meta.hidden || (metaRect.top >= barRect.top - 1 && metaRect.bottom <= barRect.bottom + 1),
          taskAfterControls: taskRect.left >= complete.right - 1,
          taskNotTruncated: compactTask.scrollWidth <= compactTask.clientWidth + 1,
          metaNotTruncated: meta.hidden || meta.scrollWidth <= meta.clientWidth + 1,
          etaVisible: meta.hidden || !eta || (eta.getBoundingClientRect().right <= metaRect.right + 1 && eta.getBoundingClientRect().width > 0),
          buttons: ['compactPlayPause', 'compactPrev', 'compactNext', 'compactSkip', 'compactComplete'].map(id => {
            const rect = document.getElementById(id).getBoundingClientRect();
            return { id, width: rect.width, height: rect.height };
          }),
          timerOnly: getComputedStyle(document.querySelector('.compact-task-group')).display
        };
      });
      const assertSessionLine = async (position, left, remaining) => {
        const line = await readLine();
        const done = await expectedDone();
        assert.strictEqual(line.text, `${position} · ${left} · ${done}`);
        assert.strictEqual(line.tooltip, `${position} · ${left} · ${remaining}`);
        assert.strictEqual(line.eta, done);
        assert.match(done, /^Done ~(?:[A-Z][a-z]{2} )?\d{1,2}:\d{2} [AP]M$/);
        return line;
      };
      const opened = await assertSessionLine('Task 1 of 5', '4 left', '~1h 30m');
      assert.strictEqual(opened.strong, '4 left');
      assert.strictEqual(opened.title, 'Whitney Pele · CS2');
      assert.ok(Number(opened.weight) >= 600, 'remaining count is bolder, got ' + opened.weight);
      assert.ok(Number(opened.etaWeight) >= 600, 'finish clock is bolder, got ' + opened.etaWeight);
      assert.notStrictEqual(opened.etaColor, opened.metaColor, 'finish clock uses the accent color');
      assert.strictEqual(opened.metaColor, opened.statusColor);
      assert.strictEqual(opened.metaSize, opened.statusSize);
      assert.strictEqual(opened.metaSize, '10px');
      assert.strictEqual(await page.evaluate(() => getComputedStyle(compactTask).fontSize), '16px');
      assert.strictEqual(opened.below, true, 'session line should sit under the task name');
      assert.strictEqual(opened.aligned, true, 'session line should align with the task name');
      assert.strictEqual(opened.withinTitle, true, 'session line should stay in the title column');
      assert.strictEqual(opened.insideBar, true, 'session line should stay inside the pill');
      assert.strictEqual(opened.taskAfterControls, true, 'title should stay to the right of the controls');
      assert.strictEqual(opened.taskNotTruncated, true, 'task name should not be truncated');
      assert.strictEqual(opened.metaNotTruncated, true, 'session line should not be truncated');
      assert.strictEqual(opened.etaVisible, true, 'finish clock should stay fully visible');
      for (const button of opened.buttons) {
        assert.ok(button.width >= 32 && button.height >= 32, button.id + ' keeps its hit target');
      }
      await page.evaluate(() => document.body.classList.add('compact-timer-only'));
      assert.strictEqual(await page.evaluate(() => getComputedStyle(document.querySelector('.compact-task-group')).display), 'none');
      await page.evaluate(() => document.body.classList.remove('compact-timer-only'));
      await assertSessionLine('Task 1 of 5', '4 left', '~1h 30m');

      // The current task counts by what is left on its timer, live.
      await page.evaluate(() => { timerSeconds = 61; updateCompactBar(); });
      await assertSessionLine('Task 1 of 5', '4 left', '~1h 24m');
      await page.evaluate(() => { timerSeconds = initialTimerSeconds; updateCompactBar(); });

      // Paused: the same remaining time finishes later as the clock moves on.
      const pausedShift = await page.evaluate(() => {
        const realNow = Date.now;
        const start = realNow();
        Date.now = () => start;
        updateCompactBar();
        const before = document.querySelector('.compact-session-eta').textContent;
        Date.now = () => start + 2 * 60 * 1000;
        updateCompactBar();
        const after = document.querySelector('.compact-session-eta').textContent;
        Date.now = realNow;
        updateCompactBar();
        return { before, after };
      });
      assert.notStrictEqual(pausedShift.after, pausedShift.before, 'paused finish clock should drift later');

      await page.click('#compactNext');
      await assertSessionLine('Task 2 of 5', '3 left', '~1h 22m');
      await page.click('#compactPrev');
      await assertSessionLine('Task 1 of 5', '4 left', '~1h 30m');
      await page.click('#compactPrev');
      const wrapped = await assertSessionLine('Task 5 of 5', '0 left', '~10m');
      assert.strictEqual(wrapped.strong, '0 left');
      assert.strictEqual(wrapped.title, 'No duration');
      await page.click('#compactNext');

      await page.evaluate(() => window.focusHandleDeepLink({ action: 'add', ids: ['extra'] }));
      assert.deepStrictEqual(await page.evaluate(() => tasks.map(task => String(task.id))), ['a', 'b', 'c', 'd', 'e', 'extra']);
      const afterAdd = await assertSessionLine('Task 1 of 6', '5 left', '~1h 35m');
      assert.strictEqual(afterAdd.title, 'Whitney Pele · CS2');
      // A Focus duration replaces the ten-minute fallback, as on the timer.
      await page.evaluate(() => {
        taskGoals.e = { minutes: 25, enabled: true, ts: Date.now() };
        updateCompactBar();
      });
      await assertSessionLine('Task 1 of 6', '5 left', '~1h 50m');

      await page.click('#compactSkip');
      await assertSessionLine('Task 1 of 5', '4 left', '~1h 42m');
      await page.evaluate(() => { while (tasks.length > 1) compactSkip.click(); });
      const single = await readLine();
      assert.strictEqual(single.hidden, true);
      assert.strictEqual(single.text, '');
      assert.strictEqual(await page.evaluate(() => compactPrev.disabled && compactNext.disabled), true);
      await page.click('#compactSkip');
      const empty = await readLine();
      assert.strictEqual(empty.hidden, true);
      assert.strictEqual(empty.title, 'Add Todoist tasks');
      assert.strictEqual(await page.evaluate(() => tasks.length), 0);
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

    // Settings used to clip under overflow:hidden with no way to reach the
    // version footer. Short windows should scroll (or fit) so the footer stays
    // reachable, while the focus workspace keeps a non-scrolling page shell.
    {
      const { ctx, page, errors } = await boot(browser, { localStorage: { ...base } });
      await page.setViewportSize({ width: 900, height: 620 });
      await page.evaluate(() => {
        if (document.body.classList.contains('compact-mode')) toggleCompactMode();
        showSetupScreen();
        cancelSettingsBtn.classList.remove('hidden');
      });
      await page.waitForSelector('#setupScreen:not(.hidden)');
      const settings = await page.evaluate(() => {
        const version = document.querySelector('.app-version');
        const body = getComputedStyle(document.body);
        version.scrollIntoView({ block: 'end' });
        const rect = version.getBoundingClientRect();
        return {
          bodyOverflow: body.overflowY || body.overflow,
          bodyHeight: body.height,
          versionText: version.textContent,
          versionVisible: rect.bottom <= window.innerHeight + 1 && rect.top >= -1,
          canScroll: document.documentElement.scrollHeight > window.innerHeight + 1
            || document.body.scrollHeight > window.innerHeight + 1
        };
      });
      assert.ok(settings.versionText.includes("Focus " + require("../desktop/package.json").version));
      assert.ok(
        settings.bodyOverflow === 'auto' || settings.bodyOverflow === 'scroll' || settings.versionVisible,
        'settings should unlock page scroll or already fit, got ' + JSON.stringify(settings)
      );
      assert.strictEqual(settings.versionVisible, true, 'version footer should be reachable');

      await page.evaluate(() => showFocusScreen());
      await page.waitForSelector('#focusScreen.active');
      const focusShell = await page.evaluate(() => {
        const body = getComputedStyle(document.body);
        return {
          bodyOverflow: body.overflowY || body.overflow,
          queueOverflow: getComputedStyle(document.querySelector('.session-queue') || document.body).overflowY
        };
      });
      assert.ok(
        focusShell.bodyOverflow === 'hidden' || focusShell.bodyOverflow === 'clip',
        'focus workspace should keep a non-scrolling page shell, got ' + focusShell.bodyOverflow
      );
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

    // History plan: with no Focus duration, completing a task logs its
    // Todoist duration as the plan; a Focus duration wins over it.
    for (const { goals, expectMinutes, expectSource } of [
      { goals: null, expectMinutes: 8, expectSource: 'todoist' },
      { goals: { H1: { minutes: 12, enabled: true, ts: 1 } }, expectMinutes: 12, expectSource: 'focus' }
    ]) {
      const timed = { ...TASK, id: 'H1', content: 'Benjamin Sparks · DB4 ⚠️ no reply', duration: { amount: 8, unit: 'minute' } };
      const ls = {
        ...base,
        focus_session: JSON.stringify({ tasks: [timed], currentIndex: 0, day: new Date().toISOString().slice(0, 10) }),
        focus_elapsed_v1: JSON.stringify({ H1: 180 })
      };
      if (goals) ls.focus_goals_v1 = JSON.stringify(goals);
      const { ctx, page, errors } = await boot(browser, { localStorage: ls, items: [timed] });
      // Acknowledge the item_close command so completion goes through.
      await page.route('https://api.todoist.com/api/v1/sync', async r => {
        const commands = new URLSearchParams(r.request().postData() || '').get('commands');
        if (!commands) return r.fallback();
        const sync_status = {};
        for (const c of JSON.parse(commands)) sync_status[c.uuid] = 'ok';
        return r.fulfill({ json: { sync_status, sync_token: 'tok3', full_sync: false, items: [], projects: [] } });
      });
      await page.click('#completeBtn');
      await page.waitForFunction(() => (JSON.parse(localStorage.getItem('focus_history_v1') || '{"records":[]}').records || []).length > 0, null, { timeout: 5000 });
      const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('focus_history_v1')).records[0]);
      assert.strictEqual(rec.plannedMinutes, expectMinutes, 'planned minutes: ' + JSON.stringify(rec));
      assert.strictEqual(rec.plannedSource, expectSource, 'planned source: ' + JSON.stringify(rec));
      assert.strictEqual(rec.actualMinutes, 3, 'actual minutes from elapsed: ' + JSON.stringify(rec));
      assert.strictEqual(rec.type, 'DB4', 'type ignores the trailing note: ' + JSON.stringify(rec));
      assert.deepStrictEqual(errors, [], 'no page errors');
      await ctx.close();
    }

      console.log('all smoke tests passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
