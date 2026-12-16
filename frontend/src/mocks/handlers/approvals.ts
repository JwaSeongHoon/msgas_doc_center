/** 외부 반출 결재, 등급 하향 승인, 대리 승인 지정 */
import type { GradeChangeRequest, PreviewResponse } from "@/lib/api/types";
import { GRADE_LABEL } from "@/lib/api/types";
import { activity, audit, type Ctx, fail, nextId, notify, nowIso, refreshExportExpiry, route, toExport, userName } from "../core";
import { renderPreviewPage, previewPageCount, isPreviewable } from "../preview";
import { evaluate } from "../permissions";
import type { DbExport } from "../seed";
import { issueTicket, requireDoc, resolveApprover } from "./documents";

const DAY = 86400000;

function canSeeExport(ctx: Ctx, e: DbExport) {
  const u = ctx.user;
  return e.requesterId === u.id || e.approverId === u.id || u.role === "ADMIN" || e.history.some((h) => h.by === u.id);
}
function getExport(ctx: Ctx) {
  const e = ctx.db.exports.find((x) => x.id === ctx.params.id);
  if (!e || !canSeeExport(ctx, e)) fail(404, "NOT_FOUND", "결재 건을 찾을 수 없습니다");
  refreshExportExpiry(e!);
  return e!;
}
function snapshotDocs(ctx: Ctx, e: DbExport) {
  e.docs = e.docs.map((x) => {
    const d = ctx.db.documents.find((dd) => dd.id === x.docId);
    if (!d || d.deletedAt) return x;
    const v = d.versions[d.versions.length - 1];
    return { docId: d.id, version: v.no, name: d.name, ext: d.ext, grade: d.grade, snapshot: { ...v } };
  });
}

route(
  "GET",
  "/exports",
  (ctx) => {
    const box = ctx.query.get("box") ?? "mine";
    const u = ctx.user;
    let list = ctx.db.exports;
    if (box === "mine") list = list.filter((e) => e.requesterId === u.id);
    else if (box === "todo")
      list = list.filter((e) => (e.status === "PENDING_MANAGER" && (e.approverId === u.id || (u.role === "ADMIN" && e.requesterId !== u.id))) || (e.status === "PENDING_ADMIN" && u.role === "ADMIN" && e.requesterId !== u.id));
    else if (box === "done") list = list.filter((e) => e.requesterId !== u.id && e.history.some((h) => h.by === u.id));
    else if (box === "all") {
      if (u.role !== "ADMIN") fail(403, "FORBIDDEN", "관리자만 볼 수 있습니다");
    }
    const status = ctx.query.get("status");
    const items = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((e) => toExport(ctx.db, e));
    return status ? items.filter((e) => e.status === status) : items;
  },
  { list: true },
);

route("GET", "/exports/:id", (ctx) => {
  const e = getExport(ctx);
  const out = toExport(ctx.db, e);
  const u = ctx.user;
  const canAct =
    e.requesterId !== u.id &&
    ((e.status === "PENDING_MANAGER" && (e.approverId === u.id || u.role === "ADMIN")) || (e.status === "PENDING_ADMIN" && u.role === "ADMIN"));
  return { ...out, canAct, canDownload: e.requesterId === u.id && e.status === "APPROVED" };
});

