"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Building2, ChevronDown, ChevronRight, FileUp, KeyRound, Plus, Search, UserMinus, UserPlus, Users } from "lucide-react";
import { Badge, Button, Card, Checkbox, EmptyState, Field, Input, Modal, Notice, PageHeader, QueryState, Select, Tabs, cx } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { ROLE_LABEL, type BulkUserResult, type Department, type Role, type User, type UserInput } from "@/lib/api/types";

export default function AdminUsersPage() {
  const [tab, setTab] = useState<"users" | "depts">("users");
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="사용자·조직" description="임직원 계정, 부서와 부서장을 관리합니다." />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: "users", label: "사용자" }, { value: "depts", label: "부서·부서장" }]} />
      {tab === "users" ? <UsersTab /> : <DeptsTab />}
    </div>
  );
}

function buildTree(depts: Department[]) {
  const children = new Map<string | null, Department[]>();
  for (const d of depts) children.set(d.parentId, [...(children.get(d.parentId) ?? []), d]);
  return children;
}

function OrgTree({ depts, selected, onSelect, users }: { depts: Department[]; selected: string; onSelect: (id: string) => void; users: User[] }) {
  const tree = useMemo(() => buildTree(depts), [depts]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const count = (id: string) => users.filter((u) => u.deptId === id && u.active).length;
  const render = (parent: string | null, depth: number): React.ReactNode =>
    (tree.get(parent) ?? []).map((d) => {
      const kids = tree.get(d.id) ?? [];
      const open = !closed.has(d.id);
      return (
        <li key={d.id}>
          <div className={cx("flex items-center gap-1 rounded px-1 py-1 text-sm", selected === d.id && "bg-primary-50 font-semibold text-primary-700")} style={{ paddingLeft: depth * 14 + 4 }}>
            {kids.length ? (
              <button type="button" aria-label={`${d.name} ${open ? "접기" : "펼치기"}`} onClick={() => setClosed((s) => { const n = new Set(s); if (open) n.add(d.id); else n.delete(d.id); return n; })}>
                {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
            ) : (
              <span className="w-4" />
            )}
            <button type="button" className="flex min-w-0 flex-1 items-center gap-1 text-left" onClick={() => onSelect(d.id)} data-testid={`org-${d.name}`}>
              <Building2 className="h-3.5 w-3.5 shrink-0 text-muted" />
              <span className="truncate">{d.name}</span>
              <span className="text-xs text-muted" data-testid="org-count">({count(d.id)})</span>
            </button>
          </div>
          {open && kids.length > 0 && <ul>{render(d.id, depth + 1)}</ul>}
        </li>
      );
    });
  return (
    <ul data-testid="org-tree">
      <li>
        <button type="button" className={cx("w-full rounded px-2 py-1 text-left text-sm", !selected && "bg-primary-50 font-semibold text-primary-700")} onClick={() => onSelect("")}>
          전체
        </button>
      </li>
      {render(null, 0)}
    </ul>
  );
}

function UsersTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState("all");
  const depts = useQuery({ queryKey: ["admin-depts"], queryFn: api.admin.depts });
  const allUsers = useQuery({ queryKey: ["admin-users", "all"], queryFn: () => api.admin.users({}) });
  const users = useQuery({ queryKey: ["admin-users", q, dept, status], queryFn: () => api.admin.users({ q: q || undefined, deptId: dept || undefined, status: status === "all" ? undefined : status }) });
  const [edit, setEdit] = useState<User | "new" | null>(null);
  const [deactivate, setDeactivate] = useState<User | null>(null);
  const [bulk, setBulk] = useState(false);
  const [tempPw, setTempPw] = useState<{ name: string; pw: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-users"] });
  const deptDescendants = (id: string): string[] => [id, ...(depts.data ?? []).filter((d) => d.parentId === id).flatMap((d) => deptDescendants(d.id))];
  return (
    <div className="flex flex-col gap-4 lg:flex-row">
      <Card className="w-full shrink-0 lg:w-64" title="조직도">
        <div className="max-h-[70vh] overflow-y-auto p-2">{depts.data && <OrgTree depts={depts.data} users={allUsers.data ?? []} selected={dept} onSelect={setDept} />}</div>
      </Card>
      <Card className="min-w-0 flex-1">
        <div className="flex flex-wrap items-end gap-2 border-b border-line p-3">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-gray-400" />
            <Input aria-label="사용자 검색" placeholder="이름, 아이디, 사번" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" data-testid="user-search" />
          </div>
          <Select aria-label="상태" value={status} onChange={(e) => setStatus(e.target.value)} className="w-28">
            <option value="all">전체</option>
            <option value="active">재직</option>
            <option value="inactive">비활성</option>
          </Select>
          <Button icon={<FileUp className="h-4 w-4" />} onClick={() => setBulk(true)} data-testid="open-bulk">
            일괄 등록
          </Button>
          <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setEdit("new")} data-testid="open-new-user">
            사용자 등록
          </Button>
        </div>
        <QueryState q={users} empty={<EmptyState title="사용자가 없습니다" />}>
          {(list) => {
            const shown = dept ? list.filter((u) => deptDescendants(dept).includes(u.deptId)) : list;
            if (!shown.length) return <EmptyState title="사용자가 없습니다" />;
            return (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm" data-testid="user-table">
                  <thead className="bg-canvas text-left text-xs text-muted">
                    <tr>
                      <th className="px-3 py-2">사번</th>
                      <th className="px-3 py-2">이름</th>
                      <th className="px-3 py-2">아이디</th>
                      <th className="px-3 py-2">부서·직책</th>
                      <th className="px-3 py-2">역할</th>
                      <th className="px-3 py-2">상태</th>
                      <th className="px-3 py-2 text-right">작업</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {shown.map((u) => (
                      <tr key={u.id} data-testid="user-row" data-login={u.loginId} data-active={u.active ? "true" : "false"} className={cx(!u.active && "text-muted")}>
                        <td className="px-3 py-2 tabular-nums">{u.empNo}</td>
                        <td className="px-3 py-2 font-semibold">{u.name}</td>
                        <td className="px-3 py-2">{u.loginId}</td>
                        <td className="px-3 py-2">
                          {u.deptName} {u.title}
                        </td>
                        <td className="px-3 py-2">
                          {ROLE_LABEL[u.role]}
                          {u.exportEligible && <Badge tone="blue" className="ml-1">반출 자격</Badge>}
                        </td>
                        <td className="px-3 py-2">{u.active ? <Badge tone="green">재직</Badge> : <Badge tone="gray">비활성</Badge>}</td>
                        <td className="px-3 py-2">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setEdit(u)} data-testid="edit-user">
                              수정
                            </Button>
                            {u.active && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon={<KeyRound className="h-4 w-4" />}
                                  aria-label={`${u.name} 비밀번호 초기화`}
                                  onClick={async () => {
                                    const r = await api.admin.resetPassword(u.id);
                                    setTempPw({ name: u.name, pw: r.tempPassword });
                                  }}
                                />
                                <Button size="sm" variant="ghost" className="text-critical-700" icon={<UserMinus className="h-4 w-4" />} onClick={() => setDeactivate(u)} data-testid="deactivate-user">
                                  비활성화
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </QueryState>
      </Card>
      {edit && depts.data && (
        <UserDialog
          user={edit === "new" ? null : edit}
          depts={depts.data}
          onClose={() => setEdit(null)}
          onSaved={(pw, name) => {
            refresh();
            qc.invalidateQueries({ queryKey: ["admin-depts"] });
            if (pw) setTempPw({ name, pw });
            else toast("저장했습니다");
          }}
        />
      )}
      {deactivate && (
        <DeactivateDialog
          user={deactivate}
          candidates={(allUsers.data ?? []).filter((u) => u.active && u.id !== deactivate.id)}
          onClose={() => setDeactivate(null)}
          onDone={(n) => {
            refresh();
            toast(`비활성화했습니다. 문서 ${n}건을 인계했습니다`);
          }}
        />
      )}
      <BulkDialog open={bulk} onClose={() => setBulk(false)} onDone={(n) => { refresh(); toast(`${n}명을 등록했습니다`); }} />
      <Modal open={!!tempPw} onClose={() => setTempPw(null)} title="임시 비밀번호" testId="temp-password" footer={<Button onClick={() => setTempPw(null)}>확인</Button>}>
        <p className="text-sm">
          {tempPw?.name} 님의 임시 비밀번호입니다. 첫 로그인 때 바꾸도록 안내됩니다.
        </p>
        <p className="mt-2 rounded bg-canvas px-3 py-2 font-mono text-lg" data-testid="temp-password-value">
          {tempPw?.pw}
        </p>
      </Modal>
    </div>
  );
}

const EMPTY: UserInput = { empNo: "", loginId: "", name: "", deptId: "", role: "EMPLOYEE", title: "", email: "", exportEligible: false };

function UserDialog({ user, depts, onClose, onSaved }: { user: User | null; depts: Department[]; onClose: () => void; onSaved: (tempPw: string | null, name: string) => void }) {
  const [f, setF] = useState<UserInput>(user ? { empNo: user.empNo, loginId: user.loginId, name: user.name, deptId: user.deptId, role: user.role, title: user.title, email: user.email, phone: user.phone, exportEligible: user.exportEligible } : EMPTY);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof UserInput>(k: K, v: UserInput[K]) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    const e: Record<string, string> = {};
    for (const k of ["empNo", "loginId", "name", "deptId", "email"] as const) if (!String(f[k] ?? "").trim()) e[k] = "필수 항목입니다";
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (user) {
        await api.admin.updateUser(user.id, f);
        onSaved(null, f.name);
      } else {
        const r = await api.admin.createUser(f);
        onSaved(r.tempPassword, f.name);
      }
      onClose();
    } catch (x) {
      if (x instanceof ApiError) setErr({ ...x.fieldErrors(), ...(Object.keys(x.fieldErrors()).length ? {} : { form: x.message }) });
      else setErr({ form: "저장하지 못했습니다" });
    } finally {
      setBusy(false);
    }
  }
  const input = (k: "empNo" | "loginId" | "name" | "title" | "email" | "phone", label: string, required = false, ph?: string) => (
    <Field label={label} htmlFor={`u-${k}`} required={required} error={err[k]}>
      <Input id={`u-${k}`} value={f[k] ?? ""} onChange={(e) => set(k, e.target.value)} invalid={!!err[k]} placeholder={ph} />
    </Field>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={user ? `사용자 수정: ${user.name}` : "사용자 등록"}
      testId="user-dialog"
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" loading={busy} onClick={save} data-testid="user-save">
            저장
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {input("empNo", "사번", true, "숫자 6자리")}
        {input("loginId", "아이디", true)}
        {input("name", "이름", true)}
        {input("title", "직책")}
        <Field label="부서" htmlFor="u-deptId" required error={err.deptId}>
          <Select id="u-deptId" value={f.deptId} onChange={(e) => set("deptId", e.target.value)} invalid={!!err.deptId}>
            <option value="">선택하세요</option>
            {depts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="역할" htmlFor="u-role" required error={err.role}>
          <Select id="u-role" value={f.role} onChange={(e) => set("role", e.target.value as Role)}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        {input("email", "이메일", true)}
        {input("phone", "전화")}
        <div className="sm:col-span-2">
          <Checkbox label="외부 반출 신청 자격" checked={f.exportEligible} onChange={(e) => set("exportEligible", e.target.checked)} />
        </div>
        {err.form && (
          <div className="sm:col-span-2">
            <Notice tone="error">{err.form}</Notice>
          </div>
        )}
      </div>
    </Modal>
  );
}

function DeactivateDialog({ user, candidates, onClose, onDone }: { user: User; candidates: User[]; onClose: () => void; onDone: (n: number) => void }) {
  const [to, setTo] = useState(() => candidates.find((c) => c.deptId === user.deptId && c.role === "MANAGER")?.id ?? "");
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={`비활성화(퇴사): ${user.name}`}
      testId="deactivate-dialog"
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button
            variant="danger"
            loading={busy}
            data-testid="deactivate-confirm"
            onClick={async () => {
              if (!to) return setErr("문서를 넘겨받을 사람을 지정해 주세요");
              setBusy(true);
              try {
                const r = await api.admin.deactivateUser(user.id, to);
                onDone(r.transferred);
                onClose();
              } catch (x) {
                setErr(x instanceof ApiError ? x.message : "처리하지 못했습니다");
              } finally {
                setBusy(false);
              }
            }}
          >
            비활성화
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm">비활성화하면 로그인할 수 없습니다. &quot;내 문서&quot;는 삭제되지 않고 지정한 사람에게 넘어갑니다.</p>
      <Field label="문서 인계 대상" htmlFor="handover" required error={err}>
        <Select id="handover" value={to} onChange={(e) => { setTo(e.target.value); setErr(undefined); }} invalid={!!err}>
          <option value="">선택하세요</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.deptName} {c.title})
            </option>
          ))}
        </Select>
      </Field>
    </Modal>
  );
}

