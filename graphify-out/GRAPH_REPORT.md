# Graph Report - claude-GUI  (2026-12-15)

## Corpus Check
- 149 files · ~187,937 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: .out 8, .log 5, .ico 2)

## Summary
- 2730 nodes · 6106 edges · 111 communities (100 shown, 11 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 132 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a267f190`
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
- SettingsModal.tsx
- server/test/router.test.ts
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
- ref_node_path
- compilerOptions
- events.ts
- compilerOptions
- workspace-service.ts
- client.ts
- compilerOptions
- server/package.json
- HttpBackendClient.test.ts
- createBackendClient.ts
- Timeline.tsx
- spike8-sdk.js
- shared/src/index.ts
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
- productivity-manager.ts
- app.ts
- skill-selector.ts
- parser.ts
- app.ts
- notFoundError
- compilerOptions
- ToolCard.tsx
- spike3-runner.py
- EncryptedSecretStore
- dependencies
- quality.ts
- config.ts
- MemoryScope
- router.ts
- permission.ts
- isRecord
- QualityManager
- devDependencies
- desktop/package.json
- @claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)
- RouterClient
- spike-contract.test.ts
- efficiency.ts
- vite-proxy.smoke.test.ts
- PermissionCard.tsx
- spike/package.json
- build
- ListHooksResult
- ProjectSafetyPolicy
- SessionManagerDeps
- Colony — Design System & Layout Specification (Stitch Reference)
- package.json
- devDependencies
- swarm-manager.ts
- CheckpointManager
- Fase 0 Spike Report — Claude Code CLI stream-json + permission host
- scripts
- loadConfig
- .handleSdkMessage
- Kualitas Hasil Agent — Panduan Singkat
- scripts
- UsageTracker
- P1 Cost & Token Efficiency — Panduan Singkat (F06–F10)
- Fase 0b Spike — JSONL nyata ~/.claude/projects untuk SessionHistoryEntry
- linux
- electron
- vite-env.d.ts
- @claude-gui/web
- Subagents & Unified Slash Command System
- sdk-engine.ts
- install-desktop-entry.sh
- INTELLIGENCE-PHASE2.md
- INTELLIGENCE-PHASE5.md
- P3-PRODUCTIVITY.md
- live-sdk.test.ts
- spike8-sdk.js
- ref_zod
- .headers
- createRouterClient
- session-store.ts
- SkillDiscoveryPanel.tsx
- EngineHooks
- .registerQuarantinedFolder
- SwarmBoard.tsx
- envValue

## God Nodes (most connected - your core abstractions)
1. `StoreState` - 132 edges
2. `HttpBackendClient` - 108 edges
3. `BackendClient` - 102 edges
4. `SessionManager` - 91 edges
5. `createApp()` - 83 edges
6. `useStore` - 56 edges
7. `QualityManager` - 51 edges
8. `Composer()` - 46 edges
9. `ModelRouter` - 44 edges
10. `MockBackendClient` - 39 edges

## Surprising Connections (you probably didn't know these)
- `9. Roadmap Implementasi Bertahap` --references--> `BackendClient`  [INFERRED]
  PRD.md → packages/shared/src/client.ts
- `Kontrak untuk `packages/shared` (dikunci dari bukti di atas)` --references--> `CliEvent`  [INFERRED]
  spike/SPIKE-REPORT.md → packages/shared/src/events.ts
- `Endpoint` --references--> `SessionSummary`  [INFERRED]
  apps/server/README.md → packages/shared/src/client.ts
- `@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)` --references--> `BackendClient`  [INFERRED]
  apps/server/README.md → packages/shared/src/client.ts
- `Kontrak Pemisahan agar Migrasi ke Tauri di Masa Depan Mulus (0% Rewrite UI)` --references--> `BackendClient`  [INFERRED]
  PRD.md → packages/shared/src/client.ts

## Import Cycles
- None detected.

## Communities (111 total, 11 thin omitted)

### Community 0 - "SessionManager"
Cohesion: 0.13
Nodes (7): createApp(), redactSecrets(), SessionManager, selectSkillForTask(), loadSkillBlock(), estimateTokens(), makeLiveApp()

### Community 1 - "StoreState"
Cohesion: 0.02
Nodes (7): SettingsModal(), Sidebar(), SwarmBoard(), AppLocale, DesktopNotifySettings, projectLabel(), StoreState

### Community 2 - "auto-learn-manager.ts"
Cohesion: 0.06
Nodes (48): AutoLearnManager, AutoLearnManagerDeps, buildSimpleUnifiedDiff(), computeFingerprint(), detectContradiction(), EXTRA_SECRET_AND_PII_PATTERNS, isPureSecretOrEmpty(), isUnsafeOrInjectionLearning() (+40 more)

### Community 3 - "swarm-manager.ts"
Cohesion: 0.07
Nodes (33): analyzeAndSerializeFileConflicts(), dependsTransitively(), collectFilesMap(), execFileAsync, hasGitHead(), inferProvider(), isRateLimitText(), runGit() (+25 more)

### Community 4 - "ModelRouter"
Cohesion: 0.20
Nodes (9): classifyTaskType(), inferSupportsVision(), ModelRouter, isEligible(), PersistedRoutingFile, makeEnv(), ModelProfile, RoutingConfig (+1 more)

### Community 5 - "useStore.ts"
Cohesion: 0.02
Nodes (48): fireCompletionNotification(), loadNotificationSettings(), playNotificationChime(), saveNotificationSettings(), UiEvent, applyEvent(), CommandFeedbackBanner, DEFAULT_BUILTIN_COMMANDS (+40 more)

### Community 6 - "Inspector.tsx"
Cohesion: 0.06
Nodes (36): artifactDisplayName(), CheckpointsTab(), defaultLabelForKind(), DiffTab(), commentBox(), sendComment(), dynamicKindToStoreTab(), DynamicPanelTab (+28 more)

### Community 8 - "SettingsModal.tsx"
Cohesion: 0.09
Nodes (12): formatShortDate(), LearnPanel(), triggerLabel(), typeBadgeClass(), ALIAS_FIELDS, AliasDraft, draftFrom(), EFFORT_OPTIONS (+4 more)

### Community 9 - "server/test/router.test.ts"
Cohesion: 0.22
Nodes (7): FetchImpl, createFakeHarness(), baseSettings(), makeRouterApp(), okModelsFetch(), SettingsFixture, writeSettings()

### Community 10 - "BackendClient"
Cohesion: 0.05
Nodes (6): BackendClient, ContextFileEntry, ProjectVerifyConfig, 3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**, Kontrak Pemisahan agar Migrasi ke Tauri di Masa Depan Mulus (0% Rewrite UI), Perbandingan Opsi yang Dipertimbangkan

### Community 11 - "Composer"
Cohesion: 0.05
Nodes (22): ALIAS_DEFS, Composer(), applyCwd(), choose(), handleDrop(), handleImageFiles(), handlePaste(), EFFORT_OPTIONS (+14 more)

### Community 12 - "HttpBackendClient.ts"
Cohesion: 0.04
Nodes (3): DEFAULT_BACKEND_BASE_URL, HttpBackendClientOptions, ServerErrorBody

### Community 13 - "intelligence.ts"
Cohesion: 0.05
Nodes (32): activeSkillSelectionSchema, AgentDefinition, agentDefinitionSchema, AgentSource, agentSourceSchema, ListAgentsResult, listAgentsResultSchema, ListUnifiedCommandsResult (+24 more)

### Community 14 - "shared/src/index.ts"
Cohesion: 0.08
Nodes (27): contentBlockSchema, ContentDelta, contentDeltaSchema, InputJsonDelta, inputJsonDeltaSchema, TextBlock, textBlockSchema, TextDelta (+19 more)

### Community 15 - "ref_node_path"
Cohesion: 0.15
Nodes (24): augmentDesktopPath(), bootFallbackSpawn(), bootInProcess(), BootResult, bootServer(), bootstrap(), onSignal(), closeServer() (+16 more)

### Community 16 - "skillspector-gate.ts"
Cohesion: 0.08
Nodes (29): SkillDiscoveryManagerDeps, COMPATIBLE_LICENSES, DEFAULT_SKILLSPECTOR_VENV_BIN, DEFENSE_IN_DEPTH_RULES, InspectedQuarantineDir, inspectQuarantineDirectory(), normalizeSeverity(), ParsedSkillSpectorJson (+21 more)

### Community 17 - "useStore"
Cohesion: 0.12
Nodes (33): App(), CommandPalette(), PaletteItem, readSavedWidth(), useIsMobile(), McpConfigList(), ReloadConfigButton(), SkillsConfigList() (+25 more)

### Community 18 - "Semantic Developer & Diff Tokens (Solid high-readability dark tints)"
Cohesion: 0.06
Nodes (35): 1. Brand Identity & Design Philosophy, 2. Color System & Dual Theme Mapping, 3.1 Full-Viewport 3-Pane Adaptive IDE Shell (`1440×900` Baseline), 3.2 Grid, Spacing & Responsive Breakpoint Rules, 3.3 Top Bar Anatomy (`44px`), 3. Master Layout Architecture & Grid Specifications, 4. Complete Screen & Panel Layout Specifications, 5. Complete UI State Matrix (+27 more)

### Community 19 - "productivity.ts"
Cohesion: 0.06
Nodes (33): AtReferenceKind, atReferenceKindSchema, ExpandCommandInput, expandCommandInputSchema, ExpandCommandResult, expandCommandResultSchema, GitHunkActionInput, gitHunkActionInputSchema (+25 more)

### Community 20 - "session-manager.ts"
Cohesion: 0.05
Nodes (9): condenseSubagentSummary(), DEFAULT_SUBAGENT_MAX_DEPTH, DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS, extractToolResultText(), SessionRecord, TurnDigest, TurnMarker, LoopDetector (+1 more)

### Community 21 - "ref_node_path"
Cohesion: 0.09
Nodes (11): here, encodeCwdForProjects(), readSessionHistory(), sessionHistoryPath(), FAKE_SESSION_ID, setup(), boot(), makeWebFixture() (+3 more)

### Community 22 - "compilerOptions"
Cohesion: 0.06
Nodes (30): compilerOptions, allowImportingTsExtensions, declaration, emitDeclarationOnly, noEmit, extends, include, compilerOptions (+22 more)

### Community 23 - "events.ts"
Cohesion: 0.06
Nodes (33): AssistantEvent, assistantEventSchema, baseFields, cliEventSchema, CliEventType, CommandInfo, commandInfoSchema, KnownCliEvent (+25 more)

### Community 24 - "compilerOptions"
Cohesion: 0.06
Nodes (30): compilerOptions, declaration, emitDeclarationOnly, module, moduleResolution, noEmit, outDir, rootDir (+22 more)

### Community 25 - "workspace-service.ts"
Cohesion: 0.07
Nodes (47): assertAttachmentsAllowed(), readJsonBody(), validationError(), allowWorkspace(), assertPathInsideCwd(), assertValidWorkspaceDir(), execFileAsync, getClaudeConfig() (+39 more)

### Community 26 - "client.ts"
Cohesion: 0.07
Nodes (22): SelectSkillOutcome, getSessionHistoryInputSchema, getSessionHistoryResultSchema, listSessionsResultSchema, sendMessageInputSchema, sendMessageResultSchema, sessionEffortSchema, SessionEventEnvelopeInput (+14 more)

### Community 27 - "compilerOptions"
Cohesion: 0.07
Nodes (28): compilerOptions, allowImportingTsExtensions, noEmit, extends, include, compilerOptions, allowImportingTsExtensions, esModuleInterop (+20 more)

### Community 28 - "server/package.json"
Cohesion: 0.08
Nodes (31): dependencies, @anthropic-ai/claude-agent-sdk@0.3.346, @claude-gui/shared@*, hono@^4.10.0, @hono/node-server@^1.19.0, zod@^4.3.6, devDependencies, tsx@^4.20.0 (+23 more)

### Community 29 - "HttpBackendClient.test.ts"
Cohesion: 0.13
Nodes (9): Batas yang diketahui, Cara menjalankan (dev), @claude-gui/desktop — Electron Fase 2B, Entry desktop GNOME, Kontrak preload untuk @front-end (apps/web), Pack & AppImage, HttpBackendError, MissingBackendTokenError (+1 more)

### Community 30 - "createBackendClient.ts"
Cohesion: 0.12
Nodes (23): BrandMark(), BrandMarkProps, PRESET_URLS, PreviewConsoleEntry, ViewportMode, SideChatTab(), cleanupSession(), ensureSession() (+15 more)

### Community 31 - "Timeline.tsx"
Cohesion: 0.11
Nodes (18): CodeInline(), CopyCodeButton(), EMPTY_TIMELINE, extractText(), fmtTokens(), formatThoughtDuration(), formatTurnDuration(), GroupedTimelineEntry (+10 more)

### Community 32 - "spike8-sdk.js"
Cohesion: 0.14
Nodes (6): DECIDED, fs, { query }, fs, { query }, streamGate

### Community 33 - "shared/src/index.ts"
Cohesion: 0.08
Nodes (12): CheckpointManagerOptions, StoredCheckpoint, WorkspaceCheckpointStore, PLAN_READONLY_TOOLS, QualityManagerOptions, READONLY_GIT_SUBS, READONLY_SHELL_HEADS, StoredHooksFile (+4 more)

### Community 34 - "safety-policy.ts"
Cohesion: 0.11
Nodes (17): classifyToolAction(), DANGEROUS_SHELL_PATTERNS, detectDangerousPattern(), EncryptedEnvelope, evaluateToolSafety(), extractToolTargetPaths(), isSecretFilePath(), NETWORK_TOOLS (+9 more)

### Community 35 - "sdk-engine.ts"
Cohesion: 0.16
Nodes (7): createSdkEngine(), canUseTool(), preToolUseHook(), PushStream, toSdkPermissionResult(), toSdkUserMessage(), defaultEngineFactory()

### Community 36 - "MockBackendClient"
Cohesion: 0.21
Nodes (4): MockBackendClient, StopSessionInput, ContentBlock, CliEvent

### Community 37 - "skill-discovery-manager.ts"
Cohesion: 0.18
Nodes (15): buildGitHubQueryVariants(), CachedSearchEntry, GitHubRepoSearchItem, resolveTrustLevel(), scoreCandidate(), StoredDiscoveryFile, tokenizeQuery(), evaluateLicenseCompatibility() (+7 more)

### Community 38 - "router-client.ts"
Cohesion: 0.12
Nodes (15): ALIAS_KEYS, attempt(), DEFAULT_ROUTER_BASE_URL, extractAnthropicContent(), extractGreetingText(), extractOpenAiContent(), isRecord(), ModelsResponseItem (+7 more)

### Community 39 - "skill-discovery.ts"
Cohesion: 0.09
Nodes (21): activateQuarantinedSkillInputSchema, discoverGitHubSkillsInputSchema, discoverGitHubSkillsResultSchema, GitHubSkillCandidate, githubSkillCandidateSchema, installedExternalSkillSchema, quarantinedScriptPreviewSchema, quarantinedSkillRecordSchema (+13 more)

### Community 40 - "MockBackendClient.ts"
Cohesion: 0.11
Nodes (17): BASH_SUGGESTIONS, bashPermissionRequest(), Continuation, MOCK_ALIASES, MOCK_MODELS, Timer, wordChunks(), ListSessionsResult (+9 more)

### Community 41 - "Product Requirements Document (PRD) — Claude Code Local GUI (9Router Edition)"
Cohesion: 0.09
Nodes (22): 1. Latar Belakang & Pernyataan Masalah, 2. Tujuan Produk (Goals), Non-Goals & Anti-Goals, 3.1 Fakta Teknis tentang Rust untuk Web/Desktop App, 3.3 Library Frontend yang Direkomendasikan (Berlaku untuk Opsi A maupun Opsi B), 3. Rekomendasi Tech Stack & Analisis Jujur (Rust vs Hono), 4.1 Diagram Arsitektur High-Level, 4.2 Protokol Komunikasi dengan `claude` CLI (Terverifikasi pada `claude 2.1.331`), 4.3 Sinkronisasi Riwayat Sesi (`~/.claude/projects/`) (+14 more)

### Community 42 - "safety.ts"
Cohesion: 0.09
Nodes (21): SafetyEvaluation, ActionClass, actionClassSchema, checkpointSummarySchema, ListCheckpointsResult, listCheckpointsResultSchema, projectPermissionBehaviorSchema, ProjectPermissionRule (+13 more)

### Community 43 - "shared/package.json"
Cohesion: 0.11
Nodes (21): dependencies, zod@^4.3.6, devDependencies, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, exports, @types/node (+13 more)

### Community 44 - "productivity-manager.ts"
Cohesion: 0.11
Nodes (40): asString(), asStringArray(), BUILT_IN_AGENTS, listAgentDefinitions(), ListAgentsOptions, parseMarkdownFrontmatter(), scanAgentsDir(), TOOL_ALIAS_MAP (+32 more)

### Community 45 - "app.ts"
Cohesion: 0.15
Nodes (17): createAuthMiddleware(), TOKEN_HEADER, ApiError, ApiErrorBody, conflictError(), ErrorCode, forbiddenOriginError(), notFoundError() (+9 more)

### Community 46 - "skill-selector.ts"
Cohesion: 0.08
Nodes (24): asStr(), asTags(), buildSkillIndex(), BuildSkillIndexOptions, createRouterSmallModelRanker(), DEFAULT_MAX_SKILL_INDEX_TOKENS, DEFAULT_MAX_SKILL_TOKENS_PER_TURN, DEFAULT_SKILL_MATCH_THRESHOLD (+16 more)

### Community 47 - "parser.ts"
Cohesion: 0.17
Nodes (20): SessionHistoryEntry, sessionHistoryEntrySchema, isRecord(), toJsonValue(), toJsonValueOrNull(), eventRawJson(), isSpikeCanUseToolRecord(), looksLikeKnownEvent() (+12 more)

### Community 48 - "app.ts"
Cohesion: 0.02
Nodes (4): afterSeqQuerySchema, isRecord(), respondBodySchema, formatZodIssues()

### Community 49 - "notFoundError"
Cohesion: 0.43
Nodes (3): SkillDiscoveryManager, SkillDiscoveryState, UpdateSkillDiscoverySettingsInput

### Community 50 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 51 - "ToolCard.tsx"
Cohesion: 0.20
Nodes (17): basename(), buildEditDiffLines(), CopyButton(), describeToolStep(), DiffLines(), firstLinePreview(), formatDuration(), num() (+9 more)

### Community 52 - "spike3-runner.py"
Cohesion: 0.20
Nodes (6): handle_control(), send(), handle_control(), send(), handle_control(), send()

### Community 53 - "EncryptedSecretStore"
Cohesion: 0.17
Nodes (8): EncryptedSecretStore, machineKeyMaterial(), F01 — Checkpoint / Undo Otomatis, F02 — Rewind (Chat / Code / Both), F03 — Per-action Permission & Dangerous Command Guard, F04 — Secret Protection, F05 — Workspace Sandbox, P0 Safety & Recovery — Panduan Singkat (F01–F05)

### Community 54 - "dependencies"
Cohesion: 0.10
Nodes (27): dependencies, @claude-gui/shared@*, @fontsource/inter@^5.3.2, @fontsource/jetbrains-mono@^5.3.1, @fontsource/newsreader@^5.3.1, lucide-react@^0.511.0, react@^19.1.0, react-dom@^19.1.0 (+19 more)

### Community 55 - "quality.ts"
Cohesion: 0.07
Nodes (24): contextFileEntrySchema, HookEventType, hookEventTypeSchema, hookExecutionLogSchema, listHooksResultSchema, ListMemoriesResult, listMemoriesResultSchema, memoryEntrySchema (+16 more)

### Community 56 - "config.ts"
Cohesion: 0.12
Nodes (12): isTokenFromEnv(), LoadConfigOverrides, persistToken(), ServerConfig, main(), StartedServer, startServer(), StartServerOptions (+4 more)

### Community 57 - "MemoryScope"
Cohesion: 0.26
Nodes (5): cwdHash(), slugify(), MemoryEntry, MemoryScope, SaveMemoryInput

### Community 59 - "router.ts"
Cohesion: 0.11
Nodes (15): ALLOW, PermissionDecision, ListModelsResult, listModelsResultSchema, RouterAliases, routerAliasesSchema, RouterModel, routerModelSchema (+7 more)

### Community 60 - "permission.ts"
Cohesion: 0.12
Nodes (15): jsonObjectSchema, AddDirectoriesSuggestion, addDirectoriesSuggestionSchema, AddRulesSuggestion, addRulesSuggestionSchema, PermissionRequestedEvent, permissionRequestedEventSchema, PermissionRequestPayload (+7 more)

### Community 61 - "isRecord"
Cohesion: 0.10
Nodes (4): isRecord(), parseAccepted(), parseStopped(), serverErrorOf()

### Community 62 - "QualityManager"
Cohesion: 0.13
Nodes (8): detectProjectVerifyCommands(), hookMatches(), QualityManager, buildCompactRepoMap(), walk(), Swarm (Parallel Agents & Live Swarm Board UI), Auto-Learn (Refleksi Background, Memori Terstruktur & Self-Improving Skills), HookExecutionLog

### Community 63 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, jsdom@^31.3.0, tailwindcss@^4.1.7, @testing-library/react@^16.3.3, @types/react@^19.1.2, @types/react-dom@^19.1.2, typescript@^5.8.3, vitest@^3.2.4 (+7 more)

### Community 64 - "desktop/package.json"
Cohesion: 0.18
Nodes (12): author, dependencies, @claude-gui/server@*, @claude-gui/shared@*, description, @claude-gui/shared, main, name (+4 more)

### Community 65 - "@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)"
Cohesion: 0.14
Nodes (12): Cara menjalankan, @claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK), Contoh curl, Endpoint, Lingkungan (env), Skema auth untuk FE lokal, Test, Testing live (SDK nyata) (+4 more)

### Community 67 - "spike-contract.test.ts"
Cohesion: 0.19
Nodes (12): respondPermissionInputSchema, sessionEventEnvelopeSchema, sessionSummarySchema, permissionDecisionSchema, permissionRequestPayloadSchema, loadLines(), parseFile(), rawObjects() (+4 more)

### Community 68 - "efficiency.ts"
Cohesion: 0.10
Nodes (19): PersistedUsageFile, compactSessionResultSchema, loopAlertSchema, modelProfileSchema, ProviderHealthState, providerHealthStateSchema, ProviderStatusEntry, providerStatusEntrySchema (+11 more)

### Community 69 - "vite-proxy.smoke.test.ts"
Cohesion: 0.17
Nodes (8): @tailwindcss/vite@^4.1.7, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, ProxyEntry, SessionEventEnvelope, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 70 - "PermissionCard.tsx"
Cohesion: 0.29
Nodes (12): defaultRulePattern(), Kbd(), PermissionCard(), allowOnce(), allowSession(), alwaysAllowProject(), alwaysDenyProject(), deny() (+4 more)

### Community 71 - "spike/package.json"
Cohesion: 0.18
Nodes (11): dependencies, @anthropic-ai/claude-agent-sdk@^0.3.346, description, @anthropic-ai/claude-agent-sdk, keywords, main, name, scripts (+3 more)

### Community 72 - "build"
Cohesion: 0.18
Nodes (11): build, appId, asar, directories, electronVersion, executableName, extraResources, files (+3 more)

### Community 74 - "ProjectSafetyPolicy"
Cohesion: 0.23
Nodes (4): StoredPoliciesFile, ProjectPermissionBehavior, ProjectSafetyPolicy, SaveProjectRuleInput

### Community 75 - "SessionManagerDeps"
Cohesion: 0.12
Nodes (8): ReflectionModelCaller, SessionManagerDeps, SessionStore, FetchLike, SkillFeedbackStore, SkillSpectorExecutor, makeEnv(), SkillSelectionFeedback

### Community 76 - "Colony — Design System & Layout Specification (Stitch Reference)"
Cohesion: 0.18
Nodes (10): 1. Product Identity & Aesthetic Direction, 2. Color System, 3. Typography, 4. Application Shell & Layout (Desktop `1440×900`), 5. Screen Breakdown, Colony — Design System & Layout Specification (Stitch Reference), Dark Theme — Warm Charcoal (Default), Light Theme — Warm Off-White (+2 more)

### Community 77 - "package.json"
Cohesion: 0.18
Nodes (10): name, private, scripts, build, dist:desktop, test, typecheck, type (+2 more)

### Community 78 - "devDependencies"
Cohesion: 0.22
Nodes (9): devDependencies, electron-builder@^26.0.0, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, @types/node, typescript, vitest (+1 more)

### Community 79 - "swarm-manager.ts"
Cohesion: 0.11
Nodes (13): resolveAgentModel(), DEFAULT_ROUTING_CONFIG, DEFAULT_USAGE_LIMITS, inferDefaultContextWindow(), isRecoverableFallbackError(), DEFAULT_SWARM_BUDGET, defaultFallbackTasks(), SCRATCH_IGNORE (+5 more)

### Community 80 - "CheckpointManager"
Cohesion: 0.30
Nodes (3): CheckpointManager, execFileAsync, CheckpointSummary

### Community 81 - "Fase 0 Spike Report — Claude Code CLI stream-json + permission host"
Cohesion: 0.22
Nodes (8): Bukti per spike (`spike/`), Fase 0 Spike Report — Claude Code CLI stream-json + permission host, Kontrak untuk `packages/shared` (dikunci dari bukti di atas), Payload aktual terverifikasi, Permission (hanya jalur SDK), Putusan, stdout NDJSON (dari CLI/SDK, identik bentuknya), Temuan sampingan penting

### Community 82 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, dist, pack, predist, prepack, test, typecheck

### Community 83 - "loadConfig"
Cohesion: 0.14
Nodes (15): defaultSettingsFile(), defaultTokenFile(), defaultWebDistDir(), loadConfig(), parsePort(), splitList(), SafetyPolicyStore, SwarmManagerDeps (+7 more)

### Community 84 - ".handleSdkMessage"
Cohesion: 0.23
Nodes (6): isToolAllowedByAllowlist(), isPlanModeMutatingCall(), redactDeep(), SdkEngine, onAbort(), ActiveWorkerHandle

### Community 85 - "Kualitas Hasil Agent — Panduan Singkat"
Cohesion: 0.25
Nodes (7): Auto-Verify Setelah Edit, Cross-Session Memory, Hooks Otomatis, Instruksi Proyek (`CLAUDE.md` & `AGENTS.md`), Kualitas Hasil Agent — Panduan Singkat, Plan Mode (Read-Only → Approve-to-Execute), Subagent Terisolasi (Read-Only)

### Community 86 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, typecheck

### Community 87 - "UsageTracker"
Cohesion: 0.28
Nodes (5): emptyCounter(), inferProviderFromModel(), todayKey(), UsageTracker, UsageSummary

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

### Community 95 - "sdk-engine.ts"
Cohesion: 0.20
Nodes (13): EnginePermissionContext, PermissionResponder, SdkEngineEvent, SdkEngineOptions, toJsonObject(), toJsonValue(), buildPermissionPayload(), pendingPermissionRecord (+5 more)

### Community 101 - "spike8-sdk.js"
Cohesion: 0.15
Nodes (5): calls, fs, PushStream, { query }, stream

### Community 102 - "ref_zod"
Cohesion: 0.20
Nodes (9): isJsonValue(), JsonObject, JsonValue, jsonValueSchema, ModelUsage, modelUsageSchema, SubagentStats, subagentStatsSchema (+1 more)

### Community 103 - ".headers"
Cohesion: 0.29
Nodes (4): processFrame(), run(), drainFrames(), run()

### Community 104 - "createRouterClient"
Cohesion: 0.42
Nodes (7): internalError(), aliasesFromEnv(), createRouterClient(), authHeaders(), readSettingsJson(), readSnapshot(), stringOrUndefined()

### Community 105 - "session-store.ts"
Cohesion: 0.22
Nodes (3): defaultSessionDbFile(), PersistedSession, SessionRow

### Community 106 - "SkillDiscoveryPanel.tsx"
Cohesion: 0.36
Nodes (5): formatDate(), QuarantineCard(), severityPillClass(), SkillDiscoveryPanel(), verdictBadgeClass()

### Community 108 - ".registerQuarantinedFolder"
Cohesion: 0.53
Nodes (3): safeSkillSlug(), QuarantinedSkillRecord, QuarantineSkillInput

### Community 109 - "SwarmBoard.tsx"
Cohesion: 0.33
Nodes (3): computeDagLayers(), depthOf(), workerStatusBadge()

## Knowledge Gaps
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `HttpBackendClient` connect `HttpBackendClient` to `vite-proxy.smoke.test.ts`, `useStore.ts`, `.headers`, `HttpBackendClient.ts`, `envValue`, `HttpBackendClient.test.ts`, `isRecord`, `createBackendClient.ts`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `BackendClient` (e.g. with `@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)` and `3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**`) actually correct?**
  _`BackendClient` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `SessionManager` be split into smaller, more focused modules?**
  _Cohesion score 0.13232323232323231 - nodes in this community are weakly interconnected._
- **Why does `StoreState` connect `StoreState` to `useStore.ts`, `Inspector.tsx`, `SettingsModal.tsx`, `SkillDiscoveryPanel.tsx`, `Composer`, `useStore`, `Timeline.tsx`?**
  _High betweenness centrality (0.068) - this node is a cross-community bridge._
- **Are the 26 inferred relationships involving `createApp()` (e.g. with `.assertCwdAllowed()` and `.clearLoopAlert()`) actually correct?**
  _`createApp()` has 26 INFERRED edges - model-reasoned connections that need verification._
- **Should `StoreState` be split into smaller, more focused modules?**
  _Cohesion score 0.02301834544825199 - nodes in this community are weakly interconnected._
- **Why does `BackendClient` connect `BackendClient` to `auto-learn-manager.ts`, `swarm-manager.ts`, `ModelRouter`, `intelligence.ts`, `productivity.ts`, `workspace-service.ts`, `client.ts`, `createBackendClient.ts`, `MockBackendClient`, `skill-discovery-manager.ts`, `MockBackendClient.ts`, `Product Requirements Document (PRD) — Claude Code Local GUI (9Router Edition)`, `safety.ts`, `notFoundError`, `quality.ts`, `config.ts`, `MemoryScope`, `router.ts`, `@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)`, `efficiency.ts`, `ListHooksResult`, `ProjectSafetyPolicy`, `UsageTracker`, `.registerQuarantinedFolder`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._