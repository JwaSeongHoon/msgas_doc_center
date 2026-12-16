/**
 * API 계약 타입 (요청·응답 형식)
 * mock API와 실제 백엔드가 모두 이 형식을 따릅니다. docs/API.md 와 함께 계약서 역할을 합니다.
 * 날짜는 모두 ISO 8601 문자열입니다.
 */

export type Role = "EMPLOYEE" | "MANAGER" | "ADMIN";
export const ROLE_LABEL: Record<Role, string> = { EMPLOYEE: "직원", MANAGER: "부서장", ADMIN: "관리자" };

export type Grade = "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "SECRET";
export const GRADES: Grade[] = ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "SECRET"];
export const GRADE_LABEL: Record<Grade, string> = {
  PUBLIC: "공개",
  INTERNAL: "사내한",
  CONFIDENTIAL: "대외비",
  SECRET: "기밀",
};
export const GRADE_RANK: Record<Grade, number> = { PUBLIC: 0, INTERNAL: 1, CONFIDENTIAL: 2, SECRET: 3 };

export type Space = "MY" | "DEPT" | "COMPANY";
export const SPACE_LABEL: Record<Space, string> = { MY: "내 문서", DEPT: "부서 문서", COMPANY: "전사 문서" };

export type Action = "LIST" | "VIEW" | "DOWNLOAD" | "EDIT" | "SHARE" | "EXPORT" | "DELETE";

/** 공통 오류 응답: HTTP 상태 코드 + 본문 { error } */
export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; details?: Record<string, unknown> };
}
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "SESSION_EXPIRED"
  | "PASSWORD_CHANGE_REQUIRED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "LOCKED"
  | "POLICY_DENIED"
  | "RETENTION"
  | "LEGAL_HOLD"
  | "INTERNAL";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UserSummary {
  id: string;
  name: string;
  deptId: string;
  deptName: string;
}

