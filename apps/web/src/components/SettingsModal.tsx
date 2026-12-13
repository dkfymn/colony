import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  FileText,
  Gauge,
  Loader2,
  Moon,
  Plug,
  Plus,
  RefreshCw,
  Router,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { useStore } from "../store/useStore";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type {
  ActionClass,
  ProjectPermissionBehavior,
  RouterAliases,
  SessionEffort,
  SessionPermissionMode,
} from "../lib/transport/types";

type Rail = "general" | "router" | "usage" | "permissions" | "mcp";

const RAILS: Array<{ id: Rail; label: string; subtitle: string; icon: typeof Router }> = [
  {
    id: "general",
    label: "General & Appearance",
    subtitle: "Tema, kepadatan timeline, dan default untuk sesi baru.",
    icon: SlidersHorizontal,
  },
  {
    id: "router",
    label: "9Router & Models",
    subtitle: "Status, alias model, dan katalog langsung dari 9Router lokal (token aman di server).",
    icon: Router,
  },
  {
    id: "usage",
    label: "Usage & Routing",
    subtitle: "Meteran kuota/token (tanpa biaya uang), urutan fallback combo, Lean Context, dan Loop Guard.",
    icon: Gauge,
  },
  {
    id: "permissions",
    label: "Permissions & Safety",
    subtitle: "Mode izin default sesi dan aturan keamanan proyek (F03–F05).",
    icon: Shield,
  },
  {
    id: "mcp",
    label: "MCP & Skills",
    subtitle: "Server MCP, skills lokal, dan file instruksi CLAUDE.md yang terdeteksi backend.",
    icon: Plug,
  },
];

const ALIAS_FIELDS: Array<{ key: keyof RouterAliases; label: string }> = [
  { key: "opus", label: "OPUS" },
  { key: "sonnet", label: "SONNET" },
  { key: "haiku", label: "HAIKU" },
  { key: "fable", label: "FABLE" },
];

const PERM_OPTIONS: Array<{ value: SessionPermissionMode; label: string; desc: string }> = [
  {
    value: "manual",
    label: "Ask (Default)",
    desc: "Tampilkan kartu persetujuan sebelum tool berisiko dijalankan.",
  },
  {
    value: "acceptEdits",
    label: "Accept Edits",
    desc: "Izinkan edit file otomatis; tetap minta izin untuk perintah shell.",
  },
  {
    value: "plan",
    label: "Plan (Read-only)",
    desc: "Hanya membaca & merencanakan tanpa mengubah file atau menjalankan perintah.",
  },
];

