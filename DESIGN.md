---
version: alpha
name: Claude Code Local — Warm Terracotta Studio
description: "Complete Google Stitch-compatible design system & layout specification modeled after Anthropic's official Claude Code Desktop GUI: warm charcoal (#141413) & warm parchment (#FAF9F5) surfaces, signature terracotta orange (#D97757), full 3-pane adaptive IDE layouts, structured tool timelines, visual diff review, file explorer, integrated terminal, side chat, and 9Router settings."

colors:
  # Brand & Signature Accents (Claude Terracotta Orange)
  primary: "#D97757"
  primary-hover: "#C46344"
  primary-active: "#B05538"
  primary-subtle: "#2E1F1A"
  primary-border: "#7A4533"
  on-primary: "#FAF9F5"

  # Dark Mode Surfaces (Default — Warm Charcoal, NEVER cold blue-slate)
  background: "#141413"
  sidebar: "#1B1A18"
  surface: "#21201D"
  surface-elevated: "#292824"
  surface-hover: "#302F2B"
  code-bg: "#181715"

  # Dark Mode Borders (Hairline Warm Stone)
  border: "#2E2D29"
  border-strong: "#42403A"

  # Dark Mode Typography (Warm Cream Ink, NEVER harsh #FFFFFF)
  text-primary: "#F5F3EE"
  text-secondary: "#B0AEA5"
  text-muted: "#7D7B74"

  # Light Mode Reference Tokens (Warm Editorial Paper)
  light-background: "#FAF9F5"
  light-sidebar: "#F2F0E8"
  light-surface: "#FFFFFF"
  light-surface-elevated: "#F6F4EC"
  light-border: "#E5E2D8"
  light-text-primary: "#141413"
  light-text-secondary: "#5E5D59"
  light-text-muted: "#8C8A82"

  # Semantic Developer & Diff Tokens (Solid high-readability dark tints)
  success: "#788C5D"
  success-bg: "#21271C"
  diff-add-bg: "#1E281B"
  diff-add-text: "#A9C189"
  danger: "#D1605A"
  danger-bg: "#2D1C1B"
  diff-del-bg: "#2D1B1A"
  diff-del-text: "#E88C86"
  warning: "#D99B4E"
  warning-bg: "#2B2216"
  info: "#6A9BCC"
  info-bg: "#1A242E"

typography:
  display:
    fontFamily: "Newsreader"
    fontSize: "28px"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  h1:
    fontFamily: "IBM Plex Sans"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  h2:
    fontFamily: "IBM Plex Sans"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "IBM Plex Sans"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  prose:
    fontFamily: "IBM Plex Sans"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  caption:
    fontFamily: "IBM Plex Sans"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.01em"
  micro:
    fontFamily: "IBM Plex Sans"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0.03em"
  code:
    fontFamily: "JetBrains Mono"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "0em"
  code-sm:
    fontFamily: "JetBrains Mono"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"

rounded:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
  xl: "18px"
  full: "9999px"

spacing:
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"

components:
  top-bar:
    backgroundColor: "{colors.sidebar}"
    borderBottom: "1px solid {colors.border}"
    height: "44px"
    paddingLeftRight: "12px"
  sidebar-rail:
    backgroundColor: "{colors.sidebar}"
    borderRight: "1px solid {colors.border}"
    width: "260px"
  inspector-drawer:
    backgroundColor: "{colors.code-bg}"
    borderLeft: "1px solid {colors.border}"
    width: "420px"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.md}"
    paddingTopBottom: "8px"
    paddingLeftRight: "14px"
  button-secondary:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.text-primary}"
    border: "1px solid {colors.border-strong}"
    rounded: "{rounded.md}"
    paddingTopBottom: "8px"
    paddingLeftRight: "14px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.sm}"
    paddingTopBottom: "6px"
    paddingLeftRight: "10px"
  control-pill:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.text-secondary}"
    border: "1px solid {colors.border}"
    rounded: "{rounded.md}"
    paddingTopBottom: "5px"
    paddingLeftRight: "10px"
  composer-card:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.border-strong}"
    rounded: "{rounded.xl}"
    paddingTopBottom: "14px"
    paddingLeftRight: "16px"
  tool-call-card:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.border}"
    rounded: "{rounded.lg}"
    paddingTopBottom: "10px"
    paddingLeftRight: "12px"
  permission-card:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.primary-border}"
    rounded: "{rounded.lg}"
    paddingTopBottom: "14px"
    paddingLeftRight: "16px"
  sidebar-item-active:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    paddingTopBottom: "8px"
    paddingLeftRight: "10px"
  badge-waiting:
    backgroundColor: "{colors.primary-subtle}"
    textColor: "{colors.primary}"
    border: "1px solid {colors.primary-border}"
    rounded: "{rounded.full}"
    paddingTopBottom: "2px"
    paddingLeftRight: "8px"
  modal-dialog:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.border-strong}"
    rounded: "{rounded.xl}"
---

