import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendClient, PermissionDecision, SessionEventHandler } from "@claude-gui/shared";
import {
  client,
  handleEnvelope,
  resetRouterFailureStreak,
  ROUTER_OFFLINE_STREAK,
  routerStatusAfterFailure,
  useStore,
  type PermissionItem,
} from "./useStore";
import type { RouterStatus, UiSession } from "../lib/transport/types";

const ALLOW: PermissionDecision = { behavior: "allow" };
const DENY: PermissionDecision = { behavior: "deny", message: "Jangan jalankan" };
const TOOL_USE_ID = "toolu_bash_auth";

// lastSeqBySession bersifat module-level (dedupe replay), jadi seq harus
// monoton naik lintas test dalam file ini agar envelope tidak dibuang.
let envelopeSeq = 0;

function emitResolved(
  sessionId: string,
  toolUseID: string,
  decision: PermissionDecision,
): void {
  envelopeSeq += 1;
  handleEnvelope({
    sessionId,
    seq: envelopeSeq,
    event: { type: "permission_resolved", toolUseID, decision },
  });
}

function makeSessions(): UiSession[] {
  return [
    {
      sessionId: "s-auth",
      cwd: "/home/dkaary/my-app",
      title: "Fix auth token refresh",
      status: "waiting_approval",
      updatedLabel: "now",
    },
    {
      sessionId: "s-oauth",
      cwd: "/home/dkaary/my-app",
      title: "Add OAuth login",
      status: "idle",
      updatedLabel: "2m",
    },
  ];
}

function makePermissionItem(toolUseId: string = TOOL_USE_ID): PermissionItem {
  return {
    kind: "permission",
    id: `perm-${toolUseId}`,
    sessionId: "s-auth",
    toolUseId,
    status: "pending",
    request: {
      toolName: "Bash",
      input: { command: "npm test -- auth.spec.ts" },
      toolUseID: toolUseId,
      suggestions: [],
    },
  };
}

function resetState(): void {
  useStore.setState({
    sessions: makeSessions(),
    timelines: { "s-auth": [makePermissionItem()], "s-oauth": [] },
    activeSessionId: "s-auth",
  });
}

function permissionItem(): PermissionItem {
  const item = (useStore.getState().timelines["s-auth"] ?? []).find((i) => i.kind === "permission");
  if (!item || item.kind !== "permission") throw new Error("permission item hilang");
  return item;
}

beforeEach(() => {
  vi.restoreAllMocks();
  resetState();
});

