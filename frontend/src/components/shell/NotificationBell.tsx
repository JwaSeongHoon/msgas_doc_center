"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bell } from "lucide-react";
import { cx } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { NOTIFICATION_TYPE_LABEL } from "@/lib/api/types";
import { timeAgo } from "@/lib/format";

export function NotificationBell() {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const count = useQuery({ queryKey: ["notif-count"], queryFn: api.notifications.unreadCount, refetchInterval: 5_000 });
  const list = useQuery({ queryKey: ["notifications"], queryFn: api.notifications.list, enabled: open });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["notif-count"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
    qc.invalidateQueries({ queryKey: ["home"] });
  };
  const readAll = useMutation({ mutationFn: api.notifications.readAll, onSuccess: invalidate });
  const unread = count.data?.unread ?? 0;
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`알림 ${unread}건 읽지 않음`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-md p-2 hover:bg-white/10"
        data-testid="bell"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] rounded-full bg-critical-500 px-1 text-center text-[11px] leading-[18px] font-bold" data-testid="unread-count">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-2 top-14 z-50 max-h-[70vh] overflow-hidden rounded-lg border border-line bg-white text-ink shadow-xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1 sm:w-96" data-testid="notif-popover">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-sm font-bold">알림</span>
            <button type="button" className="text-xs text-primary-600 hover:underline disabled:text-gray-400" disabled={!unread} onClick={() => readAll.mutate()} data-testid="read-all">
              모두 읽음
            </button>
          </div>
          <ul className="max-h-[52vh] divide-y divide-line overflow-y-auto">
            {list.isPending && <li className="px-3 py-6 text-center text-sm text-muted">불러오는 중…</li>}
            {list.data?.items.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">알림이 없습니다</li>}
            {list.data?.items.slice(0, 15).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  data-testid="notif-item"
                  data-type={n.type}
                  className={cx("flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-primary-50", !n.read && "bg-secondary-50/60")}
                  onClick={async () => {
                    await api.notifications.read(n.id).catch(() => {});
                    invalidate();
                    setOpen(false);
                    router.push(n.link);
                  }}
                >
                  <span className="flex items-center gap-2 text-[11px] text-muted">
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 font-semibold text-gray-700">{NOTIFICATION_TYPE_LABEL[n.type]}</span>
                    {timeAgo(n.createdAt)}
                    {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-critical-500" aria-label="읽지 않음" />}
                  </span>
                  <span className="text-sm font-semibold">{n.title}</span>
                  <span className="text-xs text-muted">{n.body}</span>
                </button>
              </li>
            ))}
          </ul>
          <Link href="/notifications" className="block border-t border-line px-3 py-2 text-center text-sm text-primary-600 hover:bg-primary-50" onClick={() => setOpen(false)}>
            전체 알림·수신 설정
          </Link>
        </div>
      )}
    </div>
  );
}