## 1. Brand Identity & Design Philosophy

**Claude Code Local (Warm Terracotta Studio)** mengadaptasi bahasa desain khas **Anthropic / Claude Code Desktop**: hangat, tenang, editorial, dan fokus penuh pada keterbacaan kode serta kejelasan alur kerja agent.

### Prinsip Visual Utama
1. **Warm Organic Neutrals, Bukan Cold Cyber-Dark:** Permukaan dark mode berbasis arang hangat (`#141413`, `#1B1A18`, `#21201D`) dan light mode berbasis kertas krem (`#FAF9F5`, `#F2F0E8`). Hindari biru-abu dingin (`#0F172A`), hitam pekat `#000000`, atau putih menyilaukan `#FFFFFF` pada dark mode.
2. **Signature Terracotta Orange (`#D97757`) sebagai Aksen Disiplin:** Warna oranye terakota khas Claude hanya digunakan secara selektif untuk:
   - Emblem/marka geometris starburst di Welcome State & avatar assistant
   - Primary CTA (tombol Send, tombol `Allow Once`, active tab underline)
   - Indikator perhatian aktif: badge **"Waiting on you"**, border kiri kartu *Permission Approval*, tombol Worktree aktif, dan streaming indicator
   - **Jangan** membanjiri layar dengan background oranye atau gradien neon.
3. **Quiet Craftsmanship (Hairline Borders > Heavy Shadows):** Pemisahan panel dan kartu menggunakan garis tipis `1px` hangat (`#2E2D29` dark / `#E5E2D8` light). Shadow halus hanya pada floating composer, popover dropdown, dan modal.
4. **Editorial Hierarchy + Precision Monospace:**
   - Judul sapaan / empty state menggunakan serif hangat **`Newsreader`**.
   - UI kontrol, sidebar, dan prosa respons menggunakan **`IBM Plex Sans`**.
   - Path file, nama tool, argumen command, blok kode, diff, dan terminal wajib menggunakan **`JetBrains Mono`**.
5. **Strict Anti-Slop Rules:**
   - **Dilarang memakai emoji sebagai ikon UI** — gunakan ikon garis **Lucide** (`stroke-width: 1.5`, `14px–18px`).
   - Dilarang memakai gradien ungu/biru, neon glow, atau glassmorphism yang mengganggu kontras kode.

---

## 2. Color System & Dual Theme Mapping

| Semantic Role | Dark Mode (Default) | Light Mode (Warm Paper) | Penggunaan |
| :--- | :--- | :--- | :--- |
| **App Canvas** | `#141413` | `#FAF9F5` | Latar utama area chat & workspace |
| **Sidebar Rail & Top Bar** | `#1B1A18` | `#F2F0E8` | Sidebar kiri & header atas `44px` |
| **Card / Composer / Modal** | `#21201D` | `#FFFFFF` | Composer prompt, tool cards, permission card, modal |
| **Elevated Surface** | `#292824` | `#F6F4EC` | Item sidebar aktif, dropdown menu, control pill |
| **Hover Surface** | `#302F2B` | `#EAE7DC` | Hover state pada baris daftar & tombol ghost |
| **Code / Diff / Terminal Well** | `#181715` | `#F4F2EA` | Latar blok kode, terminal pane, right inspector |
| **Hairline Border** | `#2E2D29` | `#E5E2D8` | Pembatas antar pane, card border standar |
| **Strong Border** | `#42403A` | `#D4D0C5` | Border composer aktif, input focus outline |
| **Text Primary** | `#F5F3EE` *(rasio >16:1)* | `#141413` *(rasio >17:1)* | Prosa chat, judul sesi, kode utama |
| **Text Secondary** | `#B0AEA5` *(rasio >7.8:1)* | `#5E5D59` *(rasio >6.1:1)* | Label kontrol, timestamp, metadata tool |
| **Text Muted** | `#7D7B74` | `#8C8A82` | Placeholder, shortcut hint, nomor baris |
| **Brand Terracotta** | `#D97757` | `#C86443` | Emblem, Send button, Allow Once, Waiting badge |
| **Diff Addition** | BG `#1E281B` / Text `#A9C189` | BG `#E8F0DF` / Text `#3D5A22` | Baris kode ditambah (`+`) & status sukses |
| **Diff Deletion** | BG `#2D1B1A` / Text `#E88C86` | BG `#F9E4E2` / Text `#9E342E` | Baris kode dihapus (`-`) & status error/deny |
| **Info / Branch** | `#6A9BCC` | `#3B6EA5` | Nama git branch, tautan file, status indexing |

---

## 3. Master Layout Architecture & Grid Specifications

### 3.1 Full-Viewport 3-Pane Adaptive IDE Shell (`1440×900` Baseline)
Aplikasi mengisi `100vw × 100vh` (`overflow: hidden`) dengan area scroll independen per pane dan drag-handle `4px` (hairline visual `1px`, menyala `#D97757` saat di-drag):

