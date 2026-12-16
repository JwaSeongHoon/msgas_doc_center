"use client";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Copy, FileUp, FolderUp, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Field, Modal, Notice, Select, cx } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { ConflictMode, Folder, Grade, UploadCheckResult } from "@/lib/api/types";
import { GRADES, GRADE_LABEL } from "@/lib/api/types";
import { formatBytes } from "@/lib/format";
import { hashFile } from "@/lib/hash";
import { useUploads } from "./UploadProvider";

export interface PickedFile {
  key: string;
  file: File;
  relativePath?: string;
}

let seq = 0;
const keyOf = () => `f${Date.now().toString(36)}${seq++}`;

/** 끌어다 놓은 항목에서 폴더 구조를 유지한 채 파일을 꺼냅니다 */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  const entries = Array.from(dt.items ?? [])
    .map((i) => (i.kind === "file" ? (i as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.() : null))
    .filter(Boolean) as FileSystemEntry[];
  if (!entries.length) return Array.from(dt.files).map((file) => ({ key: keyOf(), file }));
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ key: keyOf(), file, relativePath: path ? `${path}/${file.name}` : undefined });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const all: FileSystemEntry[] = [];
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        all.push(...batch);
      }
      for (const e of all) await walk(e, path ? `${path}/${entry.name}` : entry.name);
    }
  };
  for (const e of entries) await walk(e, "");
  return out;
}

