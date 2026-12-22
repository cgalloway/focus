# focus-bot

Grok Agent SDK bot that can **list, create, edit, and queue Todoist tasks into Carl's live Focus session**.

For Live Sync, first sign in to Focus and verify the session. Configure both private deployment secrets below using that same Focus login. The bot checks the Todoist account and session revision before writing. If both Focus secrets are absent the legacy Todoist Focus Sync store is used. Incomplete credentials or conflicts stop the operation. List the session again before retrying.

## Use it from the Grok app (Mac / iPhone)

Chat stays in the **Grok** app. Focus tools are added as a **Custom MCP connector**:

1. **Deploy** this agent (see below) and set secret `TODOIST_API_TOKEN`.
2. Copy the agent's public tools MCP URL from the deployment page — it ends with:
   `/focus-bot/v1/mcp/tools`
3. On Mac or phone, open [grok.com/connectors](https://grok.com/connectors) → **New Connector** → **Custom**.
4. Paste that MCP URL and complete auth (bearer token from the deployment, if prompted).
5. In the Grok app, say e.g. **“Add a task to my Focus session: email Lightfoot parents.”**

Grok discovers `list_session`, `create_task`, `add_to_session`, etc., and calls them in the conversation. Your Focus Mac/iPhone apps then pick up the session update on their next sync.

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

For a quick local try with the Grok app, tunnel the tools endpoint (Streamable HTTP):

```bash
npx @grok/agent-sdk serve --dir . --allow-anonymous
# in another terminal: cloudflared tunnel --url http://127.0.0.1:3000
# Connector URL: https://<tunnel>/focus-bot/v1/mcp/tools
```

## Deploy

Use private Grok Build hosting. Restrict access to the connector. Set secrets through the secure prompts and redeploy after configuration. Keep credentials out of chat, source files and shell arguments.

```bash
npx @grok/agent-sdk deploy --dir . --path focus-bot --slug focus-bot
npx @grok/agent-sdk secret set focus-bot TODOIST_API_TOKEN
npx @grok/agent-sdk secret set focus-bot FOCUS_LIVE_EMAIL
npx @grok/agent-sdk secret set focus-bot FOCUS_LIVE_PASSWORD
```