```text
+=======================================================================================================+
| TOP BAR (height: 44px, bg: #1B1A18, border-bottom: 1px #2E2D29)                                       |
| [PanelLeft] [Starburst] Claude Code  /  my-app  [GitBranch: main] [WT: fix-auth]                      |
|                                               [Density: Normal v] [SideChat] [Diff 4] [Files] [Term] [Gear] |
+========================+================================================+=============================+
| LEFT SIDEBAR           | CENTER AGENT WORKSPACE                         | RIGHT INSPECTOR DRAWER      |
| width: 260px           | flex: 1 (min-width: 480px)                     | width: 420px                |
| range: 220px - 340px   | bg: #141413                                    | range: 340px - 700px        |
| bg: #1B1A18            |                                                | bg: #181715                 |
|                        |  [Scrollable Stream, centered max-w: 820px]    |  [Tabs: Diff | Files | Term]|
|  [+ New Session] [CmdK]|    - User Message Card                         |  +-------------------------+|
|  [Filter: All|Wait|Run]|    - Assistant Prose + Starburst Avatar        |  | Active Tab Content      ||
|                        |    - Collapsible Thinking Accordion            |  | (Diff / Tree / xterm)   ||
|  WAITING ON YOU (1)    |    - Structured Tool Call Cards                |  +-------------------------+|
|   * Fix auth refresh   |    - Inline Permission Approval Card           |                             |
|     my-app · Bash      |                                                |                             |
|                        |  +------------------------------------------+  |                             |
|  MY-APP (3)            |  | FLOATING PROMPT COMPOSER (sticky bottom) |  |                             |
|   > Add OAuth login    |  | Attachment chips                         |  |                             |
|   o Refactor DB pool   |  | Auto-grow textarea                       |  |                             |
|   o Init Hono routes   |  | [Dir] [Model] [Effort] [Mode] [WT] [Send]|  |                             |
|                        |  +------------------------------------------+  |                             |
|  AI-SHORT (1)          |  [Optional Bottom Terminal Split: 220px]       |                             |
|   o Fix export bug     |                                                |                             |
|------------------------|                                                |                             |
| * 9Router :20128 [Sun] |                                                |                             |
+========================+================================================+=============================+
```

### 3.2 Grid, Spacing & Responsive Breakpoint Rules
| Viewport Width | Left Sidebar | Center Stream | Right Inspector | Bottom Terminal |
| :--- | :--- | :--- | :--- | :--- |
| **`>= 1440px` (Desktop Wide)** | Docked `260px` | `flex: 1` (`max-w: 820px` inner) | Docked `440px` (Side-by-Side Diff default) | Optional split `220px` |
| **`1024px – 1439px` (Laptop)** | Docked `240px` | `flex: 1` (`min-w: 440px`) | Docked `380px` (Unified Diff default) | Optional tab di Right Inspector |
| **`< 1024px` (Compact / Split Window)** | Slide-over Drawer (`260px`, backdrop dim) | `100%` full width | Slide-over Drawer (`min(90vw, 440px)`) | Overlay / Tab |

### 3.3 Top Bar Anatomy (`44px`)
- **Zona Kiri:**
  - `PanelLeft` toggle sidebar (`Ctrl+B`), `28×28px` ghost button
  - Starburst icon (`18px`, `#D97757`) + judul `Claude Code` (`13px` semibold)
  - Breadcrumb workspace: `my-app` (`13px`) + Git Branch pill (`GitBranch` icon `#6A9BCC` + `main`, klik untuk buka Git/Worktree popover)
  - Jika sesi berjalan dalam Worktree: pill kecil Terracotta subtle `WT: fix-auth`
- **Zona Kanan:**
  - View Density dropdown (`Summary` / `Normal` / `Verbose`, shortcut `Ctrl+O`)
  - Side Chat toggle (`MessageSquarePlus`, `Ctrl+;`)
  - Segmented Inspector Toggle: `Diff (4)` (badge counter Terracotta jika >0) | `Files` | `Terminal` (`Ctrl+J`)
  - Settings button (`Settings`, `Ctrl+,`)

---

## 4. Complete Screen & Panel Layout Specifications

### Layout 1: Left Session Sidebar (`260px`)
- **Header (`52px`, padding `10px 12px`):**
  - Primary subtle button full-width: `[Plus] New Session` (`bg: #292824`, border `#3F3D38`, hover border `#D97757`, shortcut `Ctrl+N`)
  - Icon button di kanan: `[Search]` buka Command Palette (`Ctrl+K`)
- **Status Filter Row (`32px`, padding `0 12px`):**
  - 3 micro-pill: `All`, `Waiting (1)` (tint `#D97757` saat >0), `Running`
- **Section: `WAITING ON YOU` (sticky top section bila ada sesi butuh approval):**
  - Header uppercase `11px` tracking `0.06em` warna `#D97757`
  - Setiap baris sesi (`min-height: 48px`, padding `8px 10px`, `rounded: 10px`, border kiri `2px solid #D97757`, bg `#2E1F1A`):
    - Baris 1: Dot Terracotta `7px` + Judul sesi (`13px` medium `#F5F3EE`, 1 baris truncate)
    - Baris 2: Nama proyek + jenis prompt (`my-app · Bash permission`, `11px` `#B0AEA5`)
