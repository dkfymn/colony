import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
} from "lucide-react";
import { useStore } from "../store/useStore";
import type { QuarantinedSkillRecord, SkillScanReport } from "../lib/transport/types";

function verdictBadgeClass(verdict: SkillScanReport["verdict"]): string {
  if (verdict === "clean") return "border-success/40 bg-success-bg text-success";
  if (verdict === "warn") return "border-warning/40 bg-warning-bg text-warning";
  return "border-danger/40 bg-danger-bg text-danger";
}

function severityPillClass(sev: string): string {
  const s = sev.toLowerCase();
  if (s === "critical" || s === "high") return "bg-danger-bg text-danger";
  if (s === "medium") return "bg-warning-bg text-warning";
  return "bg-elev text-ink2";
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function QuarantineCard({ rec }: { rec: QuarantinedSkillRecord }) {
  const activateQuarantinedSkill = useStore((s) => s.activateQuarantinedSkill);
  const rescanQuarantinedSkill = useStore((s) => s.rescanQuarantinedSkill);
  const removeQuarantinedSkill = useStore((s) => s.removeQuarantinedSkill);
  const loading = useStore((s) => s.skillDiscoveryLoading);

  const [scope, setScope] = useState<"project" | "global">("project");
  const [approvedScripts, setApprovedScripts] = useState(false);
  const [showScripts, setShowScripts] = useState(false);
  const [overrideBlock, setOverrideBlock] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const report = rec.scanReport;
  const allFindings = [
    ...(report?.findings ?? []),
    ...(report?.defenseInDepthFindings ?? []),
  ];
  const needsScriptApproval = Boolean(
    rec.scriptFiles.length > 0 || report?.hasExecutableScripts,
  );
  const isFailed = !rec.scanned || !report || !report.executionSuccessful || report.stage === "failed";
  const isBlocked = report?.verdict === "block";

  const canActivate =
    !isFailed &&
    (!needsScriptApproval || approvedScripts) &&
    (!isBlocked || (overrideBlock && overrideReason.trim().length >= 4));

  return (
    <div className="rounded-lg border border-line2 bg-surface p-3 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono font-semibold text-ink">{rec.name}</span>
        <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3">
          {rec.repoFullName}@{rec.commitSha.slice(0, 8)}
        </span>
        <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink2">
          trust: {rec.trustLevel}
        </span>
        {report && (
          <>
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${verdictBadgeClass(report.verdict)}`}
            >
              {report.verdict} · {report.riskScore}/100
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] ${
                report.stage === "full"
                  ? "bg-success-bg text-success"
                  : report.stage === "static-only"
                    ? "bg-warning-bg text-warning"
                    : "bg-danger-bg text-danger"
              }`}
            >
              {report.stage}
            </span>
          </>
        )}
        <div className="flex-1" />
        <button
          type="button"
          disabled={loading}
          onClick={() => void rescanQuarantinedSkill(rec.quarantineId)}
          className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10px] text-ink2 hover:text-ink disabled:opacity-50"
        >
          <RefreshCw size={10} />
          Pindai Ulang
        </button>
        <button
          type="button"
          onClick={() => void removeQuarantinedSkill(rec.quarantineId)}
          className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10px] text-ink3 hover:text-danger"
        >
          <Trash2 size={10} />
          Buang
        </button>
      </div>

      {/* Info ringkas laporan scan */}
      {report ? (
        <div className="mt-1.5 space-y-1 text-[10.5px] text-ink3">
          <div>
            Scanner: NVIDIA SkillSpector <span className="font-mono">v{report.toolVersion}</span> · hash{" "}
            <span className="font-mono">{report.contentHash.slice(0, 12)}</span> · file ({rec.files.length}):{" "}
            <span className="font-mono">{rec.files.slice(0, 6).join(", ")}</span>
            {rec.files.length > 6 ? ` +${rec.files.length - 6}` : ""}
          </div>
          {report.stage === "static-only" && (
            <div className="rounded border border-warning/40 bg-warning-bg px-2 py-1 text-warning">
              Hasil hanya <span className="font-semibold">static-only</span> (tahap evaluasi LLM tidak
              tersedia{report.llmError ? `: ${report.llmError}` : ""}). Auto-install dinonaktifkan; perlu
              persetujuan manual.
            </div>
          )}
          {report.licenseWarning && (
            <div className="rounded border border-warning/40 bg-warning-bg px-2 py-1 text-warning">
              {report.licenseWarning}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-1.5 rounded border border-danger/40 bg-danger-bg px-2 py-1 text-[10.5px] text-danger">
          Belum dipindai oleh NVIDIA SkillSpector. Aktivasi diblokir hingga pemindaian selesai.
        </div>
      )}

      {/* Daftar temuan keamanan teratas */}
      {allFindings.length > 0 && (
        <div className="mt-2 space-y-1 rounded-md border border-line bg-well p-2">
          <div className="text-[10.5px] font-semibold text-ink2">
            Temuan Keamanan ({allFindings.length})
          </div>
          {allFindings.slice(0, 6).map((f, idx) => (
            <div
              key={`${f.ruleId}-${idx}`}
              className="flex items-start gap-2 rounded bg-surface px-2 py-1 text-[10.5px]"
            >
              <span
                className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${severityPillClass(f.severity)}`}
              >
                {f.severity}
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-ink">
                  [{f.ruleId}] {f.title}
                  {f.filePath ? (
                    <span className="ml-1.5 font-mono text-[10px] text-ink3">
                      {f.filePath}
                      {f.line ? `:${f.line}` : ""}
                    </span>
                  ) : null}
                </div>
                <div className="text-ink2">{f.message}</div>
                {f.evidence && (
                  <code className="mt-0.5 block truncate font-mono text-[10px] text-ink3">
                    {f.evidence}
                  </code>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Penampil kode skrip eksekusi (wajib ditinjau & disetujui manual) */}
      {needsScriptApproval && (
        <div className="mt-2 rounded-md border border-warning/40 bg-well p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-warning">
              <Code2 size={12} />
              Mengandung skrip/file eksekusi ({rec.scriptFiles.length}) — wajib tinjau kode sebelum pasang
            </span>
            <button
              type="button"
              onClick={() => setShowScripts((v) => !v)}
              className="rounded border border-line2 bg-elev px-2 py-0.5 text-[10px] text-ink2 hover:text-ink"
            >
              {showScripts ? "Sembunyikan Kode" : "Lihat Kode Skrip"}
            </button>
          </div>
          {showScripts && (
            <div className="mt-2 space-y-2">
              {rec.scriptFiles.map((sf) => (
                <div key={sf.path}>
                  <div className="font-mono text-[10px] text-ink3">{sf.path}</div>
                  <pre className="mt-0.5 max-h-[140px] overflow-auto rounded border border-line bg-code p-2 font-mono text-[10px] text-ink2">
                    {sf.content}
                  </pre>
                </div>
              ))}
            </div>
          )}
          <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-[10.5px] text-ink">
            <input
              type="checkbox"
              checked={approvedScripts}
              onChange={(e) => setApprovedScripts(e.target.checked)}
              className="accent-primary"
            />
            Saya telah meninjau kode skrip di atas dan menyetujui eksekusinya hanya di dalam sandbox &amp; izin.
          </label>
        </div>
      )}

      {/* Override eksplisit untuk verdict BLOCK (tercatat di audit log) */}
      {!isFailed && isBlocked && (
        <div className="mt-2 space-y-1.5 rounded-md border border-danger/40 bg-danger-bg/40 p-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] font-medium text-danger">
            <input
              type="checkbox"
              checked={overrideBlock}
              onChange={(e) => setOverrideBlock(e.target.checked)}
              className="accent-danger"
            />
            Saya memahami risiko temuan Critical/High dan ingin melakukan override khusus skill ini (dicatat di log audit).
          </label>
          {overrideBlock && (
            <input
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Alasan override wajib diisi (min. 4 karakter)…"
              className="h-7 w-full rounded border border-danger/40 bg-surface px-2 text-[11px] text-ink outline-none"
            />
          )}
        </div>
      )}

      {/* Tombol aktivasi */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as "project" | "global")}
          aria-label="Cakupan pemasangan skill"
          className="h-7 rounded border border-line2 bg-elev px-2 text-[10.5px] text-ink outline-none"
        >
          <option value="project">Pasang di proyek ini (.agent/skills/)</option>
          <option value="global">Pasang global (~/.agent/skills/)</option>
        </select>
        <button
          type="button"
          disabled={!canActivate || loading}
          onClick={() =>
            void activateQuarantinedSkill({
              quarantineId: rec.quarantineId,
              scope,
              approvedScripts,
              overrideBlock,
              ...(overrideBlock ? { overrideReason: overrideReason.trim() } : {}),
              autoInstall: false,
            })
          }
          className="inline-flex h-7 items-center gap-1.5 rounded bg-primary px-3 text-[11px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-40"
        >
          <ShieldCheck size={12} />
          {isBlocked ? "Pasang dengan Override" : "Setujui & Pasang Skill"}
        </button>
      </div>
    </div>
  );
}

export function SkillDiscoveryPanel() {
  const state = useStore((s) => s.skillDiscoveryState);
  const searchRes = useStore((s) => s.skillDiscoverySearch);
  const loading = useStore((s) => s.skillDiscoveryLoading);
  const storedQuery = useStore((s) => s.skillDiscoveryQuery);
  const refreshSkillDiscovery = useStore((s) => s.refreshSkillDiscovery);
  const updateSkillDiscoverySettings = useStore((s) => s.updateSkillDiscoverySettings);
  const discoverGitHubSkills = useStore((s) => s.discoverGitHubSkills);
  const quarantineGitHubSkill = useStore((s) => s.quarantineGitHubSkill);
  const toggleInstalledSkill = useStore((s) => s.toggleInstalledSkill);
  const uninstallExternalSkill = useStore((s) => s.uninstallExternalSkill);

  const [queryInput, setQueryInput] = useState(storedQuery);
  const [ghTokenDraft, setGhTokenDraft] = useState("");
  const [verifiedReposDraft, setVerifiedReposDraft] = useState("");
  const [showAuditLog, setShowAuditLog] = useState(false);

  useEffect(() => {
    void refreshSkillDiscovery();
  }, [refreshSkillDiscovery]);

  useEffect(() => {
    if (storedQuery) setQueryInput(storedQuery);
  }, [storedQuery]);

  useEffect(() => {
    if (state?.settings.verifiedRepos) {
      setVerifiedReposDraft(state.settings.verifiedRepos.join(", "));
    }
  }, [state?.settings.verifiedRepos]);

  const health = state?.health;
  const settings = state?.settings ?? {
    installMode: "ask" as const,
    verifiedRepos: ["NVIDIA/skills", "anthropics/skills"],
    hasGitHubToken: false,
  };
  const quarantined = state?.quarantined ?? [];
  const installed = state?.installed ?? [];
  const auditLog = state?.auditLog ?? [];

  return (
    <div className="space-y-4">
      {/* Status Gerbang Keamanan Wajib NVIDIA SkillSpector */}
      <div
        className={`rounded-xl border p-3.5 text-[11px] ${
          health?.installed
            ? "border-success/40 bg-success-bg/30"
            : "border-danger/40 bg-danger-bg/30"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {health?.installed ? (
              <ShieldCheck size={15} className="text-success" />
            ) : (
              <ShieldAlert size={15} className="text-danger" />
            )}
            <div>
              <div className="font-semibold text-ink">
                Gerbang Keamanan Wajib: NVIDIA SkillSpector{" "}
                {health?.installed ? (
                  <span className="font-mono text-success">v{health.version}</span>
                ) : (
                  <span className="text-danger">(Tidak Terpasang — Fail-Closed)</span>
                )}
              </div>
              <div className="text-[10.5px] text-ink3">
                Setiap skill dari GitHub wajib masuk karantina dan lolos pemindaian SkillSpector sebelum dapat
                diaktifkan. Tidak ada opsi bypass.
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshSkillDiscovery()}
            className="inline-flex h-7 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10.5px] text-ink2 hover:text-ink"
          >
            {loading ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
            Cek Status
          </button>
        </div>
        {!health?.installed && health?.installHint && (
          <div className="mt-2 rounded bg-code p-2 font-mono text-[10px] text-ink2">
            {health.installHint}
          </div>
        )}
      </div>

      {/* Pencarian GitHub Skills */}
      <div className="rounded-xl border border-line bg-well p-4">
        <h3 className="text-[12px] font-semibold text-ink">Cari Skill di GitHub (/skills find)</h3>
        <p className="mt-0.5 text-[11px] text-ink3">
          Mencari dengan 2–3 varian kueri (topik agent-skills, claude-skills, SKILL.md), memeringkat berdasarkan
          kecocokan, bintang, lisensi, dan ukuran, lalu menampilkan 3 kandidat terbaik.
        </p>
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!queryInput.trim()) return;
            void discoverGitHubSkills(queryInput.trim());
          }}
        >
          <input
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Contoh: postgres query tuning, react accessibility, kubernetes deploy…"
            className="h-8 min-w-0 flex-1 rounded-md border border-line2 bg-surface px-2.5 text-[11.5px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
          />
          <button
            type="submit"
            disabled={loading || !queryInput.trim()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[11.5px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
          >
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            Cari di GitHub
          </button>
        </form>

        {searchRes && (
          <div className="mt-3 space-y-2">
            {searchRes.notice && (
              <div
                className={`rounded-md border px-2.5 py-1.5 text-[11px] ${
                  searchRes.offline || searchRes.rateLimited
                    ? "border-warning/40 bg-warning-bg text-warning"
                    : "border-line bg-surface text-ink2"
                }`}
              >
                {searchRes.notice}
              </div>
            )}

            {searchRes.candidates.map((cand) => (
              <div
                key={cand.id}
                className="rounded-lg border border-line bg-surface p-3 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono font-semibold text-ink">{cand.name}</span>
                  <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3">
                    {cand.repoFullName}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      cand.trustLevel === "verified"
                        ? "bg-success-bg text-success"
                        : "bg-elev text-ink2"
                    }`}
                  >
                    {cand.trustLevel}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-ink3">
                    <Star size={10} /> {cand.stars}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      cand.licenseCompatible
                        ? "bg-elev text-ink2"
                        : "bg-warning-bg text-warning"
                    }`}
                  >
                    {cand.license ?? "Tanpa lisensi"}
                  </span>
                  <span className="text-[10px] text-ink3">
                    update {formatDate(cand.lastCommitAt)}
                  </span>
                  <div className="flex-1" />
                  <a
                    href={cand.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10px] text-ink2 hover:text-ink"
                  >
                    <ExternalLink size={10} />
                    Repo
                  </a>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      void quarantineGitHubSkill({
                        repoFullName: cand.repoFullName,
                        repoUrl: cand.repoUrl,
                        skillSubpath: cand.skillSubpath,
                        name: cand.name,
                        ...(cand.license ? { license: cand.license } : {}),
                        runScan: true,
                      })
                    }
                    className="inline-flex h-6 items-center gap-1 rounded bg-primary px-2.5 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Download size={11} />
                    Karantina &amp; Pindai
                  </button>
                </div>
                <p className="mt-1 text-ink2">{cand.description}</p>
                <div className="mt-1 text-[10px] text-ink3">
                  Alasan cocok: {cand.matchReason} · File: {cand.files.join(", ")}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Antrean Karantina & Laporan SkillSpector */}
      <div className="rounded-xl border border-line bg-well p-4">
        <h3 className="text-[12px] font-semibold text-ink">
          Karantina &amp; Laporan Pemindaian ({quarantined.length})
        </h3>
        <div className="mt-2.5 space-y-2.5">
          {quarantined.length === 0 ? (
            <p className="text-[11px] text-ink3">
              Belum ada skill di folder karantina. Klik &ldquo;Karantina &amp; Pindai&rdquo; pada kandidat di atas.
            </p>
          ) : (
            quarantined.map((rec) => <QuarantineCard key={rec.quarantineId} rec={rec} />)
          )}
        </div>
      </div>

      {/* Skill Eksternal Terpasang (SHA-Pinned) */}
      <div className="rounded-xl border border-line bg-well p-4">
        <h3 className="text-[12px] font-semibold text-ink">
          Skill Eksternal Terpasang ({installed.length})
        </h3>
        <div className="mt-2.5 space-y-2">
          {installed.length === 0 ? (
            <p className="text-[11px] text-ink3">Belum ada skill eksternal dari GitHub yang terpasang.</p>
          ) : (
            installed.map((sk) => (
              <div
                key={sk.id}
                className="rounded-lg border border-line bg-surface p-2.5 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono font-semibold text-ink">{sk.name}</span>
                  <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink2">
                    {sk.scope}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${verdictBadgeClass(sk.scanReport.verdict)}`}
                  >
                    {sk.scanReport.verdict} · {sk.scanReport.stage}
                  </span>
                  <span className="font-mono text-[10px] text-ink3">
                    {sk.repoFullName}@{sk.commitSha.slice(0, 8)}
                  </span>
                  {sk.overriddenBlock && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-danger-bg px-1.5 py-0.5 text-[10px] text-danger">
                      <AlertTriangle size={10} /> override
                    </span>
                  )}
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={() => void toggleInstalledSkill(sk.id, !sk.enabled)}
                    className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[10px] ${
                      sk.enabled
                        ? "border-success/40 bg-success-bg text-success"
                        : "border-line2 bg-elev text-ink3"
                    }`}
                  >
                    {sk.enabled ? <CheckCircle2 size={10} /> : <ShieldOff size={10} />}
                    {sk.enabled ? "Aktif" : "Nonaktif"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void uninstallExternalSkill(sk.id)}
                    className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10px] text-ink3 hover:text-danger"
                  >
                    <Trash2 size={10} />
                    Uninstall
                  </button>
                </div>
                <div className="mt-1 text-[10px] text-ink3">
                  Dipindai: SkillSpector v{sk.scanReport.toolVersion} pada {formatDate(sk.scanReport.scannedAt)} ·
                  Hash: <span className="font-mono">{sk.contentHash.slice(0, 12)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Pengaturan Discovery, GitHub Token Terenkripsi & Audit Log */}
      <div className="rounded-xl border border-line bg-well p-4 text-[11px]">
        <h3 className="text-[12px] font-semibold text-ink">Kebijakan Instalasi &amp; Token GitHub</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium text-ink2">Mode Instalasi</span>
            <select
              value={settings.installMode}
              onChange={(e) =>
                void updateSkillDiscoverySettings({
                  installMode: e.target.value as "ask" | "auto_verified",
                })
              }
              className="h-8 w-full rounded-md border border-line2 bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
            >
              <option value="ask">Selalu tanya sebelum pasang (Default)</option>
              <option value="auto_verified">Auto-install khusus repo verified + full clean scan</option>
            </select>
          </label>

          <div className="space-y-1">
            <span className="font-medium text-ink2">
              Token GitHub Opsional{" "}
              {settings.hasGitHubToken ? (
                <span className="ml-1 rounded bg-success-bg px-1.5 py-0.5 text-[10px] text-success">
                  Tersimpan terenkripsi
                </span>
              ) : (
                <span className="text-[10px] text-ink3">(kuota publik 60 req/jam)</span>
              )}
            </span>
            <div className="flex gap-1.5">
              <input
                type="password"
                value={ghTokenDraft}
                onChange={(e) => setGhTokenDraft(e.target.value)}
                placeholder="ghp_... (opsional untuk rate limit lebih tinggi)"
                className="h-8 min-w-0 flex-1 rounded-md border border-line2 bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!ghTokenDraft.trim()) return;
                  await updateSkillDiscoverySettings({ githubToken: ghTokenDraft.trim() });
                  setGhTokenDraft("");
                }}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-line2 bg-elev px-2.5 text-[11px] text-ink hover:border-primary-border"
              >
                <KeyRound size={11} />
                Simpan
              </button>
              {settings.hasGitHubToken && (
                <button
                  type="button"
                  onClick={() => void updateSkillDiscoverySettings({ githubToken: null })}
                  className="h-8 rounded-md border border-line2 bg-elev px-2 text-[10.5px] text-ink3 hover:text-danger"
                >
                  Hapus
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <input
            value={verifiedReposDraft}
            onChange={(e) => setVerifiedReposDraft(e.target.value)}
            placeholder="Repo terverifikasi dipisah koma (mis. NVIDIA/skills, anthropics/skills)"
            className="h-8 min-w-0 flex-1 rounded-md border border-line2 bg-surface px-2.5 font-mono text-[10.5px] text-ink outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() =>
              void updateSkillDiscoverySettings({
                verifiedRepos: verifiedReposDraft
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            className="h-8 rounded-md border border-line2 bg-elev px-3 text-[11px] text-ink hover:border-primary-border"
          >
            Simpan Allowlist
          </button>
        </div>

        <div className="mt-3 border-t border-line pt-2.5">
          <button
            type="button"
            onClick={() => setShowAuditLog((v) => !v)}
            className="text-[11px] font-medium text-ink2 hover:text-primary"
          >
            {showAuditLog ? "Sembunyikan" : "Tampilkan"} Log Audit Keamanan Skill ({auditLog.length})
          </button>
          {showAuditLog && (
            <div className="mt-2 max-h-[160px] space-y-1 overflow-y-auto font-mono text-[10px]">
              {auditLog.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center gap-1.5 rounded bg-surface px-2 py-1 text-ink2"
                >
                  <span className="text-ink3">{ev.timestamp.slice(0, 19).replace("T", " ")}</span>
                  <span className="rounded bg-elev px-1 text-ink">{ev.action}</span>
                  <span className="font-semibold text-ink">{ev.skillName}</span>
                  {ev.verdict && <span className="uppercase text-primary">{ev.verdict}</span>}
                  {ev.commitSha && <span className="text-ink3">@{ev.commitSha.slice(0, 8)}</span>}
                  {ev.note && <span className="truncate text-ink3">{ev.note}</span>}
                </div>
              ))}
              {auditLog.length === 0 && <div className="text-ink3">Belum ada catatan audit.</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
