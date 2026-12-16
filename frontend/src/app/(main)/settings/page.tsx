"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, Checkbox, PageHeader, QueryState } from "@/components/ui";
import { useToast } from "@/components/toast";
import { DelegationCard } from "@/components/approvals/DelegationCard";
import { api } from "@/lib/api/endpoints";
import { NOTIFICATION_TYPE_LABEL, ROLE_LABEL, type NotificationSettings, type NotificationType } from "@/lib/api/types";
import { useMe } from "@/lib/session";

export default function SettingsPage() {
  const me = useMe();
  const toast = useToast();
  const q = useQuery({ queryKey: ["notif-settings"], queryFn: api.notifications.settings });
  const [s, setS] = useState<NotificationSettings>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setS(q.data);
  }, [q.data]);
  const types = Object.keys(NOTIFICATION_TYPE_LABEL) as NotificationType[];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="설정" />
      <Card className="mb-4" title="내 정보">
        <dl className="grid gap-x-4 gap-y-2 p-4 text-sm sm:grid-cols-[100px_1fr]">
          <dt className="font-semibold text-muted">이름</dt>
          <dd>{me.user.name}</dd>
          <dt className="font-semibold text-muted">부서</dt>
          <dd>
            {me.user.deptName} {me.user.title}
          </dd>
          <dt className="font-semibold text-muted">역할</dt>
          <dd>{ROLE_LABEL[me.user.role]}</dd>
          <dt className="font-semibold text-muted">비밀번호</dt>
          <dd>
            <Link href="/change-password" className="text-primary-600 hover:underline">
              비밀번호 변경
            </Link>
          </dd>
        </dl>
      </Card>
      {me.user.role !== "EMPLOYEE" && <DelegationCard />}
      <Card title="알림 설정" testId="notif-settings">
        <span id="notifications" />
        <QueryState q={q}>
          {() =>
            s ? (
              <div className="p-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-muted">
                      <th className="py-2 font-semibold">알림 종류</th>
                      <th className="w-24 py-2 text-center font-semibold">화면 알림</th>
                      <th className="w-24 py-2 text-center font-semibold">이메일</th>
                    </tr>
                  </thead>
                  <tbody>
                    {types.map((t) => (
                      <tr key={t} className="border-b border-line last:border-0" data-testid={`setting-${t}`}>
                        <td className="py-2">{NOTIFICATION_TYPE_LABEL[t]}</td>
                        <td className="text-center">
                          <Checkbox aria-label={`${NOTIFICATION_TYPE_LABEL[t]} 화면 알림`} checked={s[t].inApp} onChange={(e) => setS({ ...s, [t]: { ...s[t], inApp: e.target.checked } })} data-testid={`inapp-${t}`} />
                        </td>
                        <td className="text-center">
                          <Checkbox aria-label={`${NOTIFICATION_TYPE_LABEL[t]} 이메일`} checked={s[t].email} onChange={(e) => setS({ ...s, [t]: { ...s[t], email: e.target.checked } })} data-testid={`email-${t}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 flex justify-end">
                  <Button
                    variant="primary"
                    loading={busy}
                    data-testid="settings-save"
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await api.notifications.saveSettings(s);
                        await q.refetch();
                        toast("알림 설정을 저장했습니다");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    저장
                  </Button>
                </div>
              </div>
            ) : null
          }
        </QueryState>
      </Card>
    </div>
  );
}
