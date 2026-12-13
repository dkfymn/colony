# Fase 0 Spike Report — Claude Code CLI stream-json + permission host

**Tanggal:** 2026-12-12 · **CLI:** claude 2.1.331 · **Router:** 9Router `http://127.0.0.1:20128/v1` (`~/.claude/settings.json`, model alias `sonnet` → `top-models[1m]`) · **Node:** v26.12.1

## Putusan

| Jalur integrasi | Hasil |
|---|---|
| **A. Raw CLI stdio** `claude --print --input-format stream-json --output-format stream-json --permission-prompts host` | ❌ **Gagal untuk permission real-time.** Streaming text/tool_use/tool_result sempurna, tetapi **tidak pernah** mengeluarkan `control_request/can_use_tool`. Tool yang butuh izin langsung `system/permission_denied` + `tool_result` error. `initialize` handshake diterima (balas `control_response` + `commands_changed`) tetapi tidak mengubah perilaku ini. |
| **B. Claude Agent SDK** `@anthropic-ai/claude-agent-sdk` `query()` + `canUseTool` | ✅ **Berhasil penuh.** Callback `canUseTool(toolName, input, context)` terpanggil sebelum eksekusi tool; allow/deny honored; multi-turn dalam satu proses stabil (2 turn, 1 proses, 2× permission). |

**Rekomendasi terkunci untuk Fase 1:** backend Hono memanggil Agent SDK `query()` (yang di dalam tetap men-spawn binary `claude` CLI lokal dengan transport SDK). Bukan menulis ulang agent loop, bukan screen-scraping. PRD §4.2 perlu diamendemen: flag `--permission-prompts host` pada CLI `--print` polos **tidak cukup** di v2.1.331.

## Bukti per spike (`spike/`)

| File | Skenario | Hasil kunci |
|---|---|---|
| `spike1-ndjson.out` | Text only, mode manual | `system/init`, `system/status`, replay `user`, `stream_event` message_start/content_block_start/text_delta/content_block_stop/message_delta/message_stop, `assistant`, `result(success)` |
| `spike2-ndjson.out` | Read tool, mode acceptEdits | `tool_use` block + `input_json_delta`; `user/tool_result` berisi `tool_use_result.file{filePath,content,numLines}` |
| `spike3-ndjson.out` | Bash `echo`, mode manual, raw CLI | Bash jalan, **nol** `control_request` |
| `spike4-ndjson.out` | Write, mode manual, raw CLI | `system/permission_denied{tool_name:Write, tool_use_id, message}` + tool_result error "you haven't granted it yet"; file tidak berubah |
| `spike5-ndjson.out` | Raw CLI + handshake `initialize` | `control_response(success)` untuk initialize diterima; Write/Bash tetap `permission_denied`; nol `can_use_tool` |
| `spike7-sdk.out` | SDK, Write, auto-allow | `canUseTool` terpanggil (Write), allow → file tertulis `sdk allowed` |
| `spike8-sdk.out` | SDK multi-turn: Write allow lalu Bash `rm` deny | 1 proses, 2 result; deny → tool_result error berisi pesan deny; file selamat |

