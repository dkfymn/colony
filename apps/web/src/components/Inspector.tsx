import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Paperclip,
  Plus,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { useStore, type InspectorTab } from "../store/useStore";

/* ------------------------------------------------------------------ */
/* Data mock diff                                                      */
/* ------------------------------------------------------------------ */

interface DiffLine {
  type: "add" | "del" | "ctx";
  oldNo?: number;
  newNo?: number;
  text: string;
}

interface ChangedFile {
  path: string;
  status: "M" | "A";
  add: number;
  del: number;
  lines: DiffLine[];
}

const CHANGED_FILES: ChangedFile[] = [
  {
    path: "src/routes/auth.ts",
    status: "M",
    add: 24,
    del: 6,
    lines: [
      { type: "ctx", oldNo: 38, newNo: 38, text: "  const raw = c.req.header('Authorization');" },
      { type: "ctx", oldNo: 39, newNo: 39, text: "  const token = raw?.replace('Bearer ', '');" },
      { type: "ctx", oldNo: 40, newNo: 40, text: "  const payload = decode(token);" },
      { type: "del", oldNo: 41, text: "- return verifyLegacy(payload);" },
      { type: "add", newNo: 41, text: "+ const ok = verifyV2(payload);" },
      { type: "add", newNo: 42, text: "+ if (!ok) throw new AuthError('expired');" },
      { type: "add", newNo: 43, text: "+ logRefresh({ exp: payload.exp, at: Date.now() });" },
      { type: "ctx", oldNo: 42, newNo: 44, text: "  return c.json({ ok: true });" },
    ],
  },
  {
    path: "src/lib/jwt.ts",
    status: "M",
    add: 18,
    del: 2,
    lines: [
      { type: "ctx", oldNo: 10, newNo: 10, text: "export function verifyV2(payload) {" },
      { type: "del", oldNo: 11, text: "-   return legacyCheck(payload);" },
      { type: "add", newNo: 11, text: "+   if (payload.exp < Date.now() / 1000) return false;" },
      { type: "add", newNo: 12, text: "+   return checkSignature(payload);" },
      { type: "ctx", oldNo: 12, newNo: 13, text: "}" },
    ],
  },
  {
    path: "src/tests/auth.spec.ts",
    status: "A",
    add: 64,
    del: 0,
    lines: [
      { type: "add", newNo: 1, text: "+ import { describe, it, expect } from 'vitest';" },
      { type: "add", newNo: 2, text: "+ describe('auth refresh', () => {" },
      { type: "add", newNo: 3, text: "+   it('rejects expired token', () => {" },
      { type: "add", newNo: 4, text: "+     expect(() => refresh(expired)).toThrow(AuthError);" },
      { type: "add", newNo: 5, text: "+   });" },
      { type: "add", newNo: 6, text: "+ });" },
    ],
  },
  {
    path: "package.json",
    status: "M",
    add: 1,
    del: 0,
    lines: [
      { type: "ctx", oldNo: 5, newNo: 5, text: '    "test": "vitest run"' },
      { type: "add", newNo: 6, text: '+   "test:auth": "vitest run src/tests/auth.spec.ts",' },
      { type: "ctx", oldNo: 6, newNo: 7, text: '    "dev": "vite"' },
    ],
  },
];

