import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "Lists the Focus session before answering what's queued.",
  async test(t) {
    await t.send("What's in my Focus session right now?");
    t.succeeded();
    t.calledTool("list_session");
  },
});
