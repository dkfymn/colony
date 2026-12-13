/**
 * Desktop Notification + Optional Sound (Web Audio chime).
 * Menggunakan Electron IPC native Notification bila berjalan di AppImage,
 * dengan fallback Web Notification API saat berjalan di browser dev.
 */

export interface DesktopNotifySettings {
  enabled: boolean;
  soundEnabled: boolean;
  onlyWhenUnfocused: boolean;
}

const STORAGE_KEY = "claude-gui-notifications";

export function loadNotificationSettings(): DesktopNotifySettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DesktopNotifySettings>;
      return {
        enabled: parsed.enabled !== false,
        soundEnabled: parsed.soundEnabled !== false,
        onlyWhenUnfocused: parsed.onlyWhenUnfocused === true,
      };
    }
  } catch {
    // abaikan
  }
  return { enabled: true, soundEnabled: true, onlyWhenUnfocused: false };
}

export function saveNotificationSettings(next: DesktopNotifySettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // abaikan
  }
}

export function playNotificationChime(kind: "done" | "attention"): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === "attention" ? [587.33, 440, 587.33] : [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.2);
    });
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 800);
  } catch {
    // AudioContext tidak tersedia (headless/test) — abaikan
  }
}

export function fireCompletionNotification(options: {
  title: string;
  body: string;
  kind: "done" | "attention";
  settings?: DesktopNotifySettings;
}): void {
  if (typeof window === "undefined") return;
  const cfg = options.settings ?? loadNotificationSettings();
  if (!cfg.enabled) return;

  const isFocused = typeof document !== "undefined" && document.hasFocus?.() === true;
  if (cfg.onlyWhenUnfocused && isFocused) return;

  if (cfg.soundEnabled) {
    playNotificationChime(options.kind);
  }

  const desktopBridge = (
    window as unknown as {
      claudeGuiDesktop?: {
        notify?: (payload: { title: string; body: string; silent?: boolean }) => Promise<unknown>;
      };
    }
  ).claudeGuiDesktop;

  if (desktopBridge && typeof desktopBridge.notify === "function") {
    void desktopBridge
      .notify({
        title: options.title,
        body: options.body,
        // Suara chime sudah diputar oleh Web Audio agar konsisten lintas desktop Linux
        silent: true,
      })
      .catch(() => undefined);
    return;
  }

  // Fallback Web Notification API (mode browser)
  if (typeof Notification !== "undefined") {
    if (Notification.permission === "granted") {
      try {
        new Notification(options.title, { body: options.body, silent: true });
      } catch {
        // abaikan
      }
    } else if (Notification.permission === "default") {
      void Notification.requestPermission().then((perm) => {
        if (perm === "granted") {
          try {
            new Notification(options.title, { body: options.body, silent: true });
          } catch {
            // abaikan
          }
        }
      });
    }
  }
}