export function UploadDialog({ open, onClose, folder, initial }: { open: boolean; onClose: () => void; folder: Folder; initial?: PickedFile[] }) {
  const toast = useToast();
  const { enqueue } = useUploads();
  const policyQ = useQuery({ queryKey: ["upload-policy"], queryFn: api.uploads.policy, enabled: open });
  const catsQ = useQuery({ queryKey: ["categories"], queryFn: api.categories, enabled: open });
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [grade, setGrade] = useState<Grade | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [step, setStep] = useState<"select" | "review">("select");
  const [checking, setChecking] = useState(false);
  const [checks, setChecks] = useState<Record<string, UploadCheckResult & { hash: string }>>({});
  const [choices, setChoices] = useState<Record<string, ConflictMode>>({});
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setFiles(initial ?? []);
      setGrade(folder.defaultGrade ?? "");
      setCategoryId(folder.defaultCategoryId ?? "");
      setStep("select");
      setChecks({});
      setChoices({});
    }
  }, [open, folder, initial]);

  const policy = policyQ.data;
  const rejectReason = (f: File) => {
    if (!policy) return undefined;
    const ext = f.name.includes(".") ? f.name.split(".").pop()!.toLowerCase() : "";
    if (!ext || !policy.allowedExtensions.includes(ext)) return `허용되지 않은 확장자입니다 (.${ext || "없음"})`;
    if (f.size > policy.maxFileSizeMB * 1024 * 1024) return `최대 크기 ${policy.maxFileSizeMB}MB를 넘습니다 (${formatBytes(f.size)})`;
    if (f.size === 0) return "빈 파일은 올릴 수 없습니다";
    return undefined;
  };
  const validFiles = files.filter((f) => !rejectReason(f.file));
  const canStart = !!grade && !!categoryId && validFiles.length > 0 && !checking;

  const addFiles = (list: PickedFile[]) => setFiles((cur) => [...cur, ...list]);

  async function start() {
    if (!canStart) return;
    setChecking(true);
    try {
      const hashed = await Promise.all(validFiles.map(async (f) => ({ ...f, hash: await hashFile(f.file) })));
      const res = await api.uploads.check(
        folder.id,
        hashed.map((h) => ({ key: h.key, name: h.file.name, size: h.file.size, hash: h.hash, relativePath: h.relativePath })),
      );
      const map: Record<string, UploadCheckResult & { hash: string }> = {};
      for (const r of res) map[r.key] = { ...r, hash: hashed.find((h) => h.key === r.key)!.hash };
      setChecks(map);
      const needsReview = res.some((r) => r.nameConflict || r.duplicates.length);
      if (needsReview) {
        setChoices(Object.fromEntries(res.filter((r) => r.nameConflict).map((r) => [r.key, r.nameConflict!.locked ? "RENAME" : "NEW_VERSION"])));
        setStep("review");
      } else go(map, {});
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "업로드를 준비하지 못했습니다", "error");
    } finally {
      setChecking(false);
    }
  }

  function go(map: Record<string, UploadCheckResult & { hash: string }>, ch: Record<string, ConflictMode>) {
    const list = validFiles
      .filter((f) => !map[f.key]?.rejected)
      .filter((f) => ch[f.key] !== "SKIP")
      .map((f) => ({
        key: f.key,
        file: f.file,
        name: f.file.name,
        relativePath: f.relativePath,
        size: f.file.size,
        hash: map[f.key]?.hash ?? "",
        folderId: folder.id,
        grade: grade as Grade,
        categoryId,
        conflict: ch[f.key],
      }));
    if (list.length) enqueue(list);
    toast(`${list.length}개 파일 업로드를 시작합니다`, "info");
    onClose();
  }

  const conflicts = Object.values(checks).filter((c) => c.nameConflict);
  const dups = Object.values(checks).filter((c) => c.duplicates.length);
  const nameOf = (key: string) => files.find((f) => f.key === key)?.relativePath ?? files.find((f) => f.key === key)?.file.name;
  const activeCats = useMemo(() => (catsQ.data ?? []).filter((c) => c.active), [catsQ.data]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={step === "select" ? `업로드: ${folder.name}` : "확인이 필요한 파일"}
      width="max-w-2xl"
      testId="upload-dialog"
      footer={
        step === "select" ? (
          <>
            <Button onClick={onClose}>취소</Button>
            <Button variant="primary" disabled={!canStart} loading={checking} onClick={start} data-testid="upload-start">
              업로드 시작 ({validFiles.length})
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep("select")}>이전</Button>
            <Button variant="primary" onClick={() => go(checks, choices)} data-testid="upload-continue">
              계속 올리기
            </Button>
          </>
        )
      }
    >
      {step === "select" ? (
        <div className="flex flex-col gap-4">
          <div
            data-testid="dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(await filesFromDataTransfer(e.dataTransfer));
            }}
            className={cx("flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center", dragOver ? "border-secondary-500 bg-secondary-50" : "border-line")}
          >
            <FileUp className="h-8 w-8 text-primary-600" aria-hidden />
            <p className="text-sm">파일이나 폴더를 여기에 끌어다 놓으세요</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => fileInput.current?.click()} icon={<FileUp className="h-4 w-4" />}>
                파일 선택
              </Button>
              <Button size="sm" onClick={() => dirInput.current?.click()} icon={<FolderUp className="h-4 w-4" />}>
                폴더 선택
              </Button>
            </div>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              data-testid="file-input"
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []).map((file) => ({ key: keyOf(), file })));
                e.target.value = "";
              }}
            />
            <input
              ref={dirInput}
              type="file"
              multiple
              hidden
              data-testid="dir-input"
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []).map((file) => ({ key: keyOf(), file, relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || undefined })));
                e.target.value = "";
              }}
            />
            {policy && <p className="text-xs text-muted">최대 {formatBytes(policy.maxFileSizeMB * 1024 * 1024)} · 허용 형식: {policy.allowedExtensions.join(", ")}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="등급" htmlFor="up-grade" required hint={folder.defaultGrade ? "폴더 기본 등급이 미리 선택되었습니다" : undefined}>
              <Select id="up-grade" value={grade} onChange={(e) => setGrade(e.target.value as Grade)} invalid={!grade}>
                <option value="">등급을 선택하세요</option>
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    {GRADE_LABEL[g]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="업무 분류" htmlFor="up-cat" required>
              <Select id="up-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} invalid={!categoryId}>
                <option value="">분류를 선택하세요</option>
                {activeCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {(!grade || !categoryId) && files.length > 0 && <Notice tone="warn">등급과 분류를 지정해야 올릴 수 있습니다.</Notice>}

          {files.length > 0 && (
            <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-md border border-line" data-testid="picked-list">
              {files.map((f) => {
                const rej = rejectReason(f.file);
                return (
                  <li key={f.key} className="flex items-center gap-2 px-3 py-2 text-sm" data-testid="picked-item" data-rejected={rej ? "true" : "false"}>
                    <div className="min-w-0 flex-1">
                      <p className={cx("truncate", rej && "text-muted line-through")}>{f.relativePath ?? f.file.name}</p>
                      {rej && (
                        <p className="flex items-center gap-1 text-xs text-critical-700" data-testid="reject-reason">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {rej}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-xs text-muted">{formatBytes(f.file.size)}</span>
                    <button type="button" aria-label={`${f.file.name} 빼기`} onClick={() => setFiles((x) => x.filter((y) => y.key !== f.key))} className="rounded p-1 text-muted hover:bg-gray-100">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {conflicts.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">같은 이름의 문서가 이미 있습니다 ({conflicts.length}건)</p>
              {conflicts.map((c) => (
                <fieldset key={c.key} className="rounded-md border border-line p-3" data-testid="conflict-item">
                  <legend className="px-1 text-sm font-medium">{nameOf(c.key)} (현재 v{c.nameConflict!.version})</legend>
                  <div className="flex flex-wrap gap-4 text-sm">
                    {(
                      [
                        ["NEW_VERSION", "새 버전으로 올리기"],
                        ["RENAME", "다른 이름으로 올리기"],
                        ["SKIP", "건너뛰기"],
                      ] as [ConflictMode, string][]
                    ).map(([v, label]) => (
                      <label key={v} className={cx("inline-flex items-center gap-1.5", v === "NEW_VERSION" && c.nameConflict!.locked && "text-gray-400")}>
                        <input
                          type="radio"
                          name={`conf-${c.key}`}
                          value={v}
                          disabled={v === "NEW_VERSION" && c.nameConflict!.locked}
                          checked={choices[c.key] === v}
                          onChange={() => setChoices((x) => ({ ...x, [c.key]: v }))}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  {c.nameConflict!.locked && <p className="mt-1 text-xs text-accent-700">다른 사람이 편집 중이라 새 버전으로 올릴 수 없습니다.</p>}
                </fieldset>
              ))}
            </div>
          )}
          {dups.length > 0 && (
            <div className="flex flex-col gap-2" data-testid="duplicate-warning">
              <p className="flex items-center gap-1 text-sm font-semibold text-accent-700">
                <Copy className="h-4 w-4" />
                내용이 같은 문서가 이미 있습니다
              </p>
              {dups.map((d) => (
                <div key={d.key} className="rounded-md bg-accent-50 p-2 text-xs">
                  <p className="font-medium">{nameOf(d.key)}</p>
                  {d.duplicates.map((x) => (
                    <p key={x.docId} className="text-muted">
                      → {x.path} / {x.name}
                    </p>
                  ))}
                </div>
              ))}
              <p className="text-xs text-muted">중복이어도 올릴 수 있지만, 기존 문서를 쓰는 것을 권장합니다.</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
