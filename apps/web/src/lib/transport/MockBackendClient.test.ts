import { describe, expect, it } from "vitest";
import {
  listModelsResultSchema,
  routerStatusSchema,
  updateRouterAliasesResultSchema,
  type PermissionDecision,
  type SessionEventEnvelope,
} from "@claude-gui/shared";
import { MockBackendClient } from "./MockBackendClient";

const ALLOW: PermissionDecision = { behavior: "allow" };

describe("MockBackendClient.respondPermission", () => {
  it("menolak toolUseID yatim pada sesi yang benar", async () => {
    const client = new MockBackendClient();
    await expect(
      client.respondPermission({ sessionId: "s-auth", toolUseID: "toolu_unknown", decision: ALLOW }),
    ).rejects.toThrow(/tidak dikenal/);
  });

  it("menolak sessionId yang salah untuk permission seed", async () => {
    const client = new MockBackendClient();
    await expect(
      client.respondPermission({ sessionId: "s-db", toolUseID: "toolu_bash_auth", decision: ALLOW }),
    ).rejects.toThrow(/tidak dikenal/);
  });

  it("menerima respons pertama yang benar lalu menolak respons kedua", async () => {
    const client = new MockBackendClient();
    await expect(
      client.respondPermission({ sessionId: "s-auth", toolUseID: "toolu_bash_auth", decision: ALLOW }),
    ).resolves.toEqual({ accepted: true });
    await expect(
      client.respondPermission({ sessionId: "s-auth", toolUseID: "toolu_bash_auth", decision: ALLOW }),
    ).rejects.toThrow(/sudah direspons/);
    await client.stopSession({ sessionId: "s-auth" });
  });

  it("respondPermission pada seed memancarkan permission_resolved ber-seq ke subscriber sesi yang sama", async () => {
    const client = new MockBackendClient();
    const received: SessionEventEnvelope[] = [];
    const unsub = client.subscribeEvents("s-auth", (e) => received.push(e));

    await client.respondPermission({ sessionId: "s-auth", toolUseID: "toolu_bash_auth", decision: ALLOW });

    const resolved = received.filter((e) => e.event.type === "permission_resolved");
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.seq).toBe(1);
    expect(resolved[0]?.event).toEqual({
      type: "permission_resolved",
      toolUseID: "toolu_bash_auth",
      decision: ALLOW,
    });
    // Event terminal adalah event pertama: efek lanjutan seed (status
    // running dsb.) dijadwalkan timers dan tidak mendahuluinya.
    expect(received[0]?.event.type).toBe("permission_resolved");
    unsub();
    await client.stopSession({ sessionId: "s-auth" });
  });

  it("permission_resolved ikut muncul pada replay subscribeEvents dengan afterSeq sebelum seq-nya", async () => {
    const client = new MockBackendClient();
    await client.respondPermission({ sessionId: "s-auth", toolUseID: "toolu_bash_auth", decision: ALLOW });

    const replayed: SessionEventEnvelope[] = [];
    const unsub = client.subscribeEvents("s-auth", (e) => replayed.push(e), { afterSeq: 0 });
    const resolved = replayed.filter((e) => e.event.type === "permission_resolved");
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.event).toMatchObject({
      type: "permission_resolved",
      toolUseID: "toolu_bash_auth",
      decision: ALLOW,
    });
    unsub();

    const afterResolved: SessionEventEnvelope[] = [];
    const unsub2 = client.subscribeEvents(
      "s-auth",
      (e) => afterResolved.push(e),
      { afterSeq: resolved[0]?.seq ?? 0 },
    );
    expect(afterResolved.filter((e) => e.event.type === "permission_resolved")).toHaveLength(0);
    unsub2();

    await client.stopSession({ sessionId: "s-auth" });
  });
});

describe("MockBackendClient router (Fase 2A)", () => {
  it("getRouterStatus mengembalikan bentuk schema online + alias contoh", async () => {
    const client = new MockBackendClient();
    const status = await client.getRouterStatus();
    expect(() => routerStatusSchema.parse(status)).not.toThrow();
    expect(status.online).toBe(true);
    expect(status.tokenConfigured).toBe(true);
    expect(status.aliases).toEqual({
      opus: "mock-opus",
      sonnet: "mock-sonnet",
      haiku: "mock-haiku",
      fable: "mock-fable",
    });
  });

  it("listModels mengembalikan models contoh dengan ownedBy + fetchedAt valid", async () => {
    const client = new MockBackendClient();
    const result = await client.listModels();
    expect(() => listModelsResultSchema.parse(result)).not.toThrow();
    expect(result.models.length).toBeGreaterThan(0);
    expect(result.models.every((m) => typeof m.id === "string" && m.id.length > 0)).toBe(true);
    expect(result.models.some((m) => m.ownedBy !== undefined)).toBe(true);
    expect(Number.isNaN(Date.parse(result.fetchedAt))).toBe(false);
  });

  it("updateRouterAliases parsial hanya mengubah key yang dikirim, key lain tetap", async () => {
    const client = new MockBackendClient();
    const result = await client.updateRouterAliases({ opus: "baru-opus" });
    expect(() => updateRouterAliasesResultSchema.parse(result)).not.toThrow();
    expect(result.aliases).toEqual({
      opus: "baru-opus",
      sonnet: "mock-sonnet",
      haiku: "mock-haiku",
      fable: "mock-fable",
    });

    // Perubahan persisten untuk panggilan berikutnya.
    const status = await client.getRouterStatus();
    expect(status.aliases.opus).toBe("baru-opus");
    const models = await client.listModels();
    expect(models.aliases.opus).toBe("baru-opus");
  });
});

describe("MockBackendClient.subscribeEvents replay afterSeq", () => {
  it("memutar hanya event dengan seq > afterSeq dari eventLog sesi", async () => {
    const client = new MockBackendClient();
    const { sessionId } = await client.startSession({ cwd: "/home/dkaary/my-app" });
    // startSession menerbitkan seq 1 (system/init). sendMessage menerbitkan
    // seq 2 (system/status) dan seq 3 (message_start) secara sinkron.
    await client.sendMessage({ sessionId, text: "halo" });

    const afterOne: number[] = [];
    const unsub1 = client.subscribeEvents(sessionId, (e) => afterOne.push(e.seq), { afterSeq: 1 });
    expect(afterOne).toEqual([2, 3]);
    unsub1();

    const afterThree: number[] = [];
    const unsub2 = client.subscribeEvents(sessionId, (e) => afterThree.push(e.seq), { afterSeq: 3 });
    expect(afterThree).toEqual([]);
    unsub2();

    await client.stopSession({ sessionId });
  });
});
