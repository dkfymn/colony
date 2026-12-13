import { useState } from "react";
import { Folder, Plus } from "lucide-react";
import { useStore } from "../store/useStore";
import { Composer } from "./Composer";
import { Starburst } from "./Starburst";

const PROJECTS = ["my-app", "ai-short"];

const STARTERS: Array<{ label: string; prompt: string }> = [
  { label: "Inspect codebase", prompt: "Inspect codebase my-app — ringkas struktur modul dan titik masuk utamanya." },
  { label: "Fix a failing test", prompt: "Fix a failing test — jalankan test suite lalu perbaiki yang gagal." },
  { label: "Review git diff", prompt: "Review git diff saat ini dan beri komentar per file." },
  { label: "Plan a new feature", prompt: "Plan a new feature — susun rencana implementasi fitur baru secara bertahap." },
];

export function Welcome() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const setDraft = useStore((s) => s.setDraft);
  const [project, setProject] = useState("my-app");

  const fillStarter = (prompt: string) => {
    setDraft(activeSessionId, prompt);
    requestAnimationFrame(() => {
      document.getElementById("composer-textarea")?.focus();
    });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col items-center justify-center px-4 py-12 sm:px-6">
        <Starburst size={40} className="text-primary" />
        <h1 className="mt-5 text-center font-display text-[28px] font-medium leading-[1.2] tracking-[-0.02em] text-ink">
          What are we building today?
        </h1>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {PROJECTS.map((p) => {
            const selected = project === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setProject(p)}
                aria-pressed={selected}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-[12px] transition-colors ${
                  selected
                    ? "border-primary-border bg-primary-subtle text-primary"
                    : "border-line bg-surface text-ink2 hover:border-line2 hover:text-ink"
                }`}
              >
                <Folder size={13} strokeWidth={1.5} />
                {p}
              </button>
            );
          })}
          <button
            type="button"
            title="Open Folder — Fase 2"
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-dashed border-line2 px-3 text-[12px] text-ink3 transition-colors hover:text-ink2"
          >
            <Plus size={13} strokeWidth={1.5} />
            Open Folder…
          </button>
        </div>

        <div className="mt-6 w-full">
          <Composer />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {STARTERS.map((s) => (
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
