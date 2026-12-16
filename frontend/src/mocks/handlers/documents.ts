import type {
  Action,
  Activity,
  DocumentDetail,
  Folder,
  FolderContents,
  Grade,
  GradeChange,
  PreviewResponse,
  Space,
  Version,
} from "@/lib/api/types";
import { GRADE_LABEL, GRADE_RANK } from "@/lib/api/types";
import {
  activity,
  audit,
  categoryName,
  type Ctx,
  deptName,
  docDeptId,
  fail,
  notFound,
  notify,
  nextId,
  nowIso,
  route,
  safeDocTitle,
  toSummary,
  userName,
} from "../core";
import { canSeeFolder, canWriteFolder, evaluate, folderAncestors } from "../permissions";
import type { Db, DbDocument, DbFolder, DbUser } from "../seed";
import { simpleHash } from "../seed";
import { renderPreviewPage, previewPageCount, isPreviewable } from "../preview";
import { blobs } from "./uploads";

// ---------- 공통 ----------
export function visibleDocs(db: Db, user: DbUser, filter?: (d: DbDocument) => boolean) {
  return db.documents.filter((d) => !d.deletedAt && (!filter || filter(d)) && evaluate(db, user, d).allowed.VIEW);
}

/** 문서를 가져오되 권한이 없으면 '없음'으로 응답하고 거부 시도를 기록합니다 */
export function requireDoc(ctx: Ctx, id: string, action: Action = "VIEW", opts: { includeDeleted?: boolean } = {}) {
  const d = ctx.db.documents.find((x) => x.id === id);
  if (!d || (d.deletedAt && !opts.includeDeleted)) notFound();
  const dec = evaluate(ctx.db, ctx.user, d!);
  const canSee = opts.includeDeleted && d!.deletedAt ? dec.level !== "NONE" : dec.allowed.VIEW;
  if (!canSee) {
    audit(ctx, action === "DOWNLOAD" ? "DOWNLOAD" : "VIEW", {
      targetType: "DOCUMENT",
      targetId: d!.id,
      targetName: "(권한 없는 문서)",
      grade: d!.grade,
      result: "DENIED",
      detail: `권한 없는 문서 접근 시도 (${action})`,
    });
    notFound();
  }
  if (action !== "VIEW" && action !== "LIST" && !dec.allowed[action]) {
    audit(ctx, action === "DOWNLOAD" ? "DOWNLOAD" : "UPDATE", {
      targetType: "DOCUMENT",
      targetId: d!.id,
      targetName: d!.name,
      grade: d!.grade,
      result: "DENIED",
      detail: dec.denyReasons[action] ?? `${action} 권한 없음`,
    });
    fail(403, "FORBIDDEN", dec.denyReasons[action] ?? "이 작업을 할 권한이 없습니다");
  }
  return { doc: d!, dec };
}

function toFolder(db: Db, f: DbFolder): Folder {
  return {
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    space: f.space,
    ownerId: f.ownerId,
    deptId: f.deptId,
    defaultGrade: f.defaultGrade,
    defaultCategoryId: f.defaultCategoryId,
    hasChildren: db.folders.some((c) => c.parentId === f.id && !c.deletedAt),
  };
}

function subtreeIds(db: Db, folderId: string): string[] {
  const out = [folderId];
  for (let i = 0; i < out.length; i++) for (const c of db.folders) if (c.parentId === out[i] && !c.deletedAt) out.push(c.id);
  return out;
}

/** 폴더 노출 여부: 내 부서·관리자는 항상, 그 외에는 안에 열람 가능한 문서가 있을 때만 */
function makeFolderVisibility(db: Db, user: DbUser) {
  const visibleFolderOfDocs = new Set<string>();
  let computed = false;
  return (f: DbFolder) => {
    if (f.deletedAt) return false;
    if (f.space === "MY") return canSeeFolder(db, user, f.id);
    if (f.space === "COMPANY") return true;
    if (user.role === "ADMIN" || f.deptId === user.deptId) return true;
    if (!computed) {
      for (const d of visibleDocs(db, user)) for (const a of folderAncestors(db, d.folderId)) visibleFolderOfDocs.add(a);
      computed = true;
    }
    return visibleFolderOfDocs.has(f.id);
  };
}

