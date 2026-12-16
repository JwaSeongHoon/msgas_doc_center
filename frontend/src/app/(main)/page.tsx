"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Bell, ChevronRight } from "lucide-react";
import { Badge, Card, EmptyState, ErrorState, GradeBadge, PageHeader, Spinner } from "@/components/ui";
import { FileIcon } from "@/components/docs/FileIcon";
import { api } from "@/lib/api/endpoints";
import { EXPORT_STATUS_LABEL, GRADE_LABEL, NOTIFICATION_TYPE_LABEL } from "@/lib/api/types";
import { timeAgo } from "@/lib/format";
import { useMe } from "@/lib/session";
import { STATUS_TONE } from "@/lib/labels";


function Section({ title, href, testId, children, count }: { title: string; href: string; testId: string; children: React.ReactNode; count?: number }) {
  return (
    <Card
      testId={testId}
      title={
        <h2 className="text-[15px] font-bold">
          {title}
          {count !== undefined && <span className="ml-1 text-primary-600">{count}</span>}
        </h2>
      }
      action={
        <Link href={href} className="flex items-center text-xs text-primary-600 hover:underline">
          전체 보기
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      }
    >
      <div className="min-h-32">{children}</div>
    </Card>
  );
}
const Empty = ({ t }: { t: string }) => (
  <div data-testid="state-empty" className="flex h-32 items-center justify-center px-4 text-center text-sm text-muted">
    {t}
  </div>
);

export default function HomePage() {
  const me = useMe();
  const q = useQuery({ queryKey: ["home"], queryFn: api.home });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const docItem = (doc: (typeof d.recentViewed)[number], sub: string) => (
    <li key={doc.id}>
      <Link href={`/documents/${doc.id}`} className="flex items-center gap-2 px-4 py-2 hover:bg-primary-50" data-testid="home-item">
        <FileIcon ext={doc.ext} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{doc.name}</span>
          <span className="block truncate text-xs text-muted">{sub}</span>
        </span>
        <GradeBadge grade={doc.grade} />
      </Link>
    </li>
  );
  return (
    <div>
      <PageHeader title={`${me.user.name} 님, 안녕하세요`} description="내 할 일과 최근 활동입니다." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {d.pendingApprovals && (
          <Section title="처리할 결재" href="/approvals" testId="home-approvals" count={d.pendingApprovals.exports.length + d.pendingApprovals.gradeChanges.length}>
            {d.pendingApprovals.exports.length + d.pendingApprovals.gradeChanges.length === 0 ? (
              <Empty t="처리할 결재가 없습니다" />
            ) : (
              <ul className="divide-y divide-line">
                {d.pendingApprovals.exports.map((e) => (
                  <li key={e.id}>
                    <Link href={`/approvals/${e.id}`} className="flex items-center gap-2 px-4 py-2 hover:bg-primary-50" data-testid="home-item">
                      <Badge tone="amber">반출</Badge>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {e.requesterName} · {e.documents.length}건 → {e.recipient}
                      </span>
                      <span className="text-xs text-muted">{timeAgo(e.createdAt)}</span>
                    </Link>
                  </li>
                ))}
                {d.pendingApprovals.gradeChanges.map((g) => (
                  <li key={g.id}>
                    <Link href="/approvals?tab=grade" className="flex items-center gap-2 px-4 py-2 hover:bg-primary-50" data-testid="home-item">
                      <Badge tone="blue">등급</Badge>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {g.requesterName} · {GRADE_LABEL[g.fromGrade]} → {GRADE_LABEL[g.toGrade]}
                      </span>
                      <span className="text-xs text-muted">{timeAgo(g.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
        <Section title="최근 연 문서" href="/search" testId="home-recent-viewed">
          {d.recentViewed.length === 0 ? <Empty t="최근에 연 문서가 없습니다" /> : <ul className="divide-y divide-line">{d.recentViewed.map((x) => docItem(x, x.path))}</ul>}
        </Section>
        <Section title="내가 최근 올린 문서" href="/docs/my" testId="home-recent-uploaded">
          {d.recentUploaded.length === 0 ? <Empty t="올린 문서가 없습니다" /> : <ul className="divide-y divide-line">{d.recentUploaded.map((x) => docItem(x, `${timeAgo(x.createdAt)} · ${x.path}`))}</ul>}
        </Section>
        <Section title="나에게 공유된 문서" href="/shared" testId="home-shared">
          {d.sharedWithMe.length === 0 ? (
            <Empty t="공유받은 문서가 없습니다" />
          ) : (
            <ul className="divide-y divide-line">
              {d.sharedWithMe.map((s) => (
                <li key={s.id}>
                  <Link href={s.docId ? `/documents/${s.docId}` : "/shared"} className="flex items-center gap-2 px-4 py-2 hover:bg-primary-50" data-testid="home-item">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{s.itemName}</span>
                      <span className="block text-xs text-muted">
                        {s.createdByName} · {s.perm === "EDIT" ? "편집" : "열람"} · {timeAgo(s.createdAt)}
                      </span>
                    </span>
                    {s.itemGrade && <GradeBadge grade={s.itemGrade} />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="내 반출 신청" href="/approvals?tab=mine" testId="home-exports">
          {d.myExports.length === 0 ? (
            <Empty t="반출 신청 내역이 없습니다" />
          ) : (
            <ul className="divide-y divide-line">
              {d.myExports.map((e) => (
                <li key={e.id}>
                  <Link href={`/approvals/${e.id}`} className="flex items-center gap-2 px-4 py-2 hover:bg-primary-50" data-testid="home-item">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{e.documents.map((x) => x.name).join(", ")}</span>
                      <span className="block text-xs text-muted">
                        {e.recipient} · {timeAgo(e.createdAt)}
                      </span>
                    </span>
                    <Badge tone={STATUS_TONE[e.status]}>{EXPORT_STATUS_LABEL[e.status]}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="읽지 않은 알림" href="/notifications" testId="home-notifications">
          {d.unreadNotifications.length === 0 ? (
            <Empty t="읽지 않은 알림이 없습니다" />
          ) : (
            <ul className="divide-y divide-line">
              {d.unreadNotifications.map((n) => (
                <li key={n.id}>
                  <Link href={n.link} className="flex items-center gap-2 px-4 py-2 hover:bg-primary-50" data-testid="home-item">
                    <Bell className="h-4 w-4 shrink-0 text-accent-500" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{n.title}</span>
                      <span className="block text-xs text-muted">
                        {NOTIFICATION_TYPE_LABEL[n.type]} · {timeAgo(n.createdAt)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      {d.recentViewed.length + d.recentUploaded.length + d.sharedWithMe.length + d.myExports.length === 0 && (
        <EmptyState title="아직 활동이 없습니다" description="문서를 올리거나 열면 이곳에 표시됩니다." />
      )}
    </div>
  );
}
