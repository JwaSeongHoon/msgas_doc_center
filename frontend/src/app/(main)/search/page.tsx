"use client";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Clock, Search, SlidersHorizontal, X } from "lucide-react";
import { Button, Card, Checkbox, EmptyState, ErrorState, Field, GradeBadge, Input, PageHeader, Select, Spinner, cx } from "@/components/ui";
import { FileIcon } from "@/components/docs/FileIcon";
import { Highlight } from "@/components/docs/Highlight";
import { api } from "@/lib/api/endpoints";
import { GRADES, GRADE_LABEL, type Grade, type SearchQuery } from "@/lib/api/types";
import { formatDate } from "@/lib/format";

const EXTS = ["pdf", "hwp", "hwpx", "docx", "xlsx", "pptx", "txt", "png", "jpg"];

export default function SearchPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <SearchView />
    </Suspense>
  );
}

function highlightName(name: string, q: string) {
  const terms = q.split(/\s+/).filter(Boolean);
  let out = name;
  for (const t of terms) {
    const base = t.replace(/(을|를|이|가|은|는|의|에|로|와|과|에서|으로)$/, "");
    const v = [t, base].find((x) => x && out.toLowerCase().includes(x.toLowerCase()));
    if (!v) continue;
    out = out.replace(new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `[[${m}]]`);
  }
  return out;
}

function readQuery(sp: URLSearchParams): SearchQuery {
  return {
    q: sp.get("q") ?? "",
    grade: sp.getAll("grade") as Grade[],
    category: sp.getAll("category"),
    ext: sp.getAll("ext"),
    author: sp.get("author") ?? undefined,
    dept: sp.get("dept") ?? undefined,
    createdFrom: sp.get("createdFrom") ?? undefined,
    createdTo: sp.get("createdTo") ?? undefined,
    updatedFrom: sp.get("updatedFrom") ?? undefined,
    updatedTo: sp.get("updatedTo") ?? undefined,
    folderId: sp.get("folderId") ?? undefined,
    page: Number(sp.get("page") ?? 1),
  };
}

