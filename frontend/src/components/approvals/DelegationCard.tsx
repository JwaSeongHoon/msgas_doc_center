"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { UserCheck } from "lucide-react";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { formatDate, toDateInput } from "@/lib/format";

/** 부서장: 부재 기간과 대리 승인자 지정 */
export function DelegationCard() {
  const toast = useToast();
  const q = useQuery({ queryKey: ["delegation"], queryFn: api.delegation.get });
  const users = useQuery({ queryKey: ["dir-users", ""], queryFn: () => api.directory.users("") });
  const [userId, setUserId] = useState("");
  const [from, setFrom] = useState(() => toDateInput(new Date()));
  const [to, setTo] = useState(() => toDateInput(new Date(Date.now() + 7 * 86400000)));
  const [err, setErr] = useState<string>();
  if (!q.data?.isHead) return null;
  const d = q.data.delegate;
  return (
    <Card className="mb-4" testId="delegation-card" title={<h2 className="flex items-center gap-2 text-[15px] font-bold"><UserCheck className="h-4 w-4" />부재 시 대리 승인자 ({q.data.deptName})</h2>}>
      <div className="p-4 text-sm">
        {d ? (
          <div className="flex flex-wrap items-center gap-3">
            <p data-testid="delegation-current">
              <b>{d.userName}</b> 님이 {formatDate(d.from)} ~ {formatDate(d.to)} 동안 대신 승인합니다.
            </p>
            <Button
              size="sm"
              onClick={async () => {
                await api.delegation.set(null);
                q.refetch();
                toast("대리인 지정을 해제했습니다");
              }}
            >
              해제
            </Button>
          </div>
        ) : (
          <div className="grid items-end gap-2 sm:grid-cols-[1fr_150px_150px_auto]">
            <Field label="대리인" htmlFor="del-user">
              <Select id="del-user" value={userId} onChange={(e) => setUserId(e.target.value)}>
                <option value="">선택하세요</option>
                {users.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.deptName} {u.title})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="시작일" htmlFor="del-from">
              <Input id="del-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="종료일" htmlFor="del-to">
              <Input id="del-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Button
              variant="primary"
              data-testid="delegation-save"
              onClick={async () => {
                setErr(undefined);
                if (!userId) return setErr("대리인을 선택해 주세요");
                try {
                  await api.delegation.set({ userId, from, to });
                  q.refetch();
                  toast("대리인을 지정했습니다");
                } catch (e) {
                  setErr(e instanceof ApiError ? e.message : "저장하지 못했습니다");
                }
              }}
            >
              지정
            </Button>
            {err && <p className="text-xs text-critical-700 sm:col-span-4">{err}</p>}
          </div>
        )}
      </div>
    </Card>
  );
}
