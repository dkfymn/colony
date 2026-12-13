import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldBan, ShieldCheck } from "lucide-react";
import { useStore, type PermissionItem } from "../store/useStore";
import type { ActionClass, PermissionDecision } from "@claude-gui/shared";

function riskLabel(toolName: string, actionClass?: ActionClass): string {
  if (actionClass) {
    const labels: Record<ActionClass, string> = {
      read: "Read",
      write: "Write",
      shell: "Shell",
      network: "Network",
      delete: "Delete",
    };
    return labels[actionClass];
  }
  if (toolName === "Bash") return "Shell Execution";
  if (toolName === "Edit" || toolName === "Write") return "File Modification";
  return "Tool Execution";
}

function defaultRulePattern(item: PermissionItem): string {
  const tool = item.request.toolName;
  if (tool === "Bash") {
    const cmd = typeof item.request.input["command"] === "string" ? item.request.input["command"].trim() : "";
    const first = cmd.split(/\s+/)[0] ?? "";
    if (first) return `Bash:${first}`;
  }
  return tool;
}

function wellContent(item: PermissionItem): string {
  const input = item.request.input;
  const command = input["command"];
  if (typeof command === "string") return command;
  const filePath = input["file_path"];
  const diff = input["diff"];
  if (typeof filePath === "string") {
    const lines = Array.isArray(diff) ? diff.filter((l) => typeof l === "string").join("\n") : "";
    return lines ? `${filePath}\n${lines}` : filePath;
  }
  return JSON.stringify(input, null, 2);
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-current px-1 font-mono text-[10px] leading-4 opacity-70">{children}</kbd>
  );
}

