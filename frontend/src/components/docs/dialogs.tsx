"use client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Field, Input, Modal, Notice, Select, Tabs, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { DocumentSummary, Folder, Grade, Space } from "@/lib/api/types";
import { GRADES, GRADE_LABEL, GRADE_RANK, SPACE_LABEL } from "@/lib/api/types";
import { FolderTree } from "./FolderTree";

export function TextPromptDialog({
  open,
  onClose,
  title,
  label,
  initial = "",
  confirmLabel = "확인",
  multiline,
  required = true,
  onSubmit,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label: string;
  initial?: string;
  confirmLabel?: string;
  multiline?: boolean;
  required?: boolean;
  onSubmit: (v: string) => Promise<unknown>;
  testId?: string;
  children?: React.ReactNode;
}) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setV(initial);
      setErr(undefined);
    }
  }, [open, initial]);
  async function submit() {
    if (required && !v.trim()) {
      setErr(`${label}을(를) 입력해 주세요`);
      return;
    }
    setBusy(true);
    try {
      await onSubmit(v.trim());
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "처리하지 못했습니다");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      testId={testId}
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" loading={busy} onClick={submit} data-testid="prompt-submit">
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      <Field label={label} htmlFor="prompt-input" error={err} required={required}>
        {multiline ? (
          <Textarea id="prompt-input" value={v} onChange={(e) => setV(e.target.value)} invalid={!!err} />
        ) : (
          <Input id="prompt-input" value={v} onChange={(e) => setV(e.target.value)} invalid={!!err} onKeyDown={(e) => e.key === "Enter" && submit()} />
        )}
      </Field>
    </Modal>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  title,
  children,
  confirmLabel = "확인",
  danger,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  useEffect(() => setErr(undefined), [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      testId="confirm-dialog"
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={busy}
            data-testid="confirm-ok"
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                setErr(e instanceof ApiError ? e.message : "처리하지 못했습니다");
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm">{children}</div>
      {err && (
        <p role="alert" className="mt-3 rounded bg-critical-50 px-3 py-2 text-sm text-critical-700" data-testid="confirm-error">
          {err}
        </p>
      )}
    </Modal>
  );
}

export function MoveDialog({
  open,
  onClose,
  title,
  initialSpace,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  initialSpace: Space;
  onConfirm: (folder: Folder) => Promise<unknown>;
}) {
  const [space, setSpace] = useState<Space>(initialSpace);
  const [sel, setSel] = useState<Folder | null>(null);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setSpace(initialSpace);
      setSel(null);
      setErr(undefined);
    }
  }, [open, initialSpace]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      testId="move-dialog"
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button
            variant="primary"
            disabled={!sel}
            loading={busy}
            data-testid="move-confirm"
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(sel!);
                onClose();
              } catch (e) {
                setErr(e instanceof ApiError ? e.message : "옮기지 못했습니다");
              } finally {
                setBusy(false);
              }
            }}
          >
            여기로 옮기기
          </Button>
        </>
      }
    >
      <Tabs
        tabs={(["MY", "DEPT", "COMPANY"] as Space[]).map((s) => ({ value: s, label: SPACE_LABEL[s] }))}
        value={space}
        onChange={(s) => {
          setSpace(s);
          setSel(null);
        }}
      />
      <div className="mt-2 max-h-72 overflow-y-auto rounded border border-line p-2">
        <FolderTree space={space} currentId={sel?.id ?? null} onSelect={setSel} hideMyRoot={false} />
      </div>
      <p className="mt-2 text-sm">
        대상 폴더: <b data-testid="move-target">{sel?.name ?? "선택하지 않음"}</b>
      </p>
      {err && (
        <p role="alert" className="mt-2 rounded bg-critical-50 px-3 py-2 text-sm text-critical-700">
          {err}
        </p>
      )}
    </Modal>
  );
}

