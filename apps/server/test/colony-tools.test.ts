import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager } from "../src/session-manager.js";
import {
  applySmartEdit,
  createBuiltinToolsExecutor,
  createColonyNativeEngine,
  type ColonyLlmProvider,
} from "../src/colony-engine/index.js";

describe("Colony Engine Tahap 2 — Built-in Coding Tools (100% MIT)", () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    for (const d of tempDirs.splice(0)) {
      await rm(d, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("applySmartEdit mendukung exact, line-trimmed, indent-flexible, dan menolak match ambigu", () => {
    const src = [
      "function greet(name: string) {",
      "    const msg = 'hello ' + name;",
      "    return msg;",
      "}",
      "",
    ].join("\n");

    // 1. Exact match
    const exact = applySmartEdit(src, "    return msg;", "    return msg.toUpperCase();");
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.strategy).toBe("exact");
      expect(exact.content).toContain("return msg.toUpperCase();");
    }

    // 2. Indent-flexible match (model kirim 2 spasi, file asli 4 spasi) -> mempertahankan indent asli!
    const fuzzy = applySmartEdit(
      src,
      "  const msg = 'hello ' + name;\n  return msg;",
      "  const msg = `hi ${name}`;\n  return msg;",
    );
    expect(fuzzy.ok).toBe(true);
    if (fuzzy.ok) {
      expect(fuzzy.content).toContain("    const msg = `hi ${name}`;");
      expect(fuzzy.content).toContain("    return msg;");
    }

    // 3. Ambiguous match tanpa replace_all WAJIB ditolak agar tidak salah timpa
    const dup = "const a = 1;\nconst a = 1;\n";
    const ambig = applySmartEdit(dup, "const a = 1;", "const a = 2;");
    expect(ambig.ok).toBe(false);

    // Dengan replace_all: true -> semua terganti
    const all = applySmartEdit(dup, "const a = 1;", "const a = 2;", true);
    expect(all.ok).toBe(true);
    if (all.ok) {
      expect(all.content).toBe("const a = 2;\nconst a = 2;\n");
    }
  });

  it("Read, LS, Glob, Grep, Write, Edit, MultiEdit (atomik), dan TodoWrite bekerja akurat di workspace", async () => {
    const root = await makeTempDir("colony-tools-fs-");
    await mkdir(join(root, "src"), { recursive: true });
    await mkdir(join(root, "node_modules", "pkg"), { recursive: true });
    await writeFile(join(root, "node_modules", "pkg", "ignored.ts"), "SHOULD_NOT_MATCH\n", "utf8");
    await writeFile(join(root, "bin.dat"), Buffer.from([0x00, 0x01, 0x02, 0xff]));

    const tools = createBuiltinToolsExecutor({ toolOutputDir: join(root, ".tool-out") });
    const ctx = { cwd: root, sessionId: "s1", signal: new AbortController().signal };

    // Write
    const wRes = await tools.execute(
      {
        id: "1",
        name: "Write",
        input: {
          file_path: "src/math.ts",
          content: "export function add(a: number, b: number) {\n  return a + b;\n}\n",
        },
      },
      ctx,
    );
    expect(wRes.isError).toBeFalsy();
    expect(existsSync(join(root, "src/math.ts"))).toBe(true);

    // Read dengan nomor baris & deteksi file biner
    const rRes = await tools.execute({ id: "2", name: "Read", input: { file_path: "src/math.ts", offset: 1, limit: 2 } }, ctx);
    expect(rRes.isError).toBeFalsy();
    expect(rRes.content).toContain("1 | export function add");
    expect(rRes.content).toContain("2 |   return a + b;");

    const rBin = await tools.execute({ id: "3", name: "Read", input: { file_path: "bin.dat" } }, ctx);
    expect(rBin.isError).toBe(true);
    expect(rBin.content.toLowerCase()).toContain("biner");

    // LS & Glob & Grep (mengabaikan node_modules)
    const lsRes = await tools.execute({ id: "4", name: "LS", input: {} }, ctx);
    expect(lsRes.content).toContain("src/");
    expect(lsRes.content).not.toContain("node_modules");

    const globRes = await tools.execute({ id: "5", name: "Glob", input: { pattern: "**/*.ts" } }, ctx);
    expect(globRes.content).toContain("src/math.ts");
    expect(globRes.content).not.toContain("ignored.ts");

    const grepRes = await tools.execute({ id: "6", name: "Grep", input: { pattern: "function add" } }, ctx);
    expect(grepRes.content).toContain("src/math.ts");
    expect(grepRes.content).not.toContain("SHOULD_NOT_MATCH");

    // Edit
    const eRes = await tools.execute(
      {
        id: "7",
        name: "Edit",
        input: { file_path: "src/math.ts", old_string: "return a + b;", new_string: "return a + b + 0;" },
      },
      ctx,
    );
    expect(eRes.isError).toBeFalsy();
    expect(await readFile(join(root, "src/math.ts"), "utf8")).toContain("return a + b + 0;");

    // MultiEdit atomik: jika edit ke-2 gagal, edit ke-1 TIDAK boleh tertulis ke disk!
    const meFail = await tools.execute(
      {
        id: "8",
        name: "MultiEdit",
        input: {
          file_path: "src/math.ts",
          edits: [
            { old_string: "return a + b + 0;", new_string: "return a * b;" },
            { old_string: "NON_EXISTENT_LINE", new_string: "X" },
          ],
        },
      },
      ctx,
    );
    expect(meFail.isError).toBe(true);
    expect(await readFile(join(root, "src/math.ts"), "utf8")).toContain("return a + b + 0;");

    // MultiEdit sukses
    const meOk = await tools.execute(
      {
        id: "9",
        name: "MultiEdit",
        input: {
          file_path: "src/math.ts",
          edits: [
            { old_string: "export function add", new_string: "export function sum" },
            { old_string: "return a + b + 0;", new_string: "return a + b;" },
          ],
        },
      },
      ctx,
    );
    expect(meOk.isError).toBeFalsy();
    const finalMath = await readFile(join(root, "src/math.ts"), "utf8");
    expect(finalMath).toContain("export function sum");
    expect(finalMath).toContain("return a + b;");

    // TodoWrite
    const todoRes = await tools.execute(
      {
        id: "10",
        name: "TodoWrite",
        input: {
          todos: [
            { content: "Tulis math.ts", status: "completed" },
            { content: "Jalankan test", status: "in_progress" },
          ],
        },
      },
      ctx,
    );
    expect(todoRes.isError).toBeFalsy();
    expect(todoRes.content).toContain("1/2");
  });

  it("Bash: truncation output besar ke disk + redaksi secret + abort process-group kill < 1s; WebFetch strip HTML & tolak non-http", async () => {
    const root = await makeTempDir("colony-tools-bash-");
    const outDir = join(root, "tool-output");
    const tools = createBuiltinToolsExecutor({
      toolOutputDir: outDir,
      fetchImpl: async () =>
        new Response("<html><head><style>body{}</style></head><body><h1>Hello Colony</h1><p>Fast &amp; Clean</p></body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    });

    // Output besar + secret -> dipotong & disimpan ke disk dalam keadaan secret ter-redaksi
    const bigRes = await tools.execute(
      {
        id: "b1",
        name: "Bash",
        input: {
          command:
            "node -e 'for (let i = 1; i <= 250; i++) console.log(\"line-\" + i + \" sk-proj-FakeSecretKey1234567890ABCDEF\")'",
        },
      },
      { cwd: root, sessionId: "s1", signal: new AbortController().signal },
    );
    expect(bigRes.isError).toBeFalsy();
    expect(bigRes.content).toContain("omitted");
    expect(bigRes.content).toContain(outDir);
    expect(bigRes.content).not.toContain("sk-proj-FakeSecretKey1234567890ABCDEF");

    // Abort process-group kill cepat (< 1s)
    const abortCtrl = new AbortController();
    const t0 = Date.now();
    const sleepPromise = tools.execute(
      { id: "b2", name: "Bash", input: { command: "sleep 30" } },
      { cwd: root, sessionId: "s1", signal: abortCtrl.signal },
    );
    setTimeout(() => abortCtrl.abort(), 50);
    const abortedRes = await sleepPromise;
    expect(Date.now() - t0).toBeLessThan(1200);
    expect(abortedRes.isError).toBe(true);

    // WebFetch HTML strip + tolak file://
    const webOk = await tools.execute(
      { id: "w1", name: "WebFetch", input: { url: "https://example.com" } },
      { cwd: root, sessionId: "s1", signal: new AbortController().signal },
    );
    expect(webOk.isError).toBeFalsy();
    expect(webOk.content).toContain("Hello Colony");
    expect(webOk.content).not.toContain("<style>");

    const webBad = await tools.execute(
      { id: "w2", name: "WebFetch", input: { url: "file:///etc/passwd" } },
      { cwd: root, sessionId: "s1", signal: new AbortController().signal },
    );
    expect(webBad.isError).toBe(true);
  });

  it("End-to-end: Native Engine + Built-in Tools menulis artifact .md nyata dan otomatis tercatat di SessionManager.listSessionArtifacts", async () => {
    const root = await makeTempDir("colony-tools-e2e-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let step = 0;
    const provider: ColonyLlmProvider = {
      async streamTurn() {
        step += 1;
        if (step === 1) {
          return {
            model: "top-models[1m]",
            stopReason: "tool_use",
            contentBlocks: [
              {
                type: "tool_use",
                id: "tu-doc",
                name: "Write",
                input: {
                  file_path: "PLAN.md",
                  content: "# Colony Engine Plan\n\n- Tahap 2 selesai.\n",
                },
              },
            ],
            toolCalls: [
              {
                id: "tu-doc",
                name: "Write",
                input: {
                  file_path: "PLAN.md",
                  content: "# Colony Engine Plan\n\n- Tahap 2 selesai.\n",
                },
              },
            ],
            usage: { input_tokens: 100, output_tokens: 40 },
          };
        }
        return {
          model: "top-models[1m]",
          stopReason: "end_turn",
          contentBlocks: [{ type: "text", text: "PLAN.md sudah dibuat." }],
          toolCalls: [],
          usage: { input_tokens: 160, output_tokens: 20 },
        };
      },
    };

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: "test-token-e2e-tools",
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    const sessions = new SessionManager({
      config,
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      createEngine: (input, hooks) =>
        createColonyNativeEngine(
          {
            cwd: input.cwd,
            ...(input.model !== undefined ? { model: input.model } : {}),
            ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
          },
          hooks,
          {
            provider,
            tools: createBuiltinToolsExecutor({ toolOutputDir: join(root, "tool-output") }),
          },
        ),
    });

    const { sessionId } = await sessions.startSession({
      cwd: project,
      permissionMode: "bypassPermissions",
    });

    await sessions.sendMessage(sessionId, "Buat PLAN.md");
    await vi.waitFor(
      () => {
        expect(sessions.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
      },
      { timeout: 3000 },
    );

    expect(await readFile(join(project, "PLAN.md"), "utf8")).toContain("Colony Engine Plan");
    const arts = sessions.listSessionArtifacts(sessionId);
    expect(arts.artifacts.length).toBe(1);
    expect(arts.artifacts[0]?.title).toBe("Colony Engine Plan");
    expect(arts.artifacts[0]?.relativePath).toBe("PLAN.md");
  });
});
