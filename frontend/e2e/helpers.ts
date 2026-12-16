import { expect, type Browser, type Page, type APIRequestContext } from "@playwright/test";

export const PW = "Msgas!2026";

export async function resetDb(request: APIRequestContext) {
  const r = await request.post("/api/dev/reset");
  expect(r.ok()).toBeTruthy();
  await request.post("/api/dev/scenario", { data: { scenario: "normal" } });
}

/** API로 로그인해 세션 쿠키를 페이지 컨텍스트에 넣습니다 (화면 로그인 흐름은 FE-01에서 별도 확인) */
export async function loginAs(page: Page, loginId: string) {
  const r = await page.request.post("/api/auth/login", { data: { loginId, password: PW } });
  expect(r.ok(), `login ${loginId}`).toBeTruthy();
}

/** 화면의 mock 사용자 전환 기능으로 전환 */
export async function switchUserUI(page: Page, loginId: string) {
  await page.getByTestId("dev-open").click();
  await page.getByTestId(`switch-${loginId}`).click();
  await page.waitForLoadState("load");
  await expect(page.getByTestId("me-name")).toBeVisible();
}

export async function newUserPage(browser: Browser, loginId: string) {
  const ctx = await browser.newContext({ baseURL: process.env.E2E_BASE ?? "http://localhost:3100", viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  await loginAs(page, loginId);
  return page;
}

export async function setScenario(page: Page, scenario: "normal" | "empty" | "error" | "slow") {
  await page.request.post("/api/dev/scenario", { data: { scenario } });
}

export async function api<T = unknown>(page: Page, method: string, path: string, data?: unknown): Promise<{ status: number; body: T }> {
  const r = await page.request.fetch(`/api${path}`, { method, data });
  let body: unknown = null;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  return { status: r.status(), body: body as T };
}
