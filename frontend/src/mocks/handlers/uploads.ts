import type { UploadCheckItem, UploadCheckResult, UploadCompleteResult, UploadInitRequest } from "@/lib/api/types";
import { GRADES } from "@/lib/api/types";
import { activity, audit, type Ctx, fail, nextId, notify, nowIso, route, safeDocTitle, sleep, toSummary, userName } from "../core";
import { canWriteFolder, evaluate } from "../permissions";
import type { DbDocument, DbFolder } from "../seed";

/** 업로드된 실제 파일 바이트 (내용 고유값 → 바이트). mock 메모리 보관 */
const gb = globalThis as unknown as { __msdcBlobs?: Map<string, Uint8Array>; __msdcChunks?: Map<string, Uint8Array[]>; __msdcFailed?: Set<string> };
export const blobs: Map<string, Uint8Array> = (gb.__msdcBlobs ??= new Map());
const chunks: Map<string, Uint8Array[]> = (gb.__msdcChunks ??= new Map());
const failedOnce: Set<string> = (gb.__msdcFailed ??= new Set());

const CHUNK_SIZE = 256 * 1024;

function extOf(name: string) {
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
}

function validateFile(ctx: Ctx, name: string, size: number): string | undefined {
  const p = ctx.db.policy;
  const ext = extOf(name);
  if (!ext || !p.allowedExtensions.includes(ext)) return `허용되지 않은 확장자입니다 (.${ext || "없음"})`;
  if (size > p.maxFileSizeMB * 1024 * 1024) return `최대 크기 ${p.maxFileSizeMB}MB를 넘습니다`;
  if (size === 0) return "빈 파일은 올릴 수 없습니다";
  return undefined;
}

function liveDocs(ctx: Ctx) {
  return ctx.db.documents.filter((d) => !d.deletedAt);
}

function findDuplicates(ctx: Ctx, hash: string, exceptId?: string) {
  return liveDocs(ctx)
    .filter((d) => d.id !== exceptId && d.versions[d.versions.length - 1].contentHash === hash && evaluate(ctx.db, ctx.user, d).allowed.VIEW)
    .map((d) => ({ docId: d.id, name: d.name, path: toSummary(ctx.db, d).path }));
}

function ensureFolders(ctx: Ctx, baseId: string, relativePath?: string): string {
  if (!relativePath || !relativePath.includes("/")) return baseId;
  const parts = relativePath.split("/").slice(0, -1).filter(Boolean);
  let cur = ctx.db.folders.find((f) => f.id === baseId)!;
  for (const name of parts) {
    let next = ctx.db.folders.find((f) => f.parentId === cur.id && f.name === name && !f.deletedAt);
    if (!next) {
      next = {
        id: nextId(ctx.db, "f"),
        name,
        parentId: cur.id,
        space: cur.space,
        ownerId: cur.ownerId,
        deptId: cur.deptId,
        defaultGrade: cur.defaultGrade,
        defaultCategoryId: cur.defaultCategoryId,
        deletedAt: null,
      } satisfies DbFolder;
      ctx.db.folders.push(next);
    }
    cur = next;
  }
  return cur.id;
}

function targetFolderFor(ctx: Ctx, folderId: string, relativePath?: string) {
  if (!relativePath || !relativePath.includes("/")) return folderId;
  const parts = relativePath.split("/").slice(0, -1).filter(Boolean);
  let cur: string | null = folderId;
  for (const name of parts) {
    const next = ctx.db.folders.find((f) => f.parentId === cur && f.name === name && !f.deletedAt);
    if (!next) return null;
    cur = next.id;
  }
  return cur;
}

route("GET", "/policy/upload", (ctx) => ({ allowedExtensions: ctx.db.policy.allowedExtensions, maxFileSizeMB: ctx.db.policy.maxFileSizeMB }));

route("POST", "/uploads/check", async (ctx) => {
  const { folderId, items } = (await ctx.body()) as { folderId: string; items: UploadCheckItem[] };
  if (!canWriteFolder(ctx.db, ctx.user, folderId)) fail(403, "FORBIDDEN", "이 폴더에 올릴 권한이 없습니다");
  return items.map((it): UploadCheckResult => {
    const rejected = validateFile(ctx, it.name, it.size);
    const tf = targetFolderFor(ctx, folderId, it.relativePath);
    const same = tf ? liveDocs(ctx).find((d) => d.folderId === tf && d.name === it.name) : undefined;
    const visibleSame = same && evaluate(ctx.db, ctx.user, same).allowed.VIEW ? same : undefined;
    return {
      key: it.key,
      rejected,
      nameConflict: visibleSame ? { docId: visibleSame.id, version: visibleSame.versions.length, locked: !!visibleSame.lock && visibleSame.lock.userId !== ctx.user.id } : null,
      duplicates: findDuplicates(ctx, it.hash, visibleSame?.id),
    };
  });
});

