/**
 * mock 시드 데이터. 실제 상황을 닮도록 만듭니다.
 * - 3개 역할, 4개 등급, 7개 분류, 권한이 없어 보이지 않는 문서, 잠긴 문서, 대기 중인 결재,
 *   만료된 공유, 법정 보존 문서, 보존 기한이 지난 문서, 중복 문서, 오래된 문서, 감사 로그 1만 건
 * 화면 코드는 이 파일을 직접 가져다 쓰지 않습니다. 오직 mock API(router)만 사용합니다.
 */
import type {
  AuditAction,
  AuditLog,
  Grade,
  NotificationSettings,
  NotificationType,
  PermLevel,
  Policy,
  Role,
  Space,
} from "@/lib/api/types";

// ---------- 저장 구조 (서버 내부 표현) ----------
export interface DbUser {
  id: string;
  empNo: string;
  loginId: string;
  name: string;
  deptId: string;
  role: Role;
  title: string;
  email: string;
  phone?: string;
  active: boolean;
  exportEligible: boolean;
  mustChangePassword: boolean;
  password: string; // mock 전용(실제 백엔드는 해시 저장)
  createdAt: string;
  failedLogins: number;
  lockedUntil: string | null;
}
export interface DbDept {
  id: string;
  name: string;
  parentId: string | null;
  headId: string | null;
  delegate: { userId: string; from: string; to: string } | null;
}
export interface DbCategory {
  id: string;
  name: string;
  active: boolean;
}
export interface DbFolder {
  id: string;
  name: string;
  parentId: string | null;
  space: Space;
  ownerId: string | null; // MY 공간
  deptId: string | null; // DEPT 공간
  defaultGrade: Grade | null;
  defaultCategoryId: string | null;
  deletedAt: string | null;
}
export interface DbAcl {
  kind: "USER" | "DEPT";
  id: string;
  effect: "ALLOW" | "DENY";
  perm: "VIEW" | "EDIT";
}
export interface DbVersion {
  no: number;
  size: number;
  updatedBy: string;
  at: string;
  memo: string;
  contentHash: string;
  content: string;
}
export interface DbDocument {
  id: string;
  name: string;
  ext: string;
  folderId: string;
  grade: Grade;
  categoryId: string;
  ownerId: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  versions: DbVersion[];
  lock: { userId: string; since: string } | null;
  legalHold: boolean;
  retentionUntil: string | null;
  acl: DbAcl[];
  deletedAt: string | null;
  deletedBy: string | null;
  lastViewedAt: string | null;
  previewFails?: boolean;
  reviewKeepUntil?: string | null;
}
export interface DbShare {
  id: string;
  docId: string | null;
  folderId: string | null;
  targetKind: "USER" | "DEPT";
  targetId: string;
  perm: "VIEW" | "EDIT";
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
}
export interface DbExport {
  id: string;
  requesterId: string;
  docs: { docId: string; version: number; name: string; ext: string; grade: Grade; snapshot: DbVersion }[];
  recipient: string;
  purpose: string;
  method: string;
  reason: string;
  status: "PENDING_MANAGER" | "PENDING_ADMIN" | "APPROVED" | "REJECTED" | "EXPIRED";
  approverId: string | null;
  createdAt: string;
  history: { at: string; by: string; action: string; comment?: string }[];
  rejectReason: string | null;
  downloadExpiresAt: string | null;
  maxDownloads: number;
  downloadCount: number;
  needsAdmin: boolean;
}
export interface DbGradeChange {
  id: string;
  docId: string;
  at: string;
  by: string;
  fromGrade: Grade;
  toGrade: Grade;
  fromCategory?: string;
  toCategory?: string;
  reason: string;
  status: "APPLIED" | "PENDING" | "APPROVED" | "REJECTED";
  approverId: string | null;
}
export interface DbNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}
export interface DbActivity {
  id: string;
  docId: string;
  at: string;
  userId: string;
  type: string;
  detail: string;
}
export interface DbReview {
  id: string;
  docId: string;
  ownerId: string;
  reason: "DUPLICATE" | "STALE" | "EXPIRED";
  status: "PENDING" | "KEEP" | "DELETE";
  createdAt: string;
}
export interface DbUpload {
  id: string;
  userId: string;
  req: import("@/lib/api/types").UploadInitRequest;
  chunkSize: number;
  received: number;
  totalChunks: number;
  createdAt: string;
  failedOnce: boolean;
}
export interface Db {
  users: DbUser[];
  depts: DbDept[];
  categories: DbCategory[];
  folders: DbFolder[];
  documents: DbDocument[];
  shares: DbShare[];
  exports: DbExport[];
  gradeChanges: DbGradeChange[];
  notifications: DbNotification[];
  notificationSettings: Record<string, NotificationSettings>;
  activities: DbActivity[];
  audit: AuditLog[];
  reviews: DbReview[];
  uploads: DbUpload[];
  policy: Policy;
  sessions: Record<string, { userId: string; lastActive: number; expired?: boolean }>;
  downloadTickets: Record<string, { userId: string; docId: string; version: number; exportId?: string; expiresAt: number }>;
  recentSearches: Record<string, string[]>;
  recentViews: Record<string, { docId: string; at: string }[]>;
  storageCapacityBytes: number;
  seq: number;
}

// ---------- 유틸 ----------
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const DAY = 86400000;

