import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { getSession, hydrateTasks, readBlob } from "../lib/focus-sync.js";

export default defineTool({
  description:
    "List the current Focus app session: task ids, order, focused index, and task titles when available.",
  effect: "read",
  inputSchema: z.object({}),
  async execute() {
    const { store, blob } = await readBlob();
    const session = getSession(blob);
    const tasks = await hydrateTasks(session.taskIds, store);
    const byId = new Map(tasks.map((t) => [String(t.id), t]));
    return {
      day: session.day,
      currentIndex: session.currentIndex,
      updatedAt: session.at,
      updatedBy: session.by || null,
      count: session.taskIds.length,
      tasks: session.taskIds.map((id, i) => {
        const t = byId.get(id);
        return {
          id,
          position: i,
          focused: i === session.currentIndex,
          content: t?.content ?? "(not found — may be completed or not synced yet)",
          priority: t?.priority ?? null,
          due: t?.due ?? null,
        };
      }),
    };
  },
});
