"use client";
/** 개발·시연 전용: mock 사용자 전환, 응답 시나리오(정상/빈 목록/오류/지연), 세션 만료, 데이터 초기화 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { Modal, Button, cx } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { ROLE_LABEL, type Role } from "@/lib/api/types";
import { useMeQuery } from "@/lib/session";

const SCENARIOS = [
  ["normal", "정상"],
  ["empty", "빈 목록"],
  ["error", "오류"],
  ["slow", "느린 응답"],
] as const;

export function DevPanel() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const me = useMeQuery().data!;
  const users = useQuery({ queryKey: ["dev-users"], queryFn: api.dev.users, enabled: open });
  const scenario = users.data?.scenario ?? "normal";
  const roles: Role[] = ["EMPLOYEE", "MANAGER", "ADMIN"];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1 rounded-md border border-white/30 px-2 py-1 text-xs hover:bg-white/10" data-testid="dev-open">
        <FlaskConical className="h-4 w-4" />
        <span className="hidden sm:inline">시연</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="시연 도구 (mock 전용)" width="max-w-2xl" testId="dev-panel">
        <section className="mb-5">
          <h3 className="mb-2 text-sm font-bold">사용자 전환</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            {roles.map((r) => (
              <div key={r}>
                <p className="mb-1 text-xs font-semibold text-muted">{ROLE_LABEL[r]}</p>
                <ul className="flex flex-col gap-1">
                  {users.data?.items
                    .filter((u) => u.role === r)
                    .map((u) => (
                      <li key={u.id}>
                        <button
                          type="button"
                          data-testid={`switch-${u.loginId}`}
                          className={cx("w-full rounded border px-2 py-1 text-left text-xs hover:bg-primary-50", u.id === me.user.id ? "border-primary-600 bg-primary-50" : "border-line")}
                          onClick={async () => {
                            await api.dev.switchUser(u.id);
                            qc.clear();
                            window.location.reload();
                          }}
                        >
                          <b>{u.name}</b> ({u.loginId}) · {u.deptName}
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
        <section className="mb-5">
          <h3 className="mb-2 text-sm font-bold">목록 API 응답 시나리오</h3>
          <div className="flex flex-wrap gap-2">
            {SCENARIOS.map(([v, l]) => (
              <Button
                key={v}
                size="sm"
                variant={scenario === v ? "primary" : "outline"}
                data-testid={`scenario-${v}`}
                onClick={async () => {
                  await api.dev.setScenario(v);
                  await qc.invalidateQueries();
                  users.refetch();
                }}
              >
                {l}
              </Button>
            ))}
          </div>
        </section>
        <section className="flex flex-wrap gap-2">
          <Button size="sm" data-testid="dev-expire" onClick={async () => { await api.dev.expireSession(); setOpen(false); qc.invalidateQueries(); }}>
            세션 만료시키기
          </Button>
          <Button size="sm" onClick={async () => { await api.dev.setStorage(Math.round(2.4 * 1024 ** 3)); qc.invalidateQueries(); }}>
            스토리지 사용률 경고 재현
          </Button>
          <Button size="sm" variant="danger" onClick={async () => {
              await api.dev.reset();
              // 전체 새로 고침으로 초기 상태에서 다시 시작
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign("/login");
            }}>
            mock 데이터 초기화
          </Button>
        </section>
        <p className="mt-4 text-xs text-muted">업로드 실패 재현: 파일 이름에 &apos;fail&apos;이 들어간 파일은 첫 시도에서 실패합니다.</p>
      </Modal>
    </>
  );
}
