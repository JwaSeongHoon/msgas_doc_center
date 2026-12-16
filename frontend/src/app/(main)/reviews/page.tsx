"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Archive, Trash2 } from "lucide-react";
import { Badge, Button, Card, EmptyState, PageHeader, QueryState } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { RotReason } from "@/lib/api/types";
import { timeAgo } from "@/lib/format";

const LABEL: Record<RotReason, string> = { STALE: "오래된 문서", DUPLICATE: "중복 문서", EXPIRED: "보존 기한 경과" };

export default function ReviewsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["reviews"], queryFn: api.reviews.mine });
  const respond = (id: string, d: "KEEP" | "DELETE") => async () => {
    try {
      await api.reviews.respond(id, d);
      qc.invalidateQueries({ queryKey: ["reviews"] });
      toast(d === "KEEP" ? "유지하기로 했습니다" : "휴지통으로 옮겼습니다");
    } catch (x) {
      toast(x instanceof ApiError ? x.message : "처리하지 못했습니다", "error");
    }
  };
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="정리 대상 검토" description="관리자가 정리 대상으로 보낸 내 문서입니다. 계속 쓸 문서는 '유지', 필요 없으면 '삭제'를 고르세요." />
      <Card>
        <QueryState q={q} empty={<EmptyState title="검토할 문서가 없습니다" />}>
          {(list) => (
            <ul className="divide-y divide-line" data-testid="review-list">
              {list.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm" data-testid="review-row" data-doc-id={r.docId}>
                  <div className="min-w-0 flex-1">
                    <Link href={`/documents/${r.docId}`} className="font-semibold hover:underline">
                      {r.docName}
                    </Link>
                    <p className="text-xs text-muted">
                      {r.path} · 요청 {timeAgo(r.createdAt)}
                    </p>
                  </div>
                  <Badge tone="amber">{LABEL[r.reason]}</Badge>
                  <Button size="sm" icon={<Archive className="h-4 w-4" />} onClick={respond(r.id, "KEEP")} data-testid="review-keep">
                    유지
                  </Button>
                  <Button size="sm" variant="ghost" className="text-critical-700" icon={<Trash2 className="h-4 w-4" />} onClick={respond(r.id, "DELETE")}>
                    삭제
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </Card>
    </div>
  );
}
