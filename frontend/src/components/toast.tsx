"use client";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import React, { createContext, useCallback, useContext, useState } from "react";
import { cx } from "./ui";

type Tone = "success" | "error" | "info";
interface T {
  id: number;
  tone: Tone;
  message: string;
}
const Ctx = createContext<(message: string, tone?: Tone) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const push = useCallback((message: string, tone: Tone = "success") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, message }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed top-16 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            data-testid="toast"
            className={cx(
              "pointer-events-auto flex items-start gap-2 rounded-lg border bg-white px-3 py-2.5 text-sm shadow-lg",
              t.tone === "error" ? "border-critical-100" : t.tone === "success" ? "border-success-600/30" : "border-line",
            )}
          >
            {t.tone === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-600" /> : t.tone === "error" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-critical-500" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />}
            <span className="flex-1">{t.message}</span>
            <button type="button" aria-label="닫기" onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} className="text-muted">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
