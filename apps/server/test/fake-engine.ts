import type { StartSessionInput } from "@claude-gui/shared";
import type {
  EnginePermissionContext,
  PermissionResponder,
  SdkEngine,
} from "../src/sdk-engine.js";
import type { EngineFactory } from "../src/session-manager.js";

/**
 * Fake engine untuk unit test session-manager/app TANPA proses SDK nyata.
 * pushUserText memicu satu permission request; respond yang diterima dari
 * session-manager (lewat onPermissionRequest) dipakai fake untuk mengirim
 * pesan tool_result + result sebagai pesan SDK berikutnya — persis urutan
 * nyata spike7/8, sehingga urutan permission_resolved sebelum result dapat
 * dibuktikan di event log.
 */

export interface FakeEngineInstance {
  engine: SdkEngine;
  input: StartSessionInput;
  pushed: string[];
  stopped: boolean;
  permissionCtx: EnginePermissionContext | null;
  respond: PermissionResponder | null;
  controller: AbortController;
  triggerError: (error: unknown) => void;
  triggerDone: () => void;
}

export interface FakeHarness {
  factory: EngineFactory;
  instances: FakeEngineInstance[];
}

export const FAKE_SESSION_ID = "11111111-2222-4333-8444-555555555555";

export function createFakeHarness(options?: { autoDecision?: "allow" | "deny" }): FakeHarness {
  const instances: FakeEngineInstance[] = [];

  const factory: EngineFactory = (input, hooks) => {
    const controller = new AbortController();
    const instance: FakeEngineInstance = {
      input,
      pushed: [],
      stopped: false,
      permissionCtx: null,
      respond: null,
      controller,
      engine: undefined as unknown as SdkEngine,
      triggerError: (err) => hooks.onError(err),
      triggerDone: () => hooks.onDone(),
    };

    const engine: SdkEngine = {
      start() {
        hooks.onMessage({
          type: "system",
          subtype: "init",
          session_id: FAKE_SESSION_ID,
          cwd: "/fixture/project",
          tools: ["Bash", "Write"],
          model: "fake-model",
        });
      },
      pushUserText(text: string) {
        instance.pushed.push(text);
        const ctx: EnginePermissionContext = {
          toolName: "Write",
          input: { file_path: "/fixture/project/out.txt", content: "isi" },
          toolUseID: "call_fake_1",
          suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }],
          signal: controller.signal,
        };
        instance.permissionCtx = ctx;
        instance.respond = (decision) => {
          hooks.onMessage({
            type: "user",
            message: {
              role: "user",
              content: [
                {
                  type: "tool_result",
                  tool_use_id: "call_fake_1",
                  content: decision.behavior === "allow" ? "ok" : decision.message,
                  ...(decision.behavior === "deny" ? { is_error: true } : {}),
                },
              ],
            },
          });
          hooks.onMessage({
            type: "result",
            subtype: "success",
            session_id: FAKE_SESSION_ID,
            duration_ms: 1,
            duration_api_ms: 1,
            is_error: false,
            num_turns: 1,
            result: "selesai",
            stop_reason: "end_turn",
            total_cost_usd: 0,
            permission_denials: [],
            usage: { input_tokens: 1, output_tokens: 1 },
            modelUsage: {},
          });
        };
        let respondCalled: ReturnType<typeof queueMicrotask> | null = null;
        hooks.onPermissionRequest(ctx, (decision) => {
          respondCalled = queueMicrotask(() => instance.respond?.(decision));
        });
        void respondCalled;
        if (options?.autoDecision !== undefined) {
          const decision =
            options.autoDecision === "allow"
              ? {
                  behavior: "allow" as const,
                  updatedInput: { file_path: "/fixture/project/out.txt", content: "isi" },
                }
              : { behavior: "deny" as const, message: "Ditolak oleh fake." };
          queueMicrotask(() => instance.respond?.(decision));
        }
      },
      stop() {
        instance.stopped = true;
        controller.abort();
      },
    };
    instance.engine = engine;
    instances.push(instance);
    return engine;
  };

  return { factory, instances };
}
