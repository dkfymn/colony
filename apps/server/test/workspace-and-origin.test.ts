import { describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { startServer } from "../src/index.js";

const execFileAsync = promisify(execFile);

describe("Origin port:0 fix + workspace/git/files/terminal endpoints", () => {
  it("allows Origin http://127.0.0.1:<actualPort> when booted with port:0 and serves git/files/config/terminal", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "claude-gui-ws-"));
    const token = "test-origin-port0-token";
    const started = await startServer({
      port: 0,
      token,
      allowedRoots: [tmp],
    });
    const origin = `http://127.0.0.1:${String(started.port)}`;
    const hdrs = {
      "x-claude-gui-token": token,
      origin,
      "content-type": "application/json",
    };

    try {
      // 1. POST with browser Origin on dynamic port:0 MUST NOT 403!
      const initRes = await fetch(`${origin}/v1/workspace/git/init`, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({ cwd: tmp }),
      });
      expect(initRes.status).toBe(200);

      // Seed a committed file + modified file + untracked file
      await execFileAsync("git", ["config", "user.email", "test@local"], { cwd: tmp });
      await execFileAsync("git", ["config", "user.name", "Test"], { cwd: tmp });
      await writeFile(join(tmp, "hello.ts"), "export const a = 1;\n", "utf8");
      await execFileAsync("git", ["add", "hello.ts"], { cwd: tmp });
      await execFileAsync("git", ["commit", "-m", "init"], { cwd: tmp });
      await writeFile(join(tmp, "hello.ts"), "export const a = 2;\nexport const b = 3;\n", "utf8");
      await writeFile(join(tmp, "newfile.txt"), "hello new\n", "utf8");

      // 2. Git status & diff
      const statusRes = await fetch(`${origin}/v1/workspace/git/status?cwd=${encodeURIComponent(tmp)}`, {
        headers: hdrs,
      });
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { isGit: boolean; branch?: string; files: Array<{ path: string; status: string }> };
      expect(statusJson.isGit).toBe(true);
      expect(statusJson.branch).toBe("main");
      expect(statusJson.files.some((f) => f.path === "hello.ts" && f.status === "M")).toBe(true);
      expect(statusJson.files.some((f) => f.path === "newfile.txt" && f.status === "?")).toBe(true);

      const diffRes = await fetch(
        `${origin}/v1/workspace/git/diff?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent("hello.ts")}`,
        { headers: hdrs },
      );
      expect(diffRes.status).toBe(200);
      const diffJson = (await diffRes.json()) as { diff: string; additions: number; deletions: number };
      expect(diffJson.diff).toContain("+export const a = 2;");
      expect(diffJson.additions).toBe(2);
      expect(diffJson.deletions).toBe(1);

      // 3. Files tree + file read + traversal rejection
      const filesRes = await fetch(`${origin}/v1/workspace/files?cwd=${encodeURIComponent(tmp)}`, {
        headers: hdrs,
      });
      expect(filesRes.status).toBe(200);
      const filesJson = (await filesRes.json()) as { entries: Array<{ name: string }> };
      expect(filesJson.entries.some((e) => e.name === "hello.ts")).toBe(true);

      const readRes = await fetch(
        `${origin}/v1/workspace/file?cwd=${encodeURIComponent(tmp)}&path=hello.ts`,
        { headers: hdrs },
      );
      expect(readRes.status).toBe(200);
      expect(((await readRes.json()) as { content: string }).content).toContain("export const b = 3;");

      const traversalRes = await fetch(
        `${origin}/v1/workspace/file?cwd=${encodeURIComponent(tmp)}&path=../../etc/passwd`,
        { headers: hdrs },
      );
      expect(traversalRes.status).toBe(403);

      // 4. Real PTY terminal
      const termRes = await fetch(`${origin}/v1/terminals`, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({ cwd: tmp, cols: 80, rows: 24 }),
      });
      expect(termRes.status).toBe(201);
      const { terminalId } = (await termRes.json()) as { terminalId: string };

      const ctrl = new AbortController();
      let output = "";
      const readerTask = (async () => {
        const streamRes = await fetch(`${origin}/v1/terminals/${terminalId}/stream`, {
          headers: hdrs,
          signal: ctrl.signal,
        });
        const reader = streamRes.body?.getReader();
        if (!reader) return;
        const dec = new TextDecoder();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const line of dec.decode(value, { stream: true }).split("\n")) {
            if (!line.startsWith("data:")) continue;
            const ev = JSON.parse(line.slice(5).trim()) as { type: string; data?: string };
            if (ev.type === "data" && ev.data) {
              output += ev.data;
              if (output.includes("PTY_OK_99")) {
                ctrl.abort();
                return;
              }
            }
          }
        }
      })().catch(() => undefined);

      await new Promise((r) => setTimeout(r, 200));
      await fetch(`${origin}/v1/terminals/${terminalId}/input`, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({ data: "echo PTY_OK_99\n" }),
      });
      await Promise.race([readerTask, new Promise((r) => setTimeout(r, 4000))]);
      ctrl.abort();
      expect(output).toContain("PTY_OK_99");

      const closeRes = await fetch(`${origin}/v1/terminals/${terminalId}`, {
        method: "DELETE",
        headers: hdrs,
      });
      expect(closeRes.status).toBe(200);
    } finally {
      await started.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
