"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Send, Table2 } from "lucide-react";
import { Badge, Button, Card, Checkbox, EmptyState, GradeBadge, Notice, PageHeader, QueryState, Tabs, cx } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { Grade, RotReason } from "@/lib/api/types";
import { formatBytes, formatDate } from "@/lib/format";

/** 단일 계열 막대 색: dataviz 검증기로 확인(명도·채도 범위, 흰 배경 대비 3:1 이상) */
const BAR = "#0072B8";

type Datum = { key: string; label: React.ReactNode; name: string; count: number; href: string };

export default function AssetsPage() {
  const [tab, setTab] = useState<"stats" | "dup" | "rot">("stats");
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="자산 현황·정리" description="회사 문서가 얼마나, 어디에, 어떤 등급으로 있는지 보고 정리할 문서를 찾습니다." />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: "stats", label: "현황" }, { value: "dup", label: "중복 문서" }, { value: "rot", label: "정리 대상" }]} />
      {tab === "stats" ? <Stats /> : tab === "dup" ? <Duplicates /> : <Rot />}
    </div>
  );
}

function Stats() {
  const q = useQuery({ queryKey: ["asset-stats"], queryFn: api.admin.assetStats });
  return (
    <QueryState q={q}>
      {(s) => {
        const warn = s.storage.percent >= s.storage.warnPercent;
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="전체 문서" value={`${s.totalDocs.toLocaleString()}건`} testId="total-docs" />
              <Tile label="전체 용량" value={formatBytes(s.totalBytes)} />
              <Tile label="등급 미지정 비율" value={`${s.ungradedPercent.toFixed(1)}%`} />
              <Card testId="storage">
                <div className="p-4">
                  <p className="text-xs text-muted">스토리지 사용률</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums" data-testid="storage-percent">
                    {s.storage.percent.toFixed(1)}%
                  </p>
                  <div className="mt-2 h-2 rounded-full bg-gray-100" role="meter" aria-valuenow={s.storage.percent} aria-valuemin={0} aria-valuemax={100} aria-label="스토리지 사용률">
                    <div className="h-2 rounded-full" style={{ width: `${Math.min(100, s.storage.percent)}%`, background: warn ? "var(--color-accent-500)" : BAR }} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {formatBytes(s.storage.usedBytes)} / {formatBytes(s.storage.capacityBytes)} · 기준 {s.storage.warnPercent}%
                  </p>
                </div>
              </Card>
            </div>
            {warn && (
              <div data-testid="storage-warning">
                <Notice tone="warn">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <AlertTriangle className="h-4 w-4" />
                    경고: 스토리지 사용률이 {s.storage.percent.toFixed(1)}%로 기준 {s.storage.warnPercent}%를 넘었습니다.
                  </span>{" "}
                  정리 대상 문서를 검토하거나 증설을 준비하세요.
                </Notice>
              </div>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <BarChart
                title="등급별"
                testId="chart-grade"
                total={s.totalDocs}
                data={s.byGrade.map((d) => ({ key: d.key, name: d.label, label: d.key === "NONE" ? <Badge>미지정</Badge> : <GradeBadge grade={d.key as Grade} />, count: d.count, href: `/search?grade=${d.key}` }))}
              />
              <BarChart title="분류별" testId="chart-category" total={s.totalDocs} data={s.byCategory.map((d) => ({ key: d.key, name: d.label, label: d.label, count: d.count, href: `/search?category=${d.key}` }))} />
              <BarChart title="부서별" testId="chart-dept" total={s.totalDocs} data={s.byDept.map((d) => ({ key: d.key, name: d.label, label: d.label, count: d.count, href: d.key === "none" ? "/docs/company" : `/search?dept=${d.key}` }))} />
              <MonthlyChart data={s.monthly} />
            </div>
            <Card title="부서별 업로드 참여율 (문서를 올린 사용자 비율)">
              <table className="w-full text-sm" data-testid="participation">
                <thead className="bg-canvas text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2">부서</th>
                    <th className="px-4 py-2 text-right">올린 사람 / 인원</th>
                    <th className="w-1/2 px-4 py-2">참여율</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {s.participation.map((p) => (
                    <tr key={p.deptId}>
                      <td className="px-4 py-1.5">{p.deptName}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">
                        {p.uploaders} / {p.members}
                      </td>
                      <td className="px-4 py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 rounded-full bg-gray-100">
                            <div className="h-2 rounded-full" style={{ width: `${p.percent}%`, background: BAR }} />
                          </div>
                          <span className="w-12 text-right tabular-nums">{p.percent.toFixed(0)}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        );
      }}
    </QueryState>
  );
}

function Tile({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <Card>
      <div className="p-4">
        <p className="text-xs text-muted">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums" data-testid={testId}>
          {value}
        </p>
      </div>
    </Card>
  );
}

/** 가로 막대 (단일 계열): 막대 두께 ≤ 24px, 끝 4px 둥글게, 끝에 값 하나, 눌러서 해당 조건 목록으로 */
function BarChart({ title, data, total, testId }: { title: string; data: Datum[]; total: number; testId: string }) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.count));
  const sum = data.reduce((a, d) => a + d.count, 0);
  return (
    <Card
      testId={testId}
      title={
        <h2 className="text-[15px] font-bold">
          {title} <span className="text-xs font-normal text-muted" data-testid="chart-sum">합계 {sum.toLocaleString()}건{sum === total ? "" : ` (전체 ${total.toLocaleString()}건과 다름)`}</span>
        </h2>
      }
      action={
        <Button size="sm" variant="ghost" icon={<Table2 className="h-4 w-4" />} aria-pressed={table} onClick={() => setTable((v) => !v)}>
          {table ? "차트로" : "표로"}
        </Button>
      }
    >
      {table ? (
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-1.5">항목</th>
              <th className="px-4 py-1.5 text-right">문서 수</th>
              <th className="px-4 py-1.5 text-right">비율</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.map((d) => (
              <tr key={d.key}>
                <td className="px-4 py-1.5">
                  <Link href={d.href} className="hover:underline">
                    {d.name}
                  </Link>
                </td>
                <td className="px-4 py-1.5 text-right tabular-nums">{d.count.toLocaleString()}</td>
                <td className="px-4 py-1.5 text-right tabular-nums">{((d.count / Math.max(1, sum)) * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul className="flex flex-col gap-0.5 p-3">
          {data.map((d) => (
            <li key={d.key}>
              <Link
                href={d.href}
                className="group grid grid-cols-[110px_1fr] items-center gap-2 rounded px-1 py-1 hover:bg-canvas focus-visible:outline-2"
                title={`${d.name}: ${d.count.toLocaleString()}건 (${((d.count / Math.max(1, sum)) * 100).toFixed(1)}%) · 눌러서 문서 보기`}
                data-testid="bar"
                data-key={d.key}
                data-count={d.count}
              >
                <span className="truncate text-sm">{d.label}</span>
                <span className="flex items-center gap-2">
                  <span className="h-4 rounded-r-[4px] transition-opacity group-hover:opacity-80" style={{ width: `${(d.count / max) * 85}%`, minWidth: d.count ? 2 : 0, background: BAR }} />
                  <span className="text-xs text-gray-700 tabular-nums">{d.count.toLocaleString()}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** 월별 추이: 세로 막대(단일 계열), 끝 값 하나만 직접 표시, 나머지는 툴팁·표 */
function MonthlyChart({ data }: { data: { month: string; count: number }[] }) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.count));
  const nice = Math.ceil(max / 10) * 10 || 10;
  const H = 160;
  return (
    <Card
      testId="chart-monthly"
      title={<h2 className="text-[15px] font-bold">월별 증가 추이 <span className="text-xs font-normal text-muted">최근 12개월, 새로 만든 문서 수</span></h2>}
      action={
        <Button size="sm" variant="ghost" icon={<Table2 className="h-4 w-4" />} aria-pressed={table} onClick={() => setTable((v) => !v)}>
          {table ? "차트로" : "표로"}
        </Button>
      }
    >
      {table ? (
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-1.5">월</th>
              <th className="px-4 py-1.5 text-right">문서 수</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.map((d) => (
              <tr key={d.month}>
                <td className="px-4 py-1.5">{d.month}</td>
                <td className="px-4 py-1.5 text-right tabular-nums">{d.count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="p-4">
          <div className="relative flex gap-2" style={{ height: H + 24 }}>
            <div className="flex flex-col justify-between text-right text-[11px] text-muted tabular-nums" style={{ height: H }}>
              <span>{nice}</span>
              <span>{nice / 2}</span>
              <span>0</span>
            </div>
            <div className="relative flex-1">
              <div className="absolute inset-x-0 top-0 border-t border-line" />
              <div className="absolute inset-x-0 border-t border-line" style={{ top: H / 2 }} />
              <div className="absolute inset-x-0 border-t border-gray-300" style={{ top: H }} />
              <div className="absolute inset-x-0 top-0 flex items-end gap-[2px]" style={{ height: H }}>
                {data.map((d, i) => {
                  const last = i === data.length - 1;
                  const [y, m] = d.month.split("-");
                  const end = new Date(Number(y), Number(m), 0).getDate();
                  return (
                    <Link
                      key={d.month}
                      href={`/search?createdFrom=${d.month}-01&createdTo=${d.month}-${String(end).padStart(2, "0")}`}
                      className="relative flex h-full flex-1 items-end justify-center"
                      onMouseEnter={() => setHover(i)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                      aria-label={`${d.month}: ${d.count}건`}
                      data-testid="month-bar"
                    >
                      <span className={cx("w-full max-w-6 rounded-t-[4px]", hover !== null && hover !== i && "opacity-60")} style={{ height: `${(d.count / nice) * 100}%`, minHeight: d.count ? 2 : 0, background: BAR }} />
                      {last && (
                        <span className="absolute text-[11px] font-semibold text-gray-800 tabular-nums" style={{ bottom: `calc(${(d.count / nice) * 100}% + 2px)` }}>
                          {d.count}
                        </span>
                      )}
                      {hover === i && (
                        <span role="tooltip" className="pointer-events-none absolute z-10 rounded bg-gray-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow" style={{ bottom: `calc(${(d.count / nice) * 100}% + 18px)` }}>
                          {d.month} · {d.count.toLocaleString()}건
                        </span>
                      )}
                      <span className="absolute -bottom-5 text-[10px] text-muted">{i % 2 === data.length % 2 || last ? `${Number(m)}월` : ""}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function Duplicates() {
  const q = useQuery({ queryKey: ["asset-dups"], queryFn: api.admin.duplicates });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card>
      <QueryState q={q} empty={<EmptyState title="중복 문서가 없습니다" />}>
        {(groups) => (
          <ul className="divide-y divide-line" data-testid="dup-groups">
            {groups.map((g) => (
              <li key={g.hash} data-testid="dup-group">
                <button type="button" className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-canvas" aria-expanded={open === g.hash} onClick={() => setOpen(open === g.hash ? null : g.hash)}>
                  {open === g.hash ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  <span className="min-w-0 flex-1 truncate font-semibold">{g.documents[0]?.name}</span>
                  <Badge tone="amber">같은 내용 {g.count}건</Badge>
                  <span className="text-xs text-muted">각 {formatBytes(g.size)} · 낭비 {formatBytes(g.size * (g.count - 1))}</span>
                </button>
                {open === g.hash && (
                  <ul className="mx-4 mb-3 divide-y divide-line rounded border border-line text-sm" data-testid="dup-docs">
                    {g.documents.map((d) => (
                      <li key={d.docId} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="dup-doc">
                        <Link href={`/documents/${d.docId}`} className="font-semibold hover:underline">
                          {d.name}
                        </Link>
                        <span className="text-xs text-muted" data-testid="dup-path">
                          {d.path}
                        </span>
                        <span className="flex-1" />
                        <span className="text-xs text-muted">
                          {d.ownerName} · {formatDate(d.updatedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

const ROT_LABEL: Record<RotReason, string> = { STALE: "오래된 문서", DUPLICATE: "중복 문서", EXPIRED: "보존 기한 경과" };

function Rot() {
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState<RotReason>("STALE");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const q = useQuery({ queryKey: ["asset-rot", reason], queryFn: () => api.admin.rot(reason) });
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        {(Object.keys(ROT_LABEL) as RotReason[]).map((r) => (
          <Button key={r} size="sm" variant={reason === r ? "primary" : "outline"} onClick={() => { setReason(r); setSel(new Set()); }}>
            {ROT_LABEL[r]}
          </Button>
        ))}
        <span className="flex-1" />
        <Button
          variant="primary"
          icon={<Send className="h-4 w-4" />}
          disabled={!sel.size}
          loading={busy}
          data-testid="send-review"
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api.admin.requestReview([...sel], reason);
              toast(`소유자에게 검토 요청 ${r.created}건을 보냈습니다`);
              setSel(new Set());
              qc.invalidateQueries({ queryKey: ["asset-rot"] });
            } catch (x) {
              toast(x instanceof ApiError ? x.message : "보내지 못했습니다", "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          소유자에게 검토 요청 ({sel.size})
        </Button>
      </div>
      <p className="border-b border-line px-4 py-2 text-xs text-muted">관리자가 직접 지우지 않습니다. 소유자가 &quot;유지&quot; 또는 &quot;삭제&quot;를 고릅니다.</p>
      <QueryState q={q} empty={<EmptyState title="정리 대상이 없습니다" />}>
        {(items) => (
          <ul className="divide-y divide-line" data-testid="rot-list">
            {items.map((it) => (
              <li key={it.docId} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm" data-testid="rot-row" data-doc-id={it.docId}>
                <Checkbox
                  aria-label={`${it.name} 선택`}
                  disabled={it.reviewStatus === "REQUESTED"}
                  checked={sel.has(it.docId)}
                  onChange={() => setSel((s) => { const n = new Set(s); if (n.has(it.docId)) n.delete(it.docId); else n.add(it.docId); return n; })}
                />
                <div className="min-w-0 flex-1">
                  <Link href={`/documents/${it.docId}`} className="font-semibold hover:underline">
                    {it.name}
                  </Link>
                  <p className="text-xs text-muted">
                    {it.path} · 소유자 {it.ownerName} · {formatBytes(it.size)}
                    {it.reason === "STALE" && ` · 마지막 열람 ${it.lastViewedAt ? formatDate(it.lastViewedAt) : "없음"}`}
                    {it.reason === "EXPIRED" && it.retentionUntil && ` · 보존 기한 ${formatDate(it.retentionUntil)}`}
                  </p>
                </div>
                {it.reviewStatus === "REQUESTED" && <Badge tone="blue">검토 요청됨</Badge>}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}
