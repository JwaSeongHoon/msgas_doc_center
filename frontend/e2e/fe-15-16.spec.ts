import { expect, test } from "@playwright/test";
import { api, loginAs, newUserPage, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

const num = (s: string) => Number(s.replace(/[^\d]/g, ""));

test.describe("FE-15 관리: 자산 현황과 정리 대상", () => {
  test("[FE-15-1] 등급별·분류별·부서별 분포와 월별 추이가 표시되고 합계가 전체 건수와 일치한다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/assets");
    const total = num(await page.getByTestId("total-docs").innerText());
    expect(total).toBeGreaterThan(500);
    for (const id of ["chart-grade", "chart-category", "chart-dept"]) {
      const chart = page.getByTestId(id);
      const counts = await chart.getByTestId("bar").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-count"))));
      expect(counts.length, id).toBeGreaterThan(1);
      expect(counts.reduce((a, b) => a + b, 0), `${id} 합계`).toBe(total);
      await expect(chart.getByTestId("chart-sum")).toHaveText(`합계 ${total.toLocaleString()}건`);
    }
    await expect(page.getByTestId("chart-grade").getByTestId("bar")).toHaveCount(4);
    await expect(page.getByTestId("chart-category").getByTestId("bar")).toHaveCount(7);
    const months = page.getByTestId("chart-monthly").getByTestId("month-bar");
    await expect(months).toHaveCount(12);
    // 월별 값은 API와 일치
    const stats = await api<{ monthly: { month: string; count: number }[] }>(page, "GET", "/admin/assets/stats");
    const labels = await months.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(labels).toEqual(stats.body.monthly.map((m) => `${m.month}: ${m.count}건`));
    // 표 보기 전환
    await page.getByTestId("chart-grade").getByRole("button", { name: "표로" }).click();
    await expect(page.getByTestId("chart-grade").locator("tbody tr")).toHaveCount(4);
  });

  test("[FE-15-2] 분포의 한 항목을 누르면 해당 조건의 문서 목록으로 이동한다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/assets");
    const bar = page.getByTestId("chart-grade").locator('[data-testid="bar"][data-key="CONFIDENTIAL"]');
    const n = Number(await bar.getAttribute("data-count"));
    await bar.click();
    await expect(page).toHaveURL(/\/search\?grade=CONFIDENTIAL$/);
    await expect(page.getByTestId("f-grade-CONFIDENTIAL")).toBeChecked();
    // 검색은 관리자 본인이 열 수 있는 문서만 보여 줌(다른 사람의 '내 문서'는 제외) → 분포 건수 이하
    await expect(page.getByTestId("result-count")).toBeVisible();
    const shown = num(await page.getByTestId("result-count").innerText());
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(n);
    const grades = await page.getByTestId("result-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-grade")));
    expect(new Set(grades)).toEqual(new Set(["CONFIDENTIAL"]));
    // 분류 항목
    await page.goto("/admin/assets");
    const cat = page.getByTestId("chart-category").locator('[data-testid="bar"][data-key="c-safety"]');
    const cn = Number(await cat.getAttribute("data-count"));
    await cat.click();
    await expect(page).toHaveURL(/category=c-safety/);
    const cshown = num(await page.getByTestId("result-count").innerText());
    expect(cshown).toBeGreaterThan(0);
    expect(cshown).toBeLessThanOrEqual(cn);
  });

  test("[FE-15-3] 스토리지 사용률이 기준(80%)을 넘으면 경고 표시가 나온다(mock으로 재현)", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/assets");
    await expect(page.getByTestId("storage-percent")).toBeVisible();
    await expect(page.getByTestId("storage-warning")).toHaveCount(0);
    const s = await api<{ storage: { usedBytes: number } }>(page, "GET", "/admin/assets/stats");
    await api(page, "POST", "/dev/storage", { capacityBytes: Math.round(s.body.storage.usedBytes / 0.85) }); // 사용률 85%
    await page.reload();
    await expect(page.getByTestId("storage-percent")).toHaveText(/^8[45]\.\d%$/);
    await expect(page.getByTestId("storage-warning")).toContainText("기준 80%를 넘었습니다");
  });

  test("[FE-15-4] 중복 문서 목록에서 한 묶음을 열면 같은 내용의 문서들이 경로와 함께 나열된다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/assets");
    await page.getByRole("tab", { name: "중복 문서" }).click();
    const group = page.getByTestId("dup-group").filter({ hasText: "가스 안전 교육 자료" }).first();
    await expect(group).toContainText("같은 내용 3건");
    await group.getByRole("button").first().click();
    const docs = group.getByTestId("dup-doc");
    await expect(docs).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(docs.nth(i).getByTestId("dup-path")).toHaveText(/\S+ \/ \S+|문서/);
    const paths = await group.getByTestId("dup-path").allInnerTexts();
    expect(new Set(paths).size).toBeGreaterThan(1); // 서로 다른 위치
    // 같은 내용인지 API로 확인
    const ids = await docs.getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")!.split("/").pop()!));
    const hashes = new Set<string>();
    for (const id of ids) {
      const v = await api<{ contentHash: string }[]>(page, "GET", `/documents/${id}/versions`);
      if (v.status === 200) hashes.add(v.body[v.body.length - 1].contentHash);
    }
    expect(hashes.size).toBe(1);
  });

  test("[FE-15-5] 정리 대상을 선택해 검토 요청을 보내면 소유자 알림에 나타나고, 소유자가 '유지'를 고르면 목록에서 빠진다", async ({ page, browser }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/assets");
    await page.getByRole("tab", { name: "정리 대상" }).click();
    const row = page.locator('[data-testid="rot-row"][data-doc-id="doc-stale-1"]');
    await expect(row).toContainText("김민준");
    await row.getByRole("checkbox").check();
    await page.getByTestId("send-review").click();
    await expect(page.getByText("소유자에게 검토 요청 1건을 보냈습니다")).toBeVisible();
    await expect(row).toContainText("검토 요청됨");
    // 소유자
    const owner = await newUserPage(browser, "emp01");
    await owner.goto("/notifications");
    const n = owner.locator('[data-testid="notif-row"][data-type="REVIEW_REQUEST"]').first();
    await expect(n).toContainText("정리 대상 문서 검토 요청");
    await n.click();
    await expect(owner).toHaveURL(/\/reviews$/);
    const rv = owner.locator('[data-testid="review-row"][data-doc-id="doc-stale-1"]');
    await rv.getByTestId("review-keep").click();
    await expect(rv).toHaveCount(0);
    await page.reload();
    await page.getByRole("tab", { name: "정리 대상" }).click();
    await expect(page.getByTestId("rot-list")).toBeVisible();
    await expect(page.locator('[data-testid="rot-row"][data-doc-id="doc-stale-1"]')).toHaveCount(0);
    await owner.context().close();
  });
});

