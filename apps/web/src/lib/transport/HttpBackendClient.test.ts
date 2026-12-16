import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionEventEnvelope } from "@claude-gui/shared";
import {
  HttpBackendClient,
  HttpBackendError,
  MissingBackendTokenError,
} from "./HttpBackendClient";
import { createBackendClient, resolveBackendMode } from "./createBackendClient";
import { MockBackendClient } from "./MockBackendClient";

const BASE = "http://127.0.0.1:4317";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function makeClient(fetchFn: typeof fetch): HttpBackendClient {
  return new HttpBackendClient({ baseUrl: BASE, token: "test-token", fetchFn });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("HttpBackendClient HTTP methods", () => {
  it("startSession POST /v1/sessions dengan header token, mapping hasil", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(201, { sessionId: "s-1", cwd: "/tmp/proj" }));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.startSession({ cwd: "/tmp/proj", model: "m1" });

    expect(result).toEqual({ sessionId: "s-1", cwd: "/tmp/proj" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "X-Claude-Gui-Token": "test-token",
      "content-type": "application/json",
    });
    expect(JSON.parse(init.body as string)).toEqual({ cwd: "/tmp/proj", model: "m1" });
  });

  it("listSessions GET /v1/sessions, mapping sessions", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, {
        sessions: [
          { sessionId: "s-1", cwd: "/tmp/proj", status: "waiting_approval" },
          { sessionId: "s-2", cwd: "/tmp/proj", status: "idle", title: "Dua" },
        ],
      }),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.listSessions();

    expect(result.sessions).toHaveLength(2);
    expect(result.sessions[0]?.status).toBe("waiting_approval");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions`);
    expect(init.method).toBe("GET");
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "test-token" });
    expect(init.headers).not.toHaveProperty("content-type");
  });

  it("sendMessage POST messages dengan text+attachments, mapping queued", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { accepted: true, queued: true }));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.sendMessage({
      sessionId: "s-1",
      text: "halo",
      attachments: ["/tmp/proj/a.ts"],
    });

    expect(result).toEqual({ accepted: true, queued: true });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions/s-1/messages`);
    expect(JSON.parse(init.body as string)).toEqual({
      text: "halo",
      attachments: ["/tmp/proj/a.ts"],
    });
  });

  it("respondPermission POST path ter-encode dengan body {decision}", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { accepted: true }));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.respondPermission({
      sessionId: "s 1",
      toolUseID: "toolu 1",
      decision: { behavior: "deny", message: "tidak" },
    });

    expect(result).toEqual({ accepted: true });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions/s%201/permissions/toolu%201/respond`);
    expect(JSON.parse(init.body as string)).toEqual({
      decision: { behavior: "deny", message: "tidak" },
    });
  });

  it("stopSession POST tanpa body/content-type, mapping stopped", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { stopped: true }));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.stopSession({ sessionId: "s-1" });

    expect(result).toEqual({ stopped: true });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions/s-1/stop`);
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "test-token" });
    expect(init.headers).not.toHaveProperty("content-type");
  });

  it("getSessionHistory GET history, mapping entries", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, {
        sessionId: "s-1",
        entries: [{ kind: "user", message: { role: "user" }, raw: {} }],
      }),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.getSessionHistory({ sessionId: "s-1" });

    expect(result.sessionId).toBe("s-1");
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]?.kind).toBe("user");
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions/s-1/history`);
  });

  it("artifact per-sesi: list, read, delete memakai path/query terenkode", async () => {
    const artifact = {
      id: "s-1:/tmp/proj/docs/plan.md",
      sessionId: "s-1",
      path: "/tmp/proj/docs/plan.md",
      relativePath: "docs/plan.md",
      title: "Plan",
      updatedAt: "2026-01-01T00:00:00.000Z",
      exists: true,
    };
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { sessionId: "s-1", artifacts: [artifact] }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          sessionId: "s-1",
          path: artifact.path,
          relativePath: artifact.relativePath,
          title: artifact.title,
          content: "# Plan",
          size: 6,
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { sessionId: "s-1", artifacts: [] }));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const listed = await client.listSessionArtifacts("s-1");
    expect(listed.artifacts).toHaveLength(1);
    expect(listed.artifacts[0]?.title).toBe("Plan");

    const read = await client.readSessionArtifact("s-1", "/tmp/proj/docs/plan.md");
    expect(read.content).toBe("# Plan");
    expect(read.size).toBe(6);

    const deleted = await client.deleteSessionArtifact("s-1", "/tmp/proj/docs/plan.md");
    expect(deleted.artifacts).toHaveLength(0);

    const [listUrl, listInit] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(listUrl).toBe(`${BASE}/v1/sessions/s-1/artifacts`);
    expect(listInit.method).toBe("GET");
    const [readUrl, readInit] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect(readUrl).toBe(
      `${BASE}/v1/sessions/s-1/artifacts/content?path=${encodeURIComponent("/tmp/proj/docs/plan.md")}`,
    );
    expect(readInit.method).toBe("GET");
    const [deleteUrl, deleteInit] = fetchFn.mock.calls[2] as unknown as [string, RequestInit];
    expect(deleteUrl).toBe(
      `${BASE}/v1/sessions/s-1/artifacts?path=${encodeURIComponent("/tmp/proj/docs/plan.md")}`,
    );
    expect(deleteInit.method).toBe("DELETE");
  });

  it("error HTTP menjadi throw dengan status + pesan server, tanpa token", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(409, { error: { code: "CONFLICT", message: "sudah resolved (respons kedua ditolak)" } }),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await expect(
      client.respondPermission({
        sessionId: "s-1",
        toolUseID: "toolu_1",
        decision: { behavior: "allow" },
      }),
    ).rejects.toThrow(/409/);
    await expect(
      client.respondPermission({
        sessionId: "s-1",
        toolUseID: "toolu_1",
        decision: { behavior: "allow" },
      }),
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
    await expect(
      client.respondPermission({
        sessionId: "s-1",
        toolUseID: "toolu_1",
        decision: { behavior: "allow" },
      }),
    ).rejects.toThrow(/sudah resolved/);
    expect(HttpBackendError).toBeDefined();
  });

  it("token provider function dipakai per request", async () => {
    let token = "tok-1";
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = new HttpBackendClient({
      baseUrl: BASE,
      token: () => token,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.listSessions();
    token = "tok-2";
    await client.listSessions();
    const firstInit = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    const secondInit = (fetchFn.mock.calls[1] as unknown as [string, RequestInit])[1];
    expect(firstInit.headers).toMatchObject({ "X-Claude-Gui-Token": "tok-1" });
    expect(secondInit.headers).toMatchObject({ "X-Claude-Gui-Token": "tok-2" });
  });
});

describe("HttpBackendClient router Fase 2A", () => {
  const STATUS_BODY = {
    online: true,
    baseUrl: "http://127.0.0.1:20128/v1",
    latencyMs: 12,
    tokenConfigured: true,
    aliases: { opus: "m-opus", sonnet: "m-sonnet" },
  };

  it("getRouterStatus GET /v1/router/status dengan header token, mapping status", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, STATUS_BODY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.getRouterStatus();

    expect(result).toEqual(STATUS_BODY);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/router/status`);
    expect(init.method).toBe("GET");
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "test-token" });
    expect(init.headers).not.toHaveProperty("content-type");
  });

  it("listModels tanpa refresh: GET /v1/models tanpa query, mapping models+aliases", async () => {
    const body = {
      aliases: { opus: "m-opus" },
      models: [
        { id: "m-opus", ownedBy: "9router" },
        { id: "m-fast" },
      ],
      fetchedAt: "2026-01-01T00:00:00.000Z",
    };
    const fetchFn = vi.fn(async () => jsonResponse(200, body));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.listModels();

    expect(result).toEqual(body);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/models`);
    expect(init.method).toBe("GET");
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "test-token" });
  });

  it("listModels(true): GET /v1/models?refresh=1; listModels(false) tanpa query", async () => {
    const body = { aliases: {}, models: [], fetchedAt: "2026-01-01T00:00:00.000Z" };
    const fetchFn = vi.fn(async () => jsonResponse(200, body));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.listModels(true);
    await client.listModels(false);

    const [urlRefresh] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const [urlPlain] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect(urlRefresh).toBe(`${BASE}/v1/models?refresh=1`);
    expect(urlPlain).toBe(`${BASE}/v1/models`);
  });

  it("updateRouterAliases PUT /v1/router/aliases body parsial apa adanya, mapping aliases final", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, { aliases: { opus: "m-baru", sonnet: "m-sonnet-lama" } }),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);

    const result = await client.updateRouterAliases({ opus: "m-baru" });

    expect(result).toEqual({ aliases: { opus: "m-baru", sonnet: "m-sonnet-lama" } });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/router/aliases`);
    expect(init.method).toBe("PUT");
    expect(init.headers).toMatchObject({
      "X-Claude-Gui-Token": "test-token",
      "content-type": "application/json",
    });
    // Body hanya field yang diubah; key lain tidak dikirim.
    expect(JSON.parse(init.body as string)).toEqual({ opus: "m-baru" });
  });

  it("updateRouterAliases error 400 menjadi HttpBackendError status+code+pesan server", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(400, { error: { code: "BAD_REQUEST", message: "key tidak dikenal" } }),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await expect(client.updateRouterAliases({ opus: "m-baru" })).rejects.toMatchObject({
      status: 400,
      code: "BAD_REQUEST",
    });
    await expect(client.updateRouterAliases({ opus: "m-baru" })).rejects.toThrow(/key tidak dikenal/);
  });
});

