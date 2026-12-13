import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { TerminalCreateResult, TerminalEvent } from "@claude-gui/shared";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import { forbiddenCwdError, notFoundError, validationError } from "./errors.js";

/**
 * Real interactive PTY terminal manager berbasis Python 3 stdlib `pty`.
 * Keuntungan krusial untuk Electron AppImage di Linux:
 * - 100% PTY nyata (shell interaktif, ANSI colors, Ctrl+C, resize TIOCSWINSZ)
 * - ZERO native C++ addon (`node-pty`) -> tidak pernah gagal ABI mismatch
 *   saat `electron-builder` mengemas AppImage dengan `npmRebuild: false`.
 */

const PYTHON_PTY_BRIDGE = `
import fcntl, json, os, pty, select, signal, struct, sys, termios

shell = sys.argv[1]
cols = int(sys.argv[2])
rows = int(sys.argv[3])

pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["COLORTERM"] = "truecolor"
    os.execvp(shell, [shell, "-i"])

def set_size(c, r):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
        os.kill(pid, signal.SIGWINCH)
    except OSError:
        pass

set_size(cols, rows)

stdin_fd = sys.stdin.fileno()
stdout_fd = sys.stdout.fileno()
os.set_blocking(stdin_fd, False)
os.set_blocking(fd, False)
cmd_buf = b""

try:
    while True:
        rlist, _, _ = select.select([fd, stdin_fd], [], [], 0.25)
        if fd in rlist:
            try:
                data = os.read(fd, 8192)
                if not data:
                    break
                os.write(stdout_fd, data)
            except OSError:
                break
        if stdin_fd in rlist:
            try:
                chunk = os.read(stdin_fd, 8192)
                if not chunk:
                    break
                cmd_buf += chunk
                while b"\\n" in cmd_buf:
                    line, cmd_buf = cmd_buf.split(b"\\n", 1)
                    if not line:
                        continue
                    try:
                        msg = json.loads(line.decode("utf-8"))
                        if msg.get("t") == "in":
                            os.write(fd, msg.get("d", "").encode("utf-8"))
                        elif msg.get("t") == "resize":
                            set_size(int(msg.get("c", 80)), int(msg.get("r", 24)))
                    except Exception:
                        pass
            except OSError:
                break
        wpid, status = os.waitpid(pid, os.WNOHANG)
        if wpid == pid:
            break
finally:
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        pass
`;

const MAX_SCROLLBACK_CHARS = 32_768;

interface TerminalRecord {
  terminalId: string;
  cwd: string;
  shell: string;
  child: ChildProcess;
  scrollback: string;
  exited: boolean;
  exitCode: number | null;
  listeners: Set<(ev: TerminalEvent) => void>;
}

export class TerminalManager {
  private readonly terminals = new Map<string, TerminalRecord>();
  private readonly config: ServerConfig;

  constructor(config: ServerConfig) {
    this.config = config;
  }

