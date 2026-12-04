/** Minimal Todoist REST helpers for Focus session tools. */

const API = "https://api.todoist.com/api/v1";

export type TodoistTask = {
  id: string;
  content: string;
  description?: string;
  project_id?: string;
  priority?: number;
  due?: { date?: string; string?: string; datetime?: string } | null;
  labels?: string[];
  checked?: boolean;
  is_completed?: boolean;
};

export function requireToken(): string {
  const token = process.env.TODOIST_API_TOKEN;
  if (!token) {
    throw new Error(
      "TODOIST_API_TOKEN is not set. Add it as a deployment secret (or export it locally).",
    );
  }
  return token;
}

export async function todoist<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  const token = requireToken();
  const res = await fetch(API + path, {
    method: opts.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Todoist ${opts.method || "GET"} ${path} → HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
  if (res.status === 204) return null as T;
  return (await res.json()) as T;
}

type Page<T> = { results?: T[]; next_cursor?: string | null };

export async function listAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const join = path.includes("?") ? "&" : "?";
    const url: string =
      path +
      join +
      "limit=200" +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
    const data: Page<T> | T[] = await todoist<Page<T> | T[]>(url);
    if (Array.isArray(data)) return data;
    out.push(...(data.results || []));
    cursor = data.next_cursor || null;
  } while (cursor);
  return out;
}

export async function getTask(id: string): Promise<TodoistTask> {
  return todoist<TodoistTask>(`/tasks/${id}`);
}

export async function createTask(body: {
  content: string;
  description?: string;
  project_id?: string;
  priority?: number;
  due_string?: string;
  labels?: string[];
}): Promise<TodoistTask> {
  return todoist<TodoistTask>("/tasks", { method: "POST", body });
}

export async function updateTask(
  id: string,
  body: {
    content?: string;
    description?: string;
    priority?: number;
    due_string?: string | null;
    labels?: string[];
  },
): Promise<TodoistTask> {
  return todoist<TodoistTask>(`/tasks/${id}`, { method: "POST", body });
}

/** Filter incomplete tasks (Todoist filter syntax). */
export async function filterTasks(query: string, limit = 50): Promise<TodoistTask[]> {
  const q = encodeURIComponent(query);
  const data = await todoist<Page<TodoistTask>>(`/tasks/filter?query=${q}&limit=${limit}`);
  return data.results || [];
}