function SearchView() {
  const sp = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const query = readQuery(new URLSearchParams(sp.toString()));
  const [text, setText] = useState(query.q ?? "");
  const [showFilters, setShowFilters] = useState(true);
  useEffect(() => setText(query.q ?? ""), [query.q]);
  const hasCond = !!(query.q || query.grade?.length || query.category?.length || query.ext?.length || query.author || query.dept || query.createdFrom || query.createdTo || query.updatedFrom || query.updatedTo || query.folderId);
  const results = useQuery({ queryKey: ["search", sp.toString()], queryFn: () => api.search.query(query), enabled: hasCond, placeholderData: keepPreviousData });
  const recent = useQuery({ queryKey: ["recent-searches"], queryFn: api.search.recent });
  const cats = useQuery({ queryKey: ["categories"], queryFn: api.categories });
  const depts = useQuery({ queryKey: ["dir-depts"], queryFn: api.directory.depts });
  const users = useQuery({ queryKey: ["dir-users", ""], queryFn: () => api.directory.users("") });
  useEffect(() => {
    if (results.isSuccess) qc.invalidateQueries({ queryKey: ["recent-searches"] });
  }, [results.isSuccess, results.dataUpdatedAt, qc]);

  const update = (mut: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(sp.toString());
    mut(p);
    p.delete("page");
    router.push(`/search?${p.toString()}`);
  };
  const toggleMulti = (k: string, v: string) =>
    update((p) => {
      const cur = p.getAll(k);
      p.delete(k);
      (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).forEach((x) => p.append(k, x));
    });
  const setOne = (k: string, v: string) => update((p) => (v ? p.set(k, v) : p.delete(k)));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="검색" description="문서 이름과 본문에서 찾습니다. 권한이 있는 문서만 결과에 나옵니다." />
      <form
        role="search"
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setOne("q", text.trim());
        }}
      >
        <label htmlFor="search-q" className="sr-only">
          검색어
        </label>
        <Input id="search-q" value={text} onChange={(e) => setText(e.target.value)} placeholder="검색어를 입력하세요" className="h-11" data-testid="search-input" />
        <Button type="submit" variant="primary" className="h-11" icon={<Search className="h-4 w-4" />}>
          검색
        </Button>
        <Button className="h-11 lg:hidden" onClick={() => setShowFilters((v) => !v)} icon={<SlidersHorizontal className="h-4 w-4" />} aria-expanded={showFilters}>
          조건
        </Button>
      </form>
      {!!recent.data?.length && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm" data-testid="recent-searches">
          <span className="flex items-center gap-1 text-muted">
            <Clock className="h-4 w-4" />
            최근 검색어
          </span>
          {recent.data.map((r) => (
            <Link key={r} href={`/search?q=${encodeURIComponent(r)}`} className="rounded-full border border-line bg-white px-2.5 py-0.5 hover:bg-primary-50">
              {r}
            </Link>
          ))}
          <button type="button" className="text-xs text-muted underline" onClick={async () => { await api.search.clearRecent(); recent.refetch(); }}>
            지우기
          </button>
        </div>
      )}
      <div className="flex flex-col gap-4 lg:flex-row">
        <aside className={cx("w-full shrink-0 lg:w-64", !showFilters && "hidden lg:block")} data-testid="filters">
          <Card title="조건">
            <div className="flex flex-col gap-4 p-4 text-sm">
              <fieldset>
                <legend className="mb-1 font-semibold">등급</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {GRADES.map((g) => (
                    <Checkbox key={g} label={GRADE_LABEL[g]} checked={query.grade?.includes(g)} onChange={() => toggleMulti("grade", g)} data-testid={`f-grade-${g}`} />
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 font-semibold">분류</legend>
                <div className="flex flex-col gap-1">
                  {cats.data?.map((c) => (
                    <Checkbox key={c.id} label={c.name} checked={query.category?.includes(c.id)} onChange={() => toggleMulti("category", c.id)} />
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 font-semibold">확장자</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {EXTS.map((x) => (
                    <Checkbox key={x} label={x} checked={query.ext?.includes(x)} onChange={() => toggleMulti("ext", x)} />
                  ))}
                </div>
              </fieldset>
              <Field label="작성자" htmlFor="f-author">
                <Select id="f-author" value={query.author ?? ""} onChange={(e) => setOne("author", e.target.value)}>
                  <option value="">전체</option>
                  {users.data?.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.deptName})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="부서" htmlFor="f-dept">
                <Select id="f-dept" value={query.dept ?? ""} onChange={(e) => setOne("dept", e.target.value)}>
                  <option value="">전체</option>
                  {depts.data?.filter((d) => d.parentId).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <fieldset>
                <legend className="mb-1 font-semibold">만든 날</legend>
                <div className="flex items-center gap-1">
                  <Input type="date" aria-label="만든 날 시작" value={query.createdFrom ?? ""} onChange={(e) => setOne("createdFrom", e.target.value)} className="h-9 px-2 text-xs" />
                  ~
                  <Input type="date" aria-label="만든 날 끝" value={query.createdTo ?? ""} onChange={(e) => setOne("createdTo", e.target.value)} className="h-9 px-2 text-xs" />
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 font-semibold">고친 날</legend>
                <div className="flex items-center gap-1">
                  <Input type="date" aria-label="고친 날 시작" value={query.updatedFrom ?? ""} onChange={(e) => setOne("updatedFrom", e.target.value)} className="h-9 px-2 text-xs" data-testid="f-updated-from" />
                  ~
                  <Input type="date" aria-label="고친 날 끝" value={query.updatedTo ?? ""} onChange={(e) => setOne("updatedTo", e.target.value)} className="h-9 px-2 text-xs" data-testid="f-updated-to" />
                </div>
              </fieldset>
              {query.folderId && (
                <p className="flex items-center gap-1 rounded bg-primary-50 px-2 py-1 text-xs">
                  위치 조건 적용 중
                  <button type="button" aria-label="위치 조건 지우기" onClick={() => setOne("folderId", "")}>
                    <X className="h-3 w-3" />
                  </button>
                </p>
              )}
              <Button size="sm" onClick={() => router.push(query.q ? `/search?q=${encodeURIComponent(query.q)}` : "/search")}>
                조건 초기화
              </Button>
            </div>
          </Card>
        </aside>
        <section className="min-w-0 flex-1" data-testid="search-results" aria-busy={results.isFetching}>
          <Card>
            {!hasCond ? (
              <EmptyState title="검색어를 입력하거나 조건을 고르세요" />
            ) : results.isPending ? (
              <Spinner label="검색 중" />
            ) : results.isError ? (
              <ErrorState error={results.error} onRetry={() => results.refetch()} />
            ) : results.data.total === 0 ? (
              <EmptyState title="검색 결과가 없습니다" description="다른 검색어를 쓰거나 조건을 줄여 보세요." />
            ) : (
              <>
                <p className="border-b border-line px-4 py-2 text-sm" data-testid="result-count">
                  검색 결과 <b>{results.data.total.toLocaleString()}</b>건
                </p>
                <ul className="divide-y divide-line" data-testid="results">
                  {results.data.items.map((h) => (
                    <li key={h.id} className="px-4 py-3" data-testid="result-item" data-doc-id={h.id} data-grade={h.grade} data-updated={h.updatedAt}>
                      <div className="flex items-center gap-2">
                        <FileIcon ext={h.ext} />
                        <Link href={`/documents/${h.id}`} className="min-w-0 flex-1 truncate font-semibold hover:text-primary-600 hover:underline">
                          <Highlight text={highlightName(h.name, query.q ?? "")} />
                        </Link>
                        <GradeBadge grade={h.grade} />
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        {h.path} · {h.ownerName} · 수정 {formatDate(h.updatedAt)}
                      </p>
                      <p className="mt-1 line-clamp-2 text-sm text-gray-700" data-testid="snippet">
                        <Highlight text={h.snippet} />
                      </p>
                    </li>
                  ))}
                </ul>
                {results.data.total > results.data.pageSize && (
                  <div className="flex items-center justify-center gap-2 border-t border-line p-3 text-sm">
                    <Button
                      size="sm"
                      disabled={results.data.page <= 1}
                      onClick={() => {
                        const p = new URLSearchParams(sp.toString());
                        p.set("page", String(results.data!.page - 1));
                        router.push(`/search?${p.toString()}`);
                      }}
                    >
                      이전
                    </Button>
                    <span>
                      {results.data.page} / {Math.ceil(results.data.total / results.data.pageSize)}
                    </span>
                    <Button
                      size="sm"
                      disabled={results.data.page * results.data.pageSize >= results.data.total}
                      onClick={() => {
                        const p = new URLSearchParams(sp.toString());
                        p.set("page", String(results.data!.page + 1));
                        router.push(`/search?${p.toString()}`);
                      }}
                    >
                      다음
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
