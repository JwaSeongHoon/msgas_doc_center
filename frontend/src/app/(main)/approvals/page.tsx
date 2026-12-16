"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Plus } from "lucide-react";
import { Badge, Button, Card, EmptyState, GradeBadge, PageHeader, QueryState, Spinner, Tabs } from "@/components/ui";
import { useToast } from "@/components/toast";
import { TextPromptDialog } from "@/components/docs/dialogs";
import { DelegationCard } from "@/components/approvals/DelegationCard";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { EXPORT_STATUS_LABEL, type ExportRequest } from "@/lib/api/types";
import { STATUS_TONE } from "@/lib/labels";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useMe } from "@/lib/session";

type Tab = "todo" | "mine" | "done" | "grade";

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <View />
    </Suspense>
  );
}

function View() {
  const me = useMe();
  const sp = useSearchParams();
  const router = useRouter();
  const tabs: { value: Tab; label: string }[] = [
    ...(me.canApprove ? [{ value: "todo" as Tab, label: "결재 대기" }] : []),
    { value: "mine", label: "내 신청" },
    ...(me.canApprove ? [{ value: "done" as Tab, label: "처리 내역" }] : []),
    { value: "grade", label: "등급 변경 요청" },
  ];
  const requested = sp.get("tab") as Tab | null;
  const tab: Tab = requested && tabs.some((t) => t.value === requested) ? requested : tabs[0].value;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="결재"
        description="외부 반출 승인과 등급 하향 승인을 처리합니다."
        actions={
          <Link href="/approvals/new">
            <Button variant="primary" icon={<Plus className="h-4 w-4" />}>
              반출 신청
            </Button>
          </Link>
        }
      />
      {me.user.role !== "EMPLOYEE" && <DelegationCard />}
      <Card>
        <Tabs className="px-2" value={tab} onChange={(t) => router.replace(`/approvals?tab=${t}`)} tabs={tabs} />
        {tab === "grade" ? <GradeRequests canApprove={me.canApprove} /> : <ExportList box={tab} />}
      </Card>
    </div>
  );
}

function ExportList({ box }: { box: "todo" | "mine" | "done" }) {
  const q = useQuery({ queryKey: ["exports", box], queryFn: () => api.exports.list(box) });
  const empty = { todo: "처리할 결재가 없습니다", mine: "반출 신청 내역이 없습니다", done: "처리한 결재가 없습니다" }[box];
  return (
    <QueryState q={q} empty={<EmptyState title={empty} />}>
      {(list) => (
        <ul className="divide-y divide-line" data-testid={`exports-${box}`}>
          {list.map((e: ExportRequest) => (
            <li key={e.id}>
              <Link href={`/approvals/${e.id}`} className="flex flex-wrap items-center gap-2 px-4 py-3 hover:bg-primary-50" data-testid="export-row" data-id={e.id} data-status={e.status}>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{e.documents.map((d) => d.name).join(", ")}</p>
                  <p className="text-xs text-muted">
                    {e.id} · {e.requesterName}({e.requesterDept}) → {e.recipient} · {timeAgo(e.createdAt)}
                    {e.approverName && ` · 승인자 ${e.approverName}`}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {e.documents.slice(0, 2).map((d) => (
                    <GradeBadge key={d.docId} grade={d.grade} />
                  ))}
                </div>
                <Badge tone={STATUS_TONE[e.status]}>{EXPORT_STATUS_LABEL[e.status]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </QueryState>
  );
}

function GradeRequests({ canApprove }: { canApprove: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [box, setBox] = useState<"todo" | "mine">(canApprove ? "todo" : "mine");
  const [reject, setReject] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["grade-requests", box], queryFn: () => api.gradeRequests.list(box) });
  const done = () => {
    qc.invalidateQueries({ queryKey: ["grade-requests"] });
    qc.invalidateQueries({ queryKey: ["approvals-count"] });
    qc.invalidateQueries({ queryKey: ["doc"] });
  };
  const ST = { PENDING: ["승인 대기", "amber"], APPROVED: ["승인", "green"], REJECTED: ["반려", "red"] } as const;
  return (
    <div>
      {canApprove && (
        <div className="flex gap-2 px-4 pt-3">
          <Button size="sm" variant={box === "todo" ? "primary" : "outline"} onClick={() => setBox("todo")}>
            내가 처리할 요청
          </Button>
          <Button size="sm" variant={box === "mine" ? "primary" : "outline"} onClick={() => setBox("mine")}>
            내 요청
          </Button>
        </div>
      )}
      <QueryState q={q} empty={<EmptyState title="등급 변경 요청이 없습니다" />}>
        {(list) => (
          <ul className="divide-y divide-line" data-testid="grade-requests">
            {list.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-2 px-4 py-3" data-testid="grade-request-row" data-doc-id={g.docId}>
                <div className="min-w-0 flex-1">
                  <Link href={`/documents/${g.docId}`} className="font-semibold hover:underline">
                    {g.docName}
                  </Link>
                  <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                    <GradeBadge grade={g.fromGrade} /> → <GradeBadge grade={g.toGrade} /> · {g.requesterName} · {formatDateTime(g.createdAt)} · 사유: {g.reason}
                  </p>
                </div>
                <Badge tone={ST[g.status][1]}>{ST[g.status][0]}</Badge>
                {box === "todo" && g.status === "PENDING" && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      data-testid="grade-approve"
                      onClick={async () => {
                        try {
                          await api.gradeRequests.approve(g.id);
                          toast("등급 변경을 승인했습니다");
                          done();
                        } catch (e) {
                          toast(e instanceof ApiError ? e.message : "처리하지 못했습니다", "error");
                        }
                      }}
                    >
                      승인
                    </Button>
                    <Button size="sm" onClick={() => setReject(g.id)}>
                      반려
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      <TextPromptDialog
        open={!!reject}
        onClose={() => setReject(null)}
        title="등급 변경 반려"
        label="반려 사유"
        multiline
        confirmLabel="반려"
        onSubmit={async (reason) => {
          await api.gradeRequests.reject(reject!, reason);
          toast("반려했습니다");
          done();
        }}
      />
    </div>
  );
}