/** 등급·분류 지정/변경 (단건·일괄) */
export function ClassifyDialog({
  open,
  onClose,
  docs,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  docs: Pick<DocumentSummary, "id" | "grade" | "categoryId" | "name">[];
  onDone: (r: { pending: number; applied: number }) => void;
}) {
  const cats = useQuery({ queryKey: ["categories"], queryFn: api.categories, enabled: open });
  const single = docs.length === 1 ? docs[0] : null;
  const [grade, setGrade] = useState<Grade | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setGrade(single?.grade ?? "");
      setCategoryId(single?.categoryId ?? "");
      setReason("");
      setErr({});
    }
  }, [open, single]);
  const lowering = !!grade && docs.some((d) => GRADE_RANK[grade] < GRADE_RANK[d.grade]);
  const needsApproval = !!grade && docs.some((d) => GRADE_RANK[grade] < GRADE_RANK[d.grade] && GRADE_RANK[d.grade] >= GRADE_RANK.CONFIDENTIAL);
  async function submit() {
    const e: Record<string, string> = {};
    if (lowering && !reason.trim()) e.reason = "등급을 내릴 때는 사유를 입력해야 합니다";
    const changeGrade = grade && (!single || grade !== single.grade) ? grade : undefined;
    const changeCat = categoryId && (!single || categoryId !== single.categoryId) ? categoryId : undefined;
    if (!changeGrade && !changeCat) e.grade = "바꿀 등급이나 분류를 선택해 주세요";
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (single) {
        const r = await api.documents.classify(single.id, { grade: changeGrade, categoryId: changeCat, reason: reason || undefined });
        onDone({ pending: r.status === "PENDING" ? 1 : 0, applied: r.status === "APPLIED" ? 1 : 0 });
      } else {
        const r = await api.documents.bulk({ action: "classify", ids: docs.map((d) => d.id), grade: changeGrade, categoryId: changeCat, reason: reason || undefined });
        onDone({ pending: r.pending ?? 0, applied: r.count - (r.pending ?? 0) });
      }
      onClose();
    } catch (x) {
      setErr({ form: x instanceof ApiError ? x.message : "변경하지 못했습니다" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={single ? "등급·분류 변경" : `등급·분류 일괄 변경 (${docs.length}건)`}
      testId="classify-dialog"
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" loading={busy} onClick={submit} data-testid="classify-submit">
            {needsApproval ? "승인 요청" : "변경"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="등급" htmlFor="cls-grade" error={err.grade}>
          <Select id="cls-grade" value={grade} onChange={(e) => setGrade(e.target.value as Grade)}>
            <option value="">{single ? "" : "바꾸지 않음"}</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {GRADE_LABEL[g]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="업무 분류" htmlFor="cls-cat">
          <Select id="cls-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{single ? "" : "바꾸지 않음"}</option>
            {(cats.data ?? [])
              .filter((c) => c.active || c.id === single?.categoryId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        </Field>
        {lowering && (
          <Field label="등급을 내리는 사유" htmlFor="cls-reason" required error={err.reason}>
            <Textarea id="cls-reason" value={reason} onChange={(e) => setReason(e.target.value)} invalid={!!err.reason} />
          </Field>
        )}
        {needsApproval && <Notice tone="warn">대외비 이상 문서의 등급을 내리려면 부서장 승인이 필요합니다. 승인 전까지 등급은 그대로 유지됩니다.</Notice>}
        {err.form && (
          <p role="alert" className="rounded bg-critical-50 px-3 py-2 text-sm text-critical-700">
            {err.form}
          </p>
        )}
      </div>
    </Modal>
  );
}

export function useClassifyToast() {
  const toast = useToast();
  return (r: { pending: number; applied: number }) => {
    if (r.pending && r.applied) toast(`${r.applied}건 변경, ${r.pending}건은 부서장 승인 대기`, "info");
    else if (r.pending) toast(`등급 하향 요청 ${r.pending}건이 승인 대기 중입니다`, "info");
    else toast(`${r.applied}건 변경되었습니다`);
  };
}
