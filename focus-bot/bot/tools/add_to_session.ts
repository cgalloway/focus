import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  getSession,
  hydrateTasks,
  readBlob,
  setSession,
  writeBlob,
} from "../lib/focus-sync.js";
import { filterTasks, getTask } from "../lib/todoist.js";

export default defineTool({
  description:
    "Add an existing Todoist task to the Focus app session (by task id, or by search text that uniquely matches one task). Focus devices pick this up within a few seconds.",
  effect: "write",
  inputSchema: z.object({
    taskId: z.string().optional().describe("Todoist task id when known."),
    search: z
      .string()
      .optional()
      .describe("When taskId is omitted, find one incomplete task whose content matches this text."),
    focus: z
      .boolean()
      .optional()
      .describe("If true, make this the current focused task in the session."),
  }),
  dryRunResult: { ok: true, dryRun: true },
  async execute({ taskId, search, focus }) {
    let id = taskId ? String(taskId) : "";
    if (!id) {
      if (!search?.trim()) {
        return { ok: false, error: "Provide taskId or search." };
      }
      const hits = await filterTasks(`search: ${search.trim()}`, 10);
      if (hits.length === 0) {
        return { ok: false, error: `No incomplete tasks matched "${search.trim()}".` };
      }
      const exact = hits.filter(
        (t) => t.content.trim().toLowerCase() === search.trim().toLowerCase(),
      );
      const pick = exact[0] || (hits.length === 1 ? hits[0] : null);
      if (!pick) {
        return {
          ok: false,
          error: "Multiple matches — pass taskId.",
          matches: hits.slice(0, 8).map((t) => ({ id: String(t.id), content: t.content })),
        };
      }
      id = String(pick.id);
    }

    const task = await getTask(id);
    const { store, blob } = await readBlob();
    const session = getSession(blob);
    const ids = session.taskIds.slice();
    if (!ids.includes(id)) ids.push(id);
    const currentIndex = focus ? ids.indexOf(id) : session.currentIndex;
    setSession(blob, ids, { currentIndex });
    await writeBlob(store, blob);

    const hydrated = await hydrateTasks(ids, store);
    return {
      ok: true,
      added: id,
      content: task.content,
      focused: focus === true,
      session: {
        count: ids.length,
        currentIndex: blob.session!.currentIndex,
        tasks: hydrated.map((t) => ({ id: String(t.id), content: t.content })),
      },
    };
  },
});
