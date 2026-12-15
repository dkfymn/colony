import type { ReactNode } from "react";
import { Folder, GitBranch, Plug, Plus, Sparkles } from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { McpConfigList, SkillsConfigList } from "./ConfigLists";
import { SessionStatusDot } from "./Sidebar";

function ToolPageShell({
  title,
  subtitle,
  icon,
  children,
  actions,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[768px] px-6 pb-12 pt-16">
          <header className="mb-6 flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-elev text-ink">
              {icon}
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-[22px] leading-[26px] text-ink">{title}</h1>
              <p className="truncate text-[12.5px] leading-[17px] text-ink3">{subtitle}</p>
            </div>
            {actions ? <div className="ml-auto shrink-0">{actions}</div> : null}
          </header>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Halaman Skills penuh di canvas utama (bukan modal Pengaturan). */
export function SkillsPage() {
  const locale = useStore((s) => s.locale);
  const claudeConfig = useStore((s) => s.claudeConfig);
  const t = getLocaleStrings(locale);
  const count = claudeConfig?.skills.length ?? 0;
  return (
    <ToolPageShell
      title={t.sidebar.skills}
      subtitle={`${count} ${locale === "id" ? "skill terpasang" : "installed skills"}`}
      icon={<Sparkles size={18} strokeWidth={1.6} />}
    >
      <SkillsConfigList />
    </ToolPageShell>
  );
}

/** Halaman satu proyek di canvas utama: nama, path, branch, sesi-sesi proyek itu, dan aksi sesi baru. */
export function ProjectPage({ path }: { path: string }) {
  const locale = useStore((s) => s.locale);
  const workspaces = useStore((s) => s.workspaces);
  const sessions = useStore((s) => s.sessions);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const setActiveSession = useStore((s) => s.setActiveSession);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const newSession = useStore((s) => s.newSession);
  const t = getLocaleStrings(locale);

  const workspace = workspaces.find((w) => w.path === path);
  const name = workspace?.name ?? path.split("/").filter(Boolean).pop() ?? path;
  const projectSessions = sessions.filter((s) => s.cwd === path);

  return (
    <ToolPageShell
      title={name}
      subtitle={path}
      icon={<Folder size={18} strokeWidth={1.6} />}
      actions={
        <button
          type="button"
          onClick={() => {
            setNewSessionOptions({ cwd: path });
            void newSession(path);
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
        >
          <Plus size={15} strokeWidth={1.7} />
          <span>{t.sidebar.newSession}</span>
        </button>
      }
    >
      {workspace?.branch ? (
        <div className="mb-5 flex items-center gap-1.5 text-[12.5px] leading-[17px] text-ink3">
          <GitBranch size={13} strokeWidth={1.6} className="shrink-0" />
          <span>{workspace.branch}</span>
        </div>
      ) : null}

      <section aria-label={t.sidebar.recent}>
        <h2 className="mb-1.5 px-3 text-[11px] font-medium uppercase leading-[15px] tracking-[0.08em] text-ink3">
          {t.sidebar.recent}
        </h2>
        {projectSessions.length === 0 ? (
          <p className="px-3 py-2 text-[13.5px] leading-[18px] text-ink3">{t.sidebar.noProjectSessions}</p>
        ) : (
          <div className="space-y-0.5">
            {projectSessions.map((session) => {
              const active = session.sessionId === activeSessionId;
              return (
                <button
                  key={session.sessionId}
                  type="button"
                  onClick={() => setActiveSession(session.sessionId)}
                  title={session.title}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                    active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov hover:text-ink"
                  }`}
                >
                  <span className={`min-w-0 flex-1 truncate text-[14px] leading-[19px] ${active ? "font-medium" : ""}`}>
                    {session.title}
                  </span>
                  <span className="shrink-0 text-[12px] leading-[16px] text-ink3">{session.updatedLabel}</span>
                  <SessionStatusDot session={session} active={active} />
                </button>
              );
            })}
          </div>
        )}
      </section>
    </ToolPageShell>
  );
}

/** Halaman daftar semua proyek di canvas utama; klik baris membuka halaman proyeknya. */
export function ProjectsPage() {
  const locale = useStore((s) => s.locale);
  const workspaces = useStore((s) => s.workspaces);
  const sessions = useStore((s) => s.sessions);
  const openProjectPage = useStore((s) => s.openProjectPage);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const openFolderDialog = useStore((s) => s.openFolderDialog);
  const t = getLocaleStrings(locale);
  const count = workspaces.length;

  return (
    <ToolPageShell
      title={t.sidebar.projects}
      subtitle={`${count} ${locale === "id" ? "proyek" : "projects"}`}
      icon={<Folder size={18} strokeWidth={1.6} />}
      actions={
        <button
          type="button"
          onClick={() => void openFolderDialog()}
          title={t.sidebar.openFolder}
          aria-label={t.sidebar.openFolder}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          <Plus size={17} strokeWidth={1.7} />
        </button>
      }
    >
      {workspaces.length === 0 ? (
        <p className="px-3 py-2 text-[13.5px] leading-[18px] text-ink3">{t.sidebar.noProjects}</p>
      ) : (
        <div className="space-y-0.5" data-projects-list="true">
          {workspaces.map((ws) => {
            const sessionCount = sessions.filter((s) => s.cwd === ws.path).length;
            return (
              <button
                key={ws.path}
                type="button"
                onClick={() => {
                  setNewSessionOptions({ cwd: ws.path });
                  openProjectPage(ws.path);
                }}
                title={ws.path}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-ink2 transition-colors hover:bg-hov hover:text-ink"
              >
                <Folder size={17} strokeWidth={1.6} className="shrink-0 text-ink3" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium leading-[19px]">{ws.name}</span>
                  <span className="block truncate text-[12px] leading-[16px] text-ink3">{ws.path}</span>
                </span>
                {ws.branch ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12px] leading-[16px] text-ink3">
                    <GitBranch size={12} strokeWidth={1.6} />
                    <span className="max-w-[120px] truncate">{ws.branch}</span>
                  </span>
                ) : null}
                {sessionCount > 0 ? (
                  <span className="shrink-0 text-[12px] leading-[16px] text-ink3">
                    {sessionCount} {locale === "id" ? (sessionCount === 1 ? "sesi" : "sesi") : sessionCount === 1 ? "session" : "sessions"}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </ToolPageShell>
  );
}

/** Halaman MCP penuh di canvas utama (bukan modal Pengaturan). */
export function McpPage() {
  const locale = useStore((s) => s.locale);
  const claudeConfig = useStore((s) => s.claudeConfig);
  const t = getLocaleStrings(locale);
  const count = claudeConfig?.mcpServers.length ?? 0;
  return (
    <ToolPageShell
      title={t.sidebar.mcp}
      subtitle={`${count} MCP ${locale === "id" ? "server terkonfigurasi" : "servers configured"}`}
      icon={<Plug size={18} strokeWidth={1.6} />}
    >
      <McpConfigList />
    </ToolPageShell>
  );
}
