import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { updateTask as todoistUpdate } from "../lib/todoist.js";

export default defineTool({
  description:
    "Modify an existing Todoist task (title, notes, due date, priority, labels). Changes show in Focus as soon as the app refreshes the task.",
  effect: "write",
  inputSchema: z.object({
    taskId: z.string().min(1).describe("Todoist task id."),
    content: z.string().optional().describe("New title."),
    description: z.string().optional().describe("New description/notes."),
    due_string: z
      .string()
      .nullable()
      .optional()
      .describe('New due date string, or null to clear due date.'),
    priority: z.number().int().min(1).max(4).optional(),
    labels: z.array(z.string()).optional(),
  }),
  dryRunResult: { ok: true, dryRun: true },
  async execute({ taskId, content, description, due_string, priority, labels }) {
    const body: {
      content?: string;
      description?: string;
      priority?: number;
      due_string?: string | null;
      labels?: string[];
    } = {};
    if (content !== undefined) body.content = content;
    if (description !== undefined) body.description = description;
    if (due_string !== undefined) body.due_string = due_string;
    if (priority !== undefined) body.priority = priority;
    if (labels !== undefined) body.labels = labels;
    if (Object.keys(body).length === 0) {
      return { ok: false, error: "No fields to update." };
    }
    const task = await todoistUpdate(taskId, body);
    return {
      ok: true,
      task: {
        id: String(task.id),
        content: task.content,
        description: task.description ?? "",
        priority: task.priority ?? null,
        due: task.due ?? null,
        labels: task.labels ?? [],
      },
    };
  },
});
