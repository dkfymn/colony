import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  FileCode2,
  Folder,
  FolderOpen,
  Gauge,
  GitBranch,
  Globe,
  ImagePlus,
  Layers,
  Minimize2,
  Paperclip,
  Plus,
  Shield,
  Sparkles,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { client, useStore, type NewSessionOptions } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import {
  modelSupportsVision,
  projectLabel,
  type AtReferenceKind,
  type FileTreeNode,
  type ImageAttachment,
  type ImageMediaType,
  type ResolveReferenceResult,
  type RouterAliases,
  type SessionEffort,
  type SessionPermissionMode,
} from "../lib/transport/types";
import { resolveBackendMode } from "../lib/transport/createBackendClient";

const EMPTY_ATTACHMENTS: string[] = [];
const EMPTY_IMAGES: ImageAttachment[] = [];
const EMPTY_REFS: ResolveReferenceResult[] = [];

const SUPPORTED_IMAGE_TYPES: ReadonlySet<ImageMediaType> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function flattenTree(
  nodes: FileTreeNode[] | undefined,
  out: Array<{ kind: "file" | "folder"; path: string; name: string }> = [],
): Array<{ kind: "file" | "folder"; path: string; name: string }> {
  if (!nodes) return out;
  for (const n of nodes) {
    if (out.length >= 600) break;
    out.push({ kind: n.kind === "dir" ? "folder" : "file", path: n.path, name: n.name });
    if (n.kind === "dir" && n.children) flattenTree(n.children, out);
  }
  return out;
}

function fuzzyMatchScore(query: string, candidate: string): number {
  if (!query) return 1;
  const q = query.toLowerCase();
  const c = candidate.toLowerCase();
  if (c === q) return 1000;
  if (c.startsWith(q)) return 500;
  const idx = c.indexOf(q);
  if (idx >= 0) return 300 - idx;
  let qi = 0;
  let score = 0;
  for (let i = 0; i < c.length && qi < q.length; i++) {
    if (c[i] === q[qi]) {
      qi += 1;
      score += 5;
    }
  }
  return qi === q.length ? score : -1;
}

async function fileToImageAttachment(file: File): Promise<ImageAttachment | null> {
  const mime = (file.type || "image/png") as ImageMediaType;
  if (!SUPPORTED_IMAGE_TYPES.has(mime)) return null;
  if (file.size > 10 * 1024 * 1024) return null;
  return await new Promise<ImageAttachment | null>((resolveFile) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      const dataBase64 = comma >= 0 ? result.slice(comma + 1) : result;
      if (!dataBase64) {
        resolveFile(null);
        return;
      }
      resolveFile({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || `screenshot-${Date.now()}.png`,
        mediaType: mime,
        dataBase64,
        sizeBytes: file.size,
      });
    };
    reader.onerror = () => resolveFile(null);
    reader.readAsDataURL(file);
  });
}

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

const PERMISSION_OPTIONS: Array<{
  label: string;
  value: SessionPermissionMode | "swarm";
  tone: "neutral" | "warning" | "danger" | "accent";
}> = [
  { label: "Ask", value: "manual", tone: "neutral" },
  { label: "Plan", value: "plan", tone: "neutral" },
  { label: "Auto-accept", value: "acceptEdits", tone: "warning" },
  { label: "Swarm", value: "swarm", tone: "accent" },
  { label: "Bypass", value: "bypassPermissions", tone: "danger" },
];

type OpenMenu = "attach" | "project" | "model" | "effort" | "permission" | null;

const MODEL_FILTER_CAP = 40;
const SKILL_DISCOVERY_COOLDOWN_KEY = "colony-skill-discovery-dismissed-until";
const SKILL_DISCOVERY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}k`;
  }
  return String(tokens);
}

function isSkillDiscoveryInCooldown(): boolean {
  try {
    const raw = localStorage.getItem(SKILL_DISCOVERY_COOLDOWN_KEY);
    if (!raw) return false;
    const until = Number.parseInt(raw, 10);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function isSpecializedWorkflowQuery(query: string): boolean {
  const clean = query.trim();
  if (clean.length < 40) return false;
  if (clean.split(/\s+/).filter(Boolean).length < 6) return false;
  return /\b(skill|workflow|pipeline|deploy|docker|kubernetes|k8s|terraform|prisma|drizzle|supabase|firebase|stripe|graphql|figma|playwright|selenium|scrape|scraping|pdf|excel|xlsx|docx|rust|swift|flutter|android|ios|nextjs|laravel|django|fastapi|postgres|postgresql|redis|kafka|oauth|security|audit|migration|migrasi|benchmark|integrasi|otomasi|otomatis|ci\/cd|github actions|mcp)\b/i.test(
    clean,
  );
}

function Pill({
  icon,
  label,
  onClick,
  tone = "neutral",
  title,
  expanded,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  tone?: "neutral" | "warning" | "danger" | "accent";
  title?: string;
  expanded?: boolean;
}) {
  const toneCls =
    tone === "danger"
      ? "bg-danger-bg text-danger hover:brightness-110"
      : tone === "warning"
        ? "bg-warning-bg text-warning hover:brightness-110"
        : tone === "accent"
          ? "bg-primary-subtle text-primary hover:brightness-110"
          : "bg-transparent text-ink2 hover:bg-hov hover:text-ink";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={expanded ?? false}
      title={title}
      className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors ${toneCls}`}
    >
      <span className="shrink-0 opacity-85">{icon}</span>
      <span className="max-w-[160px] truncate">{label}</span>
      <ChevronDown size={12} strokeWidth={1.5} className="shrink-0 opacity-70" />
    </button>
  );
}

