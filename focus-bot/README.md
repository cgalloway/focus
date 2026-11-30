# focus-bot

Grok Agent SDK bot that can **list, create, edit, and queue Todoist tasks into Carl's live Focus session**.

Focus (Mac/iPhone) syncs its session through the Todoist project **Focus Sync**. This bot writes that same store as device `grok-bot`, so an open Focus app picks up changes within a few seconds — no Focus rebuild.

## Tools

| Tool | Effect |
| --- | --- |
| `list_session` | Show the current Focus queue |
| `search_tasks` | Find incomplete Todoist tasks |
| `add_to_session` | Queue an existing task |
| `create_task` | Create a task (adds to session by default) |
| `update_task` | Edit title / due / priority / notes |
| `remove_from_session` | Drop from the queue (does not complete) |

## Local

```bash
cd focus-bot
npm install
export TODOIST_API_TOKEN=…   # Todoist Settings → Integrations → Developer
npx @grok/agent-sdk validate --dir .
npx @grok/agent-sdk tool call list_session --dir . --input '{}'
npx @grok/agent-sdk dev
```

## Deploy

Needs Cursor Agent SDK hosting plus secret `TODOIST_API_TOKEN` and egress to `api.todoist.com` (declared in `bot/agent.ts`).
