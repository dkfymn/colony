# Graph Report - claude-GUI  (2026-12-13)

## Corpus Check
- 84 files · ~53,616 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 15 file(s) not represented in the graph (top: .out 8, .log 5, (none) 1)

## Summary
- 960 nodes · 1871 edges · 54 communities (52 shown, 2 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 48 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Web UI Components
- Web Dependencies
- Shared Event Schemas
- Server Dependencies
- Shared TS Config
- SDK Engine
- Server TS Config
- HTTP Server App
- Spike History Contracts
- Spike SDK Experiments
- Mock Backend Client
- Server Config and Auth
- Router Client and Errors
- Shared Package Metadata
- Session Manager
- Inspector Panel
- Web TS Config
- Shared JSON Utilities
- Engine Permission Interface
- HTTP Backend Client Setup
- Spike Python Runners
- Shared Content Schemas
- Session History Reader
- Mock Session Flow
- Shared Client Contracts
- App Shell and Sidebar
- Store and Chat Panels
- BackendClient Interface
- HTTP Backend Transport
- Product UI Concepts
- Router Model Catalog
- Server Router Tests
- TopBar and Starburst
- Timeline Rendering
- Backend Client Factory
- Shared Contract Tests
- Shared Message Schemas
- Shared Permission Schemas
- Auth and Backend Modes
- Live SDK Tests
- Spike Package Metadata
- Web Entry and Theme
- Composer Input
- Settings Modal
- Static File Server
- IDE Shell Concepts
- Root Package Metadata
- Event Streaming Subscription
- Permission Card UI
- Server Session Concepts
- Session History Parsing
- Shared Usage Schemas
- PRD Vision Concepts
- Vite Env Types

## God Nodes (most connected - your core abstractions)
1. `SessionManager` - 33 edges
2. `MockBackendClient` - 33 edges
3. `useStore` - 26 edges
4. `createApp()` - 25 edges
5. `compilerOptions` - 22 edges
6. `HttpBackendClient` - 21 edges
7. `StoreState` - 20 edges
8. `BackendClient` - 19 edges
9. `compilerOptions` - 18 edges
10. `compilerOptions` - 17 edges

## Surprising Connections (you probably didn't know these)
- `Inline Terracotta Starburst Favicon` --semantically_similar_to--> `Signature Terracotta Orange Accent #D97757`  [INFERRED] [semantically similar]
  apps/web/index.html → DESIGN.md
- `BackendClient Contract over HTTP and SSE` --semantically_similar_to--> `BackendClient Transport Abstraction Layer`  [INFERRED] [semantically similar]
  apps/server/README.md → PRD.md
- `MockBackendClient Default Mode` --semantically_similar_to--> `BackendClient Transport Abstraction Layer`  [INFERRED] [semantically similar]
  apps/web/README.md → PRD.md
- `Permission Resolved Sequencing Before Result` --semantically_similar_to--> `Permission Broker Backend Component`  [INFERRED] [semantically similar]
  apps/server/README.md → PRD.md
- `Per-Launch Token Auth X-Claude-Gui-Token` --semantically_similar_to--> `Local Security Model 127.0.0.1 and Token Masking`  [INFERRED] [semantically similar]
  apps/server/README.md → PRD.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **3-Pane Adaptive IDE Shell** — design_master_3_pane_ide_shell, design_left_session_sidebar, design_center_agent_stream, design_right_inspector_drawer [EXTRACTED 1.00]
- **Hono Backend Session and Permission Flow** — apps_server_readme_claude_agent_sdk_query, apps_server_readme_backendclient_http_sse_contract, apps_server_readme_sse_replay_event_log, apps_server_readme_permission_resolved_sequencing [EXTRACTED 1.00]
- **BackendClient Transport Contract** — prd_backendclient_transport_abstraction, prd_shared_event_schema, apps_server_readme_backendclient_http_sse_contract, apps_web_readme_http_backend_mode [INFERRED 0.85]
- **SDK permission flow (canUseTool)** — spike_spike_report_claude_agent_sdk_query_canusetool, spike_spike_report_canusetool_callback_contract, spike_spike_report_permissionrequestevent_contract, spike_spike_report_permissiondecision_contract, spike_spike_report_control_request_can_use_tool_wire [EXTRACTED 1.00]
- **SessionHistoryEntry kind mapping and shape contract** — spike_spike_jsonl_sessionhistoryentry, spike_spike_jsonl_kind_user, spike_spike_jsonl_kind_assistant, spike_spike_jsonl_kind_system, spike_spike_jsonl_kind_summary_ai_title, spike_spike_jsonl_kind_other, spike_spike_jsonl_message_jsonobject_contract, spike_spike_jsonl_raw_jsonl_line [EXTRACTED 1.00]
- **Fase 0 integration verdict: raw CLI vs Agent SDK** — spike_spike_report_raw_cli_stdio_stream_json, spike_spike_report_claude_agent_sdk_query_canusetool, spike_spike_report_fase1_hono_agent_sdk_recommendation [EXTRACTED 1.00]

## Communities (54 total, 2 thin omitted)

### Community 0 - "Web UI Components"
Cohesion: 0.06
Nodes (45): CopyButton(), DiffLines(), num(), prettyJson(), StatusPill(), ToolCard(), UiEvent, UiSession (+37 more)

### Community 1 - "Web Dependencies"
Cohesion: 0.06
Nodes (41): dependencies, @claude-gui/shared@*, lucide-react@^0.511.0, react@^19.1.0, react-dom@^19.1.0, react-markdown@^10.1.0, remark-gfm@^4.0.1, zustand@^5.0.3 (+33 more)

### Community 2 - "Shared Event Schemas"
Cohesion: 0.06
Nodes (32): AssistantEvent, assistantEventSchema, baseFields, cliEventSchema, CliEventType, CommandInfo, commandInfoSchema, KnownCliEvent (+24 more)

### Community 3 - "Server Dependencies"
Cohesion: 0.08
Nodes (31): dependencies, @anthropic-ai/claude-agent-sdk@0.3.346, @claude-gui/shared@*, hono@^4.10.0, @hono/node-server@^1.19.0, zod@^4.3.6, devDependencies, tsx@^4.20.0 (+23 more)

### Community 4 - "Shared TS Config"
Cohesion: 0.06
Nodes (30): compilerOptions, declaration, emitDeclarationOnly, module, moduleResolution, noEmit, outDir, rootDir (+22 more)

### Community 5 - "SDK Engine"
Cohesion: 0.10
Nodes (16): createSdkEngine(), canUseTool(), dummyPreToolUseHook(), EngineHooks, PushStream, SdkEngineEvent, SdkEngineOptions, toJsonObject() (+8 more)

### Community 6 - "Server TS Config"
Cohesion: 0.07
Nodes (28): compilerOptions, allowImportingTsExtensions, noEmit, extends, include, compilerOptions, allowImportingTsExtensions, esModuleInterop (+20 more)

### Community 7 - "HTTP Server App"
Cohesion: 0.11
Nodes (22): afterSeqQuerySchema, AppDeps, assertAttachmentsAllowed(), isRecord(), readJsonBody(), respondBodySchema, createAuthMiddleware(), TOKEN_HEADER (+14 more)

### Community 8 - "Spike History Contracts"
Cohesion: 0.08
Nodes (23): Content block union shared with events.ts (text/thinking/tool_use/tool_result), SessionHistoryEntry kind assistant (type assistant), SessionHistoryEntry kind other (attachment, api-*, atis-latch, last-prompt, queue-operation, tools-used, cost-state), SessionHistoryEntry kind summary (type ai-title / summary), SessionHistoryEntry kind system (type system, subtype, no message), SessionHistoryEntry kind user (type user, message.role user), Observed JSONL line types in spike sessions (attachment 95, assistant 30, user 19, ...), Urutan riwayat = urutan baris file (parentUuid chain) (+15 more)

### Community 9 - "Spike SDK Experiments"
Cohesion: 0.08
Nodes (11): DECIDED, fs, { query }, fs, { query }, streamGate, calls, fs (+3 more)

### Community 10 - "Mock Backend Client"
Cohesion: 0.23
Nodes (3): MockBackendClient, ContentBlock, CliEvent

### Community 11 - "Server Config and Auth"
Cohesion: 0.16
Nodes (15): defaultSettingsFile(), defaultTokenFile(), defaultWebDistDir(), isTokenFromEnv(), loadConfig(), LoadConfigOverrides, parsePort(), persistToken() (+7 more)

### Community 12 - "Router Client and Errors"
Cohesion: 0.17
Nodes (19): internalError(), upstreamError(), ALIAS_KEYS, aliasesFromEnv(), createRouterClient(), authHeaders(), readSettingsJson(), readSnapshot() (+11 more)

### Community 13 - "Shared Package Metadata"
Cohesion: 0.11
Nodes (21): dependencies, zod@^4.3.6, devDependencies, @types/node@^22.20.8, typescript@^5.9.3, vitest@^3.2.4, exports, @types/node (+13 more)

### Community 14 - "Session Manager"
Cohesion: 0.21
Nodes (5): createApp(), conflictError(), SessionManager, onAbort(), makeLiveApp()

### Community 15 - "Inspector Panel"
Cohesion: 0.14
Nodes (17): CHANGED_FILES, ChangedFile, DiffLine, DiffTab(), commentBox(), sendComment(), FILE_CONTENTS, FILE_TREE (+9 more)

### Community 16 - "Web TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 17 - "Shared JSON Utilities"
Cohesion: 0.23
Nodes (16): isJsonValue(), isRecord(), jsonObjectSchema, JsonValue, toJsonValue(), toJsonValueOrNull(), eventRawJson(), isSpikeCanUseToolRecord() (+8 more)

### Community 18 - "Engine Permission Interface"
Cohesion: 0.18
Nodes (11): EnginePermissionContext, PermissionResponder, SdkEngine, EngineFactory, pendingPermissionRecord, SessionRecord, FAKE_SESSION_ID, FakeEngineInstance (+3 more)

### Community 19 - "HTTP Backend Client Setup"
Cohesion: 0.14
Nodes (14): DEFAULT_BACKEND_BASE_URL, envValue(), HttpBackendClientOptions, isRecord(), parseAccepted(), parseStopped(), ServerErrorBody, serverErrorOf() (+6 more)

### Community 20 - "Spike Python Runners"
Cohesion: 0.20
Nodes (6): handle_control(), send(), handle_control(), send(), handle_control(), send()

### Community 21 - "Shared Content Schemas"
Cohesion: 0.12
Nodes (16): ContentDelta, InputJsonDelta, inputJsonDeltaSchema, TextBlock, textBlockSchema, TextDelta, textDeltaSchema, ThinkingBlock (+8 more)

### Community 22 - "Session History Reader"
Cohesion: 0.20
Nodes (6): encodeCwdForProjects(), readSessionHistory(), sessionHistoryPath(), here, sharedSrc, here

### Community 23 - "Mock Session Flow"
Cohesion: 0.15
Nodes (11): BASH_SUGGESTIONS, bashPermissionRequest(), Continuation, ALLOW, Timer, wordChunks(), ListSessionsResult, SessionEventPayload (+3 more)

### Community 24 - "Shared Client Contracts"
Cohesion: 0.17
Nodes (14): getSessionHistoryInputSchema, RespondPermissionInput, SendMessageInput, SendMessageResult, sessionEffortSchema, SessionEventEnvelopeInput, sessionPermissionModeSchema, SessionStatus (+6 more)

### Community 25 - "App Shell and Sidebar"
Cohesion: 0.23
Nodes (10): App(), SideMsg, useIsMobile(), Filter, matchesFilter(), Sidebar(), filterLabel(), StatusIcon() (+2 more)

### Community 26 - "Store and Chat Panels"
Cohesion: 0.15
Nodes (3): SideChatPanel(), TopBar(), StoreState

### Community 27 - "BackendClient Interface"
Cohesion: 0.14
Nodes (3): BackendClient, ListModelsResult, RouterStatus

### Community 28 - "HTTP Backend Transport"
Cohesion: 0.25
Nodes (3): HttpBackendClient, HttpBackendError, MissingBackendTokenError

### Community 29 - "Product UI Concepts"
Cohesion: 0.16
Nodes (13): Center Agent Stream, Command Palette Ctrl+K, Floating Prompt Composer, Keyboard Shortcuts and Accessibility, Inline Permission Approval Card, Side Chat Rail Ctrl+Semicolon, Structured Tool Call Cards, UI State Matrix (+5 more)

### Community 30 - "Router Model Catalog"
Cohesion: 0.23
Nodes (8): listModelsResultSchema, routerAliasesSchema, routerModelSchema, routerStatusSchema, UpdateRouterAliasesInput, updateRouterAliasesInputSchema, UpdateRouterAliasesResult, updateRouterAliasesResultSchema

### Community 31 - "Server Router Tests"
Cohesion: 0.23
Nodes (8): createFakeHarness(), baseSettings(), makeRouterApp(), okModelsFetch(), SettingsFixture, writeSettings(), makeApp(), makeConfig()

### Community 32 - "TopBar and Starburst"
Cohesion: 0.22
Nodes (9): Starburst(), StarburstProps, DENSITY_LABEL, INSPECTOR_TABS, PROJECTS, STARTERS, Welcome(), InspectorTab (+1 more)

### Community 33 - "Timeline Rendering"
Cohesion: 0.27
Nodes (11): CodeInline(), CopyCodeButton(), extractText(), fmtTokens(), Markdown(), PreBlock(), TextBlock(), ThinkingBlock() (+3 more)

### Community 34 - "Backend Client Factory"
Cohesion: 0.23
Nodes (8): BackendEnv, BackendMode, createBackendClient(), CreateBackendClientOverrides, currentEnv(), resolveBackendMode(), makeClient(), TokenProvider

### Community 35 - "Shared Contract Tests"
Cohesion: 0.19
Nodes (12): respondPermissionInputSchema, sessionEventEnvelopeSchema, sessionSummarySchema, permissionDecisionSchema, permissionRequestPayloadSchema, loadLines(), parseFile(), rawObjects() (+4 more)

### Community 36 - "Shared Message Schemas"
Cohesion: 0.19
Nodes (11): contentBlockSchema, contentDeltaSchema, userContentBlockSchema, ApiMessage, apiMessageSchema, UserMessage, userMessageSchema, RawStreamEvent (+3 more)

### Community 37 - "Shared Permission Schemas"
Cohesion: 0.15
Nodes (12): AddDirectoriesSuggestion, addDirectoriesSuggestionSchema, AddRulesSuggestion, addRulesSuggestionSchema, PermissionMode, permissionRequestedEventSchema, permissionResolvedEventSchema, PermissionRule (+4 more)

### Community 38 - "Auth and Backend Modes"
Cohesion: 0.23
Nodes (11): BackendClient Contract over HTTP and SSE, Origin Allowlist Dev 5173, Per-Launch Token Auth X-Claude-Gui-Token, @claude-gui/server Local Backend, HTTP Backend Mode VITE_CLAUDE_GUI_BACKEND, MissingBackendTokenError Fail-Explicit, MockBackendClient Default Mode, Vite /v1 Dev Proxy (+3 more)

### Community 40 - "Spike Package Metadata"
Cohesion: 0.18
Nodes (11): dependencies, @anthropic-ai/claude-agent-sdk@^0.3.346, description, @anthropic-ai/claude-agent-sdk, keywords, main, name, scripts (+3 more)

### Community 41 - "Web Entry and Theme"
Cohesion: 0.20
Nodes (6): Web index.html Entry Document, /src/main.tsx Module Script Entry, #root Mount Div, Inline Terracotta Starburst Favicon, Claude Code Local Warm Terracotta Studio, Dual Theme Color Tokens Dark and Warm Light

### Community 42 - "Composer Input"
Cohesion: 0.20
Nodes (7): ATTACH_CYCLE, Composer(), EFFORTS, MODELS, PERMISSIONS, Pill(), PROJECTS

### Community 43 - "Settings Modal"
Cohesion: 0.18
Nodes (6): DEFAULT_ALIASES, MODEL_OPTIONS, Rail, RAILS, SettingsModal(), lucide-react

### Community 44 - "Static File Server"
Cohesion: 0.36
Nodes (9): isPathUnderRoots(), notFoundError(), cacheControlFor(), CONTENT_TYPES, contentTypeFor(), createStaticWebMiddleware(), readFileIfExists(), safeDecode() (+1 more)

### Community 45 - "IDE Shell Concepts"
Cohesion: 0.22
Nodes (9): File Explorer and Quick Inspector Tab, Integrated Terminal xterm.js, Left Session Sidebar, Master 3-Pane Adaptive IDE Shell, Right Inspector Drawer, Settings and 9Router Configuration Modal, Google Stitch Screen Prompts, 9Router Local Model Router Integration (+1 more)

### Community 46 - "Root Package Metadata"
Cohesion: 0.20
Nodes (9): name, private, scripts, build, test, typecheck, type, version (+1 more)

### Community 47 - "Event Streaming Subscription"
Cohesion: 0.31
Nodes (6): processFrame(), run(), drainFrames(), SessionEventHandler, SubscribeEventsOptions, Unsubscribe

### Community 48 - "Permission Card UI"
Cohesion: 0.39
Nodes (8): Kbd(), PermissionCard(), allowOnce(), allowSession(), deny(), resolve(), riskLabel(), wellContent()

### Community 49 - "Server Session Concepts"
Cohesion: 0.29
Nodes (8): Allowed Roots CWD Guard, Claude Agent SDK query() Per Session, Live SDK Integration Tests Gates 1-3, Permission Resolved Sequencing Before Result, SSE Event Replay and In-Memory Event Log, V1 Session Endpoints, Claude CLI Bridge NDJSON, Permission Broker Backend Component

### Community 50 - "Session History Parsing"
Cohesion: 0.32
Nodes (6): sessionHistoryEntrySchema, parseSessionHistoryLine(), parseSessionHistoryLines(), allEntries(), fixturePath, testDir

### Community 51 - "Shared Usage Schemas"
Cohesion: 0.29
Nodes (6): jsonValueSchema, ModelUsage, modelUsageSchema, SubagentStats, subagentStatsSchema, TokenUsage

### Community 52 - "PRD Vision Concepts"
Cohesion: 0.40
Nodes (4): Bidirectional TUI and GUI Session Sync, Claude Code Local GUI 9Router Edition PRD, Git Worktree Parallel Sessions, JSONL Session Scanner

## Knowledge Gaps
- **23 isolated node(s):** `Dual Theme Color Tokens Dark and Warm Light`, `File Explorer and Quick Inspector Tab`, `Integrated Terminal xterm.js`, `Empty Welcome New Session State`, `Command Palette Ctrl+K` (+18 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 372 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `SessionEventEnvelope` connect `Engine Permission Interface` to `Web UI Components`, `Web Dependencies`, `Backend Client Factory`, `Live SDK Tests`, `HTTP Server App`, `Session Manager`, `HTTP Backend Client Setup`, `Mock Session Flow`, `Shared Client Contracts`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Are the 7 inferred relationships involving `createApp()` (e.g. with `.eventLog()` and `.getSessionHistory()`) actually correct?**
  _`createApp()` has 7 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Dual Theme Color Tokens Dark and Warm Light`, `File Explorer and Quick Inspector Tab`, `Integrated Terminal xterm.js` to the rest of the system?**
  _23 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Web UI Components` be split into smaller, more focused modules?**
  _Cohesion score 0.05660377358490566 - nodes in this community are weakly interconnected._
- **Why does `hono` connect `Server Dependencies` to `Static File Server`, `HTTP Server App`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **Should `Web Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.05735430157261795 - nodes in this community are weakly interconnected._
- **Why does `PermissionDecision` connect `Web UI Components` to `SDK Engine`, `Shared Permission Schemas`, `Mock Backend Client`, `Session Manager`, `Permission Card UI`, `Engine Permission Interface`, `Mock Session Flow`, `Shared Client Contracts`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._