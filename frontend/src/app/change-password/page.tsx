"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";

function Form() {
  const sp = useSearchParams();
  const n = sp.get("next");
  const next = n && n.startsWith("/") && !n.startsWith("//") ? n : "/";
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!cur) errs.currentPassword = "현재 비밀번호를 입력해 주세요";
    if (!pw) errs.newPassword = "새 비밀번호를 입력해 주세요";
    if (pw && pw !== pw2) errs.confirm = "새 비밀번호가 서로 다릅니다";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await api.auth.changePassword(cur, pw);
      window.location.assign(next);
    } catch (err) {
      setErrors(err instanceof ApiError ? { newPassword: err.message, ...err.fieldErrors() } : { newPassword: "변경하지 못했습니다" });
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Notice tone="warn">처음 로그인했거나 비밀번호가 초기화되었습니다. 계속하려면 비밀번호를 바꿔 주세요.</Notice>
      <Field label="현재(임시) 비밀번호" htmlFor="currentPassword" error={errors.currentPassword}>
        <Input id="currentPassword" type="password" value={cur} onChange={(e) => setCur(e.target.value)} invalid={!!errors.currentPassword} />
      </Field>
      <Field label="새 비밀번호" htmlFor="newPassword" error={errors.newPassword} hint="8자 이상, 영문·숫자·특수문자 포함">
        <Input id="newPassword" type="password" value={pw} onChange={(e) => setPw(e.target.value)} invalid={!!errors.newPassword} />
      </Field>
      <Field label="새 비밀번호 확인" htmlFor="confirm" error={errors.confirm}>
        <Input id="confirm" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} invalid={!!errors.confirm} />
      </Field>
      <Button type="submit" variant="primary" loading={busy}>
        비밀번호 변경
      </Button>
    </form>
  );
}
export default function ChangePasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-sm">
        <h1 className="mb-4 text-lg font-bold">비밀번호 변경</h1>
        <Suspense fallback={null}>
          <Form />
        </Suspense>
      </div>
    </main>
  );
}