export function Composer() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const draftKey = activeSessionId || "__welcome__";
  const session = useStore((s) => s.sessions.find((x) => x.sessionId === s.activeSessionId));
  const draft = useStore((s) => s.drafts[draftKey] ?? "");
  const attachments = useStore((s) => s.attachments[draftKey] ?? EMPTY_ATTACHMENTS);
  const images = useStore((s) => s.imageAttachments[draftKey] ?? EMPTY_IMAGES);
  const resolvedRefs = useStore((s) => s.resolvedReferences[draftKey] ?? EMPTY_REFS);
  const fileTree = useStore((s) => s.fileTree);
  const unifiedCommands = useStore((s) => s.unifiedCommands);
  const refreshUnifiedCommands = useStore((s) => s.refreshUnifiedCommands);
  const commandFeedback = useStore((s) => s.commandFeedback);
  const clearCommandFeedback = useStore((s) => s.clearCommandFeedback);
  const skillIndex = useStore((s) => s.skillIndex);
  const sessionSkillState = useStore((s) => s.sessionSkillState);
  const rejectActiveSkill = useStore((s) => s.rejectActiveSkill);
  const swapActiveSkill = useStore((s) => s.swapActiveSkill);
  const openSettingsRail = useStore((s) => s.openSettingsRail);
  const discoverGitHubSkills = useStore((s) => s.discoverGitHubSkills);
  const locale = useStore((s) => s.locale);
  const composerSwarmMode = useStore((s) => s.composerSwarmMode);
  const setComposerSwarmMode = useStore((s) => s.setComposerSwarmMode);
  const setSwarmBoardOpen = useStore((s) => s.setSwarmBoardOpen);
  const t = getLocaleStrings(locale);

  const [bypassModalOpen, setBypassModalOpen] = useState(false);
  const clearSkillOverrides = useStore((s) => s.clearSkillOverrides);
  const setDraft = useStore((s) => s.setDraft);
  const removeAttachment = useStore((s) => s.removeAttachment);
  const addImageAttachment = useStore((s) => s.addImageAttachment);
  const removeImageAttachment = useStore((s) => s.removeImageAttachment);
  const attachReference = useStore((s) => s.attachReference);
  const removeResolvedReference = useStore((s) => s.removeResolvedReference);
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
  const imageInputRef = useRef<HTMLInputElement>(null);
  const belowRowRef = useRef<HTMLDivElement>(null);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [belowMenuUp, setBelowMenuUp] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [cwdDraft, setCwdDraft] = useState(newSessionOptions.cwd);
  const [dragActive, setDragActive] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [acIdx, setAcIdx] = useState(0);
  const [resolvingRef, setResolvingRef] = useState(false);
  const [dismissedDiscoverySessions, setDismissedDiscoverySessions] = useState<Record<string, boolean>>({});
  const [discoveryCooldownActive, setDiscoveryCooldownActive] = useState(() =>
    isSkillDiscoveryInCooldown(),
  );

  const dismissSkillDiscovery = () => {
    if (activeSessionId) {
      setDismissedDiscoverySessions((prev) => ({ ...prev, [activeSessionId]: true }));
    }
    setDiscoveryCooldownActive(true);
    try {
      localStorage.setItem(
        SKILL_DISCOVERY_COOLDOWN_KEY,
        String(Date.now() + SKILL_DISCOVERY_COOLDOWN_MS),
      );
    } catch {
      // localStorage unavailable
    }
  };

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
    if (menu === "effort" || menu === "permission") {
      // Default terbuka ke BAWAH; hanya flip ke atas bila benar-benar mentok dasar layar (chat aktif)
      const rect = belowRowRef.current?.getBoundingClientRect();
      if (rect && typeof window !== "undefined" && window.innerHeight > 0) {
        const spaceBelow = window.innerHeight - rect.bottom;
        const needed = menu === "permission" ? 230 : 170;
        setBelowMenuUp(spaceBelow < needed && rect.top > spaceBelow);
      } else {
        setBelowMenuUp(false);
      }
    }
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
  const effectivePermissionValue: SessionPermissionMode | "swarm" = composerSwarmMode
    ? "swarm"
    : (newSessionOptions.permissionMode ?? "manual");
  const activeModeDef =
    PERMISSION_OPTIONS.find((o) => o.value === effectivePermissionValue) ?? PERMISSION_OPTIONS[0]!;
  const permissionLabel = activeModeDef.label;
  const projectPillLabel = session
    ? projectLabel(session.cwd)
    : (newSessionOptions.cwd ? projectLabel(newSessionOptions.cwd) : t.composer.selectFolder);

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

  const activeModelForVision =
    messageModelOverride ??
    newSessionOptions.model ??
    sessionContext?.activeModel ??
    session?.model ??
    aliases.opus;
  const visionWarning = images.length > 0 && !modelSupportsVision(activeModelForVision);

  // Deteksi token @... (di akhir teks) untuk fuzzy autocomplete @file/@folder/@url/@git-diff/@terminal-last
  const atMatch = /(?:^|\s)@([^\s]*)$/.exec(draft);
  const atQuery = atMatch ? (atMatch[1] ?? "") : null;

  // Deteksi /... di awal draft untuk Custom Slash Commands & On-Demand Skills
  const slashMatch = atQuery === null ? /^\/([^\s]*)$/.exec(draft) : null;
  const slashQuery = slashMatch ? (slashMatch[1] ?? "") : null;

  const flatWorkspaceItems = useMemo(() => flattenTree(fileTree?.entries), [fileTree]);

  // Segarkan daftar command live setiap kali user mulai mengetik "/" (agar file .agent/commands/*.md baru langsung muncul tanpa restart!)
  const inSlashMode = slashQuery !== null;
  useEffect(() => {
    if (inSlashMode && !isMockMode) {
      void refreshUnifiedCommands();
    }
  }, [inSlashMode, isMockMode, refreshUnifiedCommands]);

  type AcCandidate = {
    id: string;
    label: string;
    argumentHint?: string;
    subtitle: string;
    badge: string;
    kind: "at" | "command" | "skill" | "agent";
    refKind?: AtReferenceKind;
    target?: string;
    trigger?: string;
  };

  const acCandidates = useMemo<AcCandidate[]>(() => {
    if (atQuery !== null) {
      const q = atQuery.trim();
      const builtins: AcCandidate[] = [
        {
          id: "ref-git-diff",
          label: "@git-diff",
          subtitle: "Lampirkan git diff perubahan saat ini",
          badge: "git",
          kind: "at",
          refKind: "git-diff",
        },
        {
          id: "ref-terminal-last",
          label: "@terminal-last",
          subtitle: "Lampirkan output terminal terbaru",
          badge: "term",
          kind: "at",
          refKind: "terminal-last",
        },
        {
          id: "ref-url",
          label: q.startsWith("http://") || q.startsWith("https://") ? `@url:${q}` : "@url",
          subtitle:
            q.startsWith("http://") || q.startsWith("https://")
              ? "Ambil konten teks dari URL ini"
              : "Ambil halaman web (ketik @https://... atau klik untuk input URL)",
          badge: "web",
          kind: "at",
          refKind: "url",
          target: q.startsWith("http://") || q.startsWith("https://") ? q : undefined,
        },
      ];

      const scoredBuiltins = builtins
        .map((b) => ({
          item: b,
          score:
            q.startsWith("http://") || q.startsWith("https://")
              ? b.refKind === "url"
                ? 2000
                : -1
              : fuzzyMatchScore(q, b.label.slice(1)),
        }))
        .filter((x) => x.score >= 0);

      const cleanFileQuery = q.replace(/^(file:|folder:)/i, "");
      const scoredFiles = flatWorkspaceItems
        .map((entry) => ({
          item: {
            id: `ref-${entry.kind}-${entry.path}`,
            label: `@${entry.path}`,
            subtitle: entry.kind === "folder" ? "Struktur isi folder" : "Isi file proyek",
            badge: entry.kind,
            kind: "at" as const,
            refKind: entry.kind as AtReferenceKind,
            target: entry.path,
          },
          score: fuzzyMatchScore(cleanFileQuery, entry.path),
        }))
        .filter((x) => x.score >= 0);

      return [...scoredBuiltins, ...scoredFiles]
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map((x) => x.item);
    }

    if (slashQuery !== null) {
      const q = slashQuery.trim();
      return unifiedCommands
        .map((c) => {
          const scoreName = fuzzyMatchScore(q, c.name);
          const scoreDesc = q ? fuzzyMatchScore(q, c.description) - 10 : -1;
          const score = Math.max(scoreName, scoreDesc);
          return {
            item: {
              id: `ucmd-${c.source}-${c.name}`,
              label: c.trigger,
              argumentHint: c.argumentHint,
              subtitle: c.description,
              badge: c.source,
              kind:
                c.source === "skill"
                  ? ("skill" as const)
                  : c.source === "agent"
                    ? ("agent" as const)
                    : ("command" as const),
              trigger: c.trigger,
            },
            score,
          };
        })
        .filter((x) => x.score >= 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 14)
        .map((x) => x.item);
    }

    return [];
  }, [atQuery, slashQuery, flatWorkspaceItems, unifiedCommands]);

  useEffect(() => {
    setAcIdx(0);
  }, [atQuery, slashQuery]);

  const selectAutocomplete = async (cand: AcCandidate) => {
    if (cand.kind === "at" && cand.refKind) {
      const stripped = draft.replace(/(?:^|\s)@[^\s]*$/, (m) => (m.startsWith(" ") ? " " : ""));
      setDraft(draftKey, stripped);
      let target = cand.target;
      if (cand.refKind === "url" && !target) {
        const entered = typeof window !== "undefined" ? window.prompt("Masukkan URL (http:// atau https://):") : null;
        if (!entered || !entered.trim()) return;
        target = entered.trim();
      }
      setResolvingRef(true);
      await attachReference(draftKey, cand.refKind, target);
      setResolvingRef(false);
      textareaRef.current?.focus();
      return;
    }
    if (cand.trigger) {
      // Perintah tanpa argumen bisa langsung dijalankan bila Enter, atau diisi ke draft + spasi bila punya hint argumen
      const needsArgs = Boolean(cand.argumentHint);
      if (needsArgs) {
        setDraft(draftKey, `${cand.trigger} `);
        textareaRef.current?.focus();
      } else {
        setDraft(draftKey, cand.trigger);
        void sendMessage(cand.trigger);
      }
    }
  };

  const handleImageFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;
      const att = await fileToImageAttachment(file);
      if (att) addImageAttachment(draftKey, att);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imgFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length > 0) {
      e.preventDefault();
      void handleImageFiles(imgFiles);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      setDragActive(true);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      void handleImageFiles(e.dataTransfer.files);
    }
  };

  const copyErrorDetails = () => {
    if (!actionError) return;
    const payload = JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        sessionId: activeSessionId || null,
        cwd: session?.cwd ?? newSessionOptions.cwd ?? null,
        model: activeModelForVision ?? null,
        error: actionError,
      },
      null,
      2,
    );
    void navigator.clipboard?.writeText(payload);
    setCopiedError(true);
    setTimeout(() => setCopiedError(false), 1800);
  };

  const applyCwd = () => {
    const cwd = cwdDraft.trim();
    if (!cwd) return;
    choose({ cwd });
  };

  const popoverClass =
    "absolute bottom-full left-0 z-30 mb-2 w-[340px] max-w-[92vw] rounded-[14px] border border-line2 bg-surface p-2 shadow-[0_16px_40px_rgba(0,0,0,0.45)]";
  const belowLeftPopoverClass = `absolute left-0 z-30 w-[200px] max-w-[92vw] rounded-[14px] border border-line2 bg-surface p-2 shadow-[0_16px_40px_rgba(0,0,0,0.45)] ${
    belowMenuUp ? "bottom-full mb-2" : "top-full mt-1.5"
  }`;
  const belowRightPopoverClass = `absolute right-0 z-30 w-[280px] max-w-[92vw] rounded-[14px] border border-line2 bg-surface p-2 shadow-[0_16px_40px_rgba(0,0,0,0.45)] ${
    belowMenuUp ? "bottom-full mb-2" : "top-full mt-1.5"
  }`;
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
                {sessionContext.usagePct}% ({formatCompactTokens(sessionContext.estimatedTokens)}/
                {formatCompactTokens(sessionContext.contextBudget)})
              </span>
              <button
                type="button"
                disabled={compacting || isStreaming}
                onClick={() => void compactActiveSession()}
                title="Ringkas konteks sesi lama sekarang"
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
              title="Lihat detail pemakaian kuota & token hari ini"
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
            onClick={copyErrorDetails}
            title="Salin detail error lengkap (JSON)"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-danger/40 px-2 py-0.5 text-[11px] font-medium text-danger hover:bg-danger/10"
          >
            {copiedError ? <Check size={11} strokeWidth={1.6} /> : <Copy size={11} strokeWidth={1.5} />}
            {copiedError ? "Disalin" : "Copy details"}
          </button>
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

      {!isMockMode &&
        Boolean(activeSessionId) &&
        !isStreaming &&
        !discoveryCooldownActive &&
        !dismissedDiscoverySessions[activeSessionId] &&
        !sessionSkillState?.activeSelection?.skillName &&
        sessionSkillState?.activeSelection?.suggestDiscovery &&
        isSpecializedWorkflowQuery(sessionSkillState.activeSelection.taskQuery ?? "") && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-[12px] border border-line2 bg-well px-3 py-1.5 text-[11px]"
          >
            <Sparkles size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
            <span className="min-w-0 flex-1 truncate text-ink2">
              Tidak ada skill lokal yang cocok untuk tugas ini.
            </span>
            <button
              type="button"
              onClick={() => {
                const q = sessionSkillState.activeSelection?.taskQuery || "";
                dismissSkillDiscovery();
                openSettingsRail("skills");
                if (q) void discoverGitHubSkills(q);
              }}
              className="rounded-md border border-primary-border bg-primary-subtle px-2 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary hover:text-on-primary"
            >
              Cari Skill di GitHub
            </button>
            <button
              type="button"
              onClick={dismissSkillDiscovery}
              title="Tutup saran (jangan tampilkan lagi 24 jam)"
              aria-label="Tutup saran cari skill"
              className="grid h-5 w-5 shrink-0 place-items-center rounded text-ink3 transition-colors hover:bg-hov hover:text-ink"
            >
              <X size={12} strokeWidth={1.6} />
            </button>
          </div>
        )}

      {!isMockMode && sessionSkillState?.activeSelection?.skillName && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-[12px] border border-primary-border bg-primary-subtle/50 px-3 py-1.5 text-[11px]"
        >
          <Sparkles size={12} strokeWidth={1.6} className="shrink-0 text-primary" />
          <span className="font-semibold text-ink">
            Using skill:{" "}
            <span className="font-mono text-primary">
              {sessionSkillState.activeSelection.skillName}
            </span>
          </span>
          <span className="min-w-0 flex-1 truncate text-ink2" title={sessionSkillState.activeSelection.reason}>
            {sessionSkillState.activeSelection.reason}
          </span>
          {sessionSkillState.activeSelection.tokensLoaded > 0 && (
            <span className="shrink-0 font-mono text-[10px] text-ink3">
              ~{sessionSkillState.activeSelection.tokensLoaded} tok
            </span>
          )}
          {skillIndex && skillIndex.skills.length > 0 && (
            <select
              aria-label="Ganti skill sesi"
              value={sessionSkillState.activeSelection.skillName}
              onChange={(e) => {
                const val = e.target.value;
                void swapActiveSkill(val === "__none__" ? null : val);
              }}
              className="h-6 max-w-[140px] rounded-md border border-line2 bg-surface px-1.5 font-mono text-[10.5px] text-ink outline-none focus:border-line2"
            >
              {skillIndex.skills.map((sk) => (
                <option key={sk.name} value={sk.name}>
                  Swap: {sk.name}
                </option>
              ))}
              <option value="__none__">Tanpa skill</option>
            </select>
          )}
          <button
            type="button"
            onClick={() => void rejectActiveSkill(sessionSkillState.activeSelection?.skillName ?? undefined)}
            title="Tolak skill ini untuk tugas/sesi ini (dicatat sebagai feedback)"
            className="inline-flex h-6 items-center gap-1 rounded-md border border-line2 bg-surface px-2 text-[10.5px] text-ink2 transition-colors hover:border-danger hover:text-danger"
          >
            <X size={10} strokeWidth={1.7} />
            Tolak
          </button>
        </div>
      )}

      {!isMockMode &&
        !sessionSkillState?.activeSelection?.skillName &&
        sessionSkillState &&
        sessionSkillState.rejectedSkills.length > 0 && (
          <div className="flex items-center gap-2 rounded-[10px] border border-line bg-side px-3 py-1 text-[10.5px] text-ink3">
            <span>
              Skill ditolak pada sesi ini:{" "}
              <span className="font-mono text-ink2">
                {sessionSkillState.rejectedSkills.join(", ")}
              </span>
            </span>
            <button
              type="button"
              onClick={() => void clearSkillOverrides()}
              className="ml-auto text-primary hover:underline"
            >
              Reset override
            </button>
          </div>
        )}

      {commandFeedback && (
        <div
          role={commandFeedback.kind === "unknown" ? "alert" : "status"}
          className={`rounded-[12px] border px-3 py-2 text-[12px] ${
            commandFeedback.kind === "unknown"
              ? "border-warning/60 bg-warning-bg text-warning"
              : "border-line2 bg-surface text-ink"
          }`}
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{commandFeedback.title}</div>
              {commandFeedback.body && (
                <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-ink2">
                  {commandFeedback.body}
                </pre>
              )}
              {commandFeedback.suggestions && commandFeedback.suggestions.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-ink3">Coba:</span>
                  {commandFeedback.suggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => {
                        clearCommandFeedback();
                        setDraft(draftKey, `${sug} `);
                        textareaRef.current?.focus();
                      }}
                      className="rounded-md border border-line2 bg-elev px-2 py-0.5 font-mono text-[11px] text-ink hover:border-primary-border hover:text-primary"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={clearCommandFeedback}
              aria-label="Tutup info perintah"
              className="text-ink3 hover:text-ink"
            >
              <X size={13} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {visionWarning && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[12px] border border-warning/50 bg-warning-bg px-3 py-1.5 text-[11px] text-warning"
        >
          <AlertTriangle size={13} strokeWidth={1.6} className="shrink-0" />
          <span className="flex-1">
            Model aktif (<span className="font-mono">{activeModelForVision}</span>) kemungkinan tidak mendukung gambar (vision). Pilih model vision seperti Claude, GPT-4o, atau Gemini sebelum mengirim screenshot.
          </span>
        </div>
      )}

      <div className="relative w-full">
        {openMenu && (
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onMouseDown={() => setOpenMenu(null)}
          />
        )}

        <div
          onDragOver={handleDragOver}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`composer-shell relative w-full rounded-[18px] bg-surface px-4 pb-2.5 pt-3 ${
            dragActive ? "!border-line2" : ""
          }`}
        >
        {/* Autocomplete popover untuk @ References dan / Slash Commands & Skills */}
        {acCandidates.length > 0 && (
          <div
            role="listbox"
            aria-label={atQuery !== null ? "Referensi @" : "Slash commands dan skills"}
            className="absolute bottom-full left-0 right-0 z-30 mb-2 max-h-[260px] overflow-y-auto rounded-[14px] border border-line2 bg-surface p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
          >
            <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink3">
              <span>{atQuery !== null ? "Referensi @ (Tab / Enter)" : "Commands & Skills (Tab / Enter)"}</span>
              <span>{acCandidates.length} cocok</span>
            </div>
            {acCandidates.map((cand, idx) => (
              <button
                key={cand.id}
                type="button"
                role="option"
                aria-selected={idx === acIdx}
                onMouseEnter={() => setAcIdx(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  void selectAutocomplete(cand);
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                  idx === acIdx ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
                }`}
              >
                <span className="shrink-0 text-ink3">
                  {cand.refKind === "git-diff" ? (
                    <GitBranch size={13} strokeWidth={1.5} />
                  ) : cand.refKind === "terminal-last" ? (
                    <Terminal size={13} strokeWidth={1.5} />
                  ) : cand.refKind === "url" ? (
                    <Globe size={13} strokeWidth={1.5} />
                  ) : cand.refKind === "folder" ? (
                    <Folder size={13} strokeWidth={1.5} />
                  ) : cand.kind === "skill" ? (
                    <Sparkles size={13} strokeWidth={1.5} className="text-primary" />
                  ) : (
                    <FileCode2 size={13} strokeWidth={1.5} />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5">
                    <span className="truncate font-mono text-[11.5px] font-medium text-ink">
                      {cand.label}
                    </span>
                    {cand.argumentHint && (
                      <span className="truncate font-mono text-[10.5px] text-ink3">
                        {cand.argumentHint}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[11px] text-ink3">{cand.subtitle}</span>
                </span>
                <span className="shrink-0 rounded border border-line bg-well px-1.5 py-0.5 font-mono text-[10px] text-ink3">
                  {cand.badge}
                </span>
              </button>
            ))}
          </div>
        )}

        {(attachments.length > 0 || resolvedRefs.length > 0 || images.length > 0 || resolvingRef) && (
          <div className="mb-2 space-y-1.5">
            {(attachments.length > 0 || resolvedRefs.length > 0 || resolvingRef) && (
              <div className="flex flex-wrap items-center gap-1.5">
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
                {resolvedRefs.map((ref, i) => (
                  <span
                    key={`${ref.label}-${i}`}
                    title={ref.warning ?? `Batas jelas ${ref.boundaryStart} · ${Math.max(1, Math.round(ref.sizeBytes / 1024))} KB`}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] ${
                      ref.truncated
                        ? "border-warning/60 bg-warning-bg text-warning"
                        : "border-primary-border bg-primary-subtle text-primary"
                    }`}
                  >
                    <AtSign size={11} strokeWidth={1.6} />
                    <span>{ref.label}</span>
                    <span className="text-[10px] opacity-80">
                      {Math.max(1, Math.round(ref.sizeBytes / 1024))}KB
                      {ref.truncated ? " · dipotong" : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeResolvedReference(draftKey, i)}
                      aria-label={`Hapus referensi ${ref.label}`}
                      className="opacity-80 transition-colors hover:text-danger"
                    >
                      <X size={11} strokeWidth={1.5} />
                    </button>
                  </span>
                ))}
                {resolvingRef && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-elev px-2 py-1 text-[11px] text-ink3">
                    Memuat referensi…
                  </span>
                )}
              </div>
            )}

            {images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {images.map((img, i) => (
                  <div
                    key={img.id ?? `${img.name}-${i}`}
                    className="group relative flex items-center gap-2 rounded-lg border border-line2 bg-elev p-1.5 pr-7"
                  >
                    <img
                      src={`data:${img.mediaType};base64,${img.dataBase64}`}
                      alt={img.name}
                      className="h-10 w-10 rounded object-cover"
                    />
                    <div className="max-w-[130px]">
                      <div className="truncate font-mono text-[10.5px] text-ink">{img.name}</div>
                      <div className="font-mono text-[10px] text-ink3">
                        {Math.max(1, Math.round(img.sizeBytes / 1024))} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeImageAttachment(draftKey, i)}
                      aria-label={`Hapus gambar ${img.name}`}
                      className="absolute right-1.5 top-1.5 rounded p-0.5 text-ink3 hover:bg-hov hover:text-danger"
                    >
                      <X size={11} strokeWidth={1.6} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <textarea
          id="composer-textarea"
          ref={textareaRef}
          value={draft}
          rows={1}
          onPaste={handlePaste}
          onChange={(e) => setDraft(draftKey, e.target.value)}
          onKeyDown={(e) => {
            if (acCandidates.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAcIdx((i) => (i + 1) % acCandidates.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setAcIdx((i) => (i - 1 + acCandidates.length) % acCandidates.length);
                return;
              }
              if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                e.preventDefault();
                const chosenCand = acCandidates[acIdx];
                if (chosenCand) void selectAutocomplete(chosenCand);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setDraft(draftKey, draft.replace(/(?:^|\s)@[^\s]*$|^\/[^\s]*$/, ""));
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={t.composer.placeholder}
          aria-label="Message Colony"
          className="max-h-[200px] min-h-[44px] w-full resize-none border-0 bg-transparent text-[15px] leading-[24px] text-ink outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none placeholder:text-ink3"
        />

        {/* Inside container: ONLY +, Folder, Model (left) + Send/Stop (right) */}
        <div className="relative mt-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="relative z-20 flex flex-wrap items-center gap-1">
            {/* + Attach (file, image, @ reference) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("attach")}
                aria-expanded={openMenu === "attach"}
                title={t.composer.attach}
                aria-label={t.composer.attach}
                className="grid h-7 w-7 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
              >
                <Plus size={15} strokeWidth={1.5} />
              </button>
              {openMenu === "attach" && (
                <div
                  className={popoverClass}
                  role="menu"
                  aria-label={t.composer.attach}
                  style={{ width: 220 }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      void attachFilesDialog();
                    }}
                    className={optionClass}
                  >
                    <Paperclip size={13} strokeWidth={1.5} className="text-ink3" />
                    <span>Attach file…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      imageInputRef.current?.click();
                    }}
                    className={optionClass}
                  >
                    <ImagePlus size={13} strokeWidth={1.5} className="text-ink3" />
                    <span>Attach image / screenshot…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      setDraft(draftKey, `${draft}${draft && !draft.endsWith(" ") ? " " : ""}@`);
                      textareaRef.current?.focus();
                    }}
                    className={optionClass}
                  >
                    <FileCode2 size={13} strokeWidth={1.5} className="text-ink3" />
                    <span>Insert @ reference</span>
                  </button>
                </div>
              )}
            </div>

            {/* Project / cwd */}
            <div className="relative">
              <Pill
                icon={<Folder size={13} strokeWidth={1.5} />}
                label={projectPillLabel}
                title={`Workspace: ${session?.cwd ?? newSessionOptions.cwd}`}
                tone="neutral"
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
                      className="h-8 min-w-0 flex-1 rounded-lg border border-line2 bg-well px-2.5 font-mono text-[11px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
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
                title={`${t.composer.model}${sourceTitle}`}
                tone="neutral"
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
                    className="h-9 w-full rounded-lg border border-line2 bg-well px-3 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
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

            {/* End of inside-container controls (+, folder, model) */}
          </div>

          <div className="relative z-20 flex items-center gap-1.5">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void handleImageFiles(e.target.files);
                e.target.value = "";
              }}
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                title={t.composer.stop}
                aria-label="Stop"
                className="grid h-9 w-9 place-items-center rounded-xl border border-danger bg-danger-bg text-danger transition-colors hover:brightness-110"
              >
                <Square size={14} strokeWidth={1.5} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!draft.trim() && images.length === 0 && resolvedRefs.length === 0}
                title={t.composer.send}
                aria-label="Send"
                className="grid h-9 w-9 place-items-center rounded-xl bg-primary-strong text-on-primary transition-colors hover:bg-primary-hover disabled:bg-elev disabled:text-disabled"
              >
                <ArrowUp size={16} strokeWidth={1.6} />
              </button>
            )}
          </div>
        </div>
        </div>

        {/* Below container: Effort (+ active worktree badge) on left, Permission (Ask) on right */}
        <div ref={belowRowRef} className="relative z-20 mt-1.5 flex items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-1">
            {/* Effort */}
            <div className="relative">
              <Pill
                icon={<Gauge size={13} strokeWidth={1.5} />}
                label={effortLabel}
                title={`${t.composer.effort}${sourceTitle}`}
                tone="neutral"
                expanded={openMenu === "effort"}
                onClick={() => toggleMenu("effort")}
              />
              {openMenu === "effort" && (
                <div className={belowLeftPopoverClass} role="dialog" aria-label="Pilih effort reasoning">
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

            {/* Subtle badge shown ONLY when user toggled /worktree on */}
            {worktree && (
              <button
                type="button"
                onClick={() => setNewSessionOptions({ worktree: false })}
                title="Worktree mode enabled via /worktree — click to disable"
                className="inline-flex h-6 items-center gap-1 rounded-md border border-line bg-elev px-2 font-mono text-[11px] text-ink2 transition-colors hover:text-ink"
              >
                <GitBranch size={11} strokeWidth={1.5} />
                <span>worktree</span>
                <X size={10} strokeWidth={1.6} />
              </button>
            )}
          </div>

          {/* Permission / Mode (Ask / Plan / Auto-accept / Swarm / Bypass) — right aligned */}
          <div className="relative shrink-0">
            <Pill
              icon={
                composerSwarmMode ? (
                  <Layers size={13} strokeWidth={1.5} />
                ) : (
                  <Shield size={13} strokeWidth={1.5} />
                )
              }
              label={permissionLabel}
              title={`${t.composer.mode}${sourceTitle}`}
              tone={activeModeDef.tone}
              expanded={openMenu === "permission"}
              onClick={() => toggleMenu("permission")}
            />
            {openMenu === "permission" && (
              <div className={belowRightPopoverClass} role="dialog" aria-label={t.composer.mode}>
                <div role="listbox" aria-label={t.composer.mode} className="space-y-0.5">
                  {PERMISSION_OPTIONS.map((o) => {
                    const selected = effectivePermissionValue === o.value;
                    const desc =
                      o.value === "manual"
                        ? t.composer.modeAskDesc
                        : o.value === "plan"
                          ? t.composer.modePlanDesc
                          : o.value === "acceptEdits"
                            ? t.composer.modeAcceptEditsDesc
                            : o.value === "swarm"
                              ? t.composer.modeSwarmDesc
                              : t.composer.modeBypassDesc;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          if (o.value === "swarm") {
                            setComposerSwarmMode(true);
                            setOpenMenu(null);
                            setSwarmBoardOpen(true);
                            return;
                          }
                          if (o.value === "bypassPermissions") {
                            setOpenMenu(null);
                            setBypassModalOpen(true);
                            return;
                          }
                          setComposerSwarmMode(false);
                          choose({ permissionMode: o.value });
                          if (session?.sessionId && typeof client.setSessionPermissionMode === "function") {
                            void client.setSessionPermissionMode(session.sessionId, o.value);
                          }
                        }}
                        className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-hov ${
                          selected ? "bg-hov" : ""
                        }`}
                      >
                        <span
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            o.tone === "danger"
                              ? "bg-danger"
                              : o.tone === "warning"
                                ? "bg-warning"
                                : o.tone === "accent"
                                  ? "bg-primary"
                                  : "bg-ink3/50"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[13px] font-medium ${
                              o.tone === "danger"
                                ? "text-danger"
                                : o.tone === "warning"
                                  ? "text-warning"
                                  : "text-ink"
                            }`}
                          >
                            {o.label}
                          </div>
                          <div className="text-[11px] leading-snug text-ink3">{desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dialog konfirmasi Bypass mode */}
      {bypassModalOpen && (
        <div
          className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.composer.bypassConfirmTitle}
        >
          <div className="w-full max-w-[420px] rounded-xl border border-danger/40 bg-surface p-5 shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={18} strokeWidth={1.6} className="mt-0.5 shrink-0 text-danger" />
              <div>
                <h3 className="text-[15px] font-semibold text-ink">{t.composer.bypassConfirmTitle}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink2">
                  {t.composer.bypassConfirmBody}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBypassModalOpen(false)}
                className="h-8 rounded-lg border border-line bg-elev px-3 text-[13px] text-ink2 hover:text-ink"
              >
                {t.composer.bypassConfirmCancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBypassModalOpen(false);
                  setComposerSwarmMode(false);
                  choose({ permissionMode: "bypassPermissions" });
                  if (session?.sessionId && typeof client.setSessionPermissionMode === "function") {
                    void client.setSessionPermissionMode(session.sessionId, "bypassPermissions");
                  }
                }}
                className="h-8 rounded-lg bg-danger px-3 text-[13px] font-semibold text-white hover:brightness-110"
              >
                {t.composer.bypassConfirmAccept}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  function submit() {
    if (!draft.trim() && images.length === 0 && resolvedRefs.length === 0) return;
    void sendMessage(draft);
  }
}
