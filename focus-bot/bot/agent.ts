import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  name: "focus-bot",
  description:
    "Manage Carl's Focus app session and Todoist tasks: list the queue, create or edit tasks, and add/remove them from the live Focus session.",
  model: {
    id: "grok-4.7",
    params: [
      { id: "reasoning_effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
  hosting: {
    egressDomains: ["api.todoist.com", "mjavqbfzscoaettdeoei.supabase.co"],
    secretNames: ["TODOIST_API_TOKEN", "FOCUS_LIVE_EMAIL", "FOCUS_LIVE_PASSWORD"],
  },
});
