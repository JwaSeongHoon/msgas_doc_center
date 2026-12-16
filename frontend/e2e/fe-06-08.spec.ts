import { expect, test, type Page } from "@playwright/test";
import { api, loginAs, newUserPage, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

const DOC = "/documents/doc-sales-weekly"; // 영업1팀 사내한, emp01·emp02 모두 편집 가능

async function versionOf(page: Page) {
  const { body } = await api<{ version: number; lock: unknown }>(page, "GET", "/documents/doc-sales-weekly");
  return body;
}

test.describe("FE-06 편집 잠금과 편집 요청", () => {
  test("[FE-06-1~3] A 편집 시작 → B에게 'A 편집 중'·버튼 비활성 → B 편집 요청이 A 알림에 → A 편집 완료로 버전 상승, B 화면 잠금 해제", async ({ page, browser }) => {
    await loginAs(page, "emp01"); // A: 김민준
    const b = await newUserPage(browser, "emp02"); // B: 이서연
    await page.goto(DOC);
    await b.goto(DOC);
    await expect(b.getByTestId("btn-start-edit")).toBeEnabled();
    await page.getByTestId("btn-start-edit").click();
    await expect(page.getByTestId("lock-banner")).toContainText("내가 편집 중입니다");
    // B 화면: 새로 고침 없이 주기 갱신으로 반영 (최대 15초)
    await expect(b.getByTestId("lock-banner")).toContainText("김민준 편집 중", { timeout: 15_000 });
    await expect(b.getByTestId("btn-start-edit")).toBeDisabled();
    await expect(b.getByTestId("btn-new-version")).toBeDisabled();
    // 목록에도 잠금 표시
    await b.goto("/docs/dept?folder=f-s1-report");
    await expect(b.locator('[data-doc-id="doc-sales-weekly"]').getByTestId("lock-badge")).toHaveText(/김민준 편집 중/);
    // FE-06-2: B 편집 요청 → A 알림
    await b.goto(DOC);
    await b.getByTestId("btn-edit-request").click();
    await expect(b.getByText("김민준 님에게 편집 요청을 보냈습니다")).toBeVisible();
    await page.goto("/notifications");
    const req = page.locator('[data-testid="notif-row"][data-type="EDIT_REQUEST"]').first();
    await expect(req).toContainText("이서연");
    await expect(req).toContainText("영업1팀 주간 업무 보고.docx");
    await expect(page.getByTestId("unread-count")).toBeVisible();
    // FE-06-3: A 편집 완료 (파일 올리기)
    const before = (await versionOf(page)).version;
    await page.goto(DOC);
    await page.getByTestId("btn-finish-edit").click();
    await page.getByTestId("version-file").setInputFiles({ name: "영업1팀 주간 업무 보고.docx", mimeType: "application/octet-stream", buffer: Buffer.from("수정된 주간 보고 내용") });
    await page.getByTestId("version-upload-submit").click();
    await expect.poll(async () => (await versionOf(page)).version, { timeout: 20_000 }).toBe(before + 1);
    await expect.poll(async () => (await versionOf(page)).lock).toBeNull();
    await expect(b.getByTestId("lock-banner")).toHaveCount(0, { timeout: 15_000 });
    await expect(b.getByTestId("btn-start-edit")).toBeEnabled();
    await expect(b.getByTestId("doc-title").locator("..")).toContainText(`v${before + 1}`);
    await b.context().close();
  });

  test("[FE-06-4] A가 편집 취소를 하면 버전 변화 없이 잠금만 풀린다", async ({ page }) => {
    await loginAs(page, "emp01");
    const before = (await versionOf(page)).version;
    await page.goto(DOC);
    await page.getByTestId("btn-start-edit").click();
    await expect(page.getByTestId("btn-cancel-edit")).toBeVisible();
    expect((await versionOf(page)).lock).not.toBeNull();
    await page.getByTestId("btn-cancel-edit").click();
    await expect(page.getByTestId("lock-banner")).toHaveCount(0);
    await expect(page.getByTestId("btn-start-edit")).toBeEnabled();
    const after = await versionOf(page);
    expect(after.version).toBe(before);
    expect(after.lock).toBeNull();
  });

  test("[FE-06-5] 관리자 계정에서 강제 해제를 하면 사유 입력을 요구하고 잠금이 풀린다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/documents/doc-hwp-plan"); // 장우진 잠금
    await expect(page.getByTestId("lock-banner")).toContainText("장우진 편집 중");
    await page.getByTestId("btn-force-unlock").click();
    const dlg = page.getByTestId("force-unlock-dialog");
    await dlg.getByTestId("prompt-submit").click(); // 사유 없이 제출
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText("해제 사유을(를) 입력해 주세요").or(dlg.locator("[role=alert], .text-critical-700"))).toBeVisible();
    const still = await api<{ lock: unknown }>(page, "GET", "/documents/doc-hwp-plan");
    expect(still.body.lock).not.toBeNull();
    await dlg.locator("#prompt-input").fill("담당자 휴가로 긴급 수정 필요");
    await dlg.getByTestId("prompt-submit").click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByTestId("lock-banner")).toHaveCount(0);
    const after = await api<{ lock: unknown }>(page, "GET", "/documents/doc-hwp-plan");
    expect(after.body.lock).toBeNull();
    // 감사 로그에 사유와 함께 남음
    const logs = await api<{ items: { action: string; detail: string }[] }>(page, "GET", "/admin/audit?action=LOCK_FORCE_RELEASE");
    expect(logs.body.items[0].detail).toContain("담당자 휴가로 긴급 수정 필요");
  });
});

