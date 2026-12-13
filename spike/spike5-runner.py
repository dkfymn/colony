#!/usr/bin/env python3
"""Spike5: send initialize control_request handshake before user message, then can_use_tool allow."""
import subprocess, json, sys, time, uuid

PROMPT = sys.argv[1] if len(sys.argv) > 1 else "Write file test-cwd/editme2.txt with content exactly: spike5 allowed"
MODE = sys.argv[2] if len(sys.argv) > 2 else "manual"
OUTNAME = sys.argv[3] if len(sys.argv) > 3 else "spike5-ndjson.out"

cwd = "/home/dkaary/Documents/Code/claude-GUI/spike"
out = open(OUTNAME, "w")
err = open(OUTNAME.replace("ndjson.out", "stderr.log"), "w")

proc = subprocess.Popen(
    ["claude", "--print", "--input-format", "stream-json", "--output-format", "stream-json",
     "--verbose", "--include-partial-messages", "--replay-user-messages",
     "--permission-prompts", "host", "--permission-mode", MODE, "--model", "sonnet"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=err,
    cwd=cwd, text=True, bufsize=1,
)

def send(obj, label=""):
    line = json.dumps(obj) + "\n"
    print(f">>> SEND {label}", line[:1200], flush=True)
    proc.stdin.write(line); proc.stdin.flush()

init_id = "req_init_" + uuid.uuid4().hex[:8]
send({"type": "control_request", "request_id": init_id,
      "request": {"subtype": "initialize", "systemPrompt": None, "appendSystemPrompt": None}},
     "initialize")

send({"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": PROMPT}]}}, "user")

def handle_control(d, raw):
    sub = d.get("subtype", "")
    req = d.get("request", {}) or {}
    rtype = req.get("subtype", "")
    print(f"<<< CONTROL subtype={sub} req_subtype={rtype} raw={raw[:1500]}", flush=True)
    if rtype == "can_use_tool":
        rid = d.get("request_id") or req.get("request_id")
        tool_input = req.get("input")
        resp = {"type": "control_response", "response": {
            "subtype": "success", "request_id": rid,
            "response": {"behavior": "allow", "updatedInput": tool_input}}}
        print("    SENDING allow shape-A", flush=True)
        send(resp, "allow-A")
    elif rtype == "initialize":
        print("    (initialize echoed in stdout request?)", flush=True)

deadline = time.time() + 100
while time.time() < deadline:
    line = proc.stdout.readline()
    if not line:
        print("<<< EOF stdout", flush=True); break
    out.write(line); out.flush()
    s = line.strip()
    if not s: continue
    try:
        d = json.loads(s)
    except Exception:
        print("BADLINE", s[:300], flush=True); continue
    t = d.get("type")
    if t == "control_request":
        handle_control(d, s)
    elif t == "control_response":
        print("<<< CONTROL_RESPONSE", s[:1000], flush=True)
    elif t == "result":
        print("<<< RESULT is_error=", d.get("is_error"), "result=", json.dumps(d.get("result"))[:300], flush=True)
        break
    elif t == "system":
        print("<<< SYSTEM", d.get("subtype"), "tool=", d.get("tool_name"), "permMode=", d.get("permissionMode"), flush=True)
    elif t == "assistant":
        for b in d.get("message", {}).get("content", []):
            print("<<< ASSIST", b.get("type"), json.dumps(b)[:500], flush=True)
    elif t == "user":
        print("<<< USER", json.dumps(d)[:500], flush=True)
    else:
        print("<<<", t, json.dumps(d)[:250], flush=True)

try: proc.stdin.close()
except Exception: pass
time.sleep(1)
try: proc.terminate()
except Exception: pass
try: proc.wait(timeout=5)
except Exception: proc.kill()
out.close(); err.close()
print("RUNNER DONE exit=", proc.returncode, flush=True)
