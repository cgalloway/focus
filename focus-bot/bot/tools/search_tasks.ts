import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { filterTasks } from "../lib/todoist.js";

export default defineTool({
  description:
    "Search Carl's incomplete Todoist tasks (for picking ones to add to the Focus session). Uses Todoist filter syntax; plain text is wrapped as search:.",
  effect: "read",
  inputSchema: z.object({
    query: z
      .string()
      .min(1)
      .describe(
        'Todoist filter, e.g. "today", "search: parent meeting", "#Inbox", or a short keyword.',
      ),
    limit: z.number().int().min(1).max(50).optional().describe("Max results (default 20)."),
  }),
  async execute({ query, limit }) {
    const q = /^(today|tomorrow|overdue|all|p[1-4]|search:|due |created |#|@|!)/i.test(query.trim())
      ? query.trim()
      : `search: ${query.trim()}`;
    const tasks = await filterTasks(q, limit ?? 20);
    return {
      query: q,
      count: tasks.length,
      tasks: tasks.map((t) => ({
        id: String(t.id),
        content: t.content,
        priority: t.priority ?? null,
        due: t.due ?? null,
        project_id: t.project_id ?? null,
        labels: t.labels ?? [],
      })),
    };
  },
});