  async createTerminal(input: { cwd: string; cols?: number; rows?: number }): Promise<TerminalCreateResult> {
    const resolved = resolve(input.cwd);
    if (!isPathUnderRoots(resolved, this.config.allowedRoots)) {
      throw forbiddenCwdError(`cwd di luar allowed roots: ${input.cwd}`);
    }
    try {
      if (!(await stat(resolved)).isDirectory()) {
        throw validationError(`Bukan direktori: ${input.cwd}`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "ApiError") throw err;
      throw validationError(`Direktori tidak ditemukan: ${input.cwd}`);
    }

    const shell = process.env["SHELL"] && process.env["SHELL"].trim() !== "" ? process.env["SHELL"] : "/bin/bash";
    const cols = Math.max(20, Math.min(400, Math.round(input.cols ?? 100)));
    const rows = Math.max(5, Math.min(120, Math.round(input.rows ?? 24)));
    const terminalId = randomUUID();

    const env = { ...process.env };
    const extraPath = `${homedir()}/.local/bin:/usr/local/bin`;
    env["PATH"] = env["PATH"] ? `${extraPath}:${env["PATH"]}` : extraPath;

    const child = spawn("python3", ["-u", "-c", PYTHON_PTY_BRIDGE, shell, String(cols), String(rows)], {
      cwd: resolved,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const record: TerminalRecord = {
      terminalId,
      cwd: resolved,
      shell,
      child,
      scrollback: "",
      exited: false,
      exitCode: null,
      listeners: new Set(),
    };

    const emit = (ev: TerminalEvent) => {
      if (ev.type === "data") {
        record.scrollback += ev.data;
        if (record.scrollback.length > MAX_SCROLLBACK_CHARS) {
          record.scrollback = record.scrollback.slice(record.scrollback.length - MAX_SCROLLBACK_CHARS);
        }
      }
      for (const listener of [...record.listeners]) {
        try {
          listener(ev);
        } catch {
          // abaikan listener tertutup
        }
      }
    };

    child.stdout?.on("data", (buf: Buffer) => {
      emit({ type: "data", data: buf.toString("utf8") });
    });
    child.stderr?.on("data", (buf: Buffer) => {
      emit({ type: "data", data: buf.toString("utf8") });
    });
    child.on("exit", (code) => {
      record.exited = true;
      record.exitCode = code;
      emit({ type: "exit", code });
    });
    child.on("error", (err) => {
      record.exited = true;
      emit({ type: "data", data: `\r\n[terminal error: ${err.message}]\r\n` });
      emit({ type: "exit", code: 1 });
    });

    this.terminals.set(terminalId, record);
    return { terminalId, cwd: resolved, shell };
  }

  subscribe(terminalId: string, handler: (ev: TerminalEvent) => void): () => void {
    const record = this.getRecord(terminalId);
    if (record.scrollback.length > 0) {
      handler({ type: "data", data: record.scrollback });
    }
    if (record.exited) {
      handler({ type: "exit", code: record.exitCode });
    }
    record.listeners.add(handler);
    return () => {
      record.listeners.delete(handler);
    };
  }

  writeInput(terminalId: string, data: string): { ok: boolean } {
    const record = this.getRecord(terminalId);
    if (record.exited || !record.child.stdin || record.child.stdin.destroyed) {
      return { ok: false };
    }
    record.child.stdin.write(`${JSON.stringify({ t: "in", d: data })}\n`);
    return { ok: true };
  }

  resize(terminalId: string, cols: number, rows: number): { ok: boolean } {
    const record = this.getRecord(terminalId);
    if (record.exited || !record.child.stdin || record.child.stdin.destroyed) {
      return { ok: false };
    }
    const c = Math.max(20, Math.min(400, Math.round(cols)));
    const r = Math.max(5, Math.min(120, Math.round(rows)));
    record.child.stdin.write(`${JSON.stringify({ t: "resize", c, r })}\n`);
    return { ok: true };
  }

  closeTerminal(terminalId: string): { closed: boolean } {
    const record = this.terminals.get(terminalId);
    if (!record) return { closed: true };
    this.terminals.delete(terminalId);
    record.listeners.clear();
    if (!record.exited) {
      try {
        record.child.kill("SIGTERM");
      } catch {
        // abaikan
      }
    }
    return { closed: true };
  }

  closeAll(): void {
    for (const id of [...this.terminals.keys()]) {
      this.closeTerminal(id);
    }
  }

  /** Ambil output scrollback terminal terbaru (ANSI dibersihkan) untuk referensi @terminal-last. */
  getLastOutput(cwd?: string, maxChars = 24_000): { output: string; truncated: boolean } {
    const resolved = cwd ? resolve(cwd) : undefined;
    const all = [...this.terminals.values()];
    const matching = resolved ? all.filter((t) => resolve(t.cwd) === resolved) : all;
    const target = matching[matching.length - 1] ?? all[all.length - 1];
    if (!target || !target.scrollback) {
      return { output: "", truncated: false };
    }
    // Strip ANSI CSI/OSC escape codes agar bersih di konteks model
    const stripped = target.scrollback
      // eslint-disable-next-line no-control-regex
      .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, "")
      // eslint-disable-next-line no-control-regex
      .replace(/\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g, "")
      .replace(/\r/g, "");
    if (stripped.length > maxChars) {
      return { output: stripped.slice(stripped.length - maxChars), truncated: true };
    }
    return { output: stripped, truncated: false };
  }

  private getRecord(terminalId: string): TerminalRecord {
    const record = this.terminals.get(terminalId);
    if (!record) throw notFoundError(`Terminal tidak ditemukan: ${terminalId}`);
    return record;
  }
}
