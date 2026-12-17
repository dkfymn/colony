export type AppLocale = "en" | "id";

export interface LocaleStrings {
  sidebar: {
    newSession: string;
    search: string;
    searchPlaceholder: string;
    searchAll: string;
    searchSessions: string;
    searchRecent: string;
    searchActions: string;
    searchNoResults: string;
    searchClose: string;
    searchSwitchTab: string;
    searchOpenRow: string;
    projects: string;
    skills: string;
    mcp: string;
    recent: string;
    openFolder: string;
    noProjects: string;
    noProjectSessions: string;
    sessionActions: string;
    markUnread: string;
    markRead: string;
    pin: string;
    unpin: string;
    addToProject: string;
    filterAll: string;
    filterWaiting: string;
    filterRunning: string;
    today: string;
    yesterday: string;
    earlier: string;
    emptyTitle: string;
    startSession: string;
    rename: string;
    delete: string;
    themeDark: string;
    themeLight: string;
    settings: string;
  };
  topbar: {
    toggleSidebar: string;
    toggleSidePanel: string;
    diff: string;
    files: string;
    terminal: string;
    preview: string;
    sideChat: string;
    moreActions: string;
    checkpoints: string;
    logs: string;
    settings: string;
  };
  statusBar: {
    routerOnline: string;
    routerOffline: string;
    routerChecking: string;
    endpoint: string;
    retryConnection: string;
    lastError: string;
    context: string;
    requestsToday: string;
    tokensToday: string;
    notifications: string;
  };
  welcome: {
    connectingRouter: string;
    subtitle: string;
    openFolder: string;
  };
  composer: {
    placeholder: string;
    attach: string;
    selectFolder: string;
    noProject: string;
    worktreeOn: string;
    worktreeOff: string;
    model: string;
    effort: string;
    mode: string;
    send: string;
    stop: string;
    modeAskDesc: string;
    modePlanDesc: string;
    modeAcceptEditsDesc: string;
    modeSwarmDesc: string;
    modeBypassDesc: string;
    bypassConfirmTitle: string;
    bypassConfirmBody: string;
    bypassConfirmAccept: string;
    bypassConfirmCancel: string;
    compactContext: string;
    visionWarning: string;
  };
  timeline: {
    workedFor: string;
    actions: string;
    action: string;
    thinking: string;
    copy: string;
    copied: string;
    retry: string;
    restore: string;
    showMore: string;
    showLess: string;
    filesChanged: string;
    reviewChanges: string;
  };
}

const EN: LocaleStrings = {
  sidebar: {
    newSession: "New session",
    search: "Search",
    searchPlaceholder: "Search sessions or projects…",
    searchAll: "All",
    searchSessions: "Sessions",
    searchRecent: "Recent",
    searchActions: "Actions",
    searchNoResults: "No results match your search.",
    searchClose: "Close",
    searchSwitchTab: "Switch tab",
    searchOpenRow: "Open",
    projects: "Projects",
    skills: "Skills",
    mcp: "MCP",
    recent: "Sessions",
    openFolder: "Open folder…",
    noProjects: "No projects yet",
    noProjectSessions: "No sessions in this project yet",
    sessionActions: "Session actions",
    markUnread: "Mark as unread",
    markRead: "Mark as read",
    pin: "Pin",
    unpin: "Unpin",
    addToProject: "Add to project",
    filterAll: "All",
    filterWaiting: "Waiting",
    filterRunning: "Running",
    today: "Today",
    yesterday: "Yesterday",
    earlier: "Earlier",
    emptyTitle: "No sessions yet.",
    startSession: "Start a session",
    rename: "Rename",
    delete: "Delete",
    themeDark: "Dark mode",
    themeLight: "Light mode",
    settings: "Settings",
  },
  topbar: {
    toggleSidebar: "Toggle sidebar (Ctrl+B)",
    toggleSidePanel: "Toggle side panel (Ctrl+Shift+B)",
    diff: "Diff",
    files: "Files",
    terminal: "Terminal",
    preview: "Preview",
    sideChat: "Side chat",
    moreActions: "More actions",
    checkpoints: "Checkpoints / Undo",
    logs: "Activity Logs",
    settings: "Settings (Ctrl+,)",
  },
  statusBar: {
    routerOnline: "9Router Ready",
    routerOffline: "9Router Offline",
    routerChecking: "Checking 9Router…",
    endpoint: "Endpoint",
    retryConnection: "Retry connection",
    lastError: "Last error",
    context: "Context",
    requestsToday: "requests",
    tokensToday: "tokens",
    notifications: "Desktop notifications",
  },
  welcome: {
    connectingRouter: "Connecting to 9Router…",
    subtitle: "Describe your goal — pick a project folder only if you want one.",
    openFolder: "Open Folder…",
  },
  composer: {
    placeholder: "Ask anything, @ to mention, / for actions",
    attach: "Attach file, image, or @ reference",
    selectFolder: "Select folder",
    noProject: "No Project",
    worktreeOn: "Worktree isolated",
    worktreeOff: "Direct workspace",
    model: "Model",
    effort: "Effort",
    mode: "Mode",
    send: "Send message (Enter)",
    stop: "Stop generation (Esc)",
    modeAskDesc: "Confirm risky actions before running",
    modePlanDesc: "Read-only exploration and planning",
    modeAcceptEditsDesc: "Auto-accept file edits inside workspace",
    modeSwarmDesc: "Decompose and run parallel agents",
    modeBypassDesc: "Auto-allow tools (secret files & sandbox still enforced)",
    bypassConfirmTitle: "Enable Bypass Mode?",
    bypassConfirmBody:
      "Tools and shell commands inside the workspace will run without prompting. Secret files (.env, SSH keys) and workspace sandbox boundaries remain strictly protected.",
    bypassConfirmAccept: "Enable Bypass",
    bypassConfirmCancel: "Cancel",
    compactContext: "Compact context",
    visionWarning: "Selected model may not support vision/images.",
  },
  timeline: {
    workedFor: "Worked for",
    actions: "actions",
    action: "action",
    thinking: "Thinking…",
    copy: "Copy",
    copied: "Copied",
    retry: "Retry",
    restore: "Restore",
    showMore: "Show more",
    showLess: "Show less",
    filesChanged: "files changed",
    reviewChanges: "Review changes",
  },
};

