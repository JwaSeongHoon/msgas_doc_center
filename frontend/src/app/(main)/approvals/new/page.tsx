"use client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Search, Trash2, UserCheck } from "lucide-react";
import { Button, Card, Field, GradeBadge, Input, Notice, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";
import { FileIcon } from "@/components/docs/FileIcon";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";

const METHODS = ["이메일 첨부", "보안 USB", "출력물", "외부 공유 저장소", "기타"];

export default function NewExportPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Form />
    </Suspense>
  );
}

function Form() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [ids, setIds] = useState<string[]>(() => (sp.get("docs") ?? "").split(",").filter(Boolean));
  const [recipient, setRecipient] = useState("");
  const [purpose, setPurpose] = useState("");
  const [method, setMethod] = useState("");
  const [reason, setReason] = useState("");
  const [find, setFind] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const approver = useQuery({ queryKey: ["export-approver"], queryFn: api.exports.approver });
  const docs = useQueries({ queries: ids.map((id) => ({ queryKey: ["doc", id], queryFn: () => api.documents.get(id) })) });
  const found = useQuery({ queryKey: ["export-find", find], queryFn: () => api.search.query({ q: find }), enabled: find.trim().length > 1 });
  const blocked = docs.filter((d) => d.data && !d.data.permissions.EXPORT);

  async function submit() {
    const e: Record<string, string> = {};
    if (!ids.length) e.docs = "반출할 문서를 선택해 주세요";
    if (!recipient.trim()) e.recipient = "받는 곳을 입력해 주세요";
    if (!purpose.trim()) e.purpose = "목적을 입력해 주세요";
    if (!method) e.method = "반출 방법을 선택해 주세요";
    if (!reason.trim()) e.reason = "사유를 입력해 주세요";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api.exports.create({ docIds: ids, recipient, purpose, method, reason });
      toast("반출을 신청했습니다");
      router.push(`/approvals/${r.id}`);
    } catch (x) {
      setErrors({ form: x instanceof ApiError ? x.message : "신청하지 못했습니다" });
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="외부 반출 신청" description="회사 밖(거래처, 정부기관 등)으로 문서를 내보낼 때 승인을 받습니다." />
      <Card className="mb-4" title="대상 문서">
        <div className="p-4">
          {ids.length === 0 && <p className="mb-2 text-sm text-muted">문서를 검색해 추가하세요.</p>}
          <ul className="mb-3 divide-y divide-line rounded border border-line empty:hidden" data-testid="export-docs">
            {docs.map((d, i) => (
              <li key={ids[i]} className="flex items-center gap-2 px-3 py-2 text-sm">
                {d.data ? (
                  <>
                    <FileIcon ext={d.data.ext} />
                    <span className="min-w-0 flex-1 truncate">{d.data.name}</span>
                    <GradeBadge grade={d.data.grade} />
                    {!d.data.permissions.EXPORT && <span className="text-xs text-critical-700">신청 불가</span>}
                  </>
                ) : (
                  <span className="flex-1 text-muted">{d.isError ? "문서를 찾을 수 없습니다" : "불러오는 중…"}</span>
                )}
                <button type="button" aria-label="빼기" onClick={() => setIds((x) => x.filter((y) => y !== ids[i]))} className="rounded p-1 text-muted hover:bg-gray-100">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="relative">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-gray-400" />
            <Input aria-label="문서 검색해 추가" placeholder="문서 이름으로 검색해 추가" value={find} onChange={(e) => setFind(e.target.value)} className="pl-9" />
            {find.trim().length > 1 && (
              <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded border border-line bg-white text-sm shadow-lg">
                {found.data?.items.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-primary-50" onClick={() => { setIds((x) => (x.includes(h.id) ? x : [...x, h.id])); setFind(""); }}>
                      <FileIcon ext={h.ext} />
                      <span className="flex-1 truncate">{h.name}</span>
                      <GradeBadge grade={h.grade} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {errors.docs && <p className="mt-1 text-xs text-critical-700">{errors.docs}</p>}
          {blocked.length > 0 && (
            <div className="mt-3">
              <Notice tone="error">{blocked.map((b) => `${b.data!.name}: ${b.data!.denyReasons.EXPORT}`).join(" / ")}</Notice>
            </div>
          )}
        </div>
      </Card>
      <Card title="신청 내용">
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="받는 곳" htmlFor="ex-recipient" required error={errors.recipient}>
            <Input id="ex-recipient" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="예: 한빛산업 구매팀" invalid={!!errors.recipient} />
          </Field>
          <Field label="반출 방법" htmlFor="ex-method" required error={errors.method}>
            <Select id="ex-method" value={method} onChange={(e) => setMethod(e.target.value)} invalid={!!errors.method}>
              <option value="">선택하세요</option>
              {METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          </Field>
          <Field label="목적" htmlFor="ex-purpose" required error={errors.purpose} className="sm:col-span-2">
            <Input id="ex-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} invalid={!!errors.purpose} />
          </Field>
          <Field label="사유" htmlFor="ex-reason" required error={errors.reason} className="sm:col-span-2">
            <Textarea id="ex-reason" value={reason} onChange={(e) => setReason(e.target.value)} invalid={!!errors.reason} />
          </Field>
          <div className="sm:col-span-2">
            <p className="mb-1 text-[13px] font-semibold">승인자 (자동 지정)</p>
            <p className="flex items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2 text-sm" data-testid="approver">
              <UserCheck className="h-4 w-4 text-primary-600" />
              {approver.data ? `${approver.data.name} (${approver.data.deptName} ${approver.data.title})` : approver.isPending ? "확인 중…" : "승인자를 찾을 수 없습니다"}
            </p>
            <p className="mt-1 text-xs text-muted">기밀 등급 문서가 포함되면 부서장 승인 뒤 관리자 승인이 추가로 필요합니다.</p>
          </div>
          {errors.form && (
            <div className="sm:col-span-2" data-testid="export-error">
              <Notice tone="error">{errors.form}</Notice>
            </div>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button onClick={() => router.back()}>취소</Button>
            <Button variant="primary" loading={busy} onClick={submit} data-testid="export-submit">
              신청
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