route("POST", "/exports", async (ctx) => {
  const b = await ctx.body();
  const docIds: string[] = b.docIds ?? [];
  if (!docIds.length) fail(400, "VALIDATION", "반출할 문서를 선택해 주세요", { field: "docIds" });
  for (const f of ["recipient", "purpose", "method", "reason"]) if (!String(b[f] ?? "").trim()) fail(400, "VALIDATION", "필수 항목을 입력해 주세요", { field: f });
  const docs = docIds.map((id) => requireDoc(ctx, id).doc);
  for (const d of docs) {
    const dec = evaluate(ctx.db, ctx.user, d);
    if (!dec.allowed.EXPORT) {
      audit(ctx, "EXPORT_REQUEST", { targetType: "DOCUMENT", targetId: d.id, targetName: d.name, grade: d.grade, result: "DENIED", detail: dec.denyReasons.EXPORT ?? "반출 신청 자격 없음" });
      fail(403, "POLICY_DENIED", dec.denyReasons.EXPORT ?? "반출을 신청할 수 없습니다", { docId: d.id });
    }
  }
  const approver = resolveApprover(ctx.db, ctx.user);
  if (!approver) fail(409, "CONFLICT", "승인자를 찾을 수 없습니다. 관리자에게 문의해 주세요");
  const needsAdmin = docs.some((d) => ctx.db.policy.gradePolicies[d.grade].export === "ELIGIBLE_ADMIN_APPROVAL");
  const e: DbExport = {
    id: `ex-${1000 + ctx.db.exports.length + 1}-${Date.now().toString(36).slice(-3)}`,
    requesterId: ctx.user.id,
    docs: docs.map((d) => {
      const v = d.versions[d.versions.length - 1];
      return { docId: d.id, version: v.no, name: d.name, ext: d.ext, grade: d.grade, snapshot: { ...v } };
    }),
    recipient: b.recipient,
    purpose: b.purpose,
    method: b.method,
    reason: b.reason,
    status: "PENDING_MANAGER",
    approverId: approver!.id,
    createdAt: nowIso(),
    history: [{ at: nowIso(), by: ctx.user.id, action: "신청" }],
    rejectReason: null,
    downloadExpiresAt: null,
    maxDownloads: ctx.db.policy.exportMaxDownloads,
    downloadCount: 0,
    needsAdmin,
  };
  ctx.db.exports.push(e);
  for (const d of docs) activity(ctx.db, d.id, ctx.user.id, "EXPORT", `반출 신청 ${e.id} → ${e.recipient}`);
  audit(ctx, "EXPORT_REQUEST", { targetType: "EXPORT", targetId: docs[0].id, targetName: docs.map((d) => d.name).join(", "), grade: docs[0].grade, detail: `반출 신청 ${e.id} → ${e.recipient}`, exportId: e.id });
  notify(ctx.db, approver!.id, "APPROVAL_REQUEST", "반출 결재 요청이 도착했습니다", `${ctx.user.name} 님의 반출 신청 (문서 ${docs.length}건)`, `/approvals/${e.id}`);
  return toExport(ctx.db, e);
});

route("POST", "/exports/:id/approve", async (ctx) => {
  const e = getExport(ctx);
  const u = ctx.user;
  const b = await ctx.body().catch(() => ({}));
  if (e.requesterId === u.id) {
    audit(ctx, "EXPORT_APPROVE", { targetType: "EXPORT", targetId: e.docs[0]?.docId, targetName: e.id, result: "DENIED", detail: "본인 신청 건 승인 시도", exportId: e.id });
    fail(403, "FORBIDDEN", "본인이 신청한 건은 승인할 수 없습니다");
  }
  if (e.status === "PENDING_MANAGER") {
    if (e.approverId !== u.id && u.role !== "ADMIN") fail(403, "FORBIDDEN", "이 건의 승인자가 아닙니다");
    snapshotDocs(ctx, e);
    const proxy = e.approverId !== u.id ? " (관리자 대리 승인)" : "";
    if (e.needsAdmin) {
      e.status = "PENDING_ADMIN";
      e.history.push({ at: nowIso(), by: u.id, action: `부서장 승인${proxy}`, comment: b?.comment });
      e.approverId = null;
      for (const a of ctx.db.users.filter((x) => x.role === "ADMIN" && x.active && x.id !== e.requesterId))
        notify(ctx.db, a.id, "APPROVAL_REQUEST", "관리자 승인이 필요한 반출 건", `기밀 문서 반출 (${e.id})`, `/approvals/${e.id}`);
    } else {
      approve(ctx, e, `승인${proxy}`, b?.comment);
    }
  } else if (e.status === "PENDING_ADMIN") {
    if (u.role !== "ADMIN") fail(403, "FORBIDDEN", "관리자 승인 단계입니다");
    snapshotDocs(ctx, e);
    approve(ctx, e, "관리자 승인", b?.comment);
  } else fail(409, "CONFLICT", "승인 대기 상태가 아닙니다");
  audit(ctx, "EXPORT_APPROVE", { targetType: "EXPORT", targetId: e.docs[0]?.docId, targetName: e.docs.map((d) => d.name).join(", "), grade: e.docs[0]?.grade, detail: `${e.id} ${e.status === "PENDING_ADMIN" ? "부서장 승인 (관리자 승인 대기)" : "승인"}`, exportId: e.id });
  return toExport(ctx.db, e);
});

function approve(ctx: Ctx, e: DbExport, action: string, comment?: string) {
  e.status = "APPROVED";
  e.approverId = e.approverId ?? ctx.user.id;
  e.history.push({ at: nowIso(), by: ctx.user.id, action, comment });
  e.downloadExpiresAt = new Date(Date.now() + ctx.db.policy.exportDownloadDays * DAY).toISOString();
  notify(ctx.db, e.requesterId, "APPROVAL_RESULT", "반출 신청이 승인되었습니다", `신청 번호 ${e.id}`, `/approvals/${e.id}`);
}

