"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button, Card, Checkbox, EmptyState, GradeBadge, Modal, Notice, PageHeader, QueryState } from "@/components/ui";
import { useToast } from "@/components/toast";
import { FileIcon } from "@/components/docs/FileIcon";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { TrashItem } from "@/lib/api/types";
import { formatDate, timeAgo } from "@/lib/format";
import { useMe } from "@/lib/session";

export default function TrashPage() {
  const me = useMe();
  const isAdmin = me.user.role === "ADMIN";
  const qc = useQueryClient();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ["trash", all], queryFn: () => api.trash.list(all) });
  const [purge, setPurge] = useState<TrashItem | null>(null);
  const [purgeErr, setPurgeErr] = useState<string>();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["trash"] });
    qc.invalidateQueries({ queryKey: ["folder"] });
  };
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="휴지통"
        description="지운 문서는 일정 기간 보관 후 자동으로 정리됩니다. 그 전에 복원할 수 있습니다."
        actions={isAdmin && <Checkbox label="전체 사용자의 휴지통 보기" checked={all} onChange={(e) => setAll(e.target.checked)} data-testid="trash-all" />}
      />
      <Card>
        <QueryState q={q} empty={<EmptyState title="휴지통이 비어 있습니다" />}>
          {(items) => (
            <ul className="divide-y divide-line" data-testid="trash-list">
              {items.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm" data-testid="trash-row" data-doc-id={t.id} data-name={t.name}>
                  <FileIcon ext={t.ext} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{t.name}</p>
                    <p className="text-xs text-muted">
                      원래 위치 {t.originalPath} · {t.deletedByName} 삭제 {timeAgo(t.deletedAt)} · {formatDate(t.purgeAt)} 자동 정리
                    </p>
                  </div>
                  <GradeBadge grade={t.grade} />
                  <Button
                    size="sm"
                    icon={<RotateCcw className="h-4 w-4" />}
                    data-testid="trash-restore"
                    onClick={async () => {
                      try {
                        await api.trash.restore(t.id);
                        refresh();
                        toast(`복원했습니다: ${t.originalPath}`);
                      } catch (x) {
                        toast(x instanceof ApiError ? x.message : "복원하지 못했습니다", "error");
                      }
                    }}
                  >
                    복원
                  </Button>
                  <Button size="sm" variant="ghost" className="text-critical-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => { setPurgeErr(undefined); setPurge(t); }} data-testid="trash-purge">
                    완전 삭제
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </Card>
      <Modal
        open={!!purge}
        onClose={() => setPurge(null)}
        title="완전 삭제"
        testId="purge-dialog"
        footer={
          <>
            <Button onClick={() => setPurge(null)}>{purgeErr ? "닫기" : "취소"}</Button>
            {!purgeErr && (
              <Button
                variant="danger"
                data-testid="purge-confirm"
                onClick={async () => {
                  try {
                    await api.trash.purge(purge!.id);
                    refresh();
                    setPurge(null);
                    toast("완전 삭제했습니다");
                  } catch (x) {
                    setPurgeErr(x instanceof ApiError ? x.message : "삭제하지 못했습니다");
                  }
                }}
              >
                완전 삭제
              </Button>
            )}
          </>
        }
      >
        <p className="text-sm">
          <b>{purge?.name}</b>을(를) 완전히 삭제합니다. 되돌릴 수 없습니다.
        </p>
        {purgeErr && (
          <div className="mt-3" data-testid="purge-error">
            <Notice tone="error">{purgeErr}</Notice>
          </div>
        )}
      </Modal>
    </div>
  );
}