- **Section: Project Groups (`MY-APP`, `AI-SHORT`, dll.):**
  - Collapsible group header (`11px` uppercase `#7D7B74`, tombol `+` muncul saat hover untuk New Session langsung di proyek itu)
  - Baris sesi (`height: 36px`, padding `0 10px`, `rounded: 8px`):
    - Status indicator kiri (`14px`): Spinner terracotta (running), Dot hijau (selesai baru), Circle muted (idle), Dot merah (error)
    - Judul sesi (`13px`, truncate) + waktu relatif kanan (`2m`, `1h`, `11px` muted)
    - Hover actions: ikon Rename (`Pencil`) & Archive/Delete (`Trash2`)
- **Sticky Footer (`42px`, border-top `1px #2E2D29`, padding `0 12px`):**
  - Kiri: Dot status (`#788C5D` Online / `#D1605A` Offline) + `9Router :20128` (`12px`, klik buka tab 9Router di Settings)
  - Kanan: Tombol Theme Toggle (`Sun` / `Moon`, `28×28px`)

---

### Layout 2: Center Agent Stream & Tool Call Anatomy
Kontainer scroll vertikal penuh dengan inner column `max-width: 820px; margin: 0 auto; padding: 20px 24px 160px; gap: 20px`.

#### A. User Message Card
- Rata kanan atau lebar penuh adaptif (`max-width: 85%`, `bg: #292824`, `border: 1px solid #35342F`, `rounded: 14px`, padding `12px 16px`).
- Baris atas (jika ada attachment): chip `@src/routes/auth.ts` (`JetBrains Mono 11px`) atau thumbnail gambar (`56×56px`, `rounded: 8px`).
- Teks prompt: `IBM Plex Sans 14px`, line-height `1.6`, warna `#F5F3EE`.

#### B. Assistant Turn Stack (Langsung di atas canvas `#141413`)
1. **Header Baris Tipis:** Emblem Starburst `#D97757` (`18px`) + label `Claude` + micro-badge model (`opus · 9router`, `11px` `#7D7B74`).
2. **Collapsible Thinking Block:**
   - Collapsed (`height: 28px`): `[ChevronRight] Thought for 4.2s` (`12px` `#7D7B74`).
   - Expanded: box border kiri `2px solid #42403A`, padding-left `12px`, teks `13px` `#B0AEA5` (scroll max-height `240px`).
3. **Structured Tool Call Cards (5 Varian Spesifik):**
   - **`Read` / `Glob` / `Grep` Card (Low Noise):** 1 baris ringkas (`height: 34px`, `bg: #21201D`, `border: 1px #2E2D29`, `rounded: 10px`): `[FileText] Read  src/routes/auth.ts  (142 lines)  [Check #788C5D]`. Multi-read berurutan dapat dikelompokkan dalam 1 accordion: `Read 4 files ▾`.
   - **`Edit` / `Write` Card:** Header `[FileDiff] Edit  src/routes/auth.ts` + badge `+24` (`#A9C189`) `-6` (`#E88C86`) + tombol kanan `Open in Diff →`. Saat di-expand: mini unified diff well (`#181715`, `JetBrains Mono 12px`, max-height `220px`).
   - **`Bash` Card:** Header `[Terminal] Bash` + command preview `npm test -- auth.spec.ts` (`JetBrains Mono 12px`) + status pill (`Running…` / `Exit 0` hijau / `Exit 1` merah) + durasi `1.8s`. Saat di-expand: terminal stdout/stderr monospace + tombol Copy output.
   - **`MCP Tool` Card:** Header `[Plug] mcp:postgres · query` + JSON input/output collapsible.
   - **`Subagent` Nested Card:** Container border kiri `2px solid #6A9BCC`, header `[GitFork] Subagent · Codebase Researcher (3 tool calls)`, bisa di-expand untuk melihat sub-timeline.
4. **Assistant Prose & Code Blocks:**
   - Prosa Markdown `15px` line-height `1.65` `#F5F3EE`.
   - Code block: header bar `#21201D` berisi nama bahasa + tombol `[Copy]`, body `#181715` `JetBrains Mono 13px` syntax highlighted (`shiki`).
5. **Turn Footer (Subtle Metadata):** Durasi, token in/out (`3.2k in · 840 out`), tombol `Copy`, `Retry`, `Fork from here`, serta opsional 2–3 **Prompt Suggestion Chips** (`--prompt-suggestions`).

