"use client";
import { Forbidden } from "@/components/ui";
import { useMe } from "@/lib/session";

/** 관리 화면 공통 가드: 화면 숨김은 사용성 목적이며 최종 판정은 API가 합니다(관리 API는 403) */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  if (me.user.role !== "ADMIN") return <Forbidden />;
  return <>{children}</>;
}
