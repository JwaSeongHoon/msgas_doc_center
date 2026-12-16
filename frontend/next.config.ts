import type { NextConfig } from "next";

/**
 * API 연결 방식 전환
 * - NEXT_PUBLIC_API_MODE=mock (기본): /api/* 요청을 src/app/api/[...path]/route.ts 의 mock API가 처리합니다.
 * - NEXT_PUBLIC_API_MODE=real + API_ORIGIN=http://backend:8080 : /api/* 요청을 실제 백엔드로 넘깁니다.
 *   (beforeFiles 재작성이 파일 라우트보다 먼저 적용되므로 mock 라우트는 사용되지 않습니다)
 * 화면 코드는 바뀌지 않습니다. 설정만으로 전환됩니다.
 */
const apiMode = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const apiOrigin = process.env.API_ORIGIN;

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    if (apiMode === "real" && apiOrigin) {
      return {
        beforeFiles: [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }],
        afterFiles: [],
        fallback: [],
      };
    }
    return { beforeFiles: [], afterFiles: [], fallback: [] };
  },
  async headers() {
    return [
      {
        // 로그아웃 후 뒤로 가기로 이전 화면이 보이지 않도록 페이지 캐시를 막습니다.
        source: "/((?!_next/static|_next/image|favicon.ico).*)",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
