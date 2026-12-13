import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUp,
  ChevronDown,
  Cpu,
  Folder,
  FolderOpen,
  Gauge,
  GitBranch,
  Minimize2,
  Paperclip,
  Shield,
  Square,
  X,
} from "lucide-react";
import { useStore, type NewSessionOptions } from "../store/useStore";
import { projectLabel } from "../lib/transport/types";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type {
  RouterAliases,
  SessionEffort,
  SessionPermissionMode,
} from "../lib/transport/types";

const EMPTY_ATTACHMENTS: string[] = [];

const ALIAS_DEFS: Array<{ key: keyof RouterAliases; label: string }> = [
  { key: "opus", label: "Opus" },
  { key: "sonnet", label: "Sonnet" },
  { key: "haiku", label: "Haiku" },
  { key: "fable", label: "Fable" },
];

const EFFORT_OPTIONS: Array<{ label: string; value: SessionEffort }> = [
  { label: "Low", value: "low" },
  { label: "Medium", value: "medium" },
  { label: "High", value: "high" },
  { label: "XHigh", value: "xhigh" },
  { label: "Max", value: "max" },
];

const PERMISSION_OPTIONS: Array<{ label: string; value: SessionPermissionMode }> = [
  { label: "Ask", value: "manual" },
  { label: "Accept Edits", value: "acceptEdits" },
  { label: "Plan", value: "plan" },
  { label: "Auto", value: "auto" },
  { label: "Don't Ask", value: "dontAsk" },
];

type OpenMenu = "project" | "model" | "effort" | "permission" | null;

const MODEL_FILTER_CAP = 40;

function Pill({
  icon,
  label,
  onClick,
  active,
  title,
  expanded,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  active?: boolean;
  title?: string;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={expanded ?? false}
      title={title}
      className={`inline-flex h-[30px] items-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] transition-colors ${
        active
          ? "border-primary-border bg-primary-subtle text-primary"
          : "border-line bg-elev text-ink2 hover:border-line2 hover:text-ink"
      }`}
    >
      <span className={active ? "text-primary" : "text-ink3"}>{icon}</span>
      <span className="max-w-[180px] truncate">{label}</span>
      <ChevronDown size={12} strokeWidth={1.5} className={active ? "text-primary" : "text-ink3"} />
    </button>
  );
}

