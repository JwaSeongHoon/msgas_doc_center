/** 관리: 사용자·조직, 정책, 감사 로그, 자산 현황·정리 대상, 휴지통·폐기 */
import type {
  Action,
  AssetStats,
  AuditAction,
  AuditLog,
  BulkUserResult,
  DuplicateGroup,
  Grade,
  PermissionExplain,
  Policy,
  PolicyChange,
  RotItem,
  ReviewRequest,
  Role,
  TrashItem,
  UserInput,
} from "@/lib/api/types";
import { AUDIT_ACTION_LABEL, GRADE_LABEL, GRADES } from "@/lib/api/types";
import {
  activity,
  audit,
  type Ctx,
  deptName,
  docDeptId,
  fail,
  json,
  nextId,
  notify,
  nowIso,
  route,
  toSummary,
  toUser,
  userName,
} from "../core";
import { evaluate } from "../permissions";
import type { Db, DbDocument, DbUser } from "../seed";
import { myRootFolder, trashDoc } from "./documents";
import { blobs } from "./uploads";

const DAY = 86400000;
const ROLES: Role[] = ["EMPLOYEE", "MANAGER", "ADMIN"];
const ROLE_BY_LABEL: Record<string, Role> = { 직원: "EMPLOYEE", 부서장: "MANAGER", 관리자: "ADMIN", EMPLOYEE: "EMPLOYEE", MANAGER: "MANAGER", ADMIN: "ADMIN" };

// ================= 사용자·조직 =================
function validateUser(db: Db, input: Partial<UserInput>, selfId?: string) {
  const errors: { field: string; message: string }[] = [];
  const req: (keyof UserInput)[] = ["empNo", "loginId", "name", "deptId", "role", "email"];
  for (const f of req) if (!String(input[f] ?? "").trim()) errors.push({ field: f, message: "필수 항목입니다" });
  if (input.empNo && !/^\d{6}$/.test(input.empNo)) errors.push({ field: "empNo", message: "사번은 숫자 6자리입니다" });
  if (input.empNo && db.users.some((u) => u.empNo === input.empNo && u.id !== selfId)) errors.push({ field: "empNo", message: "이미 등록된 사번입니다" });
  if (input.loginId && db.users.some((u) => u.loginId === input.loginId && u.id !== selfId)) errors.push({ field: "loginId", message: "이미 사용 중인 아이디입니다" });
  if (input.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) errors.push({ field: "email", message: "이메일 형식이 올바르지 않습니다" });
  if (input.deptId && !db.depts.some((d) => d.id === input.deptId)) errors.push({ field: "deptId", message: "존재하지 않는 부서입니다" });
  if (input.role && !ROLES.includes(input.role)) errors.push({ field: "role", message: "역할이 올바르지 않습니다" });
  return errors;
}
const tempPassword = () => `Tmp!${Math.random().toString(36).slice(2, 8)}9`;

function createUser(ctx: Ctx, input: UserInput) {
  const pw = tempPassword();
  const u: DbUser = {
    id: nextId(ctx.db, "u"),
    empNo: input.empNo,
    loginId: input.loginId,
    name: input.name.trim(),
    deptId: input.deptId,
    role: input.role,
    title: input.title ?? "",
    email: input.email,
    phone: input.phone,
    active: true,
    exportEligible: !!input.exportEligible,
    mustChangePassword: true,
    password: pw,
    createdAt: nowIso(),
    failedLogins: 0,
    lockedUntil: null,
  };
  ctx.db.users.push(u);
  myRootFolder(ctx.db, u);
  ctx.db.notificationSettings[u.id] = Object.fromEntries(
    Object.entries(ctx.db.notificationSettings["u-admin"]).map(([k]) => [k, { inApp: true, email: k === "APPROVAL_REQUEST" }]),
  ) as Db["notificationSettings"][string];
  audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: u.id, targetName: u.name, detail: `사용자 등록 (${deptName(ctx.db, u.deptId)})` });
  return { u, pw };
}

route(
  "GET",
  "/admin/users",
  (ctx) => {
    const q = (ctx.query.get("q") ?? "").trim();
    const deptId = ctx.query.get("deptId");
    const status = ctx.query.get("status") ?? "all";
    const sub = (id: string): string[] => [id, ...ctx.db.depts.filter((d) => d.parentId === id).flatMap((d) => sub(d.id))];
    const depts = deptId ? sub(deptId) : null;
    return ctx.db.users
      .filter((u) => (!q || u.name.includes(q) || u.loginId.includes(q) || u.empNo.includes(q)) && (!depts || depts.includes(u.deptId)))
      .filter((u) => status === "all" || (status === "active" ? u.active : !u.active))
      .map((u) => toUser(ctx.db, u));
  },
  { admin: true, list: true },
);

route(
  "POST",
  "/admin/users",
  async (ctx) => {
    const input = (await ctx.body()) as UserInput;
    const errors = validateUser(ctx.db, input);
    if (errors.length) fail(400, "VALIDATION", "입력값을 확인해 주세요", { errors });
    const { u, pw } = createUser(ctx, input);
    return { user: toUser(ctx.db, u), tempPassword: pw };
  },
  { admin: true },
);