export function myRootFolder(db: Db, user: DbUser) {
  let f = db.folders.find((x) => x.space === "MY" && x.ownerId === user.id && x.parentId === null);
  if (!f) {
    f = { id: `f-my-${user.id}`, name: "내 문서", parentId: null, space: "MY", ownerId: user.id, deptId: null, defaultGrade: null, defaultCategoryId: null, deletedAt: null };
    db.folders.push(f);
  }
  return f;
}

function sortDocs<T extends { name: string; updatedAt: string; size: number }>(list: T[], sort: string, order: string) {
  const dir = order === "asc" ? 1 : -1;
  const cmp: Record<string, (a: T, b: T) => number> = {
    name: (a, b) => a.name.localeCompare(b.name, "ko"),
    updatedAt: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
    size: (a, b) => a.size - b.size,
  };
  return [...list].sort((a, b) => (cmp[sort] ?? cmp.updatedAt)(a, b) * dir);
}

// ---------- 분류·디렉터리 ----------
route("GET", "/categories", (ctx) => ctx.db.categories.map((c) => ({ ...c })));
route("GET", "/directory/users", (ctx) => {
  const q = (ctx.query.get("q") ?? "").trim();
  return ctx.db.users
    .filter((u) => u.active && (!q || u.name.includes(q) || u.loginId.includes(q) || deptName(ctx.db, u.deptId).includes(q)))
    .slice(0, 30)
    .map((u) => ({ id: u.id, name: u.name, deptId: u.deptId, deptName: deptName(ctx.db, u.deptId), title: u.title }));
});
route("GET", "/directory/depts", (ctx) =>
  ctx.db.depts.map((d) => ({ id: d.id, name: d.name, parentId: d.parentId, headId: d.headId, headName: d.headId ? userName(ctx.db, d.headId) : null })),
);

// ---------- 폴더 ----------
route("GET", "/folders/tree", (ctx) => {
  const space = (ctx.query.get("space") ?? "DEPT") as Space;
  const vis = makeFolderVisibility(ctx.db, ctx.user);
  let list = ctx.db.folders.filter((f) => f.space === space && vis(f));
  if (space === "MY") {
    const root = myRootFolder(ctx.db, ctx.user);
    const ids = new Set(subtreeIds(ctx.db, root.id));
    list = list.filter((f) => ids.has(f.id));
  }
  return list.map((f) => toFolder(ctx.db, f));
});

route(
  "GET",
  "/folders/contents",
  (ctx): FolderContents => {
    const db = ctx.db;
    const space = (ctx.query.get("space") ?? "DEPT") as Space;
    const folderId = ctx.query.get("folderId");
    const sort = ctx.query.get("sort") ?? "updatedAt";
    const order = ctx.query.get("order") ?? "desc";
    const vis = makeFolderVisibility(db, ctx.user);
    let folder: DbFolder | null = null;
    if (folderId) {
      folder = db.folders.find((f) => f.id === folderId && f.space === space) ?? null;
      if (!folder || !vis(folder)) fail(404, "NOT_FOUND", "폴더를 찾을 수 없습니다");
    } else if (space === "MY") {
      folder = myRootFolder(db, ctx.user);
    }
    const parentKey = folder?.id ?? null;
    const folders = db.folders
      .filter((f) => f.space === space && f.parentId === parentKey && vis(f))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"))
      .map((f) => toFolder(db, f));
    const docs = folder ? visibleDocs(db, ctx.user, (d) => d.folderId === folder!.id).map((d) => toSummary(db, d)) : [];
    const sorted = sortDocs(docs, sort, order);
    const breadcrumb = folder
      ? folderAncestors(db, folder.id)
          .reverse()
          .map((id) => db.folders.find((f) => f.id === id)!)
          .filter((f) => !(f.space === "MY" && f.parentId === null))
          .map((f) => ({ id: f.id, name: f.name }))
      : [];
    return {
      folder: folder ? toFolder(db, folder) : null,
      breadcrumb,
      space,
      folders,
      documents: sorted,
      total: sorted.length,
      canWrite: folder ? canWriteFolder(db, ctx.user, folder.id) : false,
    };
  },
  { list: true },
);