route("POST", "/exports/:id/reject", async (ctx) => {
  const e = getExport(ctx);
  const u = ctx.user;
  const b = await ctx.body();
  const reason = String(b?.reason ?? "").trim();
  if (!reason) fail(400, "VALIDATION", "반려 사유를 입력해 주세요", { field: "reason" });
  if (e.requesterId === u.id) fail(403, "FORBIDDEN", "본인이 신청한 건은 처리할 수 없습니다");
  const ok = (e.status === "PENDING_MANAGER" && (e.approverId === u.id || u.role === "ADMIN")) || (e.status === "PENDING_ADMIN" && u.role === "ADMIN");
  if (!ok) fail(403, "FORBIDDEN", "이 건을 처리할 권한이 없습니다");
  e.status = "REJECTED";
  e.rejectReason = reason;
  e.history.push({ at: nowIso(), by: u.id, action: "반려", comment: reason });
  notify(ctx.db, e.requesterId, "APPROVAL_RESULT", "반출 신청이 반려되었습니다", `신청 번호 ${e.id}`, `/approvals/${e.id}`);
  audit(ctx, "EXPORT_REJECT", { targetType: "EXPORT", targetId: e.docs[0]?.docId, targetName: e.docs.map((d) => d.name).join(", "), grade: e.docs[0]?.grade, detail: `${e.id} 반려: ${reason}`, exportId: e.id });
  return toExport(ctx.db, e);
});

route("POST", "/exports/:id/download", async (ctx) => {
  const e = getExport(ctx);
  const b = await ctx.body();
  if (e.requesterId !== ctx.user.id) fail(403, "FORBIDDEN", "신청자만 반출용 파일을 내려받을 수 있습니다");
  if (e.status !== "APPROVED") {
    audit(ctx, "EXPORT_DOWNLOAD", { targetType: "EXPORT", targetId: b.docId, targetName: e.id, result: "DENIED", detail: `상태 ${e.status}에서 다운로드 시도`, exportId: e.id });
    fail(403, "FORBIDDEN", e.status === "EXPIRED" ? "다운로드 기간 또는 횟수가 지나 만료되었습니다" : "승인된 건만 내려받을 수 있습니다");
  }
  const item = e.docs.find((x) => x.docId === b.docId) ?? e.docs[0];
  e.downloadCount += 1;
  const ticket = issueTicket(ctx, item.docId, item.version, e.id);
  e.history.push({ at: nowIso(), by: ctx.user.id, action: `반출 다운로드 (${e.downloadCount}/${e.maxDownloads})` });
  if (e.downloadCount >= e.maxDownloads) {
    e.status = "EXPIRED";
    e.history.push({ at: nowIso(), by: "system", action: "만료 (허용 횟수 소진)" });
  }
  audit(ctx, "EXPORT_DOWNLOAD", { targetType: "EXPORT", targetId: item.docId, targetName: item.name, grade: item.grade, detail: `${e.id} (${e.downloadCount}/${e.maxDownloads})`, exportId: e.id });
  return ticket;
});

route("GET", "/exports/:id/preview/:docId", (ctx): PreviewResponse => {
  const e = getExport(ctx);
  const item = e.docs.find((x) => x.docId === ctx.params.docId);
  if (!item) fail(404, "NOT_FOUND", "문서를 찾을 수 없습니다");
  if (!isPreviewable(item!.ext)) return { status: "UNSUPPORTED", message: `.${item!.ext} 형식은 미리보기를 지원하지 않습니다.` };
  const n = previewPageCount(item!.ext, item!.snapshot.content);
  return { status: "READY", kind: "PAGES", pageCount: n, pageUrls: Array.from({ length: n }, (_, i) => `/api/exports/${e.id}/preview/${item!.docId}/pages/${i + 1}`) };
});
route("GET", "/exports/:id/preview/:docId/pages/:n", (ctx) => {
  const e = getExport(ctx);
  const item = e.docs.find((x) => x.docId === ctx.params.docId);
  if (!item) fail(404, "NOT_FOUND", "문서를 찾을 수 없습니다");
  const fake = { name: item!.name, ext: item!.ext, grade: item!.grade } as Parameters<typeof renderPreviewPage>[0];
  return new Response(renderPreviewPage(fake, item!.snapshot, Number(ctx.params.n), ctx.user.name), { headers: { "Content-Type": "image/svg+xml; charset=utf-8" } });
});

