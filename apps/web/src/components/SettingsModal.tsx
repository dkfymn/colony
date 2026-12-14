import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  Gauge,
  Loader2,
  Moon,
  Play,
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
import { useStore, type SettingsRail } from "../store/useStore";
import { LearnPanel } from "./LearnPanel";
import { SkillDiscoveryPanel } from "./SkillDiscoveryPanel";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type {
  ActionClass,
  HookEventType,
  MemoryScope,
  ProjectPermissionBehavior,
  RouterAliases,
  SessionEffort,
  SessionPermissionMode,
} from "../lib/transport/types";

type Rail = SettingsRail;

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
    id: "verify",
    label: "Verify & Hooks",
    subtitle: "Verifikasi otomatis setelah edit (test/lint/build) serta hooks skrip kustom.",
    icon: CheckCircle2,
  },
  {
    id: "memory",
    label: "Context & Memory",
    subtitle: "File instruksi CLAUDE.md / AGENTS.md dan memori lintas sesi (global & proyek).",
    icon: BookOpen,
  },
  {
    id: "learn",
    label: "Auto-Learn",
    subtitle: "Antrean tinjauan pembelajaran otomatis, draft skill, usulan patch skill, dan pembersihan decay.",
    icon: Sparkles,
  },
  {
    id: "permissions",
    label: "Permissions & Safety",
    subtitle: "Mode izin default sesi dan aturan keamanan proyek.",
    icon: Shield,
  },
  {
    id: "skills",
    label: "Skills",
    subtitle: "Skills lokal, pencarian skill GitHub dengan pemindaian keamanan, dan file instruksi CLAUDE.md.",
    icon: Sparkles,
  },
  {
    id: "mcp",
    label: "MCP Servers",
    subtitle: "Server MCP yang terdeteksi dari konfigurasi ~/.claude/settings.json dan ~/.claude.json.",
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
  const verifyConfig = useStore((s) => s.verifyConfig);
  const lastVerifyRun = useStore((s) => s.lastVerifyRun);
  const verifyRunning = useStore((s) => s.verifyRunning);
  const refreshVerifyConfig = useStore((s) => s.refreshVerifyConfig);
  const updateVerifyConfig = useStore((s) => s.updateVerifyConfig);
  const runVerifyNow = useStore((s) => s.runVerifyNow);
  const contextFiles = useStore((s) => s.contextFiles);
  const refreshContextFiles = useStore((s) => s.refreshContextFiles);
  const generateContextFile = useStore((s) => s.generateContextFile);
  const saveContextFile = useStore((s) => s.saveContextFile);
  const memories = useStore((s) => s.memories);
  const refreshMemories = useStore((s) => s.refreshMemories);
  const saveMemory = useStore((s) => s.saveMemory);
  const deleteMemory = useStore((s) => s.deleteMemory);
  const hooks = useStore((s) => s.hooks);
  const hookRuns = useStore((s) => s.hookRuns);
  const refreshHooks = useStore((s) => s.refreshHooks);
  const saveHook = useStore((s) => s.saveHook);
  const deleteHook = useStore((s) => s.deleteHook);
  const notificationSettings = useStore((s) => s.notificationSettings);
  const updateNotificationSettings = useStore((s) => s.updateNotificationSettings);
  const settingsRail = useStore((s) => s.settingsRail);
  const locale = useStore((s) => s.locale);
  const setLocale = useStore((s) => s.setLocale);
  const autoLearnState = useStore((s) => s.autoLearnState);
  const refreshAutoLearn = useStore((s) => s.refreshAutoLearn);

  const [rail, setRail] = useState<Rail>(settingsRail || "router");
  useEffect(() => {
    setRail(settingsRail);
  }, [settingsRail]);
  const learnPendingCount =
    (autoLearnState?.pending.length ?? 0) + (autoLearnState?.skillPatches.length ?? 0);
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
  const [verifyCmdsText, setVerifyCmdsText] = useState("");
  const [verifySaved, setVerifySaved] = useState(false);
  const [newHookName, setNewHookName] = useState("");
  const [newHookEvent, setNewHookEvent] = useState<HookEventType>("after_edit");
  const [newHookMatcher, setNewHookMatcher] = useState("");
  const [newHookCmd, setNewHookCmd] = useState("");
  const [newMemScope, setNewMemScope] = useState<MemoryScope>("project");
  const [newMemTitle, setNewMemTitle] = useState("");
  const [newMemContent, setNewMemContent] = useState("");
  const [editingCtxName, setEditingCtxName] = useState<"CLAUDE.md" | "AGENTS.md" | null>(null);
  const [editingCtxBody, setEditingCtxBody] = useState("");

  // Muat konfigurasi lokal, kebijakan keamanan, usage, routing, verify, context, memory & hooks.
  useEffect(() => {
    if (resolveBackendMode() === "mock") return;
    void refreshClaudeConfig();
    void refreshProjectSafetyPolicy();
    void refreshUsageSummary();
    void refreshRoutingState();
    void refreshVerifyConfig();
    void refreshContextFiles();
    void refreshMemories();
    void refreshHooks();
    void refreshAutoLearn();
  }, [
    refreshClaudeConfig,
    refreshProjectSafetyPolicy,
    refreshUsageSummary,
    refreshRoutingState,
    refreshVerifyConfig,
    refreshContextFiles,
    refreshMemories,
    refreshHooks,
    refreshAutoLearn,
  ]);

  useEffect(() => {
    if (!verifyConfig) return;
    setVerifyCmdsText(verifyConfig.commands.join("\n"));
  }, [verifyConfig]);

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
                <span className="flex-1 truncate">{r.label}</span>
                {r.id === "learn" && learnPendingCount > 0 && (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-on-primary">
                    {learnPendingCount}
                  </span>
                )}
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
                      Usage &amp; Quota Hari Ini ({usageSummary?.date ?? "—"})
                    </h3>
                    <p className="text-[11px] text-ink3">
                      Metrik token &amp; request saja (tanpa biaya uang — khusus combo model gratis 9Router).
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
                      Combo Fallback &amp; Efisiensi Konteks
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
                      <div className="font-medium text-ink">Auto-Fallback on 429 / 5xx / Timeout</div>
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
                      <div className="font-medium text-ink">Task-Type Routing</div>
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
                      <div className="font-medium text-ink">Lean Context Mode</div>
                      <div className="text-[11px] text-ink3">
                        Gunakan context window terkecil di combo sebagai budget &amp; pangkas output tool panjang.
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
                    <span className="text-ink3">Auto-Compact Threshold (%)</span>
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
                    <span className="text-ink3">Loop Pause Repeats</span>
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

          {rail === "verify" && (
            <div className="mt-4 space-y-5">
              {/* Auto-Verify */}
              <div className="rounded-xl border border-line bg-well p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[12px] font-semibold text-ink">Auto-Verify Setelah Edit</h3>
                    <p className="font-mono text-[10px] text-ink3">
                      {verifyConfig?.cwd || "Pilih proyek untuk mengatur perintah verifikasi"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={verifyRunning}
                    onClick={() => void runVerifyNow()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Play size={11} strokeWidth={1.8} />
                    {verifyRunning ? "Menjalankan…" : "Jalankan Sekarang"}
                  </button>
                </div>

                <label className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-[12px]">
                  <div>
                    <div className="font-medium text-ink">Aktifkan Verifikasi Otomatis</div>
                    <div className="text-[11px] text-ink3">
                      Jalankan check setelah perubahan kode dan minta agent memperbaiki error secara otomatis.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={verifyConfig?.enabled ?? false}
                    onChange={(e) => void updateVerifyConfig({ enabled: e.target.checked })}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </label>

                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-medium text-ink2">
                    Perintah Verifikasi (satu per baris)
                  </label>
                  <textarea
                    rows={3}
                    value={verifyCmdsText}
                    onChange={(e) => {
                      setVerifyCmdsText(e.target.value);
                      setVerifySaved(false);
                    }}
                    placeholder={"npm run typecheck\nnpm run test"}
                    className="w-full rounded-lg border border-line bg-surface p-2 font-mono text-[11px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const cmds = verifyCmdsText
                          .split("\n")
                          .map((s) => s.trim())
                          .filter(Boolean);
                        await updateVerifyConfig({ commands: cmds });
                        setVerifySaved(true);
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-elev px-3 text-[12px] font-medium text-ink hover:border-primary-border"
                    >
                      <Check size={12} />
                      Simpan Perintah
                    </button>
                    <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-ink3">
                      Max auto-fix retry:
                      <input
                        type="number"
                        min={0}
                        max={5}
                        value={verifyConfig?.maxRetries ?? 2}
                        onChange={(e) =>
                          void updateVerifyConfig({ maxRetries: Number(e.target.value) || 0 })
                        }
                        className="h-7 w-14 rounded border border-line bg-surface px-2 font-mono text-ink"
                      />
                    </label>
                    {verifySaved && <span className="text-[11px] text-success">Tersimpan.</span>}
                  </div>
                </div>

                {lastVerifyRun && (
                  <div className="mt-3 space-y-1.5 border-t border-line pt-3">
                    <div
                      className={`text-[11px] font-semibold ${lastVerifyRun.passed ? "text-success" : "text-danger"}`}
                    >
                      Hasil Terakhir: {lastVerifyRun.passed ? "Semua Lulus" : "Ada Kegagalan"}
                    </div>
                    {lastVerifyRun.checks.map((c, idx) => (
                      <div key={idx} className="rounded-lg border border-line bg-surface p-2 font-mono text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className={c.ok ? "text-success" : "text-danger"}>
                            {c.ok ? "PASS" : `FAIL (${c.exitCode ?? 1})`}
                          </span>
                          <span className="flex-1 truncate text-ink">{c.command}</span>
                          <span className="text-[10px] text-ink3">{(c.durationMs / 1000).toFixed(1)}s</span>
                        </div>
                        {!c.ok && c.output && (
                          <pre className="mt-1.5 max-h-28 overflow-auto whitespace-pre-wrap text-[10px] text-danger">
                            {c.output}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* User Hooks */}
              <div className="rounded-xl border border-line bg-well p-4">
                <h3 className="text-[12px] font-semibold text-ink">Hooks Otomatis ({hooks.length})</h3>
                <p className="mt-0.5 text-[11px] text-ink3">
                  Jalankan skrip pada event <code className="font-mono">before_tool</code> (exit non-zero memblokir),{" "}
                  <code className="font-mono">after_edit</code> (mis. formatter),{" "}
                  <code className="font-mono">on_finish</code>, atau <code className="font-mono">on_error</code>.
                </p>

                <div className="mt-3 space-y-1.5">
                  {hooks.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-[11px]"
                    >
                      <input
                        type="checkbox"
                        checked={h.enabled}
                        onChange={(e) =>
                          void saveHook({
                            id: h.id,
                            name: h.name,
                            event: h.event,
                            command: h.command,
                            matcher: h.matcher,
                            enabled: e.target.checked,
                            projectScoped: Boolean(h.cwd),
                          })
                        }
                        className="h-3.5 w-3.5 accent-[var(--primary)]"
                      />
                      <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-primary">
                        {h.event}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-ink">
                          {h.name} {h.matcher ? <span className="font-mono text-[10px] text-ink3">({h.matcher})</span> : null}
                        </div>
                        <div className="truncate font-mono text-[10px] text-ink3">{h.command}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteHook(h.id)}
                        aria-label={`Hapus hook ${h.name}`}
                        className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-danger-bg hover:text-danger"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))}
                  {hooks.length === 0 && (
                    <p className="text-[11px] text-ink3">Belum ada hook kustom terdaftar.</p>
                  )}
                </div>

                <form
                  className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newHookName.trim() || !newHookCmd.trim()) return;
                    void saveHook({
                      name: newHookName.trim(),
                      event: newHookEvent,
                      command: newHookCmd.trim(),
                      ...(newHookMatcher.trim() ? { matcher: newHookMatcher.trim() } : {}),
                      enabled: true,
                      projectScoped: true,
                    });
                    setNewHookName("");
                    setNewHookMatcher("");
                    setNewHookCmd("");
                  }}
                >
                  <input
                    value={newHookName}
                    onChange={(e) => setNewHookName(e.target.value)}
                    placeholder="Nama hook (mis. Auto Prettier)"
                    className="h-8 rounded-md border border-line bg-surface px-2.5 text-[11px] text-ink outline-none focus:border-primary"
                  />
                  <select
                    value={newHookEvent}
                    onChange={(e) => setNewHookEvent(e.target.value as HookEventType)}
                    className="h-8 rounded-md border border-line bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
                  >
                    <option value="after_edit">after_edit</option>
                    <option value="before_tool">before_tool</option>
                    <option value="on_finish">on_finish</option>
                    <option value="on_error">on_error</option>
                  </select>
                  <input
                    value={newHookMatcher}
                    onChange={(e) => setNewHookMatcher(e.target.value)}
                    placeholder="Matcher opsional (mis. *.ts, Bash, *)"
                    className="h-8 rounded-md border border-line bg-surface px-2.5 font-mono text-[11px] text-ink outline-none focus:border-primary"
                  />
                  <input
                    value={newHookCmd}
                    onChange={(e) => setNewHookCmd(e.target.value)}
                    placeholder="Perintah shell (mis. npx prettier --write $CLAUDE_HOOK_FILE)"
                    className="h-8 rounded-md border border-line bg-surface px-2.5 font-mono text-[11px] text-ink outline-none focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={!newHookName.trim() || !newHookCmd.trim()}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-primary px-3 text-[11px] font-medium text-on-primary hover:bg-primary-hover disabled:bg-elev disabled:text-ink3 sm:col-span-2"
                  >
                    <Plus size={12} />
                    Tambah Hook Proyek
                  </button>
                </form>

                {hookRuns.length > 0 && (
                  <div className="mt-3 border-t border-line pt-2.5">
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink3">
                      Eksekusi Terbaru
                    </div>
                    <div className="max-h-28 space-y-1 overflow-y-auto font-mono text-[10px]">
                      {hookRuns.slice(0, 6).map((r, i) => (
                        <div key={i} className="flex items-center gap-2 text-ink2">
                          <span className={r.ok ? "text-success" : "text-danger"}>
                            {r.ok ? "OK" : "BLOCKED"}
                          </span>
                          <span>{r.hookName}</span>
                          <span className="text-ink3">({r.event})</span>
                          <span className="ml-auto truncate text-ink3">{r.output || "—"}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {rail === "memory" && (
            <div className="mt-4 space-y-5">
              {/* Project Context Files (CLAUDE.md & AGENTS.md) */}
              <div className="rounded-xl border border-line bg-well p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[12px] font-semibold text-ink">
                      File Instruksi Proyek (CLAUDE.md &amp; AGENTS.md)
                    </h3>
                    <p className="text-[11px] text-ink3">
                      Dimuat otomatis dari folder proyek, parent folder, dan ~/.claude/ di setiap sesi baru.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void generateContextFile("CLAUDE.md", false)}
                      className="h-7 rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink hover:border-primary-border"
                    >
                      Generate CLAUDE.md
                    </button>
                    <button
                      type="button"
                      onClick={() => void generateContextFile("AGENTS.md", false)}
                      className="h-7 rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink hover:border-primary-border"
                    >
                      Generate AGENTS.md
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5">
                  {contextFiles.map((f) => (
                    <div
                      key={f.path}
                      className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[11px]"
                    >
                      <FileText size={13} className="shrink-0 text-primary" />
                      <span className="font-mono font-medium text-ink">{f.name}</span>
                      <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink3">{f.scope}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-ink3">{f.path}</span>
                      {f.scope === "project" && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCtxName(f.name);
                            setEditingCtxBody(f.content);
                          }}
                          className="rounded border border-line2 bg-elev px-2 py-0.5 text-[10px] text-ink2 hover:text-primary"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  ))}
                  {contextFiles.length === 0 && (
                    <p className="text-[11px] text-ink3">
                      Belum ada CLAUDE.md atau AGENTS.md ditemukan. Klik Generate untuk membuat draf awal.
                    </p>
                  )}
                </div>

                {editingCtxName && (
                  <div className="mt-3 rounded-lg border border-line2 bg-surface p-3">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-ink">
                      <span>Edit {editingCtxName}</span>
                      <button
                        type="button"
                        onClick={() => setEditingCtxName(null)}
                        className="text-ink3 hover:text-ink"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <textarea
                      rows={6}
                      value={editingCtxBody}
                      onChange={(e) => setEditingCtxBody(e.target.value)}
                      className="w-full rounded-md border border-line bg-well p-2 font-mono text-[11px] text-ink outline-none focus:border-primary"
                    />
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCtxName(null)}
                        className="rounded-md px-2.5 py-1 text-[11px] text-ink3 hover:text-ink"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await saveContextFile(editingCtxName, editingCtxBody);
                          if (ok) setEditingCtxName(null);
                        }}
                        className="rounded-md bg-primary px-3 py-1 text-[11px] font-medium text-on-primary hover:bg-primary-hover"
                      >
                        Simpan {editingCtxName}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Cross-Session Memory */}
              <div className="rounded-xl border border-line bg-well p-4">
                <h3 className="text-[12px] font-semibold text-ink">
                  Cross-Session Memory ({memories.length})
                </h3>
                <p className="mt-0.5 text-[11px] text-ink3">
                  Preferensi user &amp; keputusan proyek disimpan sebagai file markdown ringan dan otomatis diterapkan di
                  sesi berikutnya.
                </p>

                <div className="mt-3 max-h-[180px] space-y-1.5 overflow-y-auto">
                  {memories.map((m) => (
                    <div
                      key={`${m.scope}:${m.id}`}
                      className="rounded-lg border border-line bg-surface p-2.5 text-[11px]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            m.scope === "global"
                              ? "bg-info-bg text-info"
                              : "bg-primary-subtle text-primary"
                          }`}
                        >
                          {m.scope}
                        </span>
                        <span className="flex-1 truncate font-medium text-ink">{m.title}</span>
                        <button
                          type="button"
                          onClick={() => void deleteMemory(m.id, m.scope)}
                          aria-label={`Hapus memory ${m.title}`}
                          className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-danger-bg hover:text-danger"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-ink2">{m.content}</p>
                    </div>
                  ))}
                  {memories.length === 0 && (
                    <p className="text-[11px] text-ink3">Belum ada catatan memory tersimpan.</p>
                  )}
                </div>

                <form
                  className="mt-3 space-y-2 border-t border-line pt-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newMemTitle.trim() || !newMemContent.trim()) return;
                    const ok = await saveMemory({
                      scope: newMemScope,
                      title: newMemTitle.trim(),
                      content: newMemContent.trim(),
                    });
                    if (ok) {
                      setNewMemTitle("");
                      setNewMemContent("");
                    }
                  }}
                >
                  <div className="flex gap-2">
                    <select
                      value={newMemScope}
                      onChange={(e) => setNewMemScope(e.target.value as MemoryScope)}
                      className="h-8 rounded-md border border-line bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
                    >
                      <option value="project">Proyek ini</option>
                      <option value="global">Global (semua proyek)</option>
                    </select>
                    <input
                      value={newMemTitle}
                      onChange={(e) => setNewMemTitle(e.target.value)}
                      placeholder="Judul preferensi / keputusan…"
                      className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 text-[11px] text-ink outline-none focus:border-primary"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={newMemContent}
                    onChange={(e) => setNewMemContent(e.target.value)}
                    placeholder="Isi aturan atau keputusan (mis. Selalu gunakan Bahasa Indonesia & pnpm)…"
                    className="w-full rounded-md border border-line bg-surface p-2 text-[11px] text-ink outline-none focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={!newMemTitle.trim() || !newMemContent.trim()}
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-[11px] font-medium text-on-primary hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
                  >
                    <Plus size={12} />
                    Simpan Memory
                  </button>
                </form>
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
                <span className="mb-1.5 block text-[12px] font-medium text-ink2">Language / Bahasa</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setLocale("en")}
                    aria-pressed={locale === "en"}
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] transition-colors ${
                      locale === "en"
                        ? "border-primary-border bg-primary-subtle text-primary"
                        : "border-line2 bg-elev text-ink2 hover:text-ink"
                    }`}
                  >
                    English (Default)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocale("id")}
                    aria-pressed={locale === "id"}
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] transition-colors ${
                      locale === "id"
                        ? "border-primary-border bg-primary-subtle text-primary"
                        : "border-line2 bg-elev text-ink2 hover:text-ink"
                    }`}
                  >
                    Bahasa Indonesia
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

              <div className="rounded-xl border border-line bg-well p-3.5">
                <div className="text-[12px] font-semibold text-ink">Notifikasi Desktop &amp; Suara</div>
                <p className="mt-0.5 text-[11px] text-ink3">
                  Beri tahu saat tugas panjang selesai atau saat agent menunggu persetujuan izin.
                </p>
                <div className="mt-3 space-y-2 text-[12px]">
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-ink2">
                    <span>Aktifkan notifikasi desktop</span>
                    <input
                      type="checkbox"
                      checked={notificationSettings.enabled}
                      onChange={(e) => updateNotificationSettings({ enabled: e.target.checked })}
                      className="accent-primary"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-ink2">
                    <span>Bunyikan chime lembut saat selesai / butuh izin</span>
                    <input
                      type="checkbox"
                      checked={notificationSettings.soundEnabled}
                      onChange={(e) => updateNotificationSettings({ soundEnabled: e.target.checked })}
                      className="accent-primary"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-ink2">
                    <span>Hanya kirim notifikasi saat jendela tidak aktif</span>
                    <input
                      type="checkbox"
                      checked={notificationSettings.onlyWhenUnfocused}
                      onChange={(e) => updateNotificationSettings({ onlyWhenUnfocused: e.target.checked })}
                      className="accent-primary"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {rail === "learn" && <LearnPanel />}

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
                      Safety Guardrails &amp; Aturan Proyek
                    </span>
                    <span className="block font-mono text-[10px] text-ink3">
                      {projectSafetyPolicy?.cwd || "Pilih proyek untuk mengatur kebijakan"}
                    </span>
                  </div>
                </div>

                <div className="mt-3 space-y-2 text-[12px]">
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                    <div>
                      <div className="font-medium text-ink">Secret Protection</div>
                      <div className="text-[11px] text-ink3">
                        Blokir akses file .env*, *.pem, id_rsa*, credentials &amp; redaksi API key otomatis.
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
                      <div className="font-medium text-ink">Workspace Sandbox</div>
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

          {rail === "skills" && (
            <div className="mt-4 space-y-5">
              <SkillDiscoveryPanel />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void reloadClaudeConfig()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-elev px-2.5 text-[12px] text-ink transition-colors hover:border-line2 hover:bg-hov"
                >
                  <RefreshCw size={12} strokeWidth={1.5} className={configRefreshing ? "animate-spin" : undefined} />
                  Muat ulang konfigurasi
                </button>
              </div>

              {/* Skills */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
                  <Sparkles size={13} strokeWidth={1.5} className="text-ink2" />
                  Skills ({claudeConfig?.skills.length ?? 0})
                </h3>
                <div className="max-h-[200px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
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
                  <FileText size={13} strokeWidth={1.5} className="text-ink2" />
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

          {rail === "mcp" && (
            <div className="mt-4 space-y-5">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void reloadClaudeConfig()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-elev px-2.5 text-[12px] text-ink transition-colors hover:bg-hov"
                >
                  <RefreshCw size={12} strokeWidth={1.5} className={configRefreshing ? "animate-spin" : undefined} />
                  Muat ulang konfigurasi
                </button>
              </div>

              {/* MCP Servers */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
                  <Plug size={13} strokeWidth={1.5} className="text-ink2" />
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