route("POST", "/folders", async (ctx) => {
  const { parentId, name, space } = await ctx.body();
  const n = String(name ?? "").trim();
  if (!n) fail(400, "VALIDATION", "폴더 이름을 입력해 주세요", { field: "name" });
  let parent: DbFolder | undefined;
  if (parentId) parent = ctx.db.folders.find((f) => f.id === parentId);
  else if (space === "MY") parent = myRootFolder(ctx.db, ctx.user);
  if (!parent) {
    if (ctx.user.role !== "ADMIN") fail(403, "FORBIDDEN", "최상위 폴더는 관리자만 만들 수 있습니다");
  } else if (!canWriteFolder(ctx.db, ctx.user, parent.id)) fail(403, "FORBIDDEN", "이 폴더에 쓸 권한이 없습니다");
  if (ctx.db.folders.some((f) => f.parentId === (parent?.id ?? null) && f.space === (parent?.space ?? space) && f.name === n && !f.deletedAt))
    fail(409, "CONFLICT", "같은 이름의 폴더가 이미 있습니다", { field: "name" });
  const f: DbFolder = {
    id: nextId(ctx.db, "f"),
    name: n,
    parentId: parent?.id ?? null,
    space: parent?.space ?? space,
    ownerId: parent?.ownerId ?? null,
    deptId: parent?.deptId ?? null,
    defaultGrade: parent?.defaultGrade ?? null,
    defaultCategoryId: parent?.defaultCategoryId ?? null,
    deletedAt: null,
  };
  ctx.db.folders.push(f);
  audit(ctx, "UPLOAD", { targetType: "FOLDER", targetId: f.id, targetName: f.name, detail: "폴더 만들기" });
  return toFolder(ctx.db, f);
});

route("PATCH", "/folders/:id", async (ctx) => {
  const f = ctx.db.folders.find((x) => x.id === ctx.params.id && !x.deletedAt);
  if (!f || !canSeeFolder(ctx.db, ctx.user, f.id)) fail(404, "NOT_FOUND", "폴더를 찾을 수 없습니다");
  if (!canWriteFolder(ctx.db, ctx.user, f!.id)) fail(403, "FORBIDDEN", "이 폴더를 바꿀 권한이 없습니다");
  const b = await ctx.body();
  if (b.name !== undefined) {
    const n = String(b.name).trim();
    if (!n) fail(400, "VALIDATION", "폴더 이름을 입력해 주세요", { field: "name" });
    f!.name = n;
  }
  if (b.parentId !== undefined) {
    if (b.parentId === f!.id || subtreeIds(ctx.db, f!.id).includes(b.parentId)) fail(400, "VALIDATION", "폴더를 자기 자신이나 하위 폴더로 옮길 수 없습니다");
    const target = ctx.db.folders.find((x) => x.id === b.parentId);
    if (!target || !canWriteFolder(ctx.db, ctx.user, target.id)) fail(403, "FORBIDDEN", "대상 폴더에 쓸 권한이 없습니다");
    f!.parentId = target!.id;
  }
  if (b.defaultGrade !== undefined) f!.defaultGrade = b.defaultGrade;
  if (b.defaultCategoryId !== undefined) f!.defaultCategoryId = b.defaultCategoryId;
  audit(ctx, "UPDATE", { targetType: "FOLDER", targetId: f!.id, targetName: f!.name, detail: "폴더 정보 변경" });
  return toFolder(ctx.db, f!);
});

route("DELETE", "/folders/:id", (ctx) => {
  const f = ctx.db.folders.find((x) => x.id === ctx.params.id && !x.deletedAt);
  if (!f || !canSeeFolder(ctx.db, ctx.user, f.id)) fail(404, "NOT_FOUND", "폴더를 찾을 수 없습니다");
  if (!canWriteFolder(ctx.db, ctx.user, f!.id) || f!.parentId === null) fail(403, "FORBIDDEN", "이 폴더를 삭제할 권한이 없습니다");
  const ids = subtreeIds(ctx.db, f!.id);
  const docs = ctx.db.documents.filter((d) => ids.includes(d.folderId) && !d.deletedAt);
  for (const d of docs) {
    const dec = evaluate(ctx.db, ctx.user, d);
    if (!dec.allowed.DELETE) fail(409, "CONFLICT", `삭제할 수 없는 문서가 있어 폴더를 지울 수 없습니다: ${dec.allowed.VIEW ? d.name : "권한 없는 문서"}`);
  }
  const t = nowIso();
  for (const d of docs) {
    d.deletedAt = t;
    d.deletedBy = ctx.user.id;
  }
  for (const id of ids) ctx.db.folders.find((x) => x.id === id)!.deletedAt = t;
  audit(ctx, "DELETE", { targetType: "FOLDER", targetId: f!.id, targetName: f!.name, detail: `폴더 삭제 (문서 ${docs.length}건 휴지통)` });
  return { ok: true, documents: docs.length };
});

