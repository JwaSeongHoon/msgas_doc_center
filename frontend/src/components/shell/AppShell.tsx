"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  ClipboardCheck,
  FileSearch,
  FolderOpen,
  Globe2,
  Home,
  LogOut,
  Menu,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  Users,
  X,
  BarChart3,
  Archive,
  ScrollText,
} from "lucide-react";
import { Button, Modal, Spinner, cx } from "@/components/ui";
import { api } from "@/lib/api/endpoints";
import { AUTH_EVENT, ApiError, type AuthEventDetail } from "@/lib/api/client";
import { ROLE_LABEL } from "@/lib/api/types";
import { useMeQuery } from "@/lib/session";
import { UploadProvider } from "@/features/upload/UploadProvider";
import { UploadPanel } from "@/features/upload/UploadPanel";
import { NotificationBell } from "./NotificationBell";
import { DevPanel } from "./DevPanel";

const IDLE_CHECK_MS = 15_000;

export function AppShell({ children }: { children: React.ReactNode }) {
  const me = useMeQuery();
  const pathname = usePathname();
  const [expired, setExpired] = useState(false);

  const goLogin = useCallback((reason?: string) => {
    const next = window.location.pathname + window.location.search;
    window.location.replace(`/login?next=${encodeURIComponent(next)}${reason ? `&reason=${reason}` : ""}`);
  }, []);

  // 전역 인증 이벤트: 세션 만료는 안내 후 이동, 그 밖의 인증 오류는 바로 이동
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<AuthEventDetail>).detail;
      if (d.code === "SESSION_EXPIRED") setExpired(true);
      else if (d.code === "PASSWORD_CHANGE_REQUIRED") window.location.replace(`/change-password?next=${encodeURIComponent(window.location.pathname)}`);
      else goLogin();
    };
    window.addEventListener(AUTH_EVENT, h);
    return () => window.removeEventListener(AUTH_EVENT, h);
  }, [goLogin]);

  // 미사용 자동 로그아웃
  const lastActive = useRef(0);
  useEffect(() => {
    lastActive.current = Date.now();
    const bump = () => (lastActive.current = Date.now());
    const evs = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(async () => {
      const limit = (me.data?.sessionTimeoutMin ?? 30) * 60_000;
      if (me.data && Date.now() - lastActive.current > limit) {
        clearInterval(t);
        await api.auth.logout().catch(() => {});
        goLogin("idle");
      }
    }, IDLE_CHECK_MS);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(t);
    };
  }, [me.data, goLogin]);

  useEffect(() => {
    if (me.error instanceof ApiError) {
      if (me.error.code === "SESSION_EXPIRED" && me.data) setExpired(true);
      else if (me.error.status === 401) goLogin(me.error.code === "SESSION_EXPIRED" ? "expired" : undefined);
    }
  }, [me.error, me.data, goLogin]);
  useEffect(() => {
    if (me.data?.user.mustChangePassword) window.location.replace(`/change-password?next=${encodeURIComponent(pathname)}`);
  }, [me.data, pathname]);

  if (!me.data || me.data.user.mustChangePassword) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        {me.isError && !(me.error instanceof ApiError && me.error.status === 401) ? (
          <div className="text-center">
            <p className="mb-2 font-semibold">문서 센터에 연결하지 못했습니다</p>
            <Button onClick={() => me.refetch()}>다시 시도</Button>
          </div>
        ) : (
          <Spinner label="로그인 정보를 확인하는 중" />
        )}
      </div>
    );
  }

  return (
    <UploadProvider>
      <Frame>{children}</Frame>
      <UploadPanel />
      <Modal open={expired} onClose={() => goLogin("expired")} title="세션이 만료되었습니다" testId="session-expired">
        <p className="text-sm">보안을 위해 세션이 만료되었습니다. 작성 중이던 내용은 저장되지 않았을 수 있습니다. 다시 로그인한 뒤 이 화면으로 돌아옵니다.</p>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" onClick={() => goLogin("expired")}>
            로그인 화면으로
          </Button>
        </div>
      </Modal>
    </UploadProvider>
  );
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match?: (p: string) => boolean;
}

