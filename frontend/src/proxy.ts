import { NextResponse, type NextRequest } from "next/server";

/** 로그인하지 않은 상태로 내부 주소에 들어오면 로그인 화면으로 보냅니다 (원래 주소는 next 로 전달) */
export function proxy(request: NextRequest) {
  const has = request.cookies.get("msdc_session")?.value;
  if (!has) {
    const url = request.nextUrl.clone();
    const next = request.nextUrl.pathname + request.nextUrl.search;
    url.pathname = "/login";
    url.search = next && next !== "/" ? `?next=${encodeURIComponent(next)}` : "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|login|brand|.*\\.(?:png|svg|ico|jpg)$).*)"],
};