#### C. Inline Permission Approval Card (High Priority)
- Container: `bg: #21201D`, `border: 1px solid #7A4533`, `border-left: 3px solid #D97757`, `rounded: 14px`, padding `14px 16px`.
- Header: `[ShieldAlert #D97757]` + `Permission Required · Bash Command` (`14px` semibold) + risk pill kanan (`Shell Execution`, bg `#2B2216`, text `#D99B4E`).
- Body: Well `#181715` (`rounded: 8px`, padding `10px 12px`) menampilkan perintah eksak atau unified diff lengkap (`JetBrains Mono 13px`, scroll bila >10 baris + tombol `Expand full`).
- Action Row:
  - **`Allow Once`** (`bg: #D97757`, text `#FAF9F5`, kbd `Y`)
  - **`Allow for Session`** (`bg: #292824`, border `#42403A`, text `#F5F3EE`, kbd `A`)
  - **`Deny`** (ghost, text `#D1605A`, kbd `N`) + input opsional 1 baris saat Deny diklik: *"Tell Claude what to do instead…"*

#### D. Floating Prompt Composer (Sticky Bottom, `max-width: 820px`)
- Elevated card: `bg: #21201D`, `border: 1px solid #42403A`, `rounded: 18px`, shadow `0 10px 30px rgba(0,0,0,0.35)`. Saat fokus: `border-color: #D97757`.
- **Top Strip (opsional):** Banner peringatan merah/kuning jika `9Router Offline` (tepat menempel di atas composer) + chip lampiran file/gambar.
- **Middle Input:** Auto-grow textarea (`min-h: 44px`, `max-h: 200px`), mendukung `@` File Mention Popover & `/` Slash Command Popover (floating menu tepat di atas kursor/composer, `bg: #292824`, `border: 1px #42403A`, `rounded: 12px`).
- **Bottom Control Rail (`height: 36px`, flex justify-between):**
  - **Kiri (wrap rapi, gap `6px`):**
    1. `[Folder] my-app v` (Project picker)
    2. `[Cpu] opus · 9router v` (Model selector: grup Aliases `opus/sonnet/haiku/fable` + daftar dinamis `9router`)
    3. `[Gauge] High v` (Effort: `Low`, `Medium`, `High`, `XHigh`, `Max`)
    4. `[Shield] Ask v` (Permission Mode: `Ask (Manual)`, `Accept Edits`, `Plan`, `Auto`)
    5. `[GitBranch] Worktree` (Toggle pill — menyala `#2E1F1A` + text `#D97757` saat aktif)
  - **Kanan (gap `8px`):**
    - `[Paperclip]` Attach file/image (`28×28px` ghost)
    - **Send / Stop Button (`32×32px`, `rounded: 10px`):**
      - Idle + teks terisi: `bg: #D97757`, ikon `[ArrowUp #FAF9F5]`
      - Streaming aktif: `bg: #2D1C1B`, border `#D1605A`, ikon `[Square #D1605A]` (Stop)

---

### Layout 3: Right Inspector Drawer — Semua 3 Tab Lengkap

#### Tab 1: Visual Diff Review (`Diff (4)`)
```text
+--------------------------------------------------+
| [Diff (4)]*  [Files]  [Terminal]         [Split|Uni] |  <- Inspector Header (40px)
+--------------------------------------------------+
| CHANGED FILES (4)          [Stage All] [Revert]  |  <- File List (max-h: 180px, scrollable)
| > M  src/routes/auth.ts              +24   -6    |  <- Active selected row (#292824)
|   M  src/lib/jwt.ts                  +18   -2    |
|   A  src/tests/auth.spec.ts          +64   -0    |
|   M  package.json                     +1   -0    |
+--------------------------------------------------+
| src/routes/auth.ts        [Copy Path] [Revert]   |  <- File Action Sub-bar (34px)
+--------------------------------------------------+
|  40  40 |   const payload = decode(raw);         |  <- Code Diff Viewport (flex: 1)
|  41     | - return verifyLegacy(payload);        |     bg: #2D1B1A, text: #E88C86
|      41 | + const ok = verifyV2(payload);        |     bg: #1E281B, text: #A9C189
|      42 | + if (!ok) throw new AuthError();  [+] |     Hover line -> [+] Add Comment button
|  +--------------------------------------------+  |
|  | Comment on line 42:                        |  |  <- Inline Comment Box (opens on [+])
|  | "Also log the token expiry timestamp here" |  |
|  |                     [Cancel] [Send to Chat]|  |
|  +--------------------------------------------+  |
+--------------------------------------------------+
```
- Mendukung toggle **Unified** (default di panel `<= 480px`) dan **Side-by-Side** (saat panel di-drag lebar `> 560px` atau mode expand).
- Klik `+` di gutter nomor baris membuka inline comment box yang langsung mengirim konteks `file:line` + komentar review ke sesi Claude aktif.

