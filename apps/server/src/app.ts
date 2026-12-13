import { Hono } from "hono";
import type { ServerConfig } from "./config.js";
import { createAuthMiddleware } from "./auth.js";
import {
  ApiError,
  formatZodIssues,
  internalError,
  validationError,
} from "./errors.js";
import type { SessionManager } from "./session-manager.js";
import type { RouterClient } from "./router-client.js";
import { createRouterClient } from "./router-client.js";
import { createStaticWebMiddleware } from "./static-web.js";
import {
  listModelsResultSchema,
  listSessionsResultSchema,
  respondPermissionInputSchema,
  routerStatusSchema,
  sendMessageInputSchema,
  startSessionInputSchema,
  stopSessionInputSchema,
  updateRouterAliasesInputSchema,
  updateRouterAliasesResultSchema,
  type SessionEventEnvelope,
} from "@claude-gui/shared";
import { z } from "zod";

const respondBodySchema = z.object({ decision: respondPermissionInputSchema.shape.decision });
const stopBodySchema = stopSessionInputSchema;
const afterSeqQuerySchema = z.object({
  afterSeq: z.coerce.number().int().nonnegative().optional(),
});

async function readJsonBody(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw validationError("Body bukan JSON valid");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * attachments dari FE saat ini hanya berupa path string. Server TIDAK
 * menyisipkannya ke prompt SDK (tidak ada bukti bentuk lampiran di spike);
 * path di luar allowed roots ditolak request (400) agar tidak ada jalur
 * baca diam-diam, path di dalam roots diterima dan diabaikan pada Fase 1.
 * Ini didokumentasikan eksplisit di README.
 */
function assertAttachmentsAllowed(
  attachments: string[] | undefined,
  allowedRoots: readonly string[],
): void {
  if (attachments === undefined) return;
  for (const att of attachments) {
    const absolute = att.startsWith("/") ? att : `${process.cwd()}/${att}`;
    const parts = absolute.split("/").reduce<string[]>((acc, seg) => {
      if (seg === "" || seg === ".") return acc;
      if (seg === "..") acc.pop();
      else acc.push(seg);
      return acc;
    }, []);
    const normalized = `/${parts.join("/")}`;
    const under = allowedRoots.some((root) => {
      const base = root.endsWith("/") && root.length > 1 ? root.slice(0, -1) : root;
      return normalized === base || normalized.startsWith(`${base}/`);
    });
    if (!under) {
      throw validationError(`attachment di luar allowed roots: ${att}`);
    }
  }
}

export interface AppDeps {
  config: ServerConfig;
  sessions: SessionManager;
  /** Injectable untuk test; default dibangun dari config.settingsFile. */
  router?: RouterClient;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const router: RouterClient =
    deps.router ?? createRouterClient({ settingsFile: deps.config.settingsFile });

  // Auth HANYA untuk /v1/* (Fase 2A): file statis web tidak butuh token agar
  // halaman Electron dapat dimuat dari origin server yang sama.
  app.use("/v1/*", createAuthMiddleware(deps.config));
  app.use("*", createStaticWebMiddleware(deps.config.webDistDir));

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(err.toBody(), err.status as 400 | 401 | 403 | 404 | 409 | 500);
    }
    return c.json(internalError().toBody(), 500);
  });

  app.get("/v1/health", (c) => c.json({ ok: true }));

  app.get("/v1/router/status", async (c) => {
    const status = await router.getRouterStatus();
    return c.json(routerStatusSchema.parse(status));
  });

  app.get("/v1/models", async (c) => {
    const refreshParam = c.req.query("refresh");
    const refresh = refreshParam === "1" || refreshParam === "true";
    const result = await router.listModels(refresh);
    return c.json(listModelsResultSchema.parse(result));
  });

  app.put("/v1/router/aliases", async (c) => {
    const body = await readJsonBody(c);
    const parsed = updateRouterAliasesInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError(
        "Body updateRouterAliases tidak valid",
        formatZodIssues(parsed.error.issues),
      );
    }
    const value = parsed.data;
    const hasAnyField =
      value.opus !== undefined ||
      value.sonnet !== undefined ||
      value.haiku !== undefined ||
      value.fable !== undefined;
    if (!hasAnyField) {
      throw validationError(
        "Body updateRouterAliases kosong: berikan minimal satu field alias (opus/sonnet/haiku/fable)",
      );
    }
    const result = await router.updateAliases(value);
    return c.json(updateRouterAliasesResultSchema.parse(result));
  });

  app.get("/v1/sessions", (c) => {
    const result = listSessionsResultSchema.parse({ sessions: deps.sessions.listSessions() });
    return c.json(result);
  });

  app.post("/v1/sessions", async (c) => {
    const body = await readJsonBody(c);
    const parsed = startSessionInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body startSession tidak valid", formatZodIssues(parsed.error.issues));
    }
    const created = await deps.sessions.startSession(parsed.data);
    return c.json(created, 201);
  });

  app.post("/v1/sessions/:id/messages", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const withSession = isRecord(body) ? { ...body, sessionId } : { sessionId };
    const parsed = sendMessageInputSchema.safeParse(withSession);
    if (!parsed.success) {
      throw validationError("Body sendMessage tidak valid", formatZodIssues(parsed.error.issues));
    }
    assertAttachmentsAllowed(parsed.data.attachments, deps.config.allowedRoots);
    const result = deps.sessions.sendMessage(sessionId, parsed.data.text);
    return c.json(result);
  });

  app.post("/v1/sessions/:id/permissions/:toolUseID/respond", async (c) => {
    const sessionId = c.req.param("id");
    const toolUseID = c.req.param("toolUseID");
    const body = await readJsonBody(c);
    const parsedBody = respondBodySchema.safeParse(body);
    if (!parsedBody.success) {
      throw validationError("Body respond tidak valid", formatZodIssues(parsedBody.error.issues));
    }
    const parsed = respondPermissionInputSchema.safeParse({
      sessionId,
      toolUseID,
      decision: parsedBody.data.decision,
    });
    if (!parsed.success) {
      throw validationError("respondPermission tidak valid", formatZodIssues(parsed.error.issues));
    }
    const result = deps.sessions.respondPermission(sessionId, toolUseID, parsed.data.decision);
    return c.json(result);
  });

  app.post("/v1/sessions/:id/stop", async (c) => {
    const sessionId = c.req.param("id");
    const bodyText = await c.req.text().catch(() => "");
    if (bodyText.trim() !== "") {
      const parsed = stopBodySchema.safeParse({ sessionId });
      if (!parsed.success) {
        throw validationError("stopSession tidak valid", formatZodIssues(parsed.error.issues));
      }
    }
    const result = deps.sessions.stopSession(sessionId);
    return c.json(result);
  });

  app.get("/v1/sessions/:id/history", async (c) => {
    const sessionId = c.req.param("id");
    const entries = await deps.sessions.getSessionHistory(sessionId);
    return c.json({ sessionId, entries });
  });

  app.get("/v1/sessions/:id/events", (c) => {
    const sessionId = c.req.param("id");
    const queryParsed = afterSeqQuerySchema.safeParse({ afterSeq: c.req.query("afterSeq") });
    if (!queryParsed.success) {
      throw validationError("afterSeq tidak valid", formatZodIssues(queryParsed.error.issues));
    }
    const afterSeq = queryParsed.data.afterSeq;

    // Verifikasi sesi ada sebelum membuka stream (404 JSON, bukan SSE kosong).
    deps.sessions.eventLog(sessionId);

    const encoder = new TextEncoder();
    let unsubscribe: (() => void) | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (envelope: SessionEventEnvelope) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(envelope)}\n\n`));
          } catch {
            // Controller sudah ditutup klien; unsubscribe menangani sisanya.
          }
        };
        unsubscribe = deps.sessions.subscribe(sessionId, send, afterSeq);
        try {
          controller.enqueue(encoder.encode(`: connected\n\n`));
        } catch {
          // abaikan: stream akan ditutup lewat cancel
        }
        heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            if (heartbeat !== undefined) clearInterval(heartbeat);
          }
        }, 15_000);
      },
      cancel() {
        if (heartbeat !== undefined) clearInterval(heartbeat);
        if (unsubscribe !== undefined) unsubscribe();
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  });

  app.notFound((c) => {
    const path = new URL(c.req.url).pathname;
    if (path.startsWith("/v1/") || path === "/v1" || (c.req.method !== "GET" && c.req.method !== "HEAD")) {
      return c.json({ error: { code: "NOT_FOUND", message: "Route tidak ditemukan" } }, 404);
    }
    return c.json({ error: { code: "NOT_FOUND", message: "File tidak ditemukan" } }, 404);
  });

  return app;
}
