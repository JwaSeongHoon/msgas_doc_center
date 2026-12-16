"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Building2, Copy, User as UserIcon, X } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Notice, Select } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";

type Target = { kind: "USER" | "DEPT"; id: string; name: string };

export function ShareDialog({ open, onClose, target }: { open: boolean; onClose: () => void; target: { kind: "doc" | "folder"; id: string; name: string; spaceSlug?: string } }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [perm, setPerm] = useState<"VIEW" | "EDIT">("VIEW");
  const [expires, setExpires] = useState("");
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const users = useQuery({ queryKey: ["dir-users", search], queryFn: () => api.directory.users(search), enabled: open && search.trim().length > 0 });
  const depts = useQuery({ queryKey: ["dir-depts"], queryFn: api.directory.depts, enabled: open });
  const shares = useQuery({ queryKey: ["doc-shares", target.id], queryFn: () => api.documents.shares(target.id), enabled: open && target.kind === "doc" });
  useEffect(() => {
    if (open) {
      setTargets([]);
      setSearch("");
      setErr(undefined);
      setExpires("");
      setPerm("VIEW");
    }
  }, [open]);
  const link = typeof window !== "undefined" ? `${window.location.origin}${target.kind === "doc" ? `/documents/${target.id}` : `/docs/${target.spaceSlug ?? "dept"}?folder=${target.id}`}` : "";
  const add = (t: Target) => setTargets((x) => (x.some((y) => y.kind === t.kind && y.id === t.id) ? x : [...x, t]));

  async function share() {
    setErr(undefined);
    if (!targets.length) {
      setErr("공유할 사람이나 부서를 선택해 주세요");
      return;
    }
    setBusy(true);
    try {
      await api.shares.create({
        docId: target.kind === "doc" ? target.id : undefined,
        folderId: target.kind === "folder" ? target.id : undefined,
        targets: targets.map(({ kind, id }) => ({ kind, id })),
        perm,
        expiresAt: expires ? new Date(expires + "T23:59:59").toISOString() : null,
      });
      toast(`${targets.length}건 공유했습니다`);
      setTargets([]);
      qc.invalidateQueries({ queryKey: ["doc-shares", target.id] });
      qc.invalidateQueries({ queryKey: ["shares"] });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "공유하지 못했습니다");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={`공유: ${target.name}`} width="max-w-xl" testId="share-dialog">
      <div className="flex flex-col gap-4">
        <div>
          <p className="mb-1 text-sm font-semibold">링크</p>
          <div className="flex gap-2">
            <Input readOnly value={link} aria-label="공유 링크" data-testid="share-link" />
            <Button
              icon={<Copy className="h-4 w-4" />}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                } catch {
                  /* 클립보드 권한이 없으면 입력칸에서 직접 복사 */
                }
                toast("링크를 복사했습니다");
              }}
              data-testid="copy-link"
            >
              복사
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted">링크를 연 사람은 로그인해야 하며, 권한이 있어야 볼 수 있습니다. 링크만으로는 권한이 생기지 않습니다.</p>
        </div>

        <div className="rounded-lg border border-line p-3">
          <p className="mb-2 text-sm font-semibold">사람·부서에게 권한 주기</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="사용자 검색" htmlFor="share-user">
              <Input id="share-user" placeholder="이름 또는 부서" value={search} onChange={(e) => setSearch(e.target.value)} />
            </Field>
            <Field label="부서 추가" htmlFor="share-dept">
              <Select
                id="share-dept"
                value=""
                onChange={(e) => {
                  const d = depts.data?.find((x) => x.id === e.target.value);
                  if (d) add({ kind: "DEPT", id: d.id, name: d.name });
                }}
              >
                <option value="">부서를 선택하세요</option>
                {depts.data?.filter((d) => d.parentId).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {search.trim() && (
            <ul className="mt-2 max-h-36 overflow-y-auto rounded border border-line text-sm" data-testid="user-results">
              {users.data?.map((u) => (
                <li key={u.id}>
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-primary-50" onClick={() => { add({ kind: "USER", id: u.id, name: u.name }); setSearch(""); }}>
                    <UserIcon className="h-4 w-4 text-muted" />
                    {u.name} <span className="text-xs text-muted">{u.deptName} · {u.title}</span>
                  </button>
                </li>
              ))}
              {users.data?.length === 0 && <li className="px-3 py-2 text-muted">검색 결과가 없습니다</li>}
            </ul>
          )}
          {targets.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" data-testid="share-targets">
              {targets.map((t) => (
                <span key={t.kind + t.id} className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-1 text-xs text-primary-700">
                  {t.kind === "USER" ? <UserIcon className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
                  {t.name}
                  <button type="button" aria-label={`${t.name} 빼기`} onClick={() => setTargets((x) => x.filter((y) => y !== t))}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Field label="권한" htmlFor="share-perm">
              <Select id="share-perm" value={perm} onChange={(e) => setPerm(e.target.value as "VIEW" | "EDIT")}>
                <option value="VIEW">열람</option>
                <option value="EDIT">편집</option>
              </Select>
            </Field>
            <Field label="만료일 (선택)" htmlFor="share-exp">
              <Input id="share-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
            </Field>
          </div>
          {err && (
            <div className="mt-2" data-testid="share-error">
              <Notice tone="error">{err}</Notice>
            </div>
          )}
          <div className="mt-3 flex justify-end">
            <Button variant="primary" loading={busy} onClick={share} data-testid="share-submit">
              공유
            </Button>
          </div>
        </div>

        {target.kind === "doc" && (
          <div>
            <p className="mb-1 text-sm font-semibold">현재 공유 중</p>
            {shares.data?.length ? (
              <ul className="divide-y divide-line rounded border border-line text-sm" data-testid="current-shares">
                {shares.data.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                    {s.targetKind === "USER" ? <UserIcon className="h-4 w-4 text-muted" /> : <Building2 className="h-4 w-4 text-muted" />}
                    <span className="flex-1">
                      {s.targetName} <span className="text-xs text-muted">{s.perm === "EDIT" ? "편집" : "열람"} · {s.expiresAt ? `${formatDate(s.expiresAt)}까지` : "만료 없음"}</span>
                    </span>
                    {s.expired && <Badge tone="gray">만료</Badge>}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-critical-700"
                      onClick={async () => {
                        try {
                          await api.shares.revoke(s.id);
                          qc.invalidateQueries({ queryKey: ["doc-shares", target.id] });
                          toast("공유를 회수했습니다");
                        } catch (e) {
                          toast(e instanceof ApiError ? e.message : "회수하지 못했습니다", "error");
                        }
                      }}
                    >
                      회수
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">공유한 사람이 없습니다</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