describe("store.respondPermission otorisasi", () => {
  it("wrong-session adalah no-op false tanpa memanggil client", async () => {
    const spy = vi.spyOn(client, "respondPermission").mockResolvedValue({ accepted: true });
    const ok = await useStore.getState().respondPermission("s-oauth", TOOL_USE_ID, ALLOW);
    expect(ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(permissionItem().status).toBe("pending");
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-oauth")?.status).toBe("idle");
  });

  it("toolUseID tidak dikenal pada sesi waiting_approval adalah no-op false", async () => {
    const spy = vi.spyOn(client, "respondPermission").mockResolvedValue({ accepted: true });
    const ok = await useStore.getState().respondPermission("s-auth", "toolu_unknown", ALLOW);
    expect(ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(permissionItem().status).toBe("pending");
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe(
      "waiting_approval",
    );
  });

  it("sesi tidak ada adalah no-op false", async () => {
    const spy = vi.spyOn(client, "respondPermission").mockResolvedValue({ accepted: true });
    const ok = await useStore.getState().respondPermission("s-nope", TOOL_USE_ID, ALLOW);
    expect(ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it("respons pertama diterima TIDAK langsung resolved; respons kedua saat responding ditolak tanpa panggilan client tambahan", async () => {
    const spy = vi.spyOn(client, "respondPermission").mockResolvedValue({ accepted: true });
    const first = await useStore.getState().respondPermission("s-auth", TOOL_USE_ID, ALLOW);
    expect(first).toBe(true);
    // Resolusi hanya dari event terminal: sebelum permission_resolved tiba,
    // kartu tetap pending (guard responding terpasang), tanpa decision,
    // dan sesi tetap waiting_approval.
    expect(permissionItem().status).toBe("pending");
    expect(permissionItem().responding).toBe(true);
    expect(permissionItem().resolvedDecision).toBeUndefined();
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe(
      "waiting_approval",
    );

    const second = await useStore.getState().respondPermission("s-auth", TOOL_USE_ID, ALLOW);
    expect(second).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("client menolak mengembalikan kartu ke pending tanpa guard dan sesi ke waiting_approval", async () => {
    vi.spyOn(client, "respondPermission").mockRejectedValue(new Error("ditolak mock"));
    const ok = await useStore.getState().respondPermission("s-auth", TOOL_USE_ID, ALLOW);
    expect(ok).toBe(false);
    expect(permissionItem().status).toBe("pending");
    expect(permissionItem().responding).toBe(false);
    expect(permissionItem().resolvedDecision).toBeUndefined();
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe(
      "waiting_approval",
    );
  });

  it("client tidak accepted mengembalikan kartu ke pending tanpa guard", async () => {
    vi.spyOn(client, "respondPermission").mockResolvedValue({ accepted: false });
    const ok = await useStore.getState().respondPermission("s-auth", TOOL_USE_ID, ALLOW);
    expect(ok).toBe(false);
    expect(permissionItem().status).toBe("pending");
    expect(permissionItem().responding).toBe(false);
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe(
      "waiting_approval",
    );
  });
});

describe("store permission_resolved (resolusi kanonis)", () => {
  it("menandai item resolved kanonis dengan decision DARI EVENT dan sesi waiting_approval menjadi running", () => {
    const decision: PermissionDecision = {
      behavior: "allow",
      updatedPermissions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }],
    };
    emitResolved("s-auth", TOOL_USE_ID, decision);
    expect(permissionItem().status).toBe("resolved");
    expect(permissionItem().resolvedDecision).toEqual(decision);
    expect(permissionItem().responding).toBe(false);
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe("running");
  });

  it("toolUseID tak dikenal diabaikan: tidak crash, item lain tidak berubah", () => {
    const before = permissionItem();
    expect(() => emitResolved("s-auth", "toolu_unknown", DENY)).not.toThrow();
    expect(permissionItem()).toStrictEqual(before);
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe(
      "waiting_approval",
    );
  });

  it("permission_resolved duplikat idempoten: decision pertama dipertahankan", () => {
    emitResolved("s-auth", TOOL_USE_ID, DENY);
    expect(permissionItem().status).toBe("resolved");
    expect(permissionItem().resolvedDecision).toEqual(DENY);

    emitResolved("s-auth", TOOL_USE_ID, ALLOW);
    expect(permissionItem().status).toBe("resolved");
    expect(permissionItem().resolvedDecision).toEqual(DENY);
  });

  it("jalur lokal: guard responding dilepas event terminal, bukan oleh accepted client", async () => {
    vi.spyOn(client, "respondPermission").mockResolvedValue({ accepted: true });
    const ok = await useStore.getState().respondPermission("s-auth", TOOL_USE_ID, ALLOW);
    expect(ok).toBe(true);
    expect(permissionItem().status).toBe("pending");
    expect(permissionItem().responding).toBe(true);

    emitResolved("s-auth", TOOL_USE_ID, DENY);
    expect(permissionItem().status).toBe("resolved");
    expect(permissionItem().responding).toBe(false);
    expect(permissionItem().resolvedDecision).toEqual(DENY);
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe("running");
  });

  it("multi-pending: resolved pertama tetap waiting_approval, resolved kedua menjadi running", () => {
    useStore.setState({
      timelines: {
        "s-auth": [makePermissionItem("toolu_first"), makePermissionItem("toolu_second")],
        "s-oauth": [],
      },
    });

    emitResolved("s-auth", "toolu_first", ALLOW);
    const items = (useStore.getState().timelines["s-auth"] ?? []).filter(
      (i) => i.kind === "permission",
    );
    expect(items[0]).toMatchObject({ toolUseId: "toolu_first", status: "resolved" });
    expect(items[1]).toMatchObject({ toolUseId: "toolu_second", status: "pending" });
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe(
      "waiting_approval",
    );

    emitResolved("s-auth", "toolu_second", DENY);
    const itemsAfter = (useStore.getState().timelines["s-auth"] ?? []).filter(
      (i) => i.kind === "permission",
    );
    expect(itemsAfter[1]).toMatchObject({ toolUseId: "toolu_second", status: "resolved" });
    expect(itemsAfter[1]).toMatchObject({ resolvedDecision: DENY });
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-auth")?.status).toBe("running");
  });
});

describe("store.initializeFromBackend", () => {
  it("server kosong mempertahankan seed persis", async () => {
    vi.spyOn(client, "listSessions").mockResolvedValue({ sessions: [] });
    const before = useStore.getState().sessions;
    await useStore.getState().initializeFromBackend();
    expect(useStore.getState().sessions).toStrictEqual(before);
  });

  it("listSessions gagal mempertahankan seed tanpa crash", async () => {
    vi.spyOn(client, "listSessions").mockRejectedValue(new Error("server mati"));
    const before = useStore.getState().sessions;
    await expect(useStore.getState().initializeFromBackend()).resolves.toBeUndefined();
    expect(useStore.getState().sessions).toStrictEqual(before);
  });

  it("startup: hidrasi sesi server tetap di Welcome (activeSessionId kosong, bukan sesi pertama)", async () => {
    useStore.setState({ sessions: [], activeSessionId: "", timelines: {}, openTabIds: [] });
    vi.spyOn(client, "listSessions").mockResolvedValue({
      sessions: [
        { sessionId: "srv-9", cwd: "/home/dkaary/my-app", status: "idle" },
      ],
    });
    vi.spyOn(
      client as { getSessionHistory: NonNullable<BackendClient["getSessionHistory"]> },
      "getSessionHistory",
    ).mockRejectedValue(new Error("404 history"));
    await useStore.getState().initializeFromBackend();
    expect(useStore.getState().sessions).toHaveLength(1);
    expect(useStore.getState().activeSessionId).toBe("");
  });

  it("merge sesi server: sesi baru masuk, pendingPermission menjadi kartu pending, history gagal ditoleransi", async () => {
    vi.spyOn(client, "listSessions").mockResolvedValue({
      sessions: [
        {
          sessionId: "srv-1",
          cwd: "/home/dkaary/my-app",
          status: "waiting_approval",
          title: "Sesi server",
          pendingPermission: {
            toolName: "Bash",
            input: { command: "npm test" },
            toolUseID: "toolu_srv",
            suggestions: [],
          },
        },
      ],
    });
    vi.spyOn(
      client as { getSessionHistory: NonNullable<BackendClient["getSessionHistory"]> },
      "getSessionHistory",
    ).mockRejectedValue(new Error("404 history"));
    // subscribeEvents Mock untuk srv-1 tidak relevan; jangan sampai crash.
    await useStore.getState().initializeFromBackend();

    const session = useStore.getState().sessions.find((s) => s.sessionId === "srv-1");
    expect(session?.title).toBe("Sesi server");
    expect(session?.status).toBe("waiting_approval");
    const item = (useStore.getState().timelines["srv-1"] ?? []).find(
      (i) => i.kind === "permission",
    );
    expect(item).toMatchObject({ toolUseId: "toolu_srv", status: "pending" });
  });

  it(">=8 sesi: hanya 1 koneksi global subscribeAllEvents, 0 subscribeEvents per sesi", async () => {
    useStore.setState({ sessions: [], activeSessionId: "", timelines: {}, openTabIds: [] });
    const summaries = Array.from({ length: 8 }, (_, i) => ({
      sessionId: `srv-many-${i}`,
      cwd: "/home/dkaary/my-app",
      status: "idle" as const,
    }));
    vi.spyOn(client, "listSessions").mockResolvedValue({ sessions: summaries });
    vi.spyOn(
      client as { getSessionHistory: NonNullable<BackendClient["getSessionHistory"]> },
      "getSessionHistory",
    ).mockRejectedValue(new Error("404 history"));
    const perSessionSpy = vi.spyOn(client, "subscribeEvents").mockReturnValue(() => undefined);
    const allSpy = vi.fn<(handler: SessionEventHandler) => () => void>(() => () => undefined);
    (client as unknown as { subscribeAllEvents: typeof allSpy }).subscribeAllEvents = allSpy;
    try {
      await useStore.getState().initializeFromBackend();
      expect(useStore.getState().sessions).toHaveLength(8);
      expect(allSpy).toHaveBeenCalledTimes(1);
      expect(allSpy.mock.calls[0]?.[0]).toBeTypeOf("function");
      expect(perSessionSpy).not.toHaveBeenCalled();
    } finally {
      delete (client as unknown as { subscribeAllEvents?: unknown }).subscribeAllEvents;
    }
  });

  it("history sesi pulih menjadi item timeline (user, teks assistant, tool + hasil)", async () => {
    vi.spyOn(client, "listSessions").mockResolvedValue({
      sessions: [{ sessionId: "srv-hist", cwd: "/home/dkaary/my-app", status: "idle" }],
    });
    vi.spyOn(
      client as { getSessionHistory: NonNullable<BackendClient["getSessionHistory"]> },
      "getSessionHistory",
    ).mockResolvedValue({
      sessionId: "srv-hist",
      entries: [
        {
          kind: "user",
          uuid: "u-1",
          message: {
            role: "user",
            content: [{ type: "text", text: "halo pulih" }],
          },
          raw: {},
        },
        {
          kind: "assistant",
          uuid: "a-1",
          message: {
            role: "assistant",
            model: "model-x",
            content: [{ type: "text", text: "hai pulih" }],
          },
          raw: {},
        },
        {
          kind: "assistant",
          uuid: "a-2",
          message: {
            role: "assistant",
            model: "model-x",
            content: [
              { type: "tool_use", id: "toolu_hist", name: "Bash", input: { command: "ls" } },
            ],
          },
          raw: {},
        },
        {
          kind: "user",
          uuid: "u-2",
          message: {
            role: "user",
            content: [
              { type: "tool_result", tool_use_id: "toolu_hist", content: "ok" },
            ],
          },
          raw: {},
        },
      ],
    });
    await useStore.getState().initializeFromBackend();

    const items = useStore.getState().timelines["srv-hist"] ?? [];
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ kind: "user", text: "halo pulih" });
    expect(items[1]).toMatchObject({ kind: "text", text: "hai pulih", model: "model-x" });
    expect(items[2]).toMatchObject({
      kind: "tool",
      toolUseId: "toolu_hist",
      name: "Bash",
      status: "done",
      result: "ok",
    });
  });
});

describe("store router Fase 2A", () => {
  const STATUS: RouterStatus = {
    online: true,
    baseUrl: "http://127.0.0.1:20128/v1",
    latencyMs: 12,
    tokenConfigured: true,
    aliases: { opus: "m-opus", sonnet: "m-sonnet", haiku: "m-haiku", fable: "m-fable" },
  };

  beforeEach(() => {
    resetRouterFailureStreak();
    useStore.setState({
      routerStatus: null,
      routerModels: null,
      routerLoading: false,
      routerError: null,
      newSessionOptions: { cwd: "/home/dkaary/my-app" },
    });
  });

  function setOnlineStatus(): void {
    useStore.setState({ routerStatus: { ...STATUS, aliases: { ...STATUS.aliases } } });
  }

  // getWelcomeGreeting opsional di BackendClient; cast NonNullable agar
  // spyOn terketik (objek client yang sama, hanya bentuk tipe dipertegas).
  const greetingClient = client as BackendClient & {
    getWelcomeGreeting: NonNullable<BackendClient["getWelcomeGreeting"]>;
  };

  it("refreshRouterStatus sukses memperbarui state dan mengembalikan status", async () => {
    vi.spyOn(client, "getRouterStatus").mockResolvedValue(STATUS);
    const result = await useStore.getState().refreshRouterStatus();
    expect(result).toEqual(STATUS);
    const state = useStore.getState();
    expect(state.routerStatus).toEqual(STATUS);
    expect(state.routerError).toBeNull();
    expect(state.routerLoading).toBe(false);
  });

  it("refreshModels meneruskan argumen refresh dan memperbarui routerModels", async () => {
    const body = {
      aliases: STATUS.aliases,
      models: [{ id: "m-opus", ownedBy: "9router" }],
      fetchedAt: "2026-01-01T00:00:00.000Z",
    };
    const spy = vi.spyOn(client, "listModels").mockResolvedValue(body);
    await useStore.getState().refreshModels(true);
    expect(spy).toHaveBeenCalledWith(true);
    expect(useStore.getState().routerModels).toEqual(body);
    expect(useStore.getState().routerError).toBeNull();
  });

  it("saveAliases hanya mengirim field berubah dan memperbarui aliases di status+models", async () => {
    setOnlineStatus();
    useStore.setState({
      routerModels: {
        aliases: { ...STATUS.aliases },
        models: [],
        fetchedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    const finalAliases = { ...STATUS.aliases, opus: "m-opus-baru" };
    const spy = vi
      .spyOn(client, "updateRouterAliases")
      .mockResolvedValue({ aliases: finalAliases });

    const ok = await useStore.getState().saveAliases({ opus: "m-opus-baru" });

    expect(ok).toBe(true);
    expect(spy).toHaveBeenCalledWith({ opus: "m-opus-baru" });
    const state = useStore.getState();
    expect(state.routerStatus?.aliases).toEqual(finalAliases);
    expect(state.routerModels?.aliases).toEqual(finalAliases);
    expect(state.routerError).toBeNull();
  });

  it("saveAliases gagal mengembalikan false, error generik tanpa detail token, aliases tetap", async () => {
    setOnlineStatus();
    vi.spyOn(client, "updateRouterAliases").mockRejectedValue(
      new Error("synthetic failure tok-sintetis"),
    );
    const ok = await useStore.getState().saveAliases({ opus: "m-baru" });
    expect(ok).toBe(false);
    const state = useStore.getState();
    expect(state.routerError).toBeTruthy();
    expect(state.routerError).not.toContain("tok-sintetis");
    expect(state.routerStatus?.aliases).toEqual(STATUS.aliases);
  });

  it("polling: kegagalan pertama tidak menandai offline; kedua menandai offline mempertahankan data terakhir", async () => {
    setOnlineStatus();
    vi.spyOn(client, "getRouterStatus").mockRejectedValue(new Error("synthetic down"));

    await useStore.getState().refreshRouterStatus();
    let state = useStore.getState();
    expect(state.routerStatus?.online).toBe(true);
    expect(state.routerStatus?.aliases).toEqual(STATUS.aliases);
    expect(state.routerError).toBeTruthy();
    expect(state.routerLoading).toBe(false);

    await useStore.getState().refreshRouterStatus();
    state = useStore.getState();
    expect(state.routerStatus?.online).toBe(false);
    expect(state.routerStatus?.latencyMs).toBeNull();
    expect(state.routerStatus?.baseUrl).toBe(STATUS.baseUrl);
    expect(state.routerStatus?.aliases).toEqual(STATUS.aliases);
  });

  it("routerStatusAfterFailure langsung: streak < ambang mempertahankan previous persis", () => {
    expect(ROUTER_OFFLINE_STREAK).toBe(2);
    expect(routerStatusAfterFailure(STATUS, 1)).toBe(STATUS);
    const offline = routerStatusAfterFailure(STATUS, ROUTER_OFFLINE_STREAK);
    expect(offline?.online).toBe(false);
    expect(offline?.baseUrl).toBe(STATUS.baseUrl);
    expect(routerStatusAfterFailure(null, 1)).toBeNull();
    expect(routerStatusAfterFailure(null, ROUTER_OFFLINE_STREAK)?.online).toBe(false);
  });

  it("greeting kosong mempertahankan teks ready sebelumnya", async () => {
    useStore.setState({
      welcomeGreeting: { status: "ready", text: "Siap berkarya malam ini?", model: "m-greeting" },
    });
    vi.spyOn(greetingClient, "getWelcomeGreeting").mockResolvedValue({
      ok: false,
      model: "m-greeting",
      latencyMs: null,
      error: "9Router mengembalikan teks greeting kosong",
    });

    await useStore.getState().refreshWelcomeGreeting();

    expect(useStore.getState().welcomeGreeting.text).toBe("Siap berkarya malam ini?");
  });

  it("greeting kosong tanpa teks sebelumnya menyisakan text null untuk headline Connecting", async () => {
    useStore.setState({ welcomeGreeting: { status: "loading", text: null } });
    vi.spyOn(greetingClient, "getWelcomeGreeting").mockResolvedValue({
      ok: false,
      latencyMs: null,
      error: "9Router mengembalikan teks greeting kosong",
    });

    await useStore.getState().refreshWelcomeGreeting();

    expect(useStore.getState().welcomeGreeting.text).toBeNull();
  });

  it("refreshRouterStatus offline mempertahankan teks greeting ready sebelumnya", async () => {
    useStore.setState({
      welcomeGreeting: { status: "ready", text: "Siap berkarya malam ini?" },
    });
    vi.spyOn(client, "getRouterStatus").mockResolvedValue({
      ...STATUS,
      online: false,
      latencyMs: null,
      error: "9Router tidak dapat dijangkau",
    });

    await useStore.getState().refreshRouterStatus();

    expect(useStore.getState().welcomeGreeting.text).toBe("Siap berkarya malam ini?");
  });

  it("newSession meneruskan cwd/model/effort/permissionMode ke client.startSession", async () => {
    const spy = vi
      .spyOn(client, "startSession")
      .mockResolvedValue({ sessionId: "s-new", cwd: "/tmp/proj-x" });
    useStore.getState().setNewSessionOptions({
      cwd: "/tmp/proj-x",
      model: "m-opus",
      effort: "high",
      permissionMode: "manual",
    });

    await useStore.getState().newSession();

    expect(spy).toHaveBeenCalledWith({
      cwd: "/tmp/proj-x",
      model: "m-opus",
      effort: "high",
      permissionMode: "manual",
    });
    const session = useStore.getState().sessions.find((s) => s.sessionId === "s-new");
    expect(session).toMatchObject({
      cwd: "/tmp/proj-x",
      model: "m-opus",
      permissionMode: "manual",
    });
    expect(useStore.getState().activeSessionId).toBe("s-new");
  });

  it("newSession hanya dengan cwd terpilih tidak mengirim model/effort/permissionMode", async () => {
    const spy = vi
      .spyOn(client, "startSession")
      .mockResolvedValue({ sessionId: "s-cwd", cwd: "/tmp/only-cwd" });
    useStore.setState({ newSessionOptions: { cwd: "/tmp/only-cwd" } });

    await useStore.getState().newSession();

    expect(spy).toHaveBeenCalledWith({ cwd: "/tmp/only-cwd" });
    expect(Object.keys(spy.mock.calls[0]?.[0] ?? {})).toEqual(["cwd"]);
  });

  it("cwd kosong = No Project: setter menerima cwd kosong; newSession memakai allowedRoots[0] dan cwd opsi tetap kosong", async () => {
    useStore.getState().setNewSessionOptions({ cwd: "/tmp/keep" });
    useStore.getState().setNewSessionOptions({ cwd: "" });
    expect(useStore.getState().newSessionOptions.cwd).toBe("");

    const spy = vi
      .spyOn(client, "startSession")
      .mockResolvedValue({ sessionId: "s-noproject", cwd: "/tmp" });
    useStore.setState({
      allowedRoots: ["/tmp"],
      newSessionOptions: { cwd: "" },
    });
    await useStore.getState().newSession();
    expect(spy).toHaveBeenCalledWith({ cwd: "/tmp" });
    // Opsi tetap No Project agar chat berikutnya juga tanpa folder.
    expect(useStore.getState().newSessionOptions.cwd).toBe("");
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-noproject")?.cwd).toBe("/tmp");
  });

  it("newSession No Project tanpa allowedRoots jatuh ke induk workspaces[0].path", async () => {
    const spy = vi
      .spyOn(client, "startSession")
      .mockResolvedValue({ sessionId: "s-ws-fallback", cwd: "/tmp" });
    useStore.setState({
      allowedRoots: [],
      newSessionOptions: { cwd: "" },
      workspaces: [{ name: "ws-first", path: "/tmp/ws-first", isGit: false }],
    });
    await useStore.getState().newSession();
    expect(spy).toHaveBeenCalledWith({ cwd: "/tmp" });
  });

  it("refreshWorkspaces tidak mengisi cwd pertama: default tetap No Project, allowedRoots tersimpan", async () => {
    const fake = vi.fn(async () => ({
      workspaces: [{ name: "p1", path: "/tmp/p1", isGit: false }],
      allowedRoots: ["/tmp"],
    }));
    (client as unknown as { listWorkspaces: typeof fake }).listWorkspaces = fake;
    useStore.setState({ activeSessionId: "", newSessionOptions: { cwd: "" } });
    try {
      await useStore.getState().refreshWorkspaces();
      expect(useStore.getState().newSessionOptions.cwd).toBe("");
      expect(useStore.getState().allowedRoots).toEqual(["/tmp"]);
    } finally {
      delete (client as unknown as { listWorkspaces?: unknown }).listWorkspaces;
    }
  });

  it("sendMessage dari layar Welcome (tanpa sesi aktif) otomatis membuat sesi dan mengirim pesan", async () => {
    const startSpy = vi
      .spyOn(client, "startSession")
      .mockResolvedValue({ sessionId: "s-auto", cwd: "/tmp/proj" });
    const sendSpy = vi
      .spyOn(client, "sendMessage")
      .mockResolvedValue({ accepted: true });
    vi.spyOn(client, "subscribeEvents").mockReturnValue(() => undefined);

    useStore.setState({
      sessions: [],
      activeSessionId: "",
      timelines: {},
      attachments: { __welcome__: ["@README.md"] },
      newSessionOptions: { cwd: "/tmp/proj" },
    });

    await useStore.getState().sendMessage("Halo Claude");

    expect(startSpy).toHaveBeenCalledWith({ cwd: "/tmp/proj" });
    expect(sendSpy).toHaveBeenCalledWith({
      sessionId: "s-auto",
      text: "Halo Claude",
      attachments: ["@README.md"],
    });
    expect(useStore.getState().activeSessionId).toBe("s-auto");
    expect(useStore.getState().sessions[0]?.title).toBe("Halo Claude");
    expect(useStore.getState().attachments.__welcome__).toEqual([]);
  });

  it("openDraftSession tidak membuat sesi di server; sesi dibuat saat pesan pertama dikirim", async () => {
    const startSpy = vi.spyOn(client, "startSession").mockResolvedValue({ sessionId: "s-draft", cwd: "/tmp/proj" });
    vi.spyOn(client, "sendMessage").mockResolvedValue({ accepted: true });
    vi.spyOn(client, "subscribeEvents").mockReturnValue(() => undefined);
    useStore.setState({
      sessions: [{ sessionId: "s-old", cwd: "/tmp/proj", title: "Lama", status: "idle", updatedLabel: "now" }],
      activeSessionId: "s-old",
      timelines: { "s-old": [{ kind: "user", id: "u0", text: "lama" }] },
      newSessionOptions: { cwd: "" },
    } as never);

    useStore.getState().openDraftSession("/tmp/proj");

    expect(startSpy).not.toHaveBeenCalled();
    expect(useStore.getState().activeSessionId).toBe("");
    expect(useStore.getState().sessions.map((s) => s.sessionId)).toEqual(["s-old"]);
    expect(useStore.getState().newSessionOptions.cwd).toBe("/tmp/proj");

    await useStore.getState().sendMessage("halo dari draft");
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(useStore.getState().activeSessionId).toBe("s-draft");
  });

  it("judul sesi otomatis = ringkasan singkat (bukan kalimat pertama) dan dipersist via renameSession", async () => {
    vi.spyOn(client, "startSession").mockResolvedValue({ sessionId: "s-title", cwd: "/tmp/proj" });
    vi.spyOn(client, "sendMessage").mockResolvedValue({ accepted: true });
    vi.spyOn(client, "subscribeEvents").mockReturnValue(() => undefined);
    const renameSpy = vi.fn().mockResolvedValue({ sessionId: "s-title", title: "" });
    (client as unknown as { renameSession?: unknown }).renameSession = renameSpy;
    try {
      useStore.setState({
        sessions: [],
        activeSessionId: "",
        timelines: {},
        attachments: {},
        newSessionOptions: { cwd: "/tmp/proj" },
      } as never);

      await useStore.getState().sendMessage(
        "Tolong buatkan aplikasi kasir untuk toko kopi dengan pembayaran QRIS dan laporan harian yang lengkap sekali ya",
      );

      const title = useStore.getState().sessions[0]?.title ?? "";
      expect(title).not.toBe("Tolong buatkan aplikasi kasir untuk toko kopi dengan");
      expect(title.toLowerCase()).not.toContain("tolong");
      expect(title.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(6);
      expect(title.length).toBeLessThanOrEqual(49);
      expect(title.toLowerCase()).toContain("kasir");
      expect(renameSpy).toHaveBeenCalledWith({ sessionId: "s-title", title });
      const renameOrder = renameSpy.mock.invocationCallOrder[0] ?? 0;
      const sendOrder =
        vi.mocked(client.sendMessage).mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER;
      expect(renameOrder).toBeLessThan(sendOrder);
    } finally {
      delete (client as unknown as { renameSession?: unknown }).renameSession;
    }
  });

  it("multi-turn text_delta + assistant event tidak menimpa atau menduplikasi balasan", async () => {
    let handler: ((env: import("@claude-gui/shared").SessionEventEnvelope) => void) | null = null;
    vi.spyOn(client, "startSession").mockResolvedValue({ sessionId: "s-mt", cwd: "/tmp/proj" });
    vi.spyOn(client, "sendMessage").mockResolvedValue({ accepted: true });
    vi.spyOn(client, "subscribeEvents").mockImplementation((_id, cb) => {
      handler = cb;
      return () => undefined;
    });

    useStore.setState({ sessions: [], activeSessionId: "", timelines: {}, newSessionOptions: { cwd: "/tmp/proj" } });
    await useStore.getState().sendMessage("Turn 1");
    expect(handler).not.toBeNull();

    // Status requesting harus tetap running
    handler!({
      sessionId: "s-mt",
      seq: 1,
      event: { type: "system", subtype: "status", status: "requesting" },
    });
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-mt")?.status).toBe("running");

    // Turn 1: stream_event lalu assistant dengan teks sama -> jangan duplikat!
    handler!({
      sessionId: "s-mt",
      seq: 2,
      event: {
        type: "stream_event",
        event: {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Balasan satu" },
        },
      },
    });
    handler!({
      sessionId: "s-mt",
      seq: 3,
      event: {
        type: "assistant",
        message: {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "mock-opus",
          content: [{ type: "text", text: "Balasan satu" }],
        },
      },
    });
    handler!({
      sessionId: "s-mt",
      seq: 4,
      event: { type: "result", subtype: "success", is_error: false, duration_ms: 100 },
    });

    // Turn 2: index 0 lagi -> harus membuat TextItem terpisah, bukan menimpa Turn 1!
    await useStore.getState().sendMessage("Turn 2");
    handler!({
      sessionId: "s-mt",
      seq: 5,
      event: {
        type: "stream_event",
        event: {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Balasan dua" },
        },
      },
    });
    handler!({
      sessionId: "s-mt",
      seq: 6,
      event: { type: "result", subtype: "success", is_error: false, duration_ms: 120 },
    });

    const texts = (useStore.getState().timelines["s-mt"] ?? [])
      .filter((x) => x.kind === "text")
      .map((x) => x.text);
    expect(texts).toEqual(["Balasan satu", "Balasan dua"]);
  });

  it("rewindSession mode both memotong timeline persis sebelum turn target dan mengembalikan prompt ke draft", async () => {
    const rewindMock = vi.fn().mockResolvedValue({
      ok: true,
      mode: "both",
      turnIndex: 1,
      checkpointId: "cp-1",
      restoredFiles: ["app.ts"],
    });
    (client as { rewindSession?: typeof rewindMock }).rewindSession = rewindMock;

    useStore.setState({
      sessions: [{ sessionId: "s-rw", cwd: "/tmp/proj", title: "Test", status: "idle", updatedLabel: "now" }],
      activeSessionId: "s-rw",
      timelines: {
        "s-rw": [
          { kind: "user", id: "u0", text: "Pesan pertama" },
          { kind: "text", id: "t0", text: "Balasan pertama" },
          { kind: "user", id: "u1", text: "Pesan kedua" },
          { kind: "text", id: "t1", text: "Balasan kedua" },
        ],
      },
      drafts: {},
    });

    const ok = await useStore.getState().rewindSession(1, "both");
    expect(ok).toBe(true);
    expect(rewindMock).toHaveBeenCalledWith({ sessionId: "s-rw", turnIndex: 1, mode: "both" });
    expect(useStore.getState().timelines["s-rw"]?.map((x) => x.id)).toEqual(["u0", "t0"]);
    expect(useStore.getState().drafts["s-rw"]).toBe("Pesan kedua");
    delete (client as { rewindSession?: typeof rewindMock }).rewindSession;
  });

  it("P1 F07: messageModelOverride diteruskan ke sendMessage dan model aktual dari assistant event tercatat di TextItem", async () => {
    let handler: ((env: import("@claude-gui/shared").SessionEventEnvelope) => void) | null = null;
    vi.spyOn(client, "startSession").mockResolvedValue({ sessionId: "s-p1", cwd: "/tmp/proj" });
    const sendSpy = vi.spyOn(client, "sendMessage").mockResolvedValue({ accepted: true });
    vi.spyOn(client, "subscribeEvents").mockImplementation((_id, cb) => {
      handler = cb;
      return () => undefined;
    });

    useStore.setState({
      sessions: [],
      activeSessionId: "",
      timelines: {},
      newSessionOptions: { cwd: "/tmp/proj" },
      messageModelOverride: "beta/backup:free",
    });

    await useStore.getState().sendMessage("Tes override model");
    expect(sendSpy).toHaveBeenCalledWith({
      sessionId: "s-p1",
      text: "Tes override model",
      attachments: [],
      model: "beta/backup:free",
    });

    handler!({
      sessionId: "s-p1",
      seq: 1,
      event: {
        type: "assistant",
        message: {
          id: "msg-p1",
          type: "message",
          role: "assistant",
          model: "beta/backup:free",
          content: [{ type: "text", text: "Dijawab oleh beta" }],
        },
      },
    });

    const textItem = (useStore.getState().timelines["s-p1"] ?? []).find((x) => x.kind === "text");
    expect(textItem?.kind === "text" ? textItem.model : undefined).toBe("beta/backup:free");
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s-p1")?.model).toBe("beta/backup:free");
    useStore.setState({ messageModelOverride: undefined });
  });

  it("Parallel Session Tabs & Image Attachments: mengelola banyak tab sekaligus dan meneruskan gambar ke backend", async () => {
    const sendSpy = vi.spyOn(client, "sendMessage").mockResolvedValue({ accepted: true });
    vi.spyOn(client, "subscribeEvents").mockReturnValue(() => undefined);

    useStore.setState({
      sessions: [
        { sessionId: "tab-a", cwd: "/tmp/proj-a", title: "Proyek A", status: "idle", updatedLabel: "now" },
        { sessionId: "tab-b", cwd: "/tmp/proj-b", title: "Proyek B", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "tab-a",
      openTabIds: ["tab-a"],
      timelines: { "tab-a": [], "tab-b": [] },
      imageAttachments: {},
      resolvedReferences: {},
      messageModelOverride: undefined,
    });

    useStore.getState().setActiveSession("tab-b");
    expect(useStore.getState().openTabIds).toEqual(["tab-a", "tab-b"]);
    expect(useStore.getState().activeSessionId).toBe("tab-b");

    useStore.getState().addImageAttachment("tab-b", {
      id: "img-1",
      name: "ui.png",
      mediaType: "image/png",
      dataBase64: "AAAA",
      sizeBytes: 3,
    });
    await useStore.getState().sendMessage("Cek gambar");

    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "tab-b",
        text: "Cek gambar",
        images: [expect.objectContaining({ name: "ui.png", mediaType: "image/png" })],
      }),
    );
    expect(useStore.getState().imageAttachments["tab-b"]).toEqual([]);

    useStore.getState().closeTab("tab-b");
    expect(useStore.getState().openTabIds).toEqual(["tab-a"]);
    expect(useStore.getState().activeSessionId).toBe("tab-a");
  });

  it("Unified Slash Commands: unknown command displays suggestions without sending plain text, /swarm without args shows usage", async () => {
    const sendSpy = vi.spyOn(client, "sendMessage").mockResolvedValue({ accepted: true });
    const resolveMock = vi.fn(async (input: { cwd: string; rawInput: string }) => {
      if (input.rawInput === "/swarm") {
        return {
          status: "usage" as const,
          commandName: "swarm",
          args: "",
          source: "built-in" as const,
          usage: "Penggunaan: /swarm <tujuan>",
        };
      }
      return {
        status: "unknown" as const,
        commandName: "compct",
        args: "",
        suggestions: ["/compact"],
        message: 'Perintah "/compct" tidak dikenal. Mungkin maksud Anda: /compact',
      };
    });
    (client as { resolveSlashCommand?: typeof resolveMock }).resolveSlashCommand = resolveMock;

    useStore.setState({
      sessions: [
        { sessionId: "s-cmd", cwd: "/tmp/proj", title: "Cmd test", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s-cmd",
      timelines: { "s-cmd": [] },
      commandFeedback: null,
    });

    await useStore.getState().sendMessage("/compct");
    expect(sendSpy).not.toHaveBeenCalled();
    expect(useStore.getState().commandFeedback?.kind).toBe("unknown");
    expect(useStore.getState().commandFeedback?.suggestions).toContain("/compact");

    await useStore.getState().sendMessage("/swarm");
    expect(sendSpy).not.toHaveBeenCalled();
    expect(useStore.getState().commandFeedback?.kind).toBe("usage");
    expect(useStore.getState().commandFeedback?.body).toContain("/swarm <tujuan>");

    delete (client as { resolveSlashCommand?: typeof resolveMock }).resolveSlashCommand;
  });
});

describe("store toolPage & userProfile", () => {
  it("openToolPage membuka halaman alat dan menutup SwarmBoard; setSwarmBoardOpen(true) menutup halaman alat", () => {
    useStore.setState({ toolPage: null, swarmBoardOpen: true });
    useStore.getState().openToolPage("skills");
    expect(useStore.getState().toolPage).toBe("skills");
    expect(useStore.getState().swarmBoardOpen).toBe(false);

    useStore.getState().setSwarmBoardOpen(true);
    expect(useStore.getState().swarmBoardOpen).toBe(true);
    expect(useStore.getState().toolPage).toBeNull();
  });

  it("setActiveSession menutup halaman alat", () => {
    useStore.setState({ toolPage: "mcp" });
    useStore.getState().setActiveSession("s-auth");
    expect(useStore.getState().toolPage).toBeNull();
  });

  it("openProjectPage membuka halaman proyek dan menutup halaman alat + SwarmBoard (mutual exclusion)", () => {
    useStore.setState({ projectPagePath: null, toolPage: "skills", swarmBoardOpen: true });
    useStore.getState().openProjectPage("/tmp/lain");
    expect(useStore.getState().projectPagePath).toBe("/tmp/lain");
    expect(useStore.getState().toolPage).toBeNull();
    expect(useStore.getState().swarmBoardOpen).toBe(false);

    useStore.getState().openToolPage("mcp");
    expect(useStore.getState().projectPagePath).toBeNull();
    expect(useStore.getState().toolPage).toBe("mcp");

    useStore.getState().openProjectPage("/tmp/lain");
    useStore.getState().setSwarmBoardOpen(true);
    expect(useStore.getState().projectPagePath).toBeNull();
    expect(useStore.getState().toolPage).toBeNull();

    useStore.getState().openProjectPage("/tmp/lain");
    useStore.getState().setActiveSession("s-auth");
    expect(useStore.getState().projectPagePath).toBeNull();
  });

  it("toggleSessionPinned/toggleSessionUnread/moveSessionToProject bekerja; setActiveSession membersihkan unread", () => {
    useStore.setState({
      pinnedSessionIds: [],
      unreadSessionIds: [],
      sessions: [
        { sessionId: "sx", cwd: "/tmp/a", title: "X", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "",
    });
    useStore.getState().toggleSessionPinned("sx");
    expect(useStore.getState().pinnedSessionIds).toEqual(["sx"]);
    useStore.getState().toggleSessionPinned("sx");
    expect(useStore.getState().pinnedSessionIds).toEqual([]);

    useStore.getState().toggleSessionUnread("sx");
    expect(useStore.getState().unreadSessionIds).toEqual(["sx"]);
    useStore.getState().setActiveSession("sx");
    expect(useStore.getState().unreadSessionIds).toEqual([]);

    useStore.getState().moveSessionToProject("sx", "/tmp/b");
    expect(useStore.getState().sessions.find((s) => s.sessionId === "sx")?.cwd).toBe("/tmp/b");
  });

  it("openProjectsPage membuka halaman daftar proyek dan menutup halaman alat/proyek/SwarmBoard", () => {
    useStore.setState({ projectsPageOpen: false, toolPage: "skills", projectPagePath: "/tmp/x", swarmBoardOpen: true });
    useStore.getState().openProjectsPage();
    expect(useStore.getState().projectsPageOpen).toBe(true);
    expect(useStore.getState().toolPage).toBeNull();
    expect(useStore.getState().projectPagePath).toBeNull();
    expect(useStore.getState().swarmBoardOpen).toBe(false);

    // Halaman lain menutup daftar proyek.
    useStore.getState().openProjectPage("/tmp/lain");
    expect(useStore.getState().projectsPageOpen).toBe(false);
    expect(useStore.getState().projectPagePath).toBe("/tmp/lain");

    useStore.getState().openProjectsPage();
    useStore.getState().openToolPage("mcp");
    expect(useStore.getState().projectsPageOpen).toBe(false);
    expect(useStore.getState().toolPage).toBe("mcp");

    useStore.getState().openProjectsPage();
    useStore.getState().setActiveSession("s-auth");
    expect(useStore.getState().projectsPageOpen).toBe(false);
  });

  it("refreshUserProfile no-op aman di mock client (tanpa getUserProfile)", async () => {
    useStore.setState({ userProfile: null });
    await expect(useStore.getState().refreshUserProfile()).resolves.toBeUndefined();
    expect(useStore.getState().userProfile).toBeNull();
  });

  it("refreshUserProfile menyimpan username dari client bila tersedia", async () => {
    const profileMock = vi.fn().mockResolvedValue({ username: "dkaary" });
    (client as { getUserProfile?: typeof profileMock }).getUserProfile = profileMock;
    try {
      await useStore.getState().refreshUserProfile();
      expect(profileMock).toHaveBeenCalledTimes(1);
      expect(useStore.getState().userProfile).toEqual({ username: "dkaary" });
    } finally {
      delete (client as { getUserProfile?: typeof profileMock }).getUserProfile;
      useStore.setState({ userProfile: null });
    }
  });
});

describe("useStore pengaturan global bekerja tanpa proyek/cwd aktif", () => {
  function clearActiveCwd() {
    useStore.setState({
      sessions: [],
      activeSessionId: "",
      workspaces: [],
      newSessionOptions: { cwd: "" },
      projectSafetyPolicy: null,
      verifyConfig: null,
      hooks: [],
      hookRuns: [],
    });
  }

  it("refresh/update/rule safety tetap memanggil backend walau cwd kosong", async () => {
    clearActiveCwd();
    const policy = { cwd: "*", rules: [], allowSecretFiles: true, allowOutsideWorkspace: false };
    const getSpy = vi.fn().mockResolvedValue(policy);
    const flagsSpy = vi.fn().mockResolvedValue(policy);
    const addSpy = vi.fn().mockResolvedValue({
      ...policy,
      rules: [{ id: "r1", actionClass: "shell", pattern: "Bash:npm test", behavior: "always_allow", createdAt: "now" }],
    });
    const delSpy = vi.fn().mockResolvedValue(policy);
    const c = client as unknown as Record<string, unknown>;
    c.getProjectSafetyPolicy = getSpy;
    c.updateProjectSafetyFlags = flagsSpy;
    c.addProjectSafetyRule = addSpy;
    c.deleteProjectSafetyRule = delSpy;
    try {
      await useStore.getState().refreshProjectSafetyPolicy();
      expect(getSpy).toHaveBeenCalledWith(undefined);
      await useStore.getState().updateProjectSafetyFlags({ allowSecretFiles: true });
      expect(flagsSpy).toHaveBeenCalledWith({ allowSecretFiles: true });
      await useStore.getState().addProjectSafetyRule("shell", "Bash:npm test", "always_allow");
      expect(addSpy).toHaveBeenCalledWith({
        actionClass: "shell",
        pattern: "Bash:npm test",
        behavior: "always_allow",
      });
      expect(useStore.getState().projectSafetyPolicy?.rules).toHaveLength(1);
      await useStore.getState().deleteProjectSafetyRule("r1");
      expect(delSpy).toHaveBeenCalledWith(undefined, "r1");
      expect(useStore.getState().projectSafetyPolicy?.rules).toHaveLength(0);
    } finally {
      delete c.getProjectSafetyPolicy;
      delete c.updateProjectSafetyFlags;
      delete c.addProjectSafetyRule;
      delete c.deleteProjectSafetyRule;
    }
  });

  it("refreshVerifyConfig & updateVerifyConfig bekerja tanpa cwd aktif", async () => {
    clearActiveCwd();
    const cfg = { cwd: "*", enabled: true, commands: ["npm test"], detectedCommands: [], maxRetries: 2 };
    const getSpy = vi.fn().mockResolvedValue(cfg);
    const updSpy = vi.fn().mockResolvedValue(cfg);
    const c = client as unknown as Record<string, unknown>;
    c.getVerifyConfig = getSpy;
    c.updateVerifyConfig = updSpy;
    try {
      await useStore.getState().refreshVerifyConfig();
      expect(getSpy).toHaveBeenCalledWith(undefined);
      await useStore.getState().updateVerifyConfig({ enabled: true });
      expect(updSpy).toHaveBeenCalledWith({ enabled: true });
      expect(useStore.getState().verifyConfig?.enabled).toBe(true);
    } finally {
      delete c.getVerifyConfig;
      delete c.updateVerifyConfig;
    }
  });

  it("saveHook mengirim hook global tanpa cwd/projectScoped walau ada cwd aktif", async () => {
    const saveSpy = vi.fn().mockResolvedValue({ hooks: [], recentRuns: [] });
    const c = client as unknown as Record<string, unknown>;
    c.saveHook = saveSpy;
    try {
      await useStore.getState().saveHook({
        name: "Prettier",
        event: "after_edit",
        command: "npx prettier --write $CLAUDE_HOOK_FILE",
        enabled: true,
      });
      expect(saveSpy).toHaveBeenCalledWith({
        name: "Prettier",
        event: "after_edit",
        command: "npx prettier --write $CLAUDE_HOOK_FILE",
        enabled: true,
      });
    } finally {
      delete c.saveHook;
    }
  });

  it("recordRecentProject: dedupe, terbaru di depan, abaikan No Project", () => {
    useStore.setState({ allowedRoots: ["/tmp"], recentProjects: [] });
    useStore.getState().recordRecentProject("/tmp/proj-a");
    useStore.getState().recordRecentProject("/tmp/proj-b");
    useStore.getState().recordRecentProject("/tmp/proj-a");
    useStore.getState().recordRecentProject("/tmp");
    expect(useStore.getState().recentProjects).toEqual(["/tmp/proj-a", "/tmp/proj-b"]);
  });
});
