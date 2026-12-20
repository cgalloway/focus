import assert from "node:assert/strict";
import { readBlob, getSession, setSession, writeBlob, hydrateTasks } from "../bot/lib/focus-sync.js";
import { updateQueue } from "../bot/lib/live.js";

const state = {v:1,account:"123",day:"2026-01-01",ids:["focus:x","two"],index:0,
  focusTitles:{"focus:x":"Read"},recent:[{task:"other"}],
  timer:{initial:600,left:70,manual:false,idle:false,rest:false},parked:{two:{initial:120,left:40}}};
process.env.TODOIST_API_TOKEN = "test";
process.env.FOCUS_LIVE_EMAIL = "example@example.invalid";
delete process.env.FOCUS_LIVE_PASSWORD;
await assert.rejects(readBlob,/both/);
process.env.FOCUS_LIVE_PASSWORD = "example";
let stale = false, mismatch = false;
globalThis.fetch = async (url, options) => {
  const path = new URL(String(url));
  if (path.pathname === "/auth/v1/token")
    return Response.json({access_token:"token",user:{id:"test"},expires_at:Date.now()/1000+3600});
  if (path.hostname === "api.todoist.com") {
    assert.equal(path.pathname,"/api/v1/sync");
    return Response.json({user:{id:mismatch ? 999 : 123}});
  }
  assert.equal(path.searchParams.get("user_id"),"eq.test");
  if (options?.method !== "PATCH") return Response.json([{revision:12,state}]);
  assert.equal(path.searchParams.get("revision"),"eq.12");
  const body = JSON.parse(String(options.body));
  assert.equal(body.revision,13);
  assert.deepEqual(body.state.timer,state.timer);
  assert.deepEqual(body.state.recent,state.recent);
  assert.deepEqual(body.state.ids,["focus:x","two","new"]);
  assert.ok(!JSON.stringify(body).includes("token"));
  return Response.json(stale ? [] : [{revision:13}]);
};
const {store,blob} = await readBlob();
assert.equal((await hydrateTasks(["focus:x"],store))[0].content,"Read");
const session = getSession(blob);
assert.throws(()=>updateQueue({...state,claimUntil:Date.now()+90000},session),/completed/);
const changed = updateQueue(state,{...session,currentIndex:1});
assert.equal(changed.timer.left,40);
assert.equal(changed.parked["focus:x"].left,70);
setSession(blob,[...session.taskIds,"new"]);
await writeBlob(store,blob);
stale = true;
await assert.rejects(writeBlob(store,blob),/changed/);
mismatch = true;
await assert.rejects(readBlob,/mismatch/);
console.log("Live queue, timer preservation, account and conflict checks passed");
