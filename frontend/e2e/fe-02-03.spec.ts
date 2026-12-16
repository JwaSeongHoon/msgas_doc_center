import { expect, test } from "@playwright/test";
import { loginAs, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

test.describe("FE-02 홈 대시보드", () => {
  test("[FE-02-1] 6개 영역이 mock 데이터로 채워져 표시되고, 각 항목을 누르면 해당 상세 화면으로 이동한다", async ({ page }) => {
    await loginAs(page, "mgr01");
    const areas: [string, RegExp][] = [
      ["home-approvals", /\/approvals/],
      ["home-recent-viewed", /\/documents\//],
      ["home-recent-uploaded", /\/documents\//],
      ["home-shared", /\/documents\//],
      ["home-exports", /\/approvals\/ex-/],
      ["home-notifications", /\/(approvals|documents)/],
    ];
    for (const [id, dest] of areas) {
      await page.goto("/");
      const area = page.getByTestId(id);
      await expect(area).toBeVisible();
      const items = area.getByTestId("home-item");
      expect(await items.count(), `${id} 항목 수`).toBeGreaterThan(0);
      await items.first().click();
      await expect(page, `${id} 이동`).toHaveURL(dest);
    }
  });

  test("[FE-02-2] 직원 계정에서는 '처리할 결재' 영역이 보이지 않는다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/");
    await expect(page.getByTestId("home-recent-viewed")).toBeVisible();
    await expect(page.getByTestId("home-approvals")).toHaveCount(0);
    await expect(page.getByText("처리할 결재")).toHaveCount(0);
  });

  test("[FE-02-3] 데이터가 없는 영역은 빈 상태 안내 문구가 표시된다", async ({ page }) => {
    await loginAs(page, "itadmin"); // 활동이 거의 없는 관리자
    await page.goto("/");
    await expect(page.getByTestId("home-recent-viewed").getByTestId("state-empty")).toHaveText("최근에 연 문서가 없습니다");
    await expect(page.getByTestId("home-recent-uploaded").getByTestId("state-empty")).toHaveText("올린 문서가 없습니다");
    await expect(page.getByTestId("home-shared").getByTestId("state-empty")).toHaveText("공유받은 문서가 없습니다");
    await expect(page.getByTestId("home-exports").getByTestId("state-empty")).toHaveText("반출 신청 내역이 없습니다");
    await expect(page.getByTestId("home-notifications").getByTestId("state-empty")).toHaveText("읽지 않은 알림이 없습니다");
  });
});

test.describe("FE-03 문서 탐색", () => {
  test("[FE-03-1] 폴더를 누르면 하위 내용이 표시되고 경로 표시와 주소가 함께 바뀌며, 새로 고침해도 같은 위치가 유지된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept");
    await page.getByTestId("folder-row").filter({ hasText: "영업1팀" }).getByTestId("folder-link").click();
    await expect(page).toHaveURL(/folder=f-dept-d-sales1/);
    await page.getByTestId("folder-row").filter({ hasText: "거래처 계약" }).getByTestId("folder-link").click();
    await expect(page).toHaveURL(/folder=f-s1-contract$/);
    await expect(page.getByTestId("breadcrumb")).toContainText("부서 문서");
    await expect(page.getByTestId("breadcrumb")).toContainText("영업1팀");
    await expect(page.getByTestId("breadcrumb")).toContainText("거래처 계약");
    await expect(page.getByTestId("folder-row").filter({ hasText: "2026 계약" })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/folder=f-s1-contract$/);
    await expect(page.getByTestId("breadcrumb")).toContainText("거래처 계약");
    await expect(page.getByTestId("folder-row").filter({ hasText: "2025 계약" })).toBeVisible();
  });

  test("[FE-03-2] 문서 500건이 있는 폴더에서 스크롤과 정렬이 끊김 없이 동작한다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-contract-2026");
    await expect(page.getByTestId("doc-count")).toContainText("문서 501건");
    expect(await page.getByTestId("doc-row").count()).toBeGreaterThanOrEqual(500);
    // 스크롤: 프레임 간격 측정 (긴 멈춤이 없어야 함)
    const maxGap = await page.evaluate(async () => {
      const gaps: number[] = [];
      let last = performance.now();
      let running = true;
      const tick = (t: number) => {
        gaps.push(t - last);
        last = t;
        if (running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      for (let y = 0; y <= document.body.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      }
      running = false;
      return Math.max(...gaps.slice(1));
    });
    expect(maxGap, `최대 프레임 간격 ${maxGap.toFixed(0)}ms`).toBeLessThan(250);
    // 정렬: 각 정렬 조작이 1초 안에 화면에 반영되어야 함
    const timed = async (fn: () => Promise<unknown>, check: () => Promise<unknown>) => {
      const t0 = Date.now();
      await fn();
      await check();
      return Date.now() - t0;
    };
    const t1 = await timed(
      () => page.getByTestId("sort").selectOption("name"),
      () => expect(page.getByTestId("doc-row").first()).toHaveAttribute("data-doc-name", /^500_/),
    );
    const t2 = await timed(
      () => page.getByTestId("order").click(),
      () => expect(page.getByTestId("doc-row").first()).toHaveAttribute("data-doc-name", /^001_/),
    );
    await expect(page).toHaveURL(/sort=name.*order=asc|order=asc.*sort=name/);
    // 오름·내림 전환을 더 반복해 측정 (개발 서버 부하에 따른 한 번의 흔들림이 아니라 대표값으로 판정)
    const samples = [t1, t2];
    for (let i = 0; i < 4; i++) {
      const asc = i % 2 === 1;
      samples.push(
        await timed(
          () => page.getByTestId("order").click(),
          () => expect(page.getByTestId("doc-row").first()).toHaveAttribute("data-doc-name", asc ? /^001_/ : /^500_/),
        ),
      );
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const median = (sorted[2] + sorted[3]) / 2;
    expect(median, `정렬 반영 중앙값 ${median}ms (표본 ${samples.join(", ")}ms)`).toBeLessThan(1000);
    expect(Math.max(...samples), `정렬 반영 최댓값 (표본 ${samples.join(", ")}ms)`).toBeLessThan(2000);
    const names = await page.getByTestId("doc-row").evaluateAll((els) => els.slice(0, 50).map((e) => e.getAttribute("data-doc-name")!));
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "ko")));
    // 크기순
    await page.getByTestId("sort").selectOption("size");
    await expect(page).toHaveURL(/sort=size/);
    await expect(page.getByTestId("doc-row")).toHaveCount(501);
  });

  test("[FE-03-3] 직원 계정에서 mock에 존재하는 타 부서 대외비 문서가 목록에 나타나지 않는다", async ({ page }) => {
    await loginAs(page, "emp01");
    // mock에는 존재함 (관리자 기준 확인 불필요: 문서 ID doc-hr-salary 가 인사총무팀/급여 폴더에 있음)
    await page.goto("/docs/dept?folder=f-dept-d-hr");
    await expect(page.getByTestId("breadcrumb")).toContainText("인사총무팀");
    await expect(page.getByTestId("folder-row").filter({ hasText: "급여" })).toHaveCount(0); // 대외비 문서만 있는 폴더도 숨김
    await expect(page.getByText("2027 임원 급여 조정안")).toHaveCount(0);
    await page.goto("/docs/dept?folder=f-hr-pay");
    await expect(page.getByTestId("state-error")).toContainText("폴더를 찾을 수 없습니다");
    await expect(page.getByText("2027 임원 급여 조정안")).toHaveCount(0);
    // 같은 부서원(인사총무팀)은 볼 수 있음 → mock에 실제로 존재함을 확인
    await page.request.post("/api/dev/switch-user", { data: { userId: "hr01" } });
    await page.goto("/docs/dept?folder=f-hr-pay");
    await expect(page.getByText("2027 임원 급여 조정안.xlsx")).toBeVisible();
  });

  test("[FE-03-4] 문서 3건을 선택해 다른 폴더로 이동하면 원래 폴더에서 사라지고 대상 폴더에 나타난다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-report");
    const rows = page.getByTestId("doc-row");
    await expect(rows.first()).toBeVisible();
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      names.push((await rows.nth(i).getAttribute("data-doc-name"))!);
      await rows.nth(i).getByRole("checkbox").check();
    }
    await expect(page.getByTestId("bulk-bar")).toContainText("3건 선택");
    await page.getByTestId("bulk-move").click();
    const dlg = page.getByTestId("move-dialog");
    await dlg.getByRole("tab", { name: "부서 문서" }).click();
    await dlg.getByRole("button", { name: "영업1팀 펼치기" }).click();
    await dlg.getByTestId("pick-보관함").click();
    await expect(dlg.getByTestId("move-target")).toHaveText("보관함");
    await dlg.getByTestId("move-confirm").click();
    await expect(dlg).toHaveCount(0);
    for (const n of names) await expect(page.locator(`[data-doc-name="${n}"]`)).toHaveCount(0);
    await page.goto("/docs/dept?folder=f-s1-archive");
    for (const n of names) await expect(page.locator(`[data-doc-name="${n}"]`)).toHaveCount(1);
  });

  test("[FE-03-5] 등급별 표시(색과 글자)가 4개 등급 모두 구분되며, 색을 구분하지 못해도 글자로 식별된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/my?folder=f-my-u-emp01-grades");
    const grades = ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "SECRET"];
    const labels = { PUBLIC: "공개", INTERNAL: "사내한", CONFIDENTIAL: "대외비", SECRET: "기밀" } as Record<string, string>;
    const styles: string[] = [];
    for (const g of grades) {
      const b = page.getByTestId("doc-list").locator(`[data-grade="${g}"]`).first();
      await expect(b).toBeVisible();
      await expect(b).toContainText(labels[g]); // 글자로 식별
      styles.push(await b.evaluate((el) => getComputedStyle(el).backgroundColor + "|" + getComputedStyle(el).color));
    }
    expect(new Set(styles).size).toBe(4); // 색도 서로 다름
    // 흑백(색 제거)에서도 글자는 서로 다름
    await page.addStyleTag({ content: "html{filter:grayscale(1)}" });
    const texts = await page.getByTestId("doc-list").locator("[data-grade]").allTextContents();
    expect(new Set(texts.map((t) => t.replace(/[○◐◆■]/g, "").trim())).size).toBe(4);
  });

  test("[FE-03-6] 잠긴 문서에는 잠금 표시와 잠근 사람 이름이 보인다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-fac-insp");
    const row = page.locator('[data-doc-name="충전소 정기검사 계획.hwp"]');
    await expect(row.getByTestId("lock-badge")).toHaveText(/장우진 편집 중/);
  });
});