export interface User extends UserSummary {
  empNo: string;
  loginId: string;
  role: Role;
  title: string;
  email: string;
  phone?: string;
  active: boolean;
  exportEligible: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

export interface Me {
  user: User;
  sessionTimeoutMin: number;
  mockMode: boolean;
  /** 이 사용자가 처리할 결재가 있을 수 있는 역할인지 (부서장·관리자 또는 대리인) */
  canApprove: boolean;
}

export interface Department {
  id: string;
  name: string;
  parentId: string | null;
  headId: string | null;
  headName?: string | null;
  delegate?: { userId: string; userName: string; from: string; to: string } | null;
  memberCount?: number;
}

export interface Category {
  id: string;
  name: string;
  active: boolean;
  docCount?: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  space: Space;
  ownerId?: string | null;
  deptId?: string | null;
  defaultGrade?: Grade | null;
  defaultCategoryId?: string | null;
  hasChildren?: boolean;
}

export interface LockInfo {
  userId: string;
  userName: string;
  since: string;
}

export interface DocumentSummary {
  id: string;
  name: string;
  ext: string;
  folderId: string;
  path: string;
  space: Space;
  grade: Grade;
  categoryId: string;
  categoryName: string;
  ownerId: string;
  ownerName: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
  size: number;
  version: number;
  lock: LockInfo | null;
  legalHold: boolean;
  retentionUntil: string | null;
  pendingGradeChange?: { id: string; to: Grade } | null;
}

export interface DocumentDetail extends DocumentSummary {
  deptId: string | null;
  deptName: string | null;
  lastViewedAt: string | null;
  permissions: Record<Action, boolean>;
  /** 버튼이 비활성일 때 화면에 보여 줄 이유 */
  denyReasons: Partial<Record<Action, string>>;
  contentHash: string;
}

export interface FolderContents {
  folder: Folder | null;
  breadcrumb: { id: string; name: string }[];
  space: Space;
  folders: Folder[];
  documents: DocumentSummary[];
  total: number;
  canWrite: boolean;
}

export interface Version {
  no: number;
  size: number;
  updatedBy: string;
  updatedByName: string;
  at: string;
  memo: string;
  contentHash: string;
}

export type ActivityType =
  | "VIEW"
  | "DOWNLOAD"
  | "UPLOAD"
  | "UPDATE"
  | "SHARE"
  | "EXPORT"
  | "GRADE_CHANGE"
  | "LOCK"
  | "UNLOCK"
  | "RENAME"
  | "MOVE"
  | "DELETE"
  | "RESTORE";

export interface Activity {
  id: string;
  at: string;
  userName: string;
  type: ActivityType;
  detail: string;
}

export interface GradeChange {
  id: string;
  at: string;
  byName: string;
  fromGrade: Grade;
  toGrade: Grade;
  fromCategory?: string;
  toCategory?: string;
  reason: string;
  status: "APPLIED" | "PENDING" | "APPROVED" | "REJECTED";
}

export type PreviewResponse =
  | { status: "READY"; kind: "PAGES"; pageCount: number; pageUrls: string[] }
  | { status: "PROCESSING" }
  | { status: "UNSUPPORTED"; message: string };

export interface DownloadTicket {
  url: string;
  expiresAt: string;
}

// ---------- 업로드 ----------
export interface UploadPolicy {
  allowedExtensions: string[];
  maxFileSizeMB: number;
}
export interface UploadCheckItem {
  key: string;
  name: string;
  size: number;
  hash: string;
  relativePath?: string;
}
export interface UploadCheckResult {
  key: string;
  rejected?: string;
  nameConflict?: { docId: string; version: number; locked: boolean } | null;
  duplicates: { docId: string; name: string; path: string }[];
}
export type ConflictMode = "NEW_VERSION" | "RENAME" | "SKIP";
export interface UploadInitRequest {
  folderId: string;
  name: string;
  size: number;
  hash: string;
  relativePath?: string;
  grade: Grade;
  categoryId: string;
  conflict?: ConflictMode;
  /** 편집 완료 시: 해당 문서의 새 버전으로 올림 */
  targetDocId?: string;
  memo?: string;
}
export interface UploadSession {
  uploadId: string;
  chunkSize: number;
  receivedChunks: number;
}
export interface UploadCompleteResult {
  document: DocumentSummary;
  duplicates: { docId: string; name: string; path: string }[];
  newVersion: boolean;
}

// ---------- 공유 ----------
export interface Share {
  id: string;
  docId: string | null;
  folderId: string | null;
  targetName: string;
  targetKind: "USER" | "DEPT";
  targetId: string;
  perm: "VIEW" | "EDIT";
  expiresAt: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  expired: boolean;
  itemName: string;
  itemGrade?: Grade;
}

// ---------- 반출 ----------
export type ExportStatus = "PENDING_MANAGER" | "PENDING_ADMIN" | "APPROVED" | "REJECTED" | "EXPIRED";
export const EXPORT_STATUS_LABEL: Record<ExportStatus, string> = {
  PENDING_MANAGER: "부서장 승인 대기",
  PENDING_ADMIN: "관리자 승인 대기",
  APPROVED: "승인",
  REJECTED: "반려",
  EXPIRED: "만료",
};
export interface ExportRequest {
  id: string;
  requesterId: string;
  requesterName: string;
  requesterDept: string;
  documents: { docId: string; name: string; ext: string; grade: Grade; version: number }[];
  recipient: string;
  purpose: string;
  method: string;
  reason: string;
  status: ExportStatus;
  approverId: string | null;
  approverName: string | null;
  createdAt: string;
  history: { at: string; byName: string; action: string; comment?: string }[];
  rejectReason?: string | null;
  downloadExpiresAt?: string | null;
  maxDownloads: number;
  downloadCount: number;
  needsAdmin: boolean;
}

// ---------- 등급 변경 ----------
export interface GradeChangeRequest {
  id: string;
  docId: string;
  docName: string;
  fromGrade: Grade;
  toGrade: Grade;
  reason: string;
  requesterName: string;
  approverId: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
}

// ---------- 알림 ----------
export type NotificationType =
  | "APPROVAL_REQUEST"
  | "APPROVAL_RESULT"
  | "EDIT_REQUEST"
  | "SHARED"
  | "NEW_VERSION"
  | "GRADE_APPROVAL_REQUEST"
  | "RETENTION_DUE"
  | "REVIEW_REQUEST";
export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  APPROVAL_REQUEST: "결재 요청",
  APPROVAL_RESULT: "결재 결과",
  EDIT_REQUEST: "편집 요청",
  SHARED: "문서 공유받음",
  NEW_VERSION: "내 문서의 새 버전",
  GRADE_APPROVAL_REQUEST: "등급 변경 승인 요청",
  RETENTION_DUE: "보존 기한 임박",
  REVIEW_REQUEST: "정리 대상 검토 요청",
};
export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}
export type NotificationSettings = Record<NotificationType, { inApp: boolean; email: boolean }>;

// ---------- 홈 ----------
export interface HomeData {
  recentViewed: DocumentSummary[];
  recentUploaded: DocumentSummary[];
  sharedWithMe: Share[];
  pendingApprovals: { exports: ExportRequest[]; gradeChanges: GradeChangeRequest[] } | null;
  myExports: ExportRequest[];
  unreadNotifications: Notification[];
}

// ---------- 검색 ----------
export interface SearchQuery {
  q?: string;
  grade?: Grade[];
  category?: string[];
  ext?: string[];
  author?: string;
  dept?: string;
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  updatedTo?: string;
  folderId?: string;
  page?: number;
}
export interface SearchHit extends DocumentSummary {
  /** 일치 부분은 [[ ]] 로 감싸서 내려줍니다. 화면은 이를 강조로 바꿉니다. */
  snippet: string;
  nameMatch: boolean;
}

