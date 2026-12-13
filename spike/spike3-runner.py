#!/usr/bin/env python3
"""Spike 3 runner: spawn claude with --permission-prompts host, capture control events, auto-allow can_use_tool."""
import subprocess, json, sys, threading, time

cwd = "/home/dkaary/Documents/Code/claude-GUI/spike"
out = open("spike3-ndjson.out", "w")
err = open("spike3-stderr.log", "w")

proc = subprocess.Popen(
    ["claude", "--print", "--input-format", "stream-json", "--output-format", "stream-json",
     "--verbose", "--include-partial-messages", "--replay-user-messages",
     "--permission-prompts", "host", "--permission-mode", "manual", "--model", "sonnet"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=err,
    cwd=cwd, text=True, bufsize=1,
)

def send(obj):
    line = json.dumps(obj) + "\n"
    print(">>> SEND", line[:800], flush=True)
    proc.stdin.write(line)
    proc.stdin.flush()

send({"type": "user", "message": {"role": "user", "content": [
    {"type": "text", "text": "Run the shell command `echo SPIKE_BASH_OK` using your Bash tool, then reply with the output."}]}})

def handle_control(d, raw):
    sub = d.get("subtype", "")
    req = d.get("request", {}) or {}
    rtype = req.get("subtype", "")
    conn = req.get("tool_use_id") or d.get("request_id") or ""
    print(f"<<< CONTROL subtype={sub} req_subtype={rtype} tool_use_id={conn} raw={raw[:900]}", flush=True)
    if sub == "can_use_tool":
        rid = d.get("request_id")
        tool = req.get("tool_name")
        tool_input = req.get("input")
        print(f"    PERMISSION REQUEST id={rid} tool={tool} input={json.dumps(tool_input)[:500]}", flush=True)
        ToolUseID = req.get("tool_use_id")
        resp = {"type": "control_response", "response": {
            "subtype": "success", "request_id": rid,
            "permission_suggestion": {"type": "addRules", "rules": [{"toolName": tool, "ruleContent": ""}], "behavior": "allow", "destination": "session"},
            "response": {"behavior": "allow", "updatedInput": tool_input, "toolUseID": ToolUseID}}}
        # Some versions expect: {"type":"control_response","response":{"subtype":"success","request_id":...,"response":{...}}}
        alt = {"type": "control_response", "response": {"subtype": "success", "request_id": rid, "response": {"behavior": "allow", "updatedInput": tool_input}}}
        print("    SENDING allow response (primary shape)", flush=True)
        send(resp)
        print("    SENDING alt response too (harmless duplicate if ignored)", flush=True)
        # send(alt)  # commented: only send one, we will see which works
    elif sub == "interrupt":
        pass
    elif "error" in sub:
        print("    CONTROL ERROR", raw[:600], flush=True)

deadline = time.time() + 90
done_event = threading.Event()
while time.time() < deadline:
    line = proc.stdout.readline()
    if not line:
        break
    out.write(line); out.flush()
    s = line.strip()
    if not s:
        continue
    try:
        d = json.loads(s)
    except Exception:
        print("BADLINE", s[:200], flush=True)
        continue
    t = d.get("type")
    if t == "control_request":
        handle_control(d, s)
    elif t == "result":
        print("<<< RESULT is_error=", d.get("is_error"), "result=", json.dumps(d.get("result"))[:200], flush=True)
        done_event.set()
        break
    elif t == "system":
        print("<<< SYSTEM", d.get("subtype"), flush=True)
    elif t == "assistant":
        for b in d.get("message", {}).get("content", []):
            print("<<< ASSIST", b.get("type"), json.dumps(b)[:400], flush=True)
    elif t == "user":
        print("<<< USER", json.dumps(d)[:400], flush=True)

try:
    proc.stdin.close()
except Exception:
    pass
time.sleep(1)
try:
    proc.terminate()
except Exception:
    pass
try:
    proc.wait(timeout=5)
except Exception:
    proc.kill()
out.close(); err.close()
print("RUNNER DONE exit=", proc.returncode, flush=True)
