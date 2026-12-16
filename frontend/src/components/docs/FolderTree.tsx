"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ChevronDown, ChevronRight, Folder as FolderIcon, FolderOpen } from "lucide-react";
import { useMemo, useState, useEffect } from "react";
import { cx } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import type { Folder, Space } from "@/lib/api/types";

export const SPACE_SLUG: Record<Space, string> = { MY: "my", DEPT: "dept", COMPANY: "company" };
export const SLUG_SPACE: Record<string, Space> = { my: "MY", dept: "DEPT", company: "COMPANY" };

function useTree(space: Space) {
  return useQuery({ queryKey: ["folder-tree", space], queryFn: () => api.folders.tree(space) });
}

function buildChildren(list: Folder[]) {
  const m = new Map<string | null, Folder[]>();
  for (const f of list) {
    const k = f.parentId;
    m.set(k, [...(m.get(k) ?? []), f]);
  }
  for (const v of m.values()) v.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return m;
}

function ancestorsOf(list: Folder[], id: string | null) {
  const out = new Set<string>();
  let cur = list.find((f) => f.id === id);
  while (cur) {
    out.add(cur.id);
    cur = list.find((f) => f.id === cur!.parentId);
  }
  return out;
}

/** 탐색용 폴더 트리 (링크) 또는 선택용 트리 (onSelect) */
export function FolderTree({
  space,
  currentId,
  onSelect,
  hideMyRoot = true,
}: {
  space: Space;
  currentId: string | null;
  onSelect?: (f: Folder) => void;
  hideMyRoot?: boolean;
}) {
  const q = useTree(space);
  const list = useMemo(() => q.data ?? [], [q.data]);
  const children = useMemo(() => buildChildren(list), [list]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (currentId) setOpen((o) => new Set([...o, ...ancestorsOf(list, currentId)]));
  }, [currentId, list]);
  if (q.isPending) return <p className="px-2 py-3 text-xs text-muted">폴더를 불러오는 중…</p>;
  if (q.isError) return <p className="px-2 py-3 text-xs text-critical-700">폴더를 불러오지 못했습니다</p>;
  let roots = children.get(null) ?? [];
  // 내 문서 공간은 루트 폴더(내 문서) 아래부터 보여 줍니다
  if (space === "MY" && hideMyRoot && roots.length === 1) roots = children.get(roots[0].id) ?? [];

  const render = (f: Folder, depth: number): React.ReactNode => {
    const kids = children.get(f.id) ?? [];
    const isOpen = open.has(f.id);
    const isCur = currentId === f.id;
    const label = (
      <>
        {isOpen && kids.length ? <FolderOpen className="h-4 w-4 shrink-0 text-accent-500" /> : <FolderIcon className="h-4 w-4 shrink-0 text-accent-500" />}
        <span className="truncate">{f.name}</span>
      </>
    );
    return (
      <li key={f.id}>
        <div className={cx("flex items-center rounded", isCur ? "bg-primary-50 font-semibold text-primary-700" : "hover:bg-gray-50")} style={{ paddingLeft: depth * 12 }}>
          <button
            type="button"
            aria-label={isOpen ? `${f.name} 접기` : `${f.name} 펼치기`}
            className={cx("rounded p-0.5 text-muted", !kids.length && "invisible")}
            onClick={() => setOpen((o) => {
              const n = new Set(o);
              if (n.has(f.id)) n.delete(f.id);
              else n.add(f.id);
              return n;
            })}
          >
            {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {onSelect ? (
            <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pr-2 text-left text-sm" onClick={() => onSelect(f)} data-testid={`pick-${f.name}`}>
              {label}
            </button>
          ) : (
            <Link href={`/docs/${SPACE_SLUG[space]}?folder=${f.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pr-2 text-sm" data-testid={`tree-${f.name}`}>
              {label}
            </Link>
          )}
        </div>
        {isOpen && kids.length > 0 && <ul>{kids.map((k) => render(k, depth + 1))}</ul>}
      </li>
    );
  };
  if (!roots.length) return <p className="px-2 py-3 text-xs text-muted">폴더가 없습니다</p>;
  return <ul className="flex flex-col">{roots.map((r) => render(r, 0))}</ul>;
}
