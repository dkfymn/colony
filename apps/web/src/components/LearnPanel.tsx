import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpCircle,
  Check,
  Clock,
  Edit3,
  FileDiff,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useStore } from "../store/useStore";
import type { LearningEntry, LearningScope } from "../lib/transport/types";

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function typeBadgeClass(type: LearningEntry["type"]): string {
  if (type === "pitfall") return "bg-danger-bg text-danger border-danger/30";
  if (type === "procedure") return "bg-primary-subtle text-primary border-primary-border";
  if (type === "preference") return "bg-info-bg text-info border-info/30";
  return "bg-elev text-ink2 border-line2";
}

function triggerLabel(trigger: LearningEntry["evidence"]["trigger"]): string {
  switch (trigger) {
    case "verified_task":
      return "Verifikasi lulus";
    case "user_correction":
      return "Koreksi pengguna";
    case "diff_rejected":
      return "Diff ditolak";
    case "skill_rejected":
      return "Skill ditolak";
    case "repeated_workflow":
      return "Alur berulang";
    case "post_mortem":
      return "Post-mortem gagal";
    default:
      return "Refleksi manual";
  }
}

export function LearnPanel() {
  const state = useStore((s) => s.autoLearnState);
  const loading = useStore((s) => s.autoLearnLoading);
  const refreshAutoLearn = useStore((s) => s.refreshAutoLearn);
  const updateAutoLearnSettings = useStore((s) => s.updateAutoLearnSettings);
  const reviewLearning = useStore((s) => s.reviewLearning);
  const reviewSkillPatch = useStore((s) => s.reviewSkillPatch);
  const triggerManualReflection = useStore((s) => s.triggerManualReflection);

  const [manualNote, setManualNote] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editScope, setEditScope] = useState<LearningScope>("project");

  const settings = state?.settings ?? {
    enabled: true,
    reviewMode: "always_ask" as const,
    autoAcceptConfidenceThreshold: 0.85,
    decayDays: 30,
    promoteDraftAfterUses: 3,
  };

  const pending = state?.pending ?? [];
  const active = state?.active ?? [];
  const decayCandidates = state?.decayCandidates ?? [];
  const skillDrafts = state?.skillDrafts ?? [];
  const skillPatches = state?.skillPatches ?? [];
  const rejectedCount = state?.rejectedCount ?? 0;

  const beginEdit = (entry: LearningEntry) => {
    setEditingId(entry.id);
    setEditTitle(entry.title);
    setEditContent(entry.content);
    setEditScope(entry.scope);
  };

  return (
    <div className="mt-4 space-y-5">
      {/* Pengaturan Auto-Learn */}
      <div className="rounded-xl border border-line bg-well p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[12px] font-semibold text-ink">Pengaturan Auto-Learn</h3>
            <p className="text-[11px] text-ink3">
              Refleksi latar belakang dari hasil terverifikasi &amp; koreksi Anda (maks. 1 panggilan model kecil;
              rahasia &amp; konten tak tepercaya otomatis disaring).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshAutoLearn()}
              disabled={loading}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line2 bg-elev px-2 text-[11px] text-ink2 hover:text-ink disabled:opacity-50"
            >
              {loading ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              Muat Ulang
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-ink">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => void updateAutoLearnSettings({ enabled: e.target.checked })}
                className="accent-primary"
              />
              Aktif
            </label>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-[11px]">
            <span className="font-medium text-ink2">Mode Tinjauan</span>
            <select
              value={settings.reviewMode}
              onChange={(e) =>
                void updateAutoLearnSettings({
                  reviewMode: e.target.value as "always_ask" | "auto_accept",
                })
              }
              className="h-8 w-full rounded-md border border-line2 bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
            >
              <option value="always_ask">Selalu tanya di antrean tinjauan (Default)</option>
              <option value="auto_accept">Auto-accept di atas ambang confidence</option>
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="font-medium text-ink2">
              Ambang Confidence Auto-Accept ({Math.round(settings.autoAcceptConfidenceThreshold * 100)}%)
            </span>
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={Math.round(settings.autoAcceptConfidenceThreshold * 100)}
              onChange={(e) =>
                void updateAutoLearnSettings({
                  autoAcceptConfidenceThreshold: Number(e.target.value) / 100,
                })
              }
              className="w-full accent-primary"
            />
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="font-medium text-ink2">Usulkan Hapus (Decay) Setelah Tak Terpakai (Hari)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={settings.decayDays}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                if (Number.isFinite(n) && n >= 1 && n <= 365) {
                  void updateAutoLearnSettings({ decayDays: n });
                }
              }}
              className="h-8 w-full rounded-md border border-line2 bg-surface px-2 font-mono text-[11px] text-ink outline-none focus:border-primary"
            />
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="font-medium text-ink2">Promosikan Draft Skill Setelah Sukses (Kali)</span>
            <input
              type="number"
              min={1}
              max={20}
              value={settings.promoteDraftAfterUses}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                if (Number.isFinite(n) && n >= 1 && n <= 20) {
                  void updateAutoLearnSettings({ promoteDraftAfterUses: n });
                }
              }}
              className="h-8 w-full rounded-md border border-line2 bg-surface px-2 font-mono text-[11px] text-ink outline-none focus:border-primary"
            />
          </label>
        </div>

        <form
          className="mt-3 flex items-center gap-2 border-t border-line pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const note = manualNote.trim();
            setManualNote("");
            void triggerManualReflection(note || undefined);
          }}
        >
          <input
            value={manualNote}
            onChange={(e) => setManualNote(e.target.value)}
            placeholder="Catatan pengalaman atau koreksi yang ingin direfleksikan (opsional)…"
            className="h-8 min-w-0 flex-1 rounded-md border border-line2 bg-surface px-2.5 text-[11px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[11px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
          >
            <Sparkles size={12} strokeWidth={1.6} />
            Refleksi Sekarang
          </button>
        </form>
      </div>

      {/* Antrean Tinjauan (Pending Queue) */}
      <div className="rounded-xl border border-line bg-well p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold text-ink">
            Antrean Tinjauan ({pending.length})
          </h3>
          <span className="text-[10.5px] text-ink3">
            Ditolak sebelumnya (tidak akan diusulkan lagi): {rejectedCount}
          </span>
        </div>

        <div className="mt-3 space-y-2">
          {pending.length === 0 ? (
            <p className="text-[11px] text-ink3">
              Belum ada pembelajaran baru yang menunggu persetujuan.
            </p>
          ) : (
            pending.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-line bg-surface p-3 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${typeBadgeClass(entry.type)}`}
                  >
                    {entry.type}
                  </span>
                  <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink2">
                    {entry.scope}
                  </span>
                  <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3">
                    {Math.round(entry.confidence * 100)}%
                  </span>
                  <span className="text-[10px] text-ink3">
                    {triggerLabel(entry.evidence.trigger)}
                    {entry.evidence.checkpointId
                      ? ` · cp:${entry.evidence.checkpointId.slice(0, 7)}`
                      : ""}
                  </span>
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={() => beginEdit(entry)}
                    className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10px] text-ink2 hover:text-ink"
                  >
                    <Edit3 size={10} />
                    Edit
                  </button>
                </div>

                {editingId === entry.id ? (
                  <div className="mt-2 space-y-2 rounded-md border border-line2 bg-well p-2.5">
                    <div className="flex gap-2">
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="h-7 flex-1 rounded border border-line2 bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
                      />
                      <select
                        value={editScope}
                        onChange={(e) => setEditScope(e.target.value as LearningScope)}
                        className="h-7 rounded border border-line2 bg-surface px-2 text-[11px] text-ink outline-none"
                      >
                        <option value="project">project</option>
                        <option value="global">global</option>
                      </select>
                    </div>
                    <textarea
                      rows={2}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded border border-line2 bg-surface p-2 text-[11px] text-ink outline-none focus:border-primary"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded px-2 py-1 text-[10.5px] text-ink3 hover:text-ink"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await reviewLearning(entry.id, {
                            action: "approve",
                            title: editTitle.trim(),
                            content: editContent.trim(),
                            scope: editScope,
                          });
                          setEditingId(null);
                        }}
                        className="rounded bg-primary px-2.5 py-1 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover"
                      >
                        Simpan &amp; Setujui
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mt-1.5 font-medium text-ink">{entry.title}</div>
                    <p className="mt-0.5 text-ink2">{entry.content}</p>
                  </>
                )}

                {entry.contradictsId && entry.contradictsContent ? (
                  <div className="mt-2 rounded-md border border-warning/40 bg-warning-bg p-2.5 text-[10.5px]">
                    <div className="flex items-center gap-1.5 font-semibold text-warning">
                      <AlertTriangle size={12} />
                      Kontradiksi terdeteksi dengan catatan lama:
                    </div>
                    <p className="mt-1 text-ink2">Lama: &ldquo;{entry.contradictsContent}&rdquo;</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void reviewLearning(entry.id, {
                            action: "resolve_contradiction",
                            keep: "new",
                          })
                        }
                        className="inline-flex h-6 items-center gap-1 rounded bg-primary px-2 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover"
                      >
                        <Check size={10} />
                        Gunakan yang Baru
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void reviewLearning(entry.id, {
                            action: "resolve_contradiction",
                            keep: "existing",
                          })
                        }
                        className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10.5px] text-ink2 hover:text-ink"
                      >
                        <X size={10} />
                        Pertahankan yang Lama
                      </button>
                    </div>
                  </div>
                ) : (
                  editingId !== entry.id && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void reviewLearning(entry.id, { action: "approve" })}
                        className="inline-flex h-6 items-center gap-1 rounded bg-primary px-2.5 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover"
                      >
                        <Check size={11} />
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => void reviewLearning(entry.id, { action: "reject" })}
                        className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2.5 text-[10.5px] text-ink2 hover:border-danger/40 hover:text-danger"
                      >
                        <X size={11} />
                        Tolak
                      </button>
                    </div>
                  )
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Usulan Perbaikan Skill (Self-Improving Skills) */}
      {skillPatches.length > 0 && (
        <div className="rounded-xl border border-primary-border bg-well p-4">
          <div className="flex items-center gap-1.5">
            <FileDiff size={14} className="text-primary" />
            <h3 className="text-[12px] font-semibold text-ink">
              Usulan Perbaikan Skill ({skillPatches.length})
            </h3>
          </div>
          <div className="mt-3 space-y-2.5">
            {skillPatches.map((patch) => (
              <div
                key={patch.id}
                className="rounded-lg border border-line bg-surface p-3 text-[11px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-ink">
                    /skill:{patch.skillName}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void reviewSkillPatch(patch.id, "approve")}
                      className="inline-flex h-6 items-center gap-1 rounded bg-primary px-2.5 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover"
                    >
                      <Check size={11} />
                      Terapkan Patch
                    </button>
                    <button
                      type="button"
                      onClick={() => void reviewSkillPatch(patch.id, "reject")}
                      className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10.5px] text-ink2 hover:text-danger"
                    >
                      <X size={11} />
                      Tolak
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-ink2">{patch.reason}</p>
                <pre className="mt-2 max-h-[160px] overflow-auto rounded-md border border-line bg-code p-2 font-mono text-[10.5px] leading-relaxed">
                  {patch.diff.split("\n").map((line, i) => (
                    <div
                      key={i}
                      className={
                        line.startsWith("+") && !line.startsWith("+++")
                          ? "bg-diff-add text-diff-add-ink"
                          : line.startsWith("-") && !line.startsWith("---")
                            ? "bg-diff-del text-diff-del-ink"
                            : "text-ink3"
                      }
                    >
                      {line}
                    </div>
                  ))}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Learned Skill Drafts (.agent/skills-learned/) */}
      {skillDrafts.length > 0 && (
        <div className="rounded-xl border border-line bg-well p-4">
          <h3 className="text-[12px] font-semibold text-ink">
            Skill Hasil Pembelajaran ({skillDrafts.length})
          </h3>
          <p className="mt-0.5 text-[11px] text-ink3">
            Tersimpan di <code className="font-mono">.agent/skills-learned/</code>; draft otomatis naik
            menjadi <span className="font-medium text-ink">active</span> setelah {settings.promoteDraftAfterUses}x sukses
            atau saat Anda promosikan manual.
          </p>
          <div className="mt-3 space-y-2">
            {skillDrafts.map((sk) => (
              <div
                key={sk.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[11px]"
              >
                <span className="font-mono font-medium text-ink">
                  {sk.skillName ?? sk.title}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    sk.skillStatus === "active"
                      ? "bg-success-bg text-success"
                      : "bg-warning-bg text-warning"
                  }`}
                >
                  {sk.skillStatus ?? "draft"}
                </span>
                <span className="text-[10px] text-ink3">dipakai {sk.usageCount}x</span>
                <div className="flex-1" />
                {sk.skillStatus !== "active" && (
                  <button
                    type="button"
                    onClick={() => void reviewLearning(sk.id, { action: "promote_skill" })}
                    className="inline-flex h-6 items-center gap-1 rounded border border-primary-border bg-primary-subtle px-2 text-[10.5px] font-medium text-primary hover:bg-primary hover:text-on-primary"
                  >
                    <ArrowUpCircle size={11} />
                    Promosikan ke Active
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void reviewLearning(sk.id, { action: "forget" })}
                  className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[10.5px] text-ink3 hover:text-danger"
                >
                  <Trash2 size={11} />
                  Lupakan
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Kandidat Decay */}
      {decayCandidates.length > 0 && (
        <div className="rounded-xl border border-warning/40 bg-warning-bg/40 p-4">
          <div className="flex items-center gap-1.5 text-warning">
            <Clock size={13} />
            <h3 className="text-[12px] font-semibold">
              Usulan Pembersihan (Jarang Dipakai · {decayCandidates.length})
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-ink2">
            Catatan berikut belum terpakai lebih dari {settings.decayDays} hari dan dapat dihapus untuk
            menjaga memori tetap bersih.
          </p>
          <div className="mt-2.5 space-y-1.5">
            {decayCandidates.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[11px]"
              >
                <span className="min-w-0 flex-1 truncate font-medium text-ink">
                  {entry.title}
                </span>
                <span className="text-[10px] text-ink3">
                  terakhir dipakai {formatShortDate(entry.lastUsedAt)}
                </span>
                <button
                  type="button"
                  onClick={() => void reviewLearning(entry.id, { action: "forget" })}
                  className="inline-flex h-6 items-center gap-1 rounded bg-danger-bg px-2 text-[10.5px] font-medium text-danger hover:opacity-90"
                >
                  <Trash2 size={10} />
                  Lupakan
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pembelajaran Aktif */}
      <div className="rounded-xl border border-line bg-well p-4">
        <h3 className="text-[12px] font-semibold text-ink">
          Pembelajaran Aktif ({active.length})
        </h3>
        <div className="mt-3 max-h-[260px] space-y-2 overflow-y-auto">
          {active.length === 0 ? (
            <p className="text-[11px] text-ink3">
              Belum ada pembelajaran aktif yang disetujui untuk proyek ini.
            </p>
          ) : (
            active.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-line bg-surface p-2.5 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${typeBadgeClass(entry.type)}`}
                  >
                    {entry.type}
                  </span>
                  <span className="rounded bg-elev px-1.5 py-0.5 text-[10px] text-ink2">
                    {entry.scope}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">
                    {entry.title}
                  </span>
                  <span className="text-[10px] text-ink3">
                    {entry.usageCount}x · {formatShortDate(entry.lastUsedAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => beginEdit(entry)}
                    aria-label={`Edit ${entry.title}`}
                    className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-hov hover:text-ink"
                  >
                    <Edit3 size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void reviewLearning(entry.id, { action: "forget" })}
                    aria-label={`Lupakan ${entry.title}`}
                    title="Lupakan catatan ini"
                    className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10px] text-ink3 hover:bg-danger-bg hover:text-danger"
                  >
                    <Trash2 size={11} />
                    Lupakan
                  </button>
                </div>

                {editingId === entry.id ? (
                  <div className="mt-2 space-y-2 rounded-md border border-line2 bg-well p-2">
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="h-7 w-full rounded border border-line2 bg-surface px-2 text-[11px] text-ink outline-none focus:border-primary"
                    />
                    <textarea
                      rows={2}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded border border-line2 bg-surface p-2 text-[11px] text-ink outline-none focus:border-primary"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded px-2 py-1 text-[10.5px] text-ink3 hover:text-ink"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await reviewLearning(entry.id, {
                            action: "edit",
                            title: editTitle.trim(),
                            content: editContent.trim(),
                          });
                          setEditingId(null);
                        }}
                        className="rounded bg-primary px-2.5 py-1 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover"
                      >
                        Simpan Perubahan
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-ink2">{entry.content}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