test.describe("FE-16 휴지통과 보존·폐기", () => {
  test("[FE-16-1] 문서를 삭제하면 목록에서 사라지고 휴지통에 나타나며, 복원하면 원래 위치로 돌아간다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-sales-weekly");
    await page.getByTestId("btn-delete").click();
    await page.getByTestId("confirm-ok").click();
    await expect(page).not.toHaveURL(/doc-sales-weekly/);
    await page.goto("/docs/dept?folder=f-s1-report");
    await expect(page.getByTestId("doc-row").first()).toBeVisible();
    await expect(page.locator('[data-doc-id="doc-sales-weekly"]')).toHaveCount(0);
    await page.goto("/trash");
    const row = page.locator('[data-testid="trash-row"][data-doc-id="doc-sales-weekly"]');
    await expect(row).toContainText("영업 보고");
    await row.getByTestId("trash-restore").click();
    await expect(row).toHaveCount(0);
    await page.goto("/docs/dept?folder=f-s1-report");
    await expect(page.locator('[data-doc-id="doc-sales-weekly"]')).toBeVisible();
  });

  test("[FE-16-2] 직원 계정의 휴지통에는 본인이 지운 문서만 보인다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    expect((await api(page, "DELETE", "/documents/doc-sales-weekly")).status).toBe(200);
    const other = await newUserPage(browser, "emp02");
    expect((await api(other, "DELETE", "/documents/doc-sales-pipeline")).status).toBe(200);
    await page.goto("/trash");
    await expect(page.locator('[data-testid="trash-row"][data-doc-id="doc-sales-weekly"]')).toBeVisible();
    await expect(page.locator('[data-testid="trash-row"][data-doc-id="doc-sales-pipeline"]')).toHaveCount(0);
    await expect(page.getByTestId("trash-all")).toHaveCount(0);
    const names = await page.getByTestId("trash-row").allInnerTexts();
    for (const t of names) expect(t).toContain("김민준 삭제");
    await other.goto("/trash");
    await expect(other.locator('[data-testid="trash-row"][data-doc-id="doc-sales-pipeline"]')).toBeVisible();
    await expect(other.locator('[data-testid="trash-row"][data-doc-id="doc-sales-weekly"]')).toHaveCount(0);
    // 관리자는 전체 보기 가능
    const adm = await newUserPage(browser, "admin");
    await adm.goto("/trash");
    await adm.getByTestId("trash-all").check();
    await expect(adm.getByTestId("trash-row")).toHaveCount(2);
    await other.context().close();
    await adm.context().close();
  });

  test("[FE-16-3] 보존 기한이 남은 문서를 완전 삭제하려 하면 거부 사유와 기한이 표시된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await api(page, "DELETE", "/documents/doc-sales-weekly");
    const d = await api<{ retentionUntil: string }>(page, "GET", "/trash");
    await page.goto("/trash");
    const row = page.locator('[data-testid="trash-row"][data-doc-id="doc-sales-weekly"]');
    await row.getByTestId("trash-purge").click();
    await page.getByTestId("purge-confirm").click();
    const err = page.getByTestId("purge-error");
    await expect(err).toContainText("보존 기한");
    await expect(err).toContainText(/\d{4}-\d{2}-\d{2}/);
    await expect(err).toContainText("완전 삭제할 수 없습니다");
    void d;
    await page.getByTestId("purge-dialog").getByRole("button", { name: "닫기" }).last().click();
    await expect(row).toBeVisible(); // 그대로 남아 있음
  });

  test("[FE-16-4] 법정 보존 표시 문서에서는 삭제 버튼이 비활성이고 이유가 표시된다", async ({ page }) => {
    await loginAs(page, "safety01"); // 소유자: 원래는 삭제 권한이 있음
    await page.goto("/documents/doc-legal-hold");
    await expect(page.getByText("법정 보존").first()).toBeVisible();
    const btn = page.getByTestId("btn-delete");
    await expect(btn).toBeDisabled();
    await expect(btn).toHaveAttribute("title", /법정 보존/);
    await expect(page.getByTestId("restrictions")).toContainText(/법정 보존/);
    expect((await api(page, "DELETE", "/documents/doc-legal-hold")).status).toBe(409);
  });

  test("[FE-16-5] 관리자가 폐기 대상을 폐기하면 확인 창에서 건수와 사유 입력을 요구하고, 처리 후 감사 로그에 기록이 나타난다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/disposal");
    const rows = page.locator('[data-testid="disposal-row"]').filter({ has: page.locator("input:not([disabled])") });
    await expect(rows.nth(1)).toBeVisible();
    const ids = [await rows.nth(0).getAttribute("data-doc-id"), await rows.nth(1).getAttribute("data-doc-id")];
    await rows.nth(0).getByRole("checkbox").check();
    await rows.nth(1).getByRole("checkbox").check();
    await page.getByTestId("dispose-open").click();
    const dlg = page.getByTestId("dispose-dialog");
    await expect(dlg.getByTestId("dispose-count")).toContainText("문서 2건");
    await dlg.getByTestId("dispose-confirm").click();
    await expect(dlg).toContainText("폐기 사유를 입력해 주세요");
    await dlg.locator("#dispose-reason").fill("2026년 정기 폐기");
    await dlg.getByTestId("dispose-confirm").click();
    await expect(page.getByText("2건을 폐기했습니다")).toBeVisible();
    for (const id of ids) await expect(page.locator(`[data-testid="disposal-row"][data-doc-id="${id}"]`)).toHaveCount(0);
    await page.goto("/admin/audit?action=DISPOSE");
    const logRows = page.getByTestId("audit-row");
    await expect(logRows.first()).toBeVisible();
    const targets = await logRows.evaluateAll((els) => els.map((e) => e.getAttribute("data-target")));
    for (const id of ids) expect(targets).toContain(id);
    await expect(logRows.first()).toContainText("2026년 정기 폐기");
  });
});
