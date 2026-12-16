import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  FileDiff,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  Globe,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Minus,
  MoreVertical,
  Paperclip,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { client, useStore, type InspectorTab } from "../store/useStore";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import { isNoProjectCwd, type FileTreeNode, type GitChangedFile } from "../lib/transport/types";
import { LivePreviewTab } from "./LivePreviewTab";
import { PanelRightIcon } from "./PanelToggleIcons";
import { formatCompactTokens } from "./ContextRing";
import { SideChatTab } from "./SideChatTab";
import { TransparentLogsTab } from "./TransparentLogsTab";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function useActiveCwd(): string {
  return useStore((s) => {
    // Welcome / tanpa sesi aktif: tidak ada proyek — jangan fallback ke
    // workspaces[0] supaya panel kanan tidak memuat data proyek lain.
    if (!s.activeSessionId) return "";
    const active = s.sessions.find((x) => x.sessionId === s.activeSessionId);
    const cwd = active?.cwd?.trim() ?? "";
    if (!cwd) return "";
    // Sesi "No Project" juga dianggap tanpa proyek: jangan baca git/file
    // dari root folder atau proyek lain.
    return isNoProjectCwd(cwd, s.allowedRoots) ? "" : cwd;
  });
}

function folderLabel(cwd: string): string {
  if (!cwd) return "no folder";
  const parts = cwd.replace(/\/+$/, "").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

/* ------------------------------------------------------------------ */
/* Unified Diff Parser                                                 */
/* ------------------------------------------------------------------ */

interface ParsedDiffLine {
  type: "hunk" | "add" | "del" | "ctx";
  oldNo?: number;
  newNo?: number;
  hunkIndex?: number;
  text: string;
}

function parseUnifiedDiff(diffText: string): ParsedDiffLine[] {
  if (!diffText.trim()) return [];
  const rawLines = diffText.replace(/\r\n/g, "\n").split("\n");
  const parsed: ParsedDiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  let seenHunk = false;
  let hunkCounter = 0;

  for (const line of rawLines) {
    if (
      line.startsWith("diff --git ") ||
      line.startsWith("index ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("new file mode") ||
      line.startsWith("deleted file mode") ||
      line.startsWith("old mode") ||
      line.startsWith("new mode") ||
      line.startsWith("similarity index") ||
      line.startsWith("rename from") ||
      line.startsWith("rename to")
    ) {
      continue;
    }
    if (line.startsWith("@@ ")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
      if (m) {
        oldLine = Number.parseInt(m[1], 10);
        newLine = Number.parseInt(m[2], 10);
      }
      seenHunk = true;
      parsed.push({ type: "hunk", hunkIndex: hunkCounter, text: line });
      hunkCounter += 1;
      continue;
    }
    if (!seenHunk) {
      // Fallback for plain/untracked diffs without @@ header
      if (line.startsWith("+")) {
        newLine += 1;
        parsed.push({ type: "add", newNo: newLine, text: line.slice(1) });
      } else if (line.startsWith("-")) {
        oldLine += 1;
        parsed.push({ type: "del", oldNo: oldLine, text: line.slice(1) });
      }
      continue;
    }
    if (line.startsWith("+")) {
      parsed.push({ type: "add", newNo: newLine, text: line.slice(1) });
      newLine += 1;
    } else if (line.startsWith("-")) {
      parsed.push({ type: "del", oldNo: oldLine, text: line.slice(1) });
      oldLine += 1;
    } else if (line.startsWith("\\ No newline")) {
      parsed.push({ type: "hunk", text: line });
    } else {
      parsed.push({
        type: "ctx",
        oldNo: oldLine,
        newNo: newLine,
        text: line.startsWith(" ") ? line.slice(1) : line,
      });
      oldLine += 1;
      newLine += 1;
    }
  }
  return parsed;
}

function statusBadgeColor(status: GitChangedFile["status"]): string {
  if (status === "A" || status === "?") return "text-add-text";
  if (status === "D") return "text-del-text";
  return "text-warning";
}

/* ------------------------------------------------------------------ */
/* Tab Diff (Real Git)                                                 */
/* ------------------------------------------------------------------ */

function DiffTab({ mode }: { mode: "unified" | "split" }) {
  const activeCwd = useActiveCwd();
  const gitStatus = useStore((s) => s.gitStatus);
  const gitDiffs = useStore((s) => s.gitDiffs);
  const gitLoading = useStore((s) => s.gitLoading);
  const refreshGitStatus = useStore((s) => s.refreshGitStatus);
  const loadGitDiff = useStore((s) => s.loadGitDiff);
  const stageGitFile = useStore((s) => s.stageGitFile);
  const unstageGitFile = useStore((s) => s.unstageGitFile);
  const revertGitFile = useStore((s) => s.revertGitFile);
  const applyGitHunk = useStore((s) => s.applyGitHunk);
  const initGitRepo = useStore((s) => s.initGitRepo);
  const sendMessage = useStore((s) => s.sendMessage);

  const [selectedPath, setSelectedPath] = useState<string>("");
  const [commentLine, setCommentLine] = useState<number | null>(null);
  const [commentText, setCommentText] = useState("");
  const [confirmRevert, setConfirmRevert] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [hunkBusy, setHunkBusy] = useState<number | null>(null);

  const files = gitStatus?.files ?? [];

  // Refresh git status when workspace changes
  useEffect(() => {
    if (!activeCwd) return;
    void refreshGitStatus(activeCwd);
  }, [activeCwd, refreshGitStatus]);

  // Keep selectedPath pointing to a valid changed file
  useEffect(() => {
    if (files.length === 0) {
      if (selectedPath !== "") setSelectedPath("");
      return;
    }
    if (!selectedPath || !files.some((f) => f.path === selectedPath)) {
      setSelectedPath(files[0].path);
      setCommentLine(null);
      setConfirmRevert(null);
    }
  }, [files, selectedPath]);

  // Load diff for active selected file
  useEffect(() => {
    if (!activeCwd || !selectedPath) return;
    void loadGitDiff(selectedPath, activeCwd);
  }, [activeCwd, selectedPath, loadGitDiff]);

  const selectedFile = files.find((f) => f.path === selectedPath);
  const diffEntry = activeCwd && selectedPath ? gitDiffs[`${activeCwd}::${selectedPath}`] : undefined;
  const parsedLines = useMemo(
    () => (diffEntry?.diff ? parseUnifiedDiff(diffEntry.diff) : []),
    [diffEntry?.diff],
  );

  const handleRefresh = async () => {
    if (!activeCwd) return;
    await refreshGitStatus(activeCwd);
    if (selectedPath) {
      await loadGitDiff(selectedPath, activeCwd);
    }
  };

  const handleCopyPath = () => {
    if (!selectedPath) return;
    void navigator.clipboard?.writeText(selectedPath).catch(() => undefined);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 1200);
  };

  const sendComment = (newNo: number) => {
    const text = commentText.trim();
    if (!text || !selectedPath) return;
    void sendMessage(`Review ${selectedPath}:${newNo} — ${text}`);
    setCommentText("");
    setCommentLine(null);
  };

  const commentBox = (newNo: number) => (
    <div className="mx-3 my-2 rounded-lg border border-line2 bg-surface p-2.5">
      <label className="font-mono text-[11px] text-ink3" htmlFor={`diff-comment-${newNo}`}>
        Comment on {selectedPath}:{newNo}
      </label>
      <textarea
        id={`diff-comment-${newNo}`}
        autoFocus
        value={commentText}
        onChange={(e) => setCommentText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            sendComment(newNo);
          }
        }}
        placeholder="Tulis komentar review untuk Claude…"
        className="mt-1.5 min-h-[52px] w-full resize-y rounded-md border border-line bg-well px-2 py-1.5 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setCommentLine(null);
            setCommentText("");
          }}
          className="rounded-md px-2.5 py-1.5 text-[12px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!commentText.trim()}
          onClick={() => sendComment(newNo)}
          className="rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
        >
          Send to Chat
        </button>
      </div>
    </div>
  );

  if (!activeCwd) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[12px] text-ink3">
        <FolderGit2 size={24} strokeWidth={1.4} className="mb-2 text-ink3" />
        <p>Pilih folder proyek terlebih dahulu untuk melihat perubahan Git.</p>
      </div>
    );
  }

  if (gitStatus && !gitStatus.isGit) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <FolderGit2 size={26} strokeWidth={1.4} className="text-ink3" />
        <div>
          <p className="text-[13px] font-medium text-ink">Bukan repositori Git</p>
          <p className="mt-1 font-mono text-[11px] text-ink3">{activeCwd}</p>
        </div>
        <button
          type="button"
          onClick={() => void initGitRepo()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
        >
          <FolderGit2 size={13} strokeWidth={1.5} />
          Initialize Git Repo
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Daftar file berubah */}
      <div className="max-h-[200px] shrink-0 overflow-y-auto border-b border-line px-2 py-2">
        <div className="flex items-center gap-1 px-1 pb-1">
          <span className="flex-1 text-[10px] font-medium text-ink3">
            Changed files ({files.length})
          </span>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="Refresh git status"
            aria-label="Refresh git status"
            className="grid h-6 w-6 place-items-center rounded text-ink3 transition-colors hover:bg-hov hover:text-ink"
          >
            <RefreshCw size={11} strokeWidth={1.5} className={gitLoading ? "animate-spin" : undefined} />
          </button>
          {files.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void stageGitFile()}
                title="Stage semua file"
                className="rounded px-1.5 py-0.5 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
              >
                Stage All
              </button>
              <button
                type="button"
                onClick={() => void unstageGitFile()}
                title="Unstage semua file"
                className="rounded px-1.5 py-0.5 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
              >
                Unstage
              </button>
            </>
          )}
        </div>

        {files.length === 0 ? (
          <div className="px-2 py-4 text-center text-[12px] text-ink3">
            {gitLoading ? "Memeriksa status Git…" : "Working tree bersih — belum ada perubahan."}
          </div>
        ) : (
          <div className="space-y-0.5">
            {files.map((f) => {
              const active = f.path === selectedPath;
              return (
                <div
                  key={`${f.path}:${f.staged ? "s" : "u"}`}
                  className={`group flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[12px] transition-colors ${
                    active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPath(f.path);
                      setCommentLine(null);
                      setConfirmRevert(null);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className={`w-4 shrink-0 text-center font-sans text-[11px] font-semibold ${statusBadgeColor(f.status)}`}>
                      {f.status}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{f.path}</span>
                    {f.staged && (
                      <span className="shrink-0 rounded bg-success-bg px-1 py-px font-sans text-[9px] font-semibold text-success">
                        staged
                      </span>
                    )}
                    {(f.additions > 0 || f.deletions > 0) && (
                      <span className="shrink-0 text-[11px]">
                        <span className="text-add-text">+{f.additions}</span>{" "}
                        <span className="text-del-text">−{f.deletions}</span>
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    title={f.staged ? "Unstage file" : "Stage file"}
                    aria-label={f.staged ? `Unstage ${f.path}` : `Stage ${f.path}`}
                    onClick={() => void (f.staged ? unstageGitFile(f.path) : stageGitFile(f.path))}
                    className="hidden h-5 w-5 shrink-0 place-items-center rounded text-ink3 hover:bg-surface hover:text-ink group-hover:grid"
                  >
                    {f.staged ? <Minus size={11} strokeWidth={1.7} /> : <Plus size={11} strokeWidth={1.7} />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sub-bar aksi file */}
      {selectedFile && (
        <div className="flex h-[34px] shrink-0 items-center gap-1.5 border-b border-line px-3">
          <FileText size={13} strokeWidth={1.5} className="shrink-0 text-ink3" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">{selectedFile.path}</span>
          <button
            type="button"
            title="Copy path"
            onClick={handleCopyPath}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink2"
          >
            {copiedPath ? <Check size={11} strokeWidth={2} className="text-success" /> : <Copy size={11} strokeWidth={1.5} />}
            {copiedPath ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={() =>
              void (selectedFile.staged ? unstageGitFile(selectedFile.path) : stageGitFile(selectedFile.path))
            }
            className="rounded-md px-1.5 py-1 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
          >
            {selectedFile.staged ? "Unstage" : "Stage"}
          </button>
          {confirmRevert === selectedFile.path ? (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={async () => {
                  const p = selectedFile.path;
                  setConfirmRevert(null);
                  await revertGitFile(p);
                }}
                className="rounded bg-danger px-1.5 py-0.5 text-[10px] font-semibold text-on-primary"
              >
                Yakin?
              </button>
              <button
                type="button"
                onClick={() => setConfirmRevert(null)}
                className="rounded px-1 py-0.5 text-[10px] text-ink3 hover:text-ink"
              >
                Batal
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRevert(selectedFile.path)}
              title="Revert perubahan file ini"
              className="rounded-md px-1.5 py-1 text-[11px] text-ink3 transition-colors hover:bg-danger-bg hover:text-danger"
            >
              Revert
            </button>
          )}
        </div>
      )}

      {/* Viewport diff */}
      <div className="min-h-0 flex-1 overflow-auto bg-well py-1">
        {!selectedFile ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-[12px] text-ink3">
            {files.length === 0
              ? "Saat Claude atau kamu mengedit file, diff real-time akan muncul di sini."
              : "Pilih file di atas untuk melihat diff."}
          </div>
        ) : diffEntry?.isBinary ? (
          <div className="p-4 text-[12px] text-ink3">File biner — pratinjau teks diff tidak tersedia.</div>
        ) : parsedLines.length === 0 ? (
          <div className="p-4 text-[12px] text-ink3">
            {diffEntry === undefined ? "Memuat diff…" : "Tidak ada perbedaan teks untuk ditampilkan."}
          </div>
        ) : mode === "unified" ? (
          <div>
            {parsedLines.map((line, idx) => {
              if (line.type === "hunk") {
                const hIdx = line.hunkIndex;
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-2 border-y border-line bg-elev/60 px-3 py-1 font-mono text-[11px] text-info"
                  >
                    <span className="min-w-0 flex-1 truncate">{line.text}</span>
                    {hIdx !== undefined && selectedFile && resolveBackendMode() !== "mock" && (
                      <span className="inline-flex shrink-0 items-center gap-1 font-sans">
                        <button
                          type="button"
                          disabled={hunkBusy !== null}
                          onClick={async () => {
                            setHunkBusy(hIdx);
                            await applyGitHunk(selectedFile.path, hIdx, "accept");
                            setHunkBusy(null);
                          }}
                          title="Accept / stage hunk ini saja"
                          className="inline-flex items-center gap-0.5 rounded border border-success/40 bg-success-bg px-1.5 py-0.5 text-[10px] font-medium text-success hover:brightness-110 disabled:opacity-50"
                        >
                          <Check size={10} strokeWidth={2} />
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={hunkBusy !== null}
                          onClick={async () => {
                            setHunkBusy(hIdx);
                            await applyGitHunk(selectedFile.path, hIdx, "reject");
                            setHunkBusy(null);
                          }}
                          title="Reject / batalkan hunk ini saja"
                          className="inline-flex items-center gap-0.5 rounded border border-danger/40 bg-danger-bg px-1.5 py-0.5 text-[10px] font-medium text-danger hover:brightness-110 disabled:opacity-50"
                        >
                          <RotateCcw size={10} strokeWidth={1.8} />
                          Reject
                        </button>
                      </span>
                    )}
                  </div>
                );
              }
              const bg =
                line.type === "add"
                  ? "bg-add-bg text-add-text"
                  : line.type === "del"
                    ? "bg-del-bg text-del-text"
                    : "text-ink2";
              return (
                <div key={idx}>
                  <div className={`group relative flex font-mono text-[12px] leading-[1.55] ${bg}`}>
                    <span className="w-10 shrink-0 select-none pr-2 text-right text-ink3">{line.oldNo ?? ""}</span>
                    <span className="w-10 shrink-0 select-none pr-2 text-right text-ink3">{line.newNo ?? ""}</span>
                    <span className="w-4 shrink-0 select-none text-center">
                      {line.type === "add" ? "+" : line.type === "del" ? "−" : ""}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-pre pr-9">{line.text}</span>
                    {line.newNo !== undefined && (
                      <button
                        type="button"
                        title={`Komentar di baris ${line.newNo}`}
                        aria-label={`Add comment on line ${line.newNo}`}
                        onClick={() => {
                          setCommentLine(line.newNo ?? null);
                          setCommentText("");
                        }}
                        className="absolute right-1 top-1/2 hidden h-5 w-5 -translate-y-1/2 place-items-center rounded border border-line2 bg-elev text-ink2 transition-colors hover:text-primary group-hover:grid"
                      >
                        <Plus size={12} strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                  {commentLine !== null && line.newNo === commentLine && commentBox(line.newNo)}
                </div>
              );
            })}
          </div>
        ) : (
          <SplitDiff
            lines={parsedLines}
            canHunkAction={Boolean(selectedFile) && resolveBackendMode() !== "mock"}
            hunkBusy={hunkBusy}
            onHunkAction={async (hIdx, action) => {
              if (!selectedFile) return;
              setHunkBusy(hIdx);
              await applyGitHunk(selectedFile.path, hIdx, action);
              setHunkBusy(null);
            }}
            onComment={(newNo) => {
              setCommentLine(newNo);
              setCommentText("");
            }}
          />
        )}
        {mode === "split" && commentLine !== null && <div className="pb-2">{commentBox(commentLine)}</div>}
      </div>
    </div>
  );
}

function SplitDiff({
  lines,
  canHunkAction,
  hunkBusy,
  onHunkAction,
  onComment,
}: {
  lines: ParsedDiffLine[];
  canHunkAction: boolean;
  hunkBusy: number | null;
  onHunkAction: (hunkIndex: number, action: "accept" | "reject") => Promise<void>;
  onComment: (newNo: number) => void;
}) {
  // Kelompokkan per hunk agar setiap hunk memiliki tombol Accept/Reject di mode side-by-side
  const sections: Array<{ header?: ParsedDiffLine; body: ParsedDiffLine[] }> = [];
  let current: { header?: ParsedDiffLine; body: ParsedDiffLine[] } = { body: [] };
  for (const line of lines) {
    if (line.type === "hunk" && line.hunkIndex !== undefined) {
      if (current.header || current.body.length > 0) sections.push(current);
      current = { header: line, body: [] };
    } else if (line.type !== "hunk") {
      current.body.push(line);
    }
  }
  if (current.header || current.body.length > 0) sections.push(current);

  return (
    <div>
      {sections.map((sec, secIdx) => {
        const left = sec.body.filter((l) => l.type !== "add");
        const right = sec.body.filter((l) => l.type !== "del");
        const rows = Math.max(left.length, right.length);
        const hIdx = sec.header?.hunkIndex;
        return (
          <div key={secIdx}>
            {sec.header && (
              <div className="flex items-center gap-2 border-y border-line bg-elev/60 px-3 py-1 font-mono text-[11px] text-info">
                <span className="min-w-0 flex-1 truncate">{sec.header.text}</span>
                {canHunkAction && hIdx !== undefined && (
                  <span className="inline-flex shrink-0 items-center gap-1 font-sans">
                    <button
                      type="button"
                      disabled={hunkBusy !== null}
                      onClick={() => void onHunkAction(hIdx, "accept")}
                      className="inline-flex items-center gap-0.5 rounded border border-success/40 bg-success-bg px-1.5 py-0.5 text-[10px] font-medium text-success hover:brightness-110 disabled:opacity-50"
                    >
                      <Check size={10} strokeWidth={2} />
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={hunkBusy !== null}
                      onClick={() => void onHunkAction(hIdx, "reject")}
                      className="inline-flex items-center gap-0.5 rounded border border-danger/40 bg-danger-bg px-1.5 py-0.5 text-[10px] font-medium text-danger hover:brightness-110 disabled:opacity-50"
                    >
                      <RotateCcw size={10} strokeWidth={1.8} />
                      Reject
                    </button>
                  </span>
                )}
              </div>
            )}
            <div className="grid grid-cols-2">
              {[left, right].map((col, side) => (
                <div key={side} className={side === 0 ? "border-r border-line" : undefined}>
                  {Array.from({ length: rows }).map((_, i) => {
                    const line = col[i];
                    if (!line) return <div key={i} className="h-[19px]" />;
                    const bg =
                      line.type === "add"
                        ? "bg-add-bg text-add-text"
                        : line.type === "del"
                          ? "bg-del-bg text-del-text"
                          : "text-ink2";
                    const no = side === 0 ? line.oldNo : line.newNo;
                    return (
                      <div key={i} className={`group relative flex font-mono text-[12px] leading-[1.55] ${bg}`}>
                        <span className="w-9 shrink-0 select-none pr-2 text-right text-ink3">{no ?? ""}</span>
                        <span className="min-w-0 flex-1 whitespace-pre pr-7">{line.text}</span>
                        {side === 1 && line.newNo !== undefined && (
                          <button
                            type="button"
                            title={`Komentar di baris ${line.newNo}`}
                            aria-label={`Add comment on line ${line.newNo}`}
                            onClick={() => onComment(line.newNo ?? 0)}
                            className="absolute right-1 top-1/2 hidden h-5 w-5 -translate-y-1/2 place-items-center rounded border border-line2 bg-elev text-ink2 transition-colors hover:text-primary group-hover:grid"
                          >
                            <Plus size={12} strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab Files (Real Workspace Explorer)                                 */
/* ------------------------------------------------------------------ */

function flattenFileNodes(nodes: FileTreeNode[]): FileTreeNode[] {
  const out: FileTreeNode[] = [];
  for (const n of nodes) {
    if (n.kind === "file") out.push(n);
    if (n.children) out.push(...flattenFileNodes(n.children));
  }
  return out;
}

function FilesTab() {
  const activeCwd = useActiveCwd();
  const activeSessionId = useStore((s) => s.activeSessionId);
  const fileTree = useStore((s) => s.fileTree);
  const selectedFile = useStore((s) => s.selectedFile);
  const filesLoading = useStore((s) => s.filesLoading);
  const showHiddenFiles = useStore((s) => s.showHiddenFiles);
  const refreshFileTree = useStore((s) => s.refreshFileTree);
  const openWorkspaceFile = useStore((s) => s.openWorkspaceFile);
  const addAttachment = useStore((s) => s.addAttachment);

  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [copiedPath, setCopiedPath] = useState(false);

  const draftKey = activeSessionId || "__welcome__";

  useEffect(() => {
    if (!activeCwd) return;
    if (fileTree?.cwd !== activeCwd) {
      void refreshFileTree(activeCwd);
    }
  }, [activeCwd, fileTree?.cwd, refreshFileTree]);

  const entries = fileTree?.entries ?? [];
  const q = filter.trim().toLowerCase();
  const flatMatches = useMemo(
    () => (q ? flattenFileNodes(entries).filter((f) => f.path.toLowerCase().includes(q)) : []),
    [entries, q],
  );

  const contentLines = useMemo(() => {
    if (!selectedFile || selectedFile.isBinary) return [];
    return selectedFile.content.replace(/\r\n/g, "\n").split("\n");
  }, [selectedFile]);

  const renderNode = (node: FileTreeNode, depth: number): React.ReactNode => {
    const pad = { paddingLeft: `${8 + depth * 14}px` };
    if (node.kind === "dir") {
      const open = expanded[node.path] ?? depth === 0;
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => setExpanded((e) => ({ ...e, [node.path]: !(e[node.path] ?? depth === 0) }))}
            aria-expanded={open}
            style={pad}
            className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[12px] text-ink2 transition-colors hover:bg-hov"
          >
            {open ? (
              <ChevronDown size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
            ) : (
              <ChevronRight size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
            )}
            {open ? (
              <FolderOpen size={13} strokeWidth={1.5} className="shrink-0 text-info" />
            ) : (
              <Folder size={13} strokeWidth={1.5} className="shrink-0 text-info" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {open && node.children?.map((c) => renderNode(c, depth + 1))}
        </div>
      );
    }

    const active = selectedFile?.path === node.path;
    return (
      <button
        key={node.path}
        type="button"
        onClick={() => void openWorkspaceFile(node.path, activeCwd)}
        style={{ paddingLeft: `${22 + depth * 14}px` }}
        className={`flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left font-mono text-[12px] transition-colors ${
          active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
        }`}
      >
        <FileText size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
        <span className="min-w-0 flex-1 truncate">{node.name}</span>
        {node.gitStatus && (
          <span className={`shrink-0 font-sans text-[10px] font-semibold ${statusBadgeColor(node.gitStatus)}`}>
            {node.gitStatus}
          </span>
        )}
      </button>
    );
  };

  if (!activeCwd && !selectedFile) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[12px] text-ink3">
        <Folder size={24} strokeWidth={1.4} className="mb-2 text-ink3" />
        <p>Pilih folder proyek untuk menjelajahi file.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-2">
        <div className="relative min-w-0 flex-1">
          <Search size={13} strokeWidth={1.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink3" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter files…"
            aria-label="Filter files"
            className="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-2.5 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
          />
        </div>
        <button
          type="button"
          onClick={() => void refreshFileTree(activeCwd, !showHiddenFiles)}
          title={showHiddenFiles ? "Sembunyikan dotfiles" : "Tampilkan dotfiles"}
          aria-label="Toggle hidden files"
          aria-pressed={showHiddenFiles}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border transition-colors ${
            showHiddenFiles
              ? "border-primary-border bg-primary-subtle text-primary"
              : "border-line bg-surface text-ink3 hover:text-ink"
          }`}
        >
          {showHiddenFiles ? <Eye size={13} strokeWidth={1.5} /> : <EyeOff size={13} strokeWidth={1.5} />}
        </button>
        <button
          type="button"
          onClick={() => void refreshFileTree(activeCwd, showHiddenFiles)}
          title="Refresh file tree"
          aria-label="Refresh file tree"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-surface text-ink3 transition-colors hover:text-ink"
        >
          <RefreshCw size={12} strokeWidth={1.5} className={filesLoading ? "animate-spin" : undefined} />
        </button>
      </div>

      <div className="h-[40%] shrink-0 overflow-y-auto border-b border-line px-1.5 py-1.5">
        {q ? (
          flatMatches.length > 0 ? (
            flatMatches.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => void openWorkspaceFile(f.path, activeCwd)}
                className={`flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left font-mono text-[12px] transition-colors ${
                  selectedFile?.path === f.path ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
                }`}
              >
                <FileText size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
                <span className="min-w-0 flex-1 truncate">{f.path}</span>
                {f.gitStatus && (
                  <span className={`text-[10px] font-semibold ${statusBadgeColor(f.gitStatus)}`}>{f.gitStatus}</span>
                )}
              </button>
            ))
          ) : (
            <p className="px-2 py-3 text-[12px] text-ink3">Tidak ada file cocok.</p>
          )
        ) : entries.length > 0 ? (
          <>
            {entries.map((n) => renderNode(n, 0))}
            {fileTree?.truncated && (
              <p className="px-2 py-1.5 text-[10px] text-ink3">Sebagian direktori besar dipangkas — gunakan filter.</p>
            )}
          </>
        ) : (
          <p className="px-2 py-3 text-[12px] text-ink3">
            {filesLoading ? "Memuat daftar file…" : "Folder kosong."}
          </p>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {selectedFile ? (
          <>
            <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-line px-3">
              <FileCode2 size={13} strokeWidth={1.5} className="shrink-0 text-ink3" />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">{selectedFile.path}</span>
              <button
                type="button"
                title="Copy path"
                onClick={() => {
                  void navigator.clipboard?.writeText(selectedFile.path).catch(() => undefined);
                  setCopiedPath(true);
                  setTimeout(() => setCopiedPath(false), 1200);
                }}
                aria-label="Copy path"
                className="grid h-6 w-6 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink2"
              >
                {copiedPath ? <Check size={12} strokeWidth={2} className="text-success" /> : <Copy size={12} strokeWidth={1.5} />}
              </button>
              <button
                type="button"
                onClick={() => addAttachment(draftKey, `@${selectedFile.path}`)}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-elev px-2 py-1 text-[11px] text-ink2 transition-colors hover:border-primary-border hover:text-primary"
              >
                <Paperclip size={11} strokeWidth={1.5} />
                @ Attach
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-well py-2">
              {selectedFile.isBinary ? (
                <p className="px-4 py-2 text-[12px] text-ink3">File biner ({selectedFile.size} bytes) — tidak dapat ditampilkan.</p>
              ) : (
                <>
                  {selectedFile.truncated && (
                    <div className="mx-3 mb-2 rounded-md border border-warning bg-warning-bg px-2.5 py-1 text-[11px] text-warning">
                      File besar dipotong di pratinjau ({Math.round(selectedFile.size / 1024)} KB).
                    </div>
                  )}
                  {contentLines.map((line, i) => (
                    <div key={i} className="flex font-mono text-[12px] leading-[1.6]">
                      <span className="w-10 shrink-0 select-none pr-3 text-right text-ink3">{i + 1}</span>
                      <span className="whitespace-pre pr-4 text-ink2">{line || " "}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center px-4 text-center text-[12px] text-ink3">
            Klik file di atas untuk membaca isinya atau melampirkan ke chat.
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab Terminal (Real Interactive xterm.js + Backend PTY)              */
/* ------------------------------------------------------------------ */

function TerminalTab() {
  const activeCwd = useActiveCwd();
  const theme = useStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termIdRef = useRef<string | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  const [shellName, setShellName] = useState("shell");
  const [status, setStatus] = useState<"connecting" | "running" | "exited" | "error">("connecting");
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [restartSeq, setRestartSeq] = useState(0);

  const isMock = resolveBackendMode() === "mock" || typeof client.createTerminal !== "function";

  // Update xterm theme dynamically when dark/light changes
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme =
      theme === "dark"
        ? {
            background: "#181715",
            foreground: "#F5F3EE",
            cursor: "#D97757",
            cursorAccent: "#181715",
            selectionBackground: "#2E1F1A",
            black: "#141413",
            red: "#D1605A",
            green: "#788C5D",
            yellow: "#D99B4E",
            blue: "#6A9BCC",
            magenta: "#C488B8",
            cyan: "#6BB2A8",
            white: "#E5E2D8",
            brightBlack: "#7D7B74",
            brightRed: "#E88C86",
            brightGreen: "#A9C189",
            brightYellow: "#E6B673",
            brightBlue: "#8BB5DE",
            brightMagenta: "#D7A6CE",
            brightCyan: "#8CC9C0",
            brightWhite: "#FAF9F5",
          }
        : {
            background: "#F4F2EA",
            foreground: "#141413",
            cursor: "#C86443",
            cursorAccent: "#FAF9F5",
            selectionBackground: "#F7E8E0",
            black: "#141413",
            red: "#B94A44",
            green: "#5F7A44",
            yellow: "#9A6B24",
            blue: "#3B6EA5",
            magenta: "#8E4B7A",
            cyan: "#2E7A72",
            white: "#5E5D59",
          };
  }, [theme]);

  useEffect(() => {
    if (isMock || !activeCwd || !containerRef.current) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let inputDisposable: { dispose(): void } | null = null;

    const cleanup = () => {
      cancelled = true;
      observer?.disconnect();
      observer = null;
      inputDisposable?.dispose();
      inputDisposable = null;
      unsubRef.current?.();
      unsubRef.current = null;
      const tid = termIdRef.current;
      termIdRef.current = null;
      if (tid) {
        void client.closeTerminal?.(tid).catch(() => undefined);
      }
      termRef.current?.dispose();
      termRef.current = null;
      fitRef.current = null;
    };

    const start = async () => {
      setStatus("connecting");
      setExitCode(null);
      setErrorMsg(null);

      let term: Terminal;
      let fitAddon: FitAddon;
      try {
        term = new Terminal({
          fontFamily: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace',
          fontSize: 12,
          lineHeight: 1.45,
          cursorBlink: true,
          scrollback: 2000,
          theme:
            useStore.getState().theme === "dark"
              ? {
                  background: "#181715",
                  foreground: "#F5F3EE",
                  cursor: "#D97757",
                  cursorAccent: "#181715",
                  selectionBackground: "#2E1F1A",
                }
              : {
                  background: "#F4F2EA",
                  foreground: "#141413",
                  cursor: "#C86443",
                  cursorAccent: "#FAF9F5",
                  selectionBackground: "#F7E8E0",
                },
        });
        fitAddon = new FitAddon();
        term.loadAddon(fitAddon);
        term.open(containerRef.current!);
        try {
          fitAddon.fit();
        } catch {
          // Abaikan bila ukuran kontainer masih 0 saat transisi layout
        }
        termRef.current = term;
        fitRef.current = fitAddon;
      } catch (err) {
        setStatus("error");
        setErrorMsg(err instanceof Error ? err.message : "Gagal inisialisasi terminal");
        return;
      }

      try {
        const created = await client.createTerminal!({
          cwd: activeCwd,
          cols: term.cols || 80,
          rows: term.rows || 24,
        });
        if (cancelled) {
          void client.closeTerminal?.(created.terminalId).catch(() => undefined);
          return;
        }
        termIdRef.current = created.terminalId;
        const shBase = created.shell.split("/").pop() || "shell";
        setShellName(shBase);
        setStatus("running");

        inputDisposable = term.onData((data) => {
          const tid = termIdRef.current;
          if (tid) {
            void client.sendTerminalInput?.(tid, data).catch(() => undefined);
          }
        });

        if (typeof client.subscribeTerminal === "function") {
          unsubRef.current = client.subscribeTerminal(created.terminalId, (ev) => {
            if (cancelled) return;
            if (ev.type === "data") {
              term.write(ev.data);
            } else if (ev.type === "exit") {
              setStatus("exited");
              setExitCode(ev.code);
              term.writeln(`\r\n\x1b[90m[Proses selesai · exit ${ev.code ?? 0}]\x1b[0m`);
            }
          });
        }

        if (typeof ResizeObserver !== "undefined" && containerRef.current) {
          observer = new ResizeObserver(() => {
            try {
              fitAddon.fit();
              const tid = termIdRef.current;
              if (tid && term.cols > 0 && term.rows > 0) {
                void client.resizeTerminal?.(tid, term.cols, term.rows).catch(() => undefined);
              }
            } catch {
              // Abaikan error resize saat panel ditutup
            }
          });
          observer.observe(containerRef.current);
        }

        term.focus();
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setErrorMsg(err instanceof Error ? err.message : "Gagal menjalankan shell PTY");
      }
    };

    void start();
    return cleanup;
  }, [activeCwd, isMock, restartSeq]);

  const handleClear = () => {
    termRef.current?.clear();
    termRef.current?.focus();
  };

  const handleKill = async () => {
    const tid = termIdRef.current;
    if (!tid) return;
    termIdRef.current = null;
    unsubRef.current?.();
    unsubRef.current = null;
    await client.closeTerminal?.(tid).catch(() => undefined);
    setStatus("exited");
    setExitCode(null);
    termRef.current?.writeln("\r\n\x1b[90m[Terminal dihentikan]\x1b[0m");
  };

  const handleRestart = () => {
    setRestartSeq((n) => n + 1);
  };

  if (isMock) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[12px] text-ink3">
        <TerminalIcon size={24} strokeWidth={1.4} className="mb-2 text-ink3" />
        <p>Terminal PTY aktif pada mode Desktop / Server nyata.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-well">
      <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-line bg-side px-3">
        <TerminalIcon size={13} strokeWidth={1.5} className="shrink-0 text-ink3" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">
          {shellName} · {folderLabel(activeCwd)}
        </span>
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            status === "running"
              ? "bg-success"
              : status === "connecting"
                ? "bg-warning"
                : status === "error"
                  ? "bg-danger"
                  : "bg-ink3"
          }`}
          title={status === "exited" ? `Exited (${exitCode ?? 0})` : status}
        />
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleClear}
            title="Bersihkan layar terminal"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
          >
            <Trash2 size={11} strokeWidth={1.5} />
            Clear
          </button>
          <button
            type="button"
            onClick={handleRestart}
            title="Mulai ulang shell di folder aktif"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
          >
            <RotateCcw size={11} strokeWidth={1.5} />
            Restart
          </button>
          {status === "running" && (
            <button
              type="button"
              onClick={() => void handleKill()}
              title="Hentikan proses shell"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-ink3 transition-colors hover:bg-danger-bg hover:text-danger"
            >
              <Square size={10} strokeWidth={1.8} />
              Kill
            </button>
          )}
        </span>
      </div>

      {!activeCwd ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-[12px] text-ink3">
          Pilih folder proyek terlebih dahulu untuk membuka terminal.
        </div>
      ) : (
        <div className="relative min-h-0 flex-1 overflow-hidden p-2">
          {status === "connecting" && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 bg-well/80 text-[12px] text-ink3">
              <Loader2 size={14} className="animate-spin text-primary" />
              Menjalankan shell…
            </div>
          )}
          {status === "error" && (
            <div className="absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2 rounded-lg border border-danger bg-danger-bg px-3 py-2 text-[12px] text-danger">
              <span>{errorMsg ?? "Terminal tidak dapat dimulai."}</span>
              <button
                type="button"
                onClick={handleRestart}
                className="rounded bg-danger px-2 py-0.5 text-[11px] font-medium text-on-primary"
              >
                Coba lagi
              </button>
            </div>
          )}
          <div ref={containerRef} className="h-full w-full" onClick={() => termRef.current?.focus()} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab Checkpoints (F01: Undo / Shadow-Git Snapshots)                  */
/* ------------------------------------------------------------------ */

function CheckpointsTab() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const checkpoints = useStore((s) => s.checkpoints);
  const checkpointsLoading = useStore((s) => s.checkpointsLoading);
  const refreshCheckpoints = useStore((s) => s.refreshCheckpoints);
  const restoreCheckpoint = useStore((s) => s.restoreCheckpoint);
  const lastRestoreNotice = useStore((s) => s.lastRestoreNotice);
  const clearRestoreNotice = useStore((s) => s.clearRestoreNotice);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSessionId || resolveBackendMode() === "mock") return;
    void refreshCheckpoints(activeSessionId);
  }, [activeSessionId, refreshCheckpoints]);

  const ordered = useMemo(() => [...checkpoints].reverse(), [checkpoints]);

  const handleRestore = async (checkpointId: string) => {
    setRestoringId(checkpointId);
    setConfirmId(null);
    try {
      await restoreCheckpoint(checkpointId);
    } finally {
      setRestoringId(null);
    }
  };

  if (!activeSessionId) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[12px] text-ink3">
        <History size={24} strokeWidth={1.4} className="mb-2 text-ink3" />
        <p>Mulai percakapan untuk membuat checkpoint otomatis sebelum tiap giliran agent.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <History size={13} strokeWidth={1.5} className="shrink-0 text-primary" />
        <span className="flex-1 text-[11px] font-medium text-ink2">
          Auto-Checkpoints ({checkpoints.length})
        </span>
        <button
          type="button"
          onClick={() => void refreshCheckpoints(activeSessionId)}
          title="Refresh checkpoints"
          aria-label="Refresh checkpoints"
          className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
        >
          <RefreshCw size={12} strokeWidth={1.5} className={checkpointsLoading ? "animate-spin" : undefined} />
        </button>
      </div>

      {lastRestoreNotice && (
        <div className="mx-3 mt-2.5 flex items-center gap-2 rounded-lg border border-success bg-success-bg px-2.5 py-2 text-[11px] text-success">
          <Check size={12} strokeWidth={2} className="shrink-0" />
          <span className="min-w-0 flex-1">{lastRestoreNotice}</span>
          <button
            type="button"
            onClick={clearRestoreNotice}
            aria-label="Tutup pesan restore"
            className="grid h-5 w-5 place-items-center rounded hover:bg-black/10"
          >
            <X size={11} />
          </button>
        </div>
      )}

      <p className="border-b border-line px-3 py-2 text-[11px] leading-relaxed text-ink3">
        Snapshot dibuat otomatis sebelum tiap turn (bekerja di folder Git maupun non-Git). Perubahan manualmu
        otomatis di-backup sebelum restore.
      </p>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {ordered.length === 0 ? (
          <div className="py-8 text-center text-[12px] text-ink3">
            {checkpointsLoading
              ? "Memuat daftar checkpoint…"
              : "Belum ada checkpoint di sesi ini. Kirim pesan pertama untuk membuat snapshot otomatis."}
          </div>
        ) : (
          ordered.map((cp) => {
            const isBackup = cp.restoredFrom !== undefined;
            const isRestoring = restoringId === cp.checkpointId;
            return (
              <div
                key={cp.checkpointId}
                className="rounded-xl border border-line bg-surface p-3 transition-colors hover:border-line2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      isBackup
                        ? "bg-info-bg text-info"
                        : "bg-primary-subtle text-primary"
                    }`}
                  >
                    {isBackup ? "Auto-backup" : `Turn #${cp.turnIndex + 1}`}
                  </span>
                  <span className="font-mono text-[10px] text-ink3">
                    {new Date(cp.timestamp).toLocaleTimeString()}
                  </span>
                  <div className="flex-1" />
                  {confirmId === cp.checkpointId ? (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isRestoring}
                        onClick={() => void handleRestore(cp.checkpointId)}
                        className="rounded-md bg-primary px-2 py-1 text-[11px] font-medium text-on-primary hover:bg-primary-hover"
                      >
                        {isRestoring ? "Restoring…" : "Konfirmasi"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(null)}
                        className="rounded-md px-1.5 py-1 text-[11px] text-ink3 hover:text-ink"
                      >
                        Batal
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={restoringId !== null}
                      onClick={() => setConfirmId(cp.checkpointId)}
                      className="inline-flex items-center gap-1 rounded-md border border-line2 bg-elev px-2 py-1 text-[11px] font-medium text-ink2 transition-colors hover:border-primary-border hover:text-primary disabled:opacity-50"
                    >
                      <RotateCcw size={11} strokeWidth={1.5} />
                      Restore
                    </button>
                  )}
                </div>

                <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-ink">
                  {cp.prompt || "(tanpa teks prompt)"}
                </p>

                {cp.changedFiles.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {cp.changedFiles.slice(0, 6).map((f) => (
                      <span
                        key={f}
                        className="max-w-full truncate rounded bg-well px-1.5 py-0.5 font-mono text-[10px] text-ink2"
                        title={f}
                      >
                        {f}
                      </span>
                    ))}
                    {cp.changedFiles.length > 6 && (
                      <span className="rounded bg-well px-1.5 py-0.5 font-mono text-[10px] text-ink3">
                        +{cp.changedFiles.length - 6} file
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-1.5 text-[10px] text-ink3">Belum ada perbedaan file dari snapshot ini.</p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Right Side Panel shell (Antigravity-style dynamic tabs + launcher)  */
/* ------------------------------------------------------------------ */

type DynamicTabKind =
  | "review"
  | "files"
  | "terminal"
  | "browser"
  | "side_question"
  | "tasks"
  | "checkpoints"
  | "compact";

interface DynamicPanelTab {
  id: string;
  kind: DynamicTabKind;
  label: string;
  filePath?: string;
}

interface SideQuestionThread {
  id: string;
  title: string;
}

/* State panel kanan milik satu sesi; Welcome memakai key "__welcome__". */
export const WELCOME_PANEL_KEY = "__welcome__";
interface PanelSessionState {
  openTabs: DynamicPanelTab[];
  activeTabId: string | null;
  sideQuestions: SideQuestionThread[];
  diffMode: "unified" | "split";
  query: string;
}
const EMPTY_PANEL_STATE: PanelSessionState = {
  openTabs: [],
  activeTabId: null,
  sideQuestions: [],
  diffMode: "unified",
  query: "",
};

function storeTabToDynamicKind(tab: InspectorTab): DynamicTabKind | null {
  switch (tab) {
    case "diff":
      return "review";
    case "files":
      return "files";
    case "terminal":
      return "terminal";
    case "preview":
      return "browser";
    case "chat":
      return "side_question";
    case "logs":
      return "tasks";
    case "checkpoints":
      return "checkpoints";
    case "compact":
      return "compact";
    default:
      return null;
  }
}

function dynamicKindToStoreTab(kind: DynamicTabKind): InspectorTab {
  switch (kind) {
    case "review":
      return "diff";
    case "files":
      return "files";
    case "terminal":
      return "terminal";
    case "browser":
      return "preview";
    case "side_question":
      return "chat";
    case "tasks":
      return "logs";
    case "checkpoints":
      return "checkpoints";
    case "compact":
      return "compact";
  }
}

function defaultLabelForKind(kind: DynamicTabKind): string {
  switch (kind) {
    case "review":
      return "Review";
    case "files":
      return "Files";
    case "terminal":
      return "Terminal";
    case "browser":
      return "Browser";
    case "side_question":
      return "Side Question";
    case "tasks":
      return "Background Tasks";
    case "checkpoints":
      return "Restore";
    case "compact":
      return "Compact";
  }
}

function TabIcon({ kind, size = 14 }: { kind: DynamicTabKind; size?: number }) {
  switch (kind) {
    case "review":
      return <FileDiff size={size} strokeWidth={1.5} className="shrink-0" />;
    case "files":
      return <FileText size={size} strokeWidth={1.5} className="shrink-0" />;
    case "terminal":
      return <TerminalIcon size={size} strokeWidth={1.5} className="shrink-0" />;
    case "browser":
      return <Globe size={size} strokeWidth={1.5} className="shrink-0" />;
    case "side_question":
      return <MessageSquarePlus size={size} strokeWidth={1.5} className="shrink-0" />;
    case "tasks":
      return <TerminalIcon size={size} strokeWidth={1.5} className="shrink-0" />;
    case "checkpoints":
      return <History size={size} strokeWidth={1.5} className="shrink-0" />;
    case "compact":
      return <Minimize2 size={size} strokeWidth={1.5} className="shrink-0" />;
  }
}

function looksLikeUrl(input: string): string | null {
  const q = input.trim();
  if (!q || /\s/.test(q)) return null;
  if (/^https?:\/\//i.test(q)) return q;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(q)) return `http://${q}`;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(q) && /\.(com|org|net|io|dev|app|ai|local|co|id)(\/|$)/i.test(q)) {
    return `https://${q}`;
  }
  return null;
}

function compactTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/**
 * Tab Compact: meter context + ringkasan Markdown + riwayat compact.
 * Hasil compact tidak pernah dirender sebagai bubble di timeline chat.
 */
function CompactTab() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const sessionContext = useStore((s) => s.sessionContext);
  const compacting = useStore((s) => s.compacting);
  const compactActiveSession = useStore((s) => s.compactActiveSession);
  const refreshSessionContext = useStore((s) => s.refreshSessionContext);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (activeSessionId) void refreshSessionContext(activeSessionId);
  }, [activeSessionId, refreshSessionContext]);

  const ctx = sessionContext && sessionContext.sessionId === activeSessionId ? sessionContext : null;
  const compactions = ctx?.compactions ?? [];
  const latestSummary = ctx?.compactedSummary?.trim() || compactions[0]?.summary?.trim() || "";
  const older = compactions.length > 1 ? compactions.slice(1) : [];

  const copySummary = async () => {
    if (!latestSummary) return;
    try {
      await navigator.clipboard?.writeText(latestSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard bisa tidak tersedia di lingkungan tanpa izin
    }
  };

  if (!ctx) {
    return (
      <div data-compact-tab="true" className="flex flex-1 items-center justify-center p-6 text-[12px] text-ink3">
        Memuat konteks sesi…
      </div>
    );
  }

  const pct = Math.min(100, Math.max(0, ctx.usagePct));
  const barTone = pct >= 80 ? "bg-danger" : pct >= 60 ? "bg-warning" : "bg-primary";

  return (
    <div data-compact-tab="true" className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
      {/* Meter context */}
      <section data-compact-meter="true" aria-label="Context meter">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-ink">Context</span>
          <span className="font-mono text-[11px] text-ink2">
            {ctx.usagePct}% ({formatCompactTokens(ctx.estimatedTokens)} /{" "}
            {formatCompactTokens(ctx.contextBudget)})
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-elev">
          <div className={`h-full rounded-full ${barTone}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink3">
          <span>{ctx.compactionCount} compaction</span>
          {ctx.lastCompactedAt && <span>Terakhir: {compactTime(ctx.lastCompactedAt)}</span>}
        </div>
        <button
          type="button"
          disabled={compacting || !activeSessionId}
          onClick={() => void compactActiveSession()}
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-elev px-3 text-[12px] text-ink2 transition-colors hover:border-primary-border hover:text-primary disabled:opacity-50"
        >
          <Minimize2 size={12} strokeWidth={1.6} />
          {compacting ? "Compacting…" : "Compact Now"}
        </button>
      </section>

      {/* Latest summary */}
      <section className="mt-5" aria-label="Latest Compacted Summary">
        <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[12px] font-medium text-ink3">
          <span>Latest Compacted Summary</span>
          {latestSummary && (
            <button
              type="button"
              data-compact-copy="true"
              onClick={() => void copySummary()}
              aria-label="Copy compacted summary"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
            >
              {copied ? <Check size={11} strokeWidth={2} className="text-success" /> : <Copy size={11} strokeWidth={1.6} />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
        {latestSummary ? (
          <div
            data-compact-summary="true"
            className="md-body rounded-xl border border-line bg-surface px-4 py-3 text-[13px] leading-[1.6] text-ink"
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{latestSummary}</ReactMarkdown>
          </div>
        ) : (
          <p data-compact-empty="true" className="rounded-xl border border-line bg-surface px-4 py-3 text-[12.5px] text-ink3">
            Belum ada ringkasan compact pada sesi ini. Klik Compact Now untuk meringkas konteks.
          </p>
        )}
      </section>

      {/* Older compactions */}
      {older.length > 0 && (
        <section className="mt-5" aria-label="Compaction history">
          <div className="mb-1 px-1 text-[12px] font-medium text-ink3">Riwayat Compact</div>
          <div data-compact-history="true" className="space-y-1.5">
            {older.map((record) => (
              <details
                key={record.id}
                className="group rounded-lg border border-line bg-surface px-3 py-2"
              >
                <summary className="flex cursor-pointer list-none items-center gap-2 text-[12px] text-ink2">
                  <ChevronRight
                    size={12}
                    strokeWidth={1.6}
                    className="shrink-0 text-ink3 transition-transform group-open:rotate-90"
                  />
                  <span
                    className={`rounded-full px-1.5 py-px text-[10px] font-semibold uppercase ${
                      record.method === "llm"
                        ? "bg-primary-subtle text-primary"
                        : "bg-elev text-ink3"
                    }`}
                  >
                    {record.method === "llm" ? "LLM" : "Fallback"}
                  </span>
                  <span className="font-mono text-[11px] text-ink3">
                    {formatCompactTokens(record.beforeTokens)} → {formatCompactTokens(record.afterTokens)}
                  </span>
                  <span className="ml-auto shrink-0 text-[10.5px] text-ink3">
                    {compactTime(record.createdAt)}
                  </span>
                </summary>
                <div className="md-body mt-2 border-t border-line pt-2 text-[12.5px] leading-[1.6] text-ink2">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{record.summary}</ReactMarkdown>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export interface InspectorProps {
  maximized?: boolean;
  onToggleMaximize?: () => void;
  /** Desktop App pins one stationary top-right toggle above the panel so it never moves with the slide animation. */
  hideCloseButton?: boolean;
}

export function Inspector({
  maximized = false,
  onToggleMaximize,
  hideCloseButton = false,
}: InspectorProps) {
  const activeCwd = useActiveCwd();
  const tab = useStore((s) => s.inspectorTab);
  const setTab = useStore((s) => s.setInspectorTab);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const openSettingsRail = useStore((s) => s.openSettingsRail);
  const setPreviewUrl = useStore((s) => s.setPreviewUrl);
  const fileTree = useStore((s) => s.fileTree);
  const selectedFile = useStore((s) => s.selectedFile);
  const openWorkspaceFile = useStore((s) => s.openWorkspaceFile);
  const refreshFileTree = useStore((s) => s.refreshFileTree);
  const refreshGitStatus = useStore((s) => s.refreshGitStatus);
  const refreshTransparentLogs = useStore((s) => s.refreshTransparentLogs);
  const refreshSessionArtifacts = useStore((s) => s.refreshSessionArtifacts);
  const openSessionArtifact = useStore((s) => s.openSessionArtifact);
  const artifactsBySession = useStore((s) => s.artifactsBySession);
  const gitStatus = useStore((s) => s.gitStatus);
  const transparentLogs = useStore((s) => s.transparentLogs);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const activeTimeline = useStore((s) => s.timelines[s.activeSessionId]);

  const [panelStates, setPanelStates] = useState<Record<string, PanelSessionState>>({});
  const panelKey = activeSessionId || WELCOME_PANEL_KEY;
  const panel = panelStates[panelKey] ?? EMPTY_PANEL_STATE;
  const { openTabs, activeTabId, sideQuestions, diffMode, query } = panel;
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastPanelKeyRef = useRef(panelKey);
  const pendingRestoreRef = useRef(false);

  // Artifact sesi aktif dimuat saat panel dibuka / sesi berpindah.
  useEffect(() => {
    if (activeSessionId) void refreshSessionArtifacts(activeSessionId);
  }, [activeSessionId, refreshSessionArtifacts]);

  // Semua state panel dikunci per sesi. Welcome memakai key khusus supaya
  // tab, query, mode diff, dan Side Questions tidak bocor antar sesi.
  const updatePanel = (
    updater: (prev: PanelSessionState) => Partial<PanelSessionState> | null,
  ) => {
    setPanelStates((prev) => {
      const cur = prev[panelKey] ?? EMPTY_PANEL_STATE;
      const patch = updater(cur);
      if (!patch) return prev;
      return { ...prev, [panelKey]: { ...cur, ...patch } };
    });
  };

  const setQuery = (value: string) => updatePanel(() => ({ query: value }));
  const setDiffMode = (mode: PanelSessionState["diffMode"]) =>
    updatePanel(() => ({ diffMode: mode }));

  const savedActiveTab = (state: PanelSessionState | undefined) =>
    state?.activeTabId ? state.openTabs.find((t) => t.id === state.activeTabId) ?? null : null;

  const openOrFocusDynamicTab = (
    kind: DynamicTabKind,
    opts?: { id?: string; label?: string; filePath?: string; forceNew?: boolean },
  ) => {
    const id = opts?.id ?? (opts?.forceNew ? `${kind}-${Date.now()}` : `tab-${kind}`);
    const label = opts?.label ?? defaultLabelForKind(kind);
    updatePanel((prev) => {
      const existingIdx = prev.openTabs.findIndex((t) => t.id === id);
      if (existingIdx >= 0) {
        const next = [...prev.openTabs];
        next[existingIdx] = {
          ...next[existingIdx]!,
          label,
          ...(opts?.filePath !== undefined ? { filePath: opts.filePath } : {}),
        };
        return { openTabs: next, activeTabId: id };
      }
      return {
        openTabs: [
          ...prev.openTabs,
          { id, kind, label, ...(opts?.filePath !== undefined ? { filePath: opts.filePath } : {}) },
        ],
        activeTabId: id,
      };
    });
    setTab(dynamicKindToStoreTab(kind));
  };

  // Pindah sesi: pulihkan tab aktif milik sesi tujuan (atau Home), jangan
  // membawa tab sesi sebelumnya.
  useEffect(() => {
    if (lastPanelKeyRef.current === panelKey) return;
    lastPanelKeyRef.current = panelKey;
    const savedTab = savedActiveTab(panelStates[panelKey]);
    const target: InspectorTab = savedTab ? dynamicKindToStoreTab(savedTab.kind) : "home";
    pendingRestoreRef.current = tab !== target;
    setTab(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelKey]);

  // Sync external store navigation (Ctrl+J Terminal, Ctrl+; Side Question, SwarmBoard Review, etc.)
  useEffect(() => {
    if (lastPanelKeyRef.current !== panelKey) return;
    if (pendingRestoreRef.current) {
      const savedTab = savedActiveTab(panelStates[panelKey]);
      const expected: InspectorTab = savedTab ? dynamicKindToStoreTab(savedTab.kind) : "home";
      // Tab lama dari sesi sebelumnya: tunggu efek pemulihan di atas.
      if (tab !== expected) return;
      pendingRestoreRef.current = false;
    }
    if (tab === "home") {
      if (activeTabId !== null) updatePanel(() => ({ activeTabId: null }));
      return;
    }
    const kind = storeTabToDynamicKind(tab);
    if (!kind) return;
    if (activeTabId && openTabs.some((t) => t.id === activeTabId && t.kind === kind)) return;
    const existing = openTabs.find((t) => t.kind === kind);
    if (existing) {
      updatePanel(() => ({ activeTabId: existing.id }));
      return;
    }
    const nextTab: DynamicPanelTab = {
      id: `tab-${kind}`,
      kind,
      label: kind === "files" && selectedFile ? (selectedFile.path.split("/").pop() ?? "Files") : defaultLabelForKind(kind),
      ...(kind === "files" && selectedFile ? { filePath: selectedFile.path } : {}),
    };
    updatePanel((prev) => ({ openTabs: [...prev.openTabs, nextTab], activeTabId: nextTab.id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, activeTabId, selectedFile, panelKey, openTabs]);

  // Keep active file tab label updated when user clicks files inside FilesTab
  useEffect(() => {
    if (!selectedFile) return;
    const base = selectedFile.path.split("/").pop() ?? selectedFile.path;
    if (!activeTabId || !openTabs.some((t) => t.id === activeTabId && t.kind === "files")) return;
    updatePanel((prev) => ({
      openTabs: prev.openTabs.map((t) =>
        t.id === activeTabId && t.kind === "files"
          ? { ...t, label: base, filePath: selectedFile.path }
          : t,
      ),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFile, activeTabId]);

  const closeDynamicTab = (id: string) => {
    updatePanel((prev) => {
      const idx = prev.openTabs.findIndex((t) => t.id === id);
      if (idx < 0) return null;
      const next = prev.openTabs.filter((t) => t.id !== id);
      if (prev.activeTabId === id) {
        const fallback = next[Math.min(idx, next.length - 1)] ?? null;
        if (fallback) {
          setTab(dynamicKindToStoreTab(fallback.kind));
          return { openTabs: next, activeTabId: fallback.id };
        }
        setTab("home");
        return { openTabs: next, activeTabId: null };
      }
      return { openTabs: next };
    });
  };

  const openArtifactFile = (art: { path: string; relativePath: string; title: string }) => {
    // Viewer membaca konten dari endpoint artifact sesi; fallback ke file
    // workspace bila artifact berada di dalam cwd proyek.
    const open = async () => {
      if (activeSessionId) {
        const ok = await openSessionArtifact(activeSessionId, art.path);
        if (ok) return;
      }
      if (activeCwd) void openWorkspaceFile(art.relativePath || art.path, activeCwd);
    };
    void open();
    openOrFocusDynamicTab("files", {
      id: `file-${art.path}`,
      label: art.title,
      filePath: art.relativePath,
    });
  };

  const openWorkspacePath = (filePath: string) => {
    const base = filePath.split("/").pop() ?? filePath;
    if (activeCwd) void openWorkspaceFile(filePath, activeCwd);
    openOrFocusDynamicTab("files", {
      id: `ws-${filePath}`,
      label: base,
      filePath,
    });
  };

  const setSideQuestions = (next: SideQuestionThread[]) =>
    updatePanel(() => ({ sideQuestions: next }));

  const openNewSideQuestion = (existing?: SideQuestionThread) => {
    if (existing) {
      openOrFocusDynamicTab("side_question", {
        id: existing.id,
        label: existing.title,
      });
      return;
    }
    const num = sideQuestions.length + 1;
    const thread: SideQuestionThread = {
      id: `sq-${Date.now()}`,
      title: num === 1 ? "Side Question" : `Side Question ${num}`,
    };
    setSideQuestions([thread, ...sideQuestions]);
    openOrFocusDynamicTab("side_question", {
      id: thread.id,
      label: thread.title,
    });
  };

  // Artifacts: dokumen .md/.mdx yang dibuat/diedit agent di sesi aktif.
  const artifacts = useMemo(() => {
    if (!activeSessionId) return [];
    return (artifactsBySession[activeSessionId] ?? [])
      .filter((a) => a.exists)
      .map((a) => ({ path: a.path, relativePath: a.relativePath, title: a.title }));
  }, [artifactsBySession, activeSessionId]);

  // Background Tasks: active session tool executions + transparent logs
  const backgroundTasks = useMemo(() => {
    const tasks: Array<{ id: string; label: string; status: string }> = [];
    const seen = new Set<string>();
    const timelineItems = activeTimeline ?? [];
    for (let i = timelineItems.length - 1; i >= 0; i -= 1) {
      const item = timelineItems[i];
      if (item?.kind !== "tool") continue;
      const cmdText =
        typeof item.input["command"] === "string"
          ? item.input["command"]
          : typeof item.input["path"] === "string"
            ? `${item.name} ${item.input["path"]}`
            : item.name;
      const label = cmdText.trim().slice(0, 72) || item.name;
      if (seen.has(item.toolUseId)) continue;
      seen.add(item.toolUseId);
      tasks.push({ id: item.toolUseId, label, status: item.status });
    }
    for (let i = transparentLogs.length - 1; i >= 0; i -= 1) {
      // Log transparan terikat sesi; di Welcome jangan tampilkan sisa sesi lain.
      if (!activeSessionId) break;
      const log = transparentLogs[i];
      if (!log) continue;
      const key = `log-${log.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tasks.push({ id: key, label: log.title, status: log.kind });
    }
    return tasks;
  }, [activeTimeline, transparentLogs]);

  const q = query.trim().toLowerCase();
  // Tanpa proyek aktif (Welcome / No Project) tidak ada diff untuk dihitung.
  const changedCount = activeCwd ? (gitStatus?.files.length ?? 0) : 0;

  const quickActions = [
    {
      id: "review",
      label: "Review",
      icon: FileDiff,
      badge: changedCount > 0 ? (changedCount > 99 ? "99+" : String(changedCount)) : undefined,
      run: () => openOrFocusDynamicTab("review", { label: "Review" }),
    },
    {
      id: "open-file",
      label: "Open File",
      icon: FileText,
      run: () => openOrFocusDynamicTab("files", { label: "Files" }),
    },
    {
      id: "terminal",
      label: "Terminal",
      icon: TerminalIcon,
      run: () => openOrFocusDynamicTab("terminal", { label: "Terminal" }),
    },
    {
      id: "browser",
      label: "Browser",
      icon: Globe,
      run: () => openOrFocusDynamicTab("browser", { label: "Browser" }),
    },
    {
      id: "side-question",
      label: "Side Question",
      icon: MessageSquarePlus,
      run: () => openNewSideQuestion(),
    },
    {
      id: "plugins",
      label: "Plugins",
      icon: Puzzle,
      hasChevron: true,
      run: () => openSettingsRail("skills"),
    },
  ];

  const filteredActions = q
    ? quickActions.filter((a) => a.label.toLowerCase().includes(q))
    : quickActions;
  const filteredArtifacts = q
    ? artifacts.filter(
        (a) => a.title.toLowerCase().includes(q) || a.path.toLowerCase().includes(q),
      )
    : artifacts;
  const filteredQuestions = q
    ? sideQuestions.filter((sq) => sq.title.toLowerCase().includes(q))
    : sideQuestions;
  const filteredTasks = q
    ? backgroundTasks.filter((tk) => tk.label.toLowerCase().includes(q))
    : backgroundTasks;
  const visibleTasks = showAllTasks ? filteredTasks : filteredTasks.slice(0, 4);

  const matchingWorkspaceFiles = useMemo(() => {
    if (!q || !activeCwd) return [];
    return flattenFileNodes(fileTree?.entries ?? [])
      .filter((f) => f.path.toLowerCase().includes(q))
      .slice(0, 6);
  }, [fileTree, q, activeCwd]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const url = looksLikeUrl(query);
    if (url) {
      setPreviewUrl(url);
      setQuery("");
      openOrFocusDynamicTab("browser", { label: url.replace(/^https?:\/\//i, "").slice(0, 28) });
      return;
    }
    if (matchingWorkspaceFiles.length > 0 && matchingWorkspaceFiles[0]) {
      openWorkspacePath(matchingWorkspaceFiles[0].path);
      setQuery("");
      return;
    }
    if (filteredActions.length > 0 && filteredActions[0]) {
      filteredActions[0].run();
      setQuery("");
    }
  };

  const activeDynamicTab = openTabs.find((t) => t.id === activeTabId) ?? null;

  return (
    <aside
      aria-label="Side panel"
      className="flex h-full w-full min-w-0 flex-col bg-well"
    >
      {/* Top tab strip: dynamic open tabs + (+) launcher button + Maximize + Close */}
      <div
        className={`flex h-11 shrink-0 items-center gap-1.5 border-b border-line bg-side pl-2.5 ${
          hideCloseButton ? "pr-11" : "pr-2.5"
        }`}
      >
        <div
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Side panel tabs"
        >
          {openTabs.map((item) => {
            const active = tab !== "home" && activeTabId === item.id;
            return (
              <div
                key={item.id}
                role="tab"
                aria-selected={active}
                className={`group flex h-7 max-w-[190px] shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${
                  active
                    ? "bg-elev font-medium text-ink"
                    : "text-ink2 hover:bg-hov hover:text-ink"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    updatePanel(() => ({ activeTabId: item.id }));
                    if (item.kind === "files" && item.filePath && activeCwd) {
                      void openWorkspaceFile(item.filePath, activeCwd);
                    }
                    setTab(dynamicKindToStoreTab(item.kind));
                  }}
                  title={item.filePath ?? item.label}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  <span className={item.kind === "files" ? "text-primary" : "text-ink3"}>
                    <TabIcon kind={item.kind} size={14} />
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeDynamicTab(item.id);
                  }}
                  aria-label={`Close ${item.label}`}
                  className="grid h-4 w-4 shrink-0 place-items-center rounded text-ink3 opacity-60 transition-opacity hover:bg-surface hover:text-ink group-hover:opacity-100"
                >
                  <X size={11} strokeWidth={1.6} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => {
              updatePanel(() => ({ activeTabId: null }));
              setTab("home");
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            title="New panel tab"
            aria-label="New panel tab"
            aria-pressed={tab === "home"}
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-full bg-transparent transition-colors hover:bg-hov hover:text-ink ${
              tab === "home" ? "text-ink" : "text-ink2"
            }`}
          >
            <Plus size={14} strokeWidth={1.8} />
          </button>
        </div>

        {/* Diff mode switcher only when Review tab is active */}
        {activeDynamicTab?.kind === "review" && tab !== "home" && (
          <div className="flex items-center rounded-md border border-line bg-elev p-0.5" aria-label="Diff mode">
            {(["unified", "split"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDiffMode(m)}
                aria-pressed={diffMode === m}
                className={`h-5 rounded px-1.5 text-[10.5px] capitalize transition-colors ${
                  diffMode === m ? "bg-surface font-semibold text-ink" : "text-ink3 hover:text-ink2"
                }`}
              >
                {m === "unified" ? "Unified" : "Split"}
              </button>
            ))}
          </div>
        )}

        {onToggleMaximize && (
          <button
            type="button"
            onClick={onToggleMaximize}
            title={maximized ? "Restore side panel width" : "Expand side panel"}
            aria-label={maximized ? "Restore side panel width" : "Expand side panel"}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
          >
            {maximized ? <Minimize2 size={15} strokeWidth={1.6} /> : <Maximize2 size={15} strokeWidth={1.6} />}
          </button>
        )}

        {!hideCloseButton && (
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            title="Close side panel (Ctrl+Shift+B)"
            aria-label="Close side panel"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink2 transition-colors hover:bg-hov hover:text-ink"
          >
            <PanelRightIcon size={18} filled />
          </button>
        )}
      </div>

      {/* Body: Launcher Home or Active Dynamic Tab */}
      {tab === "home" || !activeDynamicTab ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {/* Search or enter a URL pill bar */}
          <div className="relative flex items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="relative min-w-0 flex-1">
              <Search
                size={15}
                strokeWidth={1.6}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3"
              />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search or enter a URL"
                aria-label="Search or enter a URL"
                className="h-10 w-full rounded-full border border-line2 bg-surface pl-10 pr-8 text-[13.5px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-ink3 hover:text-ink"
                >
                  <X size={12} strokeWidth={1.6} />
                </button>
              )}
            </form>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Side panel options"
                aria-expanded={menuOpen}
                className="grid h-8 w-8 place-items-center rounded-lg text-ink3 transition-colors hover:bg-hov hover:text-ink"
              >
                <MoreVertical size={15} strokeWidth={1.6} />
              </button>
              {menuOpen && (
                <>
                  <button
                    type="button"
                    aria-hidden="true"
                    tabIndex={-1}
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 z-20 cursor-default"
                  />
                  <div
                    role="menu"
                    className="absolute right-0 top-full z-30 mt-1 w-44 rounded-xl border border-line2 bg-surface p-1 pop-shadow"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        if (activeCwd) {
                          void refreshFileTree(activeCwd);
                          void refreshGitStatus(activeCwd);
                        }
                        if (activeSessionId) void refreshTransparentLogs(activeSessionId);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-ink2 hover:bg-hov hover:text-ink"
                    >
                      <RefreshCw size={13} strokeWidth={1.5} className="text-ink3" />
                      <span>Refresh workspace</span>
                    </button>
                    {openTabs.length > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          updatePanel(() => ({ openTabs: [], activeTabId: null }));
                          setTab("home");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-ink2 hover:bg-hov hover:text-ink"
                      >
                        <X size={13} strokeWidth={1.5} className="text-ink3" />
                        <span>Close all tabs</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Quick search URL shortcut when user types a URL */}
          {looksLikeUrl(query) && (
            <button
              type="button"
              onClick={() => {
                const url = looksLikeUrl(query);
                if (!url) return;
                setPreviewUrl(url);
                setQuery("");
                openOrFocusDynamicTab("browser", {
                  label: url.replace(/^https?:\/\//i, "").slice(0, 28),
                });
              }}
              className="mt-3 flex h-9 w-full items-center gap-3 rounded-lg bg-elev px-3 text-left text-[13.5px] text-ink transition-colors hover:bg-hov"
            >
              <Globe size={15} strokeWidth={1.6} className="shrink-0 text-ink2" />
              <span className="truncate">Open {looksLikeUrl(query)} in Browser</span>
            </button>
          )}

          {/* Quick Actions (Review, Open File, Terminal, Browser, Side Question, Plugins) */}
          <div className="mt-5 space-y-0.5">
            {filteredActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={act.run}
                  className="flex h-8 w-full items-center gap-[11px] rounded-lg px-2 text-left text-[13.5px] leading-[18px] text-ink transition-colors hover:bg-hov"
                >
                  <Icon size={16} strokeWidth={1.6} className="shrink-0 text-ink3" />
                  <span className="min-w-0 flex-1 truncate">{act.label}</span>
                  {act.badge && (
                    <span className="rounded-full bg-elev px-[7px] py-px text-[11px] font-medium leading-[15px] text-ink3 tabular-nums">
                      {act.badge}
                    </span>
                  )}
                  {act.hasChevron && (
                    <ChevronRight size={14} strokeWidth={1.6} className="shrink-0 text-disabled" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Matching files when searching */}
          {matchingWorkspaceFiles.length > 0 && (
            <section className="mt-5" aria-label="Matching Files">
              <div className="mb-1 flex items-center gap-2 px-2 text-[12px] font-medium text-ink3">
                <span>Files</span>
                <span className="rounded-full bg-surface px-1.5 py-px text-[10.5px] font-medium leading-[14px] text-ink3 tabular-nums">
                  {matchingWorkspaceFiles.length}
                </span>
              </div>
              <div className="space-y-0.5">
                {matchingWorkspaceFiles.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => openWorkspacePath(f.path)}
                    title={f.path}
                    className="flex h-7 w-full items-center gap-2.5 rounded-[7px] px-2 text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                  >
                    <FileText size={15} strokeWidth={1.6} className="shrink-0 text-ink3" />
                    <span className="truncate">{f.path}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Artifacts section */}
          <section className="mt-5" aria-label="Artifacts">
            <div className="mb-1 flex items-center gap-2 px-2 text-[12px] font-medium text-ink3">
              <span>Artifacts</span>
              <span className="rounded-full bg-surface px-1.5 py-px text-[10.5px] font-medium leading-[14px] text-ink3 tabular-nums">
                {filteredArtifacts.length}
              </span>
            </div>
            {filteredArtifacts.length === 0 ? (
              <p className="px-2 py-1 text-[12.5px] text-ink3/80">No artifacts in this session yet.</p>
            ) : (
              <div className="space-y-1">
                {filteredArtifacts.slice(0, 6).map((art) => (
                  <button
                    key={art.path}
                    type="button"
                    onClick={() => openArtifactFile(art)}
                    title={art.relativePath || art.path}
                    className="flex h-7 w-full items-center gap-2.5 rounded-[7px] px-2 text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                  >
                    <FileText size={15} strokeWidth={1.6} className="shrink-0 text-ink3" />
                    <span className="truncate">{art.title}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Side Questions section */}
          <section className="mt-5" aria-label="Side Questions">
            <div className="mb-1 flex items-center gap-2 px-2 text-[12px] font-medium text-ink3">
              <span>Side Questions</span>
              <span className="rounded-full bg-surface px-1.5 py-px text-[10.5px] font-medium leading-[14px] text-ink3 tabular-nums">
                {filteredQuestions.length}
              </span>
            </div>
            {filteredQuestions.length === 0 ? (
              <p className="px-2 py-1 text-[12.5px] text-ink3/80">No side questions yet.</p>
            ) : (
              <div className="space-y-1">
                {filteredQuestions.map((sq) => (
                  <button
                    key={sq.id}
                    type="button"
                    onClick={() => openNewSideQuestion(sq)}
                    className="flex h-7 w-full items-center gap-2.5 rounded-[7px] px-2 text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                  >
                    <MessageSquarePlus size={15} strokeWidth={1.6} className="shrink-0 text-ink3" />
                    <span className="truncate">{sq.title}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Background Tasks section */}
          <section className="mt-5" aria-label="Background Tasks">
            <div className="mb-1 flex items-center gap-2 px-2 text-[12px] font-medium text-ink3">
              <span>Background Tasks</span>
              <span className="rounded-full bg-surface px-1.5 py-px text-[10.5px] font-medium leading-[14px] text-ink3 tabular-nums">
                {filteredTasks.length}
              </span>
            </div>
            {filteredTasks.length === 0 ? (
              <p className="px-2 py-1 text-[12.5px] text-ink3/80">No background tasks yet.</p>
            ) : (
              <div className="space-y-1">
                {visibleTasks.map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() =>
                      openOrFocusDynamicTab("tasks", {
                        label: tk.label.slice(0, 26),
                      })
                    }
                    title={tk.label}
                    className="flex h-7 w-full items-center gap-2.5 rounded-[7px] px-2 text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                  >
                    <TerminalIcon size={15} strokeWidth={1.6} className="shrink-0 text-ink3" />
                    <span className="truncate">{tk.label}</span>
                  </button>
                ))}
                {filteredTasks.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTasks((v) => !v)}
                    className="mt-0.5 px-2 py-0.5 text-[12px] font-medium leading-[16px] text-ink3 transition-colors hover:text-ink"
                  >
                    {showAllTasks ? "Show less" : "See all"}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      ) : activeDynamicTab.kind === "review" ? (
        <DiffTab mode={diffMode} />
      ) : activeDynamicTab.kind === "files" ? (
        <FilesTab />
      ) : activeDynamicTab.kind === "terminal" ? (
        <TerminalTab />
      ) : activeDynamicTab.kind === "browser" ? (
        <LivePreviewTab />
      ) : activeDynamicTab.kind === "tasks" ? (
        <TransparentLogsTab />
      ) : activeDynamicTab.kind === "checkpoints" ? (
        <CheckpointsTab />
      ) : activeDynamicTab.kind === "compact" ? (
        <CompactTab />
      ) : (
        <SideChatTab key={activeDynamicTab.id} />
      )}
    </aside>
  );
}