const EFFORT_OPTIONS: SessionEffort[] = ["low", "medium", "high", "max"];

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
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const claudeConfig = useStore((s) => s.claudeConfig);
  const refreshClaudeConfig = useStore((s) => s.refreshClaudeConfig);
  const projectSafetyPolicy = useStore((s) => s.projectSafetyPolicy);
  const refreshProjectSafetyPolicy = useStore((s) => s.refreshProjectSafetyPolicy);
  const addProjectSafetyRule = useStore((s) => s.addProjectSafetyRule);
  const deleteProjectSafetyRule = useStore((s) => s.deleteProjectSafetyRule);
  const updateProjectSafetyFlags = useStore((s) => s.updateProjectSafetyFlags);
  const refreshRouterStatus = useStore((s) => s.refreshRouterStatus);
  const refreshModels = useStore((s) => s.refreshModels);
  const saveAliases = useStore((s) => s.saveAliases);
  const usageSummary = useStore((s) => s.usageSummary);
  const refreshUsageSummary = useStore((s) => s.refreshUsageSummary);
  const updateUsageLimits = useStore((s) => s.updateUsageLimits);
  const routingState = useStore((s) => s.routingState);
  const refreshRoutingState = useStore((s) => s.refreshRoutingState);
  const updateRoutingConfig = useStore((s) => s.updateRoutingConfig);

  const [rail, setRail] = useState<Rail>("router");
  const [draft, setDraft] = useState<AliasDraft>(draftFrom(routerStatus?.aliases));
  const [testState, setTestState] = useState<"idle" | "testing" | "done">("idle");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [modelFilter, setModelFilter] = useState("");
  const [configRefreshing, setConfigRefreshing] = useState(false);
  const [newRuleClass, setNewRuleClass] = useState<ActionClass>("shell");
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleBehavior, setNewRuleBehavior] = useState<ProjectPermissionBehavior>("always_allow");
  const [newComboModel, setNewComboModel] = useState("");
  const [softTokDraft, setSoftTokDraft] = useState("");
  const [hardTokDraft, setHardTokDraft] = useState("");
  const [softReqDraft, setSoftReqDraft] = useState("");
  const [hardReqDraft, setHardReqDraft] = useState("");
  const [limitsSaved, setLimitsSaved] = useState(false);

  // Muat konfigurasi lokal, kebijakan keamanan, usage, & routing saat modal dibuka.
  useEffect(() => {
    if (resolveBackendMode() === "mock") return;
    void refreshClaudeConfig();
    void refreshProjectSafetyPolicy();
    void refreshUsageSummary();
    void refreshRoutingState();
  }, [refreshClaudeConfig, refreshProjectSafetyPolicy, refreshUsageSummary, refreshRoutingState]);

  useEffect(() => {
    if (!usageSummary) return;
    setSoftTokDraft(String(usageSummary.limits.dailySoftTokenLimit));
    setHardTokDraft(String(usageSummary.limits.dailyHardTokenLimit));
    setSoftReqDraft(String(usageSummary.limits.dailySoftRequestLimit));
    setHardReqDraft(String(usageSummary.limits.dailyHardRequestLimit));
  }, [usageSummary]);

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

  const reloadClaudeConfig = async () => {
    setConfigRefreshing(true);
    try {
      await refreshClaudeConfig();
    } finally {
      setConfigRefreshing(false);
    }
  };

  const models = routerModels?.models ?? [];
  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.id.toLowerCase().includes(q) || (m.ownedBy ?? "").toLowerCase().includes(q),
    );
  }, [models, modelFilter]);

  const visibleModels = filteredModels.slice(0, 80);
  const hiddenCount = filteredModels.length - visibleModels.length;
  const activeRailMeta = RAILS.find((r) => r.id === rail) ?? RAILS[1];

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
      <div className="flex max-h-[92vh] w-full max-w-[820px] flex-col overflow-hidden rounded-[16px] border border-line2 bg-surface shadow-2xl sm:flex-row">
        {/* Rail kiri */}
        <nav
          aria-label="Settings sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-side p-3 sm:w-[205px] sm:flex-col sm:border-b-0 sm:border-r"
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
              <h2 className="text-[15px] font-semibold text-ink">{activeRailMeta.label}</h2>
              <p className="mt-0.5 text-[12px] text-ink3">{activeRailMeta.subtitle}</p>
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
              <datalist id="router-model-datalist">
                {models.map((m) => (
                  <option key={m.id} value={m.id} />
                ))}
              </datalist>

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
                      Disimpan aman di ~/.claude/settings.json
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
                        list="router-model-datalist"
                        value={draft[field.key]}
                        onChange={(e) => {
                          const value = e.target.value;
                          dirtyKeys.current.add(field.key);
                          setDraft((d) => ({ ...d, [field.key]: value }));
                          setSaveState("idle");
                        }}
                        placeholder="Pilih atau ketik ID model 9Router…"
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
                  {saveState === "saved" && <span className="text-[11px] text-success">Tersimpan ke ~/.claude/settings.json.</span>}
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
                      ({filteredModels.length}
                      {modelFilter.trim() ? ` / ${models.length}` : ""}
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
                <div className="relative mb-2">
                  <Search size={13} strokeWidth={1.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink3" />
                  <input
                    value={modelFilter}
                    onChange={(e) => setModelFilter(e.target.value)}
                    placeholder="Cari model 9Router (mis. claude, gemini, gpt, qwen)…"
                    aria-label="Cari model 9Router"
                    className="h-8 w-full rounded-lg border border-line bg-well pl-8 pr-2.5 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                  />
                </div>
                <div className="max-h-[220px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
                  {visibleModels.length === 0 && (
                    <p className="bg-surface px-3 py-3 text-[12px] text-ink3">
                      {models.length === 0 ? "Belum ada model dimuat." : "Tidak ada model cocok dengan pencarian."}
                    </p>
                  )}
                  {visibleModels.map((model) => {
                    const isSelected = newSessionOptions.model === model.id;
                    return (
                      <div key={model.id} className="flex items-center gap-2 bg-surface px-3 py-1.5">
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">{model.id}</span>
                        {model.ownedBy && (
                          <span className="hidden shrink-0 text-[10px] text-ink3 sm:inline">{model.ownedBy}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => setNewSessionOptions({ model: model.id })}
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors ${
                            isSelected
                              ? "bg-primary-subtle text-primary"
                              : "border border-line bg-elev text-ink2 hover:border-primary-border hover:text-primary"
                          }`}
                        >
                          {isSelected ? "Aktif" : "Pakai"}
                        </button>
                      </div>
                    );
                  })}
                  {hiddenCount > 0 && (
                    <p className="bg-surface px-3 py-1.5 text-[11px] text-ink3">
                      +{hiddenCount} lainnya — ketik di kotak pencarian untuk memfilter.
                    </p>
                  )}
                </div>
              </div>
            </>
          )}

          {rail === "usage" && (
            <div className="mt-4 space-y-5">
              <datalist id="combo-model-datalist">
                {models.map((m) => (
                  <option key={m.id} value={m.id} />
                ))}
              </datalist>

              {/* F06: Usage & Quota Meter (tanpa biaya uang) */}
              <div className="rounded-xl border border-line bg-well p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[12px] font-semibold text-ink">
                      Usage & Quota Hari Ini ({usageSummary?.date ?? "—"})
                    </h3>
                    <p className="text-[11px] text-ink3">
                      Metrik token & request saja (tanpa biaya uang — khusus combo model gratis 9Router).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void refreshUsageSummary();
                      void refreshRoutingState();
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink2 hover:text-ink"
                  >
                    <RefreshCw size={11} strokeWidth={1.5} />
                    Refresh
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-line bg-surface p-2.5">
                    <div className="text-[10px] uppercase tracking-wide text-ink3">Input Tokens</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold text-ink">
                      {(usageSummary?.today.inputTokens ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-line bg-surface p-2.5">
                    <div className="text-[10px] uppercase tracking-wide text-ink3">Output Tokens</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold text-ink">
                      {(usageSummary?.today.outputTokens ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-line bg-surface p-2.5">
                    <div className="text-[10px] uppercase tracking-wide text-ink3">Requests</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold text-ink">
                      {(usageSummary?.today.requests ?? 0).toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Status Provider */}
                <div className="mt-3">
                  <div className="mb-1.5 text-[11px] font-semibold text-ink2">Status Provider</div>
                  {usageSummary && Object.keys(usageSummary.byProvider).length > 0 ? (
                    <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                      {Object.values(usageSummary.byProvider).map((p) => (
                        <div key={p.provider} className="flex items-center gap-2 bg-surface px-3 py-1.5 text-[11px]">
                          <span className="font-mono font-medium text-ink">{p.provider}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              p.state === "healthy"
                                ? "bg-success-bg text-success"
                                : p.state === "rate_limited"
                                  ? "bg-warning-bg text-warning"
                                  : "bg-danger-bg text-danger"
                            }`}
                          >
                            {p.state}
                          </span>
                          <span className="ml-auto font-mono text-[10px] text-ink3">
                            {p.requestsToday} req · {(p.inputTokensToday + p.outputTokensToday).toLocaleString()} tok
                            {p.resetAt ? ` · reset ${new Date(p.resetAt).toLocaleTimeString()}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-ink3">Belum ada aktivitas provider tercatat hari ini.</p>
                  )}
                </div>

                {/* Soft / Hard Limits */}
                <div className="mt-3 border-t border-line pt-3">
                  <div className="mb-2 text-[11px] font-semibold text-ink2">
                    Batas Kuota Harian (0 = tanpa batas)
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label className="space-y-1">
                      <span className="text-ink3">Soft Limit Token (peringatan)</span>
                      <input
                        type="number"
                        min={0}
                        value={softTokDraft}
                        onChange={(e) => {
                          setSoftTokDraft(e.target.value);
                          setLimitsSaved(false);
                        }}
                        className="h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ink outline-none focus:border-primary"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-ink3">Hard Limit Token (stop)</span>
                      <input
                        type="number"
                        min={0}
                        value={hardTokDraft}
                        onChange={(e) => {
                          setHardTokDraft(e.target.value);
                          setLimitsSaved(false);
                        }}
                        className="h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ink outline-none focus:border-primary"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-ink3">Soft Limit Request</span>
                      <input
                        type="number"
                        min={0}
                        value={softReqDraft}
                        onChange={(e) => {
                          setSoftReqDraft(e.target.value);
                          setLimitsSaved(false);
                        }}
                        className="h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ink outline-none focus:border-primary"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-ink3">Hard Limit Request</span>
                      <input
                        type="number"
                        min={0}
                        value={hardReqDraft}
                        onChange={(e) => {
                          setHardReqDraft(e.target.value);
                          setLimitsSaved(false);
                        }}
                        className="h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ink outline-none focus:border-primary"
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateUsageLimits({
                          dailySoftTokenLimit: Number(softTokDraft) || 0,
                          dailyHardTokenLimit: Number(hardTokDraft) || 0,
                          dailySoftRequestLimit: Number(softReqDraft) || 0,
                          dailyHardRequestLimit: Number(hardReqDraft) || 0,
                        });
                        setLimitsSaved(true);
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-[12px] font-medium text-on-primary hover:bg-primary-hover"
                    >
                      <Check size={12} strokeWidth={2} />
                      Simpan Batas Kuota
                    </button>
                    {limitsSaved && <span className="text-[11px] text-success">Tersimpan.</span>}
                  </div>
                </div>
              </div>

              {/* F07 / F08 / F09 / F10: Combo Fallback, Lean Context & Loop Detection */}
              <div className="rounded-xl border border-line bg-well p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[12px] font-semibold text-ink">
                      Combo Fallback & Efisiensi Konteks (F07–F10)
                    </h3>
                    <p className="text-[11px] text-ink3">
                      Budget konteks aktif:{" "}
                      <span className="font-mono text-ink">
                        {routingState ? `${Math.round(routingState.effectiveContextBudget / 1000)}k token` : "—"}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Urutan Combo */}
                <div className="mt-3">
                  <div className="mb-1.5 text-[11px] font-semibold text-ink2">
                    Urutan Fallback Combo ({routingState?.config.comboOrder.length ?? 0})
                  </div>
                  <div className="mb-2 space-y-1">
                    {(routingState?.config.comboOrder ?? []).map((modelId, idx, arr) => {
                      const prof = routingState?.profiles.find((p) => p.modelId === modelId);
                      return (
                        <div
                          key={modelId}
                          className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="w-4 font-mono text-[10px] text-ink3">{idx + 1}.</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-ink">{modelId}</span>
                          {prof && (
                            <span className="shrink-0 font-mono text-[10px] text-ink3">
                              {Math.round(prof.contextWindow / 1000)}k · {prof.reliabilityScore}%
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label={`Naikkan ${modelId}`}
                            onClick={() => {
                              const next = [...arr];
                              [next[idx - 1], next[idx]] = [next[idx]!, next[idx - 1]!];
                              void updateRoutingConfig({ comboOrder: next });
                            }}
                            className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-hov hover:text-ink disabled:opacity-30"
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === arr.length - 1}
                            aria-label={`Turunkan ${modelId}`}
                            onClick={() => {
                              const next = [...arr];
                              [next[idx], next[idx + 1]] = [next[idx + 1]!, next[idx]!];
                              void updateRoutingConfig({ comboOrder: next });
                            }}
                            className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-hov hover:text-ink disabled:opacity-30"
                          >
                            <ArrowDown size={11} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus ${modelId}`}
                            onClick={() =>
                              void updateRoutingConfig({ comboOrder: arr.filter((x) => x !== modelId) })
                            }
                            className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-danger-bg hover:text-danger"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      );
                    })}
                    {(routingState?.config.comboOrder.length ?? 0) === 0 && (
                      <p className="text-[11px] text-ink3">
                        Belum ada model di urutan fallback lokal (menggunakan urutan default 9Router).
                      </p>
                    )}
                  </div>

                  <form
                    className="flex gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const m = newComboModel.trim();
                      if (!m) return;
                      const current = routingState?.config.comboOrder ?? [];
                      if (!current.includes(m)) {
                        void updateRoutingConfig({ comboOrder: [...current, m] });
                      }
                      setNewComboModel("");
                    }}
                  >
                    <input
                      list="combo-model-datalist"
                      value={newComboModel}
                      onChange={(e) => setNewComboModel(e.target.value)}
                      placeholder="Tambah model ke urutan combo fallback…"
                      aria-label="Tambah model combo"
                      className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 font-mono text-[11px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={!newComboModel.trim()}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-on-primary hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
                    >
                      <Plus size={12} />
                      Tambah
                    </button>
                  </form>
                </div>

                {/* Toggle F07/F08/F09/F10 */}
                <div className="mt-4 space-y-2 text-[12px]">
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                    <div>
                      <div className="font-medium text-ink">Auto-Fallback on 429 / 5xx / Timeout (F07)</div>
                      <div className="text-[11px] text-ink3">
                        Otomatis pindah ke model sehat berikutnya di combo saat provider terkena limit.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={routingState?.config.autoFallbackOnError ?? true}
                      onChange={(e) => void updateRoutingConfig({ autoFallbackOnError: e.target.checked })}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                    <div>
                      <div className="font-medium text-ink">Task-Type Routing (F07)</div>
                      <div className="text-[11px] text-ink3">
                        Rename/format/ringkas → model cepat; refactor/debug/arsitektur → model terkuat di combo.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={routingState?.config.autoRouteByTask ?? true}
                      onChange={(e) => void updateRoutingConfig({ autoRouteByTask: e.target.checked })}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                    <div>
                      <div className="font-medium text-ink">Lean Context Mode (F09)</div>
                      <div className="text-[11px] text-ink3">
                        Gunakan context window terkecil di combo sebagai budget & pangkas output tool panjang.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={routingState?.config.leanContextEnabled ?? true}
                      onChange={(e) => void updateRoutingConfig({ leanContextEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                  </label>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <label className="space-y-1">
                    <span className="text-ink3">Auto-Compact Threshold (%) — F08</span>
                    <input
                      type="number"
                      min={50}
                      max={95}
                      value={routingState?.config.autoCompactThresholdPct ?? 80}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 50 && v <= 95) void updateRoutingConfig({ autoCompactThresholdPct: v });
                      }}
                      className="h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ink outline-none focus:border-primary"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-ink3">Loop Pause Repeats — F10</span>
                    <input
                      type="number"
                      min={2}
                      max={10}
                      value={routingState?.config.loopMaxRepeatErrors ?? 3}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 2 && v <= 10) void updateRoutingConfig({ loopMaxRepeatErrors: v });
                      }}
                      className="h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ink outline-none focus:border-primary"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {rail === "general" && (
            <div className="mt-4 space-y-5">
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

              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-ink2">Default Reasoning Effort</span>
                <div className="flex flex-wrap gap-2">
                  {EFFORT_OPTIONS.map((level) => {
                    const active = (newSessionOptions.effort ?? "medium") === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setNewSessionOptions({ effort: level })}
                        aria-pressed={active}
                        className={`h-8 rounded-lg border px-3 text-[12px] capitalize transition-colors ${
                          active
                            ? "border-primary-border bg-primary-subtle font-medium text-primary"
                            : "border-line2 bg-elev text-ink2 hover:text-ink"
                        }`}
                      >
                        {level}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {rail === "permissions" && (
            <div className="mt-4 space-y-4">
              <div>
                <span className="mb-2 block text-[12px] font-medium text-ink2">Mode Izin untuk Sesi Baru</span>
                <div className="space-y-2">
                  {PERM_OPTIONS.map((opt) => {
                    const current = newSessionOptions.permissionMode ?? "manual";
                    const active = current === opt.value || (opt.value === "manual" && current === "default");
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewSessionOptions({ permissionMode: opt.value })}
                        className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                          active
                            ? "border-primary-border bg-primary-subtle/60"
                            : "border-line bg-well hover:border-line2"
                        }`}
                      >
                        <span
                          className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                            active ? "border-primary bg-primary text-on-primary" : "border-line2"
                          }`}
                        >
                          {active && <Check size={10} strokeWidth={2.5} />}
                        </span>
                        <div>
                          <div className="text-[12px] font-semibold text-ink">{opt.label}</div>
                          <div className="mt-0.5 text-[11px] text-ink3">{opt.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-line bg-well p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="block text-[12px] font-semibold text-ink">
                      P0 Safety Guardrails & Aturan Proyek
                    </span>
                    <span className="block font-mono text-[10px] text-ink3">
                      {projectSafetyPolicy?.cwd || "Pilih proyek untuk mengatur kebijakan"}
                    </span>
                  </div>
                </div>

                <div className="mt-3 space-y-2 text-[12px]">
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                    <div>
                      <div className="font-medium text-ink">Secret Protection (F04)</div>
                      <div className="text-[11px] text-ink3">
                        Blokir akses file .env*, *.pem, id_rsa*, credentials & redaksi API key otomatis.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!(projectSafetyPolicy?.allowSecretFiles ?? false)}
                      onChange={(e) =>
                        void updateProjectSafetyFlags({ allowSecretFiles: !e.target.checked })
                      }
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                    <div>
                      <div className="font-medium text-ink">Workspace Sandbox (F05)</div>
                      <div className="text-[11px] text-ink3">
                        Blokir path traversal (../), symlink escape, dan tulis file di luar folder proyek.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!(projectSafetyPolicy?.allowOutsideWorkspace ?? false)}
                      onChange={(e) =>
                        void updateProjectSafetyFlags({ allowOutsideWorkspace: !e.target.checked })
                      }
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                  </label>
                </div>

                <p className="mt-2.5 text-[11px] text-warning">
                  Perintah berbahaya (<code className="font-mono">rm -rf</code>,{" "}
                  <code className="font-mono">git push --force</code>,{" "}
                  <code className="font-mono">DROP TABLE</code>,{" "}
                  <code className="font-mono">curl | sh</code>) selalu meminta konfirmasi eksplisit walau ada aturan
                  Always Allow.
                </p>

                <div className="mt-3 border-t border-line pt-3">
                  <div className="mb-2 text-[11px] font-semibold text-ink2">
                    Aturan Persisten Proyek ({projectSafetyPolicy?.rules.length ?? 0})
                  </div>
                  {projectSafetyPolicy && projectSafetyPolicy.rules.length > 0 ? (
                    <div className="mb-3 max-h-[140px] space-y-1 overflow-y-auto">
                      {projectSafetyPolicy.rules.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px]"
                        >
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              r.behavior === "deny"
                                ? "bg-danger-bg text-danger"
                                : "bg-success-bg text-success"
                            }`}
                          >
                            {r.behavior === "deny" ? "DENY" : "ALLOW"}
                          </span>
                          <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3">
                            {r.actionClass}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-mono text-ink">{r.pattern}</span>
                          <button
                            type="button"
                            onClick={() => void deleteProjectSafetyRule(r.id)}
                            aria-label={`Hapus aturan ${r.pattern}`}
                            className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-danger-bg hover:text-danger"
                          >
                            <Trash2 size={11} strokeWidth={1.5} />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mb-3 text-[11px] text-ink3">Belum ada aturan persisten khusus untuk proyek ini.</p>
                  )}

                  <form
                    className="flex flex-wrap items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const pat = newRulePattern.trim();
                      if (!pat) return;
                      void addProjectSafetyRule(newRuleClass, pat, newRuleBehavior);
                      setNewRulePattern("");
                    }}
                  >
                    <select
                      aria-label="Kelas aksi"
                      value={newRuleClass}
                      onChange={(e) => setNewRuleClass(e.target.value as ActionClass)}
                      className="h-8 rounded-md border border-line bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
                    >
                      <option value="read">read</option>
                      <option value="write">write</option>
                      <option value="shell">shell</option>
                      <option value="network">network</option>
                      <option value="delete">delete</option>
                    </select>
                    <input
                      value={newRulePattern}
                      onChange={(e) => setNewRulePattern(e.target.value)}
                      placeholder="Pola (mis. Bash:npm test, Edit, *)"
                      aria-label="Pola aturan"
                      className="h-8 min-w-[140px] flex-1 rounded-md border border-line bg-surface px-2 font-mono text-[11px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                    />
                    <select
                      aria-label="Perilaku aturan"
                      value={newRuleBehavior}
                      onChange={(e) => setNewRuleBehavior(e.target.value as ProjectPermissionBehavior)}
                      className="h-8 rounded-md border border-line bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
                    >
                      <option value="always_allow">Always Allow</option>
                      <option value="deny">Deny</option>
                    </select>
                    <button
                      type="submit"
                      disabled={!newRulePattern.trim()}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-on-primary hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
                    >
                      <Plus size={12} strokeWidth={1.8} />
                      Tambah
                    </button>
                  </form>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-well p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-ink2">
                    Aturan dari ~/.claude/settings.json
                  </span>
                  <button
                    type="button"
                    onClick={() => void reloadClaudeConfig()}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink2 hover:text-ink"
                  >
                    <RefreshCw size={11} strokeWidth={1.5} className={configRefreshing ? "animate-spin" : undefined} />
                    Refresh
                  </button>
                </div>

                {claudeConfig?.permissions.defaultMode && (
                  <p className="mb-3 text-[11px] text-ink3">
                    CLI defaultMode: <span className="font-mono text-ink">{claudeConfig.permissions.defaultMode}</span>
                  </p>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-success">
                      Allow ({claudeConfig?.permissions.allow.length ?? 0})
                    </div>
                    {claudeConfig && claudeConfig.permissions.allow.length > 0 ? (
                      <ul className="max-h-[150px] space-y-1 overflow-y-auto font-mono text-[11px] text-ink2">
                        {claudeConfig.permissions.allow.map((rule, i) => (
                          <li key={i} className="truncate rounded bg-surface px-2 py-1" title={rule}>
                            {rule}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-ink3">Tidak ada aturan allow permanen.</p>
                    )}
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-danger">
                      Deny ({claudeConfig?.permissions.deny.length ?? 0})
                    </div>
                    {claudeConfig && claudeConfig.permissions.deny.length > 0 ? (
                      <ul className="max-h-[150px] space-y-1 overflow-y-auto font-mono text-[11px] text-ink2">
                        {claudeConfig.permissions.deny.map((rule, i) => (
                          <li key={i} className="truncate rounded bg-surface px-2 py-1" title={rule}>
                            {rule}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-ink3">Tidak ada aturan deny permanen.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {rail === "mcp" && (
            <div className="mt-4 space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void reloadClaudeConfig()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-elev px-2.5 text-[12px] text-ink transition-colors hover:border-primary-border"
                >
                  <RefreshCw size={12} strokeWidth={1.5} className={configRefreshing ? "animate-spin" : undefined} />
                  Muat ulang konfigurasi
                </button>
              </div>

              {/* MCP Servers */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
                  <Plug size={13} strokeWidth={1.5} className="text-primary" />
                  MCP Servers ({claudeConfig?.mcpServers.length ?? 0})
                </h3>
                <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {claudeConfig && claudeConfig.mcpServers.length > 0 ? (
                    claudeConfig.mcpServers.map((srv) => (
                      <div key={`${srv.scope}:${srv.name}`} className="flex items-center gap-2 bg-surface px-3 py-2">
                        <span className="font-mono text-[12px] font-medium text-ink">{srv.name}</span>
                        <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink3">{srv.scope}</span>
                        <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-ink3">
                          {srv.url ?? srv.command ?? "configured"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">
                      Tidak ada MCP server terdeteksi di ~/.claude/settings.json atau ~/.claude.json.
                    </p>
                  )}
                </div>
              </div>

              {/* Skills */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
                  <Sparkles size={13} strokeWidth={1.5} className="text-primary" />
                  Skills ({claudeConfig?.skills.length ?? 0})
                </h3>
                <div className="max-h-[160px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
                  {claudeConfig && claudeConfig.skills.length > 0 ? (
                    claudeConfig.skills.map((sk) => (
                      <div key={sk.path} className="flex items-center gap-2 bg-surface px-3 py-2">
                        <span className="font-mono text-[12px] font-medium text-ink">{sk.name}</span>
                        <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink3">{sk.scope}</span>
                        <span className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-ink3">
                          {sk.path}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">
                      Belum ada skill ditemukan di ~/.claude/skills atau .claude/skills proyek.
                    </p>
                  )}
                </div>
              </div>

              {/* CLAUDE.md */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
                  <FileText size={13} strokeWidth={1.5} className="text-primary" />
                  Instruksi CLAUDE.md ({claudeConfig?.claudeMdFiles.length ?? 0})
                </h3>
                <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {claudeConfig && claudeConfig.claudeMdFiles.length > 0 ? (
                    claudeConfig.claudeMdFiles.map((file) => (
                      <div key={file} className="bg-surface px-3 py-2 font-mono text-[11px] text-ink2">
                        {file}
                      </div>
                    ))
                  ) : (
                    <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">
                      Tidak ada CLAUDE.md aktif di proyek saat ini maupun ~/.claude/.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-[11px] text-ink3">Token 9Router hanya dibaca server lokal dan tidak pernah dikirim ke UI.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
