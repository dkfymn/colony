import { useState } from "react";
import { FileText, Plug, RefreshCw, Sparkles } from "lucide-react";
import { useStore } from "../store/useStore";
import { SkillDiscoveryPanel } from "./SkillDiscoveryPanel";

function ReloadConfigButton() {
  const refreshClaudeConfig = useStore((s) => s.refreshClaudeConfig);
  const [refreshing, setRefreshing] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        setRefreshing(true);
        try {
          await refreshClaudeConfig();
        } finally {
          setRefreshing(false);
        }
      }}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-elev px-2.5 text-[12px] text-ink transition-colors hover:border-line2 hover:bg-hov"
    >
      <RefreshCw size={12} strokeWidth={1.5} className={refreshing ? "animate-spin" : undefined} />
      Muat ulang konfigurasi
    </button>
  );
}

/** Daftar skill terpasang + CLAUDE.md; dipakai rail Pengaturan dan halaman Skills. */
export function SkillsConfigList() {
  const claudeConfig = useStore((s) => s.claudeConfig);
  return (
    <div className="space-y-5">
      <SkillDiscoveryPanel />

      <div className="flex justify-end">
        <ReloadConfigButton />
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
          <Sparkles size={13} strokeWidth={1.5} className="text-ink2" />
          Skills ({claudeConfig?.skills.length ?? 0})
        </h3>
        <div className="max-h-[200px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {claudeConfig && claudeConfig.skills.length > 0 ? (
            claudeConfig.skills.map((sk) => (
              <div key={sk.path} className="flex items-center gap-2 bg-surface px-3 py-2">
                <span className="font-mono text-[12px] font-medium text-ink">{sk.name}</span>
                <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink3">{sk.scope}</span>
                <span className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-ink3">
                  {sk.path}
                </span>
              </div>
            ))
          ) : (
            <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">
              Belum ada skill ditemukan di ~/.claude/skills atau .claude/skills proyek.
            </p>
          )}
        </div>
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
          <FileText size={13} strokeWidth={1.5} className="text-ink2" />
          Instruksi CLAUDE.md ({claudeConfig?.claudeMdFiles.length ?? 0})
        </h3>
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {claudeConfig && claudeConfig.claudeMdFiles.length > 0 ? (
            claudeConfig.claudeMdFiles.map((file) => (
              <div key={file} className="bg-surface px-3 py-2 font-mono text-[11px] text-ink2">
                {file}
              </div>
            ))
          ) : (
            <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">
              Tidak ada CLAUDE.md aktif di proyek saat ini maupun ~/.claude/.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Daftar MCP server terkonfigurasi; dipakai rail Pengaturan dan halaman MCP. */
export function McpConfigList() {
  const claudeConfig = useStore((s) => s.claudeConfig);
  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <ReloadConfigButton />
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink2">
          <Plug size={13} strokeWidth={1.5} className="text-ink2" />
          MCP Servers ({claudeConfig?.mcpServers.length ?? 0})
        </h3>
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {claudeConfig && claudeConfig.mcpServers.length > 0 ? (
            claudeConfig.mcpServers.map((srv) => (
              <div key={`${srv.scope}:${srv.name}`} className="flex items-center gap-2 bg-surface px-3 py-2">
                <span className="font-mono text-[12px] font-medium text-ink">{srv.name}</span>
                <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink3">{srv.scope}</span>
                <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-ink3">
                  {srv.url ?? srv.command ?? "configured"}
                </span>
              </div>
            ))
          ) : (
            <p className="bg-surface px-3 py-2.5 text-[12px] text-ink3">
              Tidak ada MCP server terdeteksi di ~/.claude/settings.json atau ~/.claude.json.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