function DiffTab({ mode }: { mode: "unified" | "split" }) {
  const addUserMessage = useStore((s) => s.addUserMessage);
  const [selectedPath, setSelectedPath] = useState(CHANGED_FILES[0].path);
  const [commentLine, setCommentLine] = useState<number | null>(null);
  const [commentText, setCommentText] = useState("");

  const file = CHANGED_FILES.find((f) => f.path === selectedPath) ?? CHANGED_FILES[0];

  const sendComment = (newNo: number) => {
    const text = commentText.trim();
    if (!text) return;
    addUserMessage(`Review ${file.path}:${newNo} — ${text}`);
    setCommentText("");
    setCommentLine(null);
  };

  const commentBox = (newNo: number) => (
    <div className="mx-3 my-2 rounded-lg border border-line2 bg-surface p-2.5">
      <label className="font-mono text-[11px] text-ink3" htmlFor={`diff-comment-${newNo}`}>
        Comment on line {newNo}:
      </label>
      <textarea
        id={`diff-comment-${newNo}`}
        autoFocus
        value={commentText}
        onChange={(e) => setCommentText(e.target.value)}
        placeholder="Tulis komentar review untuk Claude…"
        className="mt-1.5 min-h-[52px] w-full resize-y rounded-md border border-line bg-well px-2 py-1.5 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Daftar file berubah */}
      <div className="max-h-[180px] shrink-0 overflow-y-auto border-b border-line px-2 py-2">
        <div className="flex items-center px-1 pb-1">
          <span className="flex-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink3">
            Changed files ({CHANGED_FILES.length})
          </span>
          <button type="button" title="Stage all — Fase 2" className="px-1.5 py-0.5 text-[11px] text-ink3 transition-colors hover:text-ink2">
            Stage All
          </button>
          <button type="button" title="Revert — Fase 2" className="px-1.5 py-0.5 text-[11px] text-ink3 transition-colors hover:text-danger">
            Revert
          </button>
        </div>
        <div className="space-y-0.5">
          {CHANGED_FILES.map((f) => {
            const active = f.path === selectedPath;
            return (
              <button
                key={f.path}
                type="button"
                onClick={() => {
                  setSelectedPath(f.path);
                  setCommentLine(null);
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-mono text-[12px] transition-colors ${
                  active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
                }`}
              >
                <span className={`w-4 shrink-0 text-center font-sans text-[11px] font-semibold ${f.status === "A" ? "text-add-text" : "text-warning"}`}>
                  {f.status}
                </span>
                <span className="min-w-0 flex-1 truncate">{f.path}</span>
                <span className="shrink-0 text-add-text">+{f.add}</span>
                <span className="shrink-0 text-del-text">−{f.del}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-bar aksi file */}
      <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-line px-3">
        <FileDiffIcon />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">{file.path}</span>
        <button
          type="button"
          title="Copy path"
          onClick={() => void navigator.clipboard?.writeText(file.path).catch(() => undefined)}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink2"
        >
          <Copy size={11} strokeWidth={1.5} /> Copy Path
        </button>
        <button type="button" title="Revert file — Fase 2" className="rounded-md px-1.5 py-1 text-[11px] text-ink3 transition-colors hover:text-danger">
          Revert
        </button>
      </div>

      {/* Viewport diff */}
      <div className="min-h-0 flex-1 overflow-auto bg-well py-1">
        {mode === "unified" ? (
          <div>
            {file.lines.map((line, idx) => {
              const bg = line.type === "add" ? "bg-add-bg text-add-text" : line.type === "del" ? "bg-del-bg text-del-text" : "text-ink2";
              return (
                <div key={idx}>
                  <div className={`group relative flex font-mono text-[12px] leading-[1.55] ${bg}`}>
                    <span className="w-10 shrink-0 select-none pr-2 text-right text-ink3">{line.oldNo ?? ""}</span>
                    <span className="w-10 shrink-0 select-none pr-2 text-right text-ink3">{line.newNo ?? ""}</span>
                    <span className="w-4 shrink-0 text-center select-none">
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
          <SplitDiff file={file} onComment={(newNo) => {
            setCommentLine(newNo);
            setCommentText("");
          }} />
        )}
        {mode === "split" && commentLine !== null && (
          <div className="pb-2">{commentBox(commentLine)}</div>
        )}
      </div>
    </div>
  );
}

function FileDiffIcon() {
  return <FileText size={13} strokeWidth={1.5} className="shrink-0 text-ink3" />;
}

function SplitDiff({ file, onComment }: { file: ChangedFile; onComment: (newNo: number) => void }) {
  const left = file.lines.filter((l) => l.type !== "add");
  const right = file.lines.filter((l) => l.type !== "del");
  const rows = Math.max(left.length, right.length);
  return (
    <div className="grid grid-cols-2">
      {[left, right].map((col, side) => (
        <div key={side} className={side === 0 ? "border-r border-line" : undefined}>
          {Array.from({ length: rows }).map((_, i) => {
            const line = col[i];
            if (!line) return <div key={i} className="h-[19px]" />;
            const bg =
              line.type === "add" ? "bg-add-bg text-add-text" : line.type === "del" ? "bg-del-bg text-del-text" : "text-ink2";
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
  );
}

/* ------------------------------------------------------------------ */
/* Tab Files                                                           */
/* ------------------------------------------------------------------ */

interface TreeNode {
  name: string;
  path: string;
  type: "dir" | "file";
  badge?: "M" | "A";
  children?: TreeNode[];
}

const FILE_TREE: TreeNode[] = [
  {
    name: "src",
    path: "src",
    type: "dir",
    children: [
      {
        name: "routes",
        path: "src/routes",
        type: "dir",
        children: [
          { name: "auth.ts", path: "src/routes/auth.ts", type: "file", badge: "M" },
          { name: "sessions.ts", path: "src/routes/sessions.ts", type: "file" },
          { name: "oauth.ts", path: "src/routes/oauth.ts", type: "file" },
        ],
      },
      {
        name: "lib",
        path: "src/lib",
        type: "dir",
        children: [
          { name: "jwt.ts", path: "src/lib/jwt.ts", type: "file", badge: "M" },
          { name: "db.ts", path: "src/lib/db.ts", type: "file" },
        ],
      },
      {
        name: "tests",
        path: "src/tests",
        type: "dir",
        children: [{ name: "auth.spec.ts", path: "src/tests/auth.spec.ts", type: "file", badge: "A" }],
      },
    ],
  },
  { name: "package.json", path: "package.json", type: "file", badge: "M" },
  { name: "DESIGN.md", path: "DESIGN.md", type: "file" },
];

const FILE_CONTENTS: Record<string, string[]> = {
  "src/routes/auth.ts": [
    "import { Hono } from 'hono';",
    "import { verifyV2 } from '../lib/jwt';",
    "",
    "export const auth = new Hono();",
    "",
    "auth.post('/refresh', async (c) => {",
    "  const raw = c.req.header('Authorization');",
    "  const token = raw?.replace('Bearer ', '');",
    "  const payload = decode(token);",
    "  const ok = verifyV2(payload);",
    "  if (!ok) throw new AuthError('expired');",
    "  logRefresh({ exp: payload.exp, at: Date.now() });",
    "  return c.json({ ok: true });",
    "});",
  ],
  "src/lib/jwt.ts": [
    "export function verifyV2(payload) {",
    "  if (payload.exp < Date.now() / 1000) return false;",
    "  return checkSignature(payload);",
    "}",
    "",
    "function checkSignature(payload) {",
    "  // mock Fase 1 — verifikasi nyata di backend",
    "  return Boolean(payload?.sub);",
    "}",
  ],
  "src/tests/auth.spec.ts": [
    "import { describe, it, expect } from 'vitest';",
    "",
    "describe('auth refresh', () => {",
    "  it('rejects expired token', () => {",
    "    expect(() => refresh(expired)).toThrow(AuthError);",
    "  });",
    "});",
  ],
  "package.json": [
    "{",
    '  "name": "my-app",',
    '  "scripts": {',
    '    "test": "vitest run",',
    '    "test:auth": "vitest run src/tests/auth.spec.ts",',
    '    "dev": "vite"',
    "  }",
    "}",
  ],
};

function flattenFiles(nodes: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.type === "file") out.push(n);
    if (n.children) out.push(...flattenFiles(n.children));
  }
  return out;
}

function FilesTab() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const addAttachment = useStore((s) => s.addAttachment);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("src/routes/auth.ts");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ src: true, "src/routes": true });

  const q = filter.trim().toLowerCase();
  const flat = useMemo(() => flattenFiles(FILE_TREE).filter((f) => f.path.toLowerCase().includes(q)), [q]);
  const content = FILE_CONTENTS[selected] ?? [
    `// ${selected}`,
    "// Viewer mock Fase 1 — isi file nyata dimuat backend pada Fase 2.",
  ];

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const pad = { paddingLeft: `${8 + depth * 14}px` };
    if (node.type === "dir") {
      const open = expanded[node.path] ?? false;
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => setExpanded((e) => ({ ...e, [node.path]: !e[node.path] }))}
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
    const active = selected === node.path;
    return (
      <button
        key={node.path}
        type="button"
        onClick={() => setSelected(node.path)}
        style={pad}
        className={`flex h-7 w-full items-center gap-1.5 rounded-md pl-[26px] pr-2 text-left font-mono text-[12px] transition-colors ${
          active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
        }`}
      >
        <FileText size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
        <span className="min-w-0 flex-1 truncate">{node.name}</span>
        {node.badge && (
          <span
            className={`shrink-0 font-sans text-[10px] font-semibold ${
              node.badge === "A" ? "text-add-text" : "text-warning"
            }`}
          >
            {node.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line px-3 py-2">
        <div className="relative">
          <Search size={13} strokeWidth={1.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink3" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter files…"
            aria-label="Filter files"
            className="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-2.5 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
          />
        </div>
      </div>

      <div className="h-[38%] shrink-0 overflow-y-auto border-b border-line px-1.5 py-1.5">
        {q ? (
          flat.length ? (
            flat.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setSelected(f.path)}
                className={`flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left font-mono text-[12px] transition-colors ${
                  selected === f.path ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
                }`}
              >
                <FileText size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
                <span className="min-w-0 flex-1 truncate">{f.path}</span>
                {f.badge && (
                  <span className={`text-[10px] font-semibold ${f.badge === "A" ? "text-add-text" : "text-warning"}`}>
                    {f.badge}
                  </span>
                )}
              </button>
            ))
          ) : (
            <p className="px-2 py-3 text-[12px] text-ink3">Tidak ada file cocok.</p>
          )
        ) : (
          FILE_TREE.map((n) => renderNode(n, 0))
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-line px-3">
          <FileCode2 size={13} strokeWidth={1.5} className="shrink-0 text-ink3" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink2">{selected}</span>
          <button
            type="button"
            title="Copy path"
            onClick={() => void navigator.clipboard?.writeText(selected).catch(() => undefined)}
            aria-label="Copy path"
            className="grid h-6 w-6 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink2"
          >
            <Copy size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => addAttachment(activeSessionId, `@${selected}`)}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-elev px-2 py-1 text-[11px] text-ink2 transition-colors hover:border-primary-border hover:text-primary"
          >
            <Paperclip size={11} strokeWidth={1.5} />
            @ Attach to Chat
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-well py-2">
          {content.map((line, i) => (
            <div key={i} className="flex font-mono text-[12px] leading-[1.6]">
              <span className="w-10 shrink-0 select-none pr-3 text-right text-ink3">{i + 1}</span>
              <span className="whitespace-pre text-ink2">{line || " "}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab Terminal (placeholder Fase 1)                                   */
/* ------------------------------------------------------------------ */

function TerminalTab() {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-well">
      <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-line bg-side px-3">
        <Terminal size={13} strokeWidth={1.5} className="text-ink3" />
        <span className="font-mono text-[11px] text-ink2">zsh · my-app</span>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" title="Clear — Fase 2" className="cursor-not-allowed rounded-md px-2 py-1 text-[11px] text-ink3 opacity-60">
            Clear
          </button>
          <button type="button" title="Kill — Fase 2" className="cursor-not-allowed rounded-md px-2 py-1 text-[11px] text-ink3 opacity-60">
            Kill
          </button>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 font-mono text-[12px] leading-[1.8]">
        <p className="text-ink2">
          <span className="text-success">➜</span> <span className="text-info">my-app</span>{" "}
          <span className="text-ink3">git:(</span>
          <span className="text-primary">fix-auth</span>
          <span className="text-ink3">)</span> npm test -- auth.spec.ts
        </p>
        <p className="text-add-text">PASS src/tests/auth.spec.ts (3 test)</p>
        <p className="text-ink3">Duration 1.84s · exit 0</p>
        <p className="mt-1 text-ink2">
          <span className="text-success">➜</span> <span className="text-info">my-app</span>{" "}
          <span className="text-ink3">git:(</span>
          <span className="text-primary">fix-auth</span>
          <span className="text-ink3">)</span>{" "}
          <span className="inline-block h-[14px] w-[7px] translate-y-[2px] bg-primary" aria-hidden="true" />
        </p>
        <div className="mt-5 rounded-lg border border-warning bg-warning-bg px-3 py-2.5 font-sans text-[11px] leading-relaxed text-warning">
          Terminal terintegrasi (xterm.js + node-pty) masuk Fase 2. Panel ini placeholder Fase 1 —
          tidak ada shell yang terpasang. Gunakan terminal sistem untuk saat ini.
        </div>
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
];

export function Inspector() {
  const tab = useStore((s) => s.inspectorTab);
  const setTab = useStore((s) => s.setInspectorTab);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  // Mode diff diangkat ke sini agar toggle di header terlihat di semua state DiffTab.
  const [diffMode, setDiffMode] = useState<"unified" | "split">("unified");

  return (
    <div className="flex h-full w-[420px] max-w-[92vw] shrink-0 flex-col bg-well">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-side px-2">
        <div className="flex items-center" role="tablist" aria-label="Inspector tabs">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`relative h-10 px-2.5 text-[12px] transition-colors ${
                  active ? "font-semibold text-ink" : "text-ink3 hover:text-ink2"
                }`}
              >
                {t.label}
                {t.id === "diff" && (
                  <span className="ml-1 rounded-full bg-primary px-1.5 py-px font-mono text-[10px] font-semibold leading-4 text-on-primary">
                    {CHANGED_FILES.length}
                  </span>
                )}
                {active && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-primary" />}
              </button>
            );
          })}
        </div>
        <div className="flex-1" />
        {tab === "diff" && (
          <div className="flex items-center rounded-lg border border-line bg-elev p-0.5" aria-label="Mode diff">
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
          title="Tutup inspector"
          aria-label="Tutup inspector"
          className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>

      {tab === "diff" && <DiffTab mode={diffMode} />}
      {tab === "files" && <FilesTab />}
      {tab === "terminal" && <TerminalTab />}
    </div>
  );
}