Catatan: runner `spike6-sdk.js` adalah percobaan SDK pertama yang terpotong timeout saat model masih thinking (bukan kegagalan protokol). Pola final spike7/8 memakai dummy `PreToolUse` hook + push-stream yang ditahan terbuka sampai result akhir (workaround terdokumentasi untuk SDK issue #438: stdin ditutup setelah result pertama pada turn multi-segment).

## Payload aktual terverifikasi

### stdout NDJSON (dari CLI/SDK, identik bentuknya)
- `system/init`: `cwd, session_id, tools[], mcp_servers[{name,status,source}], model, permissionMode, slash_commands[], agents[], skills[], claude_code_version, apiKeySource` (+ field lain defensif)
- `system/status`: `status:"requesting"` (berulang per fase turn)
- `system/commands_changed`: `commands[{name,description,argumentHint}]` (hanya jalur SDK setelah initialize)
- `system/thinking_tokens`: `estimated_tokens, estimated_tokens_delta`
- `system/permission_denied`: `tool_name, tool_use_id, message` (jalur raw CLI / `permission-prompts none`)
- `stream_event`: `event.type ∈ {message_start, content_block_start, content_block_delta, content_block_stop, message_delta, message_stop}`; wrapper: `session_id, parent_tool_use_id, uuid`, opsional `api_message_id, ttft_ms, thinking_display`
  - content_block_start: `content_block.type ∈ {text, thinking, tool_use}`; tool_use: `{id, name, input:{}}`
  - content_block_delta: `delta.type ∈ {text_delta{text}, thinking_delta{thinking}, input_json_delta{partial_json}}`
  - message_delta: `delta.stop_reason ∈ {end_turn, tool_use}`, `usage{input_tokens, output_tokens, cache_read_input_tokens?, estimated?}`
- `assistant`: `message{id, model, content[], stop_reason, usage}`, `parent_tool_use_id` (≠null untuk subagent), `uuid, timestamp`
- `user`: replay user (`isReplay:true`) **atau** tool_result: `message.content[{type:"tool_result", tool_use_id, content, is_error?}]` + `tool_use_result` (payload kaya per tool: Read→file object, Bash→stdout/stderr, Write→create/update info; bentuk bervariasi, frontend wajib defensif)
- `result/success`: `result, is_error, stop_reason, session_id, duration_ms, duration_api_ms, total_cost_usd, usage{...}, modelUsage{}, permission_denials[], num_turns, ttft_ms`

### Permission (hanya jalur SDK)
Callback: `canUseTool(toolName: string, input: record, context)` dengan context terverifikasi:
```
{ signal, suggestions[], blockedPath, decisionReason, title, displayName, description,
  defaultToNo, suppressAlwaysAllowRule, toolUseID, agentID, requestId }
```
Return: `{behavior:"allow", updatedInput}` | `{behavior:"deny", message}` | allow + `updatedPermissions` (echo suggestion untuk "Allow for Session"/persist).

Contoh `suggestions` aktual:
- Write → `[{"type":"setMode","mode":"acceptEdits","destination":"session"}]`
- Bash → `[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"rm …"}],"behavior":"allow","destination":"localSettings"}, {"type":"addDirectories","directories":["…"],"destination":"session"}, {"type":"setMode","mode":"acceptEdits","destination":"session"}]`

Raw wire di balik SDK (untuk referensi kontrak): `{"type":"control_request","request_id":"…","request":{"subtype":"can_use_tool","tool_name":…,"input":…,"tool_use_id":…}}` ↔ `{"type":"control_response","response":{"subtype":"success","request_id":"…","response":{…}}}`.

## Temuan sampingan penting
1. **`permissionMode` di `system/init` selalu `"default"`** meski `--permission-mode manual` dipass (raw CLI maupun SDK). UI **tidak boleh** bergantung pada field ini; mode dikelola backend.
2. Model yang menjawab via 9Router bisa berganti per pesan (`meta/muse-ember-1.1:free`, `deepseek-v4.1-flash-free` teramati) — tampilkan `message.model` aktual, jangan asumsikan alias.
3. Stderr berisi `[claude-code:unrecognized_model] {"model":"top-models[1m]"}` — warning tidak fatal, abaikan di parser.
4. Satu MCP server (`9remote`) berstatus `failed` di mesin ini — toleransi kegagalan MCP per-server, jangan gagalkan sesi.
5. Riwayat sesi nyata ada di `~/.claude/projects/-home-dkaary-Documents-Code-claude-GUI-spike/*.jsonl` (termasuk sesi-sesi spike ini) — jalur scanner PRD §4.3 valid.

## Kontrak untuk `packages/shared` (dikunci dari bukti di atas)
- `CliEvent` = union NDJSON di atas (defensif: event tak dikenal → raw fallback).
- `PermissionRequestEvent {toolName, input, toolUseID, suggestions[], title?, displayName?, description?, blockedPath?, defaultToNo?}` — diturunkan dari callback SDK, **bukan** dari stdout CLI.
- `PermissionDecision {behavior:"allow"|"deny", updatedInput?, updatedPermissions?, message?}`.
- BackendClient (FE): `startSession, sendMessage, respondPermission, stopSession, listSessions, resumeSession, subscribeEvents` — implementasi MVP di atas SDK; transport Tauri nanti tidak mengubah bentuk event.
