#!/usr/bin/env node
// Spike6: Agent SDK query() with canUseTool auto-allow. Verify permission callback + file write.
const { query } = require("@anthropic-ai/claude-agent-sdk");
const fs = require("fs");

const OUT = process.argv[2] || "spike6-sdk.out";
const PROMPT = process.argv[3] || "Write the file test-cwd/edit-sdk.txt with content exactly: sdk allowed";
const DECIDED = { value: null, resolve: null };

async function* promptStream() {
  yield { type: "user", message: { role: "user", content: [{ type: "text", text: PROMPT }] } };
  // Keep stream open until turn settles (dummy-hook workaround from SDK docs/issue 438)
  await new Promise((r) => setTimeout(r, 60000));
}

async function canUseTool(toolName, input, context) {
  console.log("=== CAN_USE_TOOL ===");
  console.log("tool:", toolName);
  console.log("input:", JSON.stringify(input).slice(0, 800));
  console.log("context keys:", Object.keys(context || {}).join(","));
  console.log("suggestions:", JSON.stringify(context?.suggestions)?.slice(0, 600));
  console.log("toolUseID:", context?.toolUseID);
  return { behavior: "allow", updatedInput: input };
}

(async () => {
  const q = query({
    prompt: promptStream(),
    options: {
      cwd: "/home/dkaary/Documents/Code/claude-GUI/spike",
      allowedTools: [],
      permissionMode: "manual",
      includePartialMessages: true,
      canUseTool,
    },
  });
  for await (const msg of q) {
    fs.appendFileSync(OUT, JSON.stringify(msg) + "\n");
    if (msg.type === "system") console.log("SYS", msg.subtype, "permMode=", msg.permissionMode, "model=", msg.model);
    else if (msg.type === "assistant") {
      for (const b of msg.message?.content || []) console.log("ASSIST", b.type, JSON.stringify(b).slice(0, 400));
    } else if (msg.type === "user") console.log("USER", JSON.stringify(msg).slice(0, 400));
    else if (msg.type === "result") { console.log("RESULT is_error=", msg.is_error, "result=", JSON.stringify(msg.result)?.slice(0, 300)); break; }
    else console.log("EVT", msg.type, (msg.event || {}).type || "", msg.subtype || "");
  }
  console.log("DONE");
  process.exit(0);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
