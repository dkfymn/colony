import { useState } from "react";
import { ChevronDown, Folder, GitBranch } from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { projectLabel } from "../lib/transport/types";
import { Composer } from "./Composer";
import { Starburst } from "./Starburst";

const MAX_VISIBLE_PROJECTS = 4;

export function Welcome() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const workspaces = useStore((s) => s.workspaces);
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const setDraft = useStore((s) => s.setDraft);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  const [moreOpen, setMoreOpen] = useState(false);

  const selectedCwd = newSessionOptions.cwd;
  const currentProjectName = selectedCwd ? projectLabel(selectedCwd) : "this project";
  const draftKey = activeSessionId || "__welcome__";

  const starters: Array<{ label: string; prompt: string }> =
    locale === "id"
      ? [
          {
            label: "Eksplorasi codebase",
            prompt: `Petakan struktur modul utama dan titik masuk di ${currentProjectName}.`,
          },
          {
            label: "Perbaiki test gagal",
            prompt: "Jalankan test suite proyek ini lalu bantu perbaiki test yang gagal.",
          },
          {
            label: "Tinjau git diff",
            prompt: "Tinjau git diff saat ini di workspace dan beri catatan perubahan per file.",
          },
          {
            label: "Rencanakan fitur",
            prompt: "Susun rencana implementasi fitur baru secara bertahap sebelum menulis kode.",
          },
        ]
      : [
          {
            label: "Inspect codebase",
            prompt: `Inspect ${currentProjectName} — summarize the main modules and entry points.`,
          },
          {
            label: "Fix a failing test",
            prompt: "Run the project test suite and help fix any failing tests.",
          },
          {
            label: "Review git diff",
            prompt: "Review the current git diff in the workspace and summarize changes per file.",
          },
          {
            label: "Plan a new feature",
            prompt: "Create a step-by-step implementation plan before writing any code.",
          },
        ];

  const fillStarter = (prompt: string) => {
    setDraft(draftKey, prompt);
    requestAnimationFrame(() => {
      document.getElementById("composer-textarea")?.focus();
    });
  };

  // Keep selected project visible in primary row (max 4 chips)
  const visibleWorkspaces = (() => {
    const base = workspaces.slice(0, MAX_VISIBLE_PROJECTS);
    if (selectedCwd && !base.some((w) => w.path === selectedCwd)) {
      const chosen = workspaces.find((w) => w.path === selectedCwd);
      if (chosen) {
        return [chosen, ...base.slice(0, MAX_VISIBLE_PROJECTS - 1)];
      }
    }
    return base;
  })();
  const overflowWorkspaces = workspaces.filter(
    (w) => !visibleWorkspaces.some((v) => v.path === w.path),
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[768px] flex-col items-center justify-center px-6 py-12">
        <Starburst size={32} className="text-primary" />
        <h1 className="mt-4 text-center font-display text-[32px] font-normal leading-[40px] tracking-[-0.01em] text-ink">
          {t.welcome.greeting}
        </h1>

        {/* Single row of project chips (max 4 + More…) */}
        {visibleWorkspaces.length > 0 && (
          <div className="relative mt-6 flex max-w-full flex-nowrap items-center justify-center gap-1.5 overflow-visible">
            {visibleWorkspaces.map((ws) => {
              const selected = selectedCwd === ws.path;
              return (
                <button
                  key={ws.path}
                  type="button"
                  onClick={() => setNewSessionOptions({ cwd: ws.path })}
                  aria-pressed={selected}
                  title={ws.path}
                  className={`inline-flex h-8 max-w-[165px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] transition-colors ${
                    selected
                      ? "border-line2 bg-elev font-medium text-ink"
                      : "border-line bg-surface text-ink2 hover:bg-hov hover:text-ink"
                  }`}
                >
                  <Folder size={13} strokeWidth={1.5} className="shrink-0" />
                  <span className="truncate">{ws.name}</span>
                  {ws.branch && (
                    <span className="hidden shrink-0 items-center gap-0.5 font-mono text-[11px] opacity-75 sm:inline-flex">
                      <GitBranch size={10} strokeWidth={1.5} />
                      <span className="max-w-[54px] truncate">{ws.branch}</span>
                    </span>
                  )}
                </button>
              );
            })}

            {overflowWorkspaces.length > 0 && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-expanded={moreOpen}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                >
                  <span>{t.welcome.moreProjects}</span>
                  <ChevronDown size={12} strokeWidth={1.5} />
                </button>
                {moreOpen && (
                  <>
                    <button
                      type="button"
                      aria-hidden="true"
                      tabIndex={-1}
                      onClick={() => setMoreOpen(false)}
                      className="fixed inset-0 z-20 cursor-default"
                    />
                    <div
                      role="menu"
                      className="absolute right-0 top-full z-30 mt-1.5 max-h-[220px] w-[240px] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
                    >
                      {overflowWorkspaces.map((ws) => (
                        <button
                          key={ws.path}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setNewSessionOptions({ cwd: ws.path });
                            setMoreOpen(false);
                          }}
                          title={ws.path}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-ink2 hover:bg-hov hover:text-ink"
                        >
                          <Folder size={13} strokeWidth={1.5} className="shrink-0 text-ink3" />
                          <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <div className="mt-6 w-full">
          <Composer />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {starters.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => fillStarter(s.prompt)}
              className="rounded-full border border-line bg-transparent px-3 py-1.5 text-[12px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
