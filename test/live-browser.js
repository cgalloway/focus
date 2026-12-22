// Two independent browser profiles, real bundled SDK, simulated Auth,
// PostgREST revision checks and Realtime notifications.
const assert = require('node:assert/strict');
module.exports = async function testLive(browser, boot, base, task) {
  let row = null;
  const listeners = [];
  const items = [task,{...task,id:'9002',content:'Second'}];
  async function open() {
    const beforeLoad = async page => {
      await page.routeWebSocket(/supabase\.co/, socket => {
        socket.onMessage(msg => {
          const {event,topic,ref,payload} = JSON.parse(msg);
          if (event !== 'phx_join') return;
          const response = {postgres_changes:[{...payload.config.postgres_changes[0],id:1}]};
          socket.send(JSON.stringify({topic,ref,event:'phx_reply',payload:{status:'ok',response}}));
          listeners.push(() => socket.send(JSON.stringify({topic,event:'postgres_changes',
            payload:{ids:[1],data:{type:'UPDATE',table:'focus_sessions',schema:'public',columns:[],record:row}}})));
        });
      });
      await page.route('https://*.supabase.co/**', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname.includes('/auth/')) return route.fulfill({json:{
          access_token:'test-token',refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,user:{id:'user1'}
        }});
        if (req.method() === 'GET') return route.fulfill({json:row ? [row] : []});
        const update = req.postDataJSON();
        assert.ok(!JSON.stringify(update).includes('test-token'));
        if (row && url.searchParams.get('revision') !== 'eq.'+row.revision) return route.fulfill({json:[]});
        row = update;
        await route.fulfill({json:{revision:row.revision}});
        listeners.forEach(send => send());
      });
    };
    const result = await boot(browser,{localStorage:base,items,beforeLoad});
    const {page} = result;
    await page.click('#settingsBtn');
    const summary = page.locator('#liveSettings summary');
    // Chromium alone does not consume Electron window drags. Check the
    // computed app region too, so the test catches a missing exclusion.
    assert.equal(await summary.evaluate(el => getComputedStyle(el).getPropertyValue('-webkit-app-region')), 'no-drag');
    await summary.click();
    await page.fill('#liveEmail','test@example.com');
    await page.fill('#livePassword','test-only');
    await page.click('#liveLogin');
    await page.waitForFunction(() => document.querySelector('#liveStatus').textContent === 'Live',null,{timeout:6000});
    await summary.press('Space');
    assert.equal(await page.locator('#liveSettings').evaluate(el => el.open),false);
    await page.click('#cancelSettingsBtn');
    return result;
  }
  const a = await open(), b = await open();
  const wait = (page, fn) => page.waitForFunction(fn,null,{timeout:5000});
  await a.page.evaluate(() => { addTaskToSession(itemsById['9002'],false); startTimer(true); });
  await wait(b.page, () => timerRunning && tasks.length === 2);
  assert.equal(await b.page.evaluate(() => timerEndTime),await a.page.evaluate(() => timerEndTime));
  assert.equal(await b.page.evaluate(() => _elapsedTaskId),null);
  await b.page.evaluate(() => pauseTimer());
  await wait(a.page, () => !timerRunning);
  await b.page.evaluate(() => { switchFocusedTask(1); startTimer(true); });
  await wait(a.page, () => timerRunning && currentIndex === 1);
  const end = await b.page.evaluate(() => timerEndTime);
  await a.page.evaluate(() => extendCurrentSession());
  await b.page.waitForFunction(prev => timerEndTime > prev+290000,end,{timeout:5000});
  await b.page.evaluate(() => { pauseTimer(); beginBreak(); });
  await wait(a.page, () => isOnBreak && !timerRunning);
  await a.page.evaluate(() => skipBreak());
  await wait(b.page, () => !isOnBreak);
  await a.page.evaluate(() => { setTimer(0,1); startTimer(true); });
  await wait(b.page, () => inOvertime);
  await b.page.evaluate(() => stopOvertime());
  await wait(a.page, () => !inOvertime);
  await a.page.fill('#quickTitle','Take the trash out');
  await a.page.click('#quickTask button');
  await wait(b.page,()=>tasks.length === 3 && tasks[2].focusOnly);
  assert.equal(await b.page.evaluate(()=>tasks[2].content),'Take the trash out');
  await b.page.evaluate(()=>completeTaskAt(2));
  await wait(a.page,()=>tasks.length === 2);
  assert.deepEqual(row.state.focusTitles,{});
  assert.equal(row.state.recent.length,1);
  assert.equal(row.state.recent[0].focusTitle,'Take the trash out');
  assert.equal(row.state.estimates['9001'],600);
  for (const page of [a.page,b.page]) {
    const history = await page.evaluate(() => loadFocusHistoryRecords());
    assert.equal(history.filter(r => r.content === 'Take the trash out').length,1);
  }
  // A native completion carries no Todoist title. Both clients resolve it
  // before replacing their queue. A repeated notification must be harmless.
  const receipt = {task:'9002',completedAt:new Date().toISOString(),actual:90,planned:600,sittings:1};
  row = {...row,revision:row.revision+1,state:{...row.state,ids:['9001'],index:0,
    recent:[...row.state.recent,receipt]}};
  listeners.forEach(send => send());
  for (const page of [a.page,b.page]) await wait(page,()=>tasks.length === 1);
  row.revision++;
  listeners.forEach(send => send());
  for (const page of [a.page,b.page]) {
    await page.evaluate(() => window.liveFocus.refresh());
    const history = await page.evaluate(() => loadFocusHistoryRecords());
    assert.equal(history.filter(r => r.content === 'Second').length,1);
  }
  // Native pause omits end and owner. A follower that misses the live notice
  // must still stop within a few seconds instead of counting until the idle poll.
  const deadline = Date.now() + 480000;
  const initial = row.state.timer.initial;
  row = {...row, revision: row.revision + 1, state: {...row.state,
    timer: {owner:'focus-native', end: deadline, initial, extra: 0, manual: false, idle: false, rest: false}}};
  listeners.forEach(send => send());
  await wait(a.page, () => timerRunning);
  row = {...row, revision: row.revision + 1, state: {...row.state,
    timer: {left: 450, initial, extra: 0, manual: false, idle: false, rest: false}}};
  await a.page.waitForFunction(() => !timerRunning && timerSeconds === 450, null, {timeout: 5000});
  assert.deepEqual([...a.errors,...b.errors],[]);
  await a.ctx.close();
  await b.ctx.close();
};