route(
  "PATCH",
  "/admin/users/:id",
  async (ctx) => {
    const u = ctx.db.users.find((x) => x.id === ctx.params.id);
    if (!u) fail(404, "NOT_FOUND", "사용자를 찾을 수 없습니다");
    const b = (await ctx.body()) as Partial<UserInput>;
    const merged = { ...toUser(ctx.db, u!), ...b } as UserInput;
    const errors = validateUser(ctx.db, merged, u!.id);
    if (errors.length) fail(400, "VALIDATION", "입력값을 확인해 주세요", { errors });
    const changes: string[] = [];
    for (const k of ["empNo", "loginId", "name", "deptId", "role", "title", "email", "phone", "exportEligible"] as const) {
      if (b[k] !== undefined && b[k] !== (u as unknown as Record<string, unknown>)[k]) {
        changes.push(k === "deptId" ? `부서 이동 ${deptName(ctx.db, u!.deptId)} → ${deptName(ctx.db, b.deptId)}` : k);
        (u as unknown as Record<string, unknown>)[k] = b[k];
      }
    }
    audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: u!.id, targetName: u!.name, detail: `사용자 수정: ${changes.join(", ") || "변경 없음"}` });
    return toUser(ctx.db, u!);
  },
  { admin: true },
);

route(
  "POST",
  "/admin/users/:id/deactivate",
  async (ctx) => {
    const u = ctx.db.users.find((x) => x.id === ctx.params.id && x.active);
    if (!u) fail(404, "NOT_FOUND", "사용자를 찾을 수 없습니다");
    const { handoverTo } = await ctx.body();
    const to = ctx.db.users.find((x) => x.id === handoverTo && x.active);
    if (!to) fail(400, "VALIDATION", "문서를 넘겨받을 사용자를 지정해 주세요", { field: "handoverTo" });
    if (to!.id === u!.id) fail(400, "VALIDATION", "본인에게 인계할 수 없습니다", { field: "handoverTo" });
    // 내 문서 공간을 인계 대상의 내 문서 아래 '인계_이름' 폴더로 옮깁니다 (문서는 삭제하지 않음)
    const srcRoot = myRootFolder(ctx.db, u!);
    const dstRoot = myRootFolder(ctx.db, to!);
    const handFolder = { id: nextId(ctx.db, "f"), name: `인계_${u!.name}`, parentId: dstRoot.id, space: "MY" as const, ownerId: to!.id, deptId: null, defaultGrade: null, defaultCategoryId: null, deletedAt: null };
    ctx.db.folders.push(handFolder);
    const subtree = [srcRoot.id];
    for (let i = 0; i < subtree.length; i++) for (const f of ctx.db.folders) if (f.parentId === subtree[i]) subtree.push(f.id);
    for (const f of ctx.db.folders) {
      if (subtree.includes(f.id) && f.id !== srcRoot.id) {
        f.ownerId = to!.id;
        if (f.parentId === srcRoot.id) f.parentId = handFolder.id;
      }
    }
    let moved = 0;
    for (const d of ctx.db.documents) {
      if (d.folderId === srcRoot.id) d.folderId = handFolder.id;
      if (d.ownerId === u!.id) {
        d.ownerId = to!.id;
        moved++;
      }
      if (d.lock?.userId === u!.id) d.lock = null;
    }
    u!.active = false;
    for (const [sid, s] of Object.entries(ctx.db.sessions)) if (s.userId === u!.id) delete ctx.db.sessions[sid];
    for (const dpt of ctx.db.depts) if (dpt.headId === u!.id) dpt.headId = null;
    audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: u!.id, targetName: u!.name, detail: `비활성화(퇴사), 문서 ${moved}건 → ${to!.name} 인계` });
    return { user: toUser(ctx.db, u!), transferred: moved };
  },
  { admin: true },
);

route(
  "POST",
  "/admin/users/:id/reset-password",
  (ctx) => {
    const u = ctx.db.users.find((x) => x.id === ctx.params.id);
    if (!u) fail(404, "NOT_FOUND", "사용자를 찾을 수 없습니다");
    const pw = tempPassword();
    u!.password = pw;
    u!.mustChangePassword = true;
    u!.failedLogins = 0;
    u!.lockedUntil = null;
    audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: u!.id, targetName: u!.name, detail: "비밀번호 초기화" });
    return { tempPassword: pw };
  },
  { admin: true },
);

function parseCsv(text: string): string[][] {
  return text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
}

