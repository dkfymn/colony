import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  FileCode2,
  GitBranch,
  Layers,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { useStore } from "../store/useStore";
import type { SwarmWorkerState, SwarmWorkerStatus } from "../lib/transport/types";

function workerStatusBadge(status: SwarmWorkerStatus): string {
  switch (status) {
    case "running":
      return "border-primary-border bg-primary-subtle text-primary";
    case "done":
      return "border-success/40 bg-success-bg text-success";
    case "failed":
      return "border-danger/40 bg-danger-bg text-danger";
    case "waiting":
    case "paused":
      return "border-warning/40 bg-warning-bg text-warning";
    case "blocked":
    case "cancelled":
      return "border-line2 bg-elev text-ink3";
    default:
      return "border-line bg-well text-ink2";
  }
}

function computeDagLayers(workers: SwarmWorkerState[]): SwarmWorkerState[][] {
  const byId = new Map(workers.map((w) => [w.taskId, w]));
  const depthMap = new Map<string, number>();

  const depthOf = (id: string, visiting = new Set<string>()): number => {
    if (depthMap.has(id)) return depthMap.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const w = byId.get(id);
    if (!w || w.dependsOn.length === 0) {
      depthMap.set(id, 0);
      return 0;
    }
    const maxDep = Math.max(
      ...w.dependsOn.map((d) => (byId.has(d) ? depthOf(d, visiting) + 1 : 0)),
    );
    depthMap.set(id, maxDep);
    return maxDep;
  };

  for (const w of workers) depthOf(w.taskId);
  const layers: SwarmWorkerState[][] = [];
  for (const w of workers) {
    const d = depthMap.get(w.taskId) ?? 0;
    while (layers.length <= d) layers.push([]);
    layers[d]!.push(w);
  }
  return layers;
}

