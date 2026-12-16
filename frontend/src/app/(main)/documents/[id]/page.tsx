"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  Download,
  Edit3,
  FileSearch,
  FolderInput,
  Gavel,
  Lock,
  MoreHorizontal,
  Pencil,
  Send,
  Share2,
  Tags,
  Trash2,
  Unlock,
  Upload,
  XCircle,
  MessageSquarePlus,
} from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, Field, GradeBadge, Modal, Notice, Spinner, Tabs, Textarea, cx } from "@/components/ui";
import { useToast } from "@/components/toast";
import { FileIcon } from "@/components/docs/FileIcon";
import { PreviewViewer } from "@/components/docs/PreviewViewer";
import { ClassifyDialog, ConfirmDialog, MoveDialog, TextPromptDialog, useClassifyToast } from "@/components/docs/dialogs";
import { ShareDialog } from "@/components/docs/ShareDialog";
import { SPACE_SLUG } from "@/components/docs/FolderTree";
import { useUploads } from "@/features/upload/UploadProvider";
import { api } from "@/lib/api/endpoints";
import { ApiError, startDownload } from "@/lib/api/client";
import type { DocumentDetail } from "@/lib/api/types";
import { GRADE_LABEL } from "@/lib/api/types";
import { formatBytes, formatDate, formatDateTime, timeAgo } from "@/lib/format";
import { useMe } from "@/lib/session";
import { hashFile } from "@/lib/hash";

export default function DocumentPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <DocumentView />
    </Suspense>
  );
}

type Tab = "preview" | "info" | "versions" | "activity" | "grade";