export function PermissionCard({ item }: { item: PermissionItem }) {
  const respondPermission = useStore((s) => s.respondPermission);
  const addProjectSafetyRule = useStore((s) => s.addProjectSafetyRule);
  const [denyOpen, setDenyOpen] = useState(false);
  const [note, setNote] = useState("");
  const denyInputRef = useRef<HTMLInputElement>(null);

  const pending = item.status === "pending";
  const responding = item.responding === true;
  const decision = item.resolvedDecision;
  const toolName = item.request.toolName;
  const safetyRisk = item.request.safetyRisk;
  const safetyReason = item.request.safetyReason;
  const actionClass: ActionClass = item.request.actionClass ?? (toolName === "Bash" ? "shell" : toolName === "Edit" || toolName === "Write" ? "write" : "read");
  const isDangerous = safetyRisk === "dangerous" || item.request.suppressAlwaysAllowRule === true;

  const resolve = (d: PermissionDecision) => {
    if (!pending || responding) return;
    void respondPermission(item.sessionId, item.toolUseId, d);
  };

  const allowOnce = () => resolve({ behavior: "allow" });
  const allowSession = () => {
    if (isDangerous) return;
    resolve({ behavior: "allow", updatedPermissions: item.request.suggestions });
  };
  const alwaysAllowProject = async () => {
    if (isDangerous || !pending || responding) return;
    await addProjectSafetyRule(actionClass, defaultRulePattern(item), "always_allow");
    resolve({ behavior: "allow", updatedPermissions: item.request.suggestions });
  };
  const alwaysDenyProject = async () => {
    if (!pending || responding) return;
    await addProjectSafetyRule(actionClass, defaultRulePattern(item), "deny");
    resolve({ behavior: "deny", message: note.trim() || "Ditolak permanen untuk proyek ini" });
  };
  const deny = () => resolve({ behavior: "deny", message: note.trim() || "Ditolak oleh user" });

  useEffect(() => {
    if (denyOpen) denyInputRef.current?.focus();
  }, [denyOpen]);

  // Shortcut Y/A/N hanya saat kartu pending & tidak sedang fokus di input.
  // Untuk perintah berbahaya, shortcut A (Allow Session) dinonaktifkan.
  useEffect(() => {
    if (!pending || responding) return;
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const key = e.key.toLowerCase();
      if (key === "y") allowOnce();
      else if (key === "a" && !isDangerous) allowSession();
      else if (key === "n") setDenyOpen(true);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, responding, isDangerous, item.toolUseId]);

  const resolvedLabel = !decision
    ? ""
    : decision.behavior === "deny"
      ? "Ditolak"
      : decision.updatedPermissions
        ? "Diizinkan untuk sesi ini"
        : "Diizinkan sekali";

  return (
    <div
      className={`rounded-[14px] border bg-surface px-4 py-3.5 ${
        pending
          ? isDangerous
            ? "border-danger"
            : "border-primary-border"
          : "border-line"
      }`}
      style={{
        borderLeft: pending
          ? isDangerous
            ? "3px solid var(--danger)"
            : "3px solid var(--primary)"
          : "3px solid var(--border-strong)",
      }}
    >
      <div className="flex items-center gap-2">
        {pending ? (
          <ShieldAlert
            size={16}
            strokeWidth={1.5}
            className={`shrink-0 ${isDangerous ? "text-danger" : "text-primary"}`}
          />
        ) : (
          <CheckCircle2
            size={16}
            strokeWidth={1.5}
            className={`shrink-0 ${decision?.behavior === "deny" ? "text-danger" : "text-success"}`}
          />
        )}
        <span className={`text-[14px] font-semibold ${pending ? "text-ink" : "text-ink2"}`}>
          {pending
            ? (item.request.title ?? `Permission Required · ${toolName}`)
            : `Permission · ${toolName} — ${resolvedLabel}`}
        </span>
        {pending && (
          <span
            className={`ml-auto shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              isDangerous
                ? "border-danger bg-danger-bg text-danger"
                : "border-warning bg-warning-bg text-warning"
            }`}
          >
            {isDangerous ? "Dangerous" : riskLabel(toolName, actionClass)}
          </span>
        )}
      </div>

      {safetyReason && pending && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-lg border border-danger bg-danger-bg px-3 py-2 text-[12px] leading-relaxed text-danger"
        >
          <AlertTriangle size={14} strokeWidth={1.6} className="mt-0.5 shrink-0" />
          <span>{safetyReason}</span>
        </div>
      )}

      {item.request.description && pending && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-ink2">{item.request.description}</p>
      )}
      {item.request.blockedPath && (
        <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] text-warning">
          <AlertTriangle size={12} strokeWidth={1.5} />
          {item.request.blockedPath}
        </p>
      )}

      <div
        className={`mt-3 max-h-44 overflow-auto whitespace-pre rounded-lg border border-line bg-well px-3 py-2.5 font-mono text-[13px] leading-[1.55] ${
          pending ? "text-ink" : "text-ink3"
        }`}
      >
        {wellContent(item)}
      </div>

      {pending ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={allowOnce}
              disabled={responding}
              className={`inline-flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium text-on-primary transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                isDangerous ? "bg-danger hover:opacity-90" : "bg-primary hover:bg-primary-hover"
              }`}
            >
              {isDangerous ? "Confirm Dangerous Once" : "Allow Once"} <Kbd>Y</Kbd>
            </button>
            {!isDangerous && (
              <>
                <button
                  type="button"
                  onClick={allowSession}
                  disabled={responding}
                  title="Izinkan selama sesi ini"
                  className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-line2 bg-elev px-3 text-[13px] font-medium text-ink transition-colors hover:border-primary-border disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Allow Session <Kbd>A</Kbd>
                </button>
                <button
                  type="button"
                  onClick={() => void alwaysAllowProject()}
                  disabled={responding}
                  title={`Simpan aturan Always Allow (${defaultRulePattern(item)}) untuk proyek ini`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-well px-2.5 text-[12px] text-ink2 transition-colors hover:border-success hover:text-success disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <ShieldCheck size={13} strokeWidth={1.5} />
                  Always Allow
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDenyOpen((v) => !v)}
              disabled={responding}
              aria-expanded={denyOpen}
              className="inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium text-danger transition-colors hover:bg-danger-bg disabled:cursor-not-allowed disabled:opacity-60"
            >
              Deny <Kbd>N</Kbd>
            </button>
          </div>
          {denyOpen && (
            <form
              className="fade-in mt-3 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                deny();
              }}
            >
              <input
                ref={denyInputRef}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Tell Claude what to do instead…"
                aria-label="Catatan penolakan"
                className="h-9 min-w-[180px] flex-1 rounded-[10px] border border-line bg-well px-3 text-[13px] text-ink outline-none placeholder:text-ink3 focus:border-danger"
              />
              <button
                type="submit"
                disabled={responding}
                className="h-9 shrink-0 rounded-[10px] border border-danger bg-danger-bg px-3 text-[12px] font-medium text-danger transition-colors hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Deny Once
              </button>
              <button
                type="button"
                disabled={responding}
                onClick={() => void alwaysDenyProject()}
                title={`Simpan aturan Deny permanen (${defaultRulePattern(item)}) untuk proyek ini`}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[10px] border border-danger bg-danger px-3 text-[12px] font-medium text-on-primary transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ShieldBan size={12} strokeWidth={1.6} />
                Always Deny
              </button>
            </form>
          )}
        </>
      ) : (
        decision?.behavior === "deny" && decision.message && (
          <p className="mt-2.5 text-[11px] text-ink3">
            Catatan penolakan: “{decision.message}”
          </p>
        )
      )}
    </div>
  );
}
