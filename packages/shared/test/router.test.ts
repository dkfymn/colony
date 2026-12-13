import { describe, expect, it } from "vitest";
import {
  listModelsResultSchema,
  routerStatusSchema,
  updateRouterAliasesInputSchema,
  updateRouterAliasesResultSchema,
} from "@claude-gui/shared";

/**
 * Test kontrak router Fase 2A: bentuk ketiga schema lolos parse,
 * routerStatus tidak memuat field token apa pun, update menolak string kosong.
 */

describe("routerStatusSchema", () => {
  it("parse status online dan offline yang valid", () => {
    const online = routerStatusSchema.safeParse({
      online: true,
      baseUrl: "http://127.0.0.1:20128/v1",
      latencyMs: 12,
      tokenConfigured: true,
      aliases: { opus: "top-models[1m]", sonnet: "top-models[1m]" },
    });
    expect(online.success).toBe(true);

    const offline = routerStatusSchema.safeParse({
      online: false,
      baseUrl: "http://127.0.0.1:20128/v1",
      latencyMs: null,
      tokenConfigured: false,
      aliases: {},
      error: "9Router tidak dapat dijangkau",
    });
    expect(offline.success).toBe(true);
  });

  it("bentuk hasil parse tidak memuat field token apa pun", () => {
    const parsed = routerStatusSchema.parse({
      online: true,
      baseUrl: "http://127.0.0.1:20128/v1",
      latencyMs: 3,
      tokenConfigured: true,
      aliases: { haiku: "model-kecil" },
    });
    const keys = Object.keys(parsed);
    expect(keys).not.toContain("token");
    expect(keys).not.toContain("authToken");
    expect(keys).not.toContain("apiKey");
    expect(JSON.stringify(parsed)).not.toContain("Bearer");
  });

  it("menolak latencyMs bukan number/null dan online bukan boolean", () => {
    expect(
      routerStatusSchema.safeParse({
        online: true,
        baseUrl: "http://127.0.0.1:20128/v1",
        latencyMs: "cepat",
        tokenConfigured: true,
        aliases: {},
      }).success,
    ).toBe(false);
  });
});

describe("listModelsResultSchema & updateRouterAliasesResultSchema", () => {
  it("parse daftar model dengan dan tanpa ownedBy", () => {
    const parsed = listModelsResultSchema.safeParse({
      aliases: { fable: "Deepseek-V4.1-Flash" },
      models: [
        { id: "top-models[1m]", ownedBy: "9router" },
        { id: "model-tanpa-owner" },
      ],
      fetchedAt: "2026-12-13T00:00:00.000Z",
    });
    expect(parsed.success).toBe(true);

    expect(
      updateRouterAliasesResultSchema.safeParse({ aliases: { opus: "m1" } }).success,
    ).toBe(true);
  });
});

describe("updateRouterAliasesInputSchema", () => {
  it("menerima subset field non-kosong dan objek kosong secara schema", () => {
    expect(updateRouterAliasesInputSchema.safeParse({ opus: "m-baru" }).success).toBe(true);
    expect(updateRouterAliasesInputSchema.safeParse({}).success).toBe(true);
  });

  it("menolak string kosong pada field mana pun", () => {
    expect(updateRouterAliasesInputSchema.safeParse({ opus: "" }).success).toBe(false);
    expect(updateRouterAliasesInputSchema.safeParse({ fable: "" }).success).toBe(false);
  });
});
