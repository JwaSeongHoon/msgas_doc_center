/**
 * mock API 서버의 뼈대: 라우터, DB 보관, 공통 응답, 직렬화, 감사 로그·알림 기록.
 * 실제 백엔드가 같은 주소·형식으로 대체합니다.
 */
import type {
  ApiErrorBody,
  AuditAction,
  AuditLog,
  DocumentSummary,
  ErrorCode,
  ExportRequest,
  Grade,
  NotificationType,
  Share,
  User,
} from "@/lib/api/types";
import { createSeed, type Db, type DbDocument, type DbExport, type DbShare, type DbUser } from "./seed";
import { folderAncestors } from "./permissions";

// ---------- DB 보관 (개발 서버 재컴파일에도 유지) ----------
const g = globalThis as unknown as { __msdcDb?: Db } & Record<string, unknown>;
export function getDb(): Db {
  if (!g.__msdcDb) g.__msdcDb = createSeed();
  return g.__msdcDb;
}
export function resetDb() {
  g.__msdcDb = createSeed();
  // 업로드 중간 상태(조각, 실패 재현 기록, 올린 파일 본문)도 함께 비웁니다
  for (const k of ["__msdcBlobs", "__msdcChunks", "__msdcFailed"]) (g[k] as { clear(): void } | undefined)?.clear();
}

// ---------- 응답 ----------
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export const fail = (status: number, code: ErrorCode, message: string, details?: Record<string, unknown>): never => {
  throw new HttpError(status, code, message, details);
};
export const notFound = (): never => fail(404, "NOT_FOUND", "문서를 찾을 수 없습니다");
export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
export function errorResponse(e: HttpError) {
  const body: ApiErrorBody = { error: { code: e.code, message: e.message, details: e.details } };
  return json(body, e.status);
}

// ---------- 라우터 ----------
export interface Ctx {
  req: Request;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  db: Db;
  user: DbUser;
  sessionId: string | null;
  ip: string;
  body: () => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  scenario: string;
}
type Handler = (ctx: Ctx) => Promise<Response | unknown> | Response | unknown;
export interface RouteOpts {
  auth?: boolean; // 기본 true
  list?: boolean; // 목록 API: mock 시나리오(빈 목록/오류/지연) 적용 대상
  admin?: boolean;
  allowPasswordChange?: boolean; // 비밀번호 변경 전에도 호출 가능
}
interface Route {
  method: string;
  pattern: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
  opts: RouteOpts;
}
export const routes: Route[] = [];
export function route(method: string, pattern: string, handler: Handler, opts: RouteOpts = {}) {
  const keys: string[] = [];
  const re = new RegExp(
    "^" +
      pattern.replace(/\//g, "\\/").replace(/:(\w+)/g, (_, k) => {
        keys.push(k);
        return "([^/]+)";
      }) +
      "$",
  );
  routes.push({ method, pattern, re, keys, handler, opts });
}

export const SESSION_COOKIE = "msdc_session";
export const SCENARIO_COOKIE = "msdc_mock_scenario";

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function dispatch(req: Request, path: string): Promise<Response> {
  const db = getDb();
  const url = new URL(req.url);
  const method = req.method.toUpperCase();
  const matches = routes.filter((r) => r.re.test(path));
  const r = matches.find((x) => x.method === method);
  if (!r) return errorResponse(new HttpError(matches.length ? 405 : 404, "NOT_FOUND", "API를 찾을 수 없습니다"));
  const m = path.match(r.re)!;
  const params: Record<string, string> = {};
  r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
  const cookies = parseCookies(req);
  const scenario = cookies[SCENARIO_COOKIE] ?? "normal";
  const sessionId = cookies[SESSION_COOKIE] ?? null;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "10.10.1.15";

  let bodyCache: unknown;
  const ctx: Ctx = {
    req,
    url,
    params,
    query: url.searchParams,
    db,
    user: null as unknown as DbUser,
    sessionId,
    ip,
    scenario,
    body: async () => {
      if (bodyCache === undefined) {
        const t = await req.text();
        bodyCache = t ? JSON.parse(t) : {};
      }
      return bodyCache;
    },
  };

  try {
    // 기본 지연 (로딩 상태가 보이도록)
    await sleep(scenario === "slow" ? 2500 : 60);
    if (r.opts.auth !== false) {
      const s = sessionId ? db.sessions[sessionId] : undefined;
      if (!s) fail(401, "UNAUTHENTICATED", "로그인이 필요합니다");
      const timeoutMs = db.policy.sessionTimeoutMin * 60000;
      if (s!.expired || Date.now() - s!.lastActive > timeoutMs) {
        delete db.sessions[sessionId!];
        fail(401, "SESSION_EXPIRED", "세션이 만료되었습니다. 다시 로그인해 주세요");
      }
      const u = db.users.find((x) => x.id === s!.userId);
      if (!u || !u.active) {
        delete db.sessions[sessionId!];
        fail(401, "UNAUTHENTICATED", "로그인이 필요합니다");
      }
      if (u!.mustChangePassword && !r.opts.allowPasswordChange)
        fail(403, "PASSWORD_CHANGE_REQUIRED", "비밀번호를 변경해야 합니다");
      s!.lastActive = Date.now();
      ctx.user = u!;
      if (r.opts.admin && u!.role !== "ADMIN") fail(403, "FORBIDDEN", "관리자만 사용할 수 있습니다");
    }
    if (r.opts.list && method === "GET") {
      if (scenario === "error") fail(500, "INTERNAL", "일시적인 오류로 목록을 불러오지 못했습니다 (mock 오류 시나리오)");
    }
    const out = await r.handler(ctx);
    if (out instanceof Response) return out;
    if (r.opts.list && method === "GET" && scenario === "empty") return json(emptyLike(out));
    return json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e);
    console.error("[mock api]", e);
    return errorResponse(new HttpError(500, "INTERNAL", "서버 오류가 발생했습니다"));
  }
}