#### Tab 2: File Explorer & Quick Inspector (`Files`)
```text
+--------------------------------------------------+
| [Diff (4)]  [Files]*  [Terminal]                 |
+--------------------------------------------------+
| [Search icon] Filter files...                    |  <- Quick filter input (32px)
+--------------------------------------------------+
| v src/                                           |  <- Collapsible File Tree (40% height, resizable)
|   v routes/                                      |
|       auth.ts  [M]                               |     Git status badge (M/A/U) di kanan
|       sessions.ts                                |
|   > lib/                                         |
|   package.json                                   |
+--------------------------------------------------+
| src/routes/auth.ts   [@ Attach to Chat] [Copy]   |  <- Code Viewer Header (34px)
+--------------------------------------------------+
|  1 | import { Hono } from 'hono';                |  <- Read-only Syntax Highlighted Code
|  2 | import { verifyV2 } from '../lib/jwt';      |     JetBrains Mono 12.5px, bg: #181715
|  3 | ...                                         |
+--------------------------------------------------+
```
- Menghormati `.gitignore` secara default (dengan toggle ikon mata untuk menampilkan dotfiles).
- Tombol `@ Attach to Chat` langsung menempelkan file tersebut ke chip Prompt Composer.

#### Tab 3: Integrated Terminal (`Terminal`, `Ctrl+J`)
- Bisa ditampilkan sebagai tab di Right Inspector **atau** di-dock ke Bottom Split (`height: 220px`) via tombol layout `[Dock Bottom / Dock Right]`.
- Header bar (`34px`, `#1B1A18`): tab shell (`zsh · my-app`, `+ New Terminal`), tombol `Clear`, `Kill`, dan `Dock`.
- Canvas terminal: `xterm.js`, latar `#141413`, font `JetBrains Mono 13px`, palet ANSI selaras tema hangat (hijau `#A9C189`, merah `#E88C86`, kuning `#D99B4E`, biru `#6A9BCC`, oranye kursor `#D97757`).

---

### Layout 4: Empty / Welcome State ("New Session")
```text
+------------------------+--------------------------------------------------------------------+
| LEFT SIDEBAR (260px)   | TOP BAR (minimal: [PanelLeft] Claude Code               [Gear])   |
|                        +--------------------------------------------------------------------+
| [+ New Session]  [⌘K]  |                                                                    |
|                        |                                                                    |
| MY-APP                 |                          [Starburst 40px #D97757]                  |
|  o Add OAuth login     |                     What are we building today?                    |
|  o Refactor DB pool    |                         (Newsreader 28px)                          |
|                        |                                                                    |
| AI-SHORT               |        [Folder: my-app]*   [Folder: ai-short]   [+ Open Folder...] |
|  o Fix export bug      |                                                                    |
|                        |      +------------------------------------------------------+      |
|                        |      | Describe a task, bug, or feature to build...         |      |
|                        |      |                                                      |      |
|                        |      | [my-app v] [opus·9router v] [High v] [Ask v] [WT] [↑]|      |
|                        |      +------------------------------------------------------+      |
|                        |                                                                    |
|                        |      [Inspect codebase]  [Fix failing test]  [Review diff]         |
|------------------------|                                                                    |
| * 9Router :20128 [Sun] |                                                                    |
+------------------------+--------------------------------------------------------------------+
```

---

### Layout 5: Side Chat Rail (`Ctrl+;`) & Command Palette (`Ctrl+K`)
- **Side Chat (`Ctrl+;`):** Drawer melayang/split ramping `360px` di sisi kanan chat utama (border kiri `1px #42403A`, header `Side Chat · Context-isolated` + tombol `Close`), memungkinkan user bertanya cepat soal file/diff tanpa mengotori history sesi coding utama.
- **Command Palette (`Ctrl+K`):** Overlay dialog terpusat di atas layar (`width: 560px`, `top: 18vh`, `bg: #21201D`, `border: 1px #42403A`, `rounded: 14px`):
  - Input pencarian instan (`height: 46px`)
  - Grup hasil: **Sessions**, **Projects**, **Commands** (`New Session`, `Switch Model`, `Toggle Diff`, `Toggle Theme`, `Compact Context`), dan **Files** di workspace aktif, lengkap dengan keyboard shortcut badge di kanan.

---

### Layout 6: Settings & 9Router Configuration Modal (`Ctrl+,`)
- Modal `780×560px` (`bg: #21201D`, `border: 1px #42403A`, `rounded: 16px`, backdrop `rgba(10,10,9,0.65)`).
- **Rail Kiri (`190px`, `bg: #1B1A18`):**
  1. `General & Appearance` (Theme Warm Dark / Warm Light / System, Font size, View Density default, Notifications)
  2. `9Router & Models` *(active pill `#292824` + left bar `#D97757`)*
  3. `Permissions & Safety` (Default mode, Allowed/Disallowed tools list, warning merah untuk bypass)
  4. `MCP & Skills` (Status koneksi MCP servers + daftar skills & `CLAUDE.md` yang terdeteksi)