// ---------- 문서 ----------
function detail(ctx: Ctx, d: DbDocument): DocumentDetail {
  const dec = evaluate(ctx.db, ctx.user, d);
  const deptId = docDeptId(ctx.db, d);
  const cur = d.versions[d.versions.length - 1];
  const perms = { ...dec.allowed };
  const denyReasons = { ...dec.denyReasons };
  if (d.lock && d.lock.userId !== ctx.user.id) {
    denyReasons.EDIT = `${userName(ctx.db, d.lock.userId)} 님이 편집 중입니다`;
  }
  return { ...toSummary(ctx.db, d), deptId, deptName: deptName(ctx.db, deptId), lastViewedAt: d.lastViewedAt, permissions: perms, denyReasons, contentHash: cur.contentHash };
}

route("GET", "/documents/:id", (ctx) => detail(ctx, requireDoc(ctx, ctx.params.id).doc));

route("POST", "/documents/:id/view", (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  doc.lastViewedAt = nowIso();
  const list = (ctx.db.recentViews[ctx.user.id] ??= []);
  const i = list.findIndex((x) => x.docId === doc.id);
  if (i >= 0) list.splice(i, 1);
  list.unshift({ docId: doc.id, at: nowIso() });
  list.length = Math.min(list.length, 20);
  activity(ctx.db, doc.id, ctx.user.id, "VIEW", "열람");
  audit(ctx, "VIEW", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade });
  return { ok: true };
});

route("PATCH", "/documents/:id", async (ctx) => {
  const b = await ctx.body();
  if (b.legalHold !== undefined) {
    if (ctx.user.role !== "ADMIN") fail(403, "FORBIDDEN", "법정 보존 지정은 관리자만 할 수 있습니다");
    const { doc } = requireDoc(ctx, ctx.params.id);
    doc.legalHold = !!b.legalHold;
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `법정 보존 ${doc.legalHold ? "지정" : "해제"}` });
    return detail(ctx, doc);
  }
  const { doc } = requireDoc(ctx, ctx.params.id, "EDIT");
  if (b.name !== undefined) {
    const n = String(b.name).trim();
    if (!n) fail(400, "VALIDATION", "이름을 입력해 주세요", { field: "name" });
    if (ctx.db.documents.some((x) => x.folderId === doc.folderId && x.name === n && x.id !== doc.id && !x.deletedAt))
      fail(409, "CONFLICT", "같은 이름의 문서가 이미 있습니다", { field: "name" });
    const old = doc.name;
    doc.name = n;
    doc.ext = n.includes(".") ? n.split(".").pop()!.toLowerCase() : doc.ext;
    activity(ctx.db, doc.id, ctx.user.id, "RENAME", `이름 변경: ${old} → ${n}`);
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: doc.id, targetName: n, grade: doc.grade, detail: `이름 변경 (${old})` });
  }
  if (b.folderId !== undefined) moveDocs(ctx, [doc], b.folderId);
  return detail(ctx, doc);
});

function moveDocs(ctx: Ctx, docs: DbDocument[], folderId: string) {
  const target = ctx.db.folders.find((f) => f.id === folderId && !f.deletedAt);
  if (!target || !canWriteFolder(ctx.db, ctx.user, target.id)) fail(403, "FORBIDDEN", "대상 폴더에 쓸 권한이 없습니다");
  for (const d of docs) {
    if (d.lock && d.lock.userId !== ctx.user.id) fail(409, "LOCKED", `편집 중인 문서는 옮길 수 없습니다: ${d.name}`);
    if (ctx.db.documents.some((x) => x.folderId === folderId && x.name === d.name && x.id !== d.id && !x.deletedAt))
      fail(409, "CONFLICT", `대상 폴더에 같은 이름의 문서가 있습니다: ${d.name}`);
  }
  for (const d of docs) {
    const from = d.folderId;
    d.folderId = folderId;
    activity(ctx.db, d.id, ctx.user.id, "MOVE", `이동: ${from} → ${target!.name}`);
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, detail: `이동 → ${target!.name}` });
  }
}

