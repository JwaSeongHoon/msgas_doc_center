/**
 * mock API 라우트. NEXT_PUBLIC_API_MODE=real 이면 next.config.ts 의 재작성 규칙이 /api/* 를
 * 실제 백엔드로 먼저 보내므로 이 파일은 쓰이지 않습니다.
 */
import { dispatch } from "@/mocks";

export const dynamic = "force-dynamic";

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if ((process.env.NEXT_PUBLIC_API_MODE ?? "mock") !== "mock") {
    return Response.json({ error: { code: "NOT_FOUND", message: "mock API가 꺼져 있습니다" } }, { status: 404 });
  }
  const { path } = await ctx.params;
  return dispatch(req, "/" + path.map(encodeURIComponent).join("/"));
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