function envelope(seq: number): SessionEventEnvelope {
  return {
    sessionId: "s-1",
    seq,
    event: {
      type: "permission_resolved",
      toolUseID: "toolu_1",
      decision: { behavior: "allow" },
    },
  } as SessionEventEnvelope;
}

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let index = 0;
  const reader = {
    read: async () => {
      if (index >= chunks.length) return { done: true, value: undefined };
      const value = encoder.encode(chunks[index++]);
      return { done: false, value };
    },
    cancel: async () => undefined,
  };
  return {
    ok: true,
    status: 200,
    body: { getReader: () => reader },
  } as unknown as Response;
}

describe("HttpBackendClient.subscribeEvents (fetch streaming)", () => {
  it("parse frame data:, abaikan heartbeat + JSON rusak, header token terkirim, afterSeq di URL", async () => {
    const good = envelope(7);
    const payload = JSON.stringify(good);
    // Frame valid dipecah di tengah dua chunk untuk menguji buffering.
    const fetchFn = vi.fn(async () =>
      streamResponse([
        ": ping\n\n",
        `data: {json rusak}\n\n`,
        `data: ${payload.slice(0, 20)}`,
        `${payload.slice(20)}\n\n`,
        "\n\n",
      ]),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);
    const received: SessionEventEnvelope[] = [];
    const unsub = client.subscribeEvents("s-1", (e) => received.push(e), { afterSeq: 3 });

    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]?.seq).toBe(7);
    expect(received[0]?.event.type).toBe("permission_resolved");

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions/s-1/events?afterSeq=3`);
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "test-token" });
    expect(init.signal).toBeDefined();
    unsub();
  });

  it("unsubscribe abort controller dan cancel reader", async () => {
    const encoder = new TextEncoder();
    let cancelled = false;
    const reader = {
      read: () =>
        new Promise<{ done: boolean; value?: Uint8Array }>(() => {
          // Tidak pernah resolve: stream menggantung sampai di-cancel.
        }),
      cancel: async () => {
        cancelled = true;
      },
    };
    void encoder;
    const fetchFn = vi.fn(async () =>
      ({
        ok: true,
        status: 200,
        body: { getReader: () => reader },
      }) as unknown as Response,
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);
    const unsub = client.subscribeEvents("s-1", () => undefined);
    // Beri run() kesempatan mendapatkan reader.
    await vi.waitFor(() => {
      const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit] | undefined)?.[1];
      expect(init?.signal).toBeDefined();
    });
    await new Promise((r) => setTimeout(r, 0));

    unsub();

    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.signal as AbortSignal).aborted).toBe(true);
    expect(cancelled).toBe(true);
  });

  it("stream error/non-ok tidak crash dan tidak memanggil handler", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(401, { error: { code: "UNAUTHORIZED", message: "token salah" } }));
    const client = makeClient(fetchFn as unknown as typeof fetch);
    const handler = vi.fn();
    const unsub = client.subscribeEvents("s-1", handler);
    await new Promise((r) => setTimeout(r, 10));
    expect(handler).not.toHaveBeenCalled();
    expect(() => unsub()).not.toThrow();
  });
});

describe("HttpBackendClient.subscribeAllEvents (SSE multiplex tunggal)", () => {
  it("membuka GET /v1/events dengan header token dan meneruskan envelope dari beberapa sessionId", async () => {
    const envA = { ...envelope(1), sessionId: "s-alpha" };
    const envB = { ...envelope(1), sessionId: "s-beta" };
    const fetchFn = vi.fn(async () =>
      streamResponse([
        ": connected\n\n",
        `data: ${JSON.stringify(envA)}\n\n`,
        `data: ${JSON.stringify(envB)}\n\n`,
      ]),
    );
    const client = makeClient(fetchFn as unknown as typeof fetch);
    const received: SessionEventEnvelope[] = [];
    const unsub = client.subscribeAllEvents((e) => received.push(e));

    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received.map((e) => e.sessionId)).toEqual(["s-alpha", "s-beta"]);

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/events`);
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "test-token" });
    unsub();
  });

  it("tanpa token: fetch tidak dipanggil dan unsubscribe aman", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, {}));
    const client = new HttpBackendClient({
      baseUrl: BASE,
      token: "",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const handler = vi.fn();
    const unsub = client.subscribeAllEvents(handler);
    await new Promise((r) => setTimeout(r, 10));
    expect(handler).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(() => unsub()).not.toThrow();
  });

  it("auto-reconnect setelah stream putus (bukan karena unsubscribe)", async () => {
    vi.useFakeTimers();
    try {
      const envFirst = { ...envelope(1), sessionId: "s-first" };
      const envSecond = { ...envelope(1), sessionId: "s-second" };
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(streamResponse([`data: ${JSON.stringify(envFirst)}\n\n`]))
        .mockResolvedValueOnce(streamResponse([`data: ${JSON.stringify(envSecond)}\n\n`]));
      const client = makeClient(fetchFn as unknown as typeof fetch);
      const received: SessionEventEnvelope[] = [];
      const unsub = client.subscribeAllEvents((e) => received.push(e));

      await vi.advanceTimersByTimeAsync(0);
      expect(received.map((e) => e.sessionId)).toEqual(["s-first"]);
      // Backoff awal 500ms, lalu fetch kedua membuka stream baru.
      await vi.advanceTimersByTimeAsync(600);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(received.map((e) => e.sessionId)).toEqual(["s-first", "s-second"]);

      unsub();
      const callsAfterUnsub = fetchFn.mock.calls.length;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(fetchFn).toHaveBeenCalledTimes(callsAfterUnsub);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("HttpBackendClient tanpa token: gagal eksplisit sebelum fetch", () => {
  it("semua method HTTP reject MissingBackendTokenError (status 0) dan fetch tidak pernah dipanggil", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    // token "" eksplisit: deterministik, tidak bergantung env proses test.
    const client = new HttpBackendClient({
      baseUrl: BASE,
      token: "",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const attempts: Array<() => Promise<unknown>> = [
      () => client.listSessions(),
      () => client.startSession({ cwd: "/tmp/proj" }),
      () => client.sendMessage({ sessionId: "s-1", text: "halo" }),
      () =>
        client.respondPermission({
          sessionId: "s-1",
          toolUseID: "toolu_1",
          decision: { behavior: "allow" },
        }),
      () => client.stopSession({ sessionId: "s-1" }),
      () => client.getSessionHistory({ sessionId: "s-1" }),
      () => client.getRouterStatus(),
      () => client.listModels(),
      () => client.listModels(true),
      () => client.updateRouterAliases({ opus: "m-opus" }),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toBeInstanceOf(MissingBackendTokenError);
      await expect(attempt()).rejects.toMatchObject({
        status: 0,
        code: "MISSING_TOKEN",
      });
      await expect(attempt()).rejects.toThrow(/VITE_CLAUDE_GUI_TOKEN/);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("token provider yang mulai mengembalikan kosong/whitespace gagal sebelum fetch berikutnya", async () => {
    let token = "tok-awal";
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = new HttpBackendClient({
      baseUrl: BASE,
      token: () => token,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.listSessions();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    token = "   ";
    await expect(client.listSessions()).rejects.toBeInstanceOf(MissingBackendTokenError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("subscribeEvents tanpa token: fetch tidak dipanggil, handler tidak dipanggil, unsubscribe aman", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = new HttpBackendClient({
      baseUrl: BASE,
      token: () => "",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const handler = vi.fn();
    const unsub = client.subscribeEvents("s-1", handler);
    await new Promise((r) => setTimeout(r, 10));
    expect(handler).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(() => unsub()).not.toThrow();
    expect(() => unsub()).not.toThrow();
  });
});

describe("createBackendClient / resolveBackendMode", () => {
  it("default mock, http hanya pada env http eksplisit atau token eksplisit", () => {
    expect(resolveBackendMode({})).toBe("mock");
    expect(resolveBackendMode({ VITE_CLAUDE_GUI_BACKEND: "mock" })).toBe("mock");
    expect(resolveBackendMode({ VITE_CLAUDE_GUI_BACKEND: "http" })).toBe("http");
    expect(resolveBackendMode({ VITE_CLAUDE_GUI_TOKEN: "tok" })).toBe("http");
    expect(createBackendClient({ env: {} })).toBeInstanceOf(MockBackendClient);
    expect(
      createBackendClient({ env: { VITE_CLAUDE_GUI_BACKEND: "http" } }),
    ).toBeInstanceOf(HttpBackendClient);
  });

  it("mode http tanpa token tetap Http (bukan mock), method gagal eksplisit sebelum fetch", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = createBackendClient({
      env: { VITE_CLAUDE_GUI_BACKEND: "http" },
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(client).toBeInstanceOf(HttpBackendClient);
    await expect(client.listSessions()).rejects.toBeInstanceOf(MissingBackendTokenError);
    await expect(client.listSessions()).rejects.toThrow(/VITE_CLAUDE_GUI_TOKEN/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("auto-http dari token env eksplisit membawa header token ke request", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = createBackendClient({
      env: { VITE_CLAUDE_GUI_TOKEN: "tok-env" },
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(client).toBeInstanceOf(HttpBackendClient);
    await client.listSessions();
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "tok-env" });
  });

  it("tanpa konteks desktop (desktop:null) perilaku lama persis: mock default, http dari env", () => {
    expect(resolveBackendMode({}, null)).toBe("mock");
    expect(resolveBackendMode({ VITE_CLAUDE_GUI_BACKEND: "mock" }, null)).toBe("mock");
    expect(resolveBackendMode({ VITE_CLAUDE_GUI_BACKEND: "http" }, null)).toBe("http");
    expect(resolveBackendMode({ VITE_CLAUDE_GUI_TOKEN: "tok" }, null)).toBe("http");
    expect(createBackendClient({ env: {}, desktop: null })).toBeInstanceOf(MockBackendClient);
    expect(
      createBackendClient({ env: { VITE_CLAUDE_GUI_BACKEND: "http" }, desktop: null }),
    ).toBeInstanceOf(HttpBackendClient);
  });

  it("konteks desktop ada -> mode desktop + Http (bukan mock), token+baseUrl desktop dipakai", async () => {
    expect(resolveBackendMode({}, { token: "tok-desktop" })).toBe("desktop");
    // Desktop menang atas env mock sekalipun.
    expect(
      resolveBackendMode({ VITE_CLAUDE_GUI_BACKEND: "mock" }, { token: "tok-desktop" }),
    ).toBe("desktop");

    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = createBackendClient({
      env: {},
      desktop: { token: "tok-desktop", apiBaseUrl: BASE },
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(client).toBeInstanceOf(HttpBackendClient);
    expect(client).not.toBeInstanceOf(MockBackendClient);
    await client.listSessions();
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/sessions`);
    expect(init.headers).toMatchObject({ "X-Claude-Gui-Token": "tok-desktop" });
  });

  it("konteks desktop dengan getter token/baseUrl dipakai per request", async () => {
    let token = "tok-1";
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, {
        online: true,
        baseUrl: "http://127.0.0.1:20128/v1",
        latencyMs: 1,
        tokenConfigured: true,
        aliases: {},
      }),
    );
    const client = createBackendClient({
      env: {},
      desktop: { token: () => token, apiBaseUrl: () => BASE },
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(client).toBeInstanceOf(HttpBackendClient);
    await client.getRouterStatus();
    token = "tok-2";
    await client.getRouterStatus();
    const first = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const second = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect(first[0]).toBe(`${BASE}/v1/router/status`);
    expect(first[1].headers).toMatchObject({ "X-Claude-Gui-Token": "tok-1" });
    expect(second[1].headers).toMatchObject({ "X-Claude-Gui-Token": "tok-2" });
  });

  it("konteks desktop tanpa token -> Http yang gagal eksplisit, bukan mock, fetch tidak dipanggil", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = createBackendClient({
      env: {},
      desktop: {},
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(client).toBeInstanceOf(HttpBackendClient);
    expect(client).not.toBeInstanceOf(MockBackendClient);
    await expect(client.listSessions()).rejects.toBeInstanceOf(MissingBackendTokenError);
    await expect(client.getRouterStatus()).rejects.toBeInstanceOf(MissingBackendTokenError);
    await expect(client.listModels()).rejects.toBeInstanceOf(MissingBackendTokenError);
    await expect(client.updateRouterAliases({ opus: "x" })).rejects.toBeInstanceOf(
      MissingBackendTokenError,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("konteks desktop getter token kosong -> gagal eksplisit sebelum fetch", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { sessions: [] }));
    const client = createBackendClient({
      env: {},
      desktop: { token: () => undefined },
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(client).toBeInstanceOf(HttpBackendClient);
    await expect(client.listSessions()).rejects.toBeInstanceOf(MissingBackendTokenError);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("HttpBackendClient pengaturan global tanpa cwd", () => {
  const POLICY = {
    cwd: "*",
    rules: [],
    allowSecretFiles: false,
    allowOutsideWorkspace: false,
  };
  const VERIFY = {
    cwd: "*",
    enabled: false,
    commands: [],
    detectedCommands: [],
    maxRetries: 2,
  };

  it("getProjectSafetyPolicy() tanpa cwd mengirim GET /v1/workspace/safety tanpa query", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, POLICY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.getProjectSafetyPolicy();

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/safety`);
    expect(init.method).toBe("GET");
  });

  it("getProjectSafetyPolicy(cwd) tetap meneruskan cwd sebagai label proyek aktif", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, POLICY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.getProjectSafetyPolicy("/tmp/proj");

    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/safety?cwd=%2Ftmp%2Fproj`);
  });

  it("updateProjectSafetyFlags tanpa cwd mengirim body tanpa kunci cwd", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, POLICY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.updateProjectSafetyFlags({ allowSecretFiles: true });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/safety/flags`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ allowSecretFiles: true });
  });

  it("deleteProjectSafetyRule tanpa cwd menghapus aturan global", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, POLICY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.deleteProjectSafetyRule(undefined, "rule-1");

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/safety/rules/rule-1`);
    expect(init.method).toBe("DELETE");
  });

  it("addProjectSafetyRule tanpa cwd menyimpan aturan global", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, POLICY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.addProjectSafetyRule({
      actionClass: "shell",
      pattern: "Bash:npm test",
      behavior: "always_allow",
    });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/safety/rules`);
    expect(JSON.parse(init.body as string)).not.toHaveProperty("cwd");
  });

  it("getVerifyConfig() tanpa cwd mengirim GET tanpa query", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, VERIFY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.getVerifyConfig();

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/verify/config`);
    expect(init.method).toBe("GET");
  });

  it("updateVerifyConfig tanpa cwd mengirim body tanpa kunci cwd", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, VERIFY));
    const client = makeClient(fetchFn as unknown as typeof fetch);

    await client.updateVerifyConfig({ enabled: true, commands: ["npm test"] });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v1/workspace/verify/config`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ enabled: true, commands: ["npm test"] });
  });
});
