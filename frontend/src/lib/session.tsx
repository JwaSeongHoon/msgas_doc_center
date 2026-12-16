"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/endpoints";
import type { Me } from "@/lib/api/types";

export const ME_KEY = ["me"] as const;
export function useMeQuery() {
  return useQuery({ queryKey: ME_KEY, queryFn: api.auth.me, staleTime: 30_000, retry: false });
}
/** 앱 셸 안에서만 사용: 셸이 로그인 확인 후 자식을 그리므로 항상 값이 있습니다 */
export function useMe(): Me {
  const q = useMeQuery();
  return q.data as Me;
}
