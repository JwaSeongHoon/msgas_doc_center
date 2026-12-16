"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Flame } from "lucide-react";
import { Badge, Button, Card, Checkbox, EmptyState, Field, GradeBadge, Modal, Notice, PageHeader, QueryState, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";

export default function DisposalPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["disposal"], queryFn: api.admin.disposal });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="보존·폐기"
        description="보존 기한이 지난 문서입니다. 확인 후 폐기하면 복구할 수 없고, 폐기 기록은 감사 로그에 남습니다. 보존 기한은 '등급·권한 정책 > 업로드·보존'에서 분류별로 정합니다."
        actions={
          <Button variant="danger" icon={<Flame className="h-4 w-4" />} disabled={!sel.size} onClick={() => { setReason(""); setErr(undefined); setOpen(true); }} data-testid="dispose-open">
            선택 폐기 ({sel.size})
          </Button>
        }
      />
      <Card>
        <QueryState q={q} empty={<EmptyState title="폐기 대상이 없습니다" />}>
          {(items) => (
            <ul className="divide-y divide-line" data-testid="disposal-list">
              {items.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm" data-testid="disposal-row" data-doc-id={d.id}>
                  <Checkbox aria-label={`${d.name} 선택`} disabled={d.legalHold} checked={sel.has(d.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n; })} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/documents/${d.id}`} className="font-semibold hover:underline">
                      {d.name}
                    </Link>
                    <p className="text-xs text-muted">
                      {d.path} · {d.categoryName} · 보존 기한 {formatDate(d.retentionUntil)} 경과
                    </p>
                  </div>
                  <GradeBadge grade={d.grade} />
                  {d.inTrash && <Badge>휴지통</Badge>}
                  {d.legalHold && <Badge tone="red">법정 보존 · 폐기 불가</Badge>}
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </Card>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="문서 폐기"
        testId="dispose-dialog"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>취소</Button>
            <Button
              variant="danger"
              loading={busy}
              data-testid="dispose-confirm"
              onClick={async () => {
                if (!reason.trim()) return setErr("폐기 사유를 입력해 주세요");
                setBusy(true);
                try {
                  const r = await api.admin.dispose([...sel], reason.trim());
                  toast(`${r.disposed}건을 폐기했습니다`);
                  setSel(new Set());
                  setOpen(false);
                  qc.invalidateQueries({ queryKey: ["disposal"] });
                } catch (x) {
                  setErr(x instanceof ApiError ? x.message : "폐기하지 못했습니다");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {sel.size}건 폐기
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Notice tone="warn">
            <span data-testid="dispose-count">
              문서 <b>{sel.size}</b>건
            </span>
            을 폐기합니다. 폐기한 문서는 복구할 수 없습니다.
          </Notice>
          <Field label="폐기 사유" htmlFor="dispose-reason" required error={err}>
            <Textarea id="dispose-reason" value={reason} onChange={(e) => { setReason(e.target.value); setErr(undefined); }} invalid={!!err} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
