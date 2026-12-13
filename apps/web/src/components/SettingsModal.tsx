import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Loader2,
  Moon,
  Plug,
  RefreshCw,
  Router,
  Shield,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { useStore } from "../store/useStore";
import type { RouterAliases } from "../lib/transport/types";

type Rail = "general" | "router" | "permissions" | "mcp";

const RAILS: Array<{ id: Rail; label: string; icon: typeof Router }> = [
  { id: "general", label: "General & Appearance", icon: SlidersHorizontal },
  { id: "router", label: "9Router & Models", icon: Router },
  { id: "permissions", label: "Permissions & Safety", icon: Shield },
  { id: "mcp", label: "MCP & Skills", icon: Plug },
];

/** Urutan field alias; label tampilan bebas, key mengikuti schema shared. */
const ALIAS_FIELDS: Array<{ key: keyof RouterAliases; label: string }> = [
  { key: "opus", label: "OPUS" },
  { key: "sonnet", label: "SONNET" },
  { key: "haiku", label: "HAIKU" },
  { key: "fable", label: "FABLE" },
];

const MODEL_PREVIEW_COUNT = 10;

type AliasDraft = Record<keyof RouterAliases, string>;

function draftFrom(aliases: RouterAliases | undefined): AliasDraft {
  return {
    opus: aliases?.opus ?? "",
    sonnet: aliases?.sonnet ?? "",
    haiku: aliases?.haiku ?? "",
    fable: aliases?.fable ?? "",
  };
}