route(
  "POST",
  "/admin/users/bulk",
  async (ctx): Promise<BulkUserResult> => {
    const { csv, commit } = await ctx.body();
    const rows = parseCsv(String(csv ?? ""));
    if (rows.length < 2) fail(400, "VALIDATION", "머리글과 1행 이상의 데이터가 필요합니다");
    const header = rows[0];
    const need = ["사번", "아이디", "이름", "부서", "역할", "직책", "이메일"];
    const missing = need.filter((h) => !header.includes(h));
    if (missing.length) fail(400, "VALIDATION", `머리글에 다음 열이 필요합니다: ${missing.join(", ")}`);
    const col = (r: string[], h: string) => r[header.indexOf(h)] ?? "";
    const errors: BulkUserResult["errors"] = [];
    const valid: UserInput[] = [];
    const seenEmp = new Set<string>();
    const seenLogin = new Set<string>();
    rows.slice(1).forEach((r, i) => {
      const rowNo = i + 2; // 머리글이 1행
      const dept = ctx.db.depts.find((d) => d.name === col(r, "부서"));
      const input: UserInput = {
        empNo: col(r, "사번"),
        loginId: col(r, "아이디"),
        name: col(r, "이름"),
        deptId: dept?.id ?? "",
        role: ROLE_BY_LABEL[col(r, "역할")] ?? ("" as Role),
        title: col(r, "직책"),
        email: col(r, "이메일"),
        exportEligible: false,
      };
      const errs = validateUser(ctx.db, input).map((e) => ({
        ...e,
        message: e.field === "deptId" && col(r, "부서") ? `존재하지 않는 부서입니다 (${col(r, "부서")})` : e.field === "role" && col(r, "역할") ? `역할이 올바르지 않습니다 (${col(r, "역할")})` : e.message,
      }));
      if (input.empNo && seenEmp.has(input.empNo)) errs.push({ field: "empNo", message: "파일 안에서 사번이 중복됩니다" });
      if (input.loginId && seenLogin.has(input.loginId)) errs.push({ field: "loginId", message: "파일 안에서 아이디가 중복됩니다" });
      seenEmp.add(input.empNo);
      seenLogin.add(input.loginId);
      const label: Record<string, string> = { empNo: "사번", loginId: "아이디", name: "이름", deptId: "부서", role: "역할", email: "이메일" };
      if (errs.length) for (const e of errs) errors.push({ row: rowNo, field: label[e.field] ?? e.field, message: e.message });
      else valid.push(input);
    });
    const result: BulkUserResult = { total: rows.length - 1, valid: valid.length, errors };
    if (commit) {
      for (const v of valid) createUser(ctx, v);
      result.created = valid.length;
      audit(ctx, "USER_ADMIN", { targetType: "USER", targetName: "일괄 등록", detail: `일괄 등록 ${valid.length}건 (오류 ${new Set(errors.map((e) => e.row)).size}행 제외)` });
    }
    return result;
  },
  { admin: true },
);

route(
  "GET",
  "/admin/depts",
  (ctx) =>
    ctx.db.depts.map((d) => ({
      id: d.id,
      name: d.name,
      parentId: d.parentId,
      headId: d.headId,
      headName: d.headId ? userName(ctx.db, d.headId) : null,
      delegate: d.delegate ? { ...d.delegate, userName: userName(ctx.db, d.delegate.userId) } : null,
      memberCount: ctx.db.users.filter((u) => u.deptId === d.id && u.active).length,
    })),
  { admin: true },
);
route(
  "POST",
  "/admin/depts",
  async (ctx) => {
    const { name, parentId } = await ctx.body();
    if (!String(name ?? "").trim()) fail(400, "VALIDATION", "부서 이름을 입력해 주세요", { field: "name" });
    if (!ctx.db.depts.some((d) => d.id === parentId)) fail(400, "VALIDATION", "상위 부서를 선택해 주세요", { field: "parentId" });
    const d = { id: nextId(ctx.db, "d"), name: String(name).trim(), parentId, headId: null, delegate: null };
    ctx.db.depts.push(d);
    ctx.db.folders.push({ id: `f-dept-${d.id}`, name: d.name, parentId: null, space: "DEPT", ownerId: null, deptId: d.id, defaultGrade: null, defaultCategoryId: null, deletedAt: null });
    const cats = Object.fromEntries(ctx.db.categories.map((c) => [c.id, { PUBLIC: "VIEW", INTERNAL: "VIEW", CONFIDENTIAL: "NONE" }])) as Policy["matrix"][string];
    ctx.db.policy.matrix[`dept:${d.id}`] = cats;
    ctx.db.policy.matrixRows.splice(ctx.db.policy.matrixRows.length - 2, 0, { key: `dept:${d.id}`, label: d.name });
    audit(ctx, "USER_ADMIN", { targetType: "USER", targetName: d.name, detail: "부서 추가" });
    return d;
  },
  { admin: true },
);
route(
  "PATCH",
  "/admin/depts/:id",
  async (ctx) => {
    const d = ctx.db.depts.find((x) => x.id === ctx.params.id);
    if (!d) fail(404, "NOT_FOUND", "부서를 찾을 수 없습니다");
    const b = await ctx.body();
    if (b.name !== undefined) d!.name = String(b.name).trim() || d!.name;
    if (b.headId !== undefined) {
      const h = b.headId ? ctx.db.users.find((u) => u.id === b.headId && u.active) : null;
      if (b.headId && !h) fail(400, "VALIDATION", "부서장을 찾을 수 없습니다", { field: "headId" });
      const before = d!.headId;
      d!.headId = h?.id ?? null;
      d!.delegate = null;
      if (h && h.role === "EMPLOYEE") h.role = "MANAGER";
      audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: h?.id, targetName: d!.name, detail: `부서장 변경 ${userName(ctx.db, before)} → ${h?.name ?? "없음"}` });
    }
    return { ...d!, headName: d!.headId ? userName(ctx.db, d!.headId) : null };
  },
  { admin: true },
);
route(
  "DELETE",
  "/admin/depts/:id",
  (ctx) => {
    const d = ctx.db.depts.find((x) => x.id === ctx.params.id);
    if (!d) fail(404, "NOT_FOUND", "부서를 찾을 수 없습니다");
    if (ctx.db.depts.some((x) => x.parentId === d!.id)) fail(409, "CONFLICT", "하위 부서가 있는 부서는 삭제할 수 없습니다");
    if (ctx.db.users.some((u) => u.deptId === d!.id)) fail(409, "CONFLICT", "소속 사용자가 있는 부서는 삭제할 수 없습니다");
    ctx.db.depts = ctx.db.depts.filter((x) => x.id !== d!.id);
    audit(ctx, "USER_ADMIN", { targetType: "USER", targetName: d!.name, detail: "부서 삭제" });
    return { ok: true };
  },
  { admin: true },
);

