"use client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  ChevronRight,
  Download,
  FolderInput,
  FolderPlus,
  Folder as FolderIcon,
  LayoutGrid,
  List,
  MoreVertical,
  Pencil,
  Send,
  Share2,
  Tags,
  Trash2,
  Upload,
} from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Field, GradeBadge, LockBadge, Modal, Select, Spinner, cx } from "@/components/ui";
import { useToast } from "@/components/toast";
import { FileIcon } from "@/components/docs/FileIcon";
import { FolderTree, SLUG_SPACE, SPACE_SLUG } from "@/components/docs/FolderTree";
import { ClassifyDialog, ConfirmDialog, MoveDialog, TextPromptDialog, useClassifyToast } from "@/components/docs/dialogs";
import { ShareDialog } from "@/components/docs/ShareDialog";
import { UploadDialog, filesFromDataTransfer, type PickedFile } from "@/features/upload/UploadDialog";
import { api } from "@/lib/api/endpoints";
import { ApiError, startDownload } from "@/lib/api/client";
import type { DocumentSummary, Folder, Grade, Space } from "@/lib/api/types";
import { GRADES, GRADE_LABEL, SPACE_LABEL } from "@/lib/api/types";
import { formatBytes, formatDateTime } from "@/lib/format";

export default function DocsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Explorer />
    </Suspense>
  );
}