export function trashDoc(ctx: Ctx, d: DbDocument) {
  d.deletedAt = nowIso();
  d.deletedBy = ctx.user.id;
  d.lock = null;
  activity(ctx.db, d.id, ctx.user.id, "DELETE", "휴지통으로 이동");
  audit(ctx, "DELETE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, detail: "휴지통으로 이동" });
}

route("DELETE", "/documents/:id", (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  if (doc.legalHold) fail(409, "LEGAL_HOLD", "법정 보존 대상 문서는 삭제할 수 없습니다");
  requireDoc(ctx, ctx.params.id, "DELETE");
  if (doc.lock && doc.lock.userId !== ctx.user.id) fail(409, "LOCKED", "다른 사람이 편집 중인 문서는 삭제할 수 없습니다");
  trashDoc(ctx, doc);
  return { ok: true };
});

/** 일괄 작업: 전부 성공하거나 전부 실패 */
route("POST", "/documents/bulk", async (ctx) => {
  const b = await ctx.body();
  const ids: string[] = b.ids ?? [];
  if (!ids.length) fail(400, "VALIDATION", "문서를 선택해 주세요");
  const needed: Action = b.action === "delete" ? "DELETE" : "EDIT";
  const docs = ids.map((id) => requireDoc(ctx, id, needed).doc);
  if (b.action === "move") {
    moveDocs(ctx, docs, b.folderId);
    return { ok: true, count: docs.length };
  }
  if (b.action === "delete") {
    for (const d of docs) if (d.lock && d.lock.userId !== ctx.user.id) fail(409, "LOCKED", `편집 중인 문서가 있습니다: ${d.name}`);
    for (const d of docs) trashDoc(ctx, d);
    return { ok: true, count: docs.length };
  }
  if (b.action === "classify") {
    const results = docs.map((d) => validateClassification(ctx, d, b.grade, b.categoryId, b.reason));
    const out = docs.map((d, i) => applyClassification(ctx, d, results[i], b.reason));
    return { ok: true, count: docs.length, pending: out.filter((x) => x === "PENDING").length };
  }
  fail(400, "VALIDATION", "알 수 없는 작업입니다");
});

// ---------- 등급·분류 ----------
interface ClassPlan {
  grade?: Grade;
  categoryId?: string;
  needsApproval: boolean;
}
function validateClassification(ctx: Ctx, d: DbDocument, grade?: Grade, categoryId?: string, reason?: string): ClassPlan {
  const plan: ClassPlan = { needsApproval: false };
  if (categoryId && categoryId !== d.categoryId) {
    const c = ctx.db.categories.find((x) => x.id === categoryId);
    if (!c || !c.active) fail(400, "VALIDATION", "사용할 수 없는 분류입니다");
    plan.categoryId = categoryId;
  }
  if (grade && grade !== d.grade) {
    if (ctx.db.gradeChanges.some((g) => g.docId === d.id && g.status === "PENDING")) fail(409, "CONFLICT", `이미 승인 대기 중인 등급 변경이 있습니다: ${d.name}`);
    const down = GRADE_RANK[grade] < GRADE_RANK[d.grade];
    if (down && !String(reason ?? "").trim()) fail(400, "VALIDATION", "등급을 내릴 때는 사유를 입력해야 합니다", { field: "reason" });
    plan.grade = grade;
    plan.needsApproval = down && GRADE_RANK[d.grade] >= GRADE_RANK.CONFIDENTIAL;
  }
  return plan;
}

export function resolveApprover(db: Db, requester: DbUser): DbUser | null {
  const dept = db.depts.find((d) => d.id === requester.deptId);
  let cur = dept;
  let guard = 0;
  while (cur && guard++ < 10) {
    if (cur.headId && cur.headId !== requester.id) {
      const head = db.users.find((u) => u.id === cur!.headId && u.active);
      if (head) {
        const dl = cur.delegate;
        const now = Date.now();
        if (dl && new Date(dl.from).getTime() <= now && now <= new Date(dl.to).getTime() + 86400000 - 1) {
          const del = db.users.find((u) => u.id === dl.userId && u.active);
          if (del && del.id !== requester.id) return del;
        }
        return head;
      }
    }
    cur = db.depts.find((d) => d.id === cur!.parentId);
  }
  return db.users.find((u) => u.role === "ADMIN" && u.active && u.id !== requester.id) ?? null;
}

function applyClassification(ctx: Ctx, d: DbDocument, plan: ClassPlan, reason?: string): "APPLIED" | "PENDING" | "NONE" {
  let res: "APPLIED" | "PENDING" | "NONE" = "NONE";
  if (plan.categoryId) {
    const from = d.categoryId;
    d.categoryId = plan.categoryId;
    ctx.db.gradeChanges.push({ id: nextId(ctx.db, "gc"), docId: d.id, at: nowIso(), by: ctx.user.id, fromGrade: d.grade, toGrade: d.grade, fromCategory: from, toCategory: plan.categoryId, reason: reason ?? "", status: "APPLIED", approverId: null });
    activity(ctx.db, d.id, ctx.user.id, "GRADE_CHANGE", `분류 변경: ${categoryName(ctx.db, from)} → ${categoryName(ctx.db, plan.categoryId)}`);
    audit(ctx, "GRADE_CHANGE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, detail: `분류 변경 ${categoryName(ctx.db, from)} → ${categoryName(ctx.db, plan.categoryId)}` });
    res = "APPLIED";
  }
  if (plan.grade) {
    if (plan.needsApproval) {
      const approver = resolveApprover(ctx.db, ctx.user);
      const gc = { id: nextId(ctx.db, "gc"), docId: d.id, at: nowIso(), by: ctx.user.id, fromGrade: d.grade, toGrade: plan.grade, reason: reason ?? "", status: "PENDING" as const, approverId: approver?.id ?? null };
      ctx.db.gradeChanges.push(gc);
      if (approver) notify(ctx.db, approver.id, "GRADE_APPROVAL_REQUEST", "등급 변경 승인 요청", `${ctx.user.name} 님이 ${safeDocTitle(d)}의 등급 하향(${GRADE_LABEL[d.grade]} → ${GRADE_LABEL[plan.grade]})을 요청했습니다`, "/approvals?tab=grade");
      audit(ctx, "GRADE_CHANGE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, detail: `등급 하향 요청 ${GRADE_LABEL[d.grade]} → ${GRADE_LABEL[plan.grade]} (승인 대기)` });
      return "PENDING";
    }
    const from = d.grade;
    d.grade = plan.grade;
    ctx.db.gradeChanges.push({ id: nextId(ctx.db, "gc"), docId: d.id, at: nowIso(), by: ctx.user.id, fromGrade: from, toGrade: plan.grade, reason: reason ?? "", status: "APPLIED", approverId: null });
    activity(ctx.db, d.id, ctx.user.id, "GRADE_CHANGE", `등급 변경: ${GRADE_LABEL[from]} → ${GRADE_LABEL[plan.grade]}`);
    audit(ctx, "GRADE_CHANGE", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: plan.grade, detail: `등급 변경 ${GRADE_LABEL[from]} → ${GRADE_LABEL[plan.grade]}` });
    res = "APPLIED";
  }
  return res;
}

route("POST", "/documents/:id/classification", async (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id, "EDIT");
  const b = await ctx.body();
  const plan = validateClassification(ctx, doc, b.grade, b.categoryId, b.reason);
  const status = applyClassification(ctx, doc, plan, b.reason);
  return { status, document: detail(ctx, doc) };
});

route("GET", "/documents/:id/grade-history", (ctx): GradeChange[] => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  return ctx.db.gradeChanges
    .filter((g) => g.docId === doc.id)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((g) => ({
      id: g.id,
      at: g.at,
      byName: userName(ctx.db, g.by),
      fromGrade: g.fromGrade,
      toGrade: g.toGrade,
      fromCategory: g.fromCategory ? categoryName(ctx.db, g.fromCategory) : undefined,
      toCategory: g.toCategory ? categoryName(ctx.db, g.toCategory) : undefined,
      reason: g.reason,
      status: g.status,
    }));
});