function DocumentView() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const classifyToast = useClassifyToast();
  const [tab, setTab] = useState<Tab>((sp.get("tab") as Tab) ?? "preview");
  const [previewVersion, setPreviewVersion] = useState<number | undefined>();
  const [dialog, setDialog] = useState<null | "rename" | "move" | "classify" | "share" | "delete" | "forceUnlock" | "finishEdit" | "newVersion" | "exportDenied" | "legalHold">(null);
  const [menu, setMenu] = useState(false);
  const docQ = useQuery({ queryKey: ["doc", id], queryFn: () => api.documents.get(id), refetchInterval: 10_000 });
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (docQ.data && viewed.current !== id) {
      viewed.current = id;
      void api.documents.recordView(id).catch(() => {});
    }
  }, [docQ.data, id]);

  const previewQ = useQuery({ queryKey: ["preview", id, previewVersion], queryFn: () => api.documents.preview(id, previewVersion), enabled: !!docQ.data && tab === "preview" });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["doc", id] });
    qc.invalidateQueries({ queryKey: ["versions", id] });
    qc.invalidateQueries({ queryKey: ["activities", id] });
    qc.invalidateQueries({ queryKey: ["grade-history", id] });
    qc.invalidateQueries({ queryKey: ["preview", id] });
    qc.invalidateQueries({ queryKey: ["folder"] });
  };
  const run = (fn: () => Promise<unknown>, ok?: string) => async () => {
    try {
      await fn();
      invalidate();
      if (ok) toast(ok);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "처리하지 못했습니다", "error");
      invalidate();
    }
  };
  const download = async (version?: number) => {
    try {
      const t = await api.documents.download(id, version);
      startDownload(t.url);
      setTimeout(() => qc.invalidateQueries({ queryKey: ["activities", id] }), 800);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "다운로드하지 못했습니다", "error");
    }
  };
  const lockMut = useMutation({
    mutationFn: () => api.documents.lock(id),
    onSuccess: (r) => {
      startDownload(r.download.url);
      invalidate();
      toast("편집을 시작했습니다. 내려받은 최신 파일을 고친 뒤 '편집 완료'로 올려 주세요.");
    },
    onError: (e) => {
      toast(e instanceof ApiError ? e.message : "편집을 시작하지 못했습니다", "error");
      invalidate();
    },
  });

  if (docQ.isPending) return <Spinner />;
  if (docQ.isError) {
    if (docQ.error instanceof ApiError && docQ.error.status === 404)
      return (
        <div data-testid="doc-not-found">
          <EmptyState title="문서를 찾을 수 없습니다" description="문서가 삭제되었거나 주소가 올바르지 않습니다." action={<Link href="/" className="text-sm text-primary-600 hover:underline">홈으로</Link>} />
        </div>
      );
    return <ErrorState error={docQ.error} onRetry={() => docQ.refetch()} />;
  }
  const d = docQ.data;
  const p = d.permissions;
  const lockedByMe = d.lock?.userId === me.user.id;
  const lockedByOther = !!d.lock && !lockedByMe;
  const isAdmin = me.user.role === "ADMIN";
  const restrictions = [
    !p.DOWNLOAD && d.denyReasons.DOWNLOAD && `다운로드: ${d.denyReasons.DOWNLOAD} (미리보기만 가능)`,
    !p.SHARE && d.denyReasons.SHARE && `공유: ${d.denyReasons.SHARE}`,
    !p.DELETE && d.denyReasons.DELETE && p.VIEW && d.legalHold && `삭제: ${d.denyReasons.DELETE}`,
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto max-w-6xl">
      {/* 머리 */}
      <div className="mb-4 flex flex-col gap-3">
        <nav className="text-xs text-muted" aria-label="경로">
          <Link href={`/docs/${SPACE_SLUG[d.space]}?folder=${d.folderId}`} className="hover:underline" data-testid="doc-path">
            {d.path}
          </Link>
        </nav>
        <div className="flex flex-wrap items-start gap-3">
          <FileIcon ext={d.ext} className="mt-1 h-8 w-8" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold break-all" data-testid="doc-title">
              {d.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
              <GradeBadge grade={d.grade} />
              <Badge tone="gray">{d.categoryName}</Badge>
              <span>v{d.version}</span>
              <span>· {formatBytes(d.size)}</span>
              <span>· {d.updatedByName} {timeAgo(d.updatedAt)} 수정</span>
              {d.legalHold && (
                <Badge tone="red">
                  <Gavel className="h-3 w-3" />
                  법정 보존
                </Badge>
              )}
              {d.pendingGradeChange && <Badge tone="amber" className="font-semibold">등급 변경 승인 대기 → {GRADE_LABEL[d.pendingGradeChange.to]}</Badge>}
            </div>
          </div>
        </div>
        {d.lock && (
          <div data-testid="lock-banner">
            <Notice tone={lockedByMe ? "info" : "warn"}>
              <span className="inline-flex items-center gap-1 font-semibold">
                <Lock className="h-4 w-4" />
                {lockedByMe ? "내가 편집 중입니다" : `${d.lock.userName} 편집 중`}
              </span>{" "}
              · {formatDateTime(d.lock.since)}부터. {lockedByOther && "편집이 끝날 때까지 열람만 할 수 있습니다."}
            </Notice>
          </div>
        )}
        {/* 작업 */}
        <div className="flex flex-wrap items-center gap-2" data-testid="doc-actions">
          {p.DOWNLOAD && (
            <Button icon={<Download className="h-4 w-4" />} onClick={() => download()} data-testid="btn-download">
              다운로드
            </Button>
          )}
          {lockedByMe ? (
            <>
              <Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={() => setDialog("finishEdit")} data-testid="btn-finish-edit">
                편집 완료
              </Button>
              <Button icon={<XCircle className="h-4 w-4" />} onClick={run(() => api.documents.unlock(id), "편집을 취소했습니다. 잠금이 풀렸습니다.")} data-testid="btn-cancel-edit">
                편집 취소
              </Button>
            </>
          ) : (
            p.VIEW && (
              <>
                <Button
                  variant="primary"
                  icon={<Edit3 className="h-4 w-4" />}
                  disabled={!p.EDIT || lockedByOther}
                  loading={lockMut.isPending}
                  title={lockedByOther ? `${d.lock!.userName} 님이 편집 중입니다` : !p.EDIT ? "편집 권한이 없습니다" : undefined}
                  onClick={() => lockMut.mutate()}
                  data-testid="btn-start-edit"
                >
                  편집 시작
                </Button>
                <Button icon={<Upload className="h-4 w-4" />} disabled={!p.EDIT || lockedByOther} onClick={() => setDialog("newVersion")} data-testid="btn-new-version">
                  새 버전 올리기
                </Button>
              </>
            )
          )}
          {lockedByOther && (
            <Button icon={<MessageSquarePlus className="h-4 w-4" />} onClick={run(() => api.documents.editRequest(id), `${d.lock!.userName} 님에게 편집 요청을 보냈습니다`)} data-testid="btn-edit-request">
              편집 요청
            </Button>
          )}
          {lockedByOther && isAdmin && (
            <Button variant="danger" icon={<Unlock className="h-4 w-4" />} onClick={() => setDialog("forceUnlock")} data-testid="btn-force-unlock">
              강제 잠금 해제
            </Button>
          )}
          <Button icon={<Share2 className="h-4 w-4" />} disabled={!p.SHARE} title={d.denyReasons.SHARE} onClick={() => setDialog("share")} data-testid="btn-share">
            공유
          </Button>
          <Button icon={<Send className="h-4 w-4" />} onClick={() => (p.EXPORT ? router.push(`/approvals/new?docs=${id}`) : setDialog("exportDenied"))} data-testid="btn-export">
            반출 신청
          </Button>
          <Button icon={<Tags className="h-4 w-4" />} disabled={!p.EDIT} onClick={() => setDialog("classify")} data-testid="btn-classify">
            등급·분류
          </Button>
          <Button variant="ghost" className="text-critical-700" icon={<Trash2 className="h-4 w-4" />} disabled={!p.DELETE || lockedByOther} title={d.denyReasons.DELETE} onClick={() => setDialog("delete")} data-testid="btn-delete">
            삭제
          </Button>
          <div className="relative">
            <Button variant="ghost" icon={<MoreHorizontal className="h-4 w-4" />} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} data-testid="btn-more">
              더보기
            </Button>
            {menu && (
              <div role="menu" className="absolute right-0 z-20 mt-1 w-48 rounded-md border border-line bg-white py-1 text-sm shadow-lg" onMouseLeave={() => setMenu(false)}>
                <button role="menuitem" type="button" disabled={!p.EDIT} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-primary-50 disabled:text-gray-400" onClick={() => { setMenu(false); setDialog("rename"); }}>
                  <Pencil className="h-4 w-4" /> 이름 바꾸기
                </button>
                <button role="menuitem" type="button" disabled={!p.EDIT} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-primary-50 disabled:text-gray-400" onClick={() => { setMenu(false); setDialog("move"); }}>
                  <FolderInput className="h-4 w-4" /> 이동
                </button>
                {isAdmin && (
                  <button role="menuitem" type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-primary-50" onClick={() => { setMenu(false); setDialog("legalHold"); }} data-testid="btn-legal-hold">
                    <Gavel className="h-4 w-4" /> {d.legalHold ? "법정 보존 해제" : "법정 보존 지정"}
                  </button>
                )}
                {isAdmin && (
                  <Link role="menuitem" href={`/admin/audit?docId=${id}`} className="flex w-full items-center gap-2 px-3 py-2 hover:bg-primary-50">
                    <FileSearch className="h-4 w-4" /> 감사 로그 보기
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
        {restrictions.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-muted" data-testid="restrictions">
            {restrictions.map((r) => (
              <li key={r}>· {r}</li>
            ))}
          </ul>
        )}
      </div>

      <Card>
        <Tabs
          className="px-2"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "preview", label: previewVersion ? `미리보기 (v${previewVersion})` : "미리보기" },
            { value: "info", label: "정보" },
            { value: "versions", label: "버전" },
            { value: "activity", label: "활동 내역" },
            { value: "grade", label: "등급 이력" },
          ]}
        />
        <div className="min-h-64">
          {tab === "preview" && (
            <>
              {previewVersion && (
                <div className="flex items-center justify-between bg-accent-50 px-4 py-2 text-sm">
                  <span>이전 버전 v{previewVersion}을 보고 있습니다.</span>
                  <Button size="sm" onClick={() => setPreviewVersion(undefined)}>
                    최신 버전 보기
                  </Button>
                </div>
              )}
              <PreviewViewer q={previewQ} name={d.name} onDownload={p.DOWNLOAD ? () => download(previewVersion) : undefined} />
            </>
          )}
          {tab === "info" && <InfoTab d={d} />}
          {tab === "versions" && (
            <VersionsTab
              d={d}
              onPreview={(v) => {
                setPreviewVersion(v === d.version ? undefined : v);
                setTab("preview");
              }}
              onDownload={download}
              onRestored={() => {
                invalidate();
                toast("되돌렸습니다. 새 버전이 만들어졌습니다.");
              }}
            />
          )}
          {tab === "activity" && <ActivityTab id={id} />}
          {tab === "grade" && <GradeHistoryTab id={id} />}
        </div>
      </Card>

      <TextPromptDialog open={dialog === "rename"} onClose={() => setDialog(null)} title="이름 바꾸기" label="문서 이름" initial={d.name} onSubmit={async (name) => { await api.documents.update(id, { name }); invalidate(); toast("이름을 바꿨습니다"); }} />
      <MoveDialog open={dialog === "move"} onClose={() => setDialog(null)} title="문서 이동" initialSpace={d.space} onConfirm={async (f) => { await api.documents.update(id, { folderId: f.id }); invalidate(); toast(`'${f.name}'(으)로 옮겼습니다`); }} />
      <ClassifyDialog open={dialog === "classify"} onClose={() => setDialog(null)} docs={[d]} onDone={(r) => { invalidate(); classifyToast(r); }} />
      <ShareDialog open={dialog === "share"} onClose={() => setDialog(null)} target={{ kind: "doc", id, name: d.name }} />
      <ConfirmDialog open={dialog === "delete"} onClose={() => setDialog(null)} title="문서 삭제" danger confirmLabel="휴지통으로 이동" onConfirm={async () => { await api.documents.remove(id); toast("휴지통으로 옮겼습니다"); qc.invalidateQueries({ queryKey: ["folder"] }); router.push(`/docs/${SPACE_SLUG[d.space]}?folder=${d.folderId}`); }}>
        &apos;{d.name}&apos;을(를) 휴지통으로 옮깁니다. {"30일"} 안에 휴지통에서 복원할 수 있습니다.
      </ConfirmDialog>
      <TextPromptDialog open={dialog === "forceUnlock"} onClose={() => setDialog(null)} title="강제 잠금 해제" label="해제 사유" multiline confirmLabel="강제 해제" testId="force-unlock-dialog" onSubmit={async (reason) => { await api.documents.unlock(id, reason); invalidate(); toast("잠금을 강제로 해제했습니다"); }}>
        <p className="mb-3 text-sm text-muted">{d.lock?.userName} 님의 편집 잠금을 해제합니다. 사유와 함께 감사 로그에 기록됩니다.</p>
      </TextPromptDialog>
      <ConfirmDialog open={dialog === "legalHold"} onClose={() => setDialog(null)} title={d.legalHold ? "법정 보존 해제" : "법정 보존 지정"} onConfirm={async () => { await api.documents.update(id, { legalHold: !d.legalHold }); invalidate(); }}>
        {d.legalHold ? "법정 보존을 해제하면 이 문서를 삭제할 수 있게 됩니다." : "법정 보존으로 지정하면 이 문서는 삭제할 수 없습니다."}
      </ConfirmDialog>
      <Modal open={dialog === "exportDenied"} onClose={() => setDialog(null)} title="반출을 신청할 수 없습니다" testId="export-denied" footer={<Button onClick={() => setDialog(null)}>확인</Button>}>
        <p className="text-sm">{d.denyReasons.EXPORT ?? "이 문서는 반출을 신청할 수 없습니다."}</p>
        <p className="mt-2 text-xs text-muted">반출 신청 자격이 필요하면 보안 담당자에게 문의해 주세요.</p>
      </Modal>
      <VersionUploadDialog open={dialog === "finishEdit" || dialog === "newVersion"} mode={dialog === "finishEdit" ? "finish" : "new"} doc={d} onClose={() => setDialog(null)} onDone={invalidate} />
    </div>
  );
}