export function simpleHash(s: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return "h" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

export const MOCK_PASSWORD = "Msgas!2026";

export function defaultNotificationSettings(): NotificationSettings {
  const types: NotificationType[] = [
    "APPROVAL_REQUEST",
    "APPROVAL_RESULT",
    "EDIT_REQUEST",
    "SHARED",
    "NEW_VERSION",
    "GRADE_APPROVAL_REQUEST",
    "RETENTION_DUE",
    "REVIEW_REQUEST",
  ];
  return Object.fromEntries(types.map((t) => [t, { inApp: true, email: t === "APPROVAL_REQUEST" }])) as NotificationSettings;
}

// ---------- 시드 ----------
export function createSeed(): Db {
  const now = Date.now();
  const r = rng(20261216);
  const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length)];
  const iso = (t: number) => new Date(t).toISOString();
  const daysAgo = (d: number) => iso(now - d * DAY);

  const depts: DbDept[] = [
    { id: "d-root", name: "MS가스", parentId: null, headId: null, delegate: null },
    { id: "d-mgmt", name: "경영지원본부", parentId: "d-root", headId: "u-mgmt-head", delegate: null },
    { id: "d-hr", name: "인사총무팀", parentId: "d-mgmt", headId: "u-mgr-hr", delegate: null },
    { id: "d-fin", name: "재무회계팀", parentId: "d-mgmt", headId: "u-mgr-fin", delegate: null },
    { id: "d-strat", name: "경영기획팀", parentId: "d-mgmt", headId: "u-mgr-strat", delegate: null },
    { id: "d-sec", name: "정보보안팀", parentId: "d-mgmt", headId: "u-admin", delegate: null },
    { id: "d-sales-hq", name: "영업본부", parentId: "d-root", headId: "u-sales-head", delegate: null },
    { id: "d-sales1", name: "영업1팀", parentId: "d-sales-hq", headId: "u-mgr-sales1", delegate: null },
    { id: "d-sales2", name: "영업2팀", parentId: "d-sales-hq", headId: "u-mgr-sales2", delegate: null },
    { id: "d-safety-hq", name: "안전기술본부", parentId: "d-root", headId: "u-safety-head", delegate: null },
    { id: "d-safety", name: "안전관리팀", parentId: "d-safety-hq", headId: "u-mgr-safety", delegate: null },
    { id: "d-fac", name: "시설검사팀", parentId: "d-safety-hq", headId: "u-mgr-fac", delegate: null },
    { id: "d-legal", name: "인허가법무팀", parentId: "d-safety-hq", headId: "u-mgr-legal", delegate: null },
  ];

  let empSeq = 202001;
  const mkUser = (
    id: string,
    loginId: string,
    name: string,
    deptId: string,
    role: Role,
    title: string,
    extra: Partial<DbUser> = {},
  ): DbUser => ({
    id,
    empNo: String(empSeq++),
    loginId,
    name,
    deptId,
    role,
    title,
    email: `${loginId}@msgas.example`,
    phone: `010-${String(1000 + Math.floor(r() * 8999))}-${String(1000 + Math.floor(r() * 8999))}`,
    active: true,
    exportEligible: false,
    mustChangePassword: false,
    password: MOCK_PASSWORD,
    createdAt: daysAgo(400),
    failedLogins: 0,
    lockedUntil: null,
    ...extra,
  });

  const users: DbUser[] = [
    mkUser("u-admin", "admin", "한보안", "d-sec", "ADMIN", "보안담당 팀장", { exportEligible: true }),
    mkUser("u-admin2", "itadmin", "오정민", "d-sec", "ADMIN", "IT 담당"),
    mkUser("u-mgmt-head", "mgmthead", "서경훈", "d-mgmt", "MANAGER", "본부장", { exportEligible: true }),
    mkUser("u-mgr-hr", "mgr03", "정미경", "d-hr", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-hr01", "hr01", "송하늘", "d-hr", "EMPLOYEE", "대리"),
    mkUser("u-mgr-fin", "mgr04", "임재현", "d-fin", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-fin01", "fin01", "조은비", "d-fin", "EMPLOYEE", "과장", { exportEligible: true }),
    mkUser("u-mgr-strat", "mgr05", "문지호", "d-strat", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-strat01", "strat01", "배수아", "d-strat", "EMPLOYEE", "대리"),
    mkUser("u-sales-head", "saleshead", "강태식", "d-sales-hq", "MANAGER", "본부장", { exportEligible: true }),
    mkUser("u-mgr-sales1", "mgr01", "최영호", "d-sales1", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-emp01", "emp01", "김민준", "d-sales1", "EMPLOYEE", "대리"),
    mkUser("u-emp02", "emp02", "이서연", "d-sales1", "EMPLOYEE", "과장", { exportEligible: true }),
    mkUser("u-emp03", "emp03", "박지훈", "d-sales1", "EMPLOYEE", "사원"),
    mkUser("u-mgr-sales2", "mgr02", "윤성민", "d-sales2", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-emp04", "emp04", "정다은", "d-sales2", "EMPLOYEE", "대리"),
    mkUser("u-safety-head", "safetyhead", "노승철", "d-safety-hq", "MANAGER", "본부장", { exportEligible: true }),
    mkUser("u-mgr-safety", "mgr06", "홍기범", "d-safety", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-safety01", "safety01", "신동욱", "d-safety", "EMPLOYEE", "과장"),
    mkUser("u-mgr-fac", "mgr07", "류재석", "d-fac", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-fac01", "fac01", "장우진", "d-fac", "EMPLOYEE", "대리"),
    mkUser("u-mgr-legal", "mgr08", "백지은", "d-legal", "MANAGER", "팀장", { exportEligible: true }),
    mkUser("u-legal01", "legal01", "권나래", "d-legal", "EMPLOYEE", "대리"),
    mkUser("u-newbie", "newbie", "이신입", "d-sales1", "EMPLOYEE", "사원", { mustChangePassword: true, createdAt: daysAgo(1) }),
    mkUser("u-retired", "retired01", "김퇴사", "d-sales2", "EMPLOYEE", "대리", { active: false }),
  ];

  const categories: DbCategory[] = [
    { id: "c-mgmt", name: "경영·전략", active: true },
    { id: "c-hr", name: "인사·급여", active: true },
    { id: "c-fin", name: "재무·회계", active: true },
    { id: "c-sales", name: "영업·거래처", active: true },
    { id: "c-safety", name: "안전·시설·검사", active: true },
    { id: "c-legal", name: "인허가·법무", active: true },
    { id: "c-admin", name: "일반 행정", active: true },
  ];

  // ---- 권한 매트릭스 (기본값 안) ----
  const matrixRows = [
    ...depts.filter((d) => d.id !== "d-root").map((d) => ({ key: `dept:${d.id}`, label: d.name })),
    { key: "role:MANAGER", label: "역할: 부서장(전 부서 공통)" },
    { key: "role:ADMIN", label: "역할: 관리자" },
  ];
  const matrix: Policy["matrix"] = {};
  const base = (): Record<string, Partial<Record<Grade, PermLevel>>> =>
    Object.fromEntries(categories.map((c) => [c.id, { PUBLIC: "VIEW", INTERNAL: "VIEW", CONFIDENTIAL: "NONE" }]));
  for (const row of matrixRows) matrix[row.key] = row.key.startsWith("dept:") ? base() : {};
  const grant = (row: string, cat: string, levels: Partial<Record<Grade, PermLevel>>) => {
    matrix[row][cat] = { ...(matrix[row][cat] ?? {}), ...levels };
  };
  const ALL_EDIT = { PUBLIC: "EDIT", INTERNAL: "EDIT", CONFIDENTIAL: "EDIT" } as const;
  grant("dept:d-hr", "c-hr", ALL_EDIT);
  grant("dept:d-hr", "c-admin", ALL_EDIT);
  grant("dept:d-fin", "c-fin", ALL_EDIT);
  grant("dept:d-fin", "c-mgmt", { CONFIDENTIAL: "VIEW" });
  grant("dept:d-strat", "c-mgmt", ALL_EDIT);
  grant("dept:d-strat", "c-fin", { CONFIDENTIAL: "VIEW" });
  grant("dept:d-mgmt", "c-mgmt", ALL_EDIT);
  grant("dept:d-mgmt", "c-hr", ALL_EDIT);
  grant("dept:d-mgmt", "c-fin", ALL_EDIT);
  grant("dept:d-sec", "c-admin", ALL_EDIT);
  grant("dept:d-sales-hq", "c-sales", ALL_EDIT);
  grant("dept:d-sales1", "c-sales", ALL_EDIT);
  grant("dept:d-sales2", "c-sales", { PUBLIC: "EDIT", INTERNAL: "EDIT", CONFIDENTIAL: "VIEW" });
  grant("dept:d-safety-hq", "c-safety", ALL_EDIT);
  grant("dept:d-safety", "c-safety", ALL_EDIT);
  grant("dept:d-fac", "c-safety", ALL_EDIT);
  grant("dept:d-legal", "c-legal", ALL_EDIT);
  grant("dept:d-legal", "c-safety", { CONFIDENTIAL: "VIEW" });
  for (const c of categories) grant("role:ADMIN", c.id, { CONFIDENTIAL: "VIEW" });

  const policy: Policy = {
    gradePolicies: {
      PUBLIC: { download: "ALL_VIEWERS", share: "ALL", export: "APPROVAL" },
      INTERNAL: { download: "ALL_VIEWERS", share: "ALL", export: "APPROVAL" },
      CONFIDENTIAL: { download: "EDITORS", share: "PERMITTED_ONLY", export: "ELIGIBLE_APPROVAL" },
      SECRET: { download: "EDITORS", share: "NONE", export: "ELIGIBLE_ADMIN_APPROVAL" },
    },
    matrixRows,
    matrix,
    allowedExtensions: ["pdf", "hwp", "hwpx", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "png", "jpg", "jpeg", "gif", "zip", "dwg"],
    maxFileSizeMB: 2048,
    retentionYearsByCategory: { "c-mgmt": 10, "c-hr": 5, "c-fin": 5, "c-sales": 5, "c-safety": 10, "c-legal": 10, "c-admin": 3 },
    trashRetentionDays: 30,
    exportDownloadDays: 7,
    exportMaxDownloads: 3,
    sessionTimeoutMin: 30,
    staleDays: 365,
    storageWarnPercent: 80,
  };

  // ---- 폴더 ----
  const folders: DbFolder[] = [];
  const mkFolder = (id: string, name: string, parentId: string | null, space: Space, extra: Partial<DbFolder> = {}) => {
    const f: DbFolder = {
      id,
      name,
      parentId,
      space,
      ownerId: null,
      deptId: null,
      defaultGrade: null,
      defaultCategoryId: null,
      deletedAt: null,
      ...extra,
    };
    folders.push(f);
    return f;
  };
  // 부서 공간 루트 (부서마다 1개)
  for (const d of depts) {
    if (d.id === "d-root") continue;
    mkFolder(`f-dept-${d.id}`, d.name, null, "DEPT", { deptId: d.id });
  }
  // 전사 공간
  mkFolder("f-co-notice", "전사 공지·규정", null, "COMPANY", { defaultGrade: "INTERNAL", defaultCategoryId: "c-admin" });
  mkFolder("f-co-forms", "공통 서식", null, "COMPANY", { defaultGrade: "PUBLIC", defaultCategoryId: "c-admin" });
  mkFolder("f-co-safety", "안전 매뉴얼", null, "COMPANY", { defaultGrade: "INTERNAL", defaultCategoryId: "c-safety" });
  // 영업1팀 하위
  mkFolder("f-s1-contract", "거래처 계약", "f-dept-d-sales1", "DEPT", { deptId: "d-sales1", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-sales" });
  mkFolder("f-s1-contract-2026", "2026 계약", "f-s1-contract", "DEPT", { deptId: "d-sales1", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-sales" });
  mkFolder("f-s1-contract-2025", "2025 계약", "f-s1-contract", "DEPT", { deptId: "d-sales1", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-sales" });
  mkFolder("f-s1-report", "영업 보고", "f-dept-d-sales1", "DEPT", { deptId: "d-sales1", defaultGrade: "INTERNAL", defaultCategoryId: "c-sales" });
  mkFolder("f-s1-archive", "보관함", "f-dept-d-sales1", "DEPT", { deptId: "d-sales1" });
  mkFolder("f-s2-main", "영업2팀 업무", "f-dept-d-sales2", "DEPT", { deptId: "d-sales2", defaultGrade: "INTERNAL", defaultCategoryId: "c-sales" });
  mkFolder("f-hr-pay", "급여", "f-dept-d-hr", "DEPT", { deptId: "d-hr", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-hr" });
  mkFolder("f-hr-rules", "인사 규정", "f-dept-d-hr", "DEPT", { deptId: "d-hr", defaultGrade: "INTERNAL", defaultCategoryId: "c-hr" });
  mkFolder("f-fin-tax", "세무", "f-dept-d-fin", "DEPT", { deptId: "d-fin", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-fin" });
  mkFolder("f-strat-plan", "경영 계획", "f-dept-d-strat", "DEPT", { deptId: "d-strat", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-mgmt" });
  mkFolder("f-fac-insp", "정기 검사", "f-dept-d-fac", "DEPT", { deptId: "d-fac", defaultGrade: "INTERNAL", defaultCategoryId: "c-safety" });
  mkFolder("f-safety-rec", "검사 기록", "f-dept-d-safety", "DEPT", { deptId: "d-safety", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-safety" });
  mkFolder("f-legal-permit", "인허가", "f-dept-d-legal", "DEPT", { deptId: "d-legal", defaultGrade: "CONFIDENTIAL", defaultCategoryId: "c-legal" });
  // 내 문서 (사용자마다 루트)
  for (const u of users) mkFolder(`f-my-${u.id}`, "내 문서", null, "MY", { ownerId: u.id });
  mkFolder("f-my-u-emp01-work", "업무 메모", "f-my-u-emp01", "MY", { ownerId: "u-emp01" });
  mkFolder("f-my-u-emp01-grades", "등급 예시", "f-my-u-emp01", "MY", { ownerId: "u-emp01" });

  // ---- 문서 ----
  const documents: DbDocument[] = [];
  let docSeq = 1;
  const userOf = (id: string) => users.find((u) => u.id === id)!;
  const retentionFor = (cat: string, createdAt: number) =>
    iso(createdAt + (policy.retentionYearsByCategory[cat] ?? 5) * 365 * DAY);

  const mkDoc = (o: {
    id?: string;
    name: string;
    folderId: string;
    grade: Grade;
    categoryId: string;
    ownerId: string;
    content: string;
    createdDaysAgo?: number;
    updatedDaysAgo?: number;
    versions?: number;
    size?: number;
    updatedBy?: string;
    lock?: DbDocument["lock"];
    legalHold?: boolean;
    acl?: DbAcl[];
    lastViewedDaysAgo?: number | null;
    retentionUntil?: string | null;
    previewFails?: boolean;
  }): DbDocument => {
    const id = o.id ?? `doc-${String(docSeq++).padStart(4, "0")}`;
    const ext = o.name.includes(".") ? o.name.split(".").pop()!.toLowerCase() : "";
    const createdAt = now - (o.createdDaysAgo ?? 30) * DAY;
    const updatedAtT = now - (o.updatedDaysAgo ?? o.createdDaysAgo ?? 30) * DAY;
    const vcount = o.versions ?? 1;
    const size = o.size ?? Math.floor(20_000 + r() * 4_000_000);
    const versions: DbVersion[] = [];
    for (let v = 1; v <= vcount; v++) {
      const content = vcount === 1 ? o.content : `${o.content}\n\n[버전 ${v} 변경 내용] ${v === 1 ? "최초 작성" : `${v}차 수정 반영`}`;
      const at = vcount === 1 ? updatedAtT : createdAt + ((updatedAtT - createdAt) * (v - 1)) / (vcount - 1);
      versions.push({
        no: v,
        size: Math.floor(size * (0.8 + 0.2 * (v / vcount))),
        updatedBy: v === 1 ? o.ownerId : o.updatedBy ?? o.ownerId,
        at: iso(at),
        memo: v === 1 ? "최초 등록" : `${v}차 수정`,
        contentHash: simpleHash(content),
        content,
      });
    }
    const d: DbDocument = {
      id,
      name: o.name,
      ext,
      folderId: o.folderId,
      grade: o.grade,
      categoryId: o.categoryId,
      ownerId: o.ownerId,
      createdBy: o.ownerId,
      createdAt: iso(createdAt),
      updatedBy: o.updatedBy ?? o.ownerId,
      updatedAt: iso(updatedAtT),
      versions,
      lock: o.lock ?? null,
      legalHold: o.legalHold ?? false,
      retentionUntil: o.retentionUntil === undefined ? retentionFor(o.categoryId, createdAt) : o.retentionUntil,
      acl: o.acl ?? [],
      deletedAt: null,
      deletedBy: null,
      lastViewedAt:
        o.lastViewedDaysAgo === null
          ? null
          : iso(now - (o.lastViewedDaysAgo ?? Math.min(o.updatedDaysAgo ?? 10, 20)) * DAY),
      previewFails: o.previewFails,
    };
    documents.push(d);
    return d;
  };

  // 시나리오 문서 (고정 ID)
  mkDoc({
    id: "doc-contract-hanbit",
    name: "2026 LNG 공급 계약서_한빛산업.pdf",
    folderId: "f-s1-contract-2026",
    grade: "CONFIDENTIAL",
    categoryId: "c-sales",
    ownerId: "u-emp01",
    versions: 3,
    updatedBy: "u-emp02",
    content:
      "LNG 공급 계약서\n\n갑: 주식회사 MS가스\n을: 한빛산업 주식회사\n\n제1조(목적) 본 계약서는 갑이 을에게 액화천연가스(LNG)를 안정적으로 공급하기 위한 조건을 정한다.\n제2조(공급량) 월 공급량은 125,430 Nm³를 기준으로 한다.\n제3조(단가) 공급 단가는 한국가스공사 도매요금에 연동한다.\n제4조(검사) 을의 저장 설비는 고압가스 안전관리법에 따른 정기검사를 받아야 한다.",
    createdDaysAgo: 60,
    updatedDaysAgo: 3,
  });
  mkDoc({
    id: "doc-sales-weekly",
    name: "영업1팀 주간 업무 보고.docx",
    folderId: "f-s1-report",
    grade: "INTERNAL",
    categoryId: "c-sales",
    ownerId: "u-emp01",
    content: "영업1팀 주간 업무 보고\n\n1. 신규 거래처 방문: 3건 (한빛산업, 대성철강, 우리화학)\n2. 공급 계약 갱신 협의 진행\n3. 충전소 산소 공급 일정 조율\n다음 주 계획: 계약서 검토 회의",
    createdDaysAgo: 5,
    updatedDaysAgo: 1,
  });
  mkDoc({
    id: "doc-sales-pipeline",
    name: "2026 하반기 영업 실적 분석.xlsx",
    folderId: "f-s1-report",
    grade: "INTERNAL",
    categoryId: "c-sales",
    ownerId: "u-emp02",
    content: "2026 하반기 영업 실적 분석\n\n거래처별 공급량, 매출, 전년 대비 증감\n산소 32%, 질소 21%, 아르곤 12%, 수소 8%, 이산화탄소 27%\n전년 대비 +12.5% 증가",
    createdDaysAgo: 20,
    updatedDaysAgo: 2,
  });
  mkDoc({
    id: "doc-sales-pt",
    name: "신규 거래처 제안서_대성철강.pptx",
    folderId: "f-s1-report",
    grade: "INTERNAL",
    categoryId: "c-sales",
    ownerId: "u-emp03",
    content: "대성철강 산업용 가스 공급 제안\n\n1. 회사 소개: MS가스 안전·신뢰·기술혁신\n2. 공급 품목: 산소, 질소, 아르곤\n3. 공급 방식: 탱크로리, 실린더\n4. 안전 관리 체계\n5. 견적 요약",
    createdDaysAgo: 12,
    updatedDaysAgo: 4,
  });
  mkDoc({
    id: "doc-sales-memo",
    name: "거래처 통화 메모.txt",
    folderId: "f-my-u-emp01-work",
    grade: "INTERNAL",
    categoryId: "c-sales",
    ownerId: "u-emp01",
    content: "거래처 통화 메모\n- 한빛산업 구매팀장: 다음 달 공급량 10% 증량 요청\n- 대성철강: 실린더 회수 일정 확인 필요\n- 우리화학: 계약서 사본 재발송 요청",
    createdDaysAgo: 2,
    updatedDaysAgo: 0.2,
  });
  mkDoc({
    id: "doc-site-photo",
    name: "충전소 설비 사진.png",
    folderId: "f-s1-report",
    grade: "INTERNAL",
    categoryId: "c-sales",
    ownerId: "u-emp01",
    content: "충전소 설비 현장 사진 (저장 탱크, 기화기, 배관)",
    createdDaysAgo: 8,
  });
  mkDoc({
    id: "doc-hwp-plan",
    name: "충전소 정기검사 계획.hwp",
    folderId: "f-fac-insp",
    grade: "INTERNAL",
    categoryId: "c-safety",
    ownerId: "u-fac01",
    lock: { userId: "u-fac01", since: iso(now - 2 * 3600 * 1000) },
    versions: 2,
    content: "충전소 정기검사 계획\n\n1. 대상: 관내 LNG 충전소 4곳\n2. 일정: 2027년 1월 둘째 주\n3. 검사 항목: 저장탱크 안전밸브, 가스누출 감지기, 배관 두께 측정\n4. 담당: 시설검사팀",
    createdDaysAgo: 40,
    updatedDaysAgo: 6,
  });
  mkDoc({
    id: "doc-unsupported",
    name: "충전소 배관 도면.dwg",
    folderId: "f-fac-insp",
    grade: "INTERNAL",
    categoryId: "c-safety",
    ownerId: "u-fac01",
    content: "CAD 도면 (미리보기 미지원 형식)",
    createdDaysAgo: 90,
  });
  mkDoc({
    id: "doc-hr-salary",
    name: "2027 임원 급여 조정안.xlsx",
    folderId: "f-hr-pay",
    grade: "CONFIDENTIAL",
    categoryId: "c-hr",
    ownerId: "u-hr01",
    content: "2027 임원 급여 조정안 (급여조정특별안)\n\n직급별 기본급 인상률, 성과급 기준, 퇴직금 산정 기준 변경 사항\n대외 유출 금지",
    createdDaysAgo: 15,
  });
  mkDoc({
    id: "doc-hr-rule",
    name: "취업규칙 개정안.hwpx",
    folderId: "f-hr-rules",
    grade: "INTERNAL",
    categoryId: "c-hr",
    ownerId: "u-hr01",
    content: "취업규칙 개정안\n\n제12조(근무시간) 1일 8시간, 주 40시간을 원칙으로 한다.\n제20조(연차휴가) 근로기준법에 따른다.\n제35조(보안) 임직원은 회사 문서를 승인 없이 외부로 반출할 수 없다.",
    createdDaysAgo: 30,
  });
  mkDoc({
    id: "doc-secret-mna",
    name: "M&A 검토 보고서.pdf",
    folderId: "f-strat-plan",
    grade: "SECRET",
    categoryId: "c-mgmt",
    ownerId: "u-mgr-strat",
    acl: [{ kind: "USER", id: "u-mgmt-head", effect: "ALLOW", perm: "VIEW" }, { kind: "USER", id: "u-strat01", effect: "ALLOW", perm: "EDIT" }],
    content: "M&A 검토 보고서\n\n대상 회사 실사 결과, 인수 가격 범위, 시너지 분석\n극비: 지정된 인원 외 열람 금지",
    createdDaysAgo: 10,
  });
  mkDoc({
    id: "doc-strat-plan",
    name: "2027 경영 계획(안).pptx",
    folderId: "f-strat-plan",
    grade: "CONFIDENTIAL",
    categoryId: "c-mgmt",
    ownerId: "u-strat01",
    content: "2027 경영 계획(안)\n\n매출 목표, 투자 계획(수소 충전소 2곳 신설), 인력 계획",
    createdDaysAgo: 25,
  });
  mkDoc({
    id: "doc-legal-hold",
    name: "고압가스 안전관리 검사기록 2019.pdf",
    folderId: "f-safety-rec",
    grade: "CONFIDENTIAL",
    categoryId: "c-safety",
    ownerId: "u-safety01",
    legalHold: true,
    content: "고압가스 안전관리법에 따른 정기검사 기록 (2019년)\n법정 보존 대상 문서",
    createdDaysAgo: 2500,
    lastViewedDaysAgo: 400,
  });
  mkDoc({
    id: "doc-tax",
    name: "2025 법인세 신고 자료.pdf",
    folderId: "f-fin-tax",
    grade: "CONFIDENTIAL",
    categoryId: "c-fin",
    ownerId: "u-fin01",
    content: "2025 사업연도 법인세 신고 자료\n손익계산서, 세무조정계산서",
    createdDaysAgo: 200,
  });
  mkDoc({
    id: "doc-permit",
    name: "고압가스 제조 허가증 사본.pdf",
    folderId: "f-legal-permit",
    grade: "CONFIDENTIAL",
    categoryId: "c-legal",
    ownerId: "u-legal01",
    content: "고압가스 제조 허가증 사본 (허가번호 2019-가-0012)",
    createdDaysAgo: 300,
  });
  mkDoc({
    id: "doc-notice",
    name: "문서 보안 지침.pdf",
    folderId: "f-co-notice",
    grade: "INTERNAL",
    categoryId: "c-admin",
    ownerId: "u-admin",
    content: "문서 보안 지침\n\n1. 모든 업무 문서는 문서 센터에 저장한다.\n2. 등급을 반드시 지정한다.\n3. 외부 반출은 승인 후에만 가능하다.",
    createdDaysAgo: 50,
  });
  mkDoc({
    id: "doc-form",
    name: "출장 신청서 양식.docx",
    folderId: "f-co-forms",
    grade: "PUBLIC",
    categoryId: "c-admin",
    ownerId: "u-hr01",
    content: "출장 신청서 양식\n성명, 부서, 출장지, 기간, 목적",
    createdDaysAgo: 365,
  });
  mkDoc({
    id: "doc-manual",
    name: "가스 누출 비상 대응 매뉴얼.pdf",
    folderId: "f-co-safety",
    grade: "INTERNAL",
    categoryId: "c-safety",
    ownerId: "u-mgr-safety",
    content: "가스 누출 비상 대응 매뉴얼\n1. 즉시 밸브 차단\n2. 환기\n3. 119 신고\n4. 안전관리팀 보고",
    createdDaysAgo: 100,
  });
  // 중복 문서 3개 (내용 동일, 위치 다름)
  const dupContent = "가스 안전 교육 자료 2026\n\n1. 고압가스의 위험성\n2. 보호구 착용\n3. 누출 시 대응 절차";
  mkDoc({ id: "doc-dup-1", name: "가스 안전 교육 자료.pdf", folderId: "f-co-safety", grade: "INTERNAL", categoryId: "c-safety", ownerId: "u-mgr-safety", content: dupContent, createdDaysAgo: 80 });
  mkDoc({ id: "doc-dup-2", name: "안전교육자료(복사본).pdf", folderId: "f-s1-archive", grade: "INTERNAL", categoryId: "c-safety", ownerId: "u-emp01", content: dupContent, createdDaysAgo: 70 });
  mkDoc({ id: "doc-dup-3", name: "가스 안전 교육 자료.pdf", folderId: "f-my-u-emp03", grade: "INTERNAL", categoryId: "c-safety", ownerId: "u-emp03", content: dupContent, createdDaysAgo: 60 });
  // 오래된 문서(열람 없음)
  mkDoc({ id: "doc-stale-1", name: "2022 거래처 방문 일지.docx", folderId: "f-s1-archive", grade: "INTERNAL", categoryId: "c-sales", ownerId: "u-emp01", content: "2022년 거래처 방문 일지", createdDaysAgo: 1400, lastViewedDaysAgo: 700 });
  mkDoc({ id: "doc-stale-2", name: "구 단가표 2021.xlsx", folderId: "f-s1-archive", grade: "INTERNAL", categoryId: "c-sales", ownerId: "u-emp02", content: "2021년 가스 단가표", createdDaysAgo: 1800, lastViewedDaysAgo: 900 });
  // 보존 기한 경과 문서
  mkDoc({ id: "doc-expired-1", name: "2019 사무용품 구매 내역.xlsx", folderId: "f-dept-d-hr", grade: "INTERNAL", categoryId: "c-admin", ownerId: "u-hr01", content: "2019 사무용품 구매 내역", createdDaysAgo: 2400, lastViewedDaysAgo: 1500 });
  mkDoc({ id: "doc-expired-2", name: "2020 회의실 예약 대장.xlsx", folderId: "f-dept-d-hr", grade: "PUBLIC", categoryId: "c-admin", ownerId: "u-hr01", content: "2020 회의실 예약 대장", createdDaysAgo: 2000, lastViewedDaysAgo: 1200 });
  mkDoc({ id: "doc-expired-3", name: "2018 영업 판촉물 목록.docx", folderId: "f-s1-archive", grade: "INTERNAL", categoryId: "c-admin", ownerId: "u-emp02", content: "2018 판촉물 목록", createdDaysAgo: 2900, lastViewedDaysAgo: 2000 });
  // 미리보기 형식 표본
  mkDoc({ id: "doc-docx", name: "안전 점검 결과 보고서.docx", folderId: "f-dept-d-safety", grade: "INTERNAL", categoryId: "c-safety", ownerId: "u-safety01", content: "안전 점검 결과 보고서\n\n점검 일자: 2026-11-20\n점검 결과: 적합\n조치 사항: 압력계 교체 1건", createdDaysAgo: 26 });
  mkDoc({ id: "doc-jpg", name: "저장탱크 점검 사진.jpg", folderId: "f-dept-d-safety", grade: "INTERNAL", categoryId: "c-safety", ownerId: "u-safety01", content: "저장탱크 외관 점검 사진", createdDaysAgo: 26 });
  mkDoc({ id: "doc-zip", name: "현장 사진 모음.zip", folderId: "f-dept-d-safety", grade: "INTERNAL", categoryId: "c-safety", ownerId: "u-safety01", content: "압축 파일", createdDaysAgo: 26 });
  // 등급 4종 예시 (내 문서)
  mkDoc({ id: "doc-g-public", name: "회사 소개 자료.pdf", folderId: "f-my-u-emp01-grades", grade: "PUBLIC", categoryId: "c-admin", ownerId: "u-emp01", content: "MS가스 회사 소개", createdDaysAgo: 9 });
  mkDoc({ id: "doc-g-internal", name: "팀 회의록.docx", folderId: "f-my-u-emp01-grades", grade: "INTERNAL", categoryId: "c-sales", ownerId: "u-emp01", content: "영업1팀 회의록", createdDaysAgo: 8 });
  mkDoc({ id: "doc-g-conf", name: "거래처 단가표.xlsx", folderId: "f-my-u-emp01-grades", grade: "CONFIDENTIAL", categoryId: "c-sales", ownerId: "u-emp01", content: "거래처별 공급 단가", createdDaysAgo: 7 });
  mkDoc({ id: "doc-g-secret", name: "입찰 전략.docx", folderId: "f-my-u-emp01-grades", grade: "SECRET", categoryId: "c-sales", ownerId: "u-emp01", content: "공공 입찰 전략", createdDaysAgo: 6 });
  // 영업2팀 문서
  mkDoc({ id: "doc-s2-plan", name: "영업2팀 연간 계획.docx", folderId: "f-s2-main", grade: "INTERNAL", categoryId: "c-sales", ownerId: "u-emp04", content: "영업2팀 연간 계획\n수소 충전소 거래처 확대", createdDaysAgo: 14 });

  // 500건 폴더 (대용량 목록 확인용)
  const clients = ["한빛산업", "대성철강", "우리화학", "동방에너지", "서해조선", "한결반도체", "청솔식품", "미래제약", "태양금속", "누리물산", "삼진정밀", "고려유리"];
  const kinds = ["공급 계약서", "단가 합의서", "납품 확인서", "견적서", "거래 조건 변경 합의서", "안전관리 협약서"];
  const exts = ["pdf", "hwp", "docx", "xlsx", "pdf", "pdf"];
  const salesUsers = ["u-emp01", "u-emp02", "u-emp03", "u-mgr-sales1"];
  for (let i = 0; i < 500; i++) {
    const client = clients[i % clients.length];
    const kind = kinds[Math.floor(r() * kinds.length)];
    const ext = exts[kinds.indexOf(kind)];
    const createdDaysAgo = 5 + Math.floor(r() * 330);
    mkDoc({
      name: `${String(i + 1).padStart(3, "0")}_${client}_${kind}.${ext}`,
      folderId: "f-s1-contract-2026",
      grade: r() < 0.7 ? "CONFIDENTIAL" : "INTERNAL",
      categoryId: "c-sales",
      ownerId: pick(salesUsers),
      updatedBy: pick(salesUsers),
      content: `${client} ${kind}\n\n계약 번호 S-2026-${1000 + i}\n공급 품목: ${pick(["산소", "질소", "아르곤", "수소", "이산화탄소", "LNG"])}\n공급 기간: 2026.01.01 ~ 2026.12.31`,
      createdDaysAgo,
      updatedDaysAgo: Math.max(1, createdDaysAgo - Math.floor(r() * createdDaysAgo)),
    });
  }
  // 그 밖의 부서 문서 (분포를 만들기 위해)
  const extra: [string, string, string, Grade][] = [
    ["f-dept-d-hr", "c-hr", "u-hr01", "INTERNAL"],
    ["f-hr-pay", "c-hr", "u-hr01", "CONFIDENTIAL"],
    ["f-fin-tax", "c-fin", "u-fin01", "CONFIDENTIAL"],
    ["f-dept-d-fin", "c-fin", "u-fin01", "INTERNAL"],
    ["f-strat-plan", "c-mgmt", "u-strat01", "CONFIDENTIAL"],
    ["f-fac-insp", "c-safety", "u-fac01", "INTERNAL"],
    ["f-safety-rec", "c-safety", "u-safety01", "CONFIDENTIAL"],
    ["f-legal-permit", "c-legal", "u-legal01", "CONFIDENTIAL"],
    ["f-s2-main", "c-sales", "u-emp04", "INTERNAL"],
    ["f-co-notice", "c-admin", "u-admin", "PUBLIC"],
  ];
  const titles: Record<string, string[]> = {
    "c-hr": ["인사 발령 통지", "교육 훈련 계획", "근태 현황", "채용 계획", "급여 대장"],
    "c-fin": ["월 결산 보고", "예산 집행 현황", "부가세 신고", "감사 대응 자료", "자금 수지표"],
    "c-mgmt": ["이사회 보고", "중장기 전략", "투자 검토", "경영 실적 보고"],
    "c-safety": ["정기 검사 보고서", "안전 교육 일지", "설비 점검표", "사고 예방 대책"],
    "c-legal": ["인허가 신청서", "법률 검토 의견", "계약 법무 검토", "행정 처분 대응"],
    "c-sales": ["거래처 현황", "판매 실적", "고객 요청 사항"],
    "c-admin": ["공지 사항", "업무 협조 요청", "회의록"],
  };
  for (const [folderId, cat, owner, grade] of extra) {
    for (let k = 0; k < 12; k++) {
      const t = pick(titles[cat]);
      const cd = 3 + Math.floor(r() * 700);
      mkDoc({
        name: `${t}_${2025 + (k % 2)}-${String(1 + (k % 12)).padStart(2, "0")}.${pick(["pdf", "docx", "xlsx", "hwp"])}`,
        folderId,
        grade,
        categoryId: cat,
        ownerId: owner,
        content: `${t}\n\n작성 부서 문서. ${t} 관련 세부 내용과 첨부 자료.`,
        createdDaysAgo: cd,
        updatedDaysAgo: Math.max(1, cd - Math.floor(r() * 30)),
      });
    }
  }

  // ---- 공유 ----
  const shares: DbShare[] = [
    { id: "sh-1", docId: "doc-sales-pipeline", folderId: null, targetKind: "USER", targetId: "u-emp01", perm: "VIEW", expiresAt: null, createdBy: "u-emp02", createdAt: daysAgo(2), revokedAt: null },
    { id: "sh-2", docId: "doc-tax", folderId: null, targetKind: "USER", targetId: "u-emp01", perm: "VIEW", expiresAt: daysAgo(1), createdBy: "u-fin01", createdAt: daysAgo(10), revokedAt: null },
    { id: "sh-3", docId: "doc-strat-plan", folderId: null, targetKind: "USER", targetId: "u-mgr-sales1", perm: "VIEW", expiresAt: iso(now + 20 * DAY), createdBy: "u-strat01", createdAt: daysAgo(3), revokedAt: null },
    { id: "sh-4", docId: "doc-sales-weekly", folderId: null, targetKind: "DEPT", targetId: "d-sales2", perm: "VIEW", expiresAt: null, createdBy: "u-emp01", createdAt: daysAgo(1), revokedAt: null },
  ];

  // ---- 반출 결재 ----
  const snap = (id: string) => {
    const d = documents.find((x) => x.id === id)!;
    const v = d.versions[d.versions.length - 1];
    return { docId: d.id, version: v.no, name: d.name, ext: d.ext, grade: d.grade, snapshot: v };
  };
  const exports: DbExport[] = [
    {
      id: "ex-1001",
      requesterId: "u-emp02",
      docs: [snap("doc-contract-hanbit")],
      recipient: "한빛산업 구매팀",
      purpose: "계약 갱신 검토",
      method: "이메일 첨부",
      reason: "거래처 요청으로 계약서 사본 송부",
      status: "PENDING_MANAGER",
      approverId: "u-mgr-sales1",
      createdAt: daysAgo(0.5),
      history: [{ at: daysAgo(0.5), by: "u-emp02", action: "신청" }],
      rejectReason: null,
      downloadExpiresAt: null,
      maxDownloads: 3,
      downloadCount: 0,
      needsAdmin: false,
    },
    {
      id: "ex-1002",
      requesterId: "u-emp01",
      docs: [snap("doc-sales-pt")],
      recipient: "대성철강 구매부",
      purpose: "제안서 제출",
      method: "이메일 첨부",
      reason: "신규 거래 제안",
      status: "APPROVED",
      approverId: "u-mgr-sales1",
      createdAt: daysAgo(3),
      history: [
        { at: daysAgo(3), by: "u-emp01", action: "신청" },
        { at: daysAgo(2.9), by: "u-mgr-sales1", action: "승인" },
      ],
      rejectReason: null,
      downloadExpiresAt: iso(now + 4 * DAY),
      maxDownloads: 1,
      downloadCount: 0,
      needsAdmin: false,
    },
    {
      id: "ex-1003",
      requesterId: "u-emp01",
      docs: [snap("doc-sales-weekly")],
      recipient: "우리화학",
      purpose: "업무 협의",
      method: "USB",
      reason: "회의 자료",
      status: "REJECTED",
      approverId: "u-mgr-sales1",
      createdAt: daysAgo(6),
      history: [
        { at: daysAgo(6), by: "u-emp01", action: "신청" },
        { at: daysAgo(5.8), by: "u-mgr-sales1", action: "반려", comment: "내부 보고서는 외부 제공 대상이 아닙니다." },
      ],
      rejectReason: "내부 보고서는 외부 제공 대상이 아닙니다.",
      downloadExpiresAt: null,
      maxDownloads: 3,
      downloadCount: 0,
      needsAdmin: false,
    },
    {
      id: "ex-1004",
      requesterId: "u-emp01",
      docs: [snap("doc-site-photo")],
      recipient: "한국가스안전공사",
      purpose: "점검 자료 제출",
      method: "이메일 첨부",
      reason: "정기 점검 대응",
      status: "EXPIRED",
      approverId: "u-mgr-sales1",
      createdAt: daysAgo(20),
      history: [
        { at: daysAgo(20), by: "u-emp01", action: "신청" },
        { at: daysAgo(19.9), by: "u-mgr-sales1", action: "승인" },
        { at: daysAgo(12), by: "system", action: "만료" },
      ],
      rejectReason: null,
      downloadExpiresAt: daysAgo(12),
      maxDownloads: 3,
      downloadCount: 1,
      needsAdmin: false,
    },
    {
      id: "ex-1005",
      requesterId: "u-strat01",
      docs: [snap("doc-secret-mna")],
      recipient: "법무법인 바른길",
      purpose: "법률 실사",
      method: "보안 USB",
      reason: "인수 대상 실사 자문",
      status: "PENDING_ADMIN",
      approverId: "u-admin",
      createdAt: daysAgo(1),
      history: [
        { at: daysAgo(1), by: "u-strat01", action: "신청" },
        { at: daysAgo(0.8), by: "u-mgr-strat", action: "부서장 승인" },
      ],
      rejectReason: null,
      downloadExpiresAt: null,
      maxDownloads: 1,
      downloadCount: 0,
      needsAdmin: true,
    },
    {
      id: "ex-1006",
      requesterId: "u-mgr-sales1",
      docs: [snap("doc-sales-pipeline")],
      recipient: "한빛산업 경영지원팀",
      purpose: "연간 실적 공유",
      method: "이메일 첨부",
      reason: "거래처 정기 협의 자료",
      status: "PENDING_MANAGER",
      approverId: "u-sales-head",
      createdAt: daysAgo(0.2),
      history: [{ at: daysAgo(0.2), by: "u-mgr-sales1", action: "신청" }],
      rejectReason: null,
      downloadExpiresAt: null,
      maxDownloads: 3,
      downloadCount: 0,
      needsAdmin: false,
    },
  ];

  // ---- 등급 변경 이력 / 요청 ----
  const gradeChanges: DbGradeChange[] = [
    { id: "gc-1", docId: "doc-contract-hanbit", at: daysAgo(58), by: "u-emp01", fromGrade: "INTERNAL", toGrade: "CONFIDENTIAL", reason: "단가 정보 포함", status: "APPLIED", approverId: null },
    { id: "gc-2", docId: "doc-sales-pipeline", at: daysAgo(1), by: "u-emp02", fromGrade: "CONFIDENTIAL", toGrade: "INTERNAL", reason: "팀 공유용으로 민감정보 제거", status: "APPLIED", approverId: "u-mgr-sales1" },
  ];
  // 대기 중인 등급 하향 요청 1건
  const pendingDoc = documents.find((d) => d.folderId === "f-s1-contract-2026" && d.grade === "CONFIDENTIAL" && d.ownerId === "u-emp03")!;
  gradeChanges.push({ id: "gc-3", docId: pendingDoc.id, at: daysAgo(0.3), by: "u-emp03", fromGrade: "CONFIDENTIAL", toGrade: "INTERNAL", reason: "단가 정보가 삭제된 사본입니다", status: "PENDING", approverId: "u-mgr-sales1" });

  // ---- 알림 ----
  const notifications: DbNotification[] = [];
  let nSeq = 1;
  const note = (userId: string, type: NotificationType, title: string, body: string, link: string, hoursAgo: number, read = false) =>
    notifications.push({ id: `n-${nSeq++}`, userId, type, title, body, link, read, createdAt: iso(now - hoursAgo * 3600 * 1000) });
  note("u-emp01", "APPROVAL_RESULT", "반출 신청이 승인되었습니다", "신청 번호 ex-1002", "/approvals/ex-1002", 70);
  note("u-emp01", "APPROVAL_RESULT", "반출 신청이 반려되었습니다", "신청 번호 ex-1003", "/approvals/ex-1003", 140, true);
  note("u-emp01", "EDIT_REQUEST", "편집 요청이 도착했습니다", "이서연 님이 문서 편집을 요청했습니다", "/documents/doc-sales-weekly", 5);
  note("u-emp01", "SHARED", "문서를 공유받았습니다", "이서연 님이 문서를 공유했습니다", "/documents/doc-sales-pipeline", 48);
  note("u-emp01", "NEW_VERSION", "내 문서에 새 버전이 올라왔습니다", "이서연 님이 3번 버전을 올렸습니다", "/documents/doc-contract-hanbit", 72);
  note("u-emp01", "RETENTION_DUE", "보존 기한이 다가오는 문서가 있습니다", "30일 안에 보존 기한이 끝나는 문서 1건", "/documents/doc-stale-1", 30);
  note("u-emp01", "APPROVAL_REQUEST", "결재 요청 알림 예시", "(직원 계정의 대리 승인 예시)", "/approvals", 200, true);
  note("u-emp01", "GRADE_APPROVAL_REQUEST", "등급 변경 요청 처리 결과", "요청하신 등급 변경이 승인되었습니다", "/documents/doc-sales-pipeline", 24, true);
  note("u-mgr-sales1", "APPROVAL_REQUEST", "반출 결재 요청이 도착했습니다", "이서연 님의 반출 신청 (ex-1001)", "/approvals/ex-1001", 12);
  note("u-mgr-sales1", "GRADE_APPROVAL_REQUEST", "등급 변경 승인 요청", "박지훈 님이 등급 하향을 요청했습니다", "/approvals?tab=grade", 7);
  note("u-mgr-sales1", "SHARED", "문서를 공유받았습니다", "배수아 님이 문서를 공유했습니다", "/documents/doc-strat-plan", 72);
  note("u-admin", "APPROVAL_REQUEST", "관리자 승인이 필요한 반출 건", "기밀 문서 반출 (ex-1005)", "/approvals/ex-1005", 19);

  const notificationSettings: Record<string, NotificationSettings> = {};
  for (const u of users) notificationSettings[u.id] = defaultNotificationSettings();

  // ---- 활동 내역 ----
  const activities: DbActivity[] = [];
  let aSeq = 1;
  for (const d of documents.slice(0, 40)) {
    activities.push({ id: `ac-${aSeq++}`, docId: d.id, at: d.createdAt, userId: d.ownerId, type: "UPLOAD", detail: "문서 등록" });
    for (const v of d.versions.slice(1)) activities.push({ id: `ac-${aSeq++}`, docId: d.id, at: v.at, userId: v.updatedBy, type: "UPDATE", detail: `${v.no}번 버전 등록` });
    if (d.lastViewedAt) activities.push({ id: `ac-${aSeq++}`, docId: d.id, at: d.lastViewedAt, userId: d.updatedBy, type: "VIEW", detail: "열람" });
  }
  activities.push({ id: `ac-${aSeq++}`, docId: "doc-contract-hanbit", at: daysAgo(2.5), userId: "u-mgr-sales1", type: "DOWNLOAD", detail: "원본 다운로드" });
  activities.push({ id: `ac-${aSeq++}`, docId: "doc-contract-hanbit", at: daysAgo(0.5), userId: "u-emp02", type: "EXPORT", detail: "반출 신청 ex-1001" });
  activities.push({ id: `ac-${aSeq++}`, docId: "doc-contract-hanbit", at: daysAgo(58), userId: "u-emp01", type: "GRADE_CHANGE", detail: "사내한 → 대외비" });

  // ---- 감사 로그 1만 건 ----
  const audit: AuditLog[] = [];
  const deptName = (id: string) => depts.find((d) => d.id === id)?.name ?? "";
  const actions: AuditAction[] = ["LOGIN", "VIEW", "VIEW", "VIEW", "DOWNLOAD", "UPLOAD", "UPDATE", "SHARE", "LOGIN_FAIL", "GRADE_CHANGE", "DELETE", "EXPORT_REQUEST"];
  const activeUsers = users.filter((u) => u.active);
  for (let i = 0; i < 10000; i++) {
    const u = pick(activeUsers);
    const action = pick(actions);
    const d = pick(documents);
    const isDoc = !["LOGIN", "LOGIN_FAIL"].includes(action);
    const denied = isDoc && r() < 0.03;
    audit.push({
      id: `al-${String(i + 1).padStart(6, "0")}`,
      at: iso(now - (10000 - i) * 0.009 * DAY - r() * 0.005 * DAY),
      userId: u.id,
      userName: u.name,
      deptId: u.deptId,
      deptName: deptName(u.deptId),
      ip: `10.10.${Math.floor(r() * 20)}.${10 + Math.floor(r() * 200)}`,
      action: denied ? "VIEW" : action,
      targetType: isDoc ? "DOCUMENT" : "SESSION",
      targetId: isDoc ? d.id : null,
      targetName: isDoc ? d.name : "로그인",
      grade: isDoc ? d.grade : null,
      result: denied || action === "LOGIN_FAIL" ? "DENIED" : "SUCCESS",
      detail: denied ? "권한 없는 문서 접근 시도" : action === "LOGIN_FAIL" ? "비밀번호 불일치" : "",
      exportId: null,
    });
  }
  // 반출 관련 기록
  for (const ex of exports) {
    const u = userOf(ex.requesterId);
    audit.push({
      id: `al-ex-${ex.id}`,
      at: ex.createdAt,
      userId: u.id,
      userName: u.name,
      deptId: u.deptId,
      deptName: deptName(u.deptId),
      ip: "10.10.3.21",
      action: "EXPORT_REQUEST",
      targetType: "EXPORT",
      targetId: ex.docs[0].docId,
      targetName: ex.docs.map((x) => x.name).join(", "),
      grade: ex.docs[0].grade,
      result: "SUCCESS",
      detail: `반출 신청 ${ex.id} → ${ex.recipient}`,
      exportId: ex.id,
    });
  }
  audit.sort((a, b) => a.at.localeCompare(b.at));

  // ---- 최근 열람 ----
  const recentViews: Db["recentViews"] = {
    "u-emp01": [
      { docId: "doc-contract-hanbit", at: daysAgo(0.1) },
      { docId: "doc-sales-weekly", at: daysAgo(0.3) },
      { docId: "doc-notice", at: daysAgo(1) },
      { docId: "doc-manual", at: daysAgo(2) },
    ],
    "u-mgr-sales1": [{ docId: "doc-contract-hanbit", at: daysAgo(0.2) }],
  };

  return {
    users,
    depts,
    categories,
    folders,
    documents,
    shares,
    exports,
    gradeChanges,
    notifications,
    notificationSettings,
    activities,
    audit,
    reviews: [],
    uploads: [],
    policy,
    sessions: {},
    downloadTickets: {},
    recentSearches: { "u-emp01": ["계약서", "검사 계획"] },
    recentViews,
    storageCapacityBytes: 8 * 1024 ** 4,
    seq: 1,
  };
}
