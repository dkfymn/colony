# Graph Report - claude-GUI  (2026-12-14)

## Corpus Check
- 144 files · ~178,528 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: .out 8, .log 5, .ico 2)

## Summary
- 2350 nodes · 6164 edges · 100 communities (92 shown, 8 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 129 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ea3ef21a`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- SessionManager
- StoreState
- auto-learn-manager.ts
- swarm-manager.ts
- ModelRouter
- useStore.ts
- Inspector.tsx
- HttpBackendClient
- types.ts
- config.ts
- BackendClient
- Composer
- HttpBackendClient.ts
- intelligence.ts
- shared/src/index.ts
- ref_node_path
- skillspector-gate.ts
- useStore
- Semantic Developer & Diff Tokens (Solid high-readability dark tints)
- productivity.ts
- session-manager.ts
- SafetyPolicyStore
- compilerOptions
- events.ts
- compilerOptions
- createApp
- client.ts
- compilerOptions
- server/package.json
- HttpBackendClient.test.ts
- createBackendClient.ts
- Timeline.tsx
- spike8-sdk.js
- ref_node_fs
- safety-policy.ts
- sdk-engine.ts
- MockBackendClient
- skill-discovery-manager.ts
- router-client.ts
- skill-discovery.ts
- MockBackendClient.ts
- Product Requirements Document (PRD) — Claude Code Local GUI (9Router Edition)
- safety.ts
- shared/package.json
- command-registry.ts
- app.ts
- efficiency-p1.test.ts
- parser.ts
- productivity-manager.ts
- notFoundError
- compilerOptions
- ToolCard.tsx
- spike3-runner.py
- EncryptedSecretStore
- dependencies
- quality.ts
- terminal-manager.ts
- MemoryScope
- skill-selector.ts
- router.ts
- permission.ts
- server/src/index.ts
- QualityManager
- devDependencies
- desktop/package.json
- @claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)
- ListModelsResult
- spike-contract.test.ts
- quality-manager.ts
- vite-proxy.smoke.test.ts
- PermissionCard.tsx
- spike/package.json
- build
- ListHooksResult
- ProjectSafetyPolicy
- web/package.json
- Colony — Design System & Layout Specification (Stitch Reference)
- package.json
- devDependencies
- intelligence-phase3.test.ts
- session-history.test.ts
- Fase 0 Spike Report — Claude Code CLI stream-json + permission host
- scripts
- ContextFileEntry
- static-web.ts
- Kualitas Hasil Agent — Panduan Singkat
- scripts
- SessionSkillState
- P1 Cost & Token Efficiency — Panduan Singkat (F06–F10)
- Fase 0b Spike — JSONL nyata ~/.claude/projects untuk SessionHistoryEntry
- linux
- electron
- vite-env.d.ts
- @claude-gui/web
- Subagents & Unified Slash Command System
- UpdateSkillDiscoverySettingsInput
- install-desktop-entry.sh
- INTELLIGENCE-PHASE2.md
- INTELLIGENCE-PHASE5.md
- P3-PRODUCTIVITY.md

## God Nodes (most connected - your core abstractions)
1. `StoreState` - 160 edges
2. `HttpBackendClient` - 108 edges
3. `BackendClient` - 105 edges
4. `SessionManager` - 85 edges
5. `createApp()` - 83 edges
6. `QualityManager` - 51 edges
7. `useStore` - 47 edges
8. `Composer()` - 46 edges
9. `ModelRouter` - 44 edges
10. `CheckpointManager` - 39 edges

## Surprising Connections (you probably didn't know these)
- `9. Roadmap Implementasi Bertahap` --references--> `BackendClient`  [INFERRED]
  PRD.md → packages/shared/src/client.ts
- `Kontrak untuk `packages/shared` (dikunci dari bukti di atas)` --references--> `CliEvent`  [INFERRED]
  spike/SPIKE-REPORT.md → packages/shared/src/events.ts
- `Swarm (Parallel Agents & Live Swarm Board UI)` --references--> `QualityManager`  [INFERRED]
  docs/INTELLIGENCE-PHASE3.md → apps/server/src/quality-manager.ts
- `Auto-Learn (Refleksi Background, Memori Terstruktur & Self-Improving Skills)` --references--> `QualityManager`  [INFERRED]
  docs/INTELLIGENCE-PHASE4.md → apps/server/src/quality-manager.ts
- `F04 — Secret Protection` --references--> `EncryptedSecretStore`  [INFERRED]
  docs/P0-SAFETY.md → apps/server/src/safety-policy.ts

## Import Cycles
- None detected.

## Communities (100 total, 8 thin omitted)

### Community 0 - "SessionManager"
Cohesion: 0.06
Nodes (15): CheckpointManager, execFileAsync, redactDeep(), redactSecrets(), extractToolResultText(), SessionManager, onAbort(), SkillFeedbackStore (+7 more)

### Community 1 - "StoreState"
Cohesion: 0.03
Nodes (9): SettingsModal(), computeDagLayers(), depthOf(), SwarmBoard(), workerStatusBadge(), AppLocale, DesktopNotifySettings, StoreState (+1 more)

### Community 2 - "auto-learn-manager.ts"
Cohesion: 0.06
Nodes (44): AutoLearnManager, buildSimpleUnifiedDiff(), computeFingerprint(), detectContradiction(), EXTRA_SECRET_AND_PII_PATTERNS, isPureSecretOrEmpty(), isUnsafeOrInjectionLearning(), jaccardSimilarity() (+36 more)

### Community 3 - "swarm-manager.ts"
Cohesion: 0.06
Nodes (38): analyzeAndSerializeFileConflicts(), dependsTransitively(), collectFilesMap(), DEFAULT_SWARM_BUDGET, defaultFallbackTasks(), execFileAsync, hasGitHead(), inferProvider() (+30 more)

### Community 4 - "ModelRouter"
Cohesion: 0.06
Nodes (36): classifyTaskType(), DEFAULT_ROUTING_CONFIG, DEFAULT_USAGE_LIMITS, emptyCounter(), inferProviderFromModel(), inferSupportsVision(), isRecoverableFallbackError(), ModelRouter (+28 more)

### Community 5 - "useStore.ts"
Cohesion: 0.04
Nodes (56): fireCompletionNotification(), loadNotificationSettings(), playNotificationChime(), saveNotificationSettings(), applyEvent(), CommandFeedbackBanner, DEFAULT_BUILTIN_COMMANDS, DEFAULT_NEW_SESSION (+48 more)

### Community 6 - "Inspector.tsx"
Cohesion: 0.06
Nodes (39): artifactDisplayName(), CheckpointsTab(), defaultLabelForKind(), DiffTab(), commentBox(), sendComment(), dynamicKindToStoreTab(), DynamicPanelTab (+31 more)

### Community 7 - "HttpBackendClient"
Cohesion: 0.08
Nodes (6): HttpBackendClient, isRecord(), parseAccepted(), parseStopped(), serverErrorOf(), RespondPermissionInput

### Community 8 - "types.ts"
Cohesion: 0.06
Nodes (41): SdkEngineOptions, SessionRecord, formatShortDate(), LearnPanel(), triggerLabel(), typeBadgeClass(), ALIAS_FIELDS, AliasDraft (+33 more)

### Community 9 - "config.ts"
Cohesion: 0.06
Nodes (20): defaultSettingsFile(), defaultTokenFile(), defaultWebDistDir(), loadConfig(), parsePort(), splitList(), FetchImpl, createFakeHarness() (+12 more)

### Community 10 - "BackendClient"
Cohesion: 0.05
Nodes (7): BackendClient, CompactSessionResult, WelcomeGreetingResult, ListSwarmsResult, 3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**, Kontrak Pemisahan agar Migrasi ke Tauri di Masa Depan Mulus (0% Rewrite UI), Perbandingan Opsi yang Dipertimbangkan

### Community 11 - "Composer"
Cohesion: 0.06
Nodes (24): ALIAS_DEFS, Composer(), applyCwd(), choose(), handleDrop(), handleImageFiles(), handlePaste(), EFFORT_OPTIONS (+16 more)

### Community 12 - "HttpBackendClient.ts"
Cohesion: 0.06
Nodes (23): DEFAULT_BACKEND_BASE_URL, envValue(), HttpBackendClientOptions, ServerErrorBody, ClaudeConfigSummary, claudeConfigSummarySchema, FileContentResult, fileContentResultSchema (+15 more)

### Community 13 - "intelligence.ts"
Cohesion: 0.06
Nodes (29): SelectSkillOutcome, ActiveSkillSelection, activeSkillSelectionSchema, agentDefinitionSchema, AgentSource, agentSourceSchema, ListAgentsResult, listAgentsResultSchema (+21 more)

### Community 14 - "shared/src/index.ts"
Cohesion: 0.07
Nodes (33): contentBlockSchema, ContentDelta, contentDeltaSchema, InputJsonDelta, inputJsonDeltaSchema, TextBlock, textBlockSchema, TextDelta (+25 more)

### Community 15 - "ref_node_path"
Cohesion: 0.11
Nodes (28): augmentDesktopPath(), bootFallbackSpawn(), bootInProcess(), BootResult, bootServer(), bootstrap(), onSignal(), closeServer() (+20 more)

### Community 16 - "skillspector-gate.ts"
Cohesion: 0.08
Nodes (27): COMPATIBLE_LICENSES, DEFENSE_IN_DEPTH_RULES, InspectedQuarantineDir, inspectQuarantineDirectory(), normalizeSeverity(), ParsedSkillSpectorJson, parseSkillSpectorJson(), runDefenseInDepthScan() (+19 more)

### Community 17 - "useStore"
Cohesion: 0.14
Nodes (19): App(), CommandPalette(), PaletteItem, readSavedWidth(), useIsMobile(), PanelLeftIcon(), PanelRightIcon(), SessionStatusDot() (+11 more)

### Community 18 - "Semantic Developer & Diff Tokens (Solid high-readability dark tints)"
Cohesion: 0.06
Nodes (35): 1. Brand Identity & Design Philosophy, 2. Color System & Dual Theme Mapping, 3.1 Full-Viewport 3-Pane Adaptive IDE Shell (`1440×900` Baseline), 3.2 Grid, Spacing & Responsive Breakpoint Rules, 3.3 Top Bar Anatomy (`44px`), 3. Master Layout Architecture & Grid Specifications, 4. Complete Screen & Panel Layout Specifications, 5. Complete UI State Matrix (+27 more)

### Community 19 - "productivity.ts"
Cohesion: 0.06
Nodes (24): atReferenceKindSchema, expandCommandInputSchema, expandCommandResultSchema, GitHunkActionInput, gitHunkActionInputSchema, GitHunkActionResult, gitHunkActionResultSchema, imageAttachmentSchema (+16 more)

### Community 20 - "session-manager.ts"
Cohesion: 0.10
Nodes (26): asString(), asStringArray(), BUILT_IN_AGENTS, condenseSubagentSummary(), DEFAULT_SUBAGENT_MAX_DEPTH, DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS, isToolAllowedByAllowlist(), resolveAgentModel() (+18 more)

### Community 21 - "SafetyPolicyStore"
Cohesion: 0.09
Nodes (8): AutoLearnManagerDeps, SafetyPolicyStore, EngineFactory, SwarmManagerDeps, FakeHarness, makeEnv(), makeEnv(), makeEnv()

### Community 22 - "compilerOptions"
Cohesion: 0.06
Nodes (30): compilerOptions, allowImportingTsExtensions, declaration, emitDeclarationOnly, noEmit, extends, include, compilerOptions (+22 more)

### Community 23 - "events.ts"
Cohesion: 0.06
Nodes (30): AssistantEvent, assistantEventSchema, baseFields, cliEventSchema, CliEventType, CommandInfo, commandInfoSchema, KnownCliEvent (+22 more)

### Community 24 - "compilerOptions"
Cohesion: 0.06
Nodes (30): compilerOptions, declaration, emitDeclarationOnly, module, moduleResolution, noEmit, outDir, rootDir (+22 more)

### Community 25 - "createApp"
Cohesion: 0.18
Nodes (29): assertAttachmentsAllowed(), createApp(), readJsonBody(), validationError(), fetchPreviewHtmlWithBridge(), isAllowedLocalPreviewUrl(), allowWorkspace(), assertPathInsideCwd() (+21 more)

### Community 26 - "client.ts"
Cohesion: 0.08
Nodes (19): getSessionHistoryInputSchema, getSessionHistoryResultSchema, listSessionsResultSchema, sendMessageInputSchema, sendMessageResultSchema, sessionEffortSchema, SessionEventEnvelopeInput, sessionPermissionModeSchema (+11 more)

### Community 27 - "compilerOptions"
Cohesion: 0.07
Nodes (28): compilerOptions, allowImportingTsExtensions, noEmit, extends, include, compilerOptions, allowImportingTsExtensions, esModuleInterop (+20 more)

### Community 28 - "server/package.json"
Cohesion: 0.09
Nodes (29): dependencies, @anthropic-ai/claude-agent-sdk@0.3.346, @claude-gui/shared@*, @hono/node-server@^1.19.0, zod@^4.3.6, devDependencies, tsx@^4.20.0, @types/node@^22.20.8 (+21 more)

### Community 29 - "HttpBackendClient.test.ts"
Cohesion: 0.10
Nodes (14): Batas yang diketahui, Cara menjalankan (dev), @claude-gui/desktop — Electron Fase 2B, Entry desktop GNOME, Kontrak preload untuk @front-end (apps/web), Pack & AppImage, processFrame(), run() (+6 more)

### Community 30 - "createBackendClient.ts"
Cohesion: 0.12
Nodes (23): BrandMark(), BrandMarkProps, PRESET_URLS, PreviewConsoleEntry, ViewportMode, SideChatTab(), cleanupSession(), ensureSession() (+15 more)

### Community 31 - "Timeline.tsx"
Cohesion: 0.11
Nodes (18): CodeInline(), CopyCodeButton(), EMPTY_TIMELINE, extractText(), fmtTokens(), formatThoughtDuration(), GroupedTimelineEntry, groupTimelineItems() (+10 more)

### Community 32 - "spike8-sdk.js"
Cohesion: 0.08
Nodes (11): DECIDED, fs, { query }, fs, { query }, streamGate, calls, fs (+3 more)

### Community 33 - "ref_node_fs"
Cohesion: 0.11
Nodes (9): CheckpointManagerOptions, StoredCheckpoint, WorkspaceCheckpointStore, encodeCwdForProjects(), readSessionHistory(), sessionHistoryPath(), DEFAULT_SKILLSPECTOR_VENV_BIN, makeEnv() (+1 more)

### Community 34 - "safety-policy.ts"
Cohesion: 0.10
Nodes (18): classifyToolAction(), DANGEROUS_SHELL_PATTERNS, detectDangerousPattern(), EncryptedEnvelope, evaluateToolSafety(), extractToolTargetPaths(), isSecretFilePath(), NETWORK_TOOLS (+10 more)

### Community 35 - "sdk-engine.ts"
Cohesion: 0.11
Nodes (12): createSdkEngine(), canUseTool(), preToolUseHook(), EngineHooks, PushStream, SdkEngineEvent, toJsonObject(), toJsonValue() (+4 more)

### Community 36 - "MockBackendClient"
Cohesion: 0.23
Nodes (3): MockBackendClient, ContentBlock, CliEvent

### Community 37 - "skill-discovery-manager.ts"
Cohesion: 0.14
Nodes (17): buildGitHubQueryVariants(), CachedSearchEntry, GitHubRepoSearchItem, resolveTrustLevel(), scoreCandidate(), StoredDiscoveryFile, tokenizeQuery(), evaluateLicenseCompatibility() (+9 more)

### Community 38 - "router-client.ts"
Cohesion: 0.18
Nodes (19): ALIAS_KEYS, aliasesFromEnv(), createRouterClient(), authHeaders(), readSettingsJson(), readSnapshot(), DEFAULT_ROUTER_BASE_URL, extractAnthropicContent() (+11 more)

### Community 39 - "skill-discovery.ts"
Cohesion: 0.09
Nodes (21): ActivateQuarantinedSkillInput, activateQuarantinedSkillInputSchema, discoverGitHubSkillsInputSchema, discoverGitHubSkillsResultSchema, githubSkillCandidateSchema, InstalledExternalSkill, installedExternalSkillSchema, quarantinedScriptPreviewSchema (+13 more)

### Community 40 - "MockBackendClient.ts"
Cohesion: 0.11
Nodes (17): BASH_SUGGESTIONS, bashPermissionRequest(), Continuation, MOCK_ALIASES, MOCK_MODELS, Timer, wordChunks(), ListSessionsResult (+9 more)

### Community 41 - "Product Requirements Document (PRD) — Claude Code Local GUI (9Router Edition)"
Cohesion: 0.09
Nodes (22): 1. Latar Belakang & Pernyataan Masalah, 2. Tujuan Produk (Goals), Non-Goals & Anti-Goals, 3.1 Fakta Teknis tentang Rust untuk Web/Desktop App, 3.3 Library Frontend yang Direkomendasikan (Berlaku untuk Opsi A maupun Opsi B), 3. Rekomendasi Tech Stack & Analisis Jujur (Rust vs Hono), 4.1 Diagram Arsitektur High-Level, 4.2 Protokol Komunikasi dengan `claude` CLI (Terverifikasi pada `claude 2.1.331`), 4.3 Sinkronisasi Riwayat Sesi (`~/.claude/projects/`) (+14 more)

### Community 42 - "safety.ts"
Cohesion: 0.10
Nodes (15): checkpointSummarySchema, ListCheckpointsResult, listCheckpointsResultSchema, projectPermissionBehaviorSchema, ProjectPermissionRule, projectPermissionRuleSchema, projectSafetyPolicySchema, RestoreCheckpointResult (+7 more)

### Community 43 - "shared/package.json"
Cohesion: 0.11
Nodes (21): dependencies, zod@^4.3.6, devDependencies, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, exports, @types/node (+13 more)

### Community 44 - "command-registry.ts"
Cohesion: 0.20
Nodes (17): listAgentDefinitions(), ListAgentsOptions, parseMarkdownFrontmatter(), asStr(), asStrList(), BUILT_IN_SLASH_COMMANDS, collectAllCustomCommands(), CommandRegistryOptions (+9 more)

### Community 45 - "app.ts"
Cohesion: 0.17
Nodes (15): hono@^4.10.0, afterSeqQuerySchema, isRecord(), respondBodySchema, createAuthMiddleware(), TOKEN_HEADER, ApiError, ApiErrorBody (+7 more)

### Community 46 - "efficiency-p1.test.ts"
Cohesion: 0.13
Nodes (13): inferDefaultContextWindow(), createRouterSmallModelRanker(), shouldSuggestSkillDiscovery(), ParsedTextToolCall, parseTextToolCalls(), PROGRESS_TOOLS, repairJsonString(), REPO_MAP_IGNORE (+5 more)

### Community 47 - "parser.ts"
Cohesion: 0.21
Nodes (18): knownCliEventSchema, UnknownCliEvent, isJsonValue(), isRecord(), jsonObjectSchema, JsonValue, toJsonValue(), toJsonValueOrNull() (+10 more)

### Community 48 - "productivity-manager.ts"
Cohesion: 0.20
Nodes (16): inlinePromptReferences(), applyGitHunkAction(), assertAllowedDir(), capTextWithBoundary(), execFileAsync, expandSlashCommand(), IGNORED_REF_DIRS, listCommandsAndSkills() (+8 more)

### Community 49 - "notFoundError"
Cohesion: 0.39
Nodes (5): conflictError(), notFoundError(), safeSkillSlug(), SkillDiscoveryManager, SkillDiscoveryState

### Community 50 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 51 - "ToolCard.tsx"
Cohesion: 0.22
Nodes (16): basename(), buildEditDiffLines(), CopyButton(), describeToolStep(), DiffLines(), firstLinePreview(), formatDuration(), num() (+8 more)

### Community 52 - "spike3-runner.py"
Cohesion: 0.20
Nodes (6): handle_control(), send(), handle_control(), send(), handle_control(), send()

### Community 53 - "EncryptedSecretStore"
Cohesion: 0.16
Nodes (9): EncryptedSecretStore, machineKeyMaterial(), SkillDiscoveryManagerDeps, F01 — Checkpoint / Undo Otomatis, F02 — Rewind (Chat / Code / Both), F03 — Per-action Permission & Dangerous Command Guard, F04 — Secret Protection, F05 — Workspace Sandbox (+1 more)

### Community 54 - "dependencies"
Cohesion: 0.12
Nodes (17): dependencies, @fontsource/inter@^5.3.2, @fontsource/newsreader@^5.3.1, lucide-react@^0.511.0, react@^19.1.0, react-dom@^19.1.0, remark-gfm@^4.0.1, @xterm/addon-fit@^0.11.0 (+9 more)

### Community 55 - "quality.ts"
Cohesion: 0.12
Nodes (16): contextFileEntrySchema, hookEventTypeSchema, hookExecutionLogSchema, listHooksResultSchema, listMemoriesResultSchema, memoryEntrySchema, memoryScopeSchema, projectContextFilesResultSchema (+8 more)

### Community 56 - "terminal-manager.ts"
Cohesion: 0.20
Nodes (5): AppDeps, ServerConfig, TerminalManager, TerminalRecord, TerminalEvent

### Community 57 - "MemoryScope"
Cohesion: 0.18
Nodes (5): cwdHash(), slugify(), MemoryEntry, MemoryScope, SaveMemoryInput

### Community 58 - "skill-selector.ts"
Cohesion: 0.17
Nodes (15): asStr(), asTags(), buildSkillIndex(), BuildSkillIndexOptions, DEFAULT_MAX_SKILL_INDEX_TOKENS, DEFAULT_MAX_SKILL_TOKENS_PER_TURN, DEFAULT_SKILL_MATCH_THRESHOLD, listSubdirFiles() (+7 more)

### Community 59 - "router.ts"
Cohesion: 0.17
Nodes (10): ALLOW, listModelsResultSchema, routerAliasesSchema, RouterModel, routerModelSchema, RouterStatus, routerStatusSchema, updateRouterAliasesInputSchema (+2 more)

### Community 60 - "permission.ts"
Cohesion: 0.12
Nodes (15): AddDirectoriesSuggestion, addDirectoriesSuggestionSchema, AddRulesSuggestion, addRulesSuggestionSchema, PermissionRequestedEvent, permissionRequestedEventSchema, PermissionResolvedEvent, permissionResolvedEventSchema (+7 more)

### Community 61 - "server/src/index.ts"
Cohesion: 0.21
Nodes (9): isTokenFromEnv(), LoadConfigOverrides, persistToken(), main(), StartedServer, startServer(), StartServerOptions, boot() (+1 more)

### Community 62 - "QualityManager"
Cohesion: 0.20
Nodes (4): QualityManager, Auto-Learn (Refleksi Background, Memori Terstruktur & Self-Improving Skills), HookExecutionLog, ProjectVerifyConfig

### Community 63 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, jsdom@^31.3.0, tailwindcss@^4.1.7, @testing-library/react@^16.3.3, @types/react@^19.1.2, @types/react-dom@^19.1.2, typescript@^5.8.3, vitest@^3.2.4 (+7 more)

### Community 64 - "desktop/package.json"
Cohesion: 0.18
Nodes (12): author, dependencies, @claude-gui/server@*, @claude-gui/shared@*, description, @claude-gui/shared, main, name (+4 more)

### Community 65 - "@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)"
Cohesion: 0.15
Nodes (11): Cara menjalankan, @claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK), Contoh curl, Endpoint, Lingkungan (env), Skema auth untuk FE lokal, Test, Testing live (SDK nyata) (+3 more)

### Community 66 - "ListModelsResult"
Cohesion: 0.19
Nodes (4): RouterClient, ListModelsResult, UpdateRouterAliasesInput, UpdateRouterAliasesResult

### Community 67 - "spike-contract.test.ts"
Cohesion: 0.19
Nodes (12): respondPermissionInputSchema, sessionEventEnvelopeSchema, sessionSummarySchema, permissionDecisionSchema, permissionRequestPayloadSchema, loadLines(), parseFile(), rawObjects() (+4 more)

### Community 68 - "quality-manager.ts"
Cohesion: 0.18
Nodes (10): hookMatches(), PLAN_READONLY_TOOLS, QualityManagerOptions, READONLY_GIT_SUBS, READONLY_SHELL_HEADS, StoredHooksFile, StoredVerifyFile, ProjectContextFilesResult (+2 more)

### Community 69 - "vite-proxy.smoke.test.ts"
Cohesion: 0.18
Nodes (7): @tailwindcss/vite@^4.1.7, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, ProxyEntry, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 70 - "PermissionCard.tsx"
Cohesion: 0.33
Nodes (11): defaultRulePattern(), Kbd(), PermissionCard(), allowOnce(), allowSession(), alwaysAllowProject(), alwaysDenyProject(), deny() (+3 more)

### Community 71 - "spike/package.json"
Cohesion: 0.18
Nodes (11): dependencies, @anthropic-ai/claude-agent-sdk@^0.3.346, description, @anthropic-ai/claude-agent-sdk, keywords, main, name, scripts (+3 more)

### Community 72 - "build"
Cohesion: 0.18
Nodes (11): build, appId, asar, directories, electronVersion, executableName, extraResources, files (+3 more)

### Community 74 - "ProjectSafetyPolicy"
Cohesion: 0.20
Nodes (3): StoredPoliciesFile, ProjectSafetyPolicy, SaveProjectRuleInput

### Community 75 - "web/package.json"
Cohesion: 0.18
Nodes (10): @claude-gui/shared@*, @fontsource/jetbrains-mono@^5.3.1, react-markdown@^10.1.0, @claude-gui/shared, name, private, type, version (+2 more)

### Community 76 - "Colony — Design System & Layout Specification (Stitch Reference)"
Cohesion: 0.18
Nodes (10): 1. Product Identity & Aesthetic Direction, 2. Color System, 3. Typography, 4. Application Shell & Layout (Desktop `1440×900`), 5. Screen Breakdown, Colony — Design System & Layout Specification (Stitch Reference), Dark Theme — Warm Charcoal (Default), Light Theme — Warm Off-White (+2 more)

### Community 77 - "package.json"
Cohesion: 0.18
Nodes (10): name, private, scripts, build, dist:desktop, test, typecheck, type (+2 more)

### Community 78 - "devDependencies"
Cohesion: 0.22
Nodes (9): devDependencies, electron-builder@^26.0.0, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, @types/node, typescript, vitest (+1 more)

### Community 80 - "session-history.test.ts"
Cohesion: 0.28
Nodes (7): SessionHistoryEntry, sessionHistoryEntrySchema, parseSessionHistoryLine(), parseSessionHistoryLines(), allEntries(), fixturePath, testDir

### Community 81 - "Fase 0 Spike Report — Claude Code CLI stream-json + permission host"
Cohesion: 0.22
Nodes (8): Bukti per spike (`spike/`), Fase 0 Spike Report — Claude Code CLI stream-json + permission host, Kontrak untuk `packages/shared` (dikunci dari bukti di atas), Payload aktual terverifikasi, Permission (hanya jalur SDK), Putusan, stdout NDJSON (dari CLI/SDK, identik bentuknya), Temuan sampingan penting

### Community 82 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, dist, pack, predist, prepack, test, typecheck

### Community 83 - "ContextFileEntry"
Cohesion: 0.25
Nodes (4): detectProjectVerifyCommands(), buildCompactRepoMap(), walk(), ContextFileEntry

### Community 84 - "static-web.ts"
Cohesion: 0.43
Nodes (7): cacheControlFor(), CONTENT_TYPES, contentTypeFor(), createStaticWebMiddleware(), readFileIfExists(), safeDecode(), serveBytes()

### Community 85 - "Kualitas Hasil Agent — Panduan Singkat"
Cohesion: 0.25
Nodes (7): Auto-Verify Setelah Edit, Cross-Session Memory, Hooks Otomatis, Instruksi Proyek (`CLAUDE.md` & `AGENTS.md`), Kualitas Hasil Agent — Panduan Singkat, Plan Mode (Read-Only → Approve-to-Execute), Subagent Terisolasi (Read-Only)

### Community 86 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, typecheck

### Community 88 - "P1 Cost & Token Efficiency — Panduan Singkat (F06–F10)"
Cohesion: 0.33
Nodes (5): F06 — Usage & Quota Meter, F07 & F07b — Combo Fallback, Task Routing & Tool-Call Reliability, F08 & F09 — Auto Context Compaction & Lean Context, F10 — Loop Detection, P1 Cost & Token Efficiency — Panduan Singkat (F06–F10)

### Community 89 - "Fase 0b Spike — JSONL nyata ~/.claude/projects untuk SessionHistoryEntry"
Cohesion: 0.33
Nodes (5): Fase 0b Spike — JSONL nyata ~/.claude/projects untuk SessionHistoryEntry, Keputusan bentuk (untuk dikunci di shared), Mapping ke SessionHistoryEntry saat ini {kind, timestamp?, uuid?, message, raw}, Tipe baris teramati (peringkat frekuensi), Verifikasi lanjutan yang wajib di test shared

### Community 90 - "linux"
Cohesion: 0.40
Nodes (5): linux, category, icon, syncDesktopName, target

### Community 91 - "electron"
Cohesion: 0.40
Nodes (3): electron@^43.0.0, { contextBridge, ipcRenderer }, electron

### Community 92 - "vite-env.d.ts"
Cohesion: 0.40
Nodes (4): ClaudeGuiDesktopContext, ImportMeta, ImportMetaEnv, Window

### Community 93 - "@claude-gui/web"
Cohesion: 0.50
Nodes (3): @claude-gui/web, Mode backend, Test

### Community 94 - "Subagents & Unified Slash Command System"
Cohesion: 0.50
Nodes (3): Subagents, Subagents & Unified Slash Command System, Unified Slash Command System

## Knowledge Gaps
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `StoreState` connect `StoreState` to `SessionManager`, `auto-learn-manager.ts`, `swarm-manager.ts`, `ModelRouter`, `useStore.ts`, `Inspector.tsx`, `types.ts`, `Composer`, `HttpBackendClient.ts`, `intelligence.ts`, `useStore`, `client.ts`, `Timeline.tsx`, `skill-discovery-manager.ts`, `command-registry.ts`, `notFoundError`, `MemoryScope`, `router.ts`, `QualityManager`, `ListModelsResult`, `quality-manager.ts`, `ListHooksResult`, `ProjectSafetyPolicy`, `ContextFileEntry`, `SessionSkillState`, `UpdateSkillDiscoverySettingsInput`?**
  _High betweenness centrality (0.071) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `BackendClient` (e.g. with `@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)` and `3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**`) actually correct?**
  _`BackendClient` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `SessionManager` be split into smaller, more focused modules?**
  _Cohesion score 0.06196213425129088 - nodes in this community are weakly interconnected._
- **Why does `BackendClient` connect `BackendClient` to `auto-learn-manager.ts`, `swarm-manager.ts`, `ModelRouter`, `useStore.ts`, `HttpBackendClient`, `types.ts`, `HttpBackendClient.ts`, `intelligence.ts`, `productivity.ts`, `client.ts`, `createBackendClient.ts`, `MockBackendClient`, `skill-discovery-manager.ts`, `skill-discovery.ts`, `MockBackendClient.ts`, `Product Requirements Document (PRD) — Claude Code Local GUI (9Router Edition)`, `safety.ts`, `terminal-manager.ts`, `MemoryScope`, `router.ts`, `QualityManager`, `@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)`, `ListModelsResult`, `quality-manager.ts`, `ListHooksResult`, `ProjectSafetyPolicy`, `ContextFileEntry`, `SessionSkillState`, `UpdateSkillDiscoverySettingsInput`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Are the 26 inferred relationships involving `createApp()` (e.g. with `.assertCwdAllowed()` and `.clearLoopAlert()`) actually correct?**
  _`createApp()` has 26 INFERRED edges - model-reasoned connections that need verification._
- **Should `StoreState` be split into smaller, more focused modules?**
  _Cohesion score 0.03263157894736842 - nodes in this community are weakly interconnected._
- **Why does `electron` connect `electron` to `desktop/package.json`, `ref_node_path`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._