test.describe("FE-07 검색", () => {
  test("[FE-07-1] 검색어를 입력하면 이름과 본문이 일치하는 문서가 나오고 일치 부분이 강조된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/search");
    await page.getByTestId("search-input").fill("한빛산업");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await expect(page).toHaveURL(/q=%ED%95%9C%EB%B9%9B%EC%82%B0%EC%97%85|q=한빛산업/);
    const items = page.getByTestId("result-item");
    await expect(items.first()).toBeVisible();
    // 이름 일치: LNG 공급 계약서_한빛산업.pdf
    const byName = page.locator('[data-testid="result-item"][data-doc-id="doc-contract-hanbit"]');
    await expect(byName.getByRole("link").getByTestId("hit")).toHaveText("한빛산업");
    // 본문 일치: '산소 공급'은 주간 업무 보고의 이름에는 없고 본문에만 있음
    await page.getByTestId("search-input").fill("산소 공급");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    const byBody = page.locator('[data-testid="result-item"][data-doc-id="doc-sales-weekly"]');
    await expect(byBody).toBeVisible();
    await expect(byBody.getByRole("link").getByTestId("hit")).toHaveCount(0);
    await expect(byBody.getByTestId("snippet").getByTestId("hit").first()).toHaveText(/산소|공급/);
    // 강조는 시각적으로 구분됨
    const bg = await byBody.getByTestId("hit").first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("[FE-07-2] 등급 + 기간 조건을 함께 걸면 두 조건을 모두 만족하는 문서만 남는다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/search?q=계약");
    await expect(page.getByTestId("search-results")).toHaveAttribute("aria-busy", "false");
    const total0 = Number((await page.getByTestId("result-count").innerText()).replace(/\D/g, ""));
    await page.getByTestId("f-grade-CONFIDENTIAL").click();
    await expect(page.getByTestId("f-grade-CONFIDENTIAL")).toBeChecked();
    await expect(page).toHaveURL(/grade=CONFIDENTIAL/);
    const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    await page.getByTestId("f-updated-from").fill(from);
    await expect(page).toHaveURL(new RegExp(`updatedFrom=${from}`));
    await expect(page.getByTestId("search-results")).toHaveAttribute("aria-busy", "false");
    await expect(page.getByTestId("result-count")).toBeVisible();
    const total = Number((await page.getByTestId("result-count").innerText()).replace(/\D/g, ""));
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(total0);
    // 모든 페이지의 결과를 API로 확인 (화면과 같은 조건)
    const qs = new URL(page.url()).search;
    let pageNo = 1;
    let seen = 0;
    for (;;) {
      const { body } = await api<{ items: { grade: string; updatedAt: string }[]; total: number }>(page, "GET", `/search${qs}&page=${pageNo}`);
      expect(body.total).toBe(total);
      for (const it of body.items) {
        expect(it.grade).toBe("CONFIDENTIAL");
        expect(it.updatedAt.slice(0, 10) >= from).toBeTruthy();
      }
      seen += body.items.length;
      if (!body.items.length || seen >= body.total) break;
      pageNo++;
    }
    // 화면에 보이는 결과도 조건을 만족
    const rows = await page.getByTestId("result-item").evaluateAll((els) => els.map((e) => [e.getAttribute("data-grade"), e.getAttribute("data-updated")]));
    for (const [g, u] of rows) {
      expect(g).toBe("CONFIDENTIAL");
      expect(u!.slice(0, 10) >= from).toBeTruthy();
    }
  });

  test("[FE-07-3] 검색 조건이 주소에 반영되어 주소를 복사해 열면 같은 결과가 나온다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    await page.goto("/search?q=공급");
    await page.getByTestId("f-grade-INTERNAL").click();
    await expect(page.getByTestId("f-grade-INTERNAL")).toBeChecked();
    await expect(page).toHaveURL(/grade=INTERNAL/);
    await page.getByLabel("docx", { exact: true }).click();
    await expect(page).toHaveURL(/ext=docx/);
    await expect(page.getByTestId("search-results")).toHaveAttribute("aria-busy", "false");
    await expect(page.getByTestId("result-count")).toBeVisible();
    const url = page.url();
    const ids = await page.getByTestId("result-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-doc-id")));
    const count = await page.getByTestId("result-count").innerText();
    const other = await newUserPage(browser, "emp01");
    await other.goto(url);
    await expect(other.getByTestId("search-results")).toHaveAttribute("aria-busy", "false");
    await expect(other.getByTestId("result-count")).toHaveText(count);
    expect(await other.getByTestId("result-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-doc-id")))).toEqual(ids);
    await expect(other.getByTestId("f-grade-INTERNAL")).toBeChecked();
    await expect(other.getByTestId("search-input")).toHaveValue("공급");
    await other.context().close();
  });

  test("[FE-07-4] 직원 계정과 관리자 계정으로 같은 검색어를 넣으면 결과 건수가 권한에 따라 다르다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    await page.goto("/search?q=급여");
    const emp = page.getByTestId("result-count").or(page.getByTestId("state-empty"));
    await expect(emp).toBeVisible();
    const empCount = (await page.getByTestId("result-count").count()) ? Number((await page.getByTestId("result-count").innerText()).replace(/\D/g, "")) : 0;
    await expect(page.locator('[data-doc-id="doc-hr-salary"]')).toHaveCount(0);
    const adm = await newUserPage(browser, "admin");
    await adm.goto("/search?q=급여");
    await expect(adm.getByTestId("result-count")).toBeVisible();
    const admCount = Number((await adm.getByTestId("result-count").innerText()).replace(/\D/g, ""));
    expect(admCount).toBeGreaterThan(empCount);
    await expect(adm.locator('[data-doc-id="doc-hr-salary"]')).toBeVisible();
    await adm.context().close();
  });

  test("[FE-07-5] 결과가 없으면 빈 상태 안내가 나온다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/search?q=존재하지않는검색어xyz");
    await expect(page.getByTestId("state-empty")).toContainText("검색 결과가 없습니다");
    await expect(page.getByTestId("result-item")).toHaveCount(0);
  });

  test("[FE-07 요구] 최근 검색어가 남고 눌러서 다시 검색할 수 있다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/search?q=도면");
    await expect(page.getByTestId("result-count")).toBeVisible();
    await page.goto("/search");
    await page.getByTestId("recent-searches").getByRole("link", { name: "도면" }).click();
    await expect(page).toHaveURL(/q=%EB%8F%84%EB%A9%B4/);
    await expect(page.getByTestId("result-count")).toBeVisible();
  });
});