function VersionUploadDialog({ open, mode, doc, onClose, onDone }: { open: boolean; mode: "finish" | "new"; doc: DocumentDetail; onClose: () => void; onDone: () => void }) {
  const { enqueue, onComplete } = useUploads();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  useEffect(() => {
    if (open) {
      setFile(null);
      setMemo("");
      setErr(undefined);
    }
  }, [open]);
  useEffect(() => onComplete((it) => it.docId === doc.id && onDone()), [onComplete, doc.id, onDone]);
  async function submit() {
    if (!file) {
      setErr("올릴 파일을 선택해 주세요");
      return;
    }
    setBusy(true);
    try {
      if (mode === "new") await api.documents.lock(doc.id); // 새 버전도 잠금을 거쳐 올립니다
      enqueue([
        {
          key: `v${Date.now()}`,
          file,
          name: doc.name,
          size: file.size,
          hash: await hashFile(file),
          folderId: doc.folderId,
          grade: doc.grade,
          categoryId: doc.categoryId,
          targetDocId: doc.id,
          memo: memo || undefined,
        },
      ]);
      toast("새 버전을 올리는 중입니다");
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "올리지 못했습니다");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === "finish" ? "편집 완료: 새 버전 올리기" : "새 버전 올리기"}
      testId="version-upload-dialog"
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" loading={busy} onClick={submit} data-testid="version-upload-submit">
            올리기 (v{doc.version + 1})
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="파일" htmlFor="ver-file" required error={err}>
          <input id="ver-file" type="file" data-testid="version-file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        </Field>
        <Field label="변경 메모" htmlFor="ver-memo">
          <Textarea id="ver-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="무엇을 고쳤는지 적어 주세요" />
        </Field>
        {mode === "finish" && <p className="text-xs text-muted">올리기가 끝나면 편집 잠금이 자동으로 풀립니다.</p>}
      </div>
    </Modal>
  );
}