export function SwarmBoard() {
  const swarms = useStore((s) => s.swarms);
  const activeSwarmId = useStore((s) => s.activeSwarmId);
  const setActiveSwarmId = useStore((s) => s.setActiveSwarmId);
  const setSwarmBoardOpen = useStore((s) => s.setSwarmBoardOpen);
  const swarmApprovalMode = useStore((s) => s.swarmApprovalMode);
  const setSwarmApprovalMode = useStore((s) => s.setSwarmApprovalMode);
  const swarmMaxConcurrency = useStore((s) => s.swarmMaxConcurrency);
  const setSwarmMaxConcurrency = useStore((s) => s.setSwarmMaxConcurrency);
  const swarmLoading = useStore((s) => s.swarmLoading);
  const startSwarm = useStore((s) => s.startSwarm);
  const approveActiveSwarm = useStore((s) => s.approveActiveSwarm);
  const controlActiveSwarm = useStore((s) => s.controlActiveSwarm);
  const controlSwarmWorker = useStore((s) => s.controlSwarmWorker);
  const usageSummary = useStore((s) => s.usageSummary);
  const routingState = useStore((s) => s.routingState);
  const routerModels = useStore((s) => s.routerModels);
  const setInspectorTab = useStore((s) => s.setInspectorTab);
  const sendMessage = useStore((s) => s.sendMessage);

  const [goalDraft, setGoalDraft] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"logs" | "diff">("logs");

  const activeSwarm = useMemo(
    () => swarms.find((s) => s.swarmId === activeSwarmId) ?? swarms[0] ?? null,
    [swarms, activeSwarmId],
  );

  const dagLayers = useMemo(
    () => (activeSwarm ? computeDagLayers(activeSwarm.workers) : []),
    [activeSwarm],
  );

  const selectedWorker = useMemo(() => {
    if (!activeSwarm) return null;
    return (
      activeSwarm.workers.find((w) => w.taskId === selectedTaskId) ??
      activeSwarm.workers[0] ??
      null
    );
  }, [activeSwarm, selectedTaskId]);

  const modelChoices = useMemo(() => {
    const set = new Set<string>();
    for (const m of routingState?.config.comboOrder ?? []) set.add(m);
    for (const m of (routerModels?.models ?? []).slice(0, 20)) set.add(m.id);
    return [...set];
  }, [routingState, routerModels]);

  const providers = useMemo(
    () => Object.values(usageSummary?.byProvider ?? {}),
    [usageSummary],
  );

  const doneCount = activeSwarm
    ? activeSwarm.workers.filter((w) => w.status === "done").length
    : 0;
  const totalCount = activeSwarm?.workers.length ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Header Swarm Board */}
      <div className="shrink-0 space-y-2 border-b border-line bg-side px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Layers size={16} strokeWidth={1.6} className="text-primary" />
          <h2 className="text-[14px] font-semibold text-ink">Swarm Board</h2>

          {swarms.length > 1 && (
            <select
              aria-label="Pilih riwayat swarm"
              value={activeSwarm?.swarmId ?? ""}
              onChange={(e) => setActiveSwarmId(e.target.value)}
              className="h-7 max-w-[240px] rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink outline-none focus:border-primary"
            >
              {swarms.map((sw) => (
                <option key={sw.swarmId} value={sw.swarmId}>
                  [{sw.status}] {sw.goal.slice(0, 40)}
                </option>
              ))}
            </select>
          )}

          <div className="flex-1" />

          {/* Pengaturan approval mode & concurrency */}
          <div className="flex items-center gap-1.5 text-[11px]">
            <select
              aria-label="Mode persetujuan swarm"
              value={swarmApprovalMode}
              onChange={(e) => setSwarmApprovalMode(e.target.value as "confirm" | "auto-approve")}
              className="h-7 rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink2 outline-none focus:border-primary"
            >
              <option value="confirm">Konfirmasi sebelum jalan</option>
              <option value="auto-approve">Auto-approve DAG</option>
            </select>

            <div className="flex h-7 items-center rounded-md border border-line2 bg-elev px-1">
              <span className="px-1.5 text-[10.5px] text-ink3">Concurrency</span>
              <button
                type="button"
                aria-label="Kurangi concurrency"
                onClick={() => {
                  const next = Math.max(1, (activeSwarm?.maxConcurrency ?? swarmMaxConcurrency) - 1);
                  setSwarmMaxConcurrency(next);
                  if (activeSwarm) void controlActiveSwarm("concurrency", next);
                }}
                className="grid h-5 w-5 place-items-center rounded text-ink2 hover:bg-hov hover:text-ink"
              >
                <Minus size={11} />
              </button>
              <span className="w-8 text-center font-mono text-[11px] text-ink">
                {activeSwarm
                  ? `${activeSwarm.currentConcurrency}/${activeSwarm.maxConcurrency}`
                  : swarmMaxConcurrency}
              </span>
              <button
                type="button"
                aria-label="Tambah concurrency"
                onClick={() => {
                  const next = Math.min(8, (activeSwarm?.maxConcurrency ?? swarmMaxConcurrency) + 1);
                  setSwarmMaxConcurrency(next);
                  if (activeSwarm) void controlActiveSwarm("concurrency", next);
                }}
                className="grid h-5 w-5 place-items-center rounded text-ink2 hover:bg-hov hover:text-ink"
              >
                <Plus size={11} />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSwarmBoardOpen(false)}
            title="Kembali ke Timeline Chat"
            aria-label="Tutup Swarm Board"
            className="grid h-7 w-7 place-items-center rounded-md text-ink3 hover:bg-hov hover:text-ink"
          >
            <X size={15} strokeWidth={1.6} />
          </button>
        </div>

        {/* Form mulai swarm baru */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!goalDraft.trim()) return;
            const g = goalDraft.trim();
            setGoalDraft("");
            void startSwarm(g);
          }}
          className="flex items-center gap-2"
        >
          <input
            value={goalDraft}
            onChange={(e) => setGoalDraft(e.target.value)}
            placeholder="Ketik tujuan besar untuk dijalankan secara paralel (atau gunakan /swarm <tujuan> di chat)…"
            className="h-8 min-w-0 flex-1 rounded-lg border border-line2 bg-well px-3 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
          />
          <button
            type="submit"
            disabled={swarmLoading || !goalDraft.trim()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
          >
            {swarmLoading ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} />}
            Buat Rencana Swarm
          </button>
        </form>

        {/* Provider Health Strip + Global Controls */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="font-medium text-ink3">Provider:</span>
          {providers.length === 0 ? (
            <span className="rounded-full border border-line bg-well px-2 py-0.5 font-mono text-[10px] text-ink3">
              9router (siap)
            </span>
          ) : (
            providers.map((p) => (
              <span
                key={p.provider}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                  p.state === "healthy"
                    ? "border-success/40 bg-success-bg text-success"
                    : p.state === "rate_limited"
                      ? "border-warning/40 bg-warning-bg text-warning"
                      : "border-danger/40 bg-danger-bg text-danger"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {p.provider}: {p.state === "healthy" ? "sehat" : p.state === "rate_limited" ? "rate limit" : "habis"}
              </span>
            ))
          )}

          {activeSwarm && (
            <>
              <div className="flex-1" />
              {activeSwarm.status === "awaiting_approval" && (
                <button
                  type="button"
                  onClick={() => void approveActiveSwarm(undefined, swarmMaxConcurrency)}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-on-primary hover:bg-primary-hover"
                >
                  <Play size={11} />
                  Setujui & Jalankan ({activeSwarm.workers.length} tugas)
                </button>
              )}
              {activeSwarm.status === "running" && (
                <button
                  type="button"
                  onClick={() => void controlActiveSwarm("pause")}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-line2 bg-elev px-2.5 text-[11px] text-ink2 hover:text-ink"
                >
                  <Pause size={11} />
                  Pause All
                </button>
              )}
              {activeSwarm.status === "paused" && (
                <button
                  type="button"
                  onClick={() => void controlActiveSwarm("resume")}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-on-primary hover:bg-primary-hover"
                >
                  <Play size={11} />
                  Resume All
                </button>
              )}
              {(activeSwarm.status === "running" ||
                activeSwarm.status === "paused" ||
                activeSwarm.status === "integrating") && (
                <button
                  type="button"
                  onClick={() => void controlActiveSwarm("stop")}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-danger bg-danger-bg px-2.5 text-[11px] font-medium text-danger hover:brightness-110"
                >
                  <Square size={10} fill="currentColor" />
                  Stop All
                </button>
              )}
              {activeSwarm.preSwarmCheckpointId && (
                <button
                  type="button"
                  onClick={() => void controlActiveSwarm("undo")}
                  title="Pulihkan workspace ke checkpoint sebelum swarm berjalan"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-line2 bg-elev px-2.5 text-[11px] text-ink2 hover:border-warning hover:text-warning"
                >
                  <RotateCcw size={11} />
                  Undo Swarm
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Konten Utama Swarm Board */}
      {!activeSwarm ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <Layers size={28} strokeWidth={1.3} className="text-ink3" />
          <p className="mt-3 text-[14px] font-medium text-ink">Belum ada Swarm berjalan</p>
          <p className="mt-1 max-w-[420px] text-[12px] text-ink3">
            Masukkan tujuan di atas atau ketik <span className="font-mono text-ink2">/swarm &lt;tujuan&gt;</span> di
            chat. Orchestrator akan memecah tugas menjadi DAG paralel, menjaga isolasi file per worker, dan
            menyesuaikan concurrency otomatis saat rate limit.
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {/* Ringkasan & Status Swarm */}
          <div className="rounded-xl border border-line2 bg-surface p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-primary-border bg-primary-subtle px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                {activeSwarm.status}
              </span>
              <span className="text-[13px] font-semibold text-ink">{activeSwarm.goal}</span>
              <div className="flex-1" />
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink3">
                <Clock size={11} />
                {(activeSwarm.elapsedMs / 1000).toFixed(1)}s
              </span>
              <span className="font-mono text-[11px] text-ink2">
                {doneCount}/{totalCount} selesai · {activeSwarm.budgetUsed.requests}/{activeSwarm.budget.maxRequests} req
                {activeSwarm.rateLimitHits > 0 ? ` · ${activeSwarm.rateLimitHits}x 429` : ""}
              </span>
            </div>

            {activeSwarm.budgetPausedReason && (
              <div className="mt-2 rounded-lg border border-warning/50 bg-warning-bg px-3 py-1.5 text-[11.5px] text-warning">
                {activeSwarm.budgetPausedReason}
              </div>
            )}

            {activeSwarm.fileConflictWarnings.length > 0 && (
              <div className="mt-2 space-y-1 rounded-lg border border-warning/40 bg-warning-bg/70 px-3 py-2 text-[11px] text-warning">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle size={12} />
                  Serialisasi Otomatis Konflik File:
                </div>
                {activeSwarm.fileConflictWarnings.map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
              </div>
            )}

            {activeSwarm.mergeConflicts.length > 0 && (
              <div className="mt-2 space-y-2 rounded-lg border border-danger/50 bg-danger-bg px-3 py-2.5 text-[11.5px] text-danger">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle size={13} />
                  Konflik Merge Terdeteksi ({activeSwarm.mergeConflicts.length}) — Tidak Ditimpa Otomatis
                </div>
                {activeSwarm.mergeConflicts.map((c, idx) => (
                  <div key={idx} className="rounded border border-danger/30 bg-canvas/60 p-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-ink">{c.filePath}</span>
                      <span className="text-[10.5px] text-ink3">Workers: {c.workerIds.join(", ")}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSwarmBoardOpen(false);
                          void sendMessage(
                            `Tolong selesaikan konflik merge Swarm pada file ${c.filePath}:\n${c.reason}\n\n${c.patchPreview ?? ""}`,
                          );
                        }}
                        className="ml-auto rounded border border-danger/40 px-2 py-0.5 text-[10.5px] text-danger hover:bg-danger/10"
                      >
                        Selesaikan di Chat
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-ink2">{c.reason}</p>
                  </div>
                ))}
              </div>
            )}

            {activeSwarm.finalSummary && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-well px-3 py-2 text-[12px] text-ink2">
                <CheckCircle2 size={14} className="shrink-0 text-success" />
                <span className="min-w-0 flex-1">{activeSwarm.finalSummary}</span>
                {activeSwarm.combinedDiff && (
                  <button
                    type="button"
                    onClick={() => setInspectorTab("diff")}
                    className="inline-flex items-center gap-1 rounded-md border border-primary-border bg-primary-subtle px-2.5 py-1 text-[11px] font-medium text-primary hover:brightness-110"
                  >
                    <GitBranch size={11} />
                    Review Diff (Per-Hunk)
                  </button>
                )}
              </div>
            )}

            {activeSwarm.verification && (
              <div className="mt-2 rounded-lg border border-line bg-well px-3 py-2 text-[11px]">
                <span className={`font-semibold ${activeSwarm.verification.passed ? "text-success" : "text-danger"}`}>
                  Verifikasi: {activeSwarm.verification.passed ? "LULUS" : "GAGAL"}
                </span>
                <div className="mt-1 space-y-0.5 font-mono text-[10.5px] text-ink2">
                  {activeSwarm.verification.checks.map((c, i) => (
                    <div key={i}>
                      <span className={c.ok ? "text-success" : "text-danger"}>{c.ok ? "PASS" : "FAIL"}</span>{" "}
                      {c.command} ({(c.durationMs / 1000).toFixed(1)}s)
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* DAG / Dependency Timeline View */}
          {dagLayers.length > 0 && (
            <div className="rounded-xl border border-line bg-side p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink3">
                <GitBranch size={12} />
                Alur Dependensi (DAG)
              </div>
              <div className="flex flex-wrap items-start gap-3">
                {dagLayers.map((layer, lIdx) => (
                  <div key={lIdx} className="min-w-[180px] flex-1 space-y-1.5">
                    <div className="font-mono text-[10px] text-ink3">Tahap {lIdx + 1}</div>
                    {layer.map((w) => (
                      <button
                        key={w.taskId}
                        type="button"
                        onClick={() => setSelectedTaskId(w.taskId)}
                        className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                          selectedWorker?.taskId === w.taskId
                            ? "border-primary bg-primary-subtle/40 text-ink"
                            : "border-line bg-surface text-ink2 hover:border-line2"
                        }`}
                      >
                        <span className={`rounded border px-1 py-px font-mono text-[9px] uppercase ${workerStatusBadge(w.status)}`}>
                          {w.status}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{w.title}</span>
                        {w.dependsOn.length > 0 && (
                          <span className="shrink-0 font-mono text-[9.5px] text-ink3">
                            ← {w.dependsOn.join(",")}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grid Kartu Per-Agent */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {activeSwarm.workers.map((w) => {
              const isSelected = selectedWorker?.taskId === w.taskId;
              return (
                <div
                  key={w.taskId}
                  onClick={() => setSelectedTaskId(w.taskId)}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? "border-primary bg-surface ring-1 ring-primary/30"
                      : "border-line2 bg-surface hover:border-line"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                          {w.agent}
                        </span>
                        <span className="font-mono text-[10px] text-ink3">{w.taskId}</span>
                      </div>
                      <h3 className="mt-1 truncate text-[12.5px] font-semibold text-ink">{w.title}</h3>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] uppercase ${workerStatusBadge(w.status)}`}
                    >
                      {w.status}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-[11px] text-ink2">
                    <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-ink3">
                      <Cpu size={11} className="shrink-0" />
                      <span className="truncate">{w.model ?? "auto combo"}</span>
                      {w.provider && <span className="shrink-0">({w.provider})</span>}
                    </div>
                    {w.currentAction && (
                      <div className="truncate text-[11px] text-ink2">{w.currentAction}</div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-ink3">
                      <span>{(w.elapsedMs / 1000).toFixed(1)}s</span>
                      <span>{w.requests} req</span>
                      <span>{w.inputTokens + w.outputTokens} tok</span>
                      {w.retries > 0 && <span className="text-warning">retry {w.retries}x</span>}
                    </div>
                    {w.filesTouched.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {w.filesTouched.slice(0, 4).map((f) => (
                          <span
                            key={f}
                            className="inline-flex items-center gap-1 rounded border border-line bg-well px-1.5 py-px font-mono text-[9.5px] text-ink2"
                          >
                            <FileCode2 size={9} />
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                    {w.error && (
                      <p className="line-clamp-2 text-[10.5px] text-danger">{w.error}</p>
                    )}
                  </div>

                  {/* Per-Agent Controls */}
                  <div
                    className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-line pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(w.status === "queued" || w.status === "waiting") && (
                      <button
                        type="button"
                        onClick={() => void controlSwarmWorker(w.taskId, { action: "pause" })}
                        className="inline-flex items-center gap-1 rounded border border-line2 bg-elev px-1.5 py-0.5 text-[10px] text-ink2 hover:text-ink"
                      >
                        <Pause size={9} />
                        Pause
                      </button>
                    )}
                    {w.status === "paused" && (
                      <button
                        type="button"
                        onClick={() => void controlSwarmWorker(w.taskId, { action: "resume" })}
                        className="inline-flex items-center gap-1 rounded border border-primary-border bg-primary-subtle px-1.5 py-0.5 text-[10px] text-primary"
                      >
                        <Play size={9} />
                        Resume
                      </button>
                    )}
                    {(w.status === "running" || w.status === "queued" || w.status === "waiting") && (
                      <button
                        type="button"
                        onClick={() => void controlSwarmWorker(w.taskId, { action: "stop" })}
                        className="inline-flex items-center gap-1 rounded border border-danger/40 bg-danger-bg px-1.5 py-0.5 text-[10px] text-danger"
                      >
                        <Square size={8} fill="currentColor" />
                        Stop
                      </button>
                    )}
                    {(w.status === "failed" || w.status === "cancelled" || w.status === "done") && (
                      <button
                        type="button"
                        onClick={() => void controlSwarmWorker(w.taskId, { action: "retry" })}
                        className="inline-flex items-center gap-1 rounded border border-line2 bg-elev px-1.5 py-0.5 text-[10px] text-ink2 hover:text-primary"
                      >
                        <RefreshCw size={9} />
                        Retry
                      </button>
                    )}
                    {modelChoices.length > 0 && (
                      <select
                        aria-label={`Ganti model untuk ${w.taskId}`}
                        value={w.model ?? ""}
                        onChange={(e) => {
                          if (e.target.value) {
                            void controlSwarmWorker(w.taskId, {
                              action: "reassign",
                              model: e.target.value,
                            });
                          }
                        }}
                        className="ml-auto h-5 max-w-[130px] rounded border border-line bg-well px-1 font-mono text-[9.5px] text-ink2 outline-none"
                      >
                        <option value="">Reassign model…</option>
                        {modelChoices.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Detail Panel Worker Terpilih (Live Logs & Worker Diff) */}
          {selectedWorker && (
            <div className="rounded-xl border border-line2 bg-surface">
              <div className="flex items-center gap-2 border-b border-line px-3.5 py-2">
                <Terminal size={13} className="text-primary" />
                <span className="text-[12px] font-semibold text-ink">
                  Detail Worker: {selectedWorker.title}
                </span>
                <span className="font-mono text-[10.5px] text-ink3">({selectedWorker.agent})</span>
                <div className="flex-1" />
                <div className="flex rounded-md border border-line bg-elev p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDetailTab("logs")}
                    className={`rounded px-2 py-0.5 ${
                      detailTab === "logs" ? "bg-surface font-semibold text-ink" : "text-ink3"
                    }`}
                  >
                    Live Logs ({selectedWorker.logs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("diff")}
                    className={`rounded px-2 py-0.5 ${
                      detailTab === "diff" ? "bg-surface font-semibold text-ink" : "text-ink3"
                    }`}
                  >
                    Worker Diff
                  </button>
                </div>
              </div>
              <div className="max-h-[260px] overflow-auto bg-well p-3 font-mono text-[11px] leading-relaxed text-ink2">
                {detailTab === "logs" ? (
                  <>
                    {selectedWorker.logs.length === 0 ? (
                      <span className="text-ink3">Belum ada log aktivitas untuk worker ini.</span>
                    ) : (
                      selectedWorker.logs.map((line, i) => <div key={i}>{line}</div>)
                    )}
                    {selectedWorker.summary && (
                      <div className="mt-2 rounded border border-line bg-surface p-2 font-sans text-[12px] text-ink">
                        <div className="mb-1 text-[10.5px] font-semibold uppercase text-ink3">Ringkasan Akhir</div>
                        <div className="whitespace-pre-wrap">{selectedWorker.summary}</div>
                      </div>
                    )}
                  </>
                ) : selectedWorker.diff ? (
                  <pre className="whitespace-pre-wrap">{selectedWorker.diff}</pre>
                ) : (
                  <span className="text-ink3">Worker ini belum menghasilkan perubahan file.</span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
