import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  History,
  Loader2,
  Minus,
  Paperclip,
  Plus,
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
import { client, useStore, type InspectorTab } from "../store/useStore";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type { FileTreeNode, GitChangedFile } from "../lib/transport/types";
import { LivePreviewTab } from "./LivePreviewTab";
import { SideChatTab } from "./SideChatTab";
import { TransparentLogsTab } from "./TransparentLogsTab";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function useActiveCwd(): string {
  return useStore((s) => {
    const active = s.sessions.find((x) => x.sessionId === s.activeSessionId);
    return active?.cwd || s.newSessionOptions.cwd || s.workspaces[0]?.path || "";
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
          <span className="flex-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink3">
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

  if (!activeCwd) {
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
/* Inspector shell                                                     */
/* ------------------------------------------------------------------ */

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: "diff", label: "Diff" },
  { id: "files", label: "Files" },
  { id: "terminal", label: "Terminal" },
  { id: "preview", label: "Preview" },
  { id: "logs", label: "Logs" },
  { id: "checkpoints", label: "Undo" },
  { id: "chat", label: "Chat" },
];

export function Inspector() {
  const tab = useStore((s) => s.inspectorTab);
  const setTab = useStore((s) => s.setInspectorTab);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const changedCount = useStore((s) => s.gitStatus?.files.length ?? 0);
  const checkpointCount = useStore((s) => s.checkpoints.length);
  const [diffMode, setDiffMode] = useState<"unified" | "split">("unified");
  const changedBadge = changedCount > 99 ? "99+" : String(changedCount);

  return (
    <aside
      aria-label="Side panel"
      className="flex h-full w-[460px] max-w-[92vw] shrink-0 flex-col bg-well"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-side px-2">
        <div className="flex min-w-0 flex-1 items-center overflow-x-auto" role="tablist" aria-label="Side panel tabs">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`relative h-10 shrink-0 px-2 text-[11.5px] transition-colors ${
                  active ? "font-semibold text-ink" : "text-ink3 hover:text-ink2"
                }`}
              >
                {t.label}
                {t.id === "diff" && changedCount > 0 && (
                  <span className="ml-1 rounded-full bg-elev px-1.5 py-px font-mono text-[10px] font-medium leading-4 text-ink2 tabular-nums">
                    {changedBadge}
                  </span>
                )}
                {t.id === "checkpoints" && checkpointCount > 0 && (
                  <span className="ml-1 rounded-full bg-elev px-1.5 py-px font-mono text-[10px] font-medium leading-4 text-ink2 tabular-nums">
                    {checkpointCount}
                  </span>
                )}
                {active && <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-ink2" />}
              </button>
            );
          })}
        </div>
        {tab === "diff" && (
          <div className="flex items-center rounded-lg border border-line bg-elev p-0.5" aria-label="Diff mode">
            {(["unified", "split"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDiffMode(m)}
                aria-pressed={diffMode === m}
                className={`h-6 rounded-md px-2 text-[11px] capitalize transition-colors ${
                  diffMode === m ? "bg-surface font-semibold text-ink" : "text-ink3 hover:text-ink2"
                }`}
              >
                {m === "unified" ? "Unified" : "Split"}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setInspectorOpen(false)}
          title="Close side panel (Ctrl+Shift+B)"
          aria-label="Close side panel"
          className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>

      {tab === "diff" && <DiffTab mode={diffMode} />}
      {tab === "files" && <FilesTab />}
      {tab === "terminal" && <TerminalTab />}
      {tab === "preview" && <LivePreviewTab />}
      {tab === "logs" && <TransparentLogsTab />}
      {tab === "checkpoints" && <CheckpointsTab />}
      {tab === "chat" && <SideChatTab />}
    </aside>
  );
}