function InfoTab({ d }: { d: DocumentDetail }) {
  const rows: [string, React.ReactNode][] = [
    ["이름", d.name],
    ["경로", d.path],
    ["등급", <GradeBadge key="g" grade={d.grade} />],
    ["분류", d.categoryName],
    ["소유자", d.ownerName],
    ["작성자", `${d.createdByName} · ${formatDateTime(d.createdAt)}`],
    ["수정자", `${d.updatedByName} · ${formatDateTime(d.updatedAt)}`],
    ["부서", d.deptName ?? "-"],
    ["크기", formatBytes(d.size)],
    ["버전", `v${d.version}`],
    ["보존 기한", d.retentionUntil ? formatDate(d.retentionUntil) : "-"],
    ["법정 보존", d.legalHold ? "예 (삭제 불가)" : "아니요"],
    ["마지막 열람", formatDateTime(d.lastViewedAt)],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-[140px_1fr]" data-testid="info-tab">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-semibold text-muted">{k}</dt>
          <dd className="break-all">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function VersionsTab({ d, onPreview, onDownload, onRestored }: { d: DocumentDetail; onPreview: (v: number) => void; onDownload: (v: number) => void; onRestored: () => void }) {
  const q = useQuery({ queryKey: ["versions", d.id], queryFn: () => api.documents.versions(d.id) });
  const [restore, setRestore] = useState<number | null>(null);
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <ul className="divide-y divide-line" data-testid="versions">
        {q.data.map((v) => (
          <li key={v.no} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm" data-testid="version-row" data-version={v.no}>
            <span className={cx("w-10 font-bold", v.no === d.version && "text-primary-600")}>v{v.no}</span>
            <span className="min-w-0 flex-1">
              <span className="block">{v.memo || "-"}</span>
              <span className="block text-xs text-muted">
                {v.updatedByName} · {formatDateTime(v.at)} · {formatBytes(v.size)}
                {v.no === d.version && " · 현재 버전"}
              </span>
            </span>
            <Button size="sm" onClick={() => onPreview(v.no)}>
              보기
            </Button>
            {d.permissions.DOWNLOAD && (
              <Button size="sm" onClick={() => onDownload(v.no)}>
                내려받기
              </Button>
            )}
            {d.permissions.EDIT && v.no !== d.version && (
              <Button size="sm" disabled={!!d.lock} onClick={() => setRestore(v.no)} data-testid={`restore-${v.no}`}>
                되돌리기
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={restore !== null}
        onClose={() => setRestore(null)}
        title={`v${restore}(으)로 되돌리기`}
        confirmLabel="되돌리기"
        onConfirm={async () => {
          await api.documents.restoreVersion(d.id, restore!);
          q.refetch();
          onRestored();
        }}
      >
        v{restore}의 내용으로 새 버전(v{d.version + 1})을 만듭니다. 기존 버전은 모두 그대로 남습니다.
      </ConfirmDialog>
    </>
  );
}

const ACT_LABEL: Record<string, string> = {
  VIEW: "열람",
  DOWNLOAD: "다운로드",
  UPLOAD: "등록",
  UPDATE: "수정",
  SHARE: "공유",
  EXPORT: "반출",
  GRADE_CHANGE: "등급·분류",
  LOCK: "잠금",
  UNLOCK: "잠금 해제",
  RENAME: "이름 변경",
  MOVE: "이동",
  DELETE: "삭제",
  RESTORE: "복원",
};
function ActivityTab({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["activities", id], queryFn: () => api.documents.activities(id), retry: false });
  if (q.isPending) return <Spinner />;
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.status === 403) return <EmptyState title="활동 내역은 편집 권한자만 볼 수 있습니다" />;
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  }
  if (!q.data.length) return <EmptyState title="활동 내역이 없습니다" />;
  return (
    <ol className="divide-y divide-line" data-testid="activities">
      {q.data.map((a) => (
        <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm" data-testid="activity-row" data-at={a.at}>
          <span className="w-36 shrink-0 text-xs text-muted">{formatDateTime(a.at)}</span>
          <Badge tone={a.type === "DOWNLOAD" || a.type === "EXPORT" ? "amber" : a.type === "DELETE" ? "red" : "gray"}>{ACT_LABEL[a.type] ?? a.type}</Badge>
          <span className="min-w-0 flex-1 truncate">
            <b>{a.userName}</b> · {a.detail}
          </span>
        </li>
      ))}
    </ol>
  );
}

function GradeHistoryTab({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["grade-history", id], queryFn: () => api.documents.gradeHistory(id) });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data.length) return <EmptyState title="등급·분류 변경 이력이 없습니다" />;
  const ST = { APPLIED: ["반영", "green"], PENDING: ["승인 대기", "amber"], APPROVED: ["승인·반영", "green"], REJECTED: ["반려", "red"] } as const;
  return (
    <ol className="divide-y divide-line" data-testid="grade-history">
      {q.data.map((g) => (
        <li key={g.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm" data-testid="grade-history-row">
          <span className="w-36 shrink-0 text-xs text-muted">{formatDateTime(g.at)}</span>
          {g.fromCategory ? (
            <span>
              분류 {g.fromCategory} → {g.toCategory}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <GradeBadge grade={g.fromGrade} /> → <GradeBadge grade={g.toGrade} />
            </span>
          )}
          <Badge tone={ST[g.status][1]}>{ST[g.status][0]}</Badge>
          <span className="min-w-0 flex-1 text-muted">
            {g.byName}
            {g.reason && ` · ${g.reason}`}
          </span>
        </li>
      ))}
    </ol>
  );
}