route("POST", "/uploads", async (ctx) => {
  const req = (await ctx.body()) as UploadInitRequest;
  if (!req.grade || !GRADES.includes(req.grade)) fail(400, "VALIDATION", "등급을 지정해야 올릴 수 있습니다", { field: "grade" });
  if (!req.categoryId || !ctx.db.categories.some((c) => c.id === req.categoryId && c.active)) fail(400, "VALIDATION", "분류를 지정해야 올릴 수 있습니다", { field: "categoryId" });
  const rej = validateFile(ctx, req.name, req.size);
  if (rej) fail(400, "VALIDATION", rej, { field: "file" });
  if (req.targetDocId) {
    const d = ctx.db.documents.find((x) => x.id === req.targetDocId && !x.deletedAt);
    if (!d || !evaluate(ctx.db, ctx.user, d).allowed.VIEW) fail(404, "NOT_FOUND", "문서를 찾을 수 없습니다");
    if (!evaluate(ctx.db, ctx.user, d!).allowed.EDIT) fail(403, "FORBIDDEN", "편집 권한이 없습니다");
    if (!d!.lock || d!.lock.userId !== ctx.user.id) fail(409, "LOCKED", d!.lock ? `${userName(ctx.db, d!.lock.userId)} 님이 편집 중입니다` : "편집 시작(잠금) 후에 새 버전을 올릴 수 있습니다");
  } else {
    if (!canWriteFolder(ctx.db, ctx.user, req.folderId)) fail(403, "FORBIDDEN", "이 폴더에 올릴 권한이 없습니다");
    const tf = targetFolderFor(ctx, req.folderId, req.relativePath);
    const same = tf ? liveDocs(ctx).find((d) => d.folderId === tf && d.name === req.name) : undefined;
    if (same && !req.conflict) fail(409, "CONFLICT", "같은 이름의 문서가 있습니다", { docId: same.id });
    if (same && req.conflict === "NEW_VERSION") {
      if (!evaluate(ctx.db, ctx.user, same).allowed.EDIT) fail(403, "FORBIDDEN", "기존 문서에 새 버전을 올릴 권한이 없습니다");
      if (same.lock && same.lock.userId !== ctx.user.id) fail(409, "LOCKED", `${userName(ctx.db, same.lock.userId)} 님이 편집 중이라 새 버전을 올릴 수 없습니다`);
    }
  }
  const totalChunks = Math.max(1, Math.ceil(req.size / CHUNK_SIZE));
  const up = { id: nextId(ctx.db, "up"), userId: ctx.user.id, req, chunkSize: CHUNK_SIZE, received: 0, totalChunks, createdAt: nowIso(), failedOnce: false };
  ctx.db.uploads.push(up);
  chunks.set(up.id, []);
  return { uploadId: up.id, chunkSize: CHUNK_SIZE, receivedChunks: 0 };
});

function getUpload(ctx: Ctx) {
  const up = ctx.db.uploads.find((u) => u.id === ctx.params.id && u.userId === ctx.user.id);
  if (!up) fail(404, "NOT_FOUND", "업로드를 찾을 수 없습니다");
  return up!;
}

route("GET", "/uploads/:id", (ctx) => {
  const up = getUpload(ctx);
  return { uploadId: up.id, chunkSize: up.chunkSize, receivedChunks: up.received };
});

route("PUT", "/uploads/:id/chunks/:n", async (ctx) => {
  const up = getUpload(ctx);
  const n = Number(ctx.params.n);
  if (n !== up.received) fail(409, "CONFLICT", `다음 조각 번호는 ${up.received}입니다`, { expected: up.received });
  const key = `${ctx.user.id}:${up.req.name}`;
  if (/fail/i.test(up.req.name) && !failedOnce.has(key)) {
    failedOnce.add(key);
    fail(500, "INTERNAL", "저장소 쓰기에 실패했습니다 (mock 실패 재현: 파일 이름에 'fail' 포함 시 첫 시도 실패)");
  }
  const buf = new Uint8Array(await ctx.req.arrayBuffer());
  chunks.get(up.id)!.push(buf);
  up.received += 1;
  await sleep(150); // 진행률이 보이도록
  return { receivedChunks: up.received };
});

async function sha256Hex(bytes: Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(d))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

