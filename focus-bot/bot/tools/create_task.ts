import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  getSession,
  readBlob,
  setSession,
  writeBlob,
} from "../lib/focus-sync.js";
import { createTask as todoistCreate } from "../lib/todoist.js";

export default defineTool({
  description:
    "Create a Todoist task and optionally add it to the Focus app session. Use for brand-new work Carl should focus on.",
  effect: "write",
  inputSchema: z.object({
    content: z.string().min(1).describe("Task title."),
    description: z.string().optional().describe("Optional task notes."),
    due_string: z
      .string()
      .optional()
      .describe('Natural-language due date, e.g. "today", "tomorrow 3pm".'),
    priority: z
      .number()
      .int()
      .min(1)
      .max(4)
      .optional()
      .describe("Todoist priority 1–4 (4 = urgent / p1)."),
    labels: z.array(z.string()).optional(),
    addToSession: z
      .boolean()
      .optional()
      .describe("If true (default), also append the new task to the Focus session."),
    focus: z
      .boolean()
      .optional()
      .describe("If true, make the new task the current focused session item."),
  }),
  dryRunResult: { ok: true, dryRun: true },
  async execute({ content, description, due_string, priority, labels, addToSession, focus }) {
    const target = addToSession !== false ? await readBlob() : null;
    const task = await todoistCreate({
      content,
      description,
      due_string,
      priority,
      labels,
    });
    const id = String(task.id);
    const intoSession = addToSession !== false;

    if (!intoSession) {
      return { ok: true, task: { id, content: task.content }, addedToSession: false };
    }

    const { store, blob } = target!;
    const session = getSession(blob);
    const ids = session.taskIds.slice();
    if (!ids.includes(id)) ids.push(id);
    setSession(blob, ids, {
      currentIndex: focus ? ids.indexOf(id) : session.currentIndex,
    });
    try { await writeBlob(store, blob); }
    catch {
      return {ok:false,created:true,task:{id,content:task.content},
        error:"Task created. Check list_session and add this ID if missing. Do not create it again."};
    }

    return {
      ok: true,
      task: { id, content: task.content, due: task.due ?? null, priority: task.priority ?? null },
      addedToSession: true,
      focused: !!focus,
      sessionCount: ids.length,
      currentIndex: blob.session!.currentIndex,
    };
  },
});
