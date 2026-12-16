/**
 * 권한 판정 (mock 서버 측). 목록·검색·미리보기·다운로드·공유 링크가 모두 이 함수 하나를 씁니다.
 * 판정 = 등급 × 업무 분류 × 사용자의 부서·역할(권한 매트릭스) + 문서별 허용/제외 + 개별 공유 + 소유자
 */
import type { Action, Grade, PermLevel } from "@/lib/api/types";
import { GRADE_LABEL } from "@/lib/api/types";
import type { Db, DbDocument, DbUser } from "./seed";

const LEVEL_RANK: Record<PermLevel, number> = { NONE: 0, VIEW: 1, EDIT: 2 };
const maxLevel = (a: PermLevel, b: PermLevel): PermLevel => (LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b);

export interface Decision {
  allowed: Record<Action, boolean>;
  level: PermLevel;
  reasons: string[];
  denyReasons: Partial<Record<Action, string>>;
}

export function matrixLevel(db: Db, user: DbUser, categoryId: string, grade: Grade): { level: PermLevel; reasons: string[] } {
  if (grade === "SECRET") return { level: "NONE", reasons: ["기밀 등급은 권한 매트릭스를 적용하지 않고 문서별 지정으로만 열람합니다"] };
  const rows = [`dept:${user.deptId}`, `role:${user.role}`];
  let level: PermLevel = "NONE";
  const reasons: string[] = [];
  for (const key of rows) {
    const v = db.policy.matrix[key]?.[categoryId]?.[grade] ?? "NONE";
    const label = db.policy.matrixRows.find((r) => r.key === key)?.label ?? key;
    const cat = db.categories.find((c) => c.id === categoryId)?.name ?? categoryId;
    reasons.push(`권한 매트릭스 [${label}] × [${cat} · ${GRADE_LABEL[grade]}] = ${v === "NONE" ? "없음" : v === "VIEW" ? "열람" : "편집"}`);
    level = maxLevel(level, v);
  }
  return { level, reasons };
}

export function activeSharesFor(db: Db, user: DbUser, doc: DbDocument) {
  const now = Date.now();
  const folderChain = folderAncestors(db, doc.folderId);
  return db.shares.filter(
    (s) =>
      !s.revokedAt &&
      (!s.expiresAt || new Date(s.expiresAt).getTime() > now) &&
      (s.docId === doc.id || (s.folderId && folderChain.includes(s.folderId))) &&
      ((s.targetKind === "USER" && s.targetId === user.id) || (s.targetKind === "DEPT" && s.targetId === user.deptId)),
  );
}

export function folderAncestors(db: Db, folderId: string | null): string[] {
  const out: string[] = [];
  let cur = folderId;
  let guard = 0;
  while (cur && guard++ < 50) {
    out.push(cur);
    cur = db.folders.find((f) => f.id === cur)?.parentId ?? null;
  }
  return out;
}

