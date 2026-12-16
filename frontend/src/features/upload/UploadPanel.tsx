"use client";
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Pause, Play, RotateCcw, X, AlertTriangle, Copy } from "lucide-react";
import { cx } from "@/components/ui";
import { formatBytes } from "@/lib/format";
import { useUploads } from "./UploadProvider";

export function UploadPanel() {
  const { items, pause, resume, retry, remove, clearFinished } = useUploads();
  const [open, setOpen] = useState(true);
  if (!items.length) return null;
  const done = items.filter((i) => i.status === "done").length;
  const failed = items.filter((i) => i.status === "error").length;
  const active = items.some((i) => i.status === "uploading" || i.status === "queued");
  return (
    <section
      aria-label="업로드 진행 상태"
      data-testid="upload-panel"
      className="fixed right-2 bottom-2 z-40 w-[min(96vw,400px)] overflow-hidden rounded-xl border border-line bg-white shadow-2xl sm:right-4 sm:bottom-4"
    >
      <header className="flex items-center gap-2 bg-primary-600 px-3 py-2 text-white">
        <p className="flex-1 text-sm font-semibold" data-testid="upload-summary">
          {active ? "업로드 중" : "업로드 완료"} {done}/{items.length}
          {failed > 0 && <span className="ml-2 rounded bg-critical-500 px-1.5 text-xs">실패 {failed}</span>}
        </p>
        {!active && (
          <button type="button" className="text-xs underline" onClick={clearFinished}>
            완료 항목 지우기
          </button>
        )}
        <button type="button" aria-label={open ? "접기" : "펼치기"} onClick={() => setOpen(!open)} className="rounded p-1 hover:bg-white/10">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </header>
      {open && (
        <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto">
          {items.map((it) => (
            <li key={it.key} className="px-3 py-2" data-testid="upload-item" data-status={it.status} data-name={it.name}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={it.relativePath ?? it.name}>
                    {it.relativePath ?? it.name}
                  </p>
                  <p className="text-xs text-muted">
                    {formatBytes(it.size)} ·{" "}
                    {it.status === "done"
                      ? it.newVersion
                        ? `새 버전 v${it.version} 등록`
                        : "완료"
                      : it.status === "error"
                        ? "실패"
                        : it.status === "paused"
                          ? "일시 중지"
                          : it.status === "queued"
                            ? "대기"
                            : `${it.progress}%`}
                  </p>
                </div>
                {it.status === "uploading" && (
                  <button type="button" aria-label={`${it.name} 일시 중지`} onClick={() => pause(it.key)} className="rounded p-1 text-muted hover:bg-gray-100">
                    <Pause className="h-4 w-4" />
                  </button>
                )}
                {it.status === "paused" && (
                  <button type="button" aria-label={`${it.name} 재개`} onClick={() => resume(it.key)} className="rounded p-1 text-primary-600 hover:bg-gray-100">
                    <Play className="h-4 w-4" />
                  </button>
                )}
                {it.status === "error" && (
                  <button type="button" onClick={() => retry(it.key)} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs font-medium text-primary-600 hover:bg-primary-50">
                    <RotateCcw className="h-3.5 w-3.5" />
                    재시도
                  </button>
                )}
                {it.status === "done" && (
                  <Link href={`/documents/${it.docId}`} className="text-success-600" aria-label={`${it.name} 열기`}>
                    <CheckCircle2 className="h-5 w-5" />
                  </Link>
                )}
                {it.status !== "uploading" && (
                  <button type="button" aria-label={`${it.name} 목록에서 지우기`} onClick={() => remove(it.key)} className="rounded p-1 text-muted hover:bg-gray-100">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={it.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${it.name} 진행률`}>
                <div
                  className={cx("h-full rounded-full transition-all", it.status === "error" ? "bg-critical-500" : it.status === "done" ? "bg-success-600" : "bg-secondary-500")}
                  style={{ width: `${it.status === "error" ? 100 : it.progress}%` }}
                />
              </div>
              {it.status === "error" && it.error && (
                <p className="mt-1 flex items-start gap-1 text-xs text-critical-700" data-testid="upload-error">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {it.error}
                </p>
              )}
              {it.status === "done" && !!it.duplicates?.length && (
                <p className="mt-1 flex items-start gap-1 text-xs text-accent-700" data-testid="upload-duplicate">
                  <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  같은 내용의 문서가 이미 {it.duplicates.length}건 있습니다: {it.duplicates.map((d) => d.path + " / " + d.name).join(", ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