// ---------- 버전 ----------
route("GET", "/documents/:id/versions", (ctx): Version[] => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  return [...doc.versions].reverse().map((v) => ({ no: v.no, size: v.size, updatedBy: v.updatedBy, updatedByName: userName(ctx.db, v.updatedBy), at: v.at, memo: v.memo, contentHash: v.contentHash }));
});

route("POST", "/documents/:id/versions/:no/restore", (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id, "EDIT");
  if (doc.lock && doc.lock.userId !== ctx.user.id) fail(409, "LOCKED", `${userName(ctx.db, doc.lock.userId)} 님이 편집 중이라 되돌릴 수 없습니다`);
  const src = doc.versions.find((v) => v.no === Number(ctx.params.no));
  if (!src) fail(404, "NOT_FOUND", "버전을 찾을 수 없습니다");
  const no = doc.versions[doc.versions.length - 1].no + 1;
  doc.versions.push({ ...src!, no, at: nowIso(), updatedBy: ctx.user.id, memo: `${src!.no}번 버전으로 되돌림` });
  doc.updatedAt = nowIso();
  doc.updatedBy = ctx.user.id;
  activity(ctx.db, doc.id, ctx.user.id, "UPDATE", `${src!.no}번 버전으로 되돌림 → ${no}번 버전`);
  audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `${src!.no}번 버전으로 되돌림` });
  return detail(ctx, doc);
});

