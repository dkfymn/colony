import { Folder, GitBranch, Plus } from "lucide-react";
import { useStore } from "../store/useStore";
import { projectLabel } from "../lib/transport/types";
import { Composer } from "./Composer";
import { Starburst } from "./Starburst";

export function Welcome() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const workspaces = useStore((s) => s.workspaces);
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const openFolderDialog = useStore((s) => s.openFolderDialog);
  const setDraft = useStore((s) => s.setDraft);

  const selectedCwd = newSessionOptions.cwd;
  const currentProjectName = selectedCwd ? projectLabel(selectedCwd) : "proyek ini";
  const draftKey = activeSessionId || "__welcome__";

  const starters: Array<{ label: string; prompt: string }> = [
    {
      label: "Inspect codebase",
      prompt: `Inspect codebase ${currentProjectName} — ringkas struktur modul dan titik masuk utamanya.`,
    },
    {
      label: "Fix a failing test",
      prompt: "Jalankan test suite proyek ini lalu bantu perbaiki test yang gagal.",
    },
    {
      label: "Review git diff",
      prompt: "Review git diff saat ini di workspace dan beri catatan perubahan per file.",
    },
    {
      label: "Plan a new feature",
      prompt: "Susun rencana implementasi fitur baru secara bertahap sebelum menulis kode.",
    },
  ];

  const fillStarter = (prompt: string) => {
    setDraft(draftKey, prompt);
    requestAnimationFrame(() => {
      document.getElementById("composer-textarea")?.focus();
    });
  };

  const visibleWorkspaces = workspaces.slice(0, 6);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col items-center justify-center px-4 py-12 sm:px-6">
        <Starburst size={40} className="text-primary" />
        <h1 className="mt-5 text-center font-display text-[28px] font-medium leading-[1.2] tracking-[-0.02em] text-ink">
          What are we building today?
        </h1>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {visibleWorkspaces.map((ws) => {
            const selected = selectedCwd === ws.path;
            return (
              <button
                key={ws.path}
                type="button"
                onClick={() => setNewSessionOptions({ cwd: ws.path })}
                aria-pressed={selected}
                title={ws.path}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-[12px] transition-colors ${
                  selected
                    ? "border-primary-border bg-primary-subtle text-primary"
                    : "border-line bg-surface text-ink2 hover:border-line2 hover:text-ink"
                }`}
              >
                <Folder size={13} strokeWidth={1.5} />
                <span>{ws.name}</span>
                {ws.branch && (
                  <span className="inline-flex items-center gap-0.5 font-mono text-[10px] opacity-75">
                    <GitBranch size={10} strokeWidth={1.5} />
                    {ws.branch}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => void openFolderDialog()}
            title="Pilih folder proyek dari komputer Anda"
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-dashed border-line2 px-3 text-[12px] text-ink2 transition-colors hover:border-primary-border hover:text-primary"
          >
            <Plus size={13} strokeWidth={1.5} />
            Open Folder…
          </button>
        </div>

        <div className="mt-6 w-full">
          <Composer />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {starters.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => fillStarter(s.prompt)}
              className="rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] text-ink2 transition-colors hover:border-primary-border hover:text-ink"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
