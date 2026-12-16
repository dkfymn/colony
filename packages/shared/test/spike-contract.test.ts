import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  isSpikeCanUseToolRecord,
  parseCliEvent,
  parseCliEventLine,
  parseCliEventLines,
  parsePermissionRequestPayload,
  permissionDecisionSchema,
  permissionRequestPayloadSchema,
  respondPermissionInputSchema,
  sessionEventEnvelopeSchema,
  sessionSummarySchema,
  type CliEvent,
} from "@claude-gui/shared";

/**
 * Test kontrak Fase 1 terhadap sampel NDJSON nyata Fase 0.
 * Path spike/ di-resolusi relatif terhadap root repo dari file test ini,
 * sehingga test tetap jalan dari direktori kerja mana pun di repo.
 */

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(testDir, "..", "..", "..");
const spikeDir = join(repoRoot, "spike");

function readSpike(file: string): string {
  const path = join(spikeDir, file);
  expect(existsSync(path), `sampel tidak ditemukan: ${path}`).toBe(true);
  return readFileSync(path, "utf8");
}

function loadLines(file: string): { line: string; index: number }[] {
  return readSpike(file)
    .split(/\r?\n/)
    .map((line, index) => ({ line: line.trim(), index }))
    .filter((entry) => entry.line !== "");
}

function parseFile(file: string): CliEvent[] {
  return parseCliEventLines(readSpike(file));
}

function rawObjects(file: string): Record<string, unknown>[] {
  return loadLines(file).map(
    (entry) => JSON.parse(entry.line) as Record<string, unknown>,
  );
}

describe("sampel spike1-ndjson.out (text only, mode manual)", () => {
  const events = parseFile("spike1-ndjson.out");

  it("memuat system/init dengan permissionMode selalu default", () => {
    const init = events.find((e) => e.type === "system" && e.subtype === "init");
    expect(init).toBeDefined();
    if (init?.type !== "system" || init.subtype !== "init") {
      throw new Error("init tidak ter-parse sebagai system/init");
    }
    expect(init.cwd).toContain("claude-GUI");
    expect(init.model).toBeTruthy();
    expect(init.permissionMode).toBe("default");
    expect(init.tools.length).toBeGreaterThan(0);
    expect(init.session_id).toBeTruthy();
  });

  it("memuat system/status requesting", () => {
    const status = events.find(
      (e) => e.type === "system" && e.subtype === "status",
    );
    expect(status?.type).toBe("system");
    if (status?.type === "system" && status.subtype === "status") {
      expect(status.status).toBe("requesting");
    }
  });

  it("memuat user replay dengan isReplay:true", () => {
    const user = events.find((e) => e.type === "user");
    expect(user?.type).toBe("user");
    if (user?.type === "user") {
      expect(user.isReplay).toBe(true);
      const first = user.message.content[0];
      expect(first?.type).toBe("text");
    }
  });

  it("memuat stream_event lengkap: message_start, content_block_start/delta/stop, message_delta/stop", () => {
    const streamTypes = events
      .filter((e) => e.type === "stream_event")
      .map((e) => (e.type === "stream_event" ? e.event.type : ""));
    expect(streamTypes).toContain("message_start");
    expect(streamTypes).toContain("content_block_start");
    expect(streamTypes).toContain("content_block_delta");
    expect(streamTypes).toContain("content_block_stop");
    expect(streamTypes).toContain("message_delta");
    expect(streamTypes).toContain("message_stop");
  });

  it("message_start membawa message dengan model aktual (bukan alias)", () => {
    const start = events.find(
      (e) =>
        e.type === "stream_event" && e.event.type === "message_start",
    );
    expect(start?.type).toBe("stream_event");
    if (start?.type === "stream_event" && start.event.type === "message_start") {
      expect(start.event.message.model).toBeTruthy();
      expect(start.event.message.id).toBeTruthy();
    }
  });

  it("text_delta membawa potongan teks", () => {
    const delta = events.find(
      (e) =>
        e.type === "stream_event" &&
        e.event.type === "content_block_delta" &&
        e.event.delta.type === "text_delta",
    );
    expect(delta).toBeDefined();
  });

  it("message_delta membawa stop_reason end_turn dan usage", () => {
    const delta = events.find(
      (e) =>
        e.type === "stream_event" && e.event.type === "message_delta",
    );
    if (delta?.type === "stream_event" && delta.event.type === "message_delta") {
      expect(delta.event.delta.stop_reason).toBe("end_turn");
      expect(delta.event.usage?.input_tokens).toBeGreaterThan(0);
    } else {
      throw new Error("message_delta tidak ditemukan");
    }
  });

  it("memuat assistant dan result/success", () => {
    const assistant = events.find((e) => e.type === "assistant");
    expect(assistant?.type).toBe("assistant");
    const result = events.find((e) => e.type === "result");
    if (result?.type === "result") {
      expect(result.subtype).toBe("success");
      expect(result.is_error).toBe(false);
      expect(result.stop_reason).toBe("end_turn");
      expect(result.usage?.input_tokens).toBeGreaterThan(0);
      expect(result.modelUsage).toBeDefined();
    } else {
      throw new Error("result tidak ditemukan");
    }
  });
});