route("POST", "/uploads/:id/complete", async (ctx): Promise<UploadCompleteResult> => {
  const up = getUpload(ctx);
  if (up.received < up.totalChunks) fail(409, "CONFLICT", "아직 모든 조각이 올라오지 않았습니다", { receivedChunks: up.received });
  const parts = chunks.get(up.id)!;
  const total = parts.reduce((s, p) => s + p.length, 0);
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    bytes.set(p, off);
    off += p.length;
  }
  const ext = extOf(up.req.name);
  // 확장자만 바꾼 실행 파일 차단 (MZ 헤더)
  if (bytes[0] === 0x4d && bytes[1] === 0x5a && !["exe", "dll"].includes(ext)) {
    fail(400, "VALIDATION", "파일 내용이 확장자와 맞지 않습니다 (실행 파일로 확인됨)");
  }
  const hash = await sha256Hex(bytes);
  blobs.set(hash, bytes);
  chunks.delete(up.id);
  ctx.db.uploads = ctx.db.uploads.filter((u) => u.id !== up.id);
  const text = ["txt", "csv"].includes(ext) ? new TextDecoder().decode(bytes) : `${up.req.name}\n\n(업로드된 ${ext.toUpperCase()} 파일 · ${total.toLocaleString()} bytes)\n본문 추출은 백엔드 연동 후 제공됩니다.`;
  const req = up.req;
  const t = nowIso();
  const version = { no: 1, size: total, updatedBy: ctx.user.id, at: t, memo: req.memo || "업로드", contentHash: hash, content: text };

  let doc: DbDocument | undefined;
  let newVersion = false;
  if (req.targetDocId) doc = ctx.db.documents.find((d) => d.id === req.targetDocId);
  else {
    const folderId = ensureFolders(ctx, req.folderId, req.relativePath);
    const same = liveDocs(ctx).find((d) => d.folderId === folderId && d.name === req.name);
    if (same && req.conflict === "NEW_VERSION") doc = same;
    else {
      let name = req.name;
      if (same && req.conflict === "RENAME") {
        const base = name.replace(/\.[^.]+$/, "");
        let i = 1;
        while (liveDocs(ctx).some((d) => d.folderId === folderId && d.name === `${base} (${i}).${ext}`)) i++;
        name = `${base} (${i}).${ext}`;
      }
      const years = ctx.db.policy.retentionYearsByCategory[req.categoryId] ?? 5;
      doc = {
        id: nextId(ctx.db, "doc"),
        name,
        ext,
        folderId,
        grade: req.grade,
        categoryId: req.categoryId,
        ownerId: ctx.user.id,
        createdBy: ctx.user.id,
        createdAt: t,
        updatedBy: ctx.user.id,
        updatedAt: t,
        versions: [version],
        lock: null,
        legalHold: false,
        retentionUntil: new Date(Date.now() + years * 365 * 86400000).toISOString(),
        acl: [],
        deletedAt: null,
        deletedBy: null,
        lastViewedAt: null,
      };
      ctx.db.documents.push(doc);
      activity(ctx.db, doc.id, ctx.user.id, "UPLOAD", "문서 등록");
      audit(ctx, "UPLOAD", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: req.relativePath ? `폴더 업로드: ${req.relativePath}` : "" });
    }
  }
  if (doc && (req.targetDocId || (doc.versions[0] !== version && req.conflict === "NEW_VERSION"))) {
    newVersion = true;
    const no = doc.versions[doc.versions.length - 1].no + 1;
    doc.versions.push({ ...version, no, memo: req.memo || (req.targetDocId ? "편집 완료" : "새 버전 업로드") });
    doc.updatedAt = t;
    doc.updatedBy = ctx.user.id;
    if (req.targetDocId) doc.lock = null;
    activity(ctx.db, doc.id, ctx.user.id, "UPDATE", `${no}번 버전 등록${req.targetDocId ? " (편집 완료, 잠금 해제)" : ""}`);
    audit(ctx, "UPDATE", { targetType: "DOCUMENT", targetId: doc.id, targetName: doc.name, grade: doc.grade, detail: `${no}번 버전 등록` });
    if (doc.ownerId !== ctx.user.id)
      notify(ctx.db, doc.ownerId, "NEW_VERSION", "내 문서에 새 버전이 올라왔습니다", `${ctx.user.name} 님이 ${safeDocTitle(doc)}의 ${no}번 버전을 올렸습니다`, `/documents/${doc.id}`);
  }
  return { document: toSummary(ctx.db, doc!), duplicates: findDuplicates(ctx, hash, doc!.id), newVersion };
});
