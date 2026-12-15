# Colony — Design System & Layout Specification (Stitch Reference)

## 1. Product Identity & Aesthetic Direction
- **App Name:** Colony
- **Category:** Local-first desktop AI coding agent & multi-agent swarm workshop (Electron + Hono + React, backed by local 9Router).
- **Visual Direction:** Calm, tactile warm workshop — editorial clarity inspired by Claude Desktop combined with Antigravity's uncluttered workspace chrome. No neon gradients, no purple glows, no crowded toolbars, no loud orange focus rings or orange sidebar chrome.
- **Logo Mark (Swarm Cluster L2):** Geometric 7-circle hexagonal constellation — one terracotta core circle (`#D97757` on dark / `#C6613F` on light) surrounded by 6 alternating solid satellite circles (3 larger primary `#FAF9F5` / `#262624`, 3 smaller secondary `#C2C0B6` / `#77756D`). No opacity fading.

---

## 2. Color System

### Dark Theme — Warm Charcoal (Default)
| Token | Hex | Usage |
|---|---|---|
| `--bg-app` | `#262624` | Main center canvas background |
| `--bg-sidebar` | `#1F1E1D` | Left sidebar & right side panel header/chrome |
| `--bg-surface` | `#30302E` | Composer card, popovers, subtle pills |
| `--bg-surface-2` | `#3A3A37` | Hover states, active neutral selections, elevated badges |
| `--bg-inset` | `#1B1B1A` | Right side panel body, code blocks, inset inputs |
| `--border` | `#3E3E3A` | 1px subtle structural hairlines |
| `--border-strong` | `#54544F` | Emphasized neutral borders & resize handles |
| `--text-primary` | `#FAF9F5` | Primary headings, active text, `Colony` wordmark, `New session` |
| `--text-secondary` | `#C2C0B6` | Navigation labels, body copy, subtle controls |
| `--text-tertiary` | `#9C9A92` | Icons, metadata, timestamps, section headers |
| `--text-disabled` | `#6F6E68` | Disabled controls |
| `--accent` | `#D97757` | Brand core mark, primary send action, subtle active indicators (used sparingly!) |
| `--accent-strong` | `#C6613F` | Primary send button fill |
| `--success` | `#8DB26B` | Router ready dot, git additions |
| `--warning` | `#D9A441` | Auto-accept mode badge, waiting status dot |
| `--danger` | `#E5645B` | Router offline/error state, Bypass mode, Stop button |

### Light Theme — Warm Off-White
| Token | Hex | Usage |
|---|---|---|
| `--bg-app` | `#FAF9F5` | Main canvas |
| `--bg-sidebar` | `#F0EEE6` | Sidebar & side panel chrome |
| `--bg-surface` | `#FFFFFF` | Composer card & menus |
| `--bg-surface-2` | `#F5F4ED` | Hover & active neutral pill |
| `--bg-inset` | `#F0EEE6` | Code wells & side panel body |
| `--border` | `#E8E6DC` | Hairlines |
| `--text-primary` | `#141413` | Primary text |
| `--text-secondary` | `#55544F` | Secondary text |
| `--text-tertiary` | `#77756D` | Muted icons & labels |
| `--accent` | `#C6613F` | Warm terracotta accent |

---

## 3. Typography
- **Display / Brand (`font-display`):** `Newsreader` (serif, regular 400, tracking `-0.01em`). Used for the `Colony` wordmark (`24px` in left sidebar header) and the Welcome screen live greeting headline (`32px`, line-height `40px`).
- **UI Sans (`font-sans`):** `Inter` (400 / 500 / 600). Used for navigation, buttons, composer input (`15px`), assistant prose (`15px`), and status chrome.
- **Monospace (`font-mono`):** `JetBrains Mono` (400 / 500). Used for model IDs, git branches, file paths, code blocks, and tabular counters.

---

## 4. Application Shell & Layout (Desktop `1440×900`)
- **No Top Bar:** Full-height 3-pane layout with zero horizontal full-width top bar.
- **Bottom Status Bar (`26px` height):** Full-width subtle footer (`#1F1E1D`, top border `#3E3E3A`):
  - Left: `9Router Ready` (green dot) or `9Router Offline` (red dot), clickable for connection popover.
  - Center: active model ID in mono (`top-models[1m]`).
  - Right: daily usage counter (`requests · tokens`) + notification bell.
- **Smooth Resizable Side Panels:**
  - Both Left Sidebar (`220–420px`, default `276px`) and Right Side Panel (`320–780px`, default `460px`, expandable to `~70%`) animate smoothly on open & close (`240ms cubic-bezier(0.22, 1, 0.36, 1)`) and resize smoothly via edge drag handles.