/** '빈 목록' 시나리오: 응답 안의 배열을 모두 비웁니다 */
function emptyLike(v: unknown): unknown {
  if (Array.isArray(v)) return [];
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (Array.isArray(val)) o[k] = [];
      else if (k === "total") o[k] = 0;
      else if (val && typeof val === "object" && !Array.isArray(val) && k !== "folder" && k !== "breadcrumb") o[k] = emptyLike(val);
      else o[k] = val;
    }
    return o;
  }
  return v;
}

export const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
export const nowIso = () => new Date().toISOString();
export function nextId(db: Db, prefix: string) {
  db.seq += 1;
  return `${prefix}-${Date.now().toString(36)}${db.seq}`;
}

// ---------- 조회 도우미 ----------
export const userById = (db: Db, id: string | null | undefined) => db.users.find((u) => u.id === id);
export const userName = (db: Db, id: string | null | undefined) => (id === "system" ? "시스템" : userById(db, id)?.name ?? "알 수 없음");
export const deptName = (db: Db, id: string | null | undefined) => db.depts.find((d) => d.id === id)?.name ?? "";
export const categoryName = (db: Db, id: string) => db.categories.find((c) => c.id === id)?.name ?? id;

export function folderPath(db: Db, folderId: string): string {
  const chain = folderAncestors(db, folderId).reverse();
  const first = db.folders.find((f) => f.id === chain[0]);
  const spaceLabel = first?.space === "MY" ? "내 문서" : first?.space === "DEPT" ? "부서 문서" : "전사 문서";
  const names = chain.map((id) => db.folders.find((f) => f.id === id)!).filter((f) => !(f.space === "MY" && f.parentId === null)).map((f) => f.name);
  return [spaceLabel, ...names].join(" / ");
}
export function docDeptId(db: Db, doc: DbDocument): string | null {
  const chain = folderAncestors(db, doc.folderId);
  for (const id of chain) {
    const f = db.folders.find((x) => x.id === id);
    if (f?.deptId) return f.deptId;
  }
  return userById(db, doc.ownerId)?.deptId ?? null;
}

export function toSummary(db: Db, d: DbDocument): DocumentSummary {
  const cur = d.versions[d.versions.length - 1];
  const folder = db.folders.find((f) => f.id === d.folderId);
  const pending = db.gradeChanges.find((g) => g.docId === d.id && g.status === "PENDING");
  return {
    id: d.id,
    name: d.name,
    ext: d.ext,
    folderId: d.folderId,
    path: folderPath(db, d.folderId),
    space: folder?.space ?? "DEPT",
    grade: d.grade,
    categoryId: d.categoryId,
    categoryName: categoryName(db, d.categoryId),
    ownerId: d.ownerId,
    ownerName: userName(db, d.ownerId),
    createdBy: d.createdBy,
    createdByName: userName(db, d.createdBy),
    createdAt: d.createdAt,
    updatedBy: d.updatedBy,
    updatedByName: userName(db, d.updatedBy),
    updatedAt: d.updatedAt,
    size: cur.size,
    version: cur.no,
    lock: d.lock ? { userId: d.lock.userId, userName: userName(db, d.lock.userId), since: d.lock.since } : null,
    legalHold: d.legalHold,
    retentionUntil: d.retentionUntil,
    pendingGradeChange: pending ? { id: pending.id, to: pending.toGrade } : null,
  };
}

