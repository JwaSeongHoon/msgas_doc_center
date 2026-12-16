/**
 * API 함수 모음. 주소·요청·응답 형식이 곧 API 계약서입니다 (docs/API.md).
 */
import { request } from "./client";
import type {
  Activity,
  AssetStats,
  AuditLog,
  BulkUserResult,
  Category,
  ConflictMode,
  Department,
  DisposalItem,
  DocumentDetail,
  DocumentSummary,
  DownloadTicket,
  DuplicateGroup,
  ExportRequest,
  Folder,
  FolderContents,
  Grade,
  GradeChange,
  GradeChangeRequest,
  HomeData,
  Me,
  Notification,
  NotificationSettings,
  Page,
  PermissionExplain,
  Policy,
  PolicyChange,
  PreviewResponse,
  ReviewRequest,
  RotItem,
  RotReason,
  SearchHit,
  SearchQuery,
  Share,
  Space,
  TrashItem,
  UploadCheckItem,
  UploadCheckResult,
  UploadCompleteResult,
  UploadInitRequest,
  UploadPolicy,
  UploadSession,
  User,
  UserInput,
  Version,
} from "./types";

export interface DirectoryUser {
  id: string;
  name: string;
  deptId: string;
  deptName: string;
  title: string;
}
export type ExportDetail = ExportRequest & { canAct: boolean; canDownload: boolean };

