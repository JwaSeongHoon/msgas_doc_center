"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Download, Eye, XCircle } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, GradeBadge, Modal, Notice, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/toast";
import { FileIcon } from "@/components/docs/FileIcon";
import { PreviewViewer } from "@/components/docs/PreviewViewer";
import { TextPromptDialog } from "@/components/docs/dialogs";
import { api } from "@/lib/api/endpoints";
import { ApiError, startDownload } from "@/lib/api/client";
import { EXPORT_STATUS_LABEL } from "@/lib/api/types";
import { STATUS_TONE } from "@/lib/labels";
import { formatDateTime } from "@/lib/format";

export default function ExportDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["export", id], queryFn: () => api.exports.get(id), refetchInterval: 10_000 });
  const [preview, setPreview] = useState<{ docId: string; name: string } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const pq = useQuery({ queryKey: ["export-preview", id, preview?.docId], queryFn: () => api.exports.preview(id, preview!.docId), enabled: !!preview });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["export", id] });
    qc.invalidateQueries({ queryKey: ["exports"] });
    qc.invalidateQueries({ queryKey: ["approvals-count"] });
    qc.invalidateQueries({ queryKey: ["home"] });
  };
  if (q.isPending) return <Spinner />;
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.status === 404) return <EmptyState title="결재 건을 찾을 수 없습니다" />;
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  }
  const e = q.data;
  const remaining = e.maxDownloads - e.downloadCount;
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            반출 결재 {e.id}
            <Badge tone={STATUS_TONE[e.status]} className="text-sm" >
              <span data-testid="export-status">{EXPORT_STATUS_LABEL[e.status]}</span>
            </Badge>
          </span>
        }
        description={`${e.requesterName}(${e.requesterDept}) · ${formatDateTime(e.createdAt)} 신청`}
        actions={
          e.canAct ? (
            <>
              <Button
                variant="primary"
                icon={<CheckCircle2 className="h-4 w-4" />}
                loading={busy}
                data-testid="btn-approve"
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.exports.approve(id);
                    toast("승인했습니다");
                    refresh();
                  } catch (x) {
                    toast(x instanceof ApiError ? x.message : "승인하지 못했습니다", "error");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                승인
              </Button>
              <Button icon={<XCircle className="h-4 w-4" />} onClick={() => setRejecting(true)} data-testid="btn-reject">
                반려
              </Button>
            </>
          ) : undefined
        }
      />
      {e.status === "REJECTED" && e.rejectReason && (
        <div className="mb-4" data-testid="reject-reason">
          <Notice tone="error">
            <b>반려 사유:</b> {e.rejectReason}
          </Notice>
        </div>
      )}
      {e.status === "PENDING_ADMIN" && (
        <div className="mb-4">
          <Notice tone="warn">기밀 문서가 포함되어 부서장 승인 후 관리자 승인을 기다리고 있습니다.</Notice>
        </div>
      )}
      {e.status === "EXPIRED" && (
        <div className="mb-4" data-testid="expired-notice">
          <Notice tone="warn">다운로드 기간 또는 횟수가 지나 만료되었습니다. 다시 반출하려면 새로 신청해 주세요.</Notice>
        </div>
      )}
      {e.canDownload && (
        <div className="mb-4">
          <Notice>
            승인되었습니다. {e.downloadExpiresAt && `${formatDateTime(e.downloadExpiresAt)}까지`} 남은 다운로드 {remaining}회 안에서 반출용 파일을 내려받을 수 있습니다.
          </Notice>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-[1fr_280px]">
        <div className="flex flex-col gap-4">
          <Card title={`대상 문서 (${e.documents.length})`}>
            <ul className="divide-y divide-line">
              {e.documents.map((d) => (
                <li key={d.docId} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm" data-testid="export-doc">
                  <FileIcon ext={d.ext} />
                  <span className="min-w-0 flex-1 truncate">
                    {d.name} <span className="text-xs text-muted">(v{d.version} 승인 대상)</span>
                  </span>
                  <GradeBadge grade={d.grade} />
                  <Button size="sm" icon={<Eye className="h-4 w-4" />} onClick={() => setPreview({ docId: d.docId, name: d.name })} data-testid="export-preview">
                    미리보기
                  </Button>
                  {e.canDownload && (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<Download className="h-4 w-4" />}
                      data-testid="export-download"
                      onClick={async () => {
                        try {
                          const t = await api.exports.download(id, d.docId);
                          startDownload(t.url);
                          setTimeout(refresh, 500);
                        } catch (x) {
                          toast(x instanceof ApiError ? x.message : "내려받지 못했습니다", "error");
                          refresh();
                        }
                      }}
                    >
                      반출용 다운로드
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          <Card title="신청 내용">
            <dl className="grid gap-x-4 gap-y-2 p-4 text-sm sm:grid-cols-[100px_1fr]">
              <dt className="font-semibold text-muted">받는 곳</dt>
              <dd>{e.recipient}</dd>
              <dt className="font-semibold text-muted">목적</dt>
              <dd>{e.purpose}</dd>
              <dt className="font-semibold text-muted">반출 방법</dt>
              <dd>{e.method}</dd>
              <dt className="font-semibold text-muted">사유</dt>
              <dd className="whitespace-pre-wrap">{e.reason}</dd>
              <dt className="font-semibold text-muted">승인자</dt>
              <dd data-testid="export-approver">{e.approverName ?? "-"}</dd>
              <dt className="font-semibold text-muted">다운로드</dt>
              <dd>
                {e.downloadCount}/{e.maxDownloads}회 {e.downloadExpiresAt && `· ${formatDateTime(e.downloadExpiresAt)}까지`}
              </dd>
            </dl>
          </Card>
        </div>
        <Card title="처리 이력">
          <ol className="flex flex-col gap-3 p-4 text-sm" data-testid="export-history">
            {e.history.map((h, i) => (
              <li key={i} className="border-l-2 border-primary-200 pl-3">
                <p className="font-semibold">{h.action}</p>
                <p className="text-xs text-muted">
                  {h.byName} · {formatDateTime(h.at)}
                </p>
                {h.comment && <p className="mt-0.5 text-xs">{h.comment}</p>}
              </li>
            ))}
          </ol>
          <p className="px-4 pb-4 text-xs text-muted">
            <Link href="/approvals" className="text-primary-600 hover:underline">
              결재 목록으로
            </Link>
          </p>
        </Card>
      </div>
      <Modal open={!!preview} onClose={() => setPreview(null)} title={`미리보기: ${preview?.name ?? ""}`} width="max-w-4xl" testId="export-preview-modal">
        {preview && <PreviewViewer q={pq} name={preview.name} />}
      </Modal>
      <TextPromptDialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title="반려"
        label="반려 사유"
        multiline
        confirmLabel="반려"
        testId="reject-dialog"
        onSubmit={async (reason) => {
          await api.exports.reject(id, reason);
          toast("반려했습니다");
          refresh();
        }}
      />
    </div>
  );
}
