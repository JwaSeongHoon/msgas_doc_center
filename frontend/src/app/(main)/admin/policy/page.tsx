"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Plus, Save, Search, XCircle } from "lucide-react";
import { Badge, Button, Card, Field, GradeBadge, Input, Modal, Notice, PageHeader, QueryState, Select, Tabs, Textarea, cx } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import {
  GRADES,
  GRADE_LABEL,
  type Action,
  type Category,
  type DownloadRule,
  type ExportRule,
  type Grade,
  type PermLevel,
  type PermissionExplain,
  type Policy,
  type PolicyChange,
  type ShareRule,
} from "@/lib/api/types";

type Tab = "matrix" | "grades" | "categories" | "files" | "explain";
const MATRIX_GRADES: Grade[] = ["PUBLIC", "INTERNAL", "CONFIDENTIAL"];
const LEVEL_LABEL: Record<PermLevel, string> = { NONE: "없음", VIEW: "열람", EDIT: "편집" };
const DL_LABEL: Record<DownloadRule, string> = { ALL_VIEWERS: "열람 가능자 모두", EDITORS: "편집 권한자만", OWNER_ONLY: "소유자만" };
const SHARE_LABEL: Record<ShareRule, string> = { ALL: "사내 누구에게나", PERMITTED_ONLY: "권한이 있는 대상에게만", NONE: "공유 불가" };
const EXPORT_LABEL: Record<ExportRule, string> = { APPROVAL: "부서장 승인", ELIGIBLE_APPROVAL: "자격자 신청 + 부서장 승인", ELIGIBLE_ADMIN_APPROVAL: "자격자 신청 + 부서장·관리자 승인" };

export default function PolicyPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("matrix");
  const q = useQuery({ queryKey: ["admin-policy"], queryFn: api.admin.policy });
  const cats = useQuery({ queryKey: ["admin-categories"], queryFn: api.admin.categories });
  const [draft, setDraft] = useState<Policy | null>(null);
  const [review, setReview] = useState<PolicyChange[] | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setDraft(structuredClone(q.data));
  }, [q.data]);
  const dirty = useMemo(() => !!draft && !!q.data && JSON.stringify(draft) !== JSON.stringify(q.data), [draft, q.data]);

  async function openReview() {
    if (!draft) return;
    setErr(undefined);
    setReason("");
    try {
      setReview(await api.admin.policyDiff(draft));
    } catch (x) {
      toast(x instanceof ApiError ? x.message : "변경 내용을 확인하지 못했습니다", "error");
    }
  }
  async function save() {
    if (!draft) return;
    if (!reason.trim()) return setErr("변경 사유를 입력해 주세요");
    setBusy(true);
    try {
      await api.admin.savePolicy(draft, reason.trim());
      setReview(null);
      await qc.invalidateQueries({ queryKey: ["admin-policy"] });
      qc.invalidateQueries({ queryKey: ["upload-policy"] });
      toast("정책을 저장했습니다");
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : "저장하지 못했습니다");
    } finally {
      setBusy(false);
    }
  }

  const policyTabs = tab === "matrix" || tab === "grades" || tab === "files";
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="등급·권한 정책"
        description="등급별 정책, 권한 매트릭스, 업무 분류와 업로드 규칙을 관리합니다. 변경은 사유와 함께 감사 로그에 남습니다."
        actions={
          policyTabs && (
            <>
              {dirty && <Badge tone="amber">저장하지 않은 변경 있음</Badge>}
              <Button disabled={!dirty} onClick={() => q.data && setDraft(structuredClone(q.data))}>
                되돌리기
              </Button>
              <Button variant="primary" icon={<Save className="h-4 w-4" />} disabled={!dirty} onClick={openReview} data-testid="policy-save">
                변경 내용 확인 후 저장
              </Button>
            </>
          )
        }
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "matrix", label: "권한 매트릭스" },
          { value: "grades", label: "등급별 정책" },
          { value: "categories", label: "업무 분류" },
          { value: "files", label: "업로드·보존" },
          { value: "explain", label: "이 사용자로 보기" },
        ]}
      />
      <QueryState q={q}>
        {() =>
          !draft ? null : tab === "matrix" ? (
            <MatrixEditor draft={draft} setDraft={setDraft} cats={(cats.data ?? []).filter((c) => c.active)} />
          ) : tab === "grades" ? (
            <GradePolicies draft={draft} setDraft={setDraft} />
          ) : tab === "files" ? (
            <FileRules draft={draft} setDraft={setDraft} cats={cats.data ?? []} />
          ) : tab === "categories" ? (
            <Categories />
          ) : (
            <Explain />
          )
        }
      </QueryState>
      <Modal
        open={!!review}
        onClose={() => setReview(null)}
        title="변경 내용 확인"
        width="max-w-2xl"
        testId="policy-review"
        footer={
          <>
            <Button onClick={() => setReview(null)}>취소</Button>
            <Button variant="primary" loading={busy} onClick={save} disabled={!review?.length} data-testid="policy-confirm">
              저장
            </Button>
          </>
        }
      >
        {review?.length ? (
          <>
            <p className="mb-2 text-sm">
              다음 <b>{review.length}</b>개 항목이 바뀝니다.
            </p>
            <ul className="mb-4 max-h-72 divide-y divide-line overflow-y-auto rounded border border-line text-sm" data-testid="policy-changes">
              {review.map((c) => (
                <li key={c.path} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="policy-change">
                  <span className="min-w-0 flex-1">{c.label}</span>
                  <span className="text-muted line-through">{c.from}</span>→<b>{c.to}</b>
                </li>
              ))}
            </ul>
            <Field label="변경 사유" htmlFor="policy-reason" required error={err}>
              <Textarea id="policy-reason" value={reason} onChange={(e) => { setReason(e.target.value); setErr(undefined); }} invalid={!!err} />
            </Field>
          </>
        ) : (
          <p className="text-sm">바뀐 내용이 없습니다.</p>
        )}
      </Modal>
    </div>
  );
}