export function Composer() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const draftKey = activeSessionId || "__welcome__";
  const session = useStore((s) => s.sessions.find((x) => x.sessionId === s.activeSessionId));
  const draft = useStore((s) => s.drafts[draftKey] ?? "");
  const attachments = useStore((s) => s.attachments[draftKey] ?? EMPTY_ATTACHMENTS);
  const setDraft = useStore((s) => s.setDraft);
  const removeAttachment = useStore((s) => s.removeAttachment);
  const attachFilesDialog = useStore((s) => s.attachFilesDialog);
  const openFolderDialog = useStore((s) => s.openFolderDialog);
  const sendMessage = useStore((s) => s.sendMessage);
  const stopStreaming = useStore((s) => s.stopStreaming);
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const workspaces = useStore((s) => s.workspaces);
  const routerStatus = useStore((s) => s.routerStatus);
  const routerModels = useStore((s) => s.routerModels);
  const refreshModels = useStore((s) => s.refreshModels);
  const actionError = useStore((s) => s.actionError);
  const clearActionError = useStore((s) => s.clearActionError);
  const sessionContext = useStore((s) => s.sessionContext);
  const usageSummary = useStore((s) => s.usageSummary);
  const compacting = useStore((s) => s.compacting);
  const compactActiveSession = useStore((s) => s.compactActiveSession);
  const messageModelOverride = useStore((s) => s.messageModelOverride);
  const setMessageModelOverride = useStore((s) => s.setMessageModelOverride);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [modelQuery, setModelQuery] = useState("");
  const [cwdDraft, setCwdDraft] = useState(newSessionOptions.cwd);

  const worktree = Boolean(newSessionOptions.worktree);
  const isStreaming = session?.status === "running" || session?.status === "waiting_approval";
  const isMockMode = resolveBackendMode() === "mock";
  const sourceTitle = isMockMode ? " (mock)" : "";

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draft]);

  useEffect(() => {
    if (openMenu !== "model") return;
    searchRef.current?.focus();
    if (!routerModels) void refreshModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpenMenu(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openMenu]);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    if (menu === "model") setModelQuery("");
    if (menu === "project") setCwdDraft(newSessionOptions.cwd);
    setOpenMenu((cur) => (cur === menu ? null : menu));
  };

  const choose = (patch: Partial<NewSessionOptions>) => {
    setNewSessionOptions(patch);
    if (patch.model !== undefined && activeSessionId) {
      setMessageModelOverride(patch.model);
    }
    setOpenMenu(null);
  };

  const aliases: RouterAliases = routerStatus?.aliases ?? routerModels?.aliases ?? {};
  const modelLabel =
    messageModelOverride ??
    newSessionOptions.model ??
    sessionContext?.activeModel ??
    session?.model ??
    aliases.opus ??
    "Pilih model";
  const effortLabel =
    EFFORT_OPTIONS.find((o) => o.value === newSessionOptions.effort)?.label ?? "High";
  const permissionLabel =
    PERMISSION_OPTIONS.find((o) => o.value === newSessionOptions.permissionMode)?.label ?? "Ask";
  const projectPillLabel = session
    ? projectLabel(session.cwd)
    : (newSessionOptions.cwd ? projectLabel(newSessionOptions.cwd) : "Pilih folder");

  const query = modelQuery.trim().toLowerCase();
  const filteredAliases = ALIAS_DEFS.filter((def) => {
    if (!query) return true;
    const resolved = aliases[def.key] ?? "";
    return def.label.toLowerCase().includes(query) || resolved.toLowerCase().includes(query);
  });
  const filteredModels = (routerModels?.models ?? []).filter((m) =>
    !query ? true : m.id.toLowerCase().includes(query),
  );
  const visibleModels = filteredModels.slice(0, MODEL_FILTER_CAP);
  const hiddenModelCount = filteredModels.length - visibleModels.length;

  const applyCwd = () => {
    const cwd = cwdDraft.trim();
    if (!cwd) return;
    choose({ cwd });
  };

  const popoverClass =
    "absolute bottom-full left-0 z-20 mb-2 w-[340px] max-w-[92vw] rounded-[14px] border border-line2 bg-surface p-2 shadow-[0_16px_40px_rgba(0,0,0,0.45)]";
  const optionClass =
    "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink2 transition-colors hover:bg-hov hover:text-ink disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <div className="w-full space-y-2">
      {/* P1 (F06/F08/F09): Context usage bar, manual Compact, dan peringatan kuota */}
      {!isMockMode && (sessionContext || usageSummary?.softLimitReached || usageSummary?.hardLimitReached) && (
        <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-side px-3 py-1.5 text-[11px]">
          {sessionContext && activeSessionId && (
            <>
              <span className="text-ink3">Context</span>
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-elev">
                <div
                  className={`h-full rounded-full transition-all ${
                    sessionContext.usagePct >= 85
                      ? "bg-danger"
                      : sessionContext.usagePct >= 70
                        ? "bg-warning"
                        : "bg-primary"
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, sessionContext.usagePct))}%` }}
                />
              </div>
              <span className="font-mono text-ink2">
                {sessionContext.usagePct}% ({Math.round(sessionContext.estimatedTokens / 1000)}k/
                {Math.round(sessionContext.contextBudget / 1000)}k)
              </span>
              <button
                type="button"
                disabled={compacting || isStreaming}
                onClick={() => void compactActiveSession()}
                title="Ringkas konteks sesi lama sekarang (F08)"
                className="inline-flex items-center gap-1 rounded-md border border-line2 bg-elev px-2 py-0.5 text-[11px] text-ink2 transition-colors hover:border-primary-border hover:text-primary disabled:opacity-50"
              >
                <Minimize2 size={10} strokeWidth={1.6} />
                {compacting ? "Compacting…" : "Compact"}
              </button>
            </>
          )}
          <div className="flex-1" />
          {usageSummary && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Lihat detail pemakaian kuota & token hari ini (F06)"
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] transition-colors ${
                usageSummary.hardLimitReached
                  ? "border border-danger bg-danger-bg font-semibold text-danger"
                  : usageSummary.softLimitReached
                    ? "border border-warning bg-warning-bg font-semibold text-warning"
                    : "text-ink3 hover:bg-hov hover:text-ink2"
              }`}
            >
              {usageSummary.hardLimitReached
                ? "Hard limit tercapai"
                : usageSummary.softLimitReached
                  ? "Mendekati limit"
                  : `Hari ini: ${usageSummary.today.requests} req · ${Math.round((usageSummary.today.inputTokens + usageSummary.today.outputTokens) / 1000)}k tok`}
            </button>
          )}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-danger bg-danger-bg px-3 py-2 text-[12px] text-danger"
        >
          <AlertCircle size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />
          <span className="flex-1">{actionError}</span>
          <button
            type="button"
            onClick={clearActionError}
            aria-label="Tutup pesan error"
            className="text-danger/80 hover:text-danger"
          >
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>
      )}

      <div className="w-full rounded-[18px] border border-line2 bg-surface px-4 pb-2.5 pt-3 shadow-[0_10px_30px_rgba(0,0,0,0.35)] transition-colors focus-within:border-primary">
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {attachments.map((name, i) => (
              <span
                key={`${name}-${i}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-elev px-2 py-1 font-mono text-[11px] text-ink2"
              >
                <Paperclip size={11} strokeWidth={1.5} className="text-ink3" />
                {name}
                <button
                  type="button"
                  onClick={() => removeAttachment(draftKey, i)}
                  aria-label={`Hapus lampiran ${name}`}
                  className="text-ink3 transition-colors hover:text-danger"
                >
                  <X size={11} strokeWidth={1.5} />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          id="composer-textarea"
          ref={textareaRef}
          value={draft}
          rows={1}
          onChange={(e) => setDraft(draftKey, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Message Claude Code…"
          aria-label="Message Claude Code"
          className="max-h-[200px] min-h-[44px] w-full resize-none bg-transparent text-[14px] leading-[1.6] text-ink outline-none placeholder:text-ink3"
        />

        <div className="relative mt-1 flex flex-wrap items-center justify-between gap-2">
          {openMenu && (
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              className="fixed inset-0 z-10 cursor-default"
              onMouseDown={() => setOpenMenu(null)}
            />
          )}
          <div className="relative z-20 flex flex-wrap items-center gap-1.5">
            {/* Project / cwd */}
            <div className="relative">
              <Pill
                icon={<Folder size={13} strokeWidth={1.5} />}
                label={projectPillLabel}
                title={`Folder proyek (cwd): ${session?.cwd ?? newSessionOptions.cwd}`}
                active={openMenu === "project"}
                expanded={openMenu === "project"}
                onClick={() => toggleMenu("project")}
              />
              {openMenu === "project" && (
                <div className={popoverClass} role="dialog" aria-label="Pilih folder proyek">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-medium text-ink2">Folder proyek</span>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        void openFolderDialog();
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-line2 bg-elev px-2 py-1 text-[11px] font-medium text-ink hover:border-primary-border hover:text-primary"
                    >
                      <FolderOpen size={12} strokeWidth={1.5} />
                      Browse…
                    </button>
                  </div>
                  {workspaces.length > 0 && (
                    <div className="mb-2 max-h-[160px] space-y-0.5 overflow-y-auto border-b border-line pb-2">
                      {workspaces.map((ws) => (
                        <button
                          key={ws.path}
                          type="button"
                          onClick={() => choose({ cwd: ws.path })}
                          className={`${optionClass} ${newSessionOptions.cwd === ws.path ? "bg-elev text-ink" : ""}`}
                        >
                          <Folder size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
                          <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                          {ws.branch && (
                            <span className="shrink-0 font-mono text-[10px] text-info">{ws.branch}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                  <label htmlFor="composer-cwd" className="mb-1 block text-[11px] text-ink3">
                    Atau ketik path absolut
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="composer-cwd"
                      value={cwdDraft}
                      onChange={(e) => setCwdDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          applyCwd();
                        }
                      }}
                      spellCheck={false}
                      placeholder="/home/dkaary/Documents/Code/..."
                      className="h-8 min-w-0 flex-1 rounded-lg border border-line2 bg-well px-2.5 font-mono text-[11px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={applyCwd}
                      disabled={!cwdDraft.trim()}
                      className="rounded-lg bg-primary px-2.5 text-[11px] font-medium text-on-primary disabled:bg-elev disabled:text-ink3"
                    >
                      OK
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Model */}
            <div className="relative">
              <Pill
                icon={<Cpu size={13} strokeWidth={1.5} />}
                label={modelLabel}
                title={`Model untuk sesi baru${sourceTitle}`}
                active={Boolean(newSessionOptions.model)}
                expanded={openMenu === "model"}
                onClick={() => toggleMenu("model")}
              />
              {openMenu === "model" && (
                <div className={popoverClass} role="dialog" aria-label="Pilih model">
                  <input
                    ref={searchRef}
                    value={modelQuery}
                    onChange={(e) => setModelQuery(e.target.value)}
                    placeholder="Cari model 9Router…"
                    aria-label="Cari model"
                    spellCheck={false}
                    className="h-9 w-full rounded-lg border border-line2 bg-well px-3 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
                  />
                  <div className="mt-2 max-h-[320px] overflow-y-auto" role="listbox" aria-label="Daftar model">
                    <p className="px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink3">
                      Aliases
                    </p>
                    {filteredAliases.map((def) => {
                      const resolved = aliases[def.key];
                      return (
                        <button
                          key={def.key}
                          type="button"
                          role="option"
                          aria-selected={Boolean(resolved) && newSessionOptions.model === resolved}
                          disabled={!resolved}
                          onClick={() => resolved && choose({ model: resolved })}
                          className={optionClass}
                          title={resolved ?? "Alias belum dikonfigurasi di server"}
                        >
                          <span className="w-[68px] shrink-0 font-semibold">{def.label}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                            {resolved ?? "Belum dikonfigurasi"}
                          </span>
                        </button>
                      );
                    })}
                    <p className="px-2.5 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink3">
                      9Router Models{isMockMode ? " (mock)" : ` (${filteredModels.length})`}
                    </p>
                    {visibleModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        role="option"
                        aria-selected={newSessionOptions.model === model.id}
                        onClick={() => choose({ model: model.id })}
                        className={optionClass}
                      >
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{model.id}</span>
                        {model.ownedBy && (
                          <span className="shrink-0 text-[10px] text-ink3">{model.ownedBy}</span>
                        )}
                      </button>
                    ))}
                    {filteredModels.length === 0 && (
                      <p className="px-2.5 py-2 text-[12px] text-ink3">
                        {routerModels ? "Tidak ada model cocok." : "Memuat daftar model…"}
                      </p>
                    )}
                    {hiddenModelCount > 0 && (
                      <p className="px-2.5 py-1.5 text-[11px] text-ink3">…dan {hiddenModelCount} lainnya (ketik untuk filter)</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Effort */}
            <div className="relative">
              <Pill
                icon={<Gauge size={13} strokeWidth={1.5} />}
                label={effortLabel}
                title={`Effort reasoning sesi baru${sourceTitle}`}
                active={Boolean(newSessionOptions.effort)}
                expanded={openMenu === "effort"}
                onClick={() => toggleMenu("effort")}
              />
              {openMenu === "effort" && (
                <div className={popoverClass} role="dialog" aria-label="Pilih effort reasoning" style={{ width: 200 }}>
                  <div role="listbox" aria-label="Effort reasoning">
                    {EFFORT_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        role="option"
                        aria-selected={newSessionOptions.effort === o.value}
                        onClick={() => choose({ effort: o.value })}
                        className={optionClass}
                      >
                        <span className="flex-1">{o.label}</span>
                        <span className="font-mono text-[10px] text-ink3">{o.value}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Permission */}
            <div className="relative">
              <Pill
                icon={<Shield size={13} strokeWidth={1.5} />}
                label={permissionLabel}
                title={`Permission mode sesi baru${sourceTitle}`}
                active={Boolean(newSessionOptions.permissionMode)}
                expanded={openMenu === "permission"}
                onClick={() => toggleMenu("permission")}
              />
              {openMenu === "permission" && (
                <div className={popoverClass} role="dialog" aria-label="Pilih permission mode" style={{ width: 220 }}>
                  <div role="listbox" aria-label="Permission mode">
                    {PERMISSION_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        role="option"
                        aria-selected={newSessionOptions.permissionMode === o.value}
                        onClick={() => choose({ permissionMode: o.value })}
                        className={optionClass}
                      >
                        <span className="flex-1">{o.label}</span>
                        <span className="font-mono text-[10px] text-ink3">{o.value}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Worktree (REAL!) */}
            <button
              type="button"
              onClick={() => setNewSessionOptions({ worktree: !worktree })}
              aria-pressed={worktree}
              title="Isolasi sesi baru dalam Git Worktree terpisah"
              className={`inline-flex h-[30px] items-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] transition-colors ${
                worktree
                  ? "border-primary-border bg-primary-subtle text-primary"
                  : "border-line bg-elev text-ink2 hover:border-line2 hover:text-ink"
              }`}
            >
              <GitBranch size={13} strokeWidth={1.5} className={worktree ? "text-primary" : "text-ink3"} />
              Worktree
            </button>
          </div>

          <div className="relative z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void attachFilesDialog()}
              title="Lampirkan file proyek ke prompt"
              aria-label="Lampirkan file"
              className="grid h-8 w-8 place-items-center rounded-[10px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
            >
              <Paperclip size={15} strokeWidth={1.5} />
            </button>
            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                title="Stop"
                aria-label="Stop"
                className="grid h-8 w-8 place-items-center rounded-[10px] border border-danger bg-danger-bg text-danger transition-colors hover:brightness-125"
              >
                <Square size={13} strokeWidth={1.5} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!draft.trim()}
                title="Send (Enter)"
                aria-label="Send"
                className="grid h-8 w-8 place-items-center rounded-[10px] bg-primary text-on-primary transition-colors hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
              >
                <ArrowUp size={16} strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  function submit() {
    if (!draft.trim()) return;
    void sendMessage(draft);
  }
}
