#!/usr/bin/env node
// Spike7: Agent SDK with canUseTool allow. Stream held open via deferred promise (dummy-hook workaround).
const { query } = require("@anthropic-ai/claude-agent-sdk");
const fs = require("fs");

const OUT = process.argv[2] || "spike7-sdk.out";
const PROMPT = process.argv[3] || "Use your Write tool now to create file /home/dkaary/Documents/Code/claude-GUI/spike/test-cwd/edit-sdk2.txt with content exactly: sdk allowed. Do not run any shell command first.";

let releaseStream;
const streamGate = new Promise((r) => { releaseStream = r; });

async function* promptStream() {
  yield { type: "user", message: { role: "user", content: [{ type: "text", text: PROMPT }] } };
  await streamGate;
}
async function dummyHook() { return { continue: true }; }

async function canUseTool(toolName, input, context) {
  const rec = { kind: "can_use_tool", toolName, input, suggestions: context?.suggestions, toolUseID: context?.toolUseID, contextKeys: Object.keys(context || {}) };
  console.log("=== CAN_USE_TOOL ===");
  console.log(JSON.stringify(rec).slice(0, 1500));
  fs.appendFileSync(OUT, JSON.stringify({ type: "__spike_can_use_tool", ...rec }) + "\n");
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
      hooks: { PreToolUse: [{ hooks: [dummyHook] }] },
    },
  });
  for await (const msg of q) {
    fs.appendFileSync(OUT, JSON.stringify(msg) + "\n");
    if (msg.type === "system") console.log("SYS", msg.subtype, "permMode=", msg.permissionMode, "tool=", msg.tool_name);
    else if (msg.type === "assistant") {
      for (const b of msg.message?.content || []) if (b.type === "tool_use" || b.type === "text") console.log("ASSIST", b.type, JSON.stringify(b).slice(0, 500));
    } else if (msg.type === "user") console.log("USER", JSON.stringify(msg).slice(0, 500));
    else if (msg.type === "result") {
      console.log("RESULT is_error=", msg.is_error, "result=", JSON.stringify(msg.result)?.slice(0, 400));
      releaseStream();
      setTimeout(() => process.exit(0), 500);
      break;
    } else console.log("EVT", msg.type, (msg.event || {}).type || msg.subtype || "");
  }
  releaseStream();
  console.log("DONE loop ended");
  setTimeout(() => process.exit(0), 500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