---

## 5. Screen Breakdown

### Screen 1: Welcome / Home Screen (Left Sidebar Open, Right Side Panel Closed)
- **Left Sidebar (`276px`, `#1F1E1D`, right border `#3E3E3A`):**
  - Top row (`52px`): Left sidebar toggle icon (`19px`) + **`Colony`** in `Newsreader 24px` (`#FAF9F5`) — visibly larger than items below.
  - Vertical nav stack (no orange tints, no borders, generous `40px` rows, `15px` Inter, `18px` icons):
    1. `+ New session` (white `#FAF9F5` text, transparent bg, no border)
    2. `Search` (toggles clean inline search box)
    3. `Projects >` (expands workspace list + `Open folder…`)
    4. `Skills` (opens Skills & GitHub discovery modal)
    5. `MCP` (opens MCP servers modal)
  - Subtle hairline divider (`#3E3E3A`).
  - Scrollable recent sessions list (`14px`, neutral `#3A3A37` active highlight, no filter pills, no orange CTA button).
  - Sticky bottom footer (`48px`): `Light mode` toggle (`14px`, `17px` icon) on left + `Settings` gear (`17px`) on right.
- **Center Canvas (`#262624`):**
  - Top-right corner: single floating `PanelRight` toggle icon (`Ctrl+Shift+B`) to open the Right Side Panel.
  - Top-left corner (only appears smoothly when Left Sidebar is closed): floating `PanelLeft` toggle icon + `Colony` wordmark.
  - Vertically centered hero stack (`max-w-[768px]`):
    1. Bare **L2 Swarm Cluster** mark (`38px`).
    2. Live AI-generated serif headline (`Newsreader 32px`) fetched from 9Router on every app launch — while no greeting text has been fetched yet, the headline stays `Connecting to 9Router…` (a failed/empty greeting never shows `9Router Offline` or `Retry` here; offline status remains in the StatusBar, and a previously fetched greeting stays displayed).
    3. Single row of up to 4 workspace project chips (`folder` + name + mono branch, neutral active elevation `#3A3A37`, `+ More…` dropdown; NO `Open Folder` button).
    4. **Prompt Composer Card** (`rounded-[18px]`, `#30302E`, single calm `#3E3E3A` border with NO orange focus border/glow on click):
       - Borderless textarea (`15px`, placeholder `"Message, @ for context, / for commands"`).
       - Bottom toolbar inside card: left side ONLY `+` (Attach), Folder selector pill, Model selector pill; right side circular/rounded `Send` (`↑`) button (`#C6613F` active, `#3A3A37` disabled).
    5. **Below Composer Row** (`justify-between`, directly underneath the composer card):
       - Left: `Effort` dropdown pill (`High ▾`, opens **downward**).
       - Right: `Permission / Mode` dropdown pill (`Ask ▾` with Ask / Plan / Auto-accept / Swarm / Bypass, opens **downward**).
    - No starter suggestion chips beneath the composer.

### Screen 2: Active Conversation + Antigravity-Style Right Side Panel Open
- **Center Canvas:**
  - Clean scrolling conversation timeline (`max-w-[768px]`): left-aligned user bubbles, L2 Swarm Cluster assistant avatar + model badge, collapsible tool cards, markdown prose + inset code blocks, pinned Composer at the bottom.
- **Right Side Panel (`460px`, `#1B1B1A` body, `#1F1E1D` header):**
  - **Top Dynamic Tab Bar (`44px`):** Open dynamic tabs only (e.g., open file `App.tsx`, `Terminal`, `Browser`, `Side Question`, `Review`) + circular `+` button (opens Launcher Home) on left; `Expand` (`Maximize2`) + `Close Panel` (`PanelRight`) on right. Zero static `Diff`, `Preview`, `Logs`, or `Undo` tabs.
  - **Launcher Home View (default on open or clicking `+`):**
    - Rounded pill search bar (`Search or enter a URL`) + `⋮` options button.
    - Clean quick-action list (`14px`, `16px` icons): `Review`, `Open File`, `Terminal`, `Browser`, `Side Question`, `Plugins >`.
    - Grouped sections with subtle pill count badges:
      - `Artifacts` (project markdown docs like `Design`, `Prd`, `CLAUDE.md`)
      - `Side Questions` (opened isolated read-only side chats)
      - `Background Tasks` (recent command/tool runs with `See all` link)
