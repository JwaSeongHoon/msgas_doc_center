"use client";
/**
 * 공통 UI 컴포넌트 (라이브러리 미결정 상태라 자체 구현. 결정되면 이 파일 뒤편만 교체합니다)
 */
import clsx from "clsx";
import { AlertTriangle, Inbox, Loader2, Lock, RefreshCw, ShieldAlert, X } from "lucide-react";
import React, { forwardRef, useEffect, useId, useRef } from "react";
import type { Grade } from "@/lib/api/types";
import { GRADE_LABEL } from "@/lib/api/types";

export const cx = clsx;

// ---------- 버튼 ----------
type BtnVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-primary-600 text-white hover:bg-primary-700 disabled:bg-gray-300 disabled:text-gray-500",
  secondary: "bg-secondary-500 text-white hover:bg-secondary-600 disabled:bg-gray-300 disabled:text-gray-500",
  outline: "border border-line bg-white text-ink hover:bg-primary-50 disabled:text-gray-400 disabled:bg-gray-50",
  ghost: "text-ink hover:bg-primary-50 disabled:text-gray-400",
  danger: "bg-critical-500 text-white hover:bg-critical-700 disabled:bg-gray-300 disabled:text-gray-500",
};
export const Button = forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md"; loading?: boolean; icon?: React.ReactNode }
>(function Button({ variant = "outline", size = "md", loading, icon, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed",
        size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-10 px-4 text-sm",
        BTN[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

// ---------- 입력 ----------
export function Field({
  label,
  error,
  hint,
  required,
  children,
  htmlFor,
  className,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">
        {label}
        {required && <span className="ml-0.5 text-critical-500" aria-hidden>*</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && (
        <p className="text-xs text-critical-500" role="alert" data-testid={`error-${htmlFor ?? label}`}>
          {error}
        </p>
      )}
    </div>
  );
}
const inputCls = (invalid?: boolean) =>
  cx(
    "h-10 w-full rounded-md border bg-white px-3 text-sm outline-none transition placeholder:text-gray-400 focus:border-secondary-500 focus:ring-2 focus:ring-secondary-100 disabled:bg-gray-100",
    invalid ? "border-critical-500" : "border-line",
  );
export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input(
  { invalid, className, ...rest },
  ref,
) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx(inputCls(invalid), className)} {...rest} />;
});
export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select(
  { invalid, className, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} aria-invalid={invalid || undefined} className={cx(inputCls(invalid), "pr-8", className)} {...rest}>
      {children}
    </select>
  );
});
export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea(
  { invalid, className, ...rest },
  ref,
) {
  return <textarea ref={ref} aria-invalid={invalid || undefined} className={cx(inputCls(invalid), "h-auto min-h-20 py-2", className)} {...rest} />;
});
export function Checkbox({ label, className, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label?: React.ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={rest.id ?? id} className={cx("inline-flex cursor-pointer items-center gap-2 text-sm", className)}>
      <input id={rest.id ?? id} type="checkbox" className="h-4 w-4 accent-primary-600" {...rest} />
      {label}
    </label>
  );
}

// ---------- 등급 표시: 색 + 글자 + 모양 (색 구분 없이도 글자로 식별) ----------
const GRADE_STYLE: Record<Grade, string> = {
  PUBLIC: "bg-success-50 text-success-600 border-success-600/30",
  INTERNAL: "bg-secondary-50 text-primary-600 border-secondary-500/40",
  CONFIDENTIAL: "bg-accent-50 text-accent-700 border-accent-500/50",
  SECRET: "bg-critical-50 text-critical-700 border-critical-500/50",
};
const GRADE_MARK: Record<Grade, string> = { PUBLIC: "○", INTERNAL: "◐", CONFIDENTIAL: "◆", SECRET: "■" };
export function GradeBadge({ grade, className }: { grade: Grade; className?: string }) {
  return (
    <span
      data-grade={grade}
      className={cx("inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[12px] leading-4 font-semibold", GRADE_STYLE[grade], className)}
    >
      <span aria-hidden>{GRADE_MARK[grade]}</span>
      {GRADE_LABEL[grade]}
    </span>
  );
}

