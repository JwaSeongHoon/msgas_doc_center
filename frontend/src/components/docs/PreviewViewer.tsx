"use client";
import { FileQuestion, Download } from "lucide-react";
import { Button, Spinner } from "@/components/ui";
import type { PreviewResponse } from "@/lib/api/types";

export function PreviewViewer({
  q,
  name,
  onDownload,
}: {
  q: { isPending: boolean; isError: boolean; data?: PreviewResponse; error: unknown };
  name: string;
  onDownload?: () => void;
}) {
  if (q.isPending) return <Spinner label="미리보기를 준비하는 중" />;
  if (q.isError || !q.data) return <p className="p-6 text-center text-sm text-critical-700">미리보기를 불러오지 못했습니다</p>;
  const d = q.data;
  if (d.status === "PROCESSING") return <Spinner label="미리보기 변환 중" />;
  if (d.status === "UNSUPPORTED")
    return (
      <div className="flex flex-col items-center gap-3 p-10 text-center" data-testid="preview-unsupported">
        <FileQuestion className="h-12 w-12 text-gray-300" />
        <p className="font-semibold">미리보기를 지원하지 않는 형식입니다</p>
        <p className="text-sm text-muted">{d.message}</p>
        {onDownload && (
          <Button variant="primary" icon={<Download className="h-4 w-4" />} onClick={onDownload} data-testid="preview-download">
            내려받아 보기
          </Button>
        )}
      </div>
    );
  return (
    <div className="flex flex-col items-center gap-4 bg-gray-100 p-2 sm:p-4" data-testid="preview" data-page-count={d.pageCount}>
      {d.pageUrls.map((u, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={u}
          src={u}
          alt={`${name} ${i + 1}쪽 미리보기`}
          className="w-full max-w-3xl border border-line bg-white shadow-sm select-none"
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          data-testid="preview-page"
        />
      ))}
    </div>
  );
}
