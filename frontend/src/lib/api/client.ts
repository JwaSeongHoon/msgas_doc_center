/**
 * API 호출 계층 (유일한 네트워크 진입점).
 * 화면 코드는 fetch를 직접 쓰지 않고 이 파일과 endpoints.ts 의 함수만 사용합니다.
 * 뒤편이 mock(Next 라우트)인지 실제 백엔드인지는 next.config.ts 설정으로만 결정됩니다.
 */
import type { ApiErrorBody, ErrorCode } from "./types";

export const API_BASE = "/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
  /** 필드별 오류 (입력 폼 표시용) */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    const d = this.details ?? {};
    if (typeof d.field === "string") out[d.field] = this.message;
    if (Array.isArray(d.errors)) for (const e of d.errors as { field: string; message: string }[]) out[e.field] ??= e.message;
    return out;
  }
}

export const AUTH_EVENT = "msdc:auth";
export interface AuthEventDetail {
  code: ErrorCode;
  message: string;
}

type Query = Record<string, string | number | boolean | undefined | null | (string | number)[]>;

export function toQueryString(q?: Query) {
  if (!q) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x)));
    else p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  rawBody?: BodyInit;
  signal?: AbortSignal;
  /** 401을 전역 세션 처리로 넘기지 않음 (로그인 화면 등) */
  silentAuth?: boolean;
}

export async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.rawBody !== undefined) {
    body = opts.rawBody;
    headers["Content-Type"] = "application/octet-stream";
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers["Content-Type"] = "application/json";
  }
  let res: Response;
  try {
    res = await fetch(API_BASE + path + toQueryString(opts.query), {
      method,
      headers,
      body,
      credentials: "same-origin",
      cache: "no-store",
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "INTERNAL", "서버에 연결할 수 없습니다. 네트워크를 확인해 주세요");
  }
  if (res.ok) {
    const ct = res.headers.get("content-type") ?? "";
    if (ct.includes("application/json")) return (await res.json()) as T;
    return (await res.blob()) as unknown as T;
  }
  let err: ApiErrorBody["error"] = { code: "INTERNAL", message: `요청을 처리하지 못했습니다 (${res.status})` };
  try {
    const j = (await res.json()) as ApiErrorBody;
    if (j?.error) err = j.error;
  } catch {
    /* 본문 없음 */
  }
  const apiErr = new ApiError(res.status, err.code, err.message, err.details);
  if (typeof window !== "undefined" && !opts.silentAuth) {
    if (res.status === 401 || err.code === "PASSWORD_CHANGE_REQUIRED") {
      window.dispatchEvent(new CustomEvent<AuthEventDetail>(AUTH_EVENT, { detail: { code: err.code, message: err.message } }));
    }
  }
  throw apiErr;
}

/** 서버가 준 짧은 수명의 다운로드 경로로 파일을 받습니다 */
export function startDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
