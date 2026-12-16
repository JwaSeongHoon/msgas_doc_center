"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Download, FileText, History, Send, X } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, Field, GradeBadge, Input, PageHeader, Select, Spinner, cx } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { AUDIT_ACTION_LABEL, GRADES, GRADE_LABEL, type AuditAction } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";

const KEYS = ["from", "to", "userId", "deptId", "docId", "grade", "result"] as const;

export default function AuditPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <View />
    </Suspense>
  );
}

function View() {
  const sp = useSearchParams();
  const router = useRouter();
  const query: Record<string, string | string[] | number | undefined> = {};
  for (const k of KEYS) query[k] = sp.get(k) ?? undefined;
  query.action = sp.getAll("action");
  query.page = Number(sp.get("page") ?? 1);
  query.pageSize = 50;
  const q = useQuery({ queryKey: ["audit", sp.toString()], queryFn: () => api.admin.audit(query), placeholderData: keepPreviousData });
  const users = useQuery({ queryKey: ["admin-users", "all"], queryFn: () => api.admin.users({}) });
  const depts = useQuery({ queryKey: ["admin-depts"], queryFn: api.admin.depts });
  const set = (mut: (p: URLSearchParams) => void, keepPage = false) => {
    const p = new URLSearchParams(sp.toString());
    mut(p);
    if (!keepPage) p.delete("page");
    router.push(`/admin/audit?${p.toString()}`);
  };
  const setOne = (k: string, v: string) => set((p) => (v ? p.set(k, v) : p.delete(k)));
  const actions = sp.getAll("action");
  const totalPages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  const page = q.data?.page ?? 1;
  const docFilterName = sp.get("docId") && q.data?.items.find((a) => a.targetId === sp.get("docId"))?.targetName;

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="감사 로그"
        description="누가 언제 무엇을 했는지 조회합니다. 기록은 수정하거나 지울 수 없습니다."
        actions={
          <a href={api.admin.auditExportUrl(query)} download data-testid="audit-export">
            <Button icon={<Download className="h-4 w-4" />}>조회 결과 내보내기 (CSV)</Button>
          </a>
        }
      />
      <Card className="mb-4">
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8" data-testid="audit-filters">
          <Field label="시작일" htmlFor="a-from">
            <Input id="a-from" type="date" value={sp.get("from") ?? ""} onChange={(e) => setOne("from", e.target.value)} />
          </Field>
          <Field label="종료일" htmlFor="a-to">
            <Input id="a-to" type="date" value={sp.get("to") ?? ""} onChange={(e) => setOne("to", e.target.value)} />
          </Field>
          <Field label="사용자" htmlFor="a-user">
            <Select id="a-user" value={sp.get("userId") ?? ""} onChange={(e) => setOne("userId", e.target.value)}>
              <option value="">전체</option>
              {users.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.deptName})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="부서" htmlFor="a-dept">
            <Select id="a-dept" value={sp.get("deptId") ?? ""} onChange={(e) => setOne("deptId", e.target.value)}>
              <option value="">전체</option>
              {depts.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="행위" htmlFor="a-action">
            <Select
              id="a-action"
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (v && !actions.includes(v)) set((p) => p.append("action", v));
              }}
            >
              <option value="">{actions.length ? "추가 선택" : "전체"}</option>
              {(Object.keys(AUDIT_ACTION_LABEL) as AuditAction[])
                .filter((a) => !actions.includes(a))
                .map((a) => (
                  <option key={a} value={a}>
                    {AUDIT_ACTION_LABEL[a]}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="등급" htmlFor="a-grade">
            <Select id="a-grade" value={sp.get("grade") ?? ""} onChange={(e) => setOne("grade", e.target.value)}>
              <option value="">전체</option>
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {GRADE_LABEL[g]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="결과" htmlFor="a-result">
            <Select id="a-result" value={sp.get("result") ?? ""} onChange={(e) => setOne("result", e.target.value)}>
              <option value="">전체</option>
              <option value="SUCCESS">성공</option>
              <option value="DENIED">거부</option>
            </Select>
          </Field>
          <div className="flex items-end">
            <Button className="w-full" onClick={() => router.push("/admin/audit")}>
              조건 초기화
            </Button>
          </div>
        </div>
        {(actions.length > 0 || sp.get("docId")) && (
          <div className="flex flex-wrap gap-1.5 border-t border-line px-4 py-2" data-testid="active-filters">
            {actions.map((a) => (
              <span key={a} className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-0.5 text-xs text-primary-700">
                {AUDIT_ACTION_LABEL[a as AuditAction]}
                <button type="button" aria-label={`${AUDIT_ACTION_LABEL[a as AuditAction]} 조건 빼기`} onClick={() => set((p) => { const rest = p.getAll("action").filter((x) => x !== a); p.delete("action"); rest.forEach((x) => p.append("action", x)); })}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {sp.get("docId") && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-0.5 text-xs text-primary-700">
                문서: {docFilterName ?? sp.get("docId")}
                <button type="button" aria-label="문서 조건 빼기" onClick={() => setOne("docId", "")}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </Card>
      <Card>
        {q.isPending ? (
          <Spinner />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.total === 0 ? (
          <EmptyState title="조건에 맞는 기록이 없습니다" />
        ) : (
          <>
            <p className={cx("border-b border-line px-4 py-2 text-sm", q.isPlaceholderData && "opacity-60")} data-testid="audit-total">
              총 <b>{q.data.total.toLocaleString()}</b>건
            </p>
            <div className="overflow-x-auto">
              <table className={cx("w-full min-w-[1100px] text-sm", q.isPlaceholderData && "opacity-60")} data-testid="audit-table" aria-busy={q.isFetching}>
                <thead className="bg-canvas text-left text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2">일시</th>
                    <th className="px-3 py-2">사용자</th>
                    <th className="px-3 py-2">부서</th>
                    <th className="px-3 py-2">접속 주소</th>
                    <th className="px-3 py-2">행위</th>
                    <th className="px-3 py-2">대상</th>
                    <th className="px-3 py-2">등급</th>
                    <th className="px-3 py-2">결과</th>
                    <th className="px-3 py-2">내용</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {q.data.items.map((a) => (
                    <tr key={a.id} data-testid="audit-row" data-action={a.action} data-user={a.userId} data-at={a.at} data-target={a.targetId ?? ""}>
                      <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDateTime(a.at)}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        <button type="button" className="hover:text-primary-600 hover:underline" title="이 사용자의 전체 이력" onClick={() => setOne("userId", a.userId)}>
                          {a.userName}
                        </button>
                      </td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{a.deptName}</td>
                      <td className="px-3 py-1.5 tabular-nums text-muted">{a.ip}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{AUDIT_ACTION_LABEL[a.action]}</td>
                      <td className="max-w-72 px-3 py-1.5">
                        <span className="flex flex-wrap items-center gap-1">
                          <span className="truncate">{a.targetName}</span>
                          {a.targetType === "DOCUMENT" && a.targetId && (
                            <>
                              <Link href={`/documents/${a.targetId}`} className="text-primary-600" title="문서 열기" aria-label="문서 열기" data-testid="audit-doc-link">
                                <FileText className="h-3.5 w-3.5" />
                              </Link>
                              <button type="button" className="text-primary-600" title="이 문서의 전체 이력" aria-label="이 문서의 전체 이력" onClick={() => setOne("docId", a.targetId!)}>
                                <History className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {a.exportId && (
                            <Link href={`/approvals/${a.exportId}`} className="inline-flex items-center gap-0.5 text-xs text-primary-600 hover:underline" data-testid="audit-export-link">
                              <Send className="h-3 w-3" />
                              {a.exportId}
                            </Link>
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-1.5">{a.grade && <GradeBadge grade={a.grade} />}</td>
                      <td className="px-3 py-1.5">{a.result === "SUCCESS" ? <Badge tone="green">성공</Badge> : <Badge tone="red">거부</Badge>}</td>
                      <td className="max-w-80 truncate px-3 py-1.5 text-muted" title={a.detail}>
                        {a.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="flex flex-wrap items-center justify-center gap-2 border-t border-line p-3 text-sm" aria-label="쪽 넘김" data-testid="audit-pager">
              <Button size="sm" disabled={page <= 1} onClick={() => set((p) => p.set("page", "1"), true)}>
                처음
              </Button>
              <Button size="sm" disabled={page <= 1} onClick={() => set((p) => p.set("page", String(page - 1)), true)} data-testid="audit-prev">
                이전
              </Button>
              <span data-testid="audit-page">
                {page} / {totalPages}
              </span>
              <Button size="sm" disabled={page >= totalPages} onClick={() => set((p) => p.set("page", String(page + 1)), true)} data-testid="audit-next">
                다음
              </Button>
              <Button size="sm" disabled={page >= totalPages} onClick={() => set((p) => p.set("page", String(totalPages)), true)} data-testid="audit-last">
                마지막
              </Button>
            </nav>
          </>
        )}
      </Card>
    </div>
  );
}