function Explorer() {
  const params = useParams<{ space: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const classifyToast = useClassifyToast();
  const space: Space = SLUG_SPACE[params.space] ?? "DEPT";
  const folderId = sp.get("folder");
  const sort = sp.get("sort") ?? "updatedAt";
  const order = sp.get("order") ?? "desc";
  const view = sp.get("view") === "grid" ? "grid" : "list";
  const q = useQuery({
    queryKey: ["folder", space, folderId, sort, order],
    queryFn: () => api.folders.contents(space, folderId, sort, order),
    // 같은 폴더에서 정렬만 바꿀 때는 이전 목록을 유지하고 바로 다시 정렬해 보여 줍니다 (서버 응답이 오면 교체)
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === folderId && prevQuery?.queryKey[1] === space ? keepPreviousData(prev) : undefined),
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleOne = useCallback((id: string) => setSelected((s) => toggle(s, id)), []);
  const [dialog, setDialog] = useState<null | "upload" | "newFolder" | "move" | "delete" | "classify" | "folderRename" | "folderMove" | "folderDelete" | "folderDefaults" | "folderShare">(null);
  const [dropFiles, setDropFiles] = useState<PickedFile[] | undefined>();
  const [folderTarget, setFolderTarget] = useState<Folder | null>(null);
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => setSelected(new Set()), [space, folderId]);

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(sp.toString());
    if (v === null) p.delete(k);
    else p.set(k, v);
    router.replace(`/docs/${SPACE_SLUG[space]}?${p.toString()}`, { scroll: false });
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["folder"] });
    qc.invalidateQueries({ queryKey: ["folder-tree"] });
  };

  const data = q.data;
  const docs = useMemo(() => sortLocal(data?.documents ?? [], sort, order), [data, sort, order]);
  const selDocs = docs.filter((d) => selected.has(d.id));
  const allSelected = docs.length > 0 && selected.size === docs.length;
  const currentFolder = data?.folder ?? null;

  const bulkDownload = useMutation({
    mutationFn: async () => {
      let ok = 0;
      let denied = 0;
      for (const d of selDocs) {
        try {
          const t = await api.documents.download(d.id);
          startDownload(t.url);
          ok++;
          await new Promise((r) => setTimeout(r, 300));
        } catch {
          denied++;
        }
      }
      return { ok, denied };
    },
    onSuccess: (r) => toast(r.denied ? `${r.ok}건 다운로드, ${r.denied}건은 다운로드 권한이 없습니다` : `${r.ok}건 다운로드를 시작했습니다`, r.denied ? "info" : "success"),
  });

  return (
    <div className="flex gap-4">
      <aside className="hidden w-60 shrink-0 lg:block">
        <Card title={SPACE_LABEL[space]} className="sticky top-[4.5rem]">
          <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-2" data-testid="folder-tree">
            <Link href={`/docs/${SPACE_SLUG[space]}`} className={cx("mb-1 block rounded px-2 py-1 text-sm", !folderId ? "bg-primary-50 font-semibold text-primary-700" : "hover:bg-gray-50")}>
              {SPACE_LABEL[space]} 전체
            </Link>
            <FolderTree space={space} currentId={folderId} />
          </div>
        </Card>
      </aside>

      <section
        className={cx("min-w-0 flex-1 rounded-xl border bg-white", dragOver ? "border-secondary-500 ring-2 ring-secondary-100" : "border-line")}
        onDragOver={(e) => {
          if (!data?.canWrite) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async (e) => {
          if (!data?.canWrite) return;
          e.preventDefault();
          setDragOver(false);
          setDropFiles(await filesFromDataTransfer(e.dataTransfer));
          setDialog("upload");
        }}
      >
        <h1 className="sr-only">{data?.breadcrumb.length ? data.breadcrumb[data.breadcrumb.length - 1].name : SPACE_LABEL[space]}</h1>
        {/* 경로 */}
        <nav aria-label="현재 경로" className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-3 text-sm" data-testid="breadcrumb">
          <Link href={`/docs/${SPACE_SLUG[space]}`} className="font-semibold text-primary-600 hover:underline">
            {SPACE_LABEL[space]}
          </Link>
          {data?.breadcrumb.map((b, i) => (
            <span key={b.id} className="flex items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 text-gray-400" />
              {i === data.breadcrumb.length - 1 ? (
                <span className="font-semibold" aria-current="page">
                  {b.name}
                </span>
              ) : (
                <Link href={`/docs/${SPACE_SLUG[space]}?folder=${b.id}`} className="hover:underline">
                  {b.name}
                </Link>
              )}
            </span>
          ))}
        </nav>

        {/* 도구 모음 */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          {selected.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="bulk-bar">
              <span className="text-sm font-semibold text-primary-700">{selected.size}건 선택</span>
              <Button size="sm" icon={<FolderInput className="h-4 w-4" />} onClick={() => setDialog("move")} data-testid="bulk-move">
                이동
              </Button>
              <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => bulkDownload.mutate()} loading={bulkDownload.isPending}>
                다운로드
              </Button>
              <Button size="sm" icon={<Tags className="h-4 w-4" />} onClick={() => setDialog("classify")} data-testid="bulk-classify">
                등급·분류 변경
              </Button>
              <Button size="sm" icon={<Send className="h-4 w-4" />} onClick={() => router.push(`/approvals/new?docs=${[...selected].join(",")}`)}>
                반출 신청
              </Button>
              <Button size="sm" variant="ghost" className="text-critical-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDialog("delete")} data-testid="bulk-delete">
                삭제
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                선택 해제
              </Button>
            </div>
          ) : (
            <>
              <Button size="sm" variant="primary" icon={<Upload className="h-4 w-4" />} disabled={!data?.canWrite} title={data?.canWrite ? undefined : "이 위치에는 올릴 수 없습니다. 폴더를 선택해 주세요"} onClick={() => { setDropFiles(undefined); setDialog("upload"); }} data-testid="open-upload">
                업로드
              </Button>
              <Button size="sm" icon={<FolderPlus className="h-4 w-4" />} disabled={!data?.canWrite} onClick={() => setDialog("newFolder")} data-testid="new-folder">
                새 폴더
              </Button>
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            <label htmlFor="sort" className="sr-only">
              정렬
            </label>
            <Select id="sort" className="h-8 w-28 text-[13px]" value={sort} onChange={(e) => setParam("sort", e.target.value)} data-testid="sort">
              <option value="name">이름</option>
              <option value="updatedAt">수정일</option>
              <option value="size">크기</option>
            </Select>
            <button type="button" className="rounded border border-line p-1.5 hover:bg-gray-50" aria-label={order === "asc" ? "오름차순 (내림차순으로 바꾸기)" : "내림차순 (오름차순으로 바꾸기)"} onClick={() => setParam("order", order === "asc" ? "desc" : "asc")} data-testid="order">
              <ArrowDownUp className="h-4 w-4" />
            </button>
            <button type="button" className={cx("rounded border border-line p-1.5", view === "list" && "bg-primary-50")} aria-label="목록 보기" aria-pressed={view === "list"} onClick={() => setParam("view", null)}>
              <List className="h-4 w-4" />
            </button>
            <button type="button" className={cx("rounded border border-line p-1.5", view === "grid" && "bg-primary-50")} aria-label="격자 보기" aria-pressed={view === "grid"} onClick={() => setParam("view", "grid")} data-testid="view-grid">
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>

        {q.isPending ? (
          <Spinner />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : data!.folders.length === 0 && docs.length === 0 ? (
          <EmptyState title="이 폴더에 문서가 없습니다" description={data!.canWrite ? "업로드 버튼을 누르거나 파일을 이 영역에 끌어다 놓으세요." : undefined} />
        ) : (
          <div>
            <p className="px-4 pt-2 text-xs text-muted" data-testid="doc-count">
              폴더 {data!.folders.length}개 · 문서 {data!.total}건
            </p>
            {view === "list" ? (
              <div role="table" aria-label="문서 목록" className="text-sm">
                <div role="row" className="hidden grid-cols-[32px_minmax(0,1fr)_88px_110px_86px_120px_72px_48px] items-center gap-2 border-b border-line px-4 py-2 text-xs font-semibold text-muted md:grid">
                  <span role="columnheader">
                    <input
                      type="checkbox"
                      aria-label="전체 선택"
                      className="h-4 w-4 accent-primary-600"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(docs.map((d) => d.id)))}
                    />
                  </span>
                  <span role="columnheader">이름</span>
                  <span role="columnheader">등급</span>
                  <span role="columnheader">분류</span>
                  <span role="columnheader">수정자</span>
                  <span role="columnheader">수정일</span>
                  <span role="columnheader" className="text-right">
                    크기
                  </span>
                  <span role="columnheader" className="text-right">
                    버전
                  </span>
                </div>
                {data!.folders.map((f) => (
                  <FolderRow key={f.id} f={f} space={space} canWrite={data!.canWrite} onAction={(a) => { setFolderTarget(f); setDialog(a); }} />
                ))}
                <div data-testid="doc-list">
                  {docs.map((d) => (
                    <DocRow key={d.id} d={d} checked={selected.has(d.id)} onToggle={toggleOne} />
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 xl:grid-cols-5" data-testid="doc-grid">
                {data!.folders.map((f) => (
                  <Link key={f.id} href={`/docs/${SPACE_SLUG[space]}?folder=${f.id}`} className="flex flex-col items-center gap-2 rounded-lg border border-line p-4 text-center text-sm hover:bg-primary-50">
                    <FolderIcon className="h-10 w-10 text-accent-500" />
                    <span className="line-clamp-2">{f.name}</span>
                  </Link>
                ))}
                {docs.map((d) => (
                  <div key={d.id} className={cx("relative flex flex-col items-center gap-2 rounded-lg border p-4 text-center text-sm", selected.has(d.id) ? "border-primary-600 bg-primary-50" : "border-line hover:bg-gray-50")}>
                    <input type="checkbox" aria-label={`${d.name} 선택`} className="absolute top-2 left-2 h-4 w-4 accent-primary-600" checked={selected.has(d.id)} onChange={() => setSelected((s) => toggle(s, d.id))} />
                    <FileIcon ext={d.ext} className="h-10 w-10" />
                    <Link href={`/documents/${d.id}`} className="line-clamp-2 font-medium hover:underline">
                      {d.name}
                    </Link>
                    <GradeBadge grade={d.grade} />
                    {d.lock && <LockBadge name={d.lock.userName} />}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {currentFolder && data?.canWrite && (
        <UploadDialog open={dialog === "upload"} onClose={() => setDialog(null)} folder={currentFolder} initial={dropFiles} />
      )}
      <TextPromptDialog
        open={dialog === "newFolder"}
        onClose={() => setDialog(null)}
        title="새 폴더"
        label="폴더 이름"
        confirmLabel="만들기"
        onSubmit={async (name) => {
          await api.folders.create({ parentId: folderId, name, space });
          refresh();
          toast("폴더를 만들었습니다");
        }}
      />
      <MoveDialog
        open={dialog === "move"}
        onClose={() => setDialog(null)}
        title={`문서 ${selected.size}건 이동`}
        initialSpace={space}
        onConfirm={async (f) => {
          await api.documents.bulk({ action: "move", ids: [...selected], folderId: f.id });
          setSelected(new Set());
          refresh();
          toast(`${selDocs.length}건을 '${f.name}'(으)로 옮겼습니다`);
        }}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        title="문서 삭제"
        danger
        confirmLabel="휴지통으로 이동"
        onConfirm={async () => {
          await api.documents.bulk({ action: "delete", ids: [...selected] });
          setSelected(new Set());
          refresh();
          toast(`${selDocs.length}건을 휴지통으로 옮겼습니다`);
        }}
      >
        선택한 문서 {selected.size}건을 휴지통으로 옮깁니다. 휴지통에서 복원할 수 있습니다. 한 건이라도 삭제할 수 없으면 전체가 취소됩니다.
      </ConfirmDialog>
      <ClassifyDialog
        open={dialog === "classify"}
        onClose={() => setDialog(null)}
        docs={selDocs}
        onDone={(r) => {
          setSelected(new Set());
          refresh();
          classifyToast(r);
        }}
      />
      {folderTarget && (
        <>
          <TextPromptDialog open={dialog === "folderRename"} onClose={() => setDialog(null)} title="폴더 이름 바꾸기" label="폴더 이름" initial={folderTarget.name} onSubmit={async (name) => { await api.folders.update(folderTarget.id, { name }); refresh(); toast("이름을 바꿨습니다"); }} />
          <MoveDialog open={dialog === "folderMove"} onClose={() => setDialog(null)} title={`'${folderTarget.name}' 폴더 이동`} initialSpace={space} onConfirm={async (f) => { await api.folders.update(folderTarget.id, { parentId: f.id }); refresh(); toast("폴더를 옮겼습니다"); }} />
          <ConfirmDialog open={dialog === "folderDelete"} onClose={() => setDialog(null)} title="폴더 삭제" danger confirmLabel="삭제" onConfirm={async () => { const r = await api.folders.remove(folderTarget.id); refresh(); toast(`폴더를 삭제했습니다 (문서 ${r.documents}건 휴지통)`); }}>
            &apos;{folderTarget.name}&apos; 폴더와 안의 문서를 모두 휴지통으로 옮깁니다.
          </ConfirmDialog>
          <FolderDefaultsDialog open={dialog === "folderDefaults"} onClose={() => setDialog(null)} folder={folderTarget} onSaved={refresh} />
          <ShareDialog open={dialog === "folderShare"} onClose={() => setDialog(null)} target={{ kind: "folder", id: folderTarget.id, name: folderTarget.name }} />
        </>
      )}
    </div>
  );
}

function sortLocal(list: DocumentSummary[], sort: string, order: string) {
  const dir = order === "asc" ? 1 : -1;
  const cmp =
    sort === "name"
      ? (a: DocumentSummary, b: DocumentSummary) => a.name.localeCompare(b.name, "ko")
      : sort === "size"
        ? (a: DocumentSummary, b: DocumentSummary) => a.size - b.size
        : (a: DocumentSummary, b: DocumentSummary) => a.updatedAt.localeCompare(b.updatedAt);
  return [...list].sort((a, b) => cmp(a, b) * dir);
}

function toggle(s: Set<string>, id: string) {
  const n = new Set(s);
  if (n.has(id)) n.delete(id);
  else n.add(id);
  return n;
}

/** 정렬만 바뀔 때 행을 다시 그리지 않도록 메모합니다 (500건 이상 폴더) */
const DocRow = memo(function DocRow({ d, checked, onToggle }: { d: DocumentSummary; checked: boolean; onToggle: (id: string) => void }) {
  return (
    <div
      role="row"
      data-testid="doc-row"
      data-doc-id={d.id}
      data-doc-name={d.name}
      className={cx(
        "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b border-line px-4 py-2 [content-visibility:auto] [contain-intrinsic-size:auto_44px] md:grid-cols-[32px_minmax(0,1fr)_88px_110px_86px_120px_72px_48px]",
        checked ? "bg-primary-50" : "hover:bg-gray-50",
      )}
    >
      <span role="cell">
        <input type="checkbox" aria-label={`${d.name} 선택`} className="h-4 w-4 accent-primary-600" checked={checked} onChange={() => onToggle(d.id)} />
      </span>
      <span role="cell" className="flex min-w-0 items-center gap-2">
        <FileIcon ext={d.ext} />
        <span className="min-w-0">
          <Link href={`/documents/${d.id}`} className="block truncate font-medium hover:text-primary-600 hover:underline" data-testid="doc-link">
            {d.name}
          </Link>
          {d.lock && (
            <span className="mt-0.5 block">
              <LockBadge name={d.lock.userName} />
            </span>
          )}
          <span className="block text-xs text-muted md:hidden">
            {d.updatedByName} · {formatDateTime(d.updatedAt)} · {formatBytes(d.size)} · v{d.version}
          </span>
        </span>
      </span>
      <span role="cell">
        <GradeBadge grade={d.grade} />
      </span>
      <span role="cell" className="hidden truncate text-muted md:block">
        {d.categoryName}
      </span>
      <span role="cell" className="hidden truncate md:block">
        {d.updatedByName}
      </span>
      <span role="cell" className="hidden text-muted md:block">
        {formatDateTime(d.updatedAt)}
      </span>
      <span role="cell" className="hidden text-right text-muted md:block">
        {formatBytes(d.size)}
      </span>
      <span role="cell" className="hidden text-right text-muted md:block">
        v{d.version}
      </span>
    </div>
  );
});

function FolderRow({ f, space, canWrite, onAction }: { f: Folder; space: Space; canWrite: boolean; onAction: (a: "folderRename" | "folderMove" | "folderDelete" | "folderDefaults" | "folderShare") => void }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu]);
  const canEditFolder = canWrite || space === "MY";
  return (
    <div role="row" className="flex items-center gap-2 border-b border-line px-4 py-2 hover:bg-gray-50" data-testid="folder-row" data-folder-name={f.name}>
      <span className="w-6" />
      <Link href={`/docs/${SPACE_SLUG[space]}?folder=${f.id}`} className="flex min-w-0 flex-1 items-center gap-2 font-medium hover:text-primary-600" data-testid="folder-link">
        <FolderIcon className="h-5 w-5 shrink-0 text-accent-500" />
        <span className="truncate">{f.name}</span>
        {f.defaultGrade && <span className="text-xs font-normal text-muted">(기본 {GRADE_LABEL[f.defaultGrade]})</span>}
      </Link>
      <div className="relative" ref={ref}>
        <button type="button" aria-label={`${f.name} 폴더 작업`} className="rounded p-1 text-muted hover:bg-gray-100" onClick={() => setMenu((v) => !v)} data-testid="folder-menu">
          <MoreVertical className="h-4 w-4" />
        </button>
        {menu && (
          <div role="menu" className="absolute right-0 z-20 mt-1 w-44 rounded-md border border-line bg-white py-1 text-sm shadow-lg">
            {(
              [
                ["folderShare", "공유", Share2, true],
                ["folderRename", "이름 바꾸기", Pencil, canEditFolder],
                ["folderMove", "이동", FolderInput, canEditFolder],
                ["folderDefaults", "기본 등급·분류", Tags, canEditFolder],
                ["folderDelete", "삭제", Trash2, canEditFolder],
              ] as const
            )
              .filter((x) => x[3])
              .map(([a, label, Icon]) => (
                <button key={a} role="menuitem" type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-primary-50" onClick={() => { setMenu(false); onAction(a); }}>
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FolderDefaultsDialog({ open, onClose, folder, onSaved }: { open: boolean; onClose: () => void; folder: Folder; onSaved: () => void }) {
  const cats = useQuery({ queryKey: ["categories"], queryFn: api.categories, enabled: open });
  const toast = useToast();
  const [grade, setGrade] = useState<Grade | "">(folder.defaultGrade ?? "");
  const [cat, setCat] = useState(folder.defaultCategoryId ?? "");
  const [err, setErr] = useState<string>();
  useEffect(() => {
    if (open) {
      setGrade(folder.defaultGrade ?? "");
      setCat(folder.defaultCategoryId ?? "");
    }
  }, [open, folder]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`'${folder.name}' 기본 등급·분류`}
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button
            variant="primary"
            data-testid="defaults-save"
            onClick={async () => {
              try {
                await api.folders.update(folder.id, { defaultGrade: grade || null, defaultCategoryId: cat || null });
                onSaved();
                toast("폴더 기본값을 저장했습니다");
                onClose();
              } catch (e) {
                setErr(e instanceof ApiError ? e.message : "저장하지 못했습니다");
              }
            }}
          >
            저장
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">이 폴더에 올리는 문서의 기본값이 됩니다.</p>
      <div className="flex flex-col gap-3">
        <Field label="기본 등급" htmlFor="def-grade">
          <Select id="def-grade" value={grade} onChange={(e) => setGrade(e.target.value as Grade)}>
            <option value="">지정 안 함</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {GRADE_LABEL[g]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="기본 분류" htmlFor="def-cat">
          <Select id="def-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">지정 안 함</option>
            {(cats.data ?? []).filter((c) => c.active).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        {err && <p className="text-sm text-critical-700">{err}</p>}
      </div>
    </Modal>
  );
}