test.describe("FE-08 등급과 분류 지정·변경", () => {
  test("[FE-08-1] 문서 등급을 사내한에서 대외비로 올리면 즉시 반영되고 변경 이력에 남는다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto(DOC);
    await expect(page.getByTestId("doc-title").locator("..").locator('[data-grade="INTERNAL"]')).toBeVisible();
    await page.getByTestId("btn-classify").click();
    await page.locator("#cls-grade").selectOption("CONFIDENTIAL");
    await expect(page.locator("#cls-reason")).toHaveCount(0); // 올릴 때는 사유 불필요
    await page.getByTestId("classify-submit").click();
    await expect(page.getByTestId("classify-dialog")).toHaveCount(0);
    await expect(page.getByTestId("doc-title").locator("..").locator('[data-grade="CONFIDENTIAL"]')).toBeVisible();
    await page.getByRole("tab", { name: "등급 이력" }).click();
    const row = page.getByTestId("grade-history-row").first();
    await expect(row).toContainText("사내한");
    await expect(row).toContainText("대외비");
    await expect(row).toContainText("김민준");
  });

  test("[FE-08-2,3] 대외비→사내한 하향은 사유 입력 후 '승인 대기'로 등급 유지, 부서장이 승인하면 등급이 바뀐다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-contract-hanbit"); // 대외비
    await page.getByTestId("btn-classify").click();
    await page.locator("#cls-grade").selectOption("INTERNAL");
    await expect(page.locator("#cls-reason")).toBeVisible(); // 사유 입력 창
    await page.getByTestId("classify-submit").click();
    await expect(page.getByTestId("classify-dialog")).toBeVisible(); // 사유 없이는 제출 안 됨
    await expect(page.getByText("등급을 내릴 때는 사유를 입력해야 합니다")).toBeVisible();
    await page.locator("#cls-reason").fill("단가 정보 삭제본으로 교체됨");
    await page.getByTestId("classify-submit").click();
    await expect(page.getByTestId("classify-dialog")).toHaveCount(0);
    await expect(page.getByText("등급 변경 승인 대기 → 사내한")).toBeVisible();
    await expect(page.getByTestId("doc-title").locator("..").locator('[data-grade="CONFIDENTIAL"]')).toBeVisible();
    const d1 = await api<{ grade: string }>(page, "GET", "/documents/doc-contract-hanbit");
    expect(d1.body.grade).toBe("CONFIDENTIAL");
    // 부서장 승인
    const mgr = await newUserPage(browser, "mgr01");
    await mgr.goto("/approvals?tab=grade");
    const req = mgr.locator('[data-testid="grade-request-row"][data-doc-id="doc-contract-hanbit"]');
    await expect(req).toContainText("단가 정보 삭제본으로 교체됨");
    await req.getByTestId("grade-approve").click();
    await expect(req).toContainText("승인");
    const d2 = await api<{ grade: string }>(page, "GET", "/documents/doc-contract-hanbit");
    expect(d2.body.grade).toBe("INTERNAL");
    await page.reload();
    await expect(page.getByTestId("doc-title").locator("..").locator('[data-grade="INTERNAL"]')).toBeVisible();
    await mgr.context().close();
  });

  test("[FE-08-4] 문서 5건을 선택해 분류를 일괄 변경하면 5건 모두 바뀐다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-contract-2026");
    const rows = page.getByTestId("doc-row");
    await expect(rows.nth(4)).toBeVisible();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push((await rows.nth(i).getAttribute("data-doc-id"))!);
      await rows.nth(i).getByRole("checkbox").check();
    }
    await page.getByTestId("bulk-classify").click();
    await expect(page.getByTestId("classify-dialog")).toContainText("5건");
    await page.locator("#cls-cat").selectOption({ label: "경영·전략" });
    await page.getByTestId("classify-submit").click();
    await expect(page.getByText("5건 변경되었습니다")).toBeVisible();
    // 확인은 전체 문서를 볼 수 있는 관리자 세션으로 (분류가 바뀌면 직원의 열람 범위가 달라질 수 있음)
    const adm = await browser.newContext({ baseURL: "http://localhost:3100" });
    await adm.request.post("/api/auth/login", { data: { loginId: "admin", password: "Msgas!2026" } });
    for (const id of ids) {
      const body = await (await adm.request.get(`/api/documents/${id}`)).json();
      expect(body.categoryName, id).toBe("경영·전략");
    }
    await adm.close();
  });

  test("[FE-08-5] 기본 등급이 대외비인 폴더에서 업로드 창을 열면 등급이 대외비로 미리 선택되어 있다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-contract");
    await page.getByTestId("open-upload").click();
    await expect(page.locator("#up-grade")).toHaveValue("CONFIDENTIAL");
    await expect(page.locator("#up-grade").locator("option:checked")).toHaveText("대외비");
    await expect(page.locator("#up-cat").locator("option:checked")).toHaveText("영업·거래처");
  });
});
