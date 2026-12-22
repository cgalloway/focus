/**
 * Focus Sync bridge — read/write the Focus session stored in Todoist's
 * "Focus Sync" / focus-state task (same format the PWA uses).
 *
 * Session is last-write-wins on `at`. This bot always stamps
 * by = "grok-bot" so devices treat the update as remote and apply it.
 */
import { readLive } from "./live.js";
import { gunzipSync, gzipSync } from "node:zlib";
import { listAll, todoist, type TodoistTask } from "./todoist.js";

const PROJECT_NAME = "Focus Sync";
const STATE_TASK = "focus-state";
const MAGIC = "FS1:";
const MAGIC_RAW = "FS0:";
const BOT_DEVICE = "grok-bot";

export type FocusSession = {
  at: number;
  by: string;
  taskIds: string[];
  currentIndex: number;
  day: string;
};

export type FocusBlob = {
  v: number;
  devices: Record<string, { name?: string; lastSeen?: number }>;
  stats: Record<string, Record<string, unknown>>;
  elapsed: Record<string, Record<string, number>>;
  session: FocusSession | null;
  goals: unknown;
  settings: unknown;
};

export type FocusStore = {
  projectId: string;
  taskId: string;
  live?: NonNullable<Awaited<ReturnType<typeof readLive>>>;
};

function todayKey(d = new Date()): string {
  // America/Los_Angeles for Carl's Focus day boundary.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  const day = parts.find((p) => p.type === "day")!.value;
  return `${y}-${m}-${day}`;
}

function emptyBlob(): FocusBlob {
  return {
    v: 1,
    devices: {},
    stats: {},
    elapsed: {},
    session: null,
    goals: null,
    settings: null,
  };
}

export function encodeBlob(obj: FocusBlob): string {
  const json = JSON.stringify(obj);
  try {
    const gz = gzipSync(Buffer.from(json, "utf8"));
    return MAGIC + gz.toString("base64");
  } catch {
    return MAGIC_RAW + json;
  }
}

export function decodeBlob(text: string | null | undefined): FocusBlob | null {
  if (!text) return emptyBlob();
  text = String(text).trim();
  if (!text) return emptyBlob();
  try {
    if (text.startsWith(MAGIC_RAW)) {
      return JSON.parse(text.slice(MAGIC_RAW.length)) as FocusBlob;
    }
    if (!text.startsWith(MAGIC)) return null;
    const buf = Buffer.from(text.slice(MAGIC.length), "base64");
    const json = gunzipSync(buf).toString("utf8");
    return JSON.parse(json) as FocusBlob;
  } catch {
    return null;
  }
}

export async function ensureStore(): Promise<FocusStore> {
  const projects = await listAll<{ id: string; name: string }>("/projects");
  let proj = projects.find((p) => p.name === PROJECT_NAME);
  if (!proj) {
    proj = await todoist<{ id: string; name: string }>("/projects", {
      method: "POST",
      body: { name: PROJECT_NAME },
    });
  }
  const tasks = await listAll<TodoistTask>(
    `/tasks?project_id=${encodeURIComponent(proj.id)}`,
  );
  let task = tasks.find((t) => t.content === STATE_TASK);
  if (!task) {
    task = await todoist<TodoistTask>("/tasks", {
      method: "POST",
      body: {
        content: STATE_TASK,
        project_id: proj.id,
        description: encodeBlob(emptyBlob()),
      },
    });
  }
  return { projectId: String(proj.id), taskId: String(task.id) };
}

export async function readBlob(): Promise<{ store: FocusStore; blob: FocusBlob }> {
  const live = await readLive();
  if (live) {
    const {ids,index,day} = live.state;
    const blob = emptyBlob();
    blob.session = {taskIds:ids,currentIndex:index,day,at:0,by:"Live Sync"};
    return {store:{projectId:"",taskId:"",live},blob};
  }
  const store = await ensureStore();
  const task = await todoist<TodoistTask>(`/tasks/${store.taskId}`);
  const blob = decodeBlob(task.description);
  if (!blob) {
    throw new Error(
      "Focus Sync state could not be decoded — refusing to overwrite it. Delete the focus-state task in Todoist to reset.",
    );
  }
  return { store, blob };
}

export async function writeBlob(store: FocusStore, blob: FocusBlob): Promise<void> {
  if (store.live) return store.live.save(getSession(blob));
  // Touch this bot's device row so Focus's device list shows activity.
  const step = 5 * 60_000;
  blob.devices = blob.devices || {};
  blob.devices[BOT_DEVICE] = {
    name: "Grok bot",
    lastSeen: Math.floor(Date.now() / step) * step,
  };
  await todoist(`/tasks/${store.taskId}`, {
    method: "POST",
    body: { description: encodeBlob(blob) },
  });
}

export function getSession(blob: FocusBlob): FocusSession {
  if (blob.session && Array.isArray(blob.session.taskIds)) {
    return {
      at: blob.session.at || 0,
      by: blob.session.by || "",
      taskIds: blob.session.taskIds.map(String),
      currentIndex: blob.session.currentIndex | 0,
      day: blob.session.day || todayKey(),
    };
  }
  return {
    at: 0,
    by: "",
    taskIds: [],
    currentIndex: 0,
    day: todayKey(),
  };
}

/** Replace session shape. Always wins over devices that haven't written since. */
export function setSession(
  blob: FocusBlob,
  taskIds: string[],
  opts: { currentIndex?: number; day?: string } = {},
): FocusBlob {
  const ids = taskIds.map(String);
  const idx = Math.min(
    Math.max(0, opts.currentIndex ?? blob.session?.currentIndex ?? 0),
    Math.max(0, ids.length - 1),
  );
  blob.session = {
    at: Date.now(),
    by: BOT_DEVICE,
    taskIds: ids,
    currentIndex: ids.length ? idx : 0,
    day: opts.day || todayKey(),
  };
  return blob;
}

export async function hydrateTasks(ids: string[], store?: FocusStore): Promise<TodoistTask[]> {
  const out: TodoistTask[] = [];
  for (const id of ids) {
    if (id.startsWith("focus:")) {
      out.push({id,content:store?.live?.state.focusTitles?.[id] ?? "Focus task"});
      continue;
    }
    try {
      const t = await todoist<TodoistTask>(`/tasks/${id}`);
      out.push(t);
    } catch {
      // Completed or deleted — skip, keep id listed for honesty in session view.
    }
  }
  return out;
}