function MatrixEditor({ draft, setDraft, cats }: { draft: Policy; setDraft: (p: Policy) => void; cats: Category[] }) {
  const set = (row: string, cat: string, g: Grade, v: PermLevel) => {
    const next = structuredClone(draft);
    next.matrix[row] ??= {};
    next.matrix[row][cat] ??= {};
    next.matrix[row][cat][g] = v;
    setDraft(next);
  };
  return (
    <Card>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        행은 부서·역할, 열은 업무 분류×등급입니다. 칸 값은 없음/열람/편집. 기밀 등급은 매트릭스가 아니라 문서별 지정 사용자(ACL)로만 접근합니다. 부서 행과 역할 행 중 높은 권한이 적용됩니다.
      </p>
      <div className="max-h-[70vh] overflow-auto" data-testid="matrix">
        <table className="border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-20 bg-white">
            <tr>
              <th rowSpan={2} className="sticky left-0 z-30 min-w-36 border-r border-b border-line bg-white px-3 py-2 text-left">
                부서·역할
              </th>
              {cats.map((c) => (
                <th key={c.id} colSpan={MATRIX_GRADES.length} className="border-r border-b border-line px-2 py-1.5 text-center">
                  {c.name}
                </th>
              ))}
            </tr>
            <tr>
              {cats.flatMap((c) =>
                MATRIX_GRADES.map((g) => (
                  <th key={c.id + g} className={cx("border-b border-line px-1 py-1 text-center font-normal", g === "CONFIDENTIAL" && "border-r")}>
                    <GradeBadge grade={g} />
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {draft.matrixRows.map((r) => (
              <tr key={r.key} data-testid="matrix-row" data-row={r.label}>
                <th className="sticky left-0 z-10 border-r border-b border-line bg-white px-3 py-1 text-left font-semibold">{r.label}</th>
                {cats.flatMap((c) =>
                  MATRIX_GRADES.map((g) => {
                    const v = draft.matrix[r.key]?.[c.id]?.[g] ?? "NONE";
                    return (
                      <td key={c.id + g} className={cx("border-b border-line p-0.5", g === "CONFIDENTIAL" && "border-r")}>
                        <select
                          aria-label={`${r.label} ${c.name} ${GRADE_LABEL[g]}`}
                          value={v}
                          onChange={(e) => set(r.key, c.id, g, e.target.value as PermLevel)}
                          className={cx(
                            "h-7 w-[52px] rounded border-0 px-1 text-xs",
                            v === "EDIT" ? "bg-primary-100 text-primary-700" : v === "VIEW" ? "bg-secondary-50 text-primary-600" : "bg-gray-50 text-gray-400",
                          )}
                        >
                          {(Object.keys(LEVEL_LABEL) as PermLevel[]).map((l) => (
                            <option key={l} value={l}>
                              {LEVEL_LABEL[l]}
                            </option>
                          ))}
                        </select>
                      </td>
                    );
                  }),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function GradePolicies({ draft, setDraft }: { draft: Policy; setDraft: (p: Policy) => void }) {
  const set = <K extends "download" | "share" | "export">(g: Grade, k: K, v: Policy["gradePolicies"][Grade][K]) => {
    const next = structuredClone(draft);
    next.gradePolicies[g][k] = v;
    setDraft(next);
  };
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm" data-testid="grade-policies">
          <thead className="bg-canvas text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2">등급</th>
              <th className="px-4 py-2">다운로드</th>
              <th className="px-4 py-2">공유</th>
              <th className="px-4 py-2">외부 반출</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {GRADES.map((g) => (
              <tr key={g}>
                <td className="px-4 py-2">
                  <GradeBadge grade={g} />
                </td>
                <td className="px-4 py-2">
                  <Select aria-label={`${GRADE_LABEL[g]} 다운로드`} value={draft.gradePolicies[g].download} onChange={(e) => set(g, "download", e.target.value as DownloadRule)}>
                    {(Object.keys(DL_LABEL) as DownloadRule[]).map((k) => (
                      <option key={k} value={k}>
                        {DL_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="px-4 py-2">
                  <Select aria-label={`${GRADE_LABEL[g]} 공유`} value={draft.gradePolicies[g].share} onChange={(e) => set(g, "share", e.target.value as ShareRule)}>
                    {(Object.keys(SHARE_LABEL) as ShareRule[]).map((k) => (
                      <option key={k} value={k}>
                        {SHARE_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="px-4 py-2">
                  <Select aria-label={`${GRADE_LABEL[g]} 반출`} value={draft.gradePolicies[g].export} onChange={(e) => set(g, "export", e.target.value as ExportRule)}>
                    {(Object.keys(EXPORT_LABEL) as ExportRule[]).map((k) => (
                      <option key={k} value={k}>
                        {EXPORT_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-2 text-xs text-muted">반출 신청 자격자는 &quot;사용자·조직&quot; 화면에서 사용자별로 지정합니다.</p>
    </Card>
  );
}

function FileRules({ draft, setDraft, cats }: { draft: Policy; setDraft: (p: Policy) => void; cats: Category[] }) {
  const [ext, setExt] = useState("");
  const upd = (fn: (p: Policy) => void) => {
    const n = structuredClone(draft);
    fn(n);
    setDraft(n);
  };
  const num = (label: string, k: "maxFileSizeMB" | "trashRetentionDays" | "exportDownloadDays" | "exportMaxDownloads" | "sessionTimeoutMin" | "staleDays" | "storageWarnPercent", unit: string) => (
    <Field label={label} htmlFor={`p-${k}`}>
      <div className="flex items-center gap-2">
        <Input id={`p-${k}`} type="number" min={1} value={draft[k]} onChange={(e) => upd((p) => (p[k] = Number(e.target.value)))} className="w-32" />
        <span className="text-sm text-muted">{unit}</span>
      </div>
    </Field>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="허용 확장자">
        <div className="p-4">
          <ul className="mb-3 flex flex-wrap gap-1.5" data-testid="ext-list">
            {draft.allowedExtensions.map((x) => (
              <li key={x} className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-sm">
                {x}
                <button type="button" aria-label={`${x} 빼기`} onClick={() => upd((p) => (p.allowedExtensions = p.allowedExtensions.filter((y) => y !== x)))}>
                  <XCircle className="h-3.5 w-3.5 text-muted hover:text-critical-500" />
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = ext.trim().replace(/^\./, "").toLowerCase();
              if (v && !draft.allowedExtensions.includes(v)) upd((p) => p.allowedExtensions.push(v));
              setExt("");
            }}
          >
            <Input aria-label="추가할 확장자" placeholder="예: dwg" value={ext} onChange={(e) => setExt(e.target.value)} className="w-40" />
            <Button type="submit" icon={<Plus className="h-4 w-4" />}>
              추가
            </Button>
          </form>
        </div>
      </Card>
      <Card title="크기·기간">
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          {num("최대 파일 크기", "maxFileSizeMB", "MB")}
          {num("휴지통 보관", "trashRetentionDays", "일")}
          {num("반출 다운로드 기간", "exportDownloadDays", "일")}
          {num("반출 다운로드 횟수", "exportMaxDownloads", "회")}
          {num("자동 로그아웃", "sessionTimeoutMin", "분")}
          {num("오래된 문서 기준", "staleDays", "일")}
          {num("저장소 경고 기준", "storageWarnPercent", "%")}
        </div>
      </Card>
      <Card title="분류별 보존 기한" className="lg:col-span-2">
        <div className="grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
          {cats.map((c) => (
            <Field key={c.id} label={c.name} htmlFor={`ret-${c.id}`}>
              <div className="flex items-center gap-2">
                <Input id={`ret-${c.id}`} type="number" min={0} value={draft.retentionYearsByCategory[c.id] ?? 0} onChange={(e) => upd((p) => (p.retentionYearsByCategory[c.id] = Number(e.target.value)))} className="w-24" />
                <span className="text-sm text-muted">년</span>
              </div>
            </Field>
          ))}
        </div>
      </Card>
    </div>
  );
}

function Categories() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-categories"], queryFn: api.admin.categories });
  const [name, setName] = useState("");
  const [rename, setRename] = useState<Record<string, string>>({});
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-categories"] });
    qc.invalidateQueries({ queryKey: ["categories"] });
  };
  const act = (fn: () => Promise<unknown>, ok: string) => async () => {
    try {
      await fn();
      refresh();
      toast(ok);
    } catch (x) {
      toast(x instanceof ApiError ? x.message : "처리하지 못했습니다", "error");
    }
  };
  return (
    <Card>
      <form
        className="flex flex-wrap items-end gap-2 border-b border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) act(() => api.admin.createCategory(name.trim()), "분류를 추가했습니다")().then(() => setName(""));
        }}
      >
        <Field label="새 분류 이름" htmlFor="new-cat">
          <Input id="new-cat" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" icon={<Plus className="h-4 w-4" />} disabled={!name.trim()}>
          추가
        </Button>
      </form>
      <QueryState q={q}>
        {(list) => (
          <ul className="divide-y divide-line" data-testid="category-list">
            {list.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm" data-testid="category-row" data-name={c.name}>
                <Input aria-label={`${c.name} 이름`} value={rename[c.id] ?? c.name} onChange={(e) => setRename((r) => ({ ...r, [c.id]: e.target.value }))} className="h-9 w-48" />
                {rename[c.id] !== undefined && rename[c.id] !== c.name && (
                  <Button size="sm" onClick={act(() => api.admin.updateCategory(c.id, { name: rename[c.id] }), "이름을 바꿨습니다")}>
                    이름 저장
                  </Button>
                )}
                <span className="text-xs text-muted">문서 {c.docCount ?? 0}건</span>
                {c.active ? <Badge tone="green">사용 중</Badge> : <Badge tone="gray">사용 중지</Badge>}
                <span className="flex-1" />
                <Button size="sm" onClick={act(() => api.admin.updateCategory(c.id, { active: !c.active }), c.active ? "사용 중지했습니다" : "다시 사용합니다")} data-testid="category-toggle">
                  {c.active ? "사용 중지" : "다시 사용"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-critical-700"
                  disabled={(c.docCount ?? 0) > 0}
                  title={(c.docCount ?? 0) > 0 ? `문서 ${c.docCount}건이 이 분류를 쓰고 있어 삭제할 수 없습니다. '사용 중지'만 가능합니다` : undefined}
                  onClick={act(() => api.admin.deleteCategory(c.id), "분류를 삭제했습니다")}
                  data-testid="category-delete"
                >
                  삭제
                </Button>
                {(c.docCount ?? 0) > 0 && <span className="w-full text-xs text-muted sm:w-auto">문서가 있어 삭제 불가 · 사용 중지만 가능</span>}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

const ACTION_LABEL: Record<Action, string> = { LIST: "목록 표시", VIEW: "열람", DOWNLOAD: "다운로드", EDIT: "편집", SHARE: "공유", EXPORT: "반출 신청", DELETE: "삭제" };

function Explain() {
  const users = useQuery({ queryKey: ["admin-users", "all"], queryFn: () => api.admin.users({}) });
  const [userId, setUserId] = useState("");
  const [docQ, setDocQ] = useState("");
  const [doc, setDoc] = useState<{ id: string; name: string } | null>(null);
  const found = useQuery({ queryKey: ["admin-doc-lookup", docQ], queryFn: () => api.admin.lookupDocs(docQ), enabled: docQ.trim().length > 1 && !doc });
  const [res, setRes] = useState<PermissionExplain | null>(null);
  const [err, setErr] = useState<string>();
  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card title="조건">
        <div className="flex flex-col gap-3 p-4">
          <Field label="사용자" htmlFor="ex-user">
            <Select id="ex-user" value={userId} onChange={(e) => { setUserId(e.target.value); setRes(null); }}>
              <option value="">선택하세요</option>
              {users.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.deptName} {u.title})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="문서" htmlFor="ex-doc">
            <div className="relative">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-gray-400" />
              <Input id="ex-doc" className="pl-9" placeholder="문서 이름 또는 ID" value={doc ? doc.name : docQ} onChange={(e) => { setDoc(null); setDocQ(e.target.value); setRes(null); }} />
              {!doc && found.data && docQ.trim().length > 1 && (
                <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded border border-line bg-white text-sm shadow-lg" data-testid="doc-lookup">
                  {found.data.map((d) => (
                    <li key={d.id}>
                      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-primary-50" onClick={() => setDoc({ id: d.id, name: d.name })}>
                        <span className="min-w-0 flex-1 truncate">{d.name}</span>
                        <GradeBadge grade={d.grade} />
                      </button>
                    </li>
                  ))}
                  {!found.data.length && <li className="px-3 py-2 text-muted">찾는 문서가 없습니다</li>}
                </ul>
              )}
            </div>
          </Field>
          <Button
            variant="primary"
            disabled={!userId || !doc}
            data-testid="explain-run"
            onClick={async () => {
              setErr(undefined);
              try {
                setRes(await api.admin.explain(userId, doc!.id));
              } catch (x) {
                setErr(x instanceof ApiError ? x.message : "확인하지 못했습니다");
              }
            }}
          >
            확인
          </Button>
          {err && <Notice tone="error">{err}</Notice>}
        </div>
      </Card>
      <Card title="결과">
        {!res ? (
          <p className="p-6 text-sm text-muted">사용자와 문서를 고르고 확인을 누르세요.</p>
        ) : (
          <div className="p-4" data-testid="explain-result">
            <p className="mb-3 text-sm">
              <b>{res.user.name}</b>({res.user.deptName}) → <b>{res.document.name}</b> <GradeBadge grade={res.document.grade} /> <span className="text-muted">{res.document.categoryName} · {res.document.path}</span>
            </p>
            <ul className="mb-4 grid gap-1.5 sm:grid-cols-4">
              {(Object.keys(ACTION_LABEL) as Action[]).map((a) => (
                <li key={a} className={cx("flex items-center gap-1.5 rounded border px-2 py-1.5 text-sm", res.allowed[a] ? "border-success-600/30 bg-success-50" : "border-critical-100 bg-critical-50")} data-testid={`explain-${a}`} data-allowed={res.allowed[a] ? "true" : "false"}>
                  {res.allowed[a] ? <CheckCircle2 className="h-4 w-4 text-success-600" /> : <XCircle className="h-4 w-4 text-critical-500" />}
                  {ACTION_LABEL[a]} {res.allowed[a] ? "가능" : "불가"}
                </li>
              ))}
            </ul>
            <p className="mb-1 text-sm font-semibold">근거</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm" data-testid="explain-reasons">
              {res.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ol>
          </div>
        )}
      </Card>
    </div>
  );
}
