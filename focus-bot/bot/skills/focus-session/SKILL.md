---
name: focus-session
description: How to change Carl's live Focus app queue via Focus Sync and Todoist. Use when adding, removing, or ordering session work, or when creating tasks meant for Focus.
---

# Focus session

1. `list_session` — see the current queue and focused index.
2. To queue existing work: `search_tasks` → `add_to_session` with `taskId` (set `focus: true` only if Carl wants to switch to it now).
3. To invent new work: `create_task` with `addToSession: true` (default).
4. To edit a task Carl already has: `update_task` (session membership unchanged).
5. To drop from the queue only: `remove_from_session` (does not complete the Todoist task).

Focus Mac/iPhone refresh the session from Todoist Focus Sync automatically; no rebuild or redeploy of the Focus app is required.
