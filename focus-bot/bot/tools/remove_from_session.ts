import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  getSession,
  readBlob,
  setSession,
  writeBlob,
} from "../lib/focus-sync.js";

export default defineTool({
  description:
    "Remove a task from the Focus app session by id. Does not delete or complete the Todoist task.",
  effect: "write",
  inputSchema: z.object({
    taskId: z.string().min(1).describe("Todoist task id to drop from the session."),
  }),
  dryRunResult: { ok: true, dryRun: true },
  async execute({ taskId }) {
    const id = String(taskId);
    const { store, blob } = await readBlob();
    const session = getSession(blob);
    const before = session.taskIds.length;
    const focusedId = session.taskIds[session.currentIndex];
    const ids = session.taskIds.filter((x) => x !== id);
    if (ids.length === before) {
      return { ok: false, error: "Task was not in the session.", taskId: id, count: before };
    }
    let currentIndex = 0;
    if (focusedId && focusedId !== id) {
      currentIndex = Math.max(0, ids.indexOf(focusedId));
    }
    setSession(blob, ids, { currentIndex });
    await writeBlob(store, blob);
    return {
      ok: true,
      removed: id,
      count: ids.length,
      currentIndex: blob.session!.currentIndex,
    };
  },
});