export function Badge({ children, tone = "gray", className }: { children: React.ReactNode; tone?: "gray" | "blue" | "amber" | "red" | "green"; className?: string }) {
  const tones = {
    gray: "bg-gray-100 text-gray-700",
    blue: "bg-primary-50 text-primary-600",
    amber: "bg-accent-50 text-accent-700",
    red: "bg-critical-50 text-critical-700",
    green: "bg-success-50 text-success-600",
  };
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", tones[tone], className)}>{children}</span>;
}

export function LockBadge({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 py-0.5 text-[12px] text-gray-700" title={`${name} 님이 편집 중`} data-testid="lock-badge">
      <Lock className="h-3 w-3" aria-hidden />
      {name} 편집 중
    </span>
  );
}

// ---------- 상태 표시 ----------
export function Spinner({ label = "불러오는 중" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-12 text-sm text-muted" data-testid="state-loading">
      <Loader2 className="h-5 w-5 animate-spin text-primary-600" aria-hidden />
      {label}…
    </div>
  );
}
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center" data-testid="state-empty">
      <Inbox className="h-10 w-10 text-gray-300" aria-hidden />
      <p className="font-semibold text-ink">{title}</p>
      {description && <p className="text-sm text-muted">{description}</p>}
      {action}
    </div>
  );
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다";
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center" data-testid="state-error">
      <AlertTriangle className="h-10 w-10 text-critical-500" aria-hidden />
      <p className="font-semibold text-ink">목록을 불러오지 못했습니다</p>
      <p className="text-sm text-muted">{msg}</p>
      {onRetry && (
        <Button size="sm" onClick={onRetry} icon={<RefreshCw className="h-4 w-4" />}>
          다시 시도
        </Button>
      )}
    </div>
  );
}
export function Forbidden({ title = "접근 권한이 없습니다", description = "이 화면은 관리자만 사용할 수 있습니다." }: { title?: string; description?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center" data-testid="forbidden">
      <ShieldAlert className="h-12 w-12 text-critical-500" aria-hidden />
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-sm text-muted">{description}</p>
    </div>
  );
}

/** react-query 결과를 로딩/오류/빈 상태로 나눠 그립니다 */
export function QueryState<T>({
  q,
  empty,
  isEmpty,
  children,
  loadingLabel,
}: {
  q: { isPending: boolean; isError: boolean; error: unknown; data: T | undefined; refetch: () => unknown };
  empty?: React.ReactNode;
  isEmpty?: (d: T) => boolean;
  children: (d: T) => React.ReactNode;
  loadingLabel?: string;
}) {
  if (q.isPending) return <Spinner label={loadingLabel} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data as T;
  const emptyNow = isEmpty ? isEmpty(d) : Array.isArray(d) && d.length === 0;
  if (emptyNow) return <>{empty ?? <EmptyState title="표시할 항목이 없습니다" />}</>;
  return <>{children(d)}</>;
}

// ---------- 모달 ----------
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = "max-w-lg",
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>("input,select,textarea,button:not([data-close])");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && el) {
        const f = el.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const a = f[0];
        const z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          z.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === z) {
          a.focus();
          e.preventDefault();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        className={cx("flex max-h-[92vh] w-full flex-col rounded-t-xl bg-white shadow-xl sm:rounded-xl", width)}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id={titleId} className="text-base font-bold">
            {title}
          </h2>
          <button data-close type="button" onClick={onClose} className="rounded p-1 text-muted hover:bg-gray-100" aria-label="닫기">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- 탭 ----------
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { value: T; label: React.ReactNode }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cx("flex gap-1 overflow-x-auto border-b border-line", className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
            value === t.value ? "border-primary-600 text-primary-600" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ title, action, children, className, testId }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cx("rounded-xl border border-line bg-white", className)} data-testid={testId}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          {typeof title === "string" ? <h2 className="text-[15px] font-bold">{title}</h2> : title}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-bold text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error"; children: React.ReactNode }) {
  const t = { info: "bg-primary-50 text-primary-700 border-primary-100", warn: "bg-accent-50 text-accent-700 border-accent-100", error: "bg-critical-50 text-critical-700 border-critical-100" };
  return (
    <div role={tone === "error" ? "alert" : "note"} className={cx("rounded-md border px-3 py-2 text-sm", t[tone])}>
      {children}
    </div>
  );
}
