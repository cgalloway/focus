import { requireToken } from "./todoist.js";
import type { FocusSession } from "./focus-sync.js";

const project = "https://mjavqbfzscoaettdeoei.supabase.co";
const apikey = "sb_publishable_RD09pcZOYeTn1CSWk8IrlQ_pSxKqj6f";
type Timer = {initial:number; manual?:boolean; idle?:boolean; base?:number; left?:number; extra?:number; rest?:boolean; end?:number; overtime?:number};
export type LiveState = {
  v:number; account:string; ids:string[]; index:number; day:string;
  timer: Timer; parked: Record<string, Timer>; focusTitles?: Record<string,string>;
  estimates?: Record<string,number>; plans?: Record<string,number>;
  claimUntil?:number; watchCommand?:string;
};
type Row = {revision:number; state:LiveState};
type Login = {access_token:string; expires_at:number; user:{id:string}};
let login: Login | undefined;

async function request(path:string, options:RequestInit, token?:string) {
  const response = await fetch(project + path, {...options, redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{apikey, "Content-Type":"application/json", Prefer:"return=representation",
      ...(token ? {Authorization:"Bearer "+token} : {})}});
  if (!response.ok) {
    login = undefined;
    throw new Error("Focus Live Sync unavailable (" + response.status + "). Check the deployment secrets.");
  }
  return response.json();
}

export async function readLive() {
  const email = process.env.FOCUS_LIVE_EMAIL, password = process.env.FOCUS_LIVE_PASSWORD;
  if (email === undefined && password === undefined) return null;
  if (!email || !password) throw new Error("Set both Focus Live Sync secrets.");
  if (!login || login.expires_at < Date.now()/1000 + 60) {
    login = await request("/auth/v1/token?grant_type=password", {
      method:"POST",body:JSON.stringify({email,password})
    }) as Login;
  }
  const token = login.access_token;
  const path = "/rest/v1/focus_sessions?user_id=eq." + encodeURIComponent(login.user.id);
  const [row] = await request(path+"&select=revision,state",{},token) as Row[];
  if (!row || row.state.v !== 1 || !Number.isSafeInteger(row.revision))
    throw new Error("Open Focus and enable Live Sync before using the bot.");
  const response = await fetch("https://api.todoist.com/api/v1/sync",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+requireToken()},
    body:new URLSearchParams({sync_token:"*",resource_types:'["user"]'})
  });
  if (!response.ok) throw new Error("Could not verify the Todoist account.");
  const {user} = await response.json() as {user:{id:string}};
  if (!user?.id || String(user.id) !== row.state.account) throw new Error("Todoist account mismatch.");
  return {
    state:row.state,
    async save(session:FocusSession) {
      const state = updateQueue(row.state,session);
      const updated = await request(path+"&revision=eq."+row.revision+"&select=revision", {
        method:"PATCH",body:JSON.stringify({revision:row.revision+1,state})
      },token) as {revision:number}[];
      if (updated[0]?.revision !== row.revision+1) throw new Error("Focus changed. List the session before retrying.");
    }
  };
}

export function updateQueue(previous: LiveState, session: FocusSession): LiveState {
  if (previous.watchCommand || (previous.claimUntil ?? 0)>Date.now())
    throw new Error("A task is being completed. Refresh before editing.");
  const ids = session.taskIds, index = session.currentIndex;
  const current = previous.ids[previous.index], next = ids[index];
  const keep = new Set(ids);
  if (keep.size !== ids.length || (ids.length && !next)) throw new Error("Invalid Focus queue.");
  const state = structuredClone(previous);
  state.ids = ids;
  state.index = index;
  if (next !== current) {
    if (state.timer.rest) throw new Error("Finish the break before switching tasks.");
    const t = previous.timer;
    const left = t.end ? Math.round((t.end-Date.now())/1000) : t.left;
    if (current) delete state.parked[current];
    if (current && keep.has(current) && left && left>0 && !t.overtime) {
      state.parked[current] = {initial:t.initial,base:t.initial-(t.extra ?? 0),extra:t.extra ?? 0,left};
    }
    const saved = state.parked[next];
    const seconds = state.estimates?.[next] ?? 600;
    state.timer = {initial:saved?.initial ?? seconds,left:saved?.left ?? seconds,
      extra:saved?.extra ?? 0,manual:false,idle:false,rest:false};
    delete state.parked[next];
  }
  for (const map of [state.parked,state.focusTitles,state.estimates,state.plans]) {
    if (map) for (const id of Object.keys(map)) if (!keep.has(id)) delete map[id];
  }
  return state;
}