function Frame({ children }: { children: React.ReactNode }) {
  const me = useMeQuery().data!;
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [q, setQ] = useState("");
  const isAdmin = me.user.role === "ADMIN";
  const todo = useQuery({
    queryKey: ["approvals-count"],
    queryFn: async () => {
      const [e, g] = await Promise.all([api.exports.list("todo"), api.gradeRequests.list("todo")]);
      return e.length + g.length;
    },
    enabled: me.canApprove,
    refetchInterval: 10_000,
  });

  useEffect(() => setNavOpen(false), [pathname]);

  const main: NavItem[] = [
    { href: "/", label: "홈", icon: Home, match: (p) => p === "/" },
    { href: "/docs/my", label: "내 문서", icon: UserIcon, match: (p) => p.startsWith("/docs/my") },
    { href: "/docs/dept", label: "부서 문서", icon: Building2, match: (p) => p.startsWith("/docs/dept") },
    { href: "/docs/company", label: "전사 문서", icon: Globe2, match: (p) => p.startsWith("/docs/company") },
    { href: "/shared", label: "공유받은 문서", icon: Share2 },
    { href: "/approvals", label: "결재", icon: ClipboardCheck },
    { href: "/search", label: "검색", icon: FileSearch },
    { href: "/trash", label: "휴지통", icon: Trash2 },
  ];
  const admin: NavItem[] = [
    { href: "/admin/users", label: "사용자·조직", icon: Users },
    { href: "/admin/policy", label: "등급·권한 정책", icon: ShieldCheck },
    { href: "/admin/audit", label: "감사 로그", icon: ScrollText },
    { href: "/admin/assets", label: "자산 현황·정리", icon: BarChart3 },
    { href: "/admin/disposal", label: "보존·폐기", icon: Archive },
  ];
  const active = (n: NavItem) => (n.match ? n.match(pathname) : pathname === n.href || pathname.startsWith(n.href + "/"));

  async function logout() {
    await api.auth.logout().catch(() => {});
    qc.clear();
    // 로그아웃은 전체 새로 고침으로 이동: 메모리의 화면 데이터와 뒤로 가기 캐시를 확실히 비웁니다 (FE-01)
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login?reason=logout");
  }

  const navLink = (n: NavItem) => (
    <li key={n.href}>
      <Link
        href={n.href}
        aria-current={active(n) ? "page" : undefined}
        className={cx(
          "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium",
          active(n) ? "bg-primary-600 text-white" : "text-ink hover:bg-primary-50",
        )}
      >
        <n.icon className="h-4 w-4 shrink-0" />
        <span className="flex-1">{n.label}</span>
        {n.href === "/approvals" && !!todo.data && (
          <span className={cx("rounded-full px-1.5 text-xs font-bold", active(n) ? "bg-white text-primary-600" : "bg-critical-500 text-white")} data-testid="approval-count">
            {todo.data}
          </span>
        )}
      </Link>
    </li>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-primary-700 bg-primary-600 px-2 text-white sm:gap-3 sm:px-4">
        <button type="button" className="rounded p-2 hover:bg-white/10 lg:hidden" aria-label="메뉴 열기" onClick={() => setNavOpen(true)}>
          <Menu className="h-5 w-5" />
        </button>
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="홈">
          <span className="rounded bg-white px-1.5 py-1">
            <Image src="/brand/msgas-ci.png" alt="MS GAS" width={72} height={24} className="h-5 w-auto" />
          </span>
          <span className="hidden text-[15px] font-bold sm:inline">문서 센터</span>
        </Link>
        <form
          role="search"
          className="mx-auto flex min-w-0 max-w-xl flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
        >
          <label htmlFor="global-search" className="sr-only">
            문서 검색
          </label>
          <div className="relative w-full">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-gray-400" aria-hidden />
            <input
              id="global-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="문서 이름이나 내용으로 검색"
              className="h-9 w-full rounded-md border-0 bg-white pr-3 pl-9 text-sm text-ink outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-secondary-500"
            />
          </div>
        </form>
        {me.mockMode && <DevPanel />}
        <NotificationBell />
        <div className="relative">
          <button
            type="button"
            className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-white/10"
            aria-haspopup="menu"
            aria-expanded={userOpen}
            onClick={() => setUserOpen((v) => !v)}
            data-testid="user-menu"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-xs font-bold">{me.user.name.slice(0, 1)}</span>
            <span className="hidden text-left leading-tight md:block">
              <span className="block text-sm font-semibold" data-testid="me-name">
                {me.user.name}
              </span>
              <span className="block text-[11px] text-white/80" data-testid="me-role">
                {me.user.deptName} · {ROLE_LABEL[me.user.role]}
              </span>
            </span>
          </button>
          {userOpen && (
            <div role="menu" className="absolute right-0 mt-1 w-52 rounded-lg border border-line bg-white py-1 text-sm text-ink shadow-lg" onMouseLeave={() => setUserOpen(false)}>
              <p className="px-3 py-2 text-xs text-muted md:hidden">
                {me.user.name} · {me.user.deptName} · {ROLE_LABEL[me.user.role]}
              </p>
              <Link role="menuitem" href="/settings" className="flex items-center gap-2 px-3 py-2 hover:bg-primary-50" onClick={() => setUserOpen(false)}>
                <Settings className="h-4 w-4" />
                설정
              </Link>
              <button role="menuitem" type="button" className="flex w-full items-center gap-2 px-3 py-2 hover:bg-primary-50" onClick={logout} data-testid="logout">
                <LogOut className="h-4 w-4" />
                로그아웃
              </button>
            </div>
          )}
        </div>
      </header>
      <div className="flex flex-1">
        {navOpen && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}
        <nav
          aria-label="주 메뉴"
          className={cx(
            "fixed inset-y-0 left-0 z-50 w-64 shrink-0 overflow-y-auto border-r border-line bg-white p-3 transition-transform lg:sticky lg:top-14 lg:z-0 lg:h-[calc(100vh-3.5rem)] lg:w-56 lg:translate-x-0",
            navOpen ? "translate-x-0" : "-translate-x-full",
          )}
          data-testid="side-nav"
        >
          <div className="mb-2 flex items-center justify-between lg:hidden">
            <span className="font-bold">메뉴</span>
            <button type="button" aria-label="메뉴 닫기" onClick={() => setNavOpen(false)} className="rounded p-1 hover:bg-gray-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <ul className="flex flex-col gap-0.5">{main.map(navLink)}</ul>
          {isAdmin && (
            <>
              <p className="mt-5 mb-1 flex items-center gap-1 px-3 text-xs font-semibold text-muted">
                <FolderOpen className="h-3.5 w-3.5" />
                관리
              </p>
              <ul className="flex flex-col gap-0.5" data-testid="admin-nav">
                {admin.map(navLink)}
              </ul>
            </>
          )}
        </nav>
        <main className="min-w-0 flex-1 p-3 sm:p-5" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}
