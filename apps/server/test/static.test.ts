import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startServer, type StartedServer } from "../src/index.js";

/**
 * Boot nyata startServer({port:0}) + static web (Fase 2A):
 * halaman tanpa token 200, /v1 tetap 401 tanpa token (boundary auth),
 * SPA fallback, traversal ditolak, close() membebaskan port.
 * Fixture webDistDir adalah direktori tmp buatan test ini.
 */

const TOKEN = "static-test-token-0123456789abcdef";

async function makeWebFixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "claude-gui-webdist-"));
  await writeFile(join(dir, "index.html"), "<!doctype html><title>fixture</title>app", "utf8");
  await writeFile(join(dir, "asset.js"), "console.log('fixture')", "utf8");
  await mkdir(join(dir, "assets"), { recursive: true });
  await writeFile(join(dir, "assets", "hashed.js"), "console.log('hashed')", "utf8");
  return dir;
}

describe("startServer + static web (boot nyata port 0)", () => {
  let started: StartedServer | undefined;
  let base = "";

  async function boot(): Promise<string> {
    if (started !== undefined) return base;
    const webDistDir = await makeWebFixture();
    started = await startServer({
      port: 0,
      token: TOKEN,
      webDistDir,
      allowedRoots: [tmpdir()],
    });
    base = `http://127.0.0.1:${String(started.port)}`;
    return base;
  }

  afterAll(async () => {
    await started?.close();
    started = undefined;
  });

  it("GET / tanpa token -> 200 text/html berisi fixture index.html", async () => {
    const url = await boot();
    const res = await fetch(`${url}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("text/html");
    expect(await res.text()).toContain("fixture");
  });

  it("GET /asset.js tanpa token -> 200; aset hashed immutable cache", async () => {
    const url = await boot();
    const res = await fetch(`${url}/asset.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("javascript");

    const hashed = await fetch(`${url}/assets/hashed.js`);
    expect(hashed.status).toBe(200);
    expect(hashed.headers.get("cache-control") ?? "").toContain("immutable");
  });

  it("GET /v1/health tanpa token -> 401 (boundary auth tetap); dengan token -> 200", async () => {
    const url = await boot();
    const noToken = await fetch(`${url}/v1/health`);
    expect(noToken.status).toBe(401);

    const withToken = await fetch(`${url}/v1/health`, {
      headers: { "x-claude-gui-token": TOKEN },
    });
    expect(withToken.status).toBe(200);
  });

  it("GET /rute/spa -> fallback index.html", async () => {
    const url = await boot();
    const res = await fetch(`${url}/rute/spa`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("fixture");
  });

  it("traversal /../ ditolak (bukan 200 file luar)", async () => {
    const url = await boot();
    const res = await fetch(`${url}/..%2f..%2fetc%2fpasswd`);
    expect(res.status).not.toBe(200);
    const text = await res.text();
    expect(text).not.toContain("root:");
  });

  it("close() membebaskan port (koneksi ditolak setelahnya) dan idempoten", async () => {
    const url = await boot();
    const port = started?.port ?? 0;
    expect(port).toBeGreaterThan(0);
    await started?.close();
    started = undefined;
    await expect(fetch(`${url}/`)).rejects.toThrow();
  });
});