// ---------- 관리: 정책 ----------
export type PermLevel = "NONE" | "VIEW" | "EDIT";
export type DownloadRule = "ALL_VIEWERS" | "EDITORS" | "OWNER_ONLY";
export type ShareRule = "ALL" | "PERMITTED_ONLY" | "NONE";
export type ExportRule = "APPROVAL" | "ELIGIBLE_APPROVAL" | "ELIGIBLE_ADMIN_APPROVAL";
export interface GradePolicy {
  download: DownloadRule;
  share: ShareRule;
  export: ExportRule;
}
export interface MatrixRow {
  key: string; // dept:<id> | role:<ROLE>
  label: string;
}
export interface Policy {
  gradePolicies: Record<Grade, GradePolicy>;
  matrixRows: MatrixRow[];
  /** matrix[rowKey][categoryId][grade] */
  matrix: Record<string, Record<string, Partial<Record<Grade, PermLevel>>>>;
  allowedExtensions: string[];
  maxFileSizeMB: number;
  retentionYearsByCategory: Record<string, number>;
  trashRetentionDays: number;
  exportDownloadDays: number;
  exportMaxDownloads: number;
  sessionTimeoutMin: number;
  staleDays: number;
  storageWarnPercent: number;
}
export interface PolicyChange {
  path: string;
  label: string;
  from: string;
  to: string;
}
export interface PermissionExplain {
  allowed: Record<Action, boolean>;
  reasons: string[];
  user: UserSummary & { role: Role };
  document: { id: string; name: string; grade: Grade; categoryName: string; path: string };
}

// ---------- 관리: 감사 ----------
export type AuditAction =
  | "LOGIN"
  | "LOGIN_FAIL"
  | "LOGOUT"
  | "VIEW"
  | "DOWNLOAD"
  | "UPLOAD"
  | "UPDATE"
  | "DELETE"
  | "GRADE_CHANGE"
  | "SHARE"
  | "EXPORT_REQUEST"
  | "EXPORT_APPROVE"
  | "EXPORT_REJECT"
  | "EXPORT_DOWNLOAD"
  | "POLICY_CHANGE"
  | "USER_ADMIN"
  | "LOCK_FORCE_RELEASE"
  | "AUDIT_EXPORT"
  | "DISPOSE"
  | "RESTORE";
export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  LOGIN: "로그인 성공",
  LOGIN_FAIL: "로그인 실패",
  LOGOUT: "로그아웃",
  VIEW: "열람",
  DOWNLOAD: "다운로드",
  UPLOAD: "업로드",
  UPDATE: "수정",
  DELETE: "삭제",
  GRADE_CHANGE: "등급 변경",
  SHARE: "공유",
  EXPORT_REQUEST: "반출 신청",
  EXPORT_APPROVE: "반출 승인",
  EXPORT_REJECT: "반출 반려",
  EXPORT_DOWNLOAD: "반출 다운로드",
  POLICY_CHANGE: "정책 변경",
  USER_ADMIN: "사용자 관리",
  LOCK_FORCE_RELEASE: "잠금 강제 해제",
  AUDIT_EXPORT: "감사 로그 내보내기",
  DISPOSE: "폐기",
  RESTORE: "복원",
};
export interface AuditLog {
  id: string;
  at: string;
  userId: string;
  userName: string;
  deptId: string;
  deptName: string;
  ip: string;
  action: AuditAction;
  targetType: "DOCUMENT" | "USER" | "POLICY" | "EXPORT" | "SESSION" | "AUDIT" | "FOLDER";
  targetId: string | null;
  targetName: string;
  grade: Grade | null;
  result: "SUCCESS" | "DENIED";
  detail: string;
  exportId?: string | null;
}

// ---------- 관리: 현황 ----------
export interface AssetStats {
  totalDocs: number;
  totalBytes: number;
  byGrade: { key: string; label: string; count: number }[];
  byCategory: { key: string; label: string; count: number }[];
  byDept: { key: string; label: string; count: number }[];
  monthly: { month: string; count: number }[];
  storage: { usedBytes: number; capacityBytes: number; percent: number; warnPercent: number };
  ungradedPercent: number;
  participation: { deptId: string; deptName: string; uploaders: number; members: number; percent: number }[];
}
export type RotReason = "DUPLICATE" | "STALE" | "EXPIRED";
export interface DuplicateGroup {
  hash: string;
  count: number;
  size: number;
  documents: { docId: string; name: string; path: string; ownerName: string; updatedAt: string }[];
}
export interface RotItem {
  docId: string;
  name: string;
  path: string;
  ownerId: string;
  ownerName: string;
  reason: RotReason;
  lastViewedAt: string | null;
  retentionUntil: string | null;
  size: number;
  reviewStatus: "NONE" | "REQUESTED";
}
export interface ReviewRequest {
  id: string;
  docId: string;
  docName: string;
  path: string;
  reason: RotReason;
  status: "PENDING" | "KEEP" | "DELETE";
  createdAt: string;
}

// ---------- 휴지통·폐기 ----------
export interface TrashItem extends DocumentSummary {
  deletedAt: string;
  deletedByName: string;
  purgeAt: string;
  originalPath: string;
}
export interface DisposalItem extends DocumentSummary {
  retentionUntil: string;
}

// ---------- 관리: 사용자 ----------
export interface UserInput {
  empNo: string;
  loginId: string;
  name: string;
  deptId: string;
  role: Role;
  title: string;
  email: string;
  phone?: string;
  exportEligible: boolean;
}
export interface BulkUserResult {
  total: number;
  valid: number;
  errors: { row: number; field: string; message: string }[];
  created?: number;
}
