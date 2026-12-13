# Fase 0b Spike — JSONL nyata ~/.claude/projects untuk SessionHistoryEntry

Tanggal: 2026-12-12 · Sumber: 8 file `~/.claude/projects/-home-dkaary-Documents-Code-claude-GUI-spike/*.jsonl` (termasuk sesi-sesi spike Fase 0). Baris non-JSON: tidak ada dalam sampel ini (semua baris lolos json.loads; parser tetap wajib toleran baris rusak).

## Tipe baris teramati (peringkat frekuensi)

| type | count | keys penting |
|---|---|---|
| attachment | 95 | attachment, cwd, isSidechain, parentUuid, sessionId, timestamp, uuid, version |
| assistant | 30 | message{role:"assistant",id,model,content[],stop_reason,usage}, parentUuid, uuid, timestamp, cwd, sessionId, gitBranch, isSidechain, effort/perTurnEffort |
| atis-latch | 23 | atis, sessionId |
| last-prompt | 23 | lastPrompt, leafUuid, sessionId |
| user | 19 | message{role:"user",content[]}, toolUseResult (opsional, tool results), permissionDecision (opsional), permissionMode, promptId, uuid, parentUuid, timestamp, cwd, sessionId |
| api-request | 19 | id, base, cacheControl, params, querySource, shapeHash, tail, thread, version, timestamp |
| queue-operation | 18 | operation, timestamp, sessionId |
| api-request-blob | 16 | hash, message{role:user/system}, sessionId |
| api-request-route | 11 | credential, provider, sessionId |
| tools-used | 10 | tools[], sessionId |
| api-request-shape | 8 | shape{system[],tools[]}, shapeHash |
| system | 8 | subtype (mis. stop_hook_summary), level, hookInfos/hookErrors, toolUseID (opsional), uuid, parentUuid, timestamp |
| cost-state | 8 | totalCostUSD, modelUsage, totalDuration, totalLinesAdded/Removed, startTime |
| ai-title | 4 | aiTitle, sessionId |

Tidak ada baris type:"summary" dalam sampel ini (4 file punya ai-title sebagai gantinya).

## Mapping ke SessionHistoryEntry saat ini {kind, timestamp?, uuid?, message, raw}

- kind "user": type user DAN message.role==="user" (selalu; semua user/assistant punya message dict). Tool results ada di type user dengan toolUseResult + content blocks tool_result.
- kind "assistant": type assistant (message.role==="assistant" selalu).
- kind "system": type system (punya subtype, tanpa message).
- kind "summary": type ai-title (aiTitle) atau type summary bila kelak muncul — di sampel nyata yang teramati adalah ai-title.
- kind "other": semua sisanya (attachment, api-*, atis-latch, last-prompt, queue-operation, tools-used, cost-state).

## Keputusan bentuk (untuk dikunci di shared)

- `message` WAJIB jsonObject: untuk user/assistant = field message mentah; untuk kind lain = {} (atau objek ringkas). Bentuk ini aman: content blocks di dalam message user/assistant memakai union yang sama dengan events.ts (text/thinking/tool_use/tool_result).
- `raw` = baris JSONL apa adanya (jsonObject).
- uuid/timestamp: dari field uuid/timestamp baris bila ada; baris tanpa keduanya (api-*, atis-latch, last-prompt, ai-title, tools-used, cost-state) tetap valid dengan field opsional absen.
- Urutan riwayat = urutan baris file (parentUuid membentuk rantai bila FE ingin, tapi urutan file sudah kronologis).

## Verifikasi lanjutan yang wajib di test shared

Test baru membaca file JSONL nyata di `~/.claude/projects/-home-dkaary-Documents-Code-claude-GUI-spike/` dan mengassert:
1. Setiap baris ter-parse menjadi SessionHistoryEntry valid (kind ∈ enum, message/raw objek).
2. Baris user pertama sesi spike7 (prompt Write) terpetakan kind "user" dengan content text mengandung "edit-sdk2".
3. Baris assistant terpetakan kind "assistant" dengan message.model string.
4. Baris ai-title terpetakan kind "summary".
5. Decode toleran: baris bukan JSON di antara baris valid tidak membuat seluruh parse gagal (perilaku parser ditentukan implementasi; bila parser membuang baris rusak, test membuktikan baris valid lain tetap terbaca).