export function toUser(db: Db, u: DbUser): User {
  return {
    id: u.id,
    empNo: u.empNo,
    loginId: u.loginId,
    name: u.name,
    deptId: u.deptId,
    deptName: deptName(db, u.deptId),
    role: u.role,
    title: u.title,
    email: u.email,
    phone: u.phone,
    active: u.active,
    exportEligible: u.exportEligible,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt,
  };
}

export function toShare(db: Db, s: DbShare): Share {
  const doc = s.docId ? db.documents.find((d) => d.id === s.docId) : null;
  const folder = s.folderId ? db.folders.find((f) => f.id === s.folderId) : null;
  return {
    id: s.id,
    docId: s.docId,
    folderId: s.folderId,
    targetKind: s.targetKind,
    targetId: s.targetId,
    targetName: s.targetKind === "USER" ? userName(db, s.targetId) : deptName(db, s.targetId),
    perm: s.perm,
    expiresAt: s.expiresAt,
    createdBy: s.createdBy,
    createdByName: userName(db, s.createdBy),
    createdAt: s.createdAt,
    expired: !!s.expiresAt && new Date(s.expiresAt).getTime() <= Date.now(),
    itemName: doc?.name ?? folder?.name ?? "",
    itemGrade: doc?.grade,
  };
}

export function refreshExportExpiry(e: DbExport) {
  if (e.status === "APPROVED" && e.downloadExpiresAt && new Date(e.downloadExpiresAt).getTime() <= Date.now()) {
    e.status = "EXPIRED";
    e.history.push({ at: nowIso(), by: "system", action: "만료 (다운로드 기간 경과)" });
  }
}

export function toExport(db: Db, e: DbExport): ExportRequest {
  refreshExportExpiry(e);
  const req = userById(db, e.requesterId);
  return {
    id: e.id,
    requesterId: e.requesterId,
    requesterName: req?.name ?? "",
    requesterDept: deptName(db, req?.deptId),
    documents: e.docs.map((d) => ({ docId: d.docId, name: d.name, ext: d.ext, grade: d.grade, version: d.version })),
    recipient: e.recipient,
    purpose: e.purpose,
    method: e.method,
    reason: e.reason,
    status: e.status,
    approverId: e.approverId,
    approverName: e.status === "PENDING_ADMIN" ? "관리자" : e.approverId ? userName(db, e.approverId) : null,
    createdAt: e.createdAt,
    history: e.history.map((h) => ({ at: h.at, byName: userName(db, h.by), action: h.action, comment: h.comment })),
    rejectReason: e.rejectReason,
    downloadExpiresAt: e.downloadExpiresAt,
    maxDownloads: e.maxDownloads,
    downloadCount: e.downloadCount,
    needsAdmin: e.needsAdmin,
  };
}

// ---------- 기록 ----------
export function audit(
  ctx: Pick<Ctx, "db" | "ip"> & { user?: DbUser | null },
  action: AuditAction,
  o: {
    targetType: AuditLog["targetType"];
    targetId?: string | null;
    targetName: string;
    grade?: Grade | null;
    result?: "SUCCESS" | "DENIED";
    detail?: string;
    exportId?: string | null;
    actor?: DbUser | null;
  },
) {
  const u = o.actor ?? ctx.user ?? null;
  ctx.db.audit.push({
    id: nextId(ctx.db, "al"),
    at: nowIso(),
    userId: u?.id ?? "",
    userName: u?.name ?? "(알 수 없음)",
    deptId: u?.deptId ?? "",
    deptName: deptName(ctx.db, u?.deptId),
    ip: ctx.ip,
    action,
    targetType: o.targetType,
    targetId: o.targetId ?? null,
    targetName: o.targetName,
    grade: o.grade ?? null,
    result: o.result ?? "SUCCESS",
    detail: o.detail ?? "",
    exportId: o.exportId ?? null,
  });
}

export function activity(db: Db, docId: string, userId: string, type: string, detail: string) {
  db.activities.push({ id: nextId(db, "ac"), docId, at: nowIso(), userId, type, detail });
}

/** 알림 생성: 사용자가 끈 종류는 만들지 않습니다. 본문에 대외비 이상 문서의 제목을 넣지 않습니다. */
export function notify(db: Db, userId: string, type: NotificationType, title: string, body: string, link: string) {
  const s = db.notificationSettings[userId]?.[type];
  if (s && !s.inApp) return;
  db.notifications.push({ id: nextId(db, "n"), userId, type, title, body, link, read: false, createdAt: nowIso() });
}
export function safeDocTitle(d: Pick<DbDocument, "name" | "grade">) {
  return d.grade === "CONFIDENTIAL" || d.grade === "SECRET" ? `${d.grade === "SECRET" ? "기밀" : "대외비"} 문서 1건` : `'${d.name}'`;
}
