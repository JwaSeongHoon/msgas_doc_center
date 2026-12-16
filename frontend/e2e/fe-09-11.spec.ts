import { expect, test, type Page } from "@playwright/test";
import { api, loginAs, newUserPage, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

async function openShare(page: Page, docId: string) {
  await page.goto(`/documents/${docId}`);
  await page.getByTestId("btn-share").click();
  await expect(page.getByTestId("share-dialog")).toBeVisible();
}
async function addUser(page: Page, name: string) {
  await page.locator("#share-user").fill(name);
  await page.getByTestId("user-results").getByRole("button", { name: new RegExp(name) }).first().click();
  await expect(page.getByTestId("share-targets")).toContainText(name);
}

test.describe("FE-09 공유 링크와 개별 권한", () => {
  test("[FE-09-1] 링크 복사 후 권한 있는 계정으로 열면 문서 상세가 열리고, 권한 없는 계정으로 열면 '문서를 찾을 수 없음'이 나온다", async ({ page, browser, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loginAs(page, "emp01");
    await openShare(page, "doc-contract-hanbit");
    await page.getByTestId("copy-link").click();
    await expect(page.getByText("링크를 복사했습니다")).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toBe(await page.getByTestId("share-link").inputValue());
    expect(link).toMatch(/\/documents\/doc-contract-hanbit$/);
    const ok = await newUserPage(browser, "emp02"); // 같은 부서
    await ok.goto(link);
    await expect(ok.getByTestId("doc-title")).toHaveText("2026 LNG 공급 계약서_한빛산업.pdf");
    const no = await newUserPage(browser, "hr01"); // 인사총무팀: 영업 대외비 권한 없음
    await no.goto(link);
    await expect(no.getByTestId("doc-not-found")).toContainText("문서를 찾을 수 없습니다");
    await expect(no.getByText("2026 LNG 공급 계약서")).toHaveCount(0);
    await ok.context().close();
    await no.context().close();
  });

  test("[FE-09-2,5] 특정 사용자에게 열람 권한을 주면 그 사용자의 '공유받은 문서'에 나타나고, 회수하면 사라진다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    const target = await newUserPage(browser, "hr01"); // 인사총무팀 박지훈? (이름은 화면에서 확인)
    const me = await api<{ user: { name: string } }>(target, "GET", "/auth/me");
    const targetName = me.body.user.name;
    // 공유 전: 대상은 문서를 볼 수 없음
    await target.goto("/documents/doc-g-internal");
    await expect(target.getByTestId("doc-not-found")).toBeVisible();
    await openShare(page, "doc-g-internal");
    await addUser(page, targetName);
    await page.locator("#share-perm").selectOption("VIEW");
    await page.getByTestId("share-submit").click();
    await expect(page.getByTestId("current-shares")).toContainText(targetName);
    // 대상의 공유받은 문서 목록
    await target.goto("/shared");
    const row = target.locator('[data-testid="share-row"][data-item="팀 회의록.docx"]');
    await expect(row).toBeVisible();
    await expect(row).toContainText("김민준");
    await expect(row).toContainText("열람");
    await row.getByRole("link").click();
    await expect(target.getByTestId("doc-title")).toHaveText("팀 회의록.docx");
    // FE-09-5: 회수
    await page.goto("/shared");
    await page.getByRole("tab", { name: "내가 공유한 문서" }).click();
    const sent = page.locator('[data-testid="share-row"][data-item="팀 회의록.docx"]');
    await expect(sent).toContainText(targetName);
    await sent.getByTestId("revoke").click();
    await expect(page.getByText("공유를 회수했습니다")).toBeVisible();
    await expect(sent).toHaveCount(0);
    await target.goto("/shared");
    await expect(target.getByTestId("share-row").first().or(target.getByTestId("state-empty"))).toBeVisible();
    await expect(target.locator('[data-testid="share-row"][data-item="팀 회의록.docx"]')).toHaveCount(0);
    await target.goto("/documents/doc-g-internal");
    await expect(target.getByTestId("doc-not-found")).toBeVisible();
    await target.context().close();
  });

  test("[FE-09-3] 기밀 문서에서는 공유 버튼이 비활성이고 이유가 표시된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-g-secret");
    const btn = page.getByTestId("btn-share");
    await expect(btn).toBeDisabled();
    await expect(btn).toHaveAttribute("title", /기밀/);
    await expect(page.getByTestId("restrictions")).toContainText(/공유.*기밀|기밀.*공유/);
  });

  test("[FE-09-4] 대외비 문서를 허용되지 않은 부서에 공유하려 하면 거부 사유가 표시된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await openShare(page, "doc-contract-hanbit");
    await page.locator("#share-dept").selectOption({ label: "인사총무팀" });
    await expect(page.getByTestId("share-targets")).toContainText("인사총무팀");
    await page.getByTestId("share-submit").click();
    await expect(page.getByTestId("share-error")).toContainText("인사총무팀");
    await expect(page.getByTestId("share-error")).toContainText(/대외비|권한/);
    const shares = await api<{ targetName: string }[]>(page, "GET", "/documents/doc-contract-hanbit/shares");
    expect(shares.body.some((s) => s.targetName === "인사총무팀")).toBeFalsy();
  });

  test("[FE-09-6] 만료일이 지난 공유(mock으로 재현)는 상대방이 열 수 없다", async ({ page, browser }) => {
    await loginAs(page, "emp01");
    const target = await newUserPage(browser, "hr01");
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const created = await api<{ id: string }[]>(page, "POST", "/shares", { docId: "doc-g-internal", targets: [{ kind: "USER", id: "u-hr01" }], perm: "VIEW", expiresAt: tomorrow });
    expect(created.status).toBe(200);
    await target.goto("/documents/doc-g-internal");
    await expect(target.getByTestId("doc-title")).toHaveText("팀 회의록.docx"); // 만료 전엔 열림
    await api(page, "POST", "/dev/time-travel", { kind: "share", id: created.body[0].id }); // 만료일을 과거로
    await target.goto("/documents/doc-g-internal");
    await expect(target.getByTestId("doc-not-found")).toBeVisible();
    await target.goto("/shared");
    const row = target.locator('[data-testid="share-row"][data-item="팀 회의록.docx"]');
    if (await row.count()) {
      await expect(row).toHaveAttribute("data-expired", "true");
      await expect(row).toContainText("만료됨");
    }
    // 시드의 이미 만료된 공유(sh-2: 세무 문서 → 김민준)도 열 수 없음
    await page.goto("/documents/doc-tax");
    await expect(page.getByTestId("doc-not-found")).toBeVisible();
    await target.context().close();
  });
});

