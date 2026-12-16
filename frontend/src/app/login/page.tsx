"use client";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/login") ? n : "/";
}

function LoginForm() {
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const reason = sp.get("reason");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isMock = (process.env.NEXT_PUBLIC_API_MODE ?? "mock") === "mock";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!loginId.trim() || !password) {
      setError("아이디와 비밀번호를 입력해 주세요");
      return;
    }
    setBusy(true);
    try {
      const r = await api.auth.login(loginId.trim(), password);
      window.location.assign(r.mustChangePassword ? `/change-password?next=${encodeURIComponent(next)}` : next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "로그인하지 못했습니다");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {reason === "expired" && <Notice tone="warn">세션이 만료되어 로그아웃되었습니다. 다시 로그인해 주세요.</Notice>}
      {reason === "idle" && <Notice tone="warn">오랫동안 사용하지 않아 자동으로 로그아웃되었습니다.</Notice>}
      {reason === "logout" && <Notice>로그아웃되었습니다.</Notice>}
      <Field label="사번 또는 아이디" htmlFor="loginId">
        <Input id="loginId" name="loginId" autoComplete="username" value={loginId} onChange={(e) => setLoginId(e.target.value)} autoFocus />
      </Field>
      <Field label="비밀번호" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error && (
        <p role="alert" className="rounded-md bg-critical-50 px-3 py-2 text-sm text-critical-700" data-testid="login-error">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" loading={busy} className="h-11">
        로그인
      </Button>
      {isMock && (
        <div className="rounded-md border border-dashed border-line bg-canvas p-3 text-xs text-muted">
          <p className="mb-1 font-semibold text-ink">시연용 mock 계정 (비밀번호 Msgas!2026)</p>
          <p>직원: emp01(김민준), emp02(이서연·반출 자격) · 부서장: mgr01(최영호) · 관리자: admin(한보안)</p>
          <p>최초 로그인: newbie</p>
        </div>
      )}
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-50 to-canvas p-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex flex-col items-center gap-2">
          <Image src="/brand/msgas-ci.png" alt="MS GAS" width={150} height={50} priority />
          <h1 className="text-lg font-bold">문서 센터</h1>
          <p className="text-xs text-muted">안전 · 신뢰 · 기술혁신</p>
        </div>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
