"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Building2, User as UserIcon } from "lucide-react";
import { Badge, Button, Card, EmptyState, GradeBadge, PageHeader, QueryState, Tabs } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { Share } from "@/lib/api/types";
import { formatDate, timeAgo } from "@/lib/format";

export default function SharedPage() {
  const [tab, setTab] = useState<"received" | "sent">("received");
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["shares", tab], queryFn: tab === "received" ? api.shares.received : api.shares.sent });
  const row = (s: Share) => (
    <li key={s.id} className="flex flex-wrap items-center gap-2 px-4 py-3" data-testid="share-row" data-item={s.itemName} data-expired={s.expired ? "true" : "false"}>
      <div className="min-w-0 flex-1">
        {s.docId ? (
          <Link href={`/documents/${s.docId}`} className="font-semibold hover:text-primary-600 hover:underline">
            {s.itemName}
          </Link>
        ) : (
          <span className="font-semibold">📁 {s.itemName}</span>
        )}
        <p className="text-xs text-muted">
          {tab === "received" ? (
            <>보낸 사람 {s.createdByName}{s.targetKind === "DEPT" && ` · 부서 공유(${s.targetName})`}</>
          ) : (
            <span className="inline-flex items-center gap-1">
              {s.targetKind === "USER" ? <UserIcon className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
              {s.targetName}
            </span>
          )}{" "}
          · {s.perm === "EDIT" ? "편집" : "열람"} · {timeAgo(s.createdAt)} · {s.expiresAt ? `${formatDate(s.expiresAt)}까지` : "만료 없음"}
        </p>
      </div>
      {s.itemGrade && <GradeBadge grade={s.itemGrade} />}
      {s.expired && <Badge tone="gray">만료됨</Badge>}
      {tab === "sent" && (
        <Button
          size="sm"
          variant="ghost"
          className="text-critical-700"
          data-testid="revoke"
          onClick={async () => {
            try {
              await api.shares.revoke(s.id);
              qc.invalidateQueries({ queryKey: ["shares"] });
              toast("공유를 회수했습니다");
            } catch (e) {
              toast(e instanceof ApiError ? e.message : "회수하지 못했습니다", "error");
            }
          }}
        >
          회수
        </Button>
      )}
    </li>
  );
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="공유" description="사내 사용자 간 공유만 다룹니다. 링크를 열어도 권한이 있어야 볼 수 있습니다." />
      <Card>
        <Tabs
          className="px-2"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "received", label: "공유받은 문서" },
            { value: "sent", label: "내가 공유한 문서" },
          ]}
        />
        <QueryState q={q} empty={<EmptyState title={tab === "received" ? "공유받은 문서가 없습니다" : "공유한 문서가 없습니다"} />}>
          {(list) => <ul className="divide-y divide-line">{list.map(row)}</ul>}
        </QueryState>
      </Card>
    </div>
  );
}