export function SettingsModal() {
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const density = useStore((s) => s.density);
  const cycleDensity = useStore((s) => s.cycleDensity);
  const routerStatus = useStore((s) => s.routerStatus);
  const routerModels = useStore((s) => s.routerModels);
  const routerLoading = useStore((s) => s.routerLoading);
  const routerError = useStore((s) => s.routerError);
  const refreshRouterStatus = useStore((s) => s.refreshRouterStatus);
  const refreshModels = useStore((s) => s.refreshModels);
  const saveAliases = useStore((s) => s.saveAliases);

  const [rail, setRail] = useState<Rail>("router");
  const [draft, setDraft] = useState<AliasDraft>(draftFrom(routerStatus?.aliases));
  const [testState, setTestState] = useState<"idle" | "testing" | "done">("idle");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  // Sinkronkan field yang belum diedit lokal dari alias server; field
  // kotor (sedang diketik user) tidak tertimpa hasil polling.
  const dirtyKeys = useRef<Set<keyof RouterAliases>>(new Set());
  const serverAliases = routerStatus?.aliases;
  useEffect(() => {
    setDraft((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const field of ALIAS_FIELDS) {
        if (dirtyKeys.current.has(field.key)) continue;
        const value = serverAliases?.[field.key] ?? "";
        if (next[field.key] !== value) {
          next[field.key] = value;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [serverAliases]);

  const close = () => setSettingsOpen(false);

  const changedAliases = useMemo(() => {
    const out: Partial<Record<keyof RouterAliases, string>> = {};
    for (const field of ALIAS_FIELDS) {
      const value = draft[field.key].trim();
      const current = serverAliases?.[field.key] ?? "";
      if (value !== "" && value !== current) out[field.key] = value;
    }
    return out;
  }, [draft, serverAliases]);

  const testConnection = async () => {
    setTestState("testing");
    await refreshRouterStatus();
    setTestState("done");
  };

  const save = async () => {
    if (Object.keys(changedAliases).length === 0) return;
    const payload = { ...changedAliases };
    setSaveState("saving");
    const ok = await saveAliases(payload);
    if (ok) {
      for (const key of Object.keys(payload) as Array<keyof RouterAliases>) {
        dirtyKeys.current.delete(key);
      }
    }
    setSaveState(ok ? "saved" : "error");
  };

  const models = routerModels?.models ?? [];
  const preview = models.slice(0, MODEL_PREVIEW_COUNT);
  const hiddenCount = models.length - preview.length;

  return (
    <div
      className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-[780px] flex-col overflow-hidden rounded-[16px] border border-line2 bg-surface shadow-2xl sm:flex-row">
        {/* Rail kiri */}
        <nav
          aria-label="Settings sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-side p-3 sm:w-[190px] sm:flex-col sm:border-b-0 sm:border-r"
        >
          {RAILS.map((r) => {
            const active = rail === r.id;
            const Icon = r.icon;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRail(r.id)}
                aria-pressed={active}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors sm:w-full ${
                  active ? "bg-elev font-medium text-ink" : "text-ink2 hover:bg-hov hover:text-ink"
                }`}
              >
                <span className={`h-4 w-[3px] shrink-0 rounded-full ${active ? "bg-primary" : "bg-transparent"}`} aria-hidden="true" />
                <Icon size={14} strokeWidth={1.5} className={active ? "text-primary" : "text-ink3"} />
                {r.label}
              </button>
            );
          })}
        </nav>

        {/* Konten kanan */}
        <div className="min-w-0 flex-1 overflow-y-auto p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">
                {rail === "router" ? "9Router & Models" : (RAILS.find((r) => r.id === rail)?.label ?? "Settings")}
              </h2>
              <p className="mt-0.5 text-[12px] text-ink3">
                {rail === "router"
                  ? "Status dan model dari server; token dikelola server, bukan di sini."
                  : "Bagian ini mock pada Fase 1."}
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Tutup settings"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>

          {rail === "router" && (
            <>
              <div className="mt-4 space-y-4 rounded-xl border border-line bg-well p-4">
                <div>
                  <span className="mb-1.5 block text-[12px] font-medium text-ink2">Base URL (dari server)</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className="flex h-9 min-w-[200px] flex-1 items-center rounded-lg border border-line bg-elev px-3 font-mono text-[12px] text-ink2"
                      aria-label="Base URL router, read-only"
                    >
                      <span className="truncate">{routerStatus?.baseUrl || "Belum tersedia"}</span>
                    </div>
                    <span
                      className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium ${
                        routerLoading || testState === "testing"
                          ? "border-warning bg-warning-bg text-warning"
                          : routerStatus?.online
                            ? "border-success bg-success-bg text-success"
                            : "border-danger bg-danger-bg text-danger"
                      }`}
                    >
                      {routerLoading || testState === "testing" ? (
                        <Loader2 size={11} strokeWidth={1.5} className="animate-spin" />
                      ) : (
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${routerStatus?.online ? "bg-success" : "bg-danger"}`}
                          aria-hidden="true"
                        />
                      )}
                      {routerLoading || testState === "testing"
                        ? "Memeriksa…"
                        : routerStatus?.online
                          ? `Online${routerStatus.latencyMs !== null ? ` · ${routerStatus.latencyMs}ms` : ""}`
                          : "Offline"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void testConnection()}
                      disabled={routerLoading || testState === "testing"}
                      className="h-9 rounded-lg border border-line2 bg-elev px-3 text-[12px] font-medium text-ink transition-colors hover:border-primary-border disabled:opacity-60"
                    >
                      Test Connection
                    </button>
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[12px] font-medium text-ink2">Token 9Router</span>
                  <div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-elev px-3 text-[12px]">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        routerStatus?.tokenConfigured
                          ? "border-success bg-success-bg text-success"
                          : "border-line2 bg-surface text-ink3"
                      }`}
                    >
                      {routerStatus?.tokenConfigured ? <Check size={11} strokeWidth={2} /> : null}
                      {routerStatus?.tokenConfigured
                        ? "Token terkonfigurasi di server"
                        : "Token belum terkonfigurasi"}
                    </span>
                    <span className="ml-auto truncate text-[11px] text-ink3">
                      Tidak ada input token di FE.
                    </span>
                  </div>
                </div>

                {routerError && (
                  <p className="text-[11px] text-danger" role="status">
                    {routerError}
                  </p>
                )}
              </div>

              <div className="mt-5">
                <h3 className="mb-2 text-[12px] font-medium text-ink2">Model Alias Mapping</h3>
                <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {ALIAS_FIELDS.map((field) => (
                    <div key={field.key} className="flex items-center gap-3 bg-surface px-3 py-2.5">
                      <span className="w-20 shrink-0 font-mono text-[11px] font-semibold tracking-wide text-ink2">
                        {field.label}
                      </span>
                      <ArrowRight size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
                      <input
                        aria-label={`Model untuk alias ${field.label}`}
                        value={draft[field.key]}
                        onChange={(e) => {
                          const value = e.target.value;
                          dirtyKeys.current.add(field.key);
                          setDraft((d) => ({ ...d, [field.key]: value }));
                          setSaveState("idle");
                        }}
                        placeholder="Belum dikonfigurasi"
                        spellCheck={false}
                        className="h-8 min-w-0 flex-1 rounded-md border border-line bg-elev px-2 font-mono text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={Object.keys(changedAliases).length === 0 || saveState === "saving"}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
                  >
                    {saveState === "saving" ? (
                      <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
                    ) : (
                      <Check size={12} strokeWidth={2} />
                    )}
                    Simpan Alias
                  </button>
                  {saveState === "saved" && <span className="text-[11px] text-success">Tersimpan.</span>}
                  {saveState === "error" && (
                    <span className="text-[11px] text-danger">Gagal menyimpan. Coba lagi.</span>
                  )}
                  {saveState === "idle" && Object.keys(changedAliases).length === 0 && (
                    <span className="text-[11px] text-ink3">Belum ada perubahan.</span>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[12px] font-medium text-ink2">
                    Models{" "}
                    <span className="font-normal text-ink3">
                      ({models.length}
                      {routerModels ? ` · ${new Date(routerModels.fetchedAt).toLocaleTimeString()}` : ""})
                    </span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => void refreshModels(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-elev px-2.5 text-[12px] text-ink transition-colors hover:border-primary-border"
                  >
                    <RefreshCw size={12} strokeWidth={1.5} />
                    Refresh
                  </button>
                </div>
                <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {preview.length === 0 && (
                    <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">Belum ada model dimuat.</p>
                  )}
                  {preview.map((model) => (
                    <div key={model.id} className="flex items-center gap-2 bg-surface px-3 py-1.5">
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">{model.id}</span>
                      {model.ownedBy && (
                        <span className="shrink-0 text-[10px] text-ink3">{model.ownedBy}</span>
                      )}
                    </div>
                  ))}
                  {hiddenCount > 0 && (
                    <p className="bg-surface px-3 py-1.5 text-[11px] text-ink3">+{hiddenCount} lainnya</p>
                  )}
                </div>
              </div>
            </>
          )}

          {rail === "general" && (
            <div className="mt-4 space-y-4">
              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-ink2">Appearance</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTheme("dark")}
                    aria-pressed={theme === "dark"}
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] transition-colors ${
                      theme === "dark"
                        ? "border-primary-border bg-primary-subtle text-primary"
                        : "border-line2 bg-elev text-ink2 hover:text-ink"
                    }`}
                  >
                    <Moon size={13} strokeWidth={1.5} /> Warm Dark
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme("light")}
                    aria-pressed={theme === "light"}
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] transition-colors ${
                      theme === "light"
                        ? "border-primary-border bg-primary-subtle text-primary"
                        : "border-line2 bg-elev text-ink2 hover:text-ink"
                    }`}
                  >
                    <Sun size={13} strokeWidth={1.5} /> Warm Light
                  </button>
                </div>
              </div>
              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-ink2">View Density default</span>
                <button
                  type="button"
                  onClick={cycleDensity}
                  className="h-9 rounded-lg border border-line2 bg-elev px-3 text-[12px] capitalize text-ink transition-colors hover:border-primary-border"
                >
                  {density} — klik untuk cycle (Ctrl+O)
                </button>
              </div>
            </div>
          )}

          {rail === "permissions" && (
            <div className="mt-4 rounded-xl border border-line bg-well p-4 text-[12px] leading-relaxed text-ink2">
              <p>
                Mode permission sesi dikelola backend (hasil spike: mode CLI tidak andal dibaca UI).
                Default Fase 1 adalah <span className="font-mono text-ink">Ask</span> — setiap tool yang
                butuh izin menampilkan PermissionCard dengan Allow Once / Allow for Session / Deny.
              </p>
              <p className="mt-2 text-ink3">Pengaturan allowlist permanen masuk Fase 2.</p>
            </div>
          )}

          {rail === "mcp" && (
            <div className="mt-4 rounded-xl border border-line bg-well p-4 text-[12px] leading-relaxed text-ink2">
              <p>
                MCP server <span className="font-mono text-ink">9remote</span> terdeteksi{" "}
                <span className="text-danger">failed</span> pada mesin spike — kegagalan satu server
                tidak menggagalkan sesi.
              </p>
              <p className="mt-2 text-ink3">Daftar skills dan CLAUDE.md aktif dimuat backend pada Fase 2.</p>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-3">
            <p className="text-[11px] text-ink3">Token 9Router tidak pernah dikirim ke frontend.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