async function createExport(page: Page, docIds: string[], recipient = "한빛산업 구매팀") {
  await page.goto(`/approvals/new?docs=${docIds.join(",")}`);
  await expect(page.getByTestId("export-docs").locator("li")).toHaveCount(docIds.length);
  await page.locator("#ex-recipient").fill(recipient);
  await page.locator("#ex-method").selectOption("이메일 첨부");
  await page.locator("#ex-purpose").fill("계약 조건 확인");
  await page.locator("#ex-reason").fill("거래처 요청으로 계약서 사본 제공");
  await page.getByTestId("export-submit").click();
  await expect(page).toHaveURL(/\/approvals\/ex-\d+/);
  return page.url().split("/").pop()!;
}

test.describe("FE-10 외부 반출 승인 결재", () => {
  test("[FE-10-1~3] 직원이 2건 신청 → 내 신청에 대기·승인자 자동 → 부서장 대기 목록·미리보기 → 승인 시 신청자 화면에 승인·다운로드 버튼", async ({ page, browser }) => {
    await loginAs(page, "emp02"); // 이서연: 반출 자격 있음
    await page.goto("/approvals/new?docs=doc-contract-hanbit,doc-sales-weekly");
    await expect(page.getByTestId("approver")).toContainText("최영호"); // 소속 부서장 자동
    const id = await createExport(page, ["doc-contract-hanbit", "doc-sales-weekly"]);
    await expect(page.getByTestId("export-approver")).toHaveText("최영호");
    await page.goto("/approvals?tab=mine");
    const mine = page.locator(`[data-testid="export-row"][data-id="${id}"]`);
    await expect(mine).toHaveAttribute("data-status", "PENDING_MANAGER");
    await expect(mine).toContainText("부서장 승인 대기");
    await expect(mine).toContainText("승인자 최영호");
    // 부서장
    const mgr = await newUserPage(browser, "mgr01");
    await mgr.goto("/approvals?tab=todo");
    const todo = mgr.locator(`[data-testid="export-row"][data-id="${id}"]`);
    await expect(todo).toBeVisible();
    await todo.click();
    await expect(mgr.getByTestId("export-doc")).toHaveCount(2);
    await mgr.getByTestId("export-preview").first().click();
    const modal = mgr.getByTestId("export-preview-modal");
    await expect(modal.getByTestId("preview-page").first()).toBeVisible();
    await expect.poll(() => modal.getByTestId("preview-page").first().evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
    await modal.getByRole("button", { name: "닫기" }).first().click();
    await mgr.getByTestId("btn-approve").click();
    await expect(mgr.getByTestId("export-status")).toHaveText("승인");
    // 신청자 화면 (자동 갱신 또는 새로 고침)
    await page.goto(`/approvals/${id}`);
    await expect(page.getByTestId("export-status")).toHaveText("승인");
    await expect(page.getByTestId("export-download")).toHaveCount(2);
    const dl = page.waitForEvent("download");
    await page.getByTestId("export-download").first().click();
    expect((await dl).suggestedFilename()).toContain("한빛산업");
    await mgr.context().close();
  });

  test("[FE-10-4] 반려는 사유를 입력하지 않으면 제출되지 않고, 반려 후 신청자가 사유를 볼 수 있다", async ({ page, browser }) => {
    await loginAs(page, "emp02");
    const id = await createExport(page, ["doc-sales-weekly"]);
    const mgr = await newUserPage(browser, "mgr01");
    await mgr.goto(`/approvals/${id}`);
    await mgr.getByTestId("btn-reject").click();
    const dlg = mgr.getByTestId("reject-dialog");
    await dlg.getByTestId("prompt-submit").click();
    await expect(dlg).toBeVisible();
    expect((await api<{ status: string }>(mgr, "GET", `/exports/${id}`)).body.status).toBe("PENDING_MANAGER");
    await dlg.locator("#prompt-input").fill("거래처 보안 서약서 미제출");
    await dlg.getByTestId("prompt-submit").click();
    await expect(mgr.getByTestId("export-status")).toHaveText("반려");
    await page.goto(`/approvals/${id}`);
    await expect(page.getByTestId("export-status")).toHaveText("반려");
    await expect(page.getByTestId("reject-reason")).toContainText("거래처 보안 서약서 미제출");
    await mgr.context().close();
  });

  test("[FE-10-5] 다운로드 가능 기간 또는 횟수가 지나면(mock으로 재현) 다운로드 버튼이 사라지고 만료로 표시된다", async ({ page }) => {
    // (1) 횟수: ex-1002는 최대 1회
    await loginAs(page, "emp01");
    await page.goto("/approvals/ex-1002");
    await expect(page.getByTestId("export-status")).toHaveText("승인");
    const dl = page.waitForEvent("download");
    await page.getByTestId("export-download").first().click();
    await dl;
    await expect(page.getByTestId("export-status")).toHaveText("만료");
    await expect(page.getByTestId("export-download")).toHaveCount(0);
    await expect(page.getByTestId("expired-notice")).toBeVisible();
    // (2) 기간: 승인 건의 다운로드 기한을 과거로
    await resetDb(page.request);
    await loginAs(page, "emp01");
    await page.goto("/approvals/ex-1002");
    await expect(page.getByTestId("export-download")).toHaveCount(1);
    await api(page, "POST", "/dev/time-travel", { kind: "export", id: "ex-1002" });
    await page.reload();
    await expect(page.getByTestId("export-status")).toHaveText("만료");
    await expect(page.getByTestId("export-download")).toHaveCount(0);
    await page.goto("/approvals?tab=mine");
    await expect(page.locator('[data-testid="export-row"][data-id="ex-1002"]')).toHaveAttribute("data-status", "EXPIRED");
  });

  test("[FE-10-6] 부서장이 대리인을 지정하면 그 기간의 신규 신청이 대리인의 대기 목록에 나타난다", async ({ page, browser }) => {
    const mgr = await newUserPage(browser, "mgr01");
    await mgr.goto("/settings");
    const card = mgr.getByTestId("delegation-card");
    await card.locator("#del-user").selectOption({ label: "윤성민 (영업2팀 팀장)" });
    await card.getByTestId("delegation-save").click();
    await expect(card.getByTestId("delegation-current")).toContainText("윤성민");
    await loginAs(page, "emp02");
    await page.goto("/approvals/new?docs=doc-sales-weekly");
    await expect(page.getByTestId("approver")).toContainText("윤성민");
    const id = await createExport(page, ["doc-sales-weekly"]);
    const dep = await newUserPage(browser, "mgr02");
    await dep.goto("/approvals?tab=todo");
    await expect(dep.locator(`[data-testid="export-row"][data-id="${id}"]`)).toBeVisible();
    await mgr.context().close();
    await dep.context().close();
  });

  test("[FE-10-7] 기밀 문서 신청은 부서장 승인 후에도 '관리자 승인 대기'로 남는다", async ({ page, browser }) => {
    const admin = await newUserPage(browser, "admin");
    expect((await api(admin, "PATCH", "/admin/users/u-strat01", { exportEligible: true })).status).toBe(200);
    await loginAs(page, "strat01"); // 기밀 문서 ACL 보유
    await page.goto("/approvals/new?docs=doc-secret-mna");
    await expect(page.getByTestId("approver")).toContainText("문지호");
    const id = await createExport(page, ["doc-secret-mna"], "법무법인 한결");
    const mgr = await newUserPage(browser, "mgr05");
    await mgr.goto(`/approvals/${id}`);
    await mgr.getByTestId("btn-approve").click();
    await expect(mgr.getByTestId("export-status")).toHaveText("관리자 승인 대기");
    await page.goto(`/approvals/${id}`);
    await expect(page.getByTestId("export-status")).toHaveText("관리자 승인 대기");
    await expect(page.getByTestId("export-download")).toHaveCount(0);
    // 관리자 승인 후 승인
    await admin.goto(`/approvals/${id}`);
    await admin.getByTestId("btn-approve").click();
    await expect(admin.getByTestId("export-status")).toHaveText("승인");
    await admin.context().close();
    await mgr.context().close();
  });

  test("[FE-10-8] 신청 자격이 없는 직원이 대외비 문서에서 반출 신청을 누르면 신청할 수 없다는 안내가 나온다", async ({ page }) => {
    await loginAs(page, "emp01"); // 김민준: 반출 자격 없음
    await page.goto("/documents/doc-contract-hanbit");
    await page.getByTestId("btn-export").click();
    const m = page.getByTestId("export-denied");
    await expect(m).toBeVisible();
    await expect(m).toContainText("반출을 신청할 수 없습니다");
    await expect(m).toContainText(/자격/);
    await expect(page).toHaveURL(/\/documents\/doc-contract-hanbit$/);
  });
});

test.describe("FE-11 알림", () => {
  test("[FE-11-1] 읽지 않은 알림 건수가 상단에 표시되고, 알림을 누르면 관련 화면으로 이동하며 건수가 줄어든다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/");
    const badge = page.getByTestId("unread-count");
    await expect(badge).toBeVisible();
    const n = Number(await badge.innerText());
    expect(n).toBeGreaterThan(1);
    await page.getByTestId("bell").click();
    const item = page.getByTestId("notif-popover").locator('[data-testid="notif-item"]').filter({ has: page.getByLabel("읽지 않음") }).first();
    const type = await item.getAttribute("data-type");
    await item.click();
    await expect(page).not.toHaveURL(/localhost:3100\/$/);
    expect(type).toBeTruthy();
    await expect(badge).toHaveText(String(n - 1));
  });

  test("[FE-11-2] '모두 읽음'을 누르면 건수가 0이 된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/");
    await expect(page.getByTestId("unread-count")).toBeVisible();
    await page.getByTestId("bell").click();
    await page.getByTestId("read-all").click();
    await expect(page.getByTestId("unread-count")).toHaveCount(0);
    await expect(page.getByTestId("bell")).toHaveAttribute("aria-label", "알림 0건 읽지 않음");
    expect((await api<{ unread: number }>(page, "GET", "/notifications/unread-count")).body.unread).toBe(0);
  });

  test("[FE-11-3] 7개 알림 종류가 mock 데이터로 각각 구분되어 표시된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/notifications");
    const rows = page.getByTestId("notif-row");
    await expect(rows.first()).toBeVisible();
    const types = new Set(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-type"))));
    // PRD FE-11의 7개 종류 (FE-15의 '검토 요청'은 별도 추가 종류)
    const labels: Record<string, string> = {
      APPROVAL_REQUEST: "결재 요청",
      APPROVAL_RESULT: "결재 결과",
      EDIT_REQUEST: "편집 요청",
      SHARED: "문서 공유받음",
      NEW_VERSION: "새 버전",
      GRADE_APPROVAL_REQUEST: "등급 변경 승인 요청",
      RETENTION_DUE: "보존 기한 임박",
    };
    const all = new Set<string>(types as Set<string>);
    // 결재 요청은 결재자(부서장)에게 가는 알림이므로 부서장 계정 목록도 함께 확인
    const mgr = await page.context().browser()!.newContext({ baseURL: "http://localhost:3100" });
    const mp = await mgr.newPage();
    await loginAs(mp, "mgr01");
    await mp.goto("/notifications");
    await expect(mp.getByTestId("notif-row").first()).toBeVisible();
    const mtypes = new Set(await mp.getByTestId("notif-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-type")!)));
    for (const t of mtypes) all.add(t);
    for (const [t, label] of Object.entries(labels)) {
      expect(all.has(t), `${t} 알림 존재`).toBeTruthy();
      const p = types.has(t) ? page : mp;
      await expect(p.locator(`[data-testid="notif-row"][data-type="${t}"]`).first()).toContainText(label);
    }
    expect(new Set(Object.values(labels)).size).toBe(7);
    await mgr.close();
  });

  test("[FE-11-4] 설정에서 특정 종류를 끄면 그 설정이 저장되어 다시 들어와도 유지된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/settings");
    await expect(page.getByTestId("inapp-EDIT_REQUEST")).toBeChecked();
    await page.getByTestId("inapp-EDIT_REQUEST").uncheck();
    await page.getByTestId("email-SHARED").uncheck();
    await page.getByTestId("settings-save").click();
    await expect(page.getByText("알림 설정을 저장했습니다")).toBeVisible();
    await page.goto("/");
    await page.goto("/settings");
    await expect(page.getByTestId("inapp-EDIT_REQUEST")).not.toBeChecked();
    await expect(page.getByTestId("email-SHARED")).not.toBeChecked();
    await expect(page.getByTestId("inapp-SHARED")).toBeChecked();
    // 다시 로그인해도 유지
    await loginAs(page, "emp01");
    await page.reload();
    await expect(page.getByTestId("inapp-EDIT_REQUEST")).not.toBeChecked();
  });
});