- **Konten Kanan (`9Router & Models`):**
  - Card koneksi: Input `Base URL` (`http://127.0.0.1:20128/v1`), tombol `Test Connection`, status badge `Connected · 14ms` (`#788C5D`)
  - Field `Auth Token`: Read-only masked badge `Configured in ~/.claude/settings.json` (tidak pernah menampilkan raw key)
  - Tabel Mapping Alias (4 baris rapi):
    - `OPUS` → dropdown `top-models[1m]`
    - `SONNET` → dropdown `top-models[1m]`
    - `HAIKU` → dropdown `top-models[1m]`
    - `FABLE` → dropdown `Deepseek-V4.1-Flash`
  - Footer modal: `Reset` (ghost) + **`Save & Sync to settings.json`** (`#D97757` primary).

---

## 5. Complete UI State Matrix

| State | Visual Treatment |
| :--- | :--- |
| **Streaming Active** | Starburst berputar lembut (atau statis jika `reduced-motion`), tombol Send berubah jadi tombol **Stop** (`#D1605A`), sesi di sidebar menampilkan spinner kecil `#D97757`. |
| **Waiting on Permission** | Sesi naik ke grup `WAITING ON YOU` di sidebar dengan dot `#D97757`; kartu Permission Approval tampil menonjol dengan border kiri `3px #D97757`. |
| **9Router Offline / Rate Limited** | Dot footer sidebar berubah merah `#D1605A`; banner compact muncul menempel di atas composer (`bg: #2D1C1B`, border `#D1605A`) dengan pesan jelas + tombol `Retry` & `Switch Model`. |
| **Parallel Session Warning** | Jika 2 sesi aktif menunjuk `cwd` yang sama tanpa worktree, muncul pill info kuning lembut (`#2B2216`, `#D99B4E`): *"Another session is active in my-app — Isolate in Worktree?"* |
| **Empty Diff / Non-Git Repo** | Tab Diff menampilkan ilustrasi garis minimal + teks *"Working tree clean"* (atau *"Git not initialized"* + tombol `Initialize Git`). |
| **Long Session Context Near Limit** | Micro-bar di footer composer berubah hangat ke `#D99B4E` + chip 1 klik `/compact`. |

---

## 6. Interaction, Motion & Accessibility Rules

- **Transitions:** `150ms cubic-bezier(0.2, 0, 0, 1)` untuk hover/border/color; `200ms` untuk expand/collapse accordion & drawer. Hindari animasi layout-thrashing.
- **Cursor:** `cursor: pointer` pada semua tombol, tab, accordion, dan baris sesi; `col-resize` / `row-resize` pada handle pane.
- **Keyboard Focus:** Focus ring wajib terlihat jelas (`outline: 2px solid #D97757; outline-offset: 2px`).
- **Reduced Motion:** Wajib hormati `@media (prefers-reduced-motion: reduce)`.
- **Core Keyboard Shortcuts:** `Ctrl+N` New Session, `Ctrl+K` Command Palette, `Ctrl+B` Toggle Sidebar, `Ctrl+J` Toggle Terminal, `Ctrl+O` Cycle View Density, `Ctrl+;` Toggle Side Chat, `Ctrl+,` Settings, `Y / A / N` saat Permission Card aktif.

---

## 7. Ready-to-Use Google Stitch Screen Prompts

> **Catatan Cara Pakai di Google Stitch:**
> Saat Anda meng-upload `DESIGN.md` ke Stitch, Stitch terlebih dahulu membuat **papan Design System** (token warna, font, komponen). Setelah papan Design System itu terbuat dan terpilih, jalankan **satu per satu prompt layar di bawah ini** di kanvas **Web / Desktop (1440×900)** untuk men-generate seluruh mockup halaman aplikasinya.

