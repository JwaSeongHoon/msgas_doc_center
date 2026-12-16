"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCheck, Settings } from "lucide-react";
import { Badge, Button, Card, EmptyState, PageHeader, QueryState, Tabs, cx } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { NOTIFICATION_TYPE_LABEL } from "@/lib/api/types";
import { timeAgo, formatDateTime } from "@/lib/format";

export default function NotificationsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const q = useQuery({ queryKey: ["notifications"], queryFn: api.notifications.list });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["notif-count"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
    qc.invalidateQueries({ queryKey: ["home"] });
  };
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="알림"
        actions={
          <>
            <Button icon={<CheckCheck className="h-4 w-4" />} data-testid="page-read-all" onClick={async () => { await api.notifications.readAll(); refresh(); }}>
              모두 읽음
            </Button>
            <Link href="/settings#notifications">
              <Button icon={<Settings className="h-4 w-4" />}>알림 설정</Button>
            </Link>
          </>
        }
      />
      <Card>
        <Tabs className="px-2" value={filter} onChange={setFilter} tabs={[{ value: "all", label: "전체" }, { value: "unread", label: `읽지 않음${q.data ? ` (${q.data.unread})` : ""}` }]} />
        <QueryState q={q} empty={<EmptyState title="알림이 없습니다" />}>
          {(d) => {
            const items = filter === "unread" ? d.items.filter((n) => !n.read) : d.items;
            if (!items.length) return <EmptyState title="읽지 않은 알림이 없습니다" />;
            return (
              <ul className="divide-y divide-line" data-testid="notif-list">
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      data-testid="notif-row"
                      data-type={n.type}
                      data-read={n.read ? "true" : "false"}
                      className={cx("flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-primary-50", !n.read && "bg-secondary-50/40")}
                      onClick={async () => {
                        if (!n.read) await api.notifications.read(n.id);
                        refresh();
                        router.push(n.link);
                      }}
                    >
                      <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-critical-500")} aria-label={n.read ? undefined : "읽지 않음"} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge tone="blue">{NOTIFICATION_TYPE_LABEL[n.type]}</Badge>
                          <span className={cx("text-sm", !n.read && "font-semibold")}>{n.title}</span>
                        </span>
                        <span className="mt-0.5 block text-sm text-muted">{n.body}</span>
                      </span>
                      <time className="shrink-0 text-xs text-muted" title={formatDateTime(n.createdAt)}>
                        {timeAgo(n.createdAt)}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
            );
          }}
        </QueryState>
      </Card>
    </div>
  );
}
