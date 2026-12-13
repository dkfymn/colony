/**
 * Bentuk error HTTP bersama: { error: { code, message, details? } }.
 * Body TIDAK PERNAH memuat stack trace atau rahasia apa pun.
 */

export type ErrorCode =
  | "VALIDATION"
  | "UNAUTHORIZED"
  | "FORBIDDEN_ORIGIN"
  | "FORBIDDEN_CWD"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UPSTREAM_ERROR"
  | "INTERNAL";

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: string;
  };
}

/** Error yang disengaja untuk jalur HTTP. Dilempar handler, ditangkap onError app. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: string;

  constructor(status: number, code: ErrorCode, message: string, details?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }

  toBody(): ApiErrorBody {
    const body: ApiErrorBody = { error: { code: this.code, message: this.message } };
    if (this.details !== undefined) body.error.details = this.details;
    return body;
  }
}

export function validationError(message: string, details?: string): ApiError {
  return new ApiError(400, "VALIDATION", message, details);
}

export function unauthorizedError(message = "Token tidak valid atau absen"): ApiError {
  return new ApiError(401, "UNAUTHORIZED", message);
}

export function forbiddenOriginError(message = "Origin tidak diizinkan"): ApiError {
  return new ApiError(403, "FORBIDDEN_ORIGIN", message);
}

export function forbiddenCwdError(message: string): ApiError {
  return new ApiError(403, "FORBIDDEN_CWD", message);
}

export function notFoundError(message: string): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

export function conflictError(message: string, details?: string): ApiError {
  return new ApiError(409, "CONFLICT", message, details);
}

export function internalError(message = "Kesalahan internal server"): ApiError {
  return new ApiError(500, "INTERNAL", message);
}

/** Upstream (9Router) gagal tanpa cache yang dapat disajikan. Pesan generik, tanpa token/URL ber-rahasia. */
export function upstreamError(message = "9Router tidak dapat dijangkau"): ApiError {
  return new ApiError(502, "UPSTREAM_ERROR", message);
}

/** Format ringkasan issue zod menjadi satu string details (tanpa stack). */
export function formatZodIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.map((seg) => String(seg)).join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join("; ");
}
