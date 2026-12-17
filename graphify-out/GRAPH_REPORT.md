# Graph Report - claude-GUI  (2026-12-17)

## Corpus Check
- 167 files · ~225,389 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 17 file(s) not represented in the graph (top: .out 8, .log 5, .ico 2)

## Summary
- 2798 nodes · 7253 edges · 124 communities (96 shown, 28 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 164 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b29ceccd`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- transport/types.ts
- Web Zustand State Store
- Web HTTP Transport Client
- swarm.ts
- Web Zustand State Store
- SessionManager
- SQLite Session & Transcript Store
- Auto Learn Manager & Learning
- Web Right Inspector & Compact Panel
- Mockbackendclient & Readme
- SessionStore
- Web HTTP Transport Client
- Web HTTP Transport Client
- Router Client & Router
- Swarm Parallel Orchestrator
- Web Composer & Permission UI
- Searchpalette & Toolpages
- Src & Paths
- Skill Selector & Tool Reliability
- Web HTTP Transport Client
- swarm-manager.ts
- Colony Engine Built-in Tools
- transcript-store.ts
- Timeline & Usestore
- Web HTTP Transport Client
- Design
- Colony Engine MCP & Tool Bridges
- ProjectSafetyPolicy
- Terminal Manager & Src
- Safety Policy & Safety P0.Test
- session-manager.ts
- Tsconfig & Tsconfig.Build
- Events
- Tsconfig & Tsconfig.Build
- Tsconfig & Tsconfig.Build
- HttpBackendClient.ts
- Sidechattab & Createbackendclient
- Web HTTP Transport Client
- Command Registry & Agent Manager
- Colony Engine MCP & Tool Bridges
- Spike8 Sdk & Spike7 Sdk
- efficiency.ts
- Skillspector Gate & Skill Discovery
- useStore
- Prd
- desktop/package.json
- Skill Discovery & Skill Discovery Manager
- Workspace Service
- Package & Vite.Config
- Readme & Colony Design
- Package
- Efficiency Manager & Efficiency
- QualityManager
- Package
- Colony Engine 9Router Stream Provider
- Package
- Checkpoint Manager & Session Manager
- Colony Engine Built-in Tools
- Toolcard & Usestore
- Tsconfig
- colony-engine/types.ts
- Skill Discovery Manager & Client
- Spike3 Runner & Spike5 Runner
- Content
- SQLite Session & Transcript Store
- Spike Contract.Test & Client
- Package
- Parser & Json
- redactSecrets
- .constructor
- isRecord
- Colony Native Agent Loop
- HttpBackendClient.test.ts
- quality.ts
- skill-discovery-manager.ts
- Colony Design
- Package
- Usage & Json
- .spawnEngineForRecord
- Safety Policy & Skill Discovery Manager
- ref_zod
- Package
- SessionEventEnvelope
- web/package.json
- Intelligence Phase2 & Intelligence Phase5
- Session History.Test & Parser
- errors.ts
- Intelligence Phase3 & Intelligence Phase1
- P1 Efficiency & Intelligence Phase3
- Intelligence Phase1 & Intelligence Phase4
- P2 Quality
- devDependencies
- Package
- P0 Safety & P2 Quality
- P0 Safety
- Spike Jsonl
- vite-proxy.smoke.test.ts
- Vite Env.D
- Install Desktop Entry
- Intelligence Phase5
- P3 Productivity
- F05 Workspace Sandbox & Traversal Guard
- F07b Tool-Call JSON Repair & Schema Hint
- F06 Usage & Quota Meter (9Router Free Combo)
- Automatic Lifecycle Hooks
- Plan Mode (Read-Only to Approve-to-Execute)
- CLAUDE.md & AGENTS.md Project Instructions
- Image Input & Vision Compatibility Check
- Live Preview & 1-Click Console Error
- Transparent Logs & Desktop Notifications
- Spike Test Fixture (edit-sdk2.txt)
- Spike Test Fixture (editme.txt)
- Spike Test Fixture (multi-turn.txt)
- Spike Test Fixture (sample.txt)
- SideChatTab
- QuarantinedSkillRecord
- McpConnectedClient
- linux
- electron
- createRecordingHarness
- RespondPermissionInput
- UpdateSkillDiscoverySettingsInput
- zustand
- envValue

## God Nodes (most connected - your core abstractions)
1. `StoreState` - 172 edges
2. `HttpBackendClient` - 114 edges
3. `BackendClient` - 110 edges
4. `SessionManager` - 104 edges
5. `createApp()` - 90 edges
6. `useStore` - 59 edges
7. `QualityManager` - 51 edges
8. `Composer()` - 49 edges
9. `ModelRouter` - 46 edges
10. `MockBackendClient` - 43 edges

## Surprising Connections (you probably didn't know these)
- `F04 — Secret Protection` --references--> `EncryptedSecretStore`  [INFERRED]
  docs/P0-SAFETY.md → apps/server/src/safety-policy.ts
- `9. Roadmap Implementasi Bertahap` --references--> `BackendClient`  [INFERRED]
  PRD.md → packages/shared/src/client.ts
- `Swarm (Parallel Agents & Live Swarm Board UI)` --references--> `ModelRouter`  [INFERRED]
  docs/INTELLIGENCE-PHASE3.md → apps/server/src/efficiency-manager.ts
- `Auto-Learn (Refleksi Background, Memori Terstruktur & Self-Improving Skills)` --references--> `QualityManager`  [INFERRED]
  docs/INTELLIGENCE-PHASE4.md → apps/server/src/quality-manager.ts
- `Swarm (Parallel Agents & Live Swarm Board UI)` --references--> `LoopDetector`  [INFERRED]
  docs/INTELLIGENCE-PHASE3.md → apps/server/src/tool-reliability.ts

## Import Cycles
- None detected.

## Communities (124 total, 28 thin omitted)

### Community 0 - "transport/types.ts"
Cohesion: 0.07
Nodes (36): ParsedCustomCommand, SelectSkillOutcome, ActiveSkillSelection, activeSkillSelectionSchema, AgentDefinition, agentDefinitionSchema, AgentSource, agentSourceSchema (+28 more)

### Community 1 - "Web Zustand State Store"
Cohesion: 0.03
Nodes (8): SettingsModal(), Sidebar(), SwarmBoard(), workerStatusBadge(), AppLocale, DesktopNotifySettings, StoreState, SwarmApprovalMode

### Community 3 - "swarm.ts"
Cohesion: 0.08
Nodes (20): ApproveSwarmInput, approveSwarmInputSchema, ListSwarmsResult, listSwarmsResultSchema, StartSwarmInput, startSwarmInputSchema, swarmApprovalModeSchema, SwarmBudget (+12 more)

### Community 4 - "Web Zustand State Store"
Cohesion: 0.04
Nodes (62): pendingPermissionRecord, fireCompletionNotification(), loadNotificationSettings(), playNotificationChime(), saveNotificationSettings(), UiEvent, UiSession, applyEvent() (+54 more)

### Community 5 - "SessionManager"
Cohesion: 0.11
Nodes (5): artifactRelativePath(), SessionManager, onAbort(), SessionArtifact, PermissionDecision

### Community 6 - "SQLite Session & Transcript Store"
Cohesion: 0.05
Nodes (27): here, createRouterStreamProvider(), defaultSettingsFile(), defaultTokenFile(), defaultWebDistDir(), loadConfig(), parsePort(), splitList() (+19 more)

### Community 7 - "Auto Learn Manager & Learning"
Cohesion: 0.06
Nodes (46): AutoLearnManager, buildSimpleUnifiedDiff(), computeFingerprint(), detectContradiction(), EXTRA_SECRET_AND_PII_PATTERNS, isPureSecretOrEmpty(), isUnsafeOrInjectionLearning(), isUserCorrectionMessage() (+38 more)

### Community 8 - "Web Right Inspector & Compact Panel"
Cohesion: 0.05
Nodes (44): CheckpointsTab(), CompactTab(), compactTime(), defaultLabelForKind(), DiffTab(), commentBox(), sendComment(), dynamicKindToStoreTab() (+36 more)

### Community 9 - "Mockbackendclient & Readme"
Cohesion: 0.06
Nodes (38): Cara menjalankan, @claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK), Contoh curl, Endpoint, Lingkungan (env), Skema auth untuk FE lokal, Test, Testing live (SDK nyata) (+30 more)

### Community 10 - "SessionStore"
Cohesion: 0.17
Nodes (3): isArtifactMarkdownPath(), SessionStore, CompactionRecord

### Community 11 - "Web HTTP Transport Client"
Cohesion: 0.08
Nodes (14): RouterClient, ALLOW, ListModelsResult, listModelsResultSchema, routerAliasesSchema, routerModelSchema, RouterStatus, routerStatusSchema (+6 more)

### Community 12 - "Web HTTP Transport Client"
Cohesion: 0.04
Nodes (7): BackendClient, ReviewSkillPatchInput, ContextFileEntry, ProjectVerifyConfig, 3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**, Kontrak Pemisahan agar Migrasi ke Tauri di Masa Depan Mulus (0% Rewrite UI), Perbandingan Opsi yang Dipertimbangkan

### Community 13 - "Router Client & Router"
Cohesion: 0.10
Nodes (45): internalError(), upstreamError(), ALIAS_KEYS, aliasesFromEnv(), createRouterClient(), authHeaders(), fetchLiveGreeting(), attempt() (+37 more)

### Community 14 - "Swarm Parallel Orchestrator"
Cohesion: 0.12
Nodes (15): analyzeAndSerializeFileConflicts(), dependsTransitively(), collectFilesMap(), defaultFallbackTasks(), execFileAsync, hasGitHead(), inferProvider(), isRateLimitText() (+7 more)

### Community 15 - "Web Composer & Permission UI"
Cohesion: 0.06
Nodes (28): Composer(), choose(), chooseModelEffort(), effortForModel(), effortLabelFor(), handleDrop(), handleImageFiles(), handlePaste() (+20 more)

### Community 16 - "Searchpalette & Toolpages"
Cohesion: 0.10
Nodes (29): App(), readSavedWidth(), useIsMobile(), ContextRing(), formatCompactTokens(), ContextTokenIndicator(), PanelLeftIcon(), PanelLeftToggleButton() (+21 more)

### Community 17 - "Src & Paths"
Cohesion: 0.11
Nodes (27): bumpPackageJsonPatch(), nextPatchVersion(), augmentDesktopPath(), bootFallbackSpawn(), bootInProcess(), BootResult, bootServer(), bootstrap() (+19 more)

### Community 18 - "Skill Selector & Tool Reliability"
Cohesion: 0.09
Nodes (27): parseMarkdownFrontmatter(), asStr(), asTags(), buildSkillIndex(), BuildSkillIndexOptions, createRouterSmallModelRanker(), DEFAULT_MAX_SKILL_INDEX_TOKENS, DEFAULT_MAX_SKILL_TOKENS_PER_TURN (+19 more)

### Community 19 - "Web HTTP Transport Client"
Cohesion: 0.05
Nodes (45): StoredGlobalPolicy, getSessionHistoryInputSchema, getSessionHistoryResultSchema, listSessionsResultSchema, sendMessageInputSchema, sendMessageResultSchema, sessionEffortSchema, SessionEventEnvelopeInput (+37 more)

### Community 20 - "swarm-manager.ts"
Cohesion: 0.07
Nodes (19): CheckpointManagerOptions, StoredCheckpoint, WorkspaceCheckpointStore, TruncatedOutputResult, TruncateOutputOptions, PLAN_READONLY_TOOLS, QualityManagerOptions, READONLY_GIT_SUBS (+11 more)

### Community 21 - "Colony Engine Built-in Tools"
Cohesion: 0.11
Nodes (30): createBuiltinToolsExecutor(), execBash(), execEdit(), execGlob(), execGrep(), execLs(), visit(), execMultiEdit() (+22 more)

### Community 22 - "transcript-store.ts"
Cohesion: 0.11
Nodes (14): ColonyTranscriptStore, createSqliteTranscriptStore(), extractTextFromColonyBlocks(), isRealUserPromptMessage(), persistedMessagesToHistoryEntries(), sanitizeActiveMessages(), toJsonSafe(), trimMessagesToLastUserTurns() (+6 more)

### Community 23 - "Timeline & Usestore"
Cohesion: 0.11
Nodes (19): CodeInline(), CopyCodeButton(), EMPTY_TIMELINE, extractText(), fmtTokens(), formatTurnDuration(), GroupedTimelineEntry, groupTimelineItems() (+11 more)

### Community 24 - "Web HTTP Transport Client"
Cohesion: 0.06
Nodes (31): AtReferenceKind, atReferenceKindSchema, ExpandCommandInput, expandCommandInputSchema, ExpandCommandResult, expandCommandResultSchema, GitHunkActionInput, gitHunkActionInputSchema (+23 more)

### Community 25 - "Design"
Cohesion: 0.06
Nodes (35): 1. Brand Identity & Design Philosophy, 2. Color System & Dual Theme Mapping, 3.1 Full-Viewport 3-Pane Adaptive IDE Shell (`1440×900` Baseline), 3.2 Grid, Spacing & Responsive Breakpoint Rules, 3.3 Top Bar Anatomy (`44px`), 3. Master Layout Architecture & Grid Specifications, 4. Complete Screen & Panel Layout Specifications, 5. Complete UI State Matrix (+27 more)

### Community 26 - "Colony Engine MCP & Tool Bridges"
Cohesion: 0.10
Nodes (21): asStringArray(), asStringMap(), createMcpBridge(), execute(), prepare(), defaultConnectMcpClient(), formatMcpContent(), isRecord() (+13 more)

### Community 27 - "ProjectSafetyPolicy"
Cohesion: 0.12
Nodes (17): emptyGlobalPolicy(), LegacyPoliciesFile, normalizeGlobalPolicy(), defaultRulePattern(), Kbd(), PermissionCard(), allowOnce(), allowSession() (+9 more)

### Community 28 - "Terminal Manager & Src"
Cohesion: 0.13
Nodes (14): AppDeps, isTokenFromEnv(), LoadConfigOverrides, persistToken(), ServerConfig, main(), StartedServer, startServer() (+6 more)

### Community 29 - "Safety Policy & Safety P0.Test"
Cohesion: 0.09
Nodes (23): classifyToolAction(), DANGEROUS_SHELL_PATTERNS, detectDangerousPattern(), EncryptedEnvelope, evaluateToolSafety(), extractToolTargetPaths(), isPathInsideWorkspace(), isSecretFilePath() (+15 more)

### Community 30 - "session-manager.ts"
Cohesion: 0.07
Nodes (27): AutoLearnManagerDeps, ReflectionModelCaller, DEFAULT_ROUTING_CONFIG, DEFAULT_USAGE_LIMITS, inferDefaultContextWindow(), isRecoverableFallbackError(), ModelRouter, UsageTracker (+19 more)

### Community 31 - "Tsconfig & Tsconfig.Build"
Cohesion: 0.06
Nodes (30): compilerOptions, allowImportingTsExtensions, declaration, emitDeclarationOnly, noEmit, extends, include, compilerOptions (+22 more)

### Community 32 - "Events"
Cohesion: 0.06
Nodes (30): AssistantEvent, assistantEventSchema, baseFields, cliEventSchema, CliEventType, CommandInfo, commandInfoSchema, KnownCliEvent (+22 more)

### Community 33 - "Tsconfig & Tsconfig.Build"
Cohesion: 0.06
Nodes (30): compilerOptions, declaration, emitDeclarationOnly, module, moduleResolution, noEmit, outDir, rootDir (+22 more)

### Community 34 - "Tsconfig & Tsconfig.Build"
Cohesion: 0.07
Nodes (28): compilerOptions, allowImportingTsExtensions, noEmit, extends, include, compilerOptions, allowImportingTsExtensions, esModuleInterop (+20 more)

### Community 35 - "HttpBackendClient.ts"
Cohesion: 0.12
Nodes (24): DEFAULT_BACKEND_BASE_URL, HttpBackendClientOptions, ServerErrorBody, ClaudeConfigSummary, claudeConfigSummarySchema, FileContentResult, fileContentResultSchema, fileTreeNodeSchema (+16 more)

### Community 36 - "Sidechattab & Createbackendclient"
Cohesion: 0.16
Nodes (14): LivePreviewTab(), PRESET_URLS, PreviewConsoleEntry, ViewportMode, BackendEnv, BackendMode, createBackendClient(), CreateBackendClientOverrides (+6 more)

### Community 37 - "Web HTTP Transport Client"
Cohesion: 0.19
Nodes (8): processFrame(), run(), runOnce(), drainFrames(), run(), SessionEventHandler, SubscribeEventsOptions, Unsubscribe

### Community 38 - "Command Registry & Agent Manager"
Cohesion: 0.10
Nodes (39): asString(), asStringArray(), BUILT_IN_AGENTS, condenseSubagentSummary(), DEFAULT_SUBAGENT_MAX_DEPTH, DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS, listAgentDefinitions(), ListAgentsOptions (+31 more)

### Community 39 - "Colony Engine MCP & Tool Bridges"
Cohesion: 0.08
Nodes (8): createAgentToolExecutor(), createCompositeToolExecutor(), findOwner(), createSkillToolExecutor(), discoverSkills(), defaultEngineFactory(), tempDirs, waitForIdle()

### Community 40 - "Spike8 Sdk & Spike7 Sdk"
Cohesion: 0.06
Nodes (22): @anthropic-ai/claude-agent-sdk, dependencies, @anthropic-ai/claude-agent-sdk@^0.3.346, description, keywords, main, name, scripts (+14 more)

### Community 41 - "efficiency.ts"
Cohesion: 0.08
Nodes (21): PersistedUsageFile, compactionRecordSchema, CompactSessionResult, compactSessionResultSchema, loopAlertSchema, modelProfileSchema, providerHealthStateSchema, ProviderStatusEntry (+13 more)

### Community 42 - "Skillspector Gate & Skill Discovery"
Cohesion: 0.08
Nodes (29): SkillDiscoveryManagerDeps, COMPATIBLE_LICENSES, DEFAULT_SKILLSPECTOR_VENV_BIN, DEFENSE_IN_DEPTH_RULES, InspectedQuarantineDir, inspectQuarantineDirectory(), normalizeSeverity(), ParsedSkillSpectorJson (+21 more)

### Community 43 - "useStore"
Cohesion: 0.08
Nodes (33): BrandMark(), BrandMarkProps, McpConfigList(), ReloadConfigButton(), SkillsConfigList(), formatShortDate(), LearnPanel(), triggerLabel() (+25 more)

### Community 44 - "Prd"
Cohesion: 0.09
Nodes (22): 1. Latar Belakang & Pernyataan Masalah, 2. Tujuan Produk (Goals), Non-Goals & Anti-Goals, 3.1 Fakta Teknis tentang Rust untuk Web/Desktop App, 3.3 Library Frontend yang Direkomendasikan (Berlaku untuk Opsi A maupun Opsi B), 3. Rekomendasi Tech Stack & Analisis Jujur (Rust vs Hono), 4.1 Diagram Arsitektur High-Level, 4.2 Protokol Komunikasi dengan `claude` CLI (Terverifikasi pada `claude 2.1.331`), 4.3 Sinkronisasi Riwayat Sesi (`~/.claude/projects/`) (+14 more)

### Community 45 - "desktop/package.json"
Cohesion: 0.18
Nodes (12): author, dependencies, @claude-gui/server@*, @claude-gui/shared@*, description, @claude-gui/shared, main, name (+4 more)

### Community 46 - "Skill Discovery & Skill Discovery Manager"
Cohesion: 0.08
Nodes (23): ActivateQuarantinedSkillInput, activateQuarantinedSkillInputSchema, discoverGitHubSkillsInputSchema, discoverGitHubSkillsResultSchema, GitHubSkillCandidate, githubSkillCandidateSchema, InstalledExternalSkill, installedExternalSkillSchema (+15 more)

### Community 47 - "Workspace Service"
Cohesion: 0.16
Nodes (34): afterSeqQuerySchema, assertAttachmentsAllowed(), createApp(), createSseResponse(), isRecord(), readJsonBody(), respondBodySchema, formatZodIssues() (+26 more)

### Community 48 - "Package & Vite.Config"
Cohesion: 0.13
Nodes (15): devDependencies, jsdom@^31.3.0, tailwindcss@^4.1.7, @testing-library/react@^16.3.3, @types/react@^19.1.2, @types/react-dom@^19.1.2, typescript@^5.8.3, vitest@^3.2.4 (+7 more)

### Community 49 - "Readme & Colony Design"
Cohesion: 0.08
Nodes (21): AppImage & GNOME Desktop Entry Packaging, @claude-gui/desktop Electron Launcher, In-Process startServer Boot & Child Fallback, Sandboxed Preload Contract (claudeGuiDesktop), Claude Agent SDK (@anthropic-ai/claude-agent-sdk 0.3.346), HTTP & SSE Session Endpoints (/v1/*), Server & Live SDK Integration Tests, @claude-gui/server Hono Local Backend (+13 more)

### Community 50 - "Package"
Cohesion: 0.09
Nodes (29): dependencies, @claude-gui/shared@*, @hono/node-server@^1.19.0, @modelcontextprotocol/sdk@^1.32.2, zod@^4.3.6, devDependencies, tsx@^4.20.0, @types/node@^22.20.8 (+21 more)

### Community 51 - "Efficiency Manager & Efficiency"
Cohesion: 0.10
Nodes (12): classifyTaskType(), emptyCounter(), inferProviderFromModel(), inferSupportsVision(), isEligible(), PersistedRoutingFile, todayKey(), ModelProfile (+4 more)

### Community 52 - "QualityManager"
Cohesion: 0.08
Nodes (12): cwdHash(), detectProjectVerifyCommands(), hookMatches(), QualityManager, slugify(), Swarm (Parallel Agents & Live Swarm Board UI), Auto-Learn (Refleksi Background, Memori Terstruktur & Self-Improving Skills), HookEventType (+4 more)

### Community 53 - "Package"
Cohesion: 0.11
Nodes (21): dependencies, zod@^4.3.6, devDependencies, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, exports, @types/node (+13 more)

### Community 54 - "Colony Engine 9Router Stream Provider"
Cohesion: 0.11
Nodes (18): ColonyNativeEngineDeps, ColonyNativeEngineHooks, createColonyNativeEngine(), currentSystemPrompt(), drainQueue(), ensureToolsPrepared(), evaluateAndPrepareCall(), executeToolCalls() (+10 more)

### Community 55 - "Package"
Cohesion: 0.12
Nodes (17): dependencies, @fontsource/ibm-plex-sans@^5.3.1, @fontsource/inter@^5.3.2, @fontsource/jetbrains-mono@^5.3.1, lucide-react@^0.511.0, react@^19.1.0, react-dom@^19.1.0, remark-gfm@^4.0.1 (+9 more)

### Community 56 - "Checkpoint Manager & Session Manager"
Cohesion: 0.28
Nodes (3): CheckpointManager, execFileAsync, CheckpointSummary

### Community 57 - "Colony Engine Built-in Tools"
Cohesion: 0.18
Nodes (16): BuiltinToolsOptions, consumeSseFrames(), effortToThinkingBudget(), isRecord(), parseAnthropicStream(), parseOpenAiStream(), readRouterSettings(), RouterSettings (+8 more)

### Community 58 - "Toolcard & Usestore"
Cohesion: 0.20
Nodes (17): basename(), buildEditDiffLines(), CopyButton(), describeToolStep(), DiffLines(), firstLinePreview(), formatDuration(), num() (+9 more)

### Community 59 - "Tsconfig"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 60 - "colony-engine/types.ts"
Cohesion: 0.10
Nodes (16): AgentToolOptions, DiscoveredSkill, SKILL_TOOL_DEF, SkillToolOptions, McpBridge, RegisteredMcpTool, ColonyLlmTurnResult, ColonyStreamCallbacks (+8 more)

### Community 62 - "Spike3 Runner & Spike5 Runner"
Cohesion: 0.20
Nodes (6): handle_control(), send(), handle_control(), send(), handle_control(), send()

### Community 63 - "Content"
Cohesion: 0.08
Nodes (27): contentBlockSchema, ContentDelta, contentDeltaSchema, InputJsonDelta, inputJsonDeltaSchema, TextBlock, textBlockSchema, TextDelta (+19 more)

### Community 64 - "SQLite Session & Transcript Store"
Cohesion: 0.16
Nodes (12): ColonyLlmTurnRequest, SdkEngineOptions, ArtifactRow, CompactionRow, MessageRow, parseStringArrayJson(), PersistedSession, PersistedSessionArtifact (+4 more)

### Community 65 - "Spike Contract.Test & Client"
Cohesion: 0.21
Nodes (11): respondPermissionInputSchema, sessionEventEnvelopeSchema, sessionSummarySchema, permissionRequestPayloadSchema, loadLines(), parseFile(), rawObjects(), readSpike() (+3 more)

### Community 66 - "Package"
Cohesion: 0.18
Nodes (11): build, appId, asar, directories, electronVersion, executableName, extraResources, files (+3 more)

### Community 67 - "Parser & Json"
Cohesion: 0.20
Nodes (19): knownCliEventSchema, UnknownCliEvent, isJsonValue(), isRecord(), JsonObject, jsonObjectSchema, JsonValue, toJsonValue() (+11 more)

### Community 68 - "redactSecrets"
Cohesion: 0.23
Nodes (5): redactDeep(), redactSecrets(), extractToolResultText(), loadSkillBlock(), estimateTokens()

### Community 70 - "isRecord"
Cohesion: 0.11
Nodes (3): isRecord(), parseStopped(), serverErrorOf()

### Community 72 - "HttpBackendClient.test.ts"
Cohesion: 0.13
Nodes (9): Batas yang diketahui, Cara menjalankan (dev), @claude-gui/desktop — Electron Fase 2B, Entry desktop GNOME, Kontrak preload untuk @front-end (apps/web), Pack & AppImage, HttpBackendError, MissingBackendTokenError (+1 more)

### Community 73 - "quality.ts"
Cohesion: 0.05
Nodes (27): StoredHooksFile, contextFileEntrySchema, hookEventTypeSchema, hookExecutionLogSchema, listHooksResultSchema, ListMemoriesResult, listMemoriesResultSchema, memoryEntrySchema (+19 more)

### Community 74 - "skill-discovery-manager.ts"
Cohesion: 0.19
Nodes (14): buildGitHubQueryVariants(), CachedSearchEntry, GitHubRepoSearchItem, resolveTrustLevel(), safeSkillSlug(), scoreCandidate(), StoredDiscoveryFile, tokenizeQuery() (+6 more)

### Community 75 - "Colony Design"
Cohesion: 0.18
Nodes (10): 1. Product Identity & Aesthetic Direction, 2. Color System, 3. Typography, 4. Application Shell & Layout (Desktop `1440×900`), 5. Screen Breakdown, Colony — Design System & Layout Specification (Stitch Reference), Dark Theme — Warm Charcoal (Default), Light Theme — Warm Off-White (+2 more)

### Community 76 - "Package"
Cohesion: 0.18
Nodes (10): name, private, scripts, build, dist:desktop, test, typecheck, type (+2 more)

### Community 77 - "Usage & Json"
Cohesion: 0.29
Nodes (6): jsonValueSchema, ModelUsage, modelUsageSchema, SubagentStats, subagentStatsSchema, TokenUsage

### Community 78 - ".spawnEngineForRecord"
Cohesion: 0.21
Nodes (7): isToolAllowedByAllowlist(), isPlanModeMutatingCall(), EnginePermissionContext, PermissionResponder, SdkEngine, ActiveWorkerHandle, FakeEngineInstance

### Community 80 - "ref_zod"
Cohesion: 0.15
Nodes (5): ListSessionArtifactsResult, listSessionArtifactsResultSchema, SessionArtifactContentResult, sessionArtifactContentResultSchema, sessionArtifactSchema

### Community 81 - "Package"
Cohesion: 0.22
Nodes (9): scripts, build, dist, pack, postdist, predist, prepack, test (+1 more)

### Community 82 - "SessionEventEnvelope"
Cohesion: 0.24
Nodes (6): SessionRecord, LoopDetector, SessionEventEnvelope, SessionStatus, StartSessionInput, LoopAlert

### Community 83 - "web/package.json"
Cohesion: 0.18
Nodes (10): @claude-gui/shared@*, @fontsource/newsreader@^5.3.1, react-markdown@^10.1.0, @claude-gui/shared, name, private, type, version (+2 more)

### Community 84 - "Intelligence Phase2 & Intelligence Phase5"
Cohesion: 0.22
Nodes (8): Auto Skill Selection (Progressive Disclosure), Cheap-First Skill Matching Pipeline, Using Skill Banner & Feedback Persistence, GitHub Skill Discovery & Ranking, NVIDIA SkillSpector Fail-Closed Security Gate, Skill Quarantine, Commit SHA Pinning & Static Scanner, F04 Secret Protection & EncryptedSecretStore, @ References Autocomplete

### Community 85 - "Session History.Test & Parser"
Cohesion: 0.32
Nodes (6): sessionHistoryEntrySchema, parseSessionHistoryLine(), parseSessionHistoryLines(), allEntries(), fixturePath, testDir

### Community 86 - "errors.ts"
Cohesion: 0.15
Nodes (17): hono@^4.10.0, createAuthMiddleware(), TOKEN_HEADER, ApiError, ApiErrorBody, conflictError(), ErrorCode, forbiddenOriginError() (+9 more)

### Community 87 - "Intelligence Phase3 & Intelligence Phase1"
Cohesion: 0.25
Nodes (8): 5 Built-in Agents (explorer, planner, coder, reviewer, tester), Subagents System (.agent/agents/*.md), DAG Orchestrator & Conflict Serialization, Swarm Board UI & Sub-1s Stop All, Swarm Parallel Multi-Agent Execution, Isolated Read-Only Subagents, Parallel Session Tabs & Sub-1s Stop, Visual Per-Hunk Diff Review

### Community 88 - "P1 Efficiency & Intelligence Phase3"
Cohesion: 0.25
Nodes (7): Adaptive Concurrency & 429 Cooldown Retry, F07 Combo Fallback & Task-Type Routing, F06 — Usage & Quota Meter, F07 & F07b — Combo Fallback, Task Routing & Tool-Call Reliability, F08 & F09 — Auto Context Compaction & Lean Context, F10 — Loop Detection, P1 Cost & Token Efficiency — Panduan Singkat (F06–F10)

### Community 89 - "Intelligence Phase1 & Intelligence Phase4"
Cohesion: 0.29
Nodes (6): Subagents, Subagents & Unified Slash Command System, Unified Slash Command System, Auto-Learn Background Reflection System, Secret/PII Redaction & /learn Review Queue, Self-Improving Skill Patches & Decay

### Community 90 - "P2 Quality"
Cohesion: 0.29
Nodes (6): Auto-Verify Setelah Edit, Hooks Otomatis, Instruksi Proyek (`CLAUDE.md` & `AGENTS.md`), Kualitas Hasil Agent — Panduan Singkat, Plan Mode (Read-Only → Approve-to-Execute), Subagent Terisolasi (Read-Only)

### Community 91 - "devDependencies"
Cohesion: 0.22
Nodes (9): devDependencies, electron-builder@^26.0.0, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, @types/node, typescript, vitest (+1 more)

### Community 92 - "Package"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, typecheck

### Community 93 - "P0 Safety & P2 Quality"
Cohesion: 0.33
Nodes (6): Git Worktree File Isolation & Integrator Merge, Structured Memory & Learned Draft Skills, F01 Auto Checkpoint & Shadow-Git Repo, F02 — Rewind (Chat / Code / Both), Auto-Verify After Edit (QualityManager), Cross-Session Memory

### Community 94 - "P0 Safety"
Cohesion: 0.33
Nodes (5): F01 — Checkpoint / Undo Otomatis, F03 — Per-action Permission & Dangerous Command Guard, F04 — Secret Protection, F05 — Workspace Sandbox, P0 Safety & Recovery — Panduan Singkat (F01–F05)

### Community 95 - "Spike Jsonl"
Cohesion: 0.33
Nodes (5): Fase 0b Spike — JSONL nyata ~/.claude/projects untuk SessionHistoryEntry, Keputusan bentuk (untuk dikunci di shared), Mapping ke SessionHistoryEntry saat ini {kind, timestamp?, uuid?, message, raw}, Tipe baris teramati (peringkat frekuensi), Verifikasi lanjutan yang wajib di test shared

### Community 96 - "vite-proxy.smoke.test.ts"
Cohesion: 0.18
Nodes (7): @tailwindcss/vite@^4.1.7, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, ProxyEntry, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 97 - "Vite Env.D"
Cohesion: 0.40
Nodes (4): ClaudeGuiDesktopContext, ImportMeta, ImportMetaEnv, Window

### Community 114 - "SideChatTab"
Cohesion: 0.43
Nodes (7): SideChatTab(), cleanupSession(), ensureSession(), handleEnvelope(), reset(), submit(), sideUid()

### Community 117 - "linux"
Cohesion: 0.40
Nodes (5): linux, category, icon, syncDesktopName, target

### Community 118 - "electron"
Cohesion: 0.40
Nodes (3): electron@^43.0.0, { contextBridge, ipcRenderer }, electron

## Knowledge Gaps
- **33 isolated node(s):** `F05 Workspace Sandbox & Traversal Guard`, `F07b Tool-Call JSON Repair & Schema Hint`, `F06 Usage & Quota Meter (9Router Free Combo)`, `Automatic Lifecycle Hooks`, `Plan Mode (Read-Only to Approve-to-Execute)` (+28 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 935 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **28 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `StoreState` connect `Web Zustand State Store` to `transport/types.ts`, `swarm.ts`, `Web Zustand State Store`, `SessionManager`, `Auto Learn Manager & Learning`, `Web Right Inspector & Compact Panel`, `Web HTTP Transport Client`, `Web HTTP Transport Client`, `Swarm Parallel Orchestrator`, `Web Composer & Permission UI`, `Searchpalette & Toolpages`, `Timeline & Usestore`, `Web HTTP Transport Client`, `ProjectSafetyPolicy`, `HttpBackendClient.ts`, `Sidechattab & Createbackendclient`, `efficiency.ts`, `useStore`, `Skill Discovery & Skill Discovery Manager`, `Efficiency Manager & Efficiency`, `QualityManager`, `Checkpoint Manager & Session Manager`, `colony-engine/types.ts`, `Skill Discovery Manager & Client`, `quality.ts`, `skill-discovery-manager.ts`, `QuarantinedSkillRecord`, `UpdateSkillDiscoverySettingsInput`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `BackendClient` (e.g. with `@claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)` and `3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**`) actually correct?**
  _`BackendClient` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `F05 Workspace Sandbox & Traversal Guard`, `F07b Tool-Call JSON Repair & Schema Hint`, `F06 Usage & Quota Meter (9Router Free Combo)` to the rest of the system?**
  _33 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `transport/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06565656565656566 - nodes in this community are weakly interconnected._
- **Why does `BackendClient` connect `Web HTTP Transport Client` to `transport/types.ts`, `Web HTTP Transport Client`, `swarm.ts`, `Web Zustand State Store`, `Auto Learn Manager & Learning`, `Mockbackendclient & Readme`, `Web HTTP Transport Client`, `Web HTTP Transport Client`, `Web HTTP Transport Client`, `ProjectSafetyPolicy`, `HttpBackendClient.ts`, `Sidechattab & Createbackendclient`, `efficiency.ts`, `Prd`, `Skill Discovery & Skill Discovery Manager`, `Efficiency Manager & Efficiency`, `QualityManager`, `colony-engine/types.ts`, `quality.ts`, `skill-discovery-manager.ts`, `ref_zod`, `QuarantinedSkillRecord`, `UpdateSkillDiscoverySettingsInput`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Are the 31 inferred relationships involving `createApp()` (e.g. with `.assertCwdAllowed()` and `.clearLoopAlert()`) actually correct?**
  _`createApp()` has 31 INFERRED edges - model-reasoned connections that need verification._
- **Should `Web Zustand State Store` be split into smaller, more focused modules?**
  _Cohesion score 0.028815628815628817 - nodes in this community are weakly interconnected._