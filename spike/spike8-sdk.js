#!/usr/bin/env node
// Spike8: multi-turn in ONE query() process. Turn1 Write (allow). Turn2 Bash rm (auto-deny by rule).
// Verifies: streaming input continuity + deny path + updatedPermissions passthrough shape.
const { query } = require("@anthropic-ai/claude-agent-sdk");
const fs = require("fs");

const OUT = "spike8-sdk.out";

// Push-based async iterable holding stdin open across turns (issue 438 workaround pattern)
class PushStream {
  constructor() { this.q = []; this.waiters = []; this.done = false; }
  push(v) {
    const w = this.waiters.shift();
    if (w) w({ value: v, done: false }); else this.q.push(v);
  }
  close() {
    this.done = true;
    while (this.waiters.length) this.waiters.shift()({ value: undefined, done: true });
  }
  [Symbol.asyncIterator]() {
    const self = this;
    return {
      next() {
        if (self.q.length) return Promise.resolve({ value: self.q.shift(), done: false });
        if (self.done) return Promise.resolve({ value: undefined, done: true });
        return new Promise((res) => self.waiters.push(res));
      },
      return() { self.close(); return Promise.resolve({ value: undefined, done: true }); },
    };
  }
}

const stream = new PushStream();
const userMsg = (text) => ({ type: "user", message: { role: "user", content: [{ type: "text", text }] } });

async function dummyHook() { return { continue: true }; }

const calls = [];
async function canUseTool(toolName, input, context) {
  const rec = { kind: "can_use_tool", toolName, input, toolUseID: context?.toolUseID, suggestions: context?.suggestions };
  console.log("=== CAN_USE_TOOL ===", JSON.stringify(rec).slice(0, 1200));
  fs.appendFileSync(OUT, JSON.stringify({ type: "__spike_can_use_tool", ...rec }) + "\n");
  calls.push(rec);
  if (toolName === "Bash" && String(input.command || "").includes("rm ")) {
    return { behavior: "deny", message: "Denied by spike rule: rm is blocked in this test." };
  }
  return { behavior: "allow", updatedInput: input };
}

(async () => {
  stream.push(userMsg("Use your Write tool now to create file /home/dkaary/Documents/Code/claude-GUI/spike/test-cwd/multi-turn.txt with content exactly: turn one. Do not run any shell command first."));
  const q = query({
    prompt: stream,
    options: {
      cwd: "/home/dkaary/Documents/Code/claude-GUI/spike",
      allowedTools: [],
      permissionMode: "manual",
      includePartialMessages: true,
      canUseTool,
      hooks: { PreToolUse: [{ hooks: [dummyHook] }] },
    },
  });

  let resultCount = 0;
  const consumer = (async () => {
    for await (const msg of q) {
      fs.appendFileSync(OUT, JSON.stringify(msg) + "\n");
      if (msg.type === "system") console.log("SYS", msg.subtype, "tool=", msg.tool_name);
      else if (msg.type === "assistant") {
        for (const b of msg.message?.content || []) if (b.type === "tool_use" || b.type === "text") console.log("ASSIST", b.type, JSON.stringify(b).slice(0, 450));
      } else if (msg.type === "user") console.log("USER-toolresult", JSON.stringify(msg).slice(0, 450));
      else if (msg.type === "result") {
        resultCount++;
        console.log(`RESULT #${resultCount} is_error=`, msg.is_error, "result=", JSON.stringify(msg.result)?.slice(0, 350));
        if (resultCount === 1) {
          console.log("--- sending TURN 2 prompt into same process ---");
          stream.push(userMsg("Use your Bash tool to run exactly this command: rm /home/dkaary/Documents/Code/claude-GUI/spike/test-cwd/multi-turn.txt — then tell me what happened."));
        } else {
          stream.close();
        }
      }
    }
    console.log("CONSUMER DONE");
  })();

  const timeout = setTimeout(() => { console.log("TIMEOUT 150s"); stream.close(); }, 150000);
  await consumer;
  clearTimeout(timeout);
  console.log("TOTAL canUseTool calls:", calls.length, calls.map((c) => c.toolName).join(","));
  console.log("DONE");
  setTimeout(() => process.exit(0), 500);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