// ================= 정책 =================
const DL: Record<string, string> = { ALL_VIEWERS: "열람자 전체", EDITORS: "편집 권한자만", OWNER_ONLY: "소유자만" };
const SH: Record<string, string> = { ALL: "가능", PERMITTED_ONLY: "권한자 간에만", NONE: "불가" };
const EX: Record<string, string> = { APPROVAL: "승인 후 가능", ELIGIBLE_APPROVAL: "자격자만, 승인 후", ELIGIBLE_ADMIN_APPROVAL: "자격자만, 관리자 승인 추가" };
const LV: Record<string, string> = { NONE: "없음", VIEW: "열람", EDIT: "편집" };

function diffPolicy(db: Db, a: Policy, b: Policy): PolicyChange[] {
  const out: PolicyChange[] = [];
  for (const g of GRADES) {
    for (const k of ["download", "share", "export"] as const) {
      const map = k === "download" ? DL : k === "share" ? SH : EX;
      if (a.gradePolicies[g][k] !== b.gradePolicies[g][k])
        out.push({ path: `gradePolicies.${g}.${k}`, label: `${GRADE_LABEL[g]} · ${k === "download" ? "다운로드" : k === "share" ? "공유" : "반출"}`, from: map[a.gradePolicies[g][k]], to: map[b.gradePolicies[g][k]] });
    }
  }
  for (const row of a.matrixRows) {
    for (const c of db.categories) {
      for (const g of ["PUBLIC", "INTERNAL", "CONFIDENTIAL"] as Grade[]) {
        const x = a.matrix[row.key]?.[c.id]?.[g] ?? "NONE";
        const y = b.matrix[row.key]?.[c.id]?.[g] ?? "NONE";
        if (x !== y) out.push({ path: `matrix.${row.key}.${c.id}.${g}`, label: `권한 매트릭스: ${row.label} × ${c.name} · ${GRADE_LABEL[g]}`, from: LV[x], to: LV[y] });
      }
    }
  }
  const scal: [keyof Policy, string][] = [
    ["maxFileSizeMB", "최대 파일 크기(MB)"],
    ["trashRetentionDays", "휴지통 보관 기간(일)"],
    ["exportDownloadDays", "반출 다운로드 기간(일)"],
    ["exportMaxDownloads", "반출 다운로드 횟수"],
    ["sessionTimeoutMin", "세션 만료(분)"],
    ["staleDays", "오래된 문서 기준(일)"],
    ["storageWarnPercent", "스토리지 경고 기준(%)"],
  ];
  for (const [k, label] of scal) if (a[k] !== b[k]) out.push({ path: k, label, from: String(a[k]), to: String(b[k]) });
  const ae = [...a.allowedExtensions].sort().join(", ");
  const be = [...b.allowedExtensions].sort().join(", ");
  if (ae !== be) {
    const removed = a.allowedExtensions.filter((x) => !b.allowedExtensions.includes(x));
    const added = b.allowedExtensions.filter((x) => !a.allowedExtensions.includes(x));
    out.push({ path: "allowedExtensions", label: "허용 확장자", from: removed.length ? `제거: ${removed.join(", ")}` : "-", to: added.length ? `추가: ${added.join(", ")}` : "-" });
  }
  for (const c of db.categories) {
    const x = a.retentionYearsByCategory[c.id];
    const y = b.retentionYearsByCategory[c.id];
    if (x !== y) out.push({ path: `retention.${c.id}`, label: `보존 기한: ${c.name}`, from: `${x}년`, to: `${y}년` });
  }
  return out;
}

route("GET", "/admin/policy", (ctx) => ctx.db.policy, { admin: true });
route(
  "POST",
  "/admin/policy/diff",
  async (ctx) => {
    const { policy } = await ctx.body();
    return diffPolicy(ctx.db, ctx.db.policy, policy);
  },
  { admin: true },
);
route(
  "PUT",
  "/admin/policy",
  async (ctx) => {
    const { policy, reason } = (await ctx.body()) as { policy: Policy; reason: string };
    if (!String(reason ?? "").trim()) fail(400, "VALIDATION", "변경 사유를 입력해 주세요", { field: "reason" });
    const changes = diffPolicy(ctx.db, ctx.db.policy, policy);
    if (!changes.length) fail(400, "VALIDATION", "바뀐 내용이 없습니다");
    if (!(policy.maxFileSizeMB > 0)) fail(400, "VALIDATION", "최대 파일 크기는 0보다 커야 합니다");
    ctx.db.policy = { ...policy, matrixRows: ctx.db.policy.matrixRows };
    audit(ctx, "POLICY_CHANGE", { targetType: "POLICY", targetName: "보안 정책", detail: `${changes.length}건 변경 / 사유: ${reason} / ${changes.slice(0, 5).map((c) => `${c.label}: ${c.from}→${c.to}`).join("; ")}` });
    return { policy: ctx.db.policy, changes };
  },
  { admin: true },
);

