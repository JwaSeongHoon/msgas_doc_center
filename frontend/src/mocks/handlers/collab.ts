/** 공유, 검색, 홈, 알림 */
import type { HomeData, NotificationSettings, SearchHit } from "@/lib/api/types";
import { GRADE_LABEL } from "@/lib/api/types";
import {
  activity,
  audit,
  fail,
  nextId,
  notify,
  nowIso,
  route,
  safeDocTitle,
  toExport,
  toShare,
  toSummary,
  docDeptId,
  userName,
} from "../core";
import { canSeeFolder, evaluate, targetPermitted } from "../permissions";
import { requireDoc, visibleDocs, resolveApprover } from "./documents";

// ---------- 공유 ----------
route("GET", "/documents/:id/shares", (ctx) => {
  const { doc } = requireDoc(ctx, ctx.params.id);
  return ctx.db.shares.filter((s) => s.docId === doc.id && !s.revokedAt).map((s) => toShare(ctx.db, s));
});

route("POST", "/shares", async (ctx) => {
  const b = await ctx.body();
  const targets: { kind: "USER" | "DEPT"; id: string }[] = b.targets ?? [];
  if (!targets.length) fail(400, "VALIDATION", "공유 대상을 선택해 주세요", { field: "targets" });
  const perm = b.perm === "EDIT" ? "EDIT" : "VIEW";
  const expiresAt = b.expiresAt ? new Date(b.expiresAt).toISOString() : null;
  if (expiresAt && new Date(expiresAt).getTime() < Date.now()) fail(400, "VALIDATION", "만료일은 오늘 이후여야 합니다", { field: "expiresAt" });
  const created = [];
  if (b.docId) {
    const { doc, dec } = requireDoc(ctx, b.docId);
    if (!dec.allowed.SHARE) {
      audit(ctx, "SHARE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, result: "DENIED", detail: dec.denyReasons.SHARE ?? "공유 권한 없음" });
      fail(403, "POLICY_DENIED", dec.denyReasons.SHARE ?? "이 문서를 공유할 권한이 없습니다");
    }
    // 편집 권한 부여는 내가 편집 권한을 가진 경우에만 (재공유 범위 제한)
    if (perm === "EDIT" && dec.level !== "EDIT") fail(403, "POLICY_DENIED", "본인이 가진 권한보다 넓은 권한을 줄 수 없습니다");
    const gp = ctx.db.policy.gradePolicies[doc.grade];
    if (gp.share === "PERMITTED_ONLY") {
      const bad = targets.filter((t) => !targetPermitted(ctx.db, doc, t.kind, t.id));
      if (bad.length) {
        const names = bad.map((t) => (t.kind === "USER" ? userName(ctx.db, t.id) : ctx.db.depts.find((d) => d.id === t.id)?.name)).join(", ");
        audit(ctx, "SHARE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, result: "DENIED", detail: `허용되지 않은 대상: ${names}` });
        fail(403, "POLICY_DENIED", `${GRADE_LABEL[doc.grade]} 문서는 권한 매트릭스상 허용된 대상에게만 공유할 수 있습니다. 허용되지 않은 대상: ${names}`, { targets: bad });
      }
    }
    for (const t of targets) {
      const s = { id: nextId(ctx.db, "sh"), docId: doc.id, folderId: null, targetKind: t.kind, targetId: t.id, perm, expiresAt, createdBy: ctx.user.id, createdAt: nowIso(), revokedAt: null } as const;
      ctx.db.shares.push({ ...s });
      created.push(s);
      const recipients = t.kind === "USER" ? [t.id] : ctx.db.users.filter((u) => u.deptId === t.id && u.active && u.id !== ctx.user.id).map((u) => u.id);
      for (const r of recipients) notify(ctx.db, r, "SHARED", "문서를 공유받았습니다", `${ctx.user.name} 님이 ${safeDocTitle(doc)}를 공유했습니다`, `/documents/${doc.id}`);
    }
    activity(ctx.db, doc.id, ctx.user.id, "SHARE", `공유: ${targets.map((t) => (t.kind === "USER" ? userName(ctx.db, t.id) : ctx.db.depts.find((d) => d.id === t.id)?.name)).join(", ")} (${perm === "EDIT" ? "편집" : "열람"})`);
    audit(ctx, "SHARE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `${targets.length}명/부서에 ${perm === "EDIT" ? "편집" : "열람"} 권한` });
  } else if (b.folderId) {
    const f = ctx.db.folders.find((x) => x.id === b.folderId && !x.deletedAt);
    if (!f || !canSeeFolder(ctx.db, ctx.user, f.id)) fail(404, "NOT_FOUND", "폴더를 찾을 수 없습니다");
    for (const t of targets) {
      const s = { id: nextId(ctx.db, "sh"), docId: null, folderId: f!.id, targetKind: t.kind, targetId: t.id, perm, expiresAt, createdBy: ctx.user.id, createdAt: nowIso(), revokedAt: null } as const;
      ctx.db.shares.push({ ...s });
      created.push(s);
      if (t.kind === "USER") notify(ctx.db, t.id, "SHARED", "폴더를 공유받았습니다", `${ctx.user.name} 님이 폴더 '${f!.name}'를 공유했습니다`, `/shared`);
    }
    audit(ctx, "SHARE", { targetType: "FOLDER", targetId: f!.id, targetName: f!.name, detail: `폴더 공유 ${targets.length}건` });
  } else fail(400, "VALIDATION", "공유할 문서나 폴더를 지정해 주세요");
  return created.map((s) => toShare(ctx.db, { ...s }));
});

route("DELETE", "/shares/:id", (ctx) => {
  const s = ctx.db.shares.find((x) => x.id === ctx.params.id && !x.revokedAt);
  if (!s) fail(404, "NOT_FOUND", "공유를 찾을 수 없습니다");
  const doc = s!.docId ? ctx.db.documents.find((d) => d.id === s!.docId) : null;
  const canRevoke = s!.createdBy === ctx.user.id || ctx.user.role === "ADMIN" || (doc && doc.ownerId === ctx.user.id);
  if (!canRevoke) fail(403, "FORBIDDEN", "공유를 회수할 권한이 없습니다");
  s!.revokedAt = nowIso();
  if (doc) activity(ctx.db, doc.id, ctx.user.id, "SHARE", `공유 회수: ${toShare(ctx.db, s!).targetName}`);
  audit(ctx, "SHARE", { targetType: doc ? "DOCUMENT" : "FOLDER", targetId: s!.docId ?? s!.folderId, targetName: toShare(ctx.db, s!).itemName, grade: doc?.grade, detail: "공유 회수" });
  return { ok: true };
});

route(
  "GET",
  "/shares/received",
  (ctx) =>
    ctx.db.shares
      .filter(
        (s) =>
          !s.revokedAt &&
          ((s.targetKind === "USER" && s.targetId === ctx.user.id) || (s.targetKind === "DEPT" && s.targetId === ctx.user.deptId)) &&
          s.createdBy !== ctx.user.id,
      )
      .filter((s) => {
        if (!s.docId) return true;
        const d = ctx.db.documents.find((x) => x.id === s.docId);
        return !!d && !d.deletedAt;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => toShare(ctx.db, s)),
  { list: true },
);

route(
  "GET",
  "/shares/sent",
  (ctx) =>
    ctx.db.shares
      .filter((s) => !s.revokedAt && s.createdBy === ctx.user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => toShare(ctx.db, s)),
  { list: true },
);

// ---------- 검색 ----------
const PARTICLES = ["에서는", "으로는", "에게서", "에서", "으로", "에게", "까지", "부터", "보다", "처럼", "이나", "이랑", "은", "는", "이", "가", "을", "를", "의", "에", "로", "와", "과", "도", "만", "랑"];
export function normalizeTerm(t: string): string[] {
  const base = t.toLowerCase().trim();
  const out = new Set([base]);
  for (const p of PARTICLES) if (base.length > p.length + 1 && base.endsWith(p)) out.add(base.slice(0, -p.length));
  return [...out];
}
function tokenize(q: string) {
  return q.split(/\s+/).filter(Boolean).map(normalizeTerm);
}
function findMatch(text: string, variants: string[]) {
  const low = text.toLowerCase();
  const compact = low.replace(/\s+/g, "");
  for (const v of variants) {
    const i = low.indexOf(v);
    if (i >= 0) return { i, len: v.length };
    const vc = v.replace(/\s+/g, "");
    if (vc && compact.includes(vc)) return { i: -1, len: 0 };
  }
  return null;
}
function snippet(text: string, terms: string[][]) {
  const flat = text.replace(/\s+/g, " ");
  let first = -1;
  for (const vs of terms) {
    const m = findMatch(flat, vs);
    if (m && m.i >= 0 && (first < 0 || m.i < first)) first = m.i;
  }
  const start = Math.max(0, first - 30);
  let s = (start > 0 ? "…" : "") + flat.slice(start, start + 120) + (flat.length > start + 120 ? "…" : "");
  for (const vs of terms) {
    const v = [...vs].sort((a, b) => a.length - b.length).find((x) => s.toLowerCase().includes(x));
    if (!v) continue;
    const re = new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    s = s.replace(re, (m) => `[[${m}]]`);
  }
  return s;
}

route(
  "GET",
  "/search",
  (ctx) => {
    const db = ctx.db;
    const q = (ctx.query.get("q") ?? "").trim();
    const grades = ctx.query.getAll("grade");
    const cats = ctx.query.getAll("category");
    const exts = ctx.query.getAll("ext").map((e) => e.toLowerCase());
    const author = ctx.query.get("author");
    const dept = ctx.query.get("dept");
    const cf = ctx.query.get("createdFrom");
    const ct = ctx.query.get("createdTo");
    const uf = ctx.query.get("updatedFrom");
    const ut = ctx.query.get("updatedTo");
    const folderId = ctx.query.get("folderId");
    const page = Math.max(1, Number(ctx.query.get("page") ?? 1));
    const pageSize = Math.min(100, Number(ctx.query.get("pageSize") ?? 20));
    const terms = tokenize(q);
    const end = (d: string) => d + "T23:59:59.999Z";
    if (q) {
      const list = (db.recentSearches[ctx.user.id] ??= []);
      const i = list.indexOf(q);
      if (i >= 0) list.splice(i, 1);
      list.unshift(q);
      list.length = Math.min(list.length, 10);
    }
    const hits: SearchHit[] = [];
    for (const d of visibleDocs(db, ctx.user)) {
      if (grades.length && !grades.includes(d.grade)) continue;
      if (cats.length && !cats.includes(d.categoryId)) continue;
      if (exts.length && !exts.includes(d.ext)) continue;
      if (author && d.createdBy !== author && d.ownerId !== author) continue;
      if (dept && docDeptId(db, d) !== dept) continue;
      if (cf && d.createdAt < cf) continue;
      if (ct && d.createdAt > end(ct)) continue;
      if (uf && d.updatedAt < uf) continue;
      if (ut && d.updatedAt > end(ut)) continue;
      if (folderId) {
        let cur: string | null = d.folderId;
        let ok = false;
        while (cur) {
          if (cur === folderId) {
            ok = true;
            break;
          }
          cur = db.folders.find((f) => f.id === cur)?.parentId ?? null;
        }
        if (!ok) continue;
      }
      const content = d.versions[d.versions.length - 1].content;
      let nameMatch = true;
      if (terms.length) {
        let all = true;
        nameMatch = true;
        for (const vs of terms) {
          const inName = !!findMatch(d.name, vs);
          const inBody = !!findMatch(content, vs);
          if (!inName) nameMatch = false;
          if (!inName && !inBody) {
            all = false;
            break;
          }
        }
        if (!all) continue;
      }
      hits.push({ ...toSummary(db, d), snippet: terms.length ? snippet(content, terms) : content.replace(/\s+/g, " ").slice(0, 120), nameMatch });
    }
    hits.sort((a, b) => Number(b.nameMatch) - Number(a.nameMatch) || b.updatedAt.localeCompare(a.updatedAt));
    return { items: hits.slice((page - 1) * pageSize, page * pageSize), total: hits.length, page, pageSize };
  },
  { list: true },
);

route("GET", "/search/recent", (ctx) => ctx.db.recentSearches[ctx.user.id] ?? []);
route("DELETE", "/search/recent", (ctx) => {
  ctx.db.recentSearches[ctx.user.id] = [];
  return { ok: true };
});

// ---------- 홈 ----------
route(
  "GET",
  "/home",
  (ctx): HomeData => {
    const db = ctx.db;
    const u = ctx.user;
    const view = (id: string) => {
      const d = db.documents.find((x) => x.id === id);
      return d && !d.deletedAt && evaluate(db, u, d).allowed.VIEW ? toSummary(db, d) : null;
    };
    const recentViewed = (db.recentViews[u.id] ?? []).map((r) => view(r.docId)).filter((x): x is NonNullable<typeof x> => !!x).slice(0, 5);
    const recentUploaded = db.documents
      .filter((d) => d.createdBy === u.id && !d.deletedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5)
      .map((d) => toSummary(db, d));
    const sharedWithMe = db.shares
      .filter((s) => !s.revokedAt && ((s.targetKind === "USER" && s.targetId === u.id) || (s.targetKind === "DEPT" && s.targetId === u.deptId)) && s.createdBy !== u.id)
      .filter((s) => !s.expiresAt || new Date(s.expiresAt).getTime() > Date.now())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5)
      .map((s) => toShare(db, s));
    const canApprove = u.role !== "EMPLOYEE" || db.depts.some((d) => d.delegate?.userId === u.id);
    const pendingApprovals = canApprove
      ? {
          exports: db.exports
            .filter((e) => (e.status === "PENDING_MANAGER" && e.approverId === u.id) || (e.status === "PENDING_ADMIN" && u.role === "ADMIN"))
            .map((e) => toExport(db, e)),
          gradeChanges: db.gradeChanges
            .filter((g) => g.status === "PENDING" && g.approverId === u.id)
            .map((g) => ({ id: g.id, docId: g.docId, docName: db.documents.find((d) => d.id === g.docId)?.name ?? "", fromGrade: g.fromGrade, toGrade: g.toGrade, reason: g.reason, requesterName: userName(db, g.by), approverId: g.approverId ?? "", status: "PENDING" as const, createdAt: g.at })),
        }
      : null;
    const myExports = db.exports.filter((e) => e.requesterId === u.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map((e) => toExport(db, e));
    const unreadNotifications = db.notifications
      .filter((n) => n.userId === u.id && !n.read)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5)
      .map(({ userId: _u, ...n }) => n); // eslint-disable-line @typescript-eslint/no-unused-vars
    return { recentViewed, recentUploaded, sharedWithMe, pendingApprovals, myExports, unreadNotifications };
  },
  { list: true },
);

// ---------- 알림 ----------
route(
  "GET",
  "/notifications",
  (ctx) => {
    const list = ctx.db.notifications.filter((n) => n.userId === ctx.user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      items: list.slice(0, 100).map(({ userId: _u, ...n }) => n), // eslint-disable-line @typescript-eslint/no-unused-vars
      unread: list.filter((n) => !n.read).length,
    };
  },
  { list: true },
);
route("GET", "/notifications/unread-count", (ctx) => ({ unread: ctx.db.notifications.filter((n) => n.userId === ctx.user.id && !n.read).length }));
route("POST", "/notifications/:id/read", (ctx) => {
  const n = ctx.db.notifications.find((x) => x.id === ctx.params.id && x.userId === ctx.user.id);
  if (!n) fail(404, "NOT_FOUND", "알림을 찾을 수 없습니다");
  n!.read = true;
  return { ok: true };
});
route("POST", "/notifications/read-all", (ctx) => {
  for (const n of ctx.db.notifications) if (n.userId === ctx.user.id) n.read = true;
  return { ok: true };
});
route("GET", "/notifications/settings", (ctx) => ctx.db.notificationSettings[ctx.user.id]);
route("PUT", "/notifications/settings", async (ctx) => {
  const b = (await ctx.body()) as NotificationSettings;
  const cur = ctx.db.notificationSettings[ctx.user.id];
  for (const k of Object.keys(cur) as (keyof NotificationSettings)[]) {
    if (b[k]) cur[k] = { inApp: !!b[k].inApp, email: !!b[k].email };
  }
  return cur;
});

// ---------- 결재(반출·등급) 공통 조회에 쓰는 승인자 미리보기 ----------
route("GET", "/exports/approver", (ctx) => {
  const a = resolveApprover(ctx.db, ctx.user);
  return a ? { id: a.id, name: a.name, deptName: ctx.db.depts.find((d) => d.id === a.deptId)?.name ?? "", title: a.title } : null;
});

export const _unused = { nextId, notify, nowIso, activity, audit };