// ---------- 대리 승인자 지정 ----------
route("GET", "/me/delegation", (ctx) => {
  const dept = ctx.db.depts.find((d) => d.headId === ctx.user.id);
  if (!dept) return { isHead: false, delegate: null };
  return { isHead: true, deptName: dept.name, delegate: dept.delegate ? { ...dept.delegate, userName: userName(ctx.db, dept.delegate.userId) } : null };
});
route("PUT", "/me/delegation", async (ctx) => {
  const dept = ctx.db.depts.find((d) => d.headId === ctx.user.id);
  if (!dept) fail(403, "FORBIDDEN", "부서장만 대리인을 지정할 수 있습니다");
  const b = await ctx.body();
  if (!b || !b.userId) {
    dept!.delegate = null;
    return { ok: true, delegate: null };
  }
  if (b.userId === ctx.user.id) fail(400, "VALIDATION", "본인을 대리인으로 지정할 수 없습니다", { field: "userId" });
  if (!b.from || !b.to || b.from > b.to) fail(400, "VALIDATION", "부재 기간을 올바르게 입력해 주세요", { field: "from" });
  const del = ctx.db.users.find((u) => u.id === b.userId && u.active);
  if (!del) fail(400, "VALIDATION", "대리인을 찾을 수 없습니다", { field: "userId" });
  dept!.delegate = { userId: del!.id, from: new Date(b.from).toISOString(), to: new Date(b.to).toISOString() };
  audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: del!.id, targetName: del!.name, detail: `대리 승인자 지정 ${b.from} ~ ${b.to}` });
  return { ok: true, delegate: { ...dept!.delegate, userName: del!.name } };
});

// ---------- 등급 하향 승인 ----------
function toGradeReq(ctx: Ctx, g: (typeof ctx.db.gradeChanges)[number]): GradeChangeRequest {
  return {
    id: g.id,
    docId: g.docId,
    docName: ctx.db.documents.find((d) => d.id === g.docId)?.name ?? "",
    fromGrade: g.fromGrade,
    toGrade: g.toGrade,
    reason: g.reason,
    requesterName: userName(ctx.db, g.by),
    approverId: g.approverId ?? "",
    status: g.status === "APPLIED" ? "APPROVED" : (g.status as GradeChangeRequest["status"]),
    createdAt: g.at,
  };
}
route(
  "GET",
  "/grade-requests",
  (ctx) => {
    const box = ctx.query.get("box") ?? "todo";
    const list = ctx.db.gradeChanges.filter((g) => g.approverId !== null || g.status === "PENDING");
    const items =
      box === "todo"
        ? list.filter((g) => g.status === "PENDING" && (g.approverId === ctx.user.id || (ctx.user.role === "ADMIN" && g.by !== ctx.user.id)))
        : list.filter((g) => g.by === ctx.user.id && g.approverId);
    return items.sort((a, b) => b.at.localeCompare(a.at)).map((g) => toGradeReq(ctx, g));
  },
  { list: true },
);
route("POST", "/grade-requests/:id/:decision", async (ctx) => {
  const g = ctx.db.gradeChanges.find((x) => x.id === ctx.params.id && x.status === "PENDING");
  if (!g) fail(404, "NOT_FOUND", "요청을 찾을 수 없습니다");
  if (g!.by === ctx.user.id) fail(403, "FORBIDDEN", "본인 요청은 처리할 수 없습니다");
  if (g!.approverId !== ctx.user.id && ctx.user.role !== "ADMIN") fail(403, "FORBIDDEN", "이 요청의 승인자가 아닙니다");
  const doc = ctx.db.documents.find((d) => d.id === g!.docId)!;
  const b = await ctx.body().catch(() => ({}));
  if (ctx.params.decision === "approve") {
    g!.status = "APPROVED";
    doc.grade = g!.toGrade;
    activity(ctx.db, doc.id, ctx.user.id, "GRADE_CHANGE", `등급 변경 승인: ${GRADE_LABEL[g!.fromGrade]} → ${GRADE_LABEL[g!.toGrade]}`);
    audit(ctx, "GRADE_CHANGE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `등급 하향 승인 ${GRADE_LABEL[g!.fromGrade]} → ${GRADE_LABEL[g!.toGrade]}` });
    notify(ctx.db, g!.by, "APPROVAL_RESULT", "등급 변경 요청이 승인되었습니다", `${GRADE_LABEL[g!.fromGrade]} → ${GRADE_LABEL[g!.toGrade]}`, `/documents/${doc.id}`);
  } else if (ctx.params.decision === "reject") {
    const reason = String(b?.reason ?? "").trim();
    if (!reason) fail(400, "VALIDATION", "반려 사유를 입력해 주세요", { field: "reason" });
    g!.status = "REJECTED";
    g!.reason = `${g!.reason} / 반려: ${reason}`;
    audit(ctx, "GRADE_CHANGE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `등급 하향 반려: ${reason}` });
    notify(ctx.db, g!.by, "APPROVAL_RESULT", "등급 변경 요청이 반려되었습니다", reason, `/documents/${doc.id}`);
  } else fail(404, "NOT_FOUND", "API를 찾을 수 없습니다");
  return toGradeReq(ctx, g!);
});

export const _x = nextId;