// ---------- 활동 내역 ----------
route("GET", "/documents/:id/activities", (ctx): Activity[] => {
  const { doc, dec } = requireDoc(ctx, ctx.params.id);
  if (dec.level !== "EDIT" && ctx.user.role !== "ADMIN") fail(403, "FORBIDDEN", "활동 내역은 편집 권한자만 볼 수 있습니다");
  return ctx.db.activities
    .filter((a) => a.docId === doc.id)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((a) => ({ id: a.id, at: a.at, userName: userName(ctx.db, a.userId), type: a.type as Activity["type"], detail: a.detail }));
});

// ---------- 미리보기 ----------
function versionOf(doc: DbDocument, v: string | null) {
  if (!v) return doc.versions[doc.versions.length - 1];
  const found = doc.versions.find((x) => x.no === Number(v));
  if (!found) fail(404, "NOT_FOUND", "버전을 찾을 수 없습니다");
  return found!;
}

route("GET", "/documents/:id/preview", (ctx): PreviewResponse => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  const ver = versionOf(doc, ctx.query.get("version"));
  if (doc.previewFails) return { status: "UNSUPPORTED", message: "미리보기 변환에 실패했습니다. 원본을 내려받아 확인해 주세요." };
  if (!isPreviewable(doc.ext)) return { status: "UNSUPPORTED", message: `.${doc.ext || "알 수 없음"} 형식은 미리보기를 지원하지 않습니다.` };
  const count = previewPageCount(doc.ext, ver.content);
  const vq = ctx.query.get("version") ? `?version=${ver.no}` : `?v=${ver.no}`;
  return { status: "READY", kind: "PAGES", pageCount: count, pageUrls: Array.from({ length: count }, (_, i) => `/api/documents/${doc.id}/preview/pages/${i + 1}${vq}`) };
});

route("GET", "/documents/:id/preview/pages/:n", (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  const ver = versionOf(doc, ctx.query.get("version") ?? ctx.query.get("v"));
  const svg = renderPreviewPage(doc, ver, Number(ctx.params.n), ctx.user.name);
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "private, no-store" } });
});

// ---------- 다운로드 ----------
export function issueTicket(ctx: Ctx, docId: string, version: number, exportId?: string) {
  const token = simpleHash(`${docId}-${version}-${Math.random()}-${Date.now()}`).slice(1) + Math.random().toString(36).slice(2, 10);
  const expiresAt = Date.now() + 60_000;
  ctx.db.downloadTickets[token] = { userId: ctx.user.id, docId, version, exportId, expiresAt };
  return { url: `/api/files/${token}`, expiresAt: new Date(expiresAt).toISOString() };
}

route("POST", "/documents/:id/download", async (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id, "DOWNLOAD");
  const b = await ctx.body();
  const ver = versionOf(doc, b.version ? String(b.version) : null);
  return issueTicket(ctx, doc.id, ver.no);
});