describe("sampel spike2-ndjson.out (Read tool)", () => {
  const events = parseFile("spike2-ndjson.out");

  it("tool_use pada content_block_start membawa id dan nama Read", () => {
    const start = events.find(
      (e) =>
        e.type === "stream_event" &&
        e.event.type === "content_block_start" &&
        e.event.content_block.type === "tool_use",
    );
    if (
      start?.type === "stream_event" &&
      start.event.type === "content_block_start" &&
      start.event.content_block.type === "tool_use"
    ) {
      expect(start.event.content_block.name).toBe("Read");
      expect(start.event.content_block.id).toBeTruthy();
    } else {
      throw new Error("content_block_start tool_use tidak ditemukan");
    }
  });

  it("memuat input_json_delta untuk argumen tool", () => {
    const has = events.some(
      (e) =>
        e.type === "stream_event" &&
        e.event.type === "content_block_delta" &&
        e.event.delta.type === "input_json_delta",
    );
    expect(has).toBe(true);
  });

  it("assistant message content memuat blok tool_use Read", () => {
    const assistant = events.find(
      (e) =>
        e.type === "assistant" &&
        e.message.content.some((b) => b.type === "tool_use" && b.name === "Read"),
    );
    expect(assistant).toBeDefined();
  });

  it("user tool_result membawa tool_use_result.file dengan filePath/content/numLines", () => {
    const user = events.find(
      (e) =>
        e.type === "user" &&
        e.message.content.some((b) => b.type === "tool_result"),
    );
    expect(user?.type).toBe("user");
    if (user?.type === "user") {
      const block = user.message.content[0];
      expect(block?.type).toBe("tool_result");
      const result = user.tool_use_result;
      expect(result).toBeDefined();
      if (typeof result === "object" && result !== null && !Array.isArray(result)) {
        const file = result["file"];
        expect(file).toBeDefined();
        if (typeof file === "object" && file !== null && !Array.isArray(file)) {
          expect(String(file["filePath"] ?? "")).toContain("sample.txt");
          expect(typeof file["content"]).toBe("string");
          expect(typeof file["numLines"]).toBe("number");
        }
      } else {
        throw new Error("tool_use_result bukan objek");
      }
    }
  });
});