const SAMPLE = "사번,아이디,이름,부서,역할,직책,이메일\n240101,kim.new,김신입,영업1팀,직원,사원,kim.new@msgas.co.kr";

function BulkDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (n: number) => void }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<BulkUserResult | null>(null);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const reset = () => {
    setCsv("");
    setFileName("");
    setResult(null);
    setErr(undefined);
  };
  const close = () => {
    reset();
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title="사용자 일괄 등록"
      width="max-w-2xl"
      testId="bulk-dialog"
      footer={
        result ? (
          <>
            <Button onClick={reset}>다시 올리기</Button>
            <Button
              variant="primary"
              disabled={!result.valid}
              loading={busy}
              data-testid="bulk-commit"
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await api.admin.bulkUsers(csv, true);
                  onDone(r.created ?? 0);
                  close();
                } catch (x) {
                  setErr(x instanceof ApiError ? x.message : "등록하지 못했습니다");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {result.errors.length ? `정상 행 ${result.valid}건만 등록` : `${result.valid}건 등록`}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={close}>취소</Button>
            <Button
              variant="primary"
              disabled={!csv}
              loading={busy}
              data-testid="bulk-check"
              onClick={async () => {
                setBusy(true);
                try {
                  setResult(await api.admin.bulkUsers(csv, false));
                } catch (x) {
                  setErr(x instanceof ApiError ? x.message : "확인하지 못했습니다");
                } finally {
                  setBusy(false);
                }
              }}
            >
              검사
            </Button>
          </>
        )
      }
    >
      {!result ? (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            표 형식(CSV, UTF-8) 파일을 올리세요. 첫 줄은 머리글입니다: <code className="rounded bg-canvas px-1">사번,아이디,이름,부서,역할,직책,이메일</code>
          </p>
          <a className="text-primary-600 underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent("﻿" + SAMPLE)}`} download="사용자_일괄등록_양식.csv">
            양식 내려받기
          </a>
          <input
            type="file"
            accept=".csv,text/csv"
            data-testid="bulk-file"
            aria-label="일괄 등록 파일"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setFileName(file.name);
              setCsv((await file.text()).replace(/^﻿/, ""));
            }}
          />
          {fileName && <p className="text-muted">선택한 파일: {fileName}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-sm" data-testid="bulk-result">
          <p>
            전체 <b>{result.total}</b>행 중 정상 <b className="text-success-600">{result.valid}</b>행, 오류 <b className="text-critical-700">{new Set(result.errors.map((e) => e.row)).size}</b>행
          </p>
          {result.errors.length > 0 && (
            <div className="max-h-64 overflow-y-auto rounded border border-line">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-left text-xs text-muted">
                  <tr>
                    <th className="px-3 py-1.5">행</th>
                    <th className="px-3 py-1.5">항목</th>
                    <th className="px-3 py-1.5">오류</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.errors.map((e, i) => (
                    <tr key={i} data-testid="bulk-error" data-row={e.row}>
                      <td className="px-3 py-1.5 tabular-nums">{e.row}행</td>
                      <td className="px-3 py-1.5">{e.field}</td>
                      <td className="px-3 py-1.5 text-critical-700">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result.errors.length > 0 && result.valid > 0 && <Notice tone="warn">오류 행을 고쳐 다시 올리거나, 정상 행만 먼저 등록할 수 있습니다.</Notice>}
        </div>
      )}
      {err && (
        <div className="mt-3">
          <Notice tone="error">{err}</Notice>
        </div>
      )}
    </Modal>
  );
}

function DeptsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const depts = useQuery({ queryKey: ["admin-depts"], queryFn: api.admin.depts });
  const users = useQuery({ queryKey: ["admin-users", "all"], queryFn: () => api.admin.users({}) });
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const tree = useMemo(() => buildTree(depts.data ?? []), [depts.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-depts"] });
  const rows: { d: Department; depth: number }[] = [];
  const walk = (p: string | null, depth: number) => (tree.get(p) ?? []).forEach((d) => { rows.push({ d, depth }); walk(d.id, depth + 1); });
  walk(null, 0);
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-2 border-b border-line p-3">
        <Field label="새 부서 이름" htmlFor="new-dept">
          <Input id="new-dept" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="상위 부서" htmlFor="new-dept-parent">
          <Select id="new-dept-parent" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">선택하세요</option>
            {depts.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          icon={<Plus className="h-4 w-4" />}
          disabled={!name.trim() || !parent}
          onClick={async () => {
            try {
              await api.admin.createDept({ name: name.trim(), parentId: parent });
              setName("");
              refresh();
              toast("부서를 추가했습니다");
            } catch (x) {
              toast(x instanceof ApiError ? x.message : "추가하지 못했습니다", "error");
            }
          }}
        >
          부서 추가
        </Button>
      </div>
      <QueryState q={depts}>
        {() => (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm" data-testid="dept-table">
              <thead className="bg-canvas text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2">부서</th>
                  <th className="px-3 py-2">인원</th>
                  <th className="px-3 py-2">부서장</th>
                  <th className="px-3 py-2">대리 승인자</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ d, depth }) => (
                  <tr key={d.id} data-testid="dept-row" data-dept={d.name}>
                    <td className="px-3 py-2" style={{ paddingLeft: 12 + depth * 18 }}>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-muted" />
                        {d.name}
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular-nums">{d.memberCount ?? 0}</td>
                    <td className="px-3 py-2">
                      <Select
                        aria-label={`${d.name} 부서장`}
                        value={d.headId ?? ""}
                        className="h-9 w-48"
                        data-testid="dept-head"
                        onChange={async (e) => {
                          try {
                            await api.admin.updateDept(d.id, { headId: e.target.value || null });
                            refresh();
                            qc.invalidateQueries({ queryKey: ["admin-users"] });
                            toast(`${d.name} 부서장을 변경했습니다`);
                          } catch (x) {
                            toast(x instanceof ApiError ? x.message : "변경하지 못했습니다", "error");
                          }
                        }}
                      >
                        <option value="">(없음)</option>
                        {(users.data ?? [])
                          .filter((u) => u.active)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.deptName} {u.title})
                            </option>
                          ))}
                      </Select>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">{d.delegate ? `${d.delegate.userName} (${d.delegate.from.slice(0, 10)} ~ ${d.delegate.to.slice(0, 10)})` : "-"}</td>
                    <td className="px-3 py-2 text-right">
                      {d.parentId && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-critical-700"
                          onClick={async () => {
                            try {
                              await api.admin.deleteDept(d.id);
                              refresh();
                              toast("부서를 삭제했습니다");
                            } catch (x) {
                              toast(x instanceof ApiError ? x.message : "삭제하지 못했습니다", "error");
                            }
                          }}
                        >
                          삭제
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryState>
    </Card>
  );
}