route(
  "GET",
  "/admin/categories",
  (ctx) => ctx.db.categories.map((c) => ({ ...c, docCount: ctx.db.documents.filter((d) => d.categoryId === c.id).length })),
  { admin: true },
);
route(
  "POST",
  "/admin/categories",
  async (ctx) => {
    const { name } = await ctx.body();
    const n = String(name ?? "").trim();
    if (!n) fail(400, "VALIDATION", "분류 이름을 입력해 주세요", { field: "name" });
    if (ctx.db.categories.some((c) => c.name === n)) fail(409, "CONFLICT", "같은 이름의 분류가 있습니다", { field: "name" });
    const c = { id: nextId(ctx.db, "c"), name: n, active: true };
    ctx.db.categories.push(c);
    for (const row of ctx.db.policy.matrixRows) if (row.key.startsWith("dept:")) ctx.db.policy.matrix[row.key][c.id] = { PUBLIC: "VIEW", INTERNAL: "VIEW", CONFIDENTIAL: "NONE" };
    ctx.db.policy.retentionYearsByCategory[c.id] = 5;
    audit(ctx, "POLICY_CHANGE", { targetType: "POLICY", targetName: "업무 분류", detail: `분류 추가: ${n}` });
    return c;
  },
  { admin: true },
);
route(
  "PATCH",
  "/admin/categories/:id",
  async (ctx) => {
    const c = ctx.db.categories.find((x) => x.id === ctx.params.id);
    if (!c) fail(404, "NOT_FOUND", "분류를 찾을 수 없습니다");
    const b = await ctx.body();
    const before = { ...c! };
    if (b.name !== undefined) {
      const n = String(b.name).trim();
      if (!n) fail(400, "VALIDATION", "분류 이름을 입력해 주세요", { field: "name" });
      c!.name = n;
    }
    if (b.active !== undefined) c!.active = !!b.active;
    audit(ctx, "POLICY_CHANGE", { targetType: "POLICY", targetName: "업무 분류", detail: `분류 변경: ${before.name}${b.name ? ` → ${c!.name}` : ""}${b.active !== undefined ? ` (${c!.active ? "사용" : "사용 중지"})` : ""}` });
    return c;
  },
  { admin: true },
);
route(
  "DELETE",
  "/admin/categories/:id",
  (ctx) => {
    const c = ctx.db.categories.find((x) => x.id === ctx.params.id);
    if (!c) fail(404, "NOT_FOUND", "분류를 찾을 수 없습니다");
    const n = ctx.db.documents.filter((d) => d.categoryId === c!.id).length;
    if (n > 0) fail(409, "CONFLICT", `문서 ${n}건이 이 분류를 쓰고 있어 삭제할 수 없습니다. '사용 중지'만 가능합니다`);
    ctx.db.categories = ctx.db.categories.filter((x) => x.id !== c!.id);
    audit(ctx, "POLICY_CHANGE", { targetType: "POLICY", targetName: "업무 분류", detail: `분류 삭제: ${c!.name}` });
    return { ok: true };
  },
  { admin: true },
);

route(
  "GET",
  "/admin/explain",
  (ctx): PermissionExplain => {
    const u = ctx.db.users.find((x) => x.id === ctx.query.get("userId"));
    const d = ctx.db.documents.find((x) => x.id === ctx.query.get("docId"));
    if (!u) fail(404, "NOT_FOUND", "사용자를 찾을 수 없습니다");
    if (!d) fail(404, "NOT_FOUND", "문서를 찾을 수 없습니다");
    const dec = evaluate(ctx.db, u!, d!);
    const s = toSummary(ctx.db, d!);
    const reasons = [...dec.reasons];
    for (const a of ["DOWNLOAD", "SHARE", "EXPORT", "DELETE"] as Action[]) if (dec.denyReasons[a] && dec.allowed.VIEW) reasons.push(`${a}: ${dec.denyReasons[a]}`);
    return {
      allowed: dec.allowed,
      reasons,
      user: { id: u!.id, name: u!.name, deptId: u!.deptId, deptName: deptName(ctx.db, u!.deptId), role: u!.role },
      document: { id: d!.id, name: d!.name, grade: d!.grade, categoryName: s.categoryName, path: s.path },
    };
  },
  { admin: true },
);
route(
  "GET",
  "/admin/documents/lookup",
  (ctx) => {
    const q = (ctx.query.get("q") ?? "").trim();
    return ctx.db.documents
      .filter((d) => !d.deletedAt && (!q || d.name.includes(q) || d.id === q))
      .slice(0, 20)
      .map((d) => ({ id: d.id, name: d.name, grade: d.grade, path: toSummary(ctx.db, d).path }));
  },
  { admin: true },
);