const ID: LocaleStrings = {
  sidebar: {
    newSession: "Sesi baru",
    search: "Cari",
    searchPlaceholder: "Cari sesi atau proyek…",
    searchAll: "Semua",
    searchSessions: "Sesi",
    searchRecent: "Terbaru",
    searchActions: "Tindakan",
    searchNoResults: "Tidak ada hasil yang cocok.",
    searchClose: "Tutup",
    searchSwitchTab: "Ganti tab",
    searchOpenRow: "Buka",
    projects: "Proyek",
    skills: "Skills",
    mcp: "MCP",
    recent: "Sesi",
    openFolder: "Buka folder…",
    noProjects: "Belum ada proyek",
    noProjectSessions: "Belum ada sesi di proyek ini",
    sessionActions: "Aksi sesi",
    markUnread: "Tandai belum dibaca",
    markRead: "Tandai sudah dibaca",
    pin: "Sematkan",
    unpin: "Lepas sematan",
    addToProject: "Tambahkan ke proyek",
    filterAll: "Semua",
    filterWaiting: "Menunggu",
    filterRunning: "Berjalan",
    today: "Hari Ini",
    yesterday: "Kemarin",
    earlier: "Sebelumnya",
    emptyTitle: "Belum ada sesi.",
    startSession: "Mulai sesi",
    rename: "Ubah nama",
    delete: "Hapus",
    themeDark: "Mode gelap",
    themeLight: "Mode terang",
    settings: "Pengaturan",
  },
  topbar: {
    toggleSidebar: "Buka/tutup sidebar (Ctrl+B)",
    toggleSidePanel: "Buka/tutup side panel (Ctrl+Shift+B)",
    diff: "Diff",
    files: "File",
    terminal: "Terminal",
    preview: "Preview",
    sideChat: "Side chat",
    moreActions: "Menu lainnya",
    checkpoints: "Checkpoints / Undo",
    logs: "Log Aktivitas",
    settings: "Pengaturan (Ctrl+,)",
  },
  statusBar: {
    routerOnline: "9Router Siap",
    routerOffline: "9Router Offline",
    routerChecking: "Memeriksa 9Router…",
    endpoint: "Endpoint",
    retryConnection: "Coba sambung ulang",
    lastError: "Error terakhir",
    context: "Konteks",
    requestsToday: "request",
    tokensToday: "token",
    notifications: "Notifikasi desktop",
  },
  welcome: {
    connectingRouter: "Menghubungkan ke 9Router…",
    subtitle: "Tulis tugas atau pertanyaan Anda — pilih folder proyek hanya bila perlu.",
    openFolder: "Buka Folder…",
  },
  composer: {
    placeholder: "Tanya apa saja, @ untuk menyebut, / untuk aksi",
    attach: "Lampirkan file, gambar, atau @ referensi",
    selectFolder: "Pilih folder",
    noProject: "Tanpa proyek",
    worktreeOn: "Worktree terisolasi",
    worktreeOff: "Workspace langsung",
    model: "Model",
    effort: "Effort",
    mode: "Mode",
    send: "Kirim pesan (Enter)",
    stop: "Hentikan proses (Esc)",
    modeAskDesc: "Konfirmasi sebelum aksi berisiko",
    modePlanDesc: "Mode baca-saja untuk merencanakan",
    modeAcceptEditsDesc: "Otomatis setujui edit file di proyek",
    modeSwarmDesc: "Pecah tugas ke beberapa agent paralel",
    modeBypassDesc: "Auto-izinkan tool (file rahasia & sandbox tetap diblokir)",
    bypassConfirmTitle: "Aktifkan Mode Bypass?",
    bypassConfirmBody:
      "Tool dan perintah shell di dalam proyek akan berjalan tanpa prompt konfirmasi. File rahasia (.env, SSH key) dan batas sandbox proyek tetap dilindungi.",
    bypassConfirmAccept: "Aktifkan Bypass",
    bypassConfirmCancel: "Batal",
    compactContext: "Ringkas konteks",
    visionWarning: "Model aktif kemungkinan belum mendukung input gambar.",
  },
  timeline: {
    workedFor: "Bekerja selama",
    actions: "aksi",
    action: "aksi",
    thinking: "Berpikir…",
    copy: "Salin",
    copied: "Tersalin",
    retry: "Coba lagi",
    restore: "Pulihkan",
    showMore: "Lihat selengkapnya",
    showLess: "Ringkas",
    filesChanged: "file berubah",
    reviewChanges: "Tinjau perubahan",
  },
};

export function getLocaleStrings(locale: AppLocale): LocaleStrings {
  return locale === "id" ? ID : EN;
}
