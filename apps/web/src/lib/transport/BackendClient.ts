/**
 * Batas frontend <-> backend memakai kontrak final dari paket bersama.
 * Komponen UI tidak boleh memanggil fetch()/WebSocket langsung; semua
 * komunikasi lewat interface ini. Fase 1 memakai MockBackendClient;
 * Fase 1+ menggantinya dengan transport HTTP/WS ke backend tanpa
 * mengubah komponen.
 */
export type { BackendClient } from "@claude-gui/shared";