describe("sampel spike8-sdk.out (SDK multi-turn: Write allow, Bash rm deny)", () => {
  const events = parseFile("spike8-sdk.out");
  const raws = rawObjects("spike8-sdk.out");

  it("memuat 2 result/success (multi-turn satu proses)", () => {
    const results = events.filter((e) => e.type === "result");
    expect(results.length).toBe(2);
  });

  it("memuat system/thinking_tokens", () => {
    const tt = events.find(
      (e) => e.type === "system" && e.subtype === "thinking_tokens",
    );
    expect(tt?.type).toBe("system");
    if (tt?.type === "system" && tt.subtype === "thinking_tokens") {
      expect(typeof tt.estimated_tokens).toBe("number");
    }
  });

  it("memuat system/commands_changed dengan commands", () => {
    const cc = events.find(
      (e) => e.type === "system" && e.subtype === "commands_changed",
    );
    if (cc?.type === "system" && cc.subtype === "commands_changed") {
      expect(cc.commands.length).toBeGreaterThan(0);
      expect(cc.commands[0]?.name).toBeTruthy();
    } else {
      throw new Error("commands_changed tidak ditemukan / tidak ter-parse");
    }
  });

  it("memuat thinking_delta dan blok thinking", () => {
    const hasDelta = events.some(
      (e) =>
        e.type === "stream_event" &&
        e.event.type === "content_block_delta" &&
        e.event.delta.type === "thinking_delta",
    );
    expect(hasDelta).toBe(true);
    const hasBlock = events.some(
      (e) =>
        e.type === "assistant" &&
        e.message.content.some((b) => b.type === "thinking"),
    );
    expect(hasBlock).toBe(true);
  });

  it("record __spike_can_use_tool pertama (Write) menjadi PermissionRequestPayload valid", () => {
    const rec = raws.find((r) => isSpikeCanUseToolRecord(r));
    expect(rec).toBeDefined();
    const payload = parsePermissionRequestPayload(rec);
    expect(payload).toBeDefined();
    expect(payload?.toolName).toBe("Write");
    expect(payload?.toolUseID).toBeTruthy();
    expect(payload?.input["file_path"]).toContain("multi-turn.txt");
    expect(payload?.suggestions[0]?.type).toBe("setMode");
  });

  it("record __spike_can_use_tool Bash memuat union suggestion 3 anggota persis sampel", () => {
    const rec = raws.find(
      (r) => isSpikeCanUseToolRecord(r) && r["toolName"] === "Bash",
    );
    expect(rec).toBeDefined();
    const payload = parsePermissionRequestPayload(rec);
    expect(payload?.toolName).toBe("Bash");
    const types = (payload?.suggestions ?? []).map((s) => s.type);
    expect(types).toContain("addRules");
    expect(types).toContain("addDirectories");
    expect(types).toContain("setMode");

    const addRules = payload?.suggestions.find((s) => s.type === "addRules");
    if (addRules?.type === "addRules") {
      expect(addRules.behavior).toBe("allow");
      expect(addRules.destination).toBe("localSettings");
      expect(addRules.rules[0]?.toolName).toBe("Bash");
      expect(String(addRules.rules[0]?.ruleContent ?? "")).toContain("rm ");
    }
    const addDirs = payload?.suggestions.find(
      (s) => s.type === "addDirectories",
    );
    if (addDirs?.type === "addDirectories") {
      expect(addDirs.directories.length).toBeGreaterThan(0);
      expect(addDirs.destination).toBe("session");
    }
    const setMode = payload?.suggestions.find((s) => s.type === "setMode");
    if (setMode?.type === "setMode") {
      expect(setMode.mode).toBe("acceptEdits");
      expect(setMode.destination).toBe("session");
    }
  });

  it("schema payload menerima bentuk context callback SDK lengkap", () => {
    const parsed = permissionRequestPayloadSchema.safeParse({
      toolName: "Bash",
      input: { command: "ls" },
      toolUseID: "call_123",
      suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }],
      title: "Bash command",
      displayName: "Bash",
      description: "Run ls",
      blockedPath: "/tmp/x",
      defaultToNo: false,
      suppressAlwaysAllowRule: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("PermissionDecision allow/deny sesuai kontrak", () => {
    expect(
      permissionDecisionSchema.safeParse({
        behavior: "allow",
        updatedInput: { command: "ls" },
      }).success,
    ).toBe(true);
    expect(
      permissionDecisionSchema.safeParse({
        behavior: "allow",
        updatedPermissions: [
          { type: "setMode", mode: "acceptEdits", destination: "session" },
        ],
      }).success,
    ).toBe(true);
    expect(
      permissionDecisionSchema.safeParse({ behavior: "deny", message: "no" })
        .success,
    ).toBe(true);
    expect(
      permissionDecisionSchema.safeParse({ behavior: "deny" }).success,
    ).toBe(false);
  });
});

describe("sampel spike7-sdk.out (SDK Write auto-allow)", () => {
  it("record can_use_tool Write ter-parse sebagai payload izin", () => {
    const raws = rawObjects("spike7-sdk.out");
    const rec = raws.find((r) => isSpikeCanUseToolRecord(r));
    const payload = parsePermissionRequestPayload(rec);
    expect(payload?.toolName).toBe("Write");
    expect(payload?.suggestions[0]?.type).toBe("setMode");
  });

  it("system/init spike7 tetap ter-parse", () => {
    const events = parseFile("spike7-sdk.out");
    const init = events.find((e) => e.type === "system" && e.subtype === "init");
    expect(init?.type).toBe("system");
  });
});

describe("sampel spike4-ndjson.out (permission_denied jalur raw CLI)", () => {
  it("memuat system/permission_denied dengan tool_name Write", () => {
    const events = parseFile("spike4-ndjson.out");
    const denied = events.find(
      (e) => e.type === "system" && e.subtype === "permission_denied",
    );
    if (
      denied?.type === "system" &&
      denied.subtype === "permission_denied"
    ) {
      expect(denied.tool_name).toBe("Write");
      expect(denied.tool_use_id).toBeTruthy();
    } else {
      throw new Error("permission_denied tidak ditemukan");
    }
  });

  it("tool_result error hadir setelah permission_denied", () => {
    const events = parseFile("spike4-ndjson.out");
    const hasError = events.some(
      (e) =>
        e.type === "user" &&
        e.message.content.some(
          (b) => b.type === "tool_result" && b.is_error === true,
        ),
    );
    expect(hasError).toBe(true);
  });
});

describe("parser defensif: tidak pernah crash", () => {
  it("event tak dikenal menjadi unknown raw dengan type_raw/subtype_raw", () => {
    const event = parseCliEventLine(
      JSON.stringify({ type: "brand_new_event", subtype: "future", x: 1 }),
    );
    expect(event.type).toBe("unknown");
    if (event.type === "unknown") {
      expect(event.type_raw).toBe("brand_new_event");
      expect(event.subtype_raw).toBe("future");
    }
  });

  it("subsystem tak dikenal menjadi unknown raw", () => {
    const event = parseCliEvent({
      type: "system",
      subtype: "api_retry",
      error: "rate limited",
    });
    expect(event.type).toBe("unknown");
  });

  it("control_response menjadi unknown raw (tidak crash)", () => {
    const event = parseCliEventLine(
      JSON.stringify({
        type: "control_response",
        response: { subtype: "success" },
      }),
    );
    expect(event.type).toBe("unknown");
  });

  it("baris bukan JSON menjadi unknown raw berisi string baris", () => {
    const event = parseCliEventLine("[claude-code:unrecognized_model] {...}");
    expect(event.type).toBe("unknown");
    if (event.type === "unknown") {
      expect(String(event.raw)).toContain("unrecognized_model");
    }
  });

  it("nilai non-objek menjadi unknown raw", () => {
    expect(parseCliEvent(42).type).toBe("unknown");
    expect(parseCliEvent("halo").type).toBe("unknown");
    expect(parseCliEvent(null).type).toBe("unknown");
    expect(parseCliEvent(undefined).type).toBe("unknown");
  });

  it("result dengan api_error_status numerik (mis. 404/429 dari Claude CLI) tetap diurai sebagai result, bukan unknown", () => {
    const event = parseCliEvent({
      type: "result",
      subtype: "success",
      is_error: true,
      api_error_status: 404,
      terminal_reason: "api_error",
      result: "There's an issue with the selected model.",
      duration_ms: 63,
    });
    expect(event.type).toBe("result");
    if (event.type === "result") {
      expect(event.is_error).toBe(true);
      expect(event.api_error_status).toBe(404);
    }
  });

  it("seluruh baris spike1 + spike2 lolos parser tanpa unknown tak terduga", () => {
    for (const file of ["spike1-ndjson.out", "spike2-ndjson.out"]) {
      const events = parseFile(file);
      const unknown = events.filter((e) => e.type === "unknown");
      expect(
        unknown.length,
        `${file} menghasilkan ${unknown.length} unknown`,
      ).toBe(0);
    }
  });

  it("seluruh baris spike8 selain record spike tidak menghasilkan unknown", () => {
    const events = parseFile("spike8-sdk.out");
    const unknownCli = events.filter(
      (e) =>
        e.type === "unknown" &&
        !(typeof e.raw === "object" && e.raw !== null && !Array.isArray(e.raw) &&
          (e.raw as Record<string, unknown>)["type"] === "__spike_can_use_tool"),
    );
    expect(unknownCli.length).toBe(0);
  });
});

describe("batas client: envelope permission live + validasi tangguh", () => {
  // Contoh nyata Write dari spike7-sdk.out (__spike_can_use_tool).
  const spike7Payload = {
    toolName: "Write",
    input: {
      file_path: "/home/dkaary/Documents/Code/claude-GUI/spike/test-cwd/edit-sdk2.txt",
      content: "sdk allowed",
    },
    toolUseID: "call_01a26ad667a577c28c9dd2f6d1b18031",
    suggestions: [
      { type: "setMode", mode: "acceptEdits", destination: "session" },
    ],
  };

  it("schema envelope menerima permission_requested dengan payload Write lengkap (spike7)", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 7,
      event: { type: "permission_requested", payload: spike7Payload },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.event.type === "permission_requested") {
      expect(parsed.data.event.payload.toolName).toBe("Write");
      expect(parsed.data.event.payload.toolUseID).toBe(
        "call_01a26ad667a577c28c9dd2f6d1b18031",
      );
      expect(parsed.data.event.payload.suggestions[0]?.type).toBe("setMode");
    }
  });

  it("schema envelope MENOLAK permission_requested tanpa toolUseID", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 8,
      event: {
        type: "permission_requested",
        payload: {
          toolName: "Write",
          input: { file_path: "/tmp/x.txt", content: "isi" },
          suggestions: [],
        },
      },
    });
    expect(parsed.success).toBe(false);
  });

  it("schema envelope MENOLAK suggestion dengan type tak dikenal", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 9,
      event: {
        type: "permission_requested",
        payload: {
          ...spike7Payload,
          suggestions: [
            { type: "suggestionAjaib", mode: "acceptEdits", destination: "session" },
          ],
        },
      },
    });
    expect(parsed.success).toBe(false);
  });

  it("respondPermission menerima allow dengan updatedPermissions (echo suggestion)", () => {
    const parsed = respondPermissionInputSchema.safeParse({
      sessionId: "sesi-uji",
      toolUseID: "call_01a26ad667a577c28c9dd2f6d1b18031",
      decision: {
        behavior: "allow",
        updatedPermissions: [
          { type: "setMode", mode: "acceptEdits", destination: "session" },
        ],
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("respondPermission menerima deny dengan message", () => {
    const parsed = respondPermissionInputSchema.safeParse({
      sessionId: "sesi-uji",
      toolUseID: "call_01a26ad667a577c28c9dd2f6d1b18031",
      decision: { behavior: "deny", message: "Jangan tulis berkas itu." },
    });
    expect(parsed.success).toBe(true);
  });

  it("respondPermission MENOLAK deny tanpa message", () => {
    const parsed = respondPermissionInputSchema.safeParse({
      sessionId: "sesi-uji",
      toolUseID: "call_01a26ad667a577c28c9dd2f6d1b18031",
      decision: { behavior: "deny" },
    });
    expect(parsed.success).toBe(false);
  });

  it("respondPermission MENOLAK behavior tak dikenal", () => {
    const parsed = respondPermissionInputSchema.safeParse({
      sessionId: "sesi-uji",
      toolUseID: "call_01a26ad667a577c28c9dd2f6d1b18031",
      decision: { behavior: "maybe" },
    });
    expect(parsed.success).toBe(false);
  });

  it("sessionSummary menerima pendingPermission payload lengkap", () => {
    const parsed = sessionSummarySchema.safeParse({
      sessionId: "sesi-uji",
      cwd: "/tmp/proyek-uji",
      status: "waiting_approval",
      pendingPermission: spike7Payload,
    });
    expect(parsed.success).toBe(true);
  });

  it("sessionSummary MENOLAK pendingPermission objek kosong {}", () => {
    const parsed = sessionSummarySchema.safeParse({
      sessionId: "sesi-uji",
      cwd: "/tmp/proyek-uji",
      status: "waiting_approval",
      pendingPermission: {},
    });
    expect(parsed.success).toBe(false);
  });

  it("envelope CliEvent biasa (result/success dari spike1) tetap lolos schema envelope", () => {
    const events = parseFile("spike1-ndjson.out");
    const result = events.find((e) => e.type === "result");
    expect(result?.type).toBe("result");
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 42,
      event: result,
    });
    expect(parsed.success).toBe(true);
  });
});

describe("envelope permission_resolved (terminal kanonis kartu izin)", () => {
  const toolUseID = "call_01a26ad667a577c28c9dd2f6d1b18031";

  it("schema envelope menerima permission_resolved allow", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 11,
      event: {
        type: "permission_resolved",
        toolUseID,
        decision: {
          behavior: "allow",
          updatedPermissions: [
            { type: "setMode", mode: "acceptEdits", destination: "session" },
          ],
        },
      },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.event.type === "permission_resolved") {
      expect(parsed.data.event.toolUseID).toBe(toolUseID);
      expect(parsed.data.event.decision.behavior).toBe("allow");
    }
  });

  it("schema envelope menerima permission_resolved deny dengan message", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 12,
      event: {
        type: "permission_resolved",
        toolUseID,
        decision: { behavior: "deny", message: "Ditolak oleh pengguna." },
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("schema envelope MENOLAK permission_resolved tanpa toolUseID", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 13,
      event: {
        type: "permission_resolved",
        decision: { behavior: "allow" },
      },
    });
    expect(parsed.success).toBe(false);
  });

  it("schema envelope MENOLAK permission_resolved deny tanpa message", () => {
    const parsed = sessionEventEnvelopeSchema.safeParse({
      sessionId: "sesi-uji",
      seq: 14,
      event: {
        type: "permission_resolved",
        toolUseID,
        decision: { behavior: "deny" },
      },
    });
    expect(parsed.success).toBe(false);
  });
});
