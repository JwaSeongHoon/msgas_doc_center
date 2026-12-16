import { expect, test } from "@playwright/test";
import { PW, loginAs, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

test.describe("FE-01 로그인과 세션", () => {
  test("[FE-01-1] 로그인하지 않은 상태에서 어떤 내부 주소로 들어가도 로그인 화면으로 이동한다", async ({ page }) => {
    for (const url of ["/", "/docs/dept?folder=f-s1-contract-2026", "/documents/doc-contract-hanbit", "/approvals", "/search?q=계약", "/admin/audit", "/trash", "/settings"]) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole("button", { name: "로그인" })).toBeVisible();
    }
  });

  test("[FE-01-2] 로그인 성공 후 원래 가려던 주소로 돌아간다", async ({ page }) => {
    await page.goto("/documents/doc-notice?tab=info");
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel("사번 또는 아이디").fill("emp01");
    await page.getByLabel("비밀번호").fill(PW);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/documents\/doc-notice\?tab=info$/);
    await expect(page.getByTestId("doc-title")).toHaveText("문서 보안 지침.pdf");
  });

  test("[FE-01-3] 잘못된 비밀번호를 입력하면 오류 메시지가 뜨고, 아이디 존재 여부는 드러나지 않는다", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("사번 또는 아이디").fill("emp01");
    await page.getByLabel("비밀번호").fill("wrong-password");
    await page.getByRole("button", { name: "로그인" }).click();
    const err = page.getByTestId("login-error");
    await expect(err).toBeVisible();
    const msgExisting = await err.textContent();
    await page.getByLabel("사번 또는 아이디").fill("no-such-user-xyz");
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(err).toBeVisible();
    const msgMissing = await err.textContent();
    expect(msgExisting).toBe(msgMissing); // 있는 아이디와 없는 아이디의 메시지가 같다
    expect(msgExisting).not.toMatch(/존재|없는 아이디|등록되지/);
    await expect(page).toHaveURL(/\/login/);
  });

  test("[FE-01-4] 세션 만료(mock으로 재현) 시 작성 중이던 화면에서 안내 후 로그인 화면으로 이동한다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-sales-memo");
    await expect(page.getByTestId("doc-title")).toBeVisible();
    await page.getByTestId("btn-more").click();
    await page.getByRole("menuitem", { name: "이름 바꾸기" }).click();
    await page.getByLabel("문서 이름").fill("작성 중인 이름.txt");
    await page.request.post("/api/dev/expire-session"); // mock으로 세션 만료 재현
    await page.getByTestId("prompt-submit").click();
    const modal = page.getByTestId("session-expired");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("세션이 만료되었습니다");
    await modal.getByRole("button", { name: "로그인 화면으로" }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Fdocuments%2Fdoc-sales-memo.*reason=expired/);
    await expect(page.getByText("세션이 만료되어 로그아웃되었습니다")).toBeVisible();
  });

  test("[FE-01-5] 로그아웃 후 브라우저 뒤로 가기로 이전 화면 내용이 보이지 않는다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-contract-hanbit");
    await expect(page.getByTestId("doc-title")).toHaveText(/LNG 공급 계약서/);
    await page.getByTestId("user-menu").click();
    await page.getByTestId("logout").click();
    await expect(page).toHaveURL(/\/login/);
    await page.goBack();
    await page.waitForLoadState("load");
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText("LNG 공급 계약서")).toHaveCount(0);
  });

  test("[FE-01 요구] 최초 로그인 시 비밀번호 변경을 요구한다", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("사번 또는 아이디").fill("newbie");
    await page.getByLabel("비밀번호").fill(PW);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page).toHaveURL(/\/change-password/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/change-password/);
    await page.getByLabel("현재(임시) 비밀번호").fill(PW);
    await page.getByLabel("새 비밀번호", { exact: true }).fill("NewPass!2027");
    await page.getByLabel("새 비밀번호 확인").fill("NewPass!2027");
    await page.getByRole("button", { name: "비밀번호 변경" }).click();
    await expect(page.getByTestId("me-name")).toHaveText("이신입");
  });
});