### Stitch Screen 1 — Main 3-Pane IDE Workspace (Dark Mode + Diff Review)
> Create a Desktop Web Application screen (`1440x900`) for **Claude Code Local** strictly in **Dark Mode** using our Design System (`#141413` warm charcoal canvas, `#1B1A18` sidebar and 44px top bar, `#21201D` cards and composer, `#181715` code/diff panel, `#2E2D29` hairline borders, `#F5F3EE` warm cream text, `#D97757` signature terracotta orange accent, `IBM Plex Sans` UI, `JetBrains Mono` code, crisp Lucide 1.5px line icons, zero emoji icons).
>
> Layout — Full-viewport 3-pane IDE shell:
> 1. **Top Bar (44px, #1B1A18):** Left sidebar toggle, terracotta starburst icon + "Claude Code", workspace breadcrumb `my-app`, blue-slate git branch pill `main`, right side controls: `Normal` density dropdown, Side Chat icon, segmented buttons `Diff (4)` (active), `Files`, `Terminal`, and Settings gear icon.
> 2. **Left Sidebar (260px, #1B1A18):** Full-width `+ New Session` button + search icon button, status filter pills (`All`, `Waiting 1`, `Running`), highlighted `WAITING ON YOU` section with terracotta accent row "Fix auth token refresh · my-app · Bash permission", project groups `MY-APP` ("Add OAuth login", "Refactor DB pool") and `AI-SHORT` ("Fix export bug"), and sticky footer showing green dot `9Router :20128` + theme toggle icon.
> 3. **Center Agent Stream (#141413, centered 820px max-width column):**
>    - User message card (`#292824`, rounded 14px): "Fix the expired JWT refresh logic in auth.ts and run the auth test suite."
>    - Assistant response directly on `#141413` canvas with terracotta starburst avatar and `opus · 9router` micro label: collapsed `Thought for 4.2s` accordion, compact `Edit src/routes/auth.ts  +24 -6  Done` tool card, and a prominent inline **Permission Required · Bash Command** card (`#21201D`, 3px `#D97757` left border) showing `npm test -- auth.spec.ts` in a `#181715` code well with three buttons: terracotta `Allow Once (Y)`, secondary `Allow for Session (A)`, and red ghost `Deny (N)`.
>    - Floating rounded Prompt Composer at the bottom (`#21201D`, 18px radius, `#42403A` border) with placeholder "Message Claude Code...", bottom control rail pills (`my-app`, `opus · 9router`, `High`, `Ask`, `Worktree`), paperclip attach button, and terracotta `#D97757` squircle Send button.
> 4. **Right Inspector Drawer (420px, #181715):** Header tabs `Diff (4)` (active `#D97757` underline), `Files`, `Terminal`, plus `Unified / Split` toggle. Top changed-files list (`M src/routes/auth.ts +24 -6` selected, `M src/lib/jwt.ts +18 -2`, `A src/tests/auth.spec.ts +64 -0`). Bottom unified syntax-highlighted code diff in `JetBrains Mono` with muted sage green additions (`#1E281B` bg / `#A9C189` text), soft terracotta-red deletions (`#2D1B1A` bg / `#E88C86` text), and an open inline review comment box on line 42 with `Send to Chat` button.

### Stitch Screen 2 — Welcome / New Session State (Dark Mode)
> Create a Desktop Web Application screen (`1440x900`) for the **New Session / Welcome State** of **Claude Code Local** in **Dark Mode** (`#141413` canvas, `#1B1A18` 260px left sidebar with sessions and `9Router :20128` footer, right inspector hidden). Center the main area vertically and horizontally: a clean geometric 8-ray terracotta starburst emblem (`40px`, `#D97757`), `Newsreader` serif heading `28px` reading "What are we building today?", a horizontal strip of recent project folder pills (`my-app` selected, `ai-short`, `+ Open Folder...`), the elevated rounded Prompt Composer (`max-width: 720px`) with `9router` model, effort, permission mode, and worktree controls, and 4 subtle starter chips below (`Inspect codebase`, `Fix a failing test`, `Review git diff`, `Plan a new feature`).

### Stitch Screen 3 — Files Explorer & Integrated Bottom Terminal Layout
> Create a Desktop Web Application screen (`1440x900`) of **Claude Code Local** in **Dark Mode** showing the workspace with the **Right Inspector on the `Files` tab** (top collapsible file tree with git `M`/`A` badges, bottom read-only syntax-highlighted TypeScript code viewer for `src/routes/auth.ts` with `@ Attach to Chat` button) AND a **docked bottom Integrated Terminal panel (`220px` height)** underneath the center chat showing tab `zsh · my-app`, `+` button, and clean `JetBrains Mono` test output (`PASS src/tests/auth.spec.ts`) on `#141413` background with terracotta cursor `#D97757`.

### Stitch Screen 4 — Settings & 9Router Provider Modal
> Create a Desktop Web Application modal overlay (`780x560px`, `#21201D` surface, `#42403A` border, 16px radius) centered over the dimmed **Claude Code Local** Dark Mode workspace. Left navigation rail (`190px`, `#1B1A18`) with items `General & Appearance`, active `9Router & Models` (with `#D97757` indicator), `Permissions & Safety`, and `MCP & Skills`. Right content panel showing `Base URL` input `http://127.0.0.1:20128/v1` with green badge `Connected · 14ms` and `Test` button, masked read-only `Auth Token` status (`Configured in ~/.claude/settings.json`), a 4-row Model Alias Mapping table (`OPUS`, `SONNET`, `HAIKU` -> `top-models[1m]`; `FABLE` -> `Deepseek-V4.1-Flash`), and a terracotta primary button `Save & Sync to settings.json`.

### Stitch Screen 5 — Warm Paper Light Mode Variant (Main Workspace)
> Create the **Light Mode (Warm Editorial Paper)** version of the **Claude Code Local** 3-Pane IDE Workspace (`1440x900`) using our Light Mode tokens: `#FAF9F5` warm parchment main canvas, `#F2F0E8` left sidebar and top bar, `#FFFFFF` composer and cards, `#F4F2EA` code/diff well, `#E5E2D8` hairline borders, `#141413` charcoal primary ink, `#5E5D59` secondary ink, `#C86443` terracotta accent, `#E8F0DF` diff additions, and `#F9E4E2` diff deletions. Keep the exact same 3-pane layout, permission approval card, and visual diff review panel as Screen 1.
