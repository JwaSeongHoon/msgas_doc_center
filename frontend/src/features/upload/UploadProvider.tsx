"use client";
/**
 * 업로드 관리자: 앱 셸에 붙어 있어 다른 화면으로 이동해도 업로드가 계속되고 진행 상태가 유지됩니다.
 * 나누어 올리기(조각), 일시 중지·재개(서버의 받은 조각 수부터 이어서), 실패 재시도.
 */
import { useQueryClient } from "@tanstack/react-query";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { ConflictMode, Grade } from "@/lib/api/types";

export type UploadStatus = "queued" | "uploading" | "paused" | "done" | "error";
export interface UploadItem {
  key: string;
  file: File;
  name: string;
  relativePath?: string;
  size: number;
  hash: string;
  folderId: string;
  grade: Grade;
  categoryId: string;
  conflict?: ConflictMode;
  targetDocId?: string;
  memo?: string;
  status: UploadStatus;
  progress: number;
  error?: string;
  uploadId?: string;
  docId?: string;
  newVersion?: boolean;
  version?: number;
  duplicates?: { docId: string; name: string; path: string }[];
}
export type NewUpload = Omit<UploadItem, "status" | "progress">;

interface Ctx {
  items: UploadItem[];
  enqueue: (items: NewUpload[]) => void;
  pause: (key: string) => void;
  resume: (key: string) => void;
  retry: (key: string) => void;
  remove: (key: string) => void;
  clearFinished: () => void;
  /** 특정 업로드가 끝나면 호출 */
  onComplete: (fn: (item: UploadItem) => void) => () => void;
}
const UploadCtx = createContext<Ctx | null>(null);
export function useUploads() {
  const c = useContext(UploadCtx);
  if (!c) throw new Error("UploadProvider 밖에서 사용");
  return c;
}

const CONCURRENCY = 3;

export function UploadProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const ref = useRef<UploadItem[]>([]);
  const running = useRef(new Map<string, AbortController>());
  const listeners = useRef(new Set<(i: UploadItem) => void>());

  const patch = useCallback((key: string, p: Partial<UploadItem>) => {
    ref.current = ref.current.map((i) => (i.key === key ? { ...i, ...p } : i));
    setItems(ref.current);
  }, []);

  const run = useCallback(
    async (key: string) => {
      const ac = new AbortController();
      running.current.set(key, ac);
      const get = () => ref.current.find((i) => i.key === key)!;
      try {
        patch(key, { status: "uploading", error: undefined });
        let it = get();
        let start = 0;
        let chunkSize = 256 * 1024;
        if (it.uploadId) {
          const s = await api.uploads.status(it.uploadId);
          start = s.receivedChunks;
          chunkSize = s.chunkSize;
        } else {
          const s = await api.uploads.init({
            folderId: it.folderId,
            name: it.name,
            size: it.size,
            hash: it.hash,
            relativePath: it.relativePath,
            grade: it.grade,
            categoryId: it.categoryId,
            conflict: it.conflict,
            targetDocId: it.targetDocId,
            memo: it.memo,
          });
          patch(key, { uploadId: s.uploadId });
          chunkSize = s.chunkSize;
        }
        it = get();
        const total = Math.max(1, Math.ceil(it.size / chunkSize));
        for (let n = start; n < total; n++) {
          if (get().status === "paused" || ac.signal.aborted) return;
          const blob = it.file.slice(n * chunkSize, Math.min(it.size, (n + 1) * chunkSize));
          await api.uploads.chunk(it.uploadId!, n, blob, ac.signal);
          patch(key, { progress: Math.round(((n + 1) / total) * 95) });
        }
        if (get().status === "paused") return;
        const r = await api.uploads.complete(get().uploadId!);
        patch(key, { status: "done", progress: 100, docId: r.document.id, newVersion: r.newVersion, version: r.document.version, duplicates: r.duplicates });
        qc.invalidateQueries({ queryKey: ["folder"] });
        qc.invalidateQueries({ queryKey: ["folder-tree"] });
        qc.invalidateQueries({ queryKey: ["doc", r.document.id] });
        qc.invalidateQueries({ queryKey: ["home"] });
        listeners.current.forEach((fn) => fn(get()));
      } catch (e) {
        if ((e as Error).name === "AbortError" || get()?.status === "paused") return;
        const msg = e instanceof ApiError ? e.message : "업로드에 실패했습니다";
        // 초기화 단계에서 실패하면 세션을 버리고 처음부터 다시 시도하도록 합니다
        patch(key, { status: "error", error: msg });
      } finally {
        running.current.delete(key);
        pump();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [patch, qc],
  );

  const pump = useCallback(() => {
    const active = ref.current.filter((i) => i.status === "uploading").length;
    const slots = CONCURRENCY - active;
    if (slots <= 0) return;
    const next = ref.current.filter((i) => i.status === "queued" && !running.current.has(i.key)).slice(0, slots);
    for (const n of next) {
      patch(n.key, { status: "uploading" });
      void run(n.key);
    }
  }, [patch, run]);

  const enqueue = useCallback(
    (news: NewUpload[]) => {
      ref.current = [...ref.current, ...news.map((n) => ({ ...n, status: "queued" as const, progress: 0 }))];
      setItems(ref.current);
      pump();
    },
    [pump],
  );
  const pause = useCallback(
    (key: string) => {
      patch(key, { status: "paused" });
      running.current.get(key)?.abort();
      setTimeout(pump, 0);
    },
    [patch, pump],
  );
  const resume = useCallback(
    (key: string) => {
      patch(key, { status: "queued" });
      pump();
    },
    [patch, pump],
  );
  const retry = resume;
  const remove = useCallback(
    (key: string) => {
      running.current.get(key)?.abort();
      ref.current = ref.current.filter((i) => i.key !== key);
      setItems(ref.current);
    },
    [],
  );
  const clearFinished = useCallback(() => {
    ref.current = ref.current.filter((i) => i.status !== "done");
    setItems(ref.current);
  }, []);
  const onComplete = useCallback((fn: (i: UploadItem) => void) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);

  // 업로드 중 창을 닫으려 하면 경고
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (ref.current.some((i) => i.status === "uploading" || i.status === "queued")) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  return <UploadCtx.Provider value={{ items, enqueue, pause, resume, retry, remove, clearFinished, onComplete }}>{children}</UploadCtx.Provider>;
}