export const api = {
  auth: {
    login: (loginId: string, password: string) =>
      request<{ user: User; mustChangePassword: boolean }>("POST", "/auth/login", { body: { loginId, password }, silentAuth: true }),
    logout: () => request<{ ok: true }>("POST", "/auth/logout", { silentAuth: true }),
    me: () => request<Me>("GET", "/auth/me", { silentAuth: true }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: true }>("POST", "/auth/change-password", { body: { currentPassword, newPassword } }),
  },
  dev: {
    users: () => request<{ items: User[]; scenario: string }>("GET", "/dev/users", { silentAuth: true }),
    switchUser: (userId: string) => request<{ user: User }>("POST", "/dev/switch-user", { body: { userId }, silentAuth: true }),
    expireSession: () => request("POST", "/dev/expire-session"),
    setScenario: (scenario: string) => request<{ scenario: string }>("POST", "/dev/scenario", { body: { scenario } }),
    reset: () => request("POST", "/dev/reset"),
    setStorage: (capacityBytes: number) => request("POST", "/dev/storage", { body: { capacityBytes } }),
    timeTravel: (kind: "share" | "export", id: string) => request("POST", "/dev/time-travel", { body: { kind, id } }),
  },
  home: () => request<HomeData>("GET", "/home"),
  categories: () => request<Category[]>("GET", "/categories"),
  directory: {
    users: (q?: string) => request<DirectoryUser[]>("GET", "/directory/users", { query: { q } }),
    depts: () => request<Department[]>("GET", "/directory/depts"),
  },
  folders: {
    tree: (space: Space) => request<Folder[]>("GET", "/folders/tree", { query: { space } }),
    contents: (space: Space, folderId: string | null, sort: string, order: string) =>
      request<FolderContents>("GET", "/folders/contents", { query: { space, folderId, sort, order } }),
    create: (input: { parentId: string | null; name: string; space: Space }) => request<Folder>("POST", "/folders", { body: input }),
    update: (id: string, input: Partial<Pick<Folder, "name" | "parentId" | "defaultGrade" | "defaultCategoryId">>) =>
      request<Folder>("PATCH", `/folders/${id}`, { body: input }),
    remove: (id: string) => request<{ ok: true; documents: number }>("DELETE", `/folders/${id}`),
  },
  documents: {
    get: (id: string) => request<DocumentDetail>("GET", `/documents/${id}`),
    recordView: (id: string) => request("POST", `/documents/${id}/view`),
    update: (id: string, input: { name?: string; folderId?: string; legalHold?: boolean }) =>
      request<DocumentDetail>("PATCH", `/documents/${id}`, { body: input }),
    remove: (id: string) => request<{ ok: true }>("DELETE", `/documents/${id}`),
    bulk: (input: { action: "move" | "delete" | "classify"; ids: string[]; folderId?: string; grade?: Grade; categoryId?: string; reason?: string }) =>
      request<{ ok: true; count: number; pending?: number }>("POST", "/documents/bulk", { body: input }),
    versions: (id: string) => request<Version[]>("GET", `/documents/${id}/versions`),
    restoreVersion: (id: string, no: number) => request<DocumentDetail>("POST", `/documents/${id}/versions/${no}/restore`),
    activities: (id: string) => request<Activity[]>("GET", `/documents/${id}/activities`),
    gradeHistory: (id: string) => request<GradeChange[]>("GET", `/documents/${id}/grade-history`),
    classify: (id: string, input: { grade?: Grade; categoryId?: string; reason?: string }) =>
      request<{ status: "APPLIED" | "PENDING" | "NONE"; document: DocumentDetail }>("POST", `/documents/${id}/classification`, { body: input }),
    preview: (id: string, version?: number) => request<PreviewResponse>("GET", `/documents/${id}/preview`, { query: { version } }),
    download: (id: string, version?: number) => request<DownloadTicket>("POST", `/documents/${id}/download`, { body: { version } }),
    lock: (id: string) => request<{ document: DocumentDetail; download: DownloadTicket }>("POST", `/documents/${id}/lock`),
    unlock: (id: string, reason?: string) => request<DocumentDetail>("DELETE", `/documents/${id}/lock`, { body: { reason } }),
    editRequest: (id: string, message?: string) => request("POST", `/documents/${id}/edit-request`, { body: { message } }),
    shares: (id: string) => request<Share[]>("GET", `/documents/${id}/shares`),
  },
  uploads: {
    policy: () => request<UploadPolicy>("GET", "/policy/upload"),
    check: (folderId: string, items: UploadCheckItem[]) => request<UploadCheckResult[]>("POST", "/uploads/check", { body: { folderId, items } }),
    init: (input: UploadInitRequest) => request<UploadSession>("POST", "/uploads", { body: input }),
    status: (uploadId: string) => request<UploadSession>("GET", `/uploads/${uploadId}`),
    chunk: (uploadId: string, n: number, data: Blob, signal?: AbortSignal) =>
      request<{ receivedChunks: number }>("PUT", `/uploads/${uploadId}/chunks/${n}`, { rawBody: data, signal }),
    complete: (uploadId: string) => request<UploadCompleteResult>("POST", `/uploads/${uploadId}/complete`),
  },
  shares: {
    create: (input: { docId?: string; folderId?: string; targets: { kind: "USER" | "DEPT"; id: string }[]; perm: "VIEW" | "EDIT"; expiresAt?: string | null }) =>
      request<Share[]>("POST", "/shares", { body: input }),
    revoke: (id: string) => request("DELETE", `/shares/${id}`),
    received: () => request<Share[]>("GET", "/shares/received"),
    sent: () => request<Share[]>("GET", "/shares/sent"),
  },
  search: {
    query: (q: SearchQuery) => request<Page<SearchHit>>("GET", "/search", { query: q as Record<string, string> }),
    recent: () => request<string[]>("GET", "/search/recent"),
    clearRecent: () => request("DELETE", "/search/recent"),
  },
  exports: {
    list: (box: "mine" | "todo" | "done" | "all") => request<ExportRequest[]>("GET", "/exports", { query: { box } }),
    get: (id: string) => request<ExportDetail>("GET", `/exports/${id}`),
    approver: () => request<{ id: string; name: string; deptName: string; title: string } | null>("GET", "/exports/approver"),
    create: (input: { docIds: string[]; recipient: string; purpose: string; method: string; reason: string }) =>
      request<ExportRequest>("POST", "/exports", { body: input }),
    approve: (id: string, comment?: string) => request<ExportRequest>("POST", `/exports/${id}/approve`, { body: { comment } }),
    reject: (id: string, reason: string) => request<ExportRequest>("POST", `/exports/${id}/reject`, { body: { reason } }),
    download: (id: string, docId: string) => request<DownloadTicket>("POST", `/exports/${id}/download`, { body: { docId } }),
    preview: (id: string, docId: string) => request<PreviewResponse>("GET", `/exports/${id}/preview/${docId}`),
  },
  delegation: {
    get: () =>
      request<{ isHead: boolean; deptName?: string; delegate: { userId: string; userName: string; from: string; to: string } | null }>("GET", "/me/delegation"),
    set: (input: { userId: string; from: string; to: string } | null) => request("PUT", "/me/delegation", { body: input ?? {} }),
  },
  gradeRequests: {
    list: (box: "todo" | "mine") => request<GradeChangeRequest[]>("GET", "/grade-requests", { query: { box } }),
    approve: (id: string) => request<GradeChangeRequest>("POST", `/grade-requests/${id}/approve`),
    reject: (id: string, reason: string) => request<GradeChangeRequest>("POST", `/grade-requests/${id}/reject`, { body: { reason } }),
  },
  notifications: {
    list: () => request<{ items: Notification[]; unread: number }>("GET", "/notifications"),
    unreadCount: () => request<{ unread: number }>("GET", "/notifications/unread-count"),
    read: (id: string) => request("POST", `/notifications/${id}/read`),
    readAll: () => request("POST", "/notifications/read-all"),
    settings: () => request<NotificationSettings>("GET", "/notifications/settings"),
    saveSettings: (s: NotificationSettings) => request<NotificationSettings>("PUT", "/notifications/settings", { body: s }),
  },
  reviews: {
    mine: () => request<ReviewRequest[]>("GET", "/reviews"),
    respond: (id: string, decision: "KEEP" | "DELETE") => request("POST", `/reviews/${id}`, { body: { decision } }),
  },
  trash: {
    list: (all?: boolean) => request<TrashItem[]>("GET", "/trash", { query: { all: all ? 1 : undefined } }),
    restore: (id: string) => request<DocumentSummary>("POST", `/trash/${id}/restore`),
    purge: (id: string) => request("DELETE", `/trash/${id}`),
  },
  admin: {
    users: (q?: { q?: string; deptId?: string; status?: string }) => request<User[]>("GET", "/admin/users", { query: q }),
    createUser: (input: UserInput) => request<{ user: User; tempPassword: string }>("POST", "/admin/users", { body: input }),
    updateUser: (id: string, input: Partial<UserInput>) => request<User>("PATCH", `/admin/users/${id}`, { body: input }),
    deactivateUser: (id: string, handoverTo: string) => request<{ user: User; transferred: number }>("POST", `/admin/users/${id}/deactivate`, { body: { handoverTo } }),
    resetPassword: (id: string) => request<{ tempPassword: string }>("POST", `/admin/users/${id}/reset-password`),
    bulkUsers: (csv: string, commit: boolean) => request<BulkUserResult>("POST", "/admin/users/bulk", { body: { csv, commit } }),
    depts: () => request<Department[]>("GET", "/admin/depts"),
    createDept: (input: { name: string; parentId: string }) => request<Department>("POST", "/admin/depts", { body: input }),
    updateDept: (id: string, input: { name?: string; headId?: string | null }) => request<Department>("PATCH", `/admin/depts/${id}`, { body: input }),
    deleteDept: (id: string) => request("DELETE", `/admin/depts/${id}`),
    policy: () => request<Policy>("GET", "/admin/policy"),
    policyDiff: (policy: Policy) => request<PolicyChange[]>("POST", "/admin/policy/diff", { body: { policy } }),
    savePolicy: (policy: Policy, reason: string) => request<{ policy: Policy; changes: PolicyChange[] }>("PUT", "/admin/policy", { body: { policy, reason } }),
    categories: () => request<Category[]>("GET", "/admin/categories"),
    createCategory: (name: string) => request<Category>("POST", "/admin/categories", { body: { name } }),
    updateCategory: (id: string, input: { name?: string; active?: boolean }) => request<Category>("PATCH", `/admin/categories/${id}`, { body: input }),
    deleteCategory: (id: string) => request("DELETE", `/admin/categories/${id}`),
    explain: (userId: string, docId: string) => request<PermissionExplain>("GET", "/admin/explain", { query: { userId, docId } }),
    lookupDocs: (q: string) => request<{ id: string; name: string; grade: Grade; path: string }[]>("GET", "/admin/documents/lookup", { query: { q } }),
    audit: (q: Record<string, string | string[] | number | undefined>) => request<Page<AuditLog>>("GET", "/admin/audit", { query: q }),
    auditExportUrl: (q: Record<string, string | string[] | number | undefined>) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) {
        if (v === undefined || v === "" || k === "page") continue;
        if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
        else p.set(k, String(v));
      }
      return `/api/admin/audit/export${p.toString() ? `?${p}` : ""}`;
    },
    assetStats: () => request<AssetStats>("GET", "/admin/assets/stats"),
    duplicates: () => request<DuplicateGroup[]>("GET", "/admin/assets/duplicates"),
    rot: (reason: RotReason) => request<RotItem[]>("GET", "/admin/assets/rot", { query: { reason } }),
    requestReview: (docIds: string[], reason: RotReason) => request<{ created: number }>("POST", "/admin/assets/review-requests", { body: { docIds, reason } }),
    disposal: () => request<(DisposalItem & { inTrash: boolean })[]>("GET", "/admin/disposal"),
    dispose: (docIds: string[], reason: string) => request<{ disposed: number }>("POST", "/admin/disposal", { body: { docIds, reason } }),
  },
};

export type { ConflictMode };