// ================= 감사 로그 =================
function filterAudit(ctx: Ctx): AuditLog[] {
  const q = ctx.query;
  const from = q.get("from");
  const to = q.get("to");
  const userId = q.get("userId");
  const deptId = q.get("deptId");
  const actions = q.getAll("action");
  const docId = q.get("docId");
  const grade = q.get("grade");
  const result = q.get("result");
  const exportId = q.get("exportId");
  const list = ctx.db.audit.filter(
    (a) =>
      (!from || a.at >= from) &&
      (!to || a.at <= to + "T23:59:59.999Z") &&
      (!userId || a.userId === userId) &&
      (!deptId || a.deptId === deptId) &&
      (!actions.length || actions.includes(a.action)) &&
      (!docId || a.targetId === docId) &&
      (!grade || a.grade === grade) &&
      (!result || a.result === result) &&
      (!exportId || a.exportId === exportId),
  );
  return list.reverse();
}
route(
  "GET",
  "/admin/audit",
  (ctx) => {
    const page = Math.max(1, Number(ctx.query.get("page") ?? 1));
    const pageSize = Math.min(200, Number(ctx.query.get("pageSize") ?? 50));
    const all = filterAudit(ctx);
    return { items: all.slice((page - 1) * pageSize, page * pageSize), total: all.length, page, pageSize };
  },
  { admin: true, list: true },
);
route(
  "GET",
  "/admin/audit/export",
  (ctx) => {
    const all = filterAudit(ctx);
    const esc = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["일시", "사용자", "부서", "접속 주소", "행위", "대상", "등급", "결과", "내용"].join(","),
      ...all.map((a) => [a.at, a.userName, a.deptName, a.ip, AUDIT_ACTION_LABEL[a.action], a.targetName, a.grade ? GRADE_LABEL[a.grade] : "", a.result === "SUCCESS" ? "성공" : "거부", a.detail].map(esc).join(",")),
    ];
    const cond = [...ctx.query.entries()].map(([k, v]) => `${k}=${v}`).join("&") || "전체";
    audit(ctx, "AUDIT_EXPORT", { targetType: "AUDIT", targetName: "감사 로그 내보내기", detail: `${all.length}건 / 조건: ${cond}` });
    return new Response("﻿" + lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`감사로그_${new Date().toISOString().slice(0, 10)}.csv`)}`,
        "Cache-Control": "no-store",
      },
    });
  },
  { admin: true },
);

// ================= 자산 현황·정리 대상 =================
const live = (db: Db) => db.documents.filter((d) => !d.deletedAt);
const curVer = (d: DbDocument) => d.versions[d.versions.length - 1];

route(
  "GET",
  "/admin/assets/stats",
  (ctx): AssetStats => {
    const db = ctx.db;
    const docs = live(db);
    const totalBytes = docs.reduce((s, d) => s + curVer(d).size, 0);
    const used = db.documents.reduce((s, d) => s + d.versions.reduce((x, v) => x + v.size, 0), 0) + [...blobs.values()].reduce((s, b) => s + b.length, 0) * 0;
    const byGrade = GRADES.map((g) => ({ key: g, label: GRADE_LABEL[g], count: docs.filter((d) => d.grade === g).length }));
    const byCategory = db.categories.map((c) => ({ key: c.id, label: c.name, count: docs.filter((d) => d.categoryId === c.id).length }));
    const deptCounts = new Map<string, number>();
    for (const d of docs) {
      const k = docDeptId(db, d) ?? "none";
      deptCounts.set(k, (deptCounts.get(k) ?? 0) + 1);
    }
    const byDept = [...deptCounts.entries()].map(([k, n]) => ({ key: k, label: k === "none" ? "전사 공용(부서 없음)" : deptName(db, k) || k, count: n })).sort((a, b) => b.count - a.count);
    const months: { month: string; count: number }[] = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
      months.push({ month: key, count: docs.filter((d) => d.createdAt.slice(0, 7) === key).length });
    }
    const participation = db.depts
      .filter((d) => d.id !== "d-root")
      .map((d) => {
        const members = db.users.filter((u) => u.deptId === d.id && u.active);
        const uploaders = members.filter((u) => docs.some((x) => x.createdBy === u.id)).length;
        return { deptId: d.id, deptName: d.name, uploaders, members: members.length, percent: members.length ? Math.round((uploaders / members.length) * 100) : 0 };
      })
      .filter((p) => p.members > 0);
    const percent = Math.round((used / db.storageCapacityBytes) * 1000) / 10;
    return {
      totalDocs: docs.length,
      totalBytes,
      byGrade,
      byCategory,
      byDept,
      monthly: months,
      storage: { usedBytes: used, capacityBytes: db.storageCapacityBytes, percent, warnPercent: db.policy.storageWarnPercent },
      ungradedPercent: 0,
      participation,
    };
  },
  { admin: true },
);

route(
  "GET",
  "/admin/assets/duplicates",
  (ctx): DuplicateGroup[] => {
    const groups = new Map<string, DbDocument[]>();
    for (const d of live(ctx.db)) {
      if (d.reviewKeepUntil && new Date(d.reviewKeepUntil).getTime() > Date.now()) continue;
      const h = curVer(d).contentHash;
      groups.set(h, [...(groups.get(h) ?? []), d]);
    }
    return [...groups.entries()]
      .filter(([, l]) => l.length > 1)
      .map(([hash, l]) => ({
        hash,
        count: l.length,
        size: curVer(l[0]).size,
        documents: l.map((d) => ({ docId: d.id, name: d.name, path: toSummary(ctx.db, d).path, ownerName: userName(ctx.db, d.ownerId), updatedAt: d.updatedAt })),
      }));
  },
  { admin: true, list: true },
);

function rotItems(db: Db, reason: string): RotItem[] {
  const now = Date.now();
  const kept = (d: DbDocument) => !!d.reviewKeepUntil && new Date(d.reviewKeepUntil).getTime() > now;
  const requested = new Set(db.reviews.filter((r) => r.status === "PENDING").map((r) => r.docId));
  let docs: DbDocument[] = [];
  if (reason === "STALE") docs = live(db).filter((d) => !kept(d) && (!d.lastViewedAt || now - new Date(d.lastViewedAt).getTime() > db.policy.staleDays * DAY));
  else if (reason === "EXPIRED") docs = live(db).filter((d) => !kept(d) && d.retentionUntil && new Date(d.retentionUntil).getTime() < now && !d.legalHold);
  else if (reason === "DUPLICATE") {
    const counts = new Map<string, number>();
    for (const d of live(db)) counts.set(curVer(d).contentHash, (counts.get(curVer(d).contentHash) ?? 0) + 1);
    docs = live(db).filter((d) => !kept(d) && (counts.get(curVer(d).contentHash) ?? 0) > 1);
  }
  return docs.map((d) => ({
    docId: d.id,
    name: d.name,
    path: toSummary(db, d).path,
    ownerId: d.ownerId,
    ownerName: userName(db, d.ownerId),
    reason: reason as RotItem["reason"],
    lastViewedAt: d.lastViewedAt,
    retentionUntil: d.retentionUntil,
    size: curVer(d).size,
    reviewStatus: requested.has(d.id) ? "REQUESTED" : "NONE",
  }));
}
route("GET", "/admin/assets/rot", (ctx) => rotItems(ctx.db, ctx.query.get("reason") ?? "STALE"), { admin: true, list: true });

route(
  "POST",
  "/admin/assets/review-requests",
  async (ctx) => {
    const { docIds, reason } = await ctx.body();
    if (!docIds?.length) fail(400, "VALIDATION", "문서를 선택해 주세요");
    const created: string[] = [];
    const byOwner = new Map<string, number>();
    for (const id of docIds as string[]) {
      const d = ctx.db.documents.find((x) => x.id === id && !x.deletedAt);
      if (!d) continue;
      if (ctx.db.reviews.some((r) => r.docId === id && r.status === "PENDING")) continue;
      const r = { id: nextId(ctx.db, "rv"), docId: id, ownerId: d.ownerId, reason, status: "PENDING" as const, createdAt: nowIso() };
      ctx.db.reviews.push(r);
      created.push(r.id);
      byOwner.set(d.ownerId, (byOwner.get(d.ownerId) ?? 0) + 1);
    }
    const label = reason === "DUPLICATE" ? "중복 문서" : reason === "EXPIRED" ? "보존 기한 경과" : "오래된 문서";
    for (const [owner, n] of byOwner) notify(ctx.db, owner, "REVIEW_REQUEST", "정리 대상 문서 검토 요청", `${label} ${n}건을 유지할지 삭제할지 선택해 주세요`, "/reviews");
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetName: "정리 대상 검토 요청", detail: `${label} ${created.length}건 / 소유자 ${byOwner.size}명` });
    return { created: created.length };
  },
  { admin: true },
);

route(
  "GET",
  "/reviews",
  (ctx): ReviewRequest[] =>
    ctx.db.reviews
      .filter((r) => r.ownerId === ctx.user.id && r.status === "PENDING")
      .map((r) => {
        const d = ctx.db.documents.find((x) => x.id === r.docId);
        return { id: r.id, docId: r.docId, docName: d?.name ?? "", path: d ? toSummary(ctx.db, d).path : "", reason: r.reason, status: r.status, createdAt: r.createdAt };
      }),
  { list: true },
);
route("POST", "/reviews/:id", async (ctx) => {
  const r = ctx.db.reviews.find((x) => x.id === ctx.params.id && x.ownerId === ctx.user.id && x.status === "PENDING");
  if (!r) fail(404, "NOT_FOUND", "검토 요청을 찾을 수 없습니다");
  const { decision } = await ctx.body();
  const d = ctx.db.documents.find((x) => x.id === r!.docId);
  if (decision === "KEEP") {
    r!.status = "KEEP";
    if (d) d.reviewKeepUntil = new Date(Date.now() + 365 * DAY).toISOString();
  } else if (decision === "DELETE") {
    if (d && d.legalHold) fail(409, "LEGAL_HOLD", "법정 보존 대상 문서는 삭제할 수 없습니다");
    r!.status = "DELETE";
    if (d && !d.deletedAt) trashDoc(ctx, d);
  } else fail(400, "VALIDATION", "유지 또는 삭제를 선택해 주세요");
  audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: d?.id, targetName: d?.name ?? "", grade: d?.grade, detail: `정리 대상 검토 응답: ${decision === "KEEP" ? "유지" : "삭제"}` });
  return { ok: true };
});

// ================= 휴지통 =================
function toTrash(db: Db, d: DbDocument): TrashItem {
  const s = toSummary(db, d);
  return { ...s, deletedAt: d.deletedAt!, deletedByName: userName(db, d.deletedBy), purgeAt: new Date(new Date(d.deletedAt!).getTime() + db.policy.trashRetentionDays * DAY).toISOString(), originalPath: s.path };
}
route(
  "GET",
  "/trash",
  (ctx) => {
    const all = ctx.query.get("all") === "1" && ctx.user.role === "ADMIN";
    return ctx.db.documents
      .filter((d) => d.deletedAt && (all || d.deletedBy === ctx.user.id))
      .sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!))
      .map((d) => toTrash(ctx.db, d));
  },
  { list: true },
);
function getTrashed(ctx: Ctx) {
  const d = ctx.db.documents.find((x) => x.id === ctx.params.id && x.deletedAt);
  if (!d || (d.deletedBy !== ctx.user.id && ctx.user.role !== "ADMIN")) fail(404, "NOT_FOUND", "휴지통에서 문서를 찾을 수 없습니다");
  return d!;
}
route("POST", "/trash/:id/restore", (ctx) => {
  const d = getTrashed(ctx);
  // 원래 폴더가 지워졌다면 폴더도 되살립니다
  let cur: string | null = d.folderId;
  while (cur) {
    const f = ctx.db.folders.find((x) => x.id === cur);
    if (!f) break;
    f.deletedAt = null;
    cur = f.parentId;
  }
  d.deletedAt = null;
  d.deletedBy = null;
  activity(ctx.db, d.id, ctx.user.id, "RESTORE", "휴지통에서 복원");
  audit(ctx, "RESTORE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, detail: "휴지통에서 복원" });
  return toSummary(ctx.db, d);
});
function dispose(ctx: Ctx, d: DbDocument, reason: string) {
  ctx.db.documents = ctx.db.documents.filter((x) => x.id !== d.id);
  for (const v of d.versions) if (!ctx.db.documents.some((x) => x.versions.some((y) => y.contentHash === v.contentHash))) blobs.delete(v.contentHash);
  ctx.db.reviews = ctx.db.reviews.filter((r) => r.docId !== d.id);
  audit(ctx, "DISPOSE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, detail: `폐기 (분류 ${ctx.db.categories.find((c) => c.id === d.categoryId)?.name}, 보존 기한 ${d.retentionUntil?.slice(0, 10) ?? "-"}) / 사유: ${reason}` });
}
route("DELETE", "/trash/:id", (ctx) => {
  const d = getTrashed(ctx);
  if (d.legalHold) fail(409, "LEGAL_HOLD", "법정 보존 대상 문서는 완전 삭제할 수 없습니다");
  if (d.retentionUntil && new Date(d.retentionUntil).getTime() > Date.now())
    fail(409, "RETENTION", `보존 기한(${d.retentionUntil.slice(0, 10)})이 남아 있어 완전 삭제할 수 없습니다`, { retentionUntil: d.retentionUntil });
  dispose(ctx, d, "휴지통에서 완전 삭제");
  return { ok: true };
});

// ================= 보존·폐기 =================
route(
  "GET",
  "/admin/disposal",
  (ctx) =>
    ctx.db.documents
      .filter((d) => d.retentionUntil && new Date(d.retentionUntil).getTime() < Date.now() && !d.legalHold)
      .sort((a, b) => (a.retentionUntil ?? "").localeCompare(b.retentionUntil ?? ""))
      .map((d) => ({ ...toSummary(ctx.db, d), retentionUntil: d.retentionUntil!, inTrash: !!d.deletedAt })),
  { admin: true, list: true },
);
route(
  "POST",
  "/admin/disposal",
  async (ctx) => {
    const { docIds, reason } = await ctx.body();
    if (!docIds?.length) fail(400, "VALIDATION", "폐기할 문서를 선택해 주세요");
    if (!String(reason ?? "").trim()) fail(400, "VALIDATION", "폐기 사유를 입력해 주세요", { field: "reason" });
    const docs = (docIds as string[]).map((id) => ctx.db.documents.find((d) => d.id === id));
    for (const d of docs) {
      if (!d) fail(404, "NOT_FOUND", "문서를 찾을 수 없습니다");
      if (d!.legalHold) fail(409, "LEGAL_HOLD", `법정 보존 대상입니다: ${d!.name}`);
      if (!d!.retentionUntil || new Date(d!.retentionUntil).getTime() > Date.now()) fail(409, "RETENTION", `보존 기한이 남아 있습니다: ${d!.name}`);
    }
    for (const d of docs) dispose(ctx, d!, reason);
    return { disposed: docs.length };
  },
  { admin: true },
);

export const _a: AuditAction[] = [];
export const _j = json;
