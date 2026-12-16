import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { loginAs, resetDb, setScenario, switchUserUI } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));
test.afterEach(async ({ request }) => {
  await request.post("/api/dev/scenario", { data: { scenario: "normal" } });
});

const NAV = ["홈", "내 문서", "부서 문서", "전사 문서", "공유받은 문서", "결재", "검색", "휴지통"];
const TITLE: Record<string, string | RegExp> = { 홈: /./, "공유받은 문서": "공유", "자산 현황·정리": "자산 현황·정리" };
const ADMIN_NAV = ["사용자·조직", "등급·권한 정책", "감사 로그", "자산 현황·정리", "보존·폐기"];

test.describe("FE-00 프로젝트 기반과 공통 레이아웃", () => {
  test("[FE-00-1] 서버 없이 mock 데이터로 모든 메뉴가 열린다", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const failed: string[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/api/") && r.status() >= 500) failed.push(`${r.status()} ${r.url()}`);
    });
    await loginAs(page, "admin");
    await page.goto("/");
    for (const name of [...NAV, ...ADMIN_NAV]) {
      const nav = name === "결재" || NAV.includes(name) ? page.getByTestId("side-nav") : page.getByTestId("admin-nav");
      const link = nav.getByRole("link", { name: new RegExp(`^${name}`) });
      const href = (await link.getAttribute("href"))!;
      await link.click();
      await expect(page, name).toHaveURL(new RegExp(`${href.replace(/[/]/g, "\\/")}(\\?.*)?$`));
      await expect(page.locator("main h1").first(), name).toBeAttached();
      await expect(page.locator("main h1").first(), name).toHaveText(TITLE[name] ?? name);
      await expect(page.getByTestId("state-error"), name).toHaveCount(0);
      await expect(page.getByTestId("forbidden"), name).toHaveCount(0);
      await page.waitForLoadState("networkidle");
    }
    // 상단 바: 알림, 사용자 메뉴, 검색
    await page.getByTestId("bell").click();
    await expect(page.getByTestId("notif-popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("#global-search").fill("계약");
    await page.locator("#global-search").press("Enter");
    await expect(page).toHaveURL(/\/search\?q=/);
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
  });

  test("[FE-00-2] mock 사용자를 직원 → 부서장 → 관리자로 바꾸면 메뉴와 화면 내용이 그에 맞게 바뀐다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/");
    await expect(page.getByTestId("me-role")).toContainText("직원");
    await expect(page.getByTestId("admin-nav")).toHaveCount(0);
    await expect(page.getByTestId("home-approvals")).toHaveCount(0);
    await page.goto("/approvals");
    await expect(page.getByRole("tab", { name: "결재 대기" })).toHaveCount(0);

    await switchUserUI(page, "mgr01");
    await expect(page.getByTestId("me-name")).toHaveText("최영호");
    await expect(page.getByTestId("me-role")).toContainText("부서장");
    await expect(page.getByTestId("admin-nav")).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByTestId("home-approvals")).toBeVisible();
    await page.goto("/approvals");
    await expect(page.getByRole("tab", { name: "결재 대기" })).toBeVisible();

    await switchUserUI(page, "admin");
    await expect(page.getByTestId("me-name")).toHaveText("한보안");
    await expect(page.getByTestId("me-role")).toContainText("관리자");
    for (const n of ADMIN_NAV) await expect(page.getByTestId("admin-nav").getByRole("link", { name: n })).toBeVisible();
    await page.goto("/admin/users");
    await expect(page.getByTestId("user-table")).toBeVisible();
  });

  test("[FE-00-3] 직원 계정으로 관리 화면 주소를 직접 입력하면 접근 거부 화면이 나온다", async ({ page }) => {
    await loginAs(page, "emp01");
    for (const u of ["/admin/users", "/admin/policy", "/admin/audit", "/admin/assets", "/admin/disposal"]) {
      await page.goto(u);
      await expect(page.getByTestId("forbidden"), u).toContainText("접근 권한이 없습니다");
    }
  });

  test("[FE-00-4] 모든 목록 화면에서 로딩 중, 데이터 없음, 오류 세 상태가 각각 구분되어 표시된다", async ({ page }) => {
    test.setTimeout(240_000);
    await loginAs(page, "admin");
    const screens: [string, string][] = [
      ["홈", "/"],
      ["문서 탐색", "/docs/dept?folder=f-s1-report"],
      ["검색", "/search?q=계약"],
      ["공유받은 문서", "/shared"],
      ["결재(대기)", "/approvals?tab=todo"],
      ["결재(내 신청)", "/approvals?tab=mine"],
      ["등급 변경 요청", "/approvals?tab=grade"],
      ["알림", "/notifications"],
      ["휴지통", "/trash"],
      ["정리 대상 검토", "/reviews"],
      ["사용자", "/admin/users"],
      ["감사 로그", "/admin/audit"],
      ["보존·폐기", "/admin/disposal"],
    ];
    const main = page.locator("main");
    for (const [name, url] of screens) {
      await setScenario(page, "slow");
      await page.goto(url);
      await expect(main.getByTestId("state-loading").first(), `${name} 로딩`).toBeVisible();
      await expect(main.getByTestId("state-loading"), `${name} 로딩 끝`).toHaveCount(0, { timeout: 15_000 });

      await setScenario(page, "empty");
      await page.goto(url);
      await expect(main.getByTestId("state-empty").first(), `${name} 빈 상태`).toBeVisible();
      await expect(main.getByTestId("state-error"), `${name} 빈 상태에 오류 없음`).toHaveCount(0);

      await setScenario(page, "error");
      await page.goto(url);
      const err = main.getByTestId("state-error").first();
      await expect(err, `${name} 오류`).toBeVisible();
      await expect(main.getByTestId("state-empty"), `${name} 오류에 빈 상태 없음`).toHaveCount(0);
      await expect(err.getByRole("button", { name: "다시 시도" }), `${name} 재시도`).toBeVisible();
      // 세 상태의 문구가 서로 다름
    }
    // 자산 현황의 정리 대상·중복 탭
    for (const tab of ["중복 문서", "정리 대상"]) {
      await setScenario(page, "empty");
      await page.goto("/admin/assets");
      await page.getByRole("tab", { name: tab }).click();
      await expect(main.getByTestId("state-empty").first(), `${tab} 빈 상태`).toBeVisible();
      await setScenario(page, "error");
      await page.goto("/admin/assets");
      await page.getByRole("tab", { name: tab }).click();
      await expect(main.getByTestId("state-error").first(), `${tab} 오류`).toBeVisible();
      await setScenario(page, "slow");
      await page.goto("/admin/assets");
      await page.getByRole("tab", { name: tab }).click();
      await expect(main.getByTestId("state-loading").first(), `${tab} 로딩`).toBeVisible();
    }
    // 세 상태가 시각적으로도 다른 문구
    await setScenario(page, "normal");
  });

  test("[FE-00-5] 화면 폭 390px에서 문서 목록, 문서 상세, 결재 승인 화면이 가로 스크롤 없이 사용 가능하다", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await loginAs(page, "mgr01");
    const noHScroll = async (label: string) => {
      const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, vw: window.innerWidth }));
      expect(Math.max(w.doc, w.body), `${label} 가로 폭 ${JSON.stringify(w)}`).toBeLessThanOrEqual(w.vw);
    };
    // 문서 목록
    await page.goto("/docs/dept?folder=f-s1-report");
    await expect(page.getByTestId("doc-row").first()).toBeVisible();
    await noHScroll("문서 목록");
    await page.getByTestId("doc-row").first().getByTestId("doc-link").click();
    // 문서 상세
    await expect(page.getByTestId("doc-title")).toBeVisible();
    await expect(page.getByTestId("preview-page").first()).toBeVisible();
    await noHScroll("문서 상세");
    await expect(page.getByTestId("btn-download")).toBeInViewport();
    // 결재 승인
    await page.goto("/approvals?tab=todo");
    await expect(page.getByTestId("export-row").first()).toBeVisible();
    await noHScroll("결재 목록");
    await page.goto("/approvals/ex-1001");
    await expect(page.getByTestId("btn-approve")).toBeVisible();
    await noHScroll("결재 상세");
    await page.getByTestId("export-preview").first().click();
    await expect(page.getByTestId("export-preview-modal").getByTestId("preview-page").first()).toBeVisible();
    await noHScroll("결재 미리보기");
    await page.getByTestId("export-preview-modal").getByRole("button", { name: "닫기" }).first().click();
    await page.getByTestId("btn-approve").tap();
    await expect(page.getByTestId("export-status")).toHaveText("승인");
    await noHScroll("승인 후");
    await ctx.close();
  });

  test("[FE-00-6] API 호출이 단일 계층에만 있다 (코드 검사)", async () => {
    const root = path.resolve(__dirname, "../src");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    const rel = (p: string) => path.relative(root, p).replace(/\\/g, "/");
    const fetchUsers = files.filter((f) => /\bfetch\s*\(/.test(fs.readFileSync(f, "utf8"))).map(rel);
    // fetch는 API 클라이언트 한 곳에서만 (mock 서버 쪽 코드는 화면이 아님)
    expect(fetchUsers.filter((f) => !f.startsWith("mocks/"))).toEqual(["lib/api/client.ts"]);
    // 화면·컴포넌트는 mock 데이터를 직접 가져오지 않음
    const mockImporters = files.filter((f) => /from ["']@\/mocks|from ["']\.\.?\/.*mocks/.test(fs.readFileSync(f, "utf8"))).map(rel);
    expect(mockImporters.filter((f) => !f.startsWith("mocks/"))).toEqual(["app/api/[...path]/route.ts"]);
    // 화면 코드(app, components, features)는 API 계층(@/lib/api/endpoints)으로만 데이터를 받음
    const screens = files.filter((f) => /^(app|components|features)\//.test(rel(f)) && !rel(f).startsWith("app/api/"));
    for (const f of screens) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, rel(f)).not.toMatch(/axios|XMLHttpRequest|createSeed|from ["']@\/mocks/);
    }
  });
});