route("GET", "/files/:token", (ctx) => {
  const t = ctx.db.downloadTickets[ctx.params.token];
  if (!t || t.userId !== ctx.user.id || t.expiresAt < Date.now()) fail(404, "NOT_FOUND", "다운로드 경로가 만료되었거나 올바르지 않습니다");
  delete ctx.db.downloadTickets[ctx.params.token];
  let name: string;
  let content: string;
  let hash: string;
  let grade: Grade;
  if (t!.exportId) {
    const ex = ctx.db.exports.find((e) => e.id === t!.exportId)!;
    const item = ex.docs.find((x) => x.docId === t!.docId)!;
    name = item.name;
    content = item.snapshot.content;
    hash = item.snapshot.contentHash;
    grade = item.grade;
  } else {
    const doc = ctx.db.documents.find((d) => d.id === t!.docId)!;
    const ver = doc.versions.find((v) => v.no === t!.version)!;
    name = doc.name;
    content = ver.content;
    hash = ver.contentHash;
    grade = doc.grade;
    activity(ctx.db, doc.id, ctx.user.id, "DOWNLOAD", `${ver.no}번 버전 다운로드`);
    audit(ctx, "DOWNLOAD", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `${ver.no}번 버전` });
  }
  const bytes = blobs.get(hash);
  const body: BodyInit = bytes ? new Uint8Array(bytes) : `[MS가스 문서 센터 mock 파일]\n등급: ${GRADE_LABEL[grade]}\n\n${content}\n`;
  return new Response(body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
});

// ---------- 편집 잠금 ----------
route("POST", "/documents/:id/lock", (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id, "EDIT");
  if (doc.lock && doc.lock.userId !== ctx.user.id)
    fail(409, "LOCKED", `${userName(ctx.db, doc.lock.userId)} 님이 편집 중입니다`, { lock: { userId: doc.lock.userId, userName: userName(ctx.db, doc.lock.userId), since: doc.lock.since } });
  if (!doc.lock) {
    doc.lock = { userId: ctx.user.id, since: nowIso() };
    activity(ctx.db, doc.id, ctx.user.id, "LOCK", "편집 시작 (잠금)");
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: "편집 시작 (잠금)" });
  }
  const cur = doc.versions[doc.versions.length - 1];
  return { document: detail(ctx, doc), download: issueTicket(ctx, doc.id, cur.no) };
});

route("DELETE", "/documents/:id/lock", async (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  if (!doc.lock) return detail(ctx, doc);
  const b = await ctx.body().catch(() => ({}));
  if (doc.lock.userId === ctx.user.id) {
    doc.lock = null;
    activity(ctx.db, doc.id, ctx.user.id, "UNLOCK", "편집 취소 (잠금 해제)");
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: "편집 취소 (잠금 해제)" });
    return detail(ctx, doc);
  }
  if (ctx.user.role !== "ADMIN") fail(403, "FORBIDDEN", "잠근 사람만 편집을 취소할 수 있습니다");
  const reason = String(b?.reason ?? "").trim();
  if (!reason) fail(400, "VALIDATION", "강제 해제 사유를 입력해 주세요", { field: "reason" });
  const holder = doc.lock.userId;
  doc.lock = null;
  activity(ctx.db, doc.id, ctx.user.id, "UNLOCK", `관리자 강제 잠금 해제: ${reason}`);
  audit(ctx, "LOCK_FORCE_RELEASE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `잠금 보유자 ${userName(ctx.db, holder)} / 사유: ${reason}` });
  notify(ctx.db, holder, "EDIT_REQUEST", "관리자가 편집 잠금을 해제했습니다", `${safeDocTitle(doc)}의 잠금이 해제되었습니다. 사유: ${reason}`, `/documents/${doc.id}`);
  return detail(ctx, doc);
});

route("POST", "/documents/:id/edit-request", async (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  if (!doc.lock) fail(409, "CONFLICT", "편집 중인 사람이 없습니다");
  if (doc.lock!.userId === ctx.user.id) fail(400, "VALIDATION", "본인이 편집 중인 문서입니다");
  const b = await ctx.body().catch(() => ({}));
  notify(ctx.db, doc.lock!.userId, "EDIT_REQUEST", "편집 요청이 도착했습니다", `${ctx.user.name} 님이 ${safeDocTitle(doc)}의 편집을 요청했습니다${b?.message ? `: ${b.message}` : ""}`, `/documents/${doc.id}`);
  return { ok: true };
});