export function evaluate(db: Db, user: DbUser, doc: DbDocument): Decision {
  const reasons: string[] = [];
  const denyReasons: Partial<Record<Action, string>> = {};
  const folder = db.folders.find((f) => f.id === doc.folderId);
  const gp = db.policy.gradePolicies[doc.grade];
  let level: PermLevel = "NONE";
  const isOwner = doc.ownerId === user.id;

  if (!user.active) {
    reasons.push("비활성 사용자");
  } else if (doc.deletedAt) {
    reasons.push("휴지통에 있는 문서");
    if (isOwner || user.role === "ADMIN") level = "VIEW";
  } else {
    if (isOwner) {
      level = "EDIT";
      reasons.push("문서 소유자입니다 → 편집");
    }
    // 문서별 제외
    const denied = doc.acl.find(
      (a) => a.effect === "DENY" && ((a.kind === "USER" && a.id === user.id) || (a.kind === "DEPT" && a.id === user.deptId)),
    );
    if (denied && !isOwner) {
      reasons.push(`문서별 제외 규칙(${denied.kind === "USER" ? "사용자" : "부서"})에 해당 → 없음`);
      return finalize("NONE");
    }
    // 공간 규칙
    if (folder?.space === "MY" && !isOwner) {
      reasons.push("다른 사람의 '내 문서' 공간 → 매트릭스 미적용 (공유·문서별 허용만 인정)");
    } else if (!isOwner) {
      const m = matrixLevel(db, user, doc.categoryId, doc.grade);
      reasons.push(...m.reasons);
      level = maxLevel(level, m.level);
    }
    // 문서별 허용
    for (const a of doc.acl.filter((x) => x.effect === "ALLOW")) {
      if ((a.kind === "USER" && a.id === user.id) || (a.kind === "DEPT" && a.id === user.deptId)) {
        reasons.push(`문서별 허용 규칙(${a.kind === "USER" ? "사용자" : "부서"}) → ${a.perm === "EDIT" ? "편집" : "열람"}`);
        level = maxLevel(level, a.perm);
      }
    }
    // 개별 공유 (기밀은 공유로 권한이 생기지 않음)
    if (doc.grade !== "SECRET") {
      for (const s of activeSharesFor(db, user, doc)) {
        reasons.push(`개별 공유(${s.targetKind === "USER" ? "나에게" : "내 부서에"}) → ${s.perm === "EDIT" ? "편집" : "열람"}`);
        level = maxLevel(level, s.perm);
      }
    }
  }
  return finalize(level);

  function finalize(lv: PermLevel): Decision {
    const canView = lv !== "NONE" && !doc.deletedAt;
    const canEdit = lv === "EDIT" && !doc.deletedAt;
    let canDownload = false;
    if (canView) {
      if (gp.download === "ALL_VIEWERS") canDownload = true;
      else if (gp.download === "EDITORS") canDownload = canEdit;
      else canDownload = isOwner;
      if (!canDownload) denyReasons.DOWNLOAD = `${GRADE_LABEL[doc.grade]} 문서는 ${gp.download === "EDITORS" ? "편집 권한자" : "소유자"}만 다운로드할 수 있습니다`;
    }
    let canShare = false;
    if (canView) {
      if (gp.share === "NONE") denyReasons.SHARE = `${GRADE_LABEL[doc.grade]} 문서는 공유할 수 없습니다`;
      else if (gp.share === "PERMITTED_ONLY") {
        canShare = canEdit;
        if (!canShare) denyReasons.SHARE = `${GRADE_LABEL[doc.grade]} 문서는 편집 권한자만 권한자에게 공유할 수 있습니다`;
      } else canShare = true;
    }
    let canExport = false;
    if (canView) {
      if (gp.export === "APPROVAL") canExport = true;
      else {
        canExport = user.exportEligible;
        if (!canExport) denyReasons.EXPORT = `${GRADE_LABEL[doc.grade]} 문서는 지정된 반출 신청 자격자만 신청할 수 있습니다`;
      }
    }
    const canDelete = canEdit && !doc.legalHold;
    if (canEdit && doc.legalHold) denyReasons.DELETE = "법정 보존 대상 문서는 삭제할 수 없습니다";
    if (!canEdit && canView) {
      denyReasons.EDIT = "편집 권한이 없습니다";
      denyReasons.DELETE = denyReasons.DELETE ?? "편집 권한이 없습니다";
    }
    if (lv === "NONE") reasons.push("최종 판정: 권한 없음 (목록·검색에 노출되지 않음)");
    else reasons.push(`최종 판정: ${lv === "EDIT" ? "편집" : "열람"} 권한`);
    return {
      level: lv,
      reasons,
      denyReasons,
      allowed: {
        LIST: canView,
        VIEW: canView,
        DOWNLOAD: canDownload,
        EDIT: canEdit,
        SHARE: canShare,
        EXPORT: canExport,
        DELETE: canDelete,
      },
    };
  }
}

export const can = (db: Db, user: DbUser, doc: DbDocument, action: Action) => evaluate(db, user, doc).allowed[action];

/** 대상(사용자/부서)이 이 문서를 매트릭스상 열람할 수 있는지 — 대외비 공유 대상 검사용 */
export function targetPermitted(db: Db, doc: DbDocument, kind: "USER" | "DEPT", id: string): boolean {
  if (kind === "USER") {
    const u = db.users.find((x) => x.id === id);
    if (!u) return false;
    return matrixLevel(db, u, doc.categoryId, doc.grade).level !== "NONE";
  }
  const v = db.policy.matrix[`dept:${id}`]?.[doc.categoryId]?.[doc.grade] ?? "NONE";
  return v !== "NONE";
}

/** 폴더 쓰기 권한 (업로드, 폴더 만들기) */
export function canWriteFolder(db: Db, user: DbUser, folderId: string): boolean {
  const f = db.folders.find((x) => x.id === folderId);
  if (!f || f.deletedAt) return false;
  if (f.space === "MY") return f.ownerId === user.id;
  if (f.space === "DEPT") return f.deptId === user.deptId || user.role === "ADMIN";
  return user.role === "ADMIN" || user.role === "MANAGER" || true; // 전사 공간: 전 직원 업로드 가능(등급으로 통제)
}

/** 폴더 보기 권한 */
export function canSeeFolder(db: Db, user: DbUser, folderId: string): boolean {
  const f = db.folders.find((x) => x.id === folderId);
  if (!f || f.deletedAt) return false;
  if (f.space === "MY") {
    if (f.ownerId === user.id) return true;
    // 공유받은 폴더
    const chain = folderAncestors(db, f.id);
    return db.shares.some(
      (s) =>
        !s.revokedAt &&
        s.folderId &&
        chain.includes(s.folderId) &&
        (!s.expiresAt || new Date(s.expiresAt).getTime() > Date.now()) &&
        ((s.targetKind === "USER" && s.targetId === user.id) || (s.targetKind === "DEPT" && s.targetId === user.deptId)),
    );
  }
  return true;
}
