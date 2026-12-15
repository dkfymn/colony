import { useState } from "react";
import { ChevronDown, Folder, GitBranch } from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { Composer } from "./Composer";
import { BrandMark } from "./BrandMark";
import type { UiSession } from "../lib/transport/types";

const MAX_VISIBLE_PROJECTS = 3;

/** Waktu aktivitas terakhir sesi untuk peringkat recency proyek. */
function sessionTimestamp(session: UiSession): number {
  if (session.lastActivityAt) {
    const parsed = Date.parse(session.lastActivityAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  const label = session.updatedLabel.trim().toLowerCase().replace(/\s+ago$/, "");
  if (label === "now") return Date.now();
  const match = /^(\d+)([mhd])$/.exec(label);
  if (match) {
    const amount = Number(match[1]);
    const unitMs = match[2] === "m" ? 60_000 : match[2] === "h" ? 3_600_000 : 86_400_000;
    return Date.now() - amount * unitMs;
  }
  return Number.NEGATIVE_INFINITY;
}

export function Welcome() {
  const workspaces = useStore((s) => s.workspaces);
  const sessions = useStore((s) => s.sessions);
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const openProjectPage = useStore((s) => s.openProjectPage);
  const welcomeGreeting = useStore((s) => s.welcomeGreeting);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  const [moreOpen, setMoreOpen] = useState(false);

  const selectedCwd = newSessionOptions.cwd;

  // Tampilkan maksimal 3 proyek terbaru dipakai: proyek terpilih di depan,
  // lalu urut aktivitas sesi terakhir per cwd (tanpa sesi mengikuti urutan daftar).
  const latestByCwd = new Map<string, number>();
  for (const session of sessions) {
    const ts = sessionTimestamp(session);
    const prev = latestByCwd.get(session.cwd);
    if (prev === undefined || ts > prev) latestByCwd.set(session.cwd, ts);
  }
  const rankedWorkspaces = workspaces
    .map((ws, index) => ({ ws, index, ts: latestByCwd.get(ws.path) ?? Number.NEGATIVE_INFINITY }))
    .sort((a, b) => {
      const aSelected = selectedCwd && a.ws.path === selectedCwd ? 0 : 1;
      const bSelected = selectedCwd && b.ws.path === selectedCwd ? 0 : 1;
      if (aSelected !== bSelected) return aSelected - bSelected;
      if (a.ts !== b.ts) return b.ts - a.ts;
      return a.index - b.index;
    })
    .map((entry) => entry.ws);
  const visibleWorkspaces = rankedWorkspaces.slice(0, MAX_VISIBLE_PROJECTS);
  const overflowWorkspaces = rankedWorkspaces.slice(MAX_VISIBLE_PROJECTS);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[768px] flex-col items-center justify-center px-6 py-12">
        <BrandMark size={38} />

        {/* Kebijakan headline: selama belum ada teks greeting yang berhasil
            diambil, headline tetap Connecting. Kegagalan greeting (termasuk
            teks kosong) tidak menampilkan Offline/Retry di sini; status
            offline tetap terlihat di StatusBar. Teks yang sempat ready
            dipertahankan ditampilkan apa adanya. */}
        {welcomeGreeting.text ? (
          <h1 className="mt-4 text-center font-display text-[32px] font-normal leading-[40px] tracking-[-0.01em] text-ink">
            {welcomeGreeting.text}
          </h1>
        ) : (
          <h1 className="mt-4 animate-pulse text-center font-display text-[32px] font-normal leading-[40px] tracking-[-0.01em] text-ink3">
            {t.welcome.connectingRouter}
          </h1>
        )}

        <div className="mt-6 w-full">
          <Composer />
        </div>

        {/* Chips proyek (maks. 3 terbaru + More…) di bawah Composer, di bawah baris High */}
        {visibleWorkspaces.length > 0 && (
          <div
            data-welcome-project-chips="true"
            className="relative mt-3 flex max-w-full flex-nowrap items-center justify-center gap-1.5 overflow-visible"
          >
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
                      className="absolute bottom-full right-0 z-30 mb-1.5 max-h-[220px] w-[240px] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
                    >
                      {overflowWorkspaces.map((ws) => (
                        <button
                          key={ws.path}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setNewSessionOptions({ cwd: ws.path });
                            openProjectPage(ws.path);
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
      </div>
    </div>
  );
}
