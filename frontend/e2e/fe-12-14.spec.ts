import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { api, loginAs, newUserPage, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

test.describe("FE-12 관리: 사용자와 조직", () => {
  test("[FE-12-1] 사용자를 등록하면 목록과 조직도의 해당 부서에 나타난다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/users");
    const before = Number((await page.getByTestId("org-영업2팀").getByTestId("org-count").innerText()).replace(/\D/g, ""));
    await page.getByTestId("open-new-user").click();
    const d = page.getByTestId("user-dialog");
    await d.locator("#u-empNo").fill("261201");
    await d.locator("#u-loginId").fill("newsales");
    await d.locator("#u-name").fill("한새봄");
    await d.locator("#u-title").fill("사원");
    await d.locator("#u-deptId").selectOption({ label: "영업2팀" });
    await d.locator("#u-email").fill("newsales@msgas.co.kr");
    await d.getByTestId("user-save").click();
    await expect(page.getByTestId("temp-password-value")).toHaveText(/\S{6,}/);
    await page.getByTestId("temp-password").getByRole("button", { name: "확인" }).last().click();
    await expect(page.locator('[data-testid="user-row"][data-login="newsales"]')).toContainText("한새봄");
    await expect(page.getByTestId("org-영업2팀").getByTestId("org-count")).toHaveText(`(${before + 1})`);
    await page.getByTestId("org-영업2팀").click();
    await expect(page.locator('[data-testid="user-row"][data-login="newsales"]')).toContainText("영업2팀");
    await expect(page.locator('[data-testid="user-row"][data-login="emp01"]')).toHaveCount(0); // 영업1팀은 빠짐
  });

  test("[FE-12-2] 비활성화하려 하면 문서 인계 대상 지정을 요구하고, 처리 후 목록에서 '비활성'으로 표시된다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/users");
    const row = page.locator('[data-testid="user-row"][data-login="emp03"]');
    await row.getByTestId("deactivate-user").click();
    const d = page.getByTestId("deactivate-dialog");
    await d.locator("#handover").selectOption("");
    await d.getByTestId("deactivate-confirm").click();
    await expect(d).toContainText("문서를 넘겨받을 사람을 지정해 주세요");
    await expect(row).toHaveAttribute("data-active", "true");
    await d.locator("#handover").selectOption({ label: "김민준 (영업1팀 대리)" });
    await d.getByTestId("deactivate-confirm").click();
    await expect(d).toHaveCount(0);
    await expect(row).toHaveAttribute("data-active", "false");
    await expect(row).toContainText("비활성");
    // 문서는 삭제되지 않고 인계 폴더로 이동
    const emp1 = await newUserPage(page.context().browser()!, "emp01");
    await emp1.goto("/docs/my");
    await expect(emp1.getByTestId("folder-row").filter({ hasText: "인계_" })).toBeVisible();
    await emp1.context().close();
  });

  test("[FE-12-3] 일괄 등록 파일에 오류 행이 있으면 어느 행이 왜 틀렸는지 표시되고 정상 행만 등록할지 선택할 수 있다", async ({ page }, info) => {
    await loginAs(page, "admin");
    const csv = [
      "사번,아이디,이름,부서,역할,직책,이메일",
      "261301,bulk.a,가나다,영업1팀,직원,사원,bulk.a@msgas.co.kr",
      "261302,bulk.b,라마바,없는팀,직원,사원,bulk.b@msgas.co.kr",
      "261303,bulk.c,사아자,인사총무팀,직원,사원,bulk.c@msgas.co.kr",
      "12,bulk.d,,재무회계팀,직원,사원,not-an-email",
    ].join("\n");
    const file = info.outputPath("users.csv");
    fs.writeFileSync(file, "﻿" + csv);
    await page.goto("/admin/users");
    await page.getByTestId("open-bulk").click();
    await page.getByTestId("bulk-file").setInputFiles(file);
    await page.getByTestId("bulk-check").click();
    const r = page.getByTestId("bulk-result");
    await expect(r).toContainText("전체 4행 중 정상 2행, 오류 2행");
    await expect(page.locator('[data-testid="bulk-error"][data-row="3"]')).toContainText("존재하지 않는 부서입니다 (없는팀)");
    const row5 = page.locator('[data-testid="bulk-error"][data-row="5"]');
    await expect(row5.filter({ hasText: "사번" })).toContainText("숫자 6자리");
    await expect(row5.filter({ hasText: "이름" })).toContainText("필수");
    await expect(row5.filter({ hasText: "이메일" })).toContainText("형식");
    await expect(page.getByTestId("bulk-commit")).toHaveText("정상 행 2건만 등록");
    await page.getByTestId("bulk-commit").click();
    await expect(page.getByText("2명을 등록했습니다")).toBeVisible();
    await expect(page.locator('[data-testid="user-row"][data-login="bulk.a"]')).toBeVisible();
    await expect(page.locator('[data-testid="user-row"][data-login="bulk.c"]')).toBeVisible();
    await expect(page.locator('[data-testid="user-row"][data-login="bulk.b"]')).toHaveCount(0);
  });

  test("[FE-12-4] 부서장을 바꾸면 해당 부서 직원의 반출 신청 화면에 새 승인자가 표시된다", async ({ page, browser }) => {
    const emp = await newUserPage(browser, "emp02");
    await emp.goto("/approvals/new?docs=doc-sales-weekly");
    await expect(emp.getByTestId("approver")).toContainText("최영호");
    await loginAs(page, "admin");
    await page.goto("/admin/users");
    await page.getByRole("tab", { name: "부서·부서장" }).click();
    await page.locator('[data-testid="dept-row"][data-dept="영업1팀"]').getByTestId("dept-head").selectOption({ label: "박지훈 (영업1팀 사원)" });
    await expect(page.getByText("영업1팀 부서장을 변경했습니다")).toBeVisible();
    await emp.goto("/approvals/new?docs=doc-sales-weekly");
    await expect(emp.getByTestId("approver")).toContainText("박지훈");
    await emp.context().close();
  });

  test("[FE-12-5] 필수 항목 누락, 사번 중복 시 저장되지 않고 해당 칸에 오류가 표시된다", async ({ page }) => {
    await loginAs(page, "admin");
    const users = await api<{ empNo: string }[]>(page, "GET", "/admin/users");
    const dup = users.body[0].empNo;
    await page.goto("/admin/users");
    await expect(page.getByTestId("user-row").first()).toBeVisible();
    const count = await page.getByTestId("user-row").count();
    await page.getByTestId("open-new-user").click();
    const d = page.getByTestId("user-dialog");
    await d.getByTestId("user-save").click();
    for (const id of ["u-empNo", "u-loginId", "u-name", "u-deptId", "u-email"]) {
      await expect(d.locator(`#${id}`), id).toHaveAttribute("aria-invalid", "true");
    }
    await expect(d.getByText("필수 항목입니다").first()).toBeVisible();
    // 사번 중복 (서버 판정)
    await d.locator("#u-empNo").fill(dup);
    await d.locator("#u-loginId").fill("dupcheck");
    await d.locator("#u-name").fill("중복확인");
    await d.locator("#u-deptId").selectOption({ label: "영업1팀" });
    await d.locator("#u-email").fill("dup@msgas.co.kr");
    await d.getByTestId("user-save").click();
    await expect(d.locator("#u-empNo")).toHaveAttribute("aria-invalid", "true");
    await expect(d).toContainText("이미 등록된 사번입니다");
    await expect(d.locator("#u-name")).not.toHaveAttribute("aria-invalid", "true");
    await d.getByRole("button", { name: "취소" }).click();
    await expect(page.getByTestId("user-row")).toHaveCount(count);
  });
});

test.describe("FE-13 관리: 등급·분류·권한 정책", () => {
  test("[FE-13-1,2] 매트릭스 한 칸을 열람→없음으로 바꾸면 변경 요약·사유 입력 후 저장되고, 해당 부서 계정에서 그 문서가 사라진다", async ({ page, browser }) => {
    const hr = await newUserPage(browser, "hr01");
    await hr.goto("/docs/dept?folder=f-s1-report");
    await expect(hr.locator('[data-doc-id="doc-sales-weekly"]')).toBeVisible(); // 사내한 영업 문서: 열람 가능
    await loginAs(page, "admin");
    await page.goto("/admin/policy");
    const cell = page.getByLabel("인사총무팀 영업·거래처 사내한");
    await expect(cell).toHaveValue("VIEW");
    await cell.selectOption("NONE");
    await page.getByTestId("policy-save").click();
    const rv = page.getByTestId("policy-review");
    await expect(rv.getByTestId("policy-change")).toHaveCount(1);
    await expect(rv.getByTestId("policy-change")).toContainText("인사총무팀");
    await expect(rv.getByTestId("policy-change")).toContainText("영업·거래처");
    await expect(rv.getByTestId("policy-change")).toContainText("사내한");
    await expect(rv.getByTestId("policy-change")).toContainText("열람");
    await expect(rv.getByTestId("policy-change")).toContainText("없음");
    await rv.getByTestId("policy-confirm").click(); // 사유 없이
    await expect(rv).toContainText("변경 사유를 입력해 주세요");
    expect((await api<{ matrix: Record<string, Record<string, Record<string, string>>> }>(page, "GET", "/admin/policy")).body.matrix["dept:d-hr"]["c-sales"].INTERNAL).toBe("VIEW");
    await rv.locator("#policy-reason").fill("인사팀 영업자료 열람 제한");
    await rv.getByTestId("policy-confirm").click();
    await expect(rv).toHaveCount(0);
    await expect(page.getByText("정책을 저장했습니다")).toBeVisible();
    // 해당 부서 계정
    await hr.goto("/docs/dept?folder=f-s1-report");
    await expect(hr.locator('[data-doc-id="doc-sales-weekly"]')).toHaveCount(0);
    await hr.goto("/search?q=주간 업무 보고");
    await expect(hr.locator('[data-doc-id="doc-sales-weekly"]')).toHaveCount(0);
    await hr.context().close();
  });

  test("[FE-13-3] 문서가 들어 있는 분류는 삭제되지 않고 '사용 중지'만 가능하다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/policy");
    await page.getByRole("tab", { name: "업무 분류" }).click();
    const row = page.locator('[data-testid="category-row"][data-name="영업·거래처"]');
    await expect(row.getByTestId("category-delete")).toBeDisabled();
    await expect(row.getByTestId("category-delete")).toHaveAttribute("title", /삭제할 수 없습니다.*사용 중지/);
    const del = await api(page, "DELETE", "/admin/categories/c-sales");
    expect(del.status).toBe(409);
    await row.getByTestId("category-toggle").click();
    await expect(row).toContainText("사용 중지");
    await expect(row.getByTestId("category-toggle")).toHaveText("다시 사용");
    // 문서가 없는 새 분류는 삭제 가능
    await page.locator("#new-cat").fill("임시 분류");
    await page.getByRole("button", { name: "추가" }).click();
    const tmp = page.locator('[data-testid="category-row"][data-name="임시 분류"]');
    await expect(tmp.getByTestId("category-delete")).toBeEnabled();
    await tmp.getByTestId("category-delete").click();
    await expect(tmp).toHaveCount(0);
  });

  test("[FE-13-4] '이 사용자로 보기'에 사용자와 문서를 넣으면 가능/불가와 근거가 표시된다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/policy");
    await page.getByRole("tab", { name: "이 사용자로 보기" }).click();
    await page.locator("#ex-user").selectOption({ label: "김민준 (영업1팀 대리)" });
    await page.locator("#ex-doc").fill("급여");
    await page.getByTestId("doc-lookup").getByRole("button", { name: /2027 임원 급여 조정안/ }).click();
    await page.getByTestId("explain-run").click();
    await expect(page.getByTestId("explain-VIEW")).toHaveAttribute("data-allowed", "false");
    await expect(page.getByTestId("explain-VIEW")).toContainText("열람 불가");
    await expect(page.getByTestId("explain-reasons")).toContainText(/영업1팀|권한 매트릭스|매트릭스/);
    // 가능한 경우
    await page.locator("#ex-doc").fill("한빛산업.pdf");
    await page.getByTestId("doc-lookup").getByRole("button", { name: /LNG 공급 계약서_한빛산업/ }).click();
    await page.getByTestId("explain-run").click();
    await expect(page.getByTestId("explain-VIEW")).toHaveAttribute("data-allowed", "true");
    await expect(page.getByTestId("explain-EXPORT")).toHaveAttribute("data-allowed", "false");
    await expect(page.getByTestId("explain-reasons")).toContainText(/소유자|편집/);
    await expect(page.getByTestId("explain-reasons")).toContainText(/자격/);
  });

  test("[FE-13-5] 허용 확장자에서 하나를 빼면 업로드 화면에서 그 확장자가 거부된다", async ({ page, browser }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/policy");
    await page.getByRole("tab", { name: "업로드·보존" }).click();
    await page.getByRole("button", { name: "txt 빼기" }).click();
    await expect(page.getByTestId("ext-list")).not.toContainText(/\btxt\b/);
    await page.getByTestId("policy-save").click();
    await expect(page.getByTestId("policy-change")).toContainText("txt");
    await page.locator("#policy-reason").fill("텍스트 파일 업로드 금지");
    await page.getByTestId("policy-confirm").click();
    await expect(page.getByText("정책을 저장했습니다")).toBeVisible();
    const emp = await newUserPage(browser, "emp01");
    await emp.goto("/docs/dept?folder=f-s1-report");
    await emp.getByTestId("open-upload").click();
    await emp.getByTestId("file-input").setInputFiles([{ name: "메모.txt", mimeType: "text/plain", buffer: Buffer.from("x") }, { name: "보고.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") }]);
    const rej = emp.locator('[data-testid="picked-item"][data-rejected="true"]');
    await expect(rej).toHaveCount(1);
    await expect(rej).toContainText("메모.txt");
    await expect(rej.getByTestId("reject-reason")).toContainText("허용되지 않은 확장자");
    await emp.context().close();
  });
});

test.describe("FE-14 관리: 감사 로그", () => {
  test("[FE-14-1] 기간 + 사용자 + 행위 종류 조건으로 조회하면 조건에 맞는 기록만 표시된다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/audit");
    const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    await page.locator("#a-from").fill(from);
    await expect(page).toHaveURL(/from=/);
    await page.locator("#a-user").selectOption({ label: "김민준 (영업1팀)" });
    await expect(page).toHaveURL(/userId=u-emp01/);
    await page.locator("#a-action").selectOption({ label: "열람" });
    await expect(page).toHaveURL(/action=VIEW/);
    await expect(page.getByTestId("audit-table")).toHaveAttribute("aria-busy", "false");
    const total = Number((await page.getByTestId("audit-total").innerText()).replace(/\D/g, ""));
    expect(total).toBeGreaterThan(0);
    const rows = await page.getByTestId("audit-row").evaluateAll((els) => els.map((e) => [e.getAttribute("data-user"), e.getAttribute("data-action"), e.getAttribute("data-at")]));
    expect(rows.length).toBe(Math.min(50, total));
    for (const [u, a, at] of rows) {
      expect(u).toBe("u-emp01");
      expect(a).toBe("VIEW");
      expect(at! >= from).toBeTruthy();
    }
    // 전체 결과도 API로 확인
    const all = await api<{ items: { userId: string; action: string; at: string }[]; total: number }>(page, "GET", `/admin/audit?from=${from}&userId=u-emp01&action=VIEW&pageSize=200`);
    expect(all.body.total).toBe(total);
    expect(all.body.items.every((x) => x.userId === "u-emp01" && x.action === "VIEW" && x.at >= from)).toBeTruthy();
  });

  test("[FE-14-2] 로그 1만 건에서 쪽 넘김과 조건 변경이 끊김 없이 동작한다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/audit");
    const total = Number((await page.getByTestId("audit-total").innerText()).replace(/\D/g, ""));
    expect(total).toBeGreaterThanOrEqual(10000);
    const timings: number[] = [];
    const t = async (fn: () => Promise<unknown>) => {
      const s = Date.now();
      await fn();
      timings.push(Date.now() - s);
    };
    const firstAt = await page.getByTestId("audit-row").first().getAttribute("data-at");
    await t(async () => {
      await page.getByTestId("audit-next").click();
      await expect(page.getByTestId("audit-page")).toHaveText(/^2 \//);
      await expect(page.getByTestId("audit-row").first()).not.toHaveAttribute("data-at", firstAt!);
    });
    await t(async () => {
      await page.getByTestId("audit-last").click();
      await expect(page.getByTestId("audit-page")).toHaveText(/^(\d+) \/ \1$/);
    });
    await t(async () => {
      await page.getByTestId("audit-prev").click();
      await expect(page.getByTestId("audit-page")).not.toHaveText(/^(\d+) \/ \1$/);
    });
    await t(async () => {
      await page.locator("#a-result").selectOption("DENIED");
      await expect(page.getByTestId("audit-page")).toHaveText(/^1 \//);
      await expect(page.locator('[data-testid="audit-row"]').first()).toBeVisible();
    });
    await t(async () => {
      await page.locator("#a-grade").selectOption("CONFIDENTIAL");
      await expect(page).toHaveURL(/grade=CONFIDENTIAL/);
      await expect(page.getByTestId("audit-total").or(page.getByTestId("state-empty"))).toBeVisible();
    });
    expect(Math.max(...timings), `조작별 반영 시간 ${timings.join(", ")}ms`).toBeLessThan(1500);
  });

  test("[FE-14-3] 반출 기록에서 해당 결재 건과 대상 문서로 이동할 수 있다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/audit?action=EXPORT_REQUEST");
    const row = page.getByTestId("audit-row").filter({ has: page.getByTestId("audit-export-link") }).first();
    const exId = (await row.getByTestId("audit-export-link").innerText()).trim();
    await row.getByTestId("audit-export-link").click();
    await expect(page).toHaveURL(new RegExp(`/approvals/${exId}$`));
    await expect(page.getByTestId("export-doc").first()).toBeVisible();
    await page.goBack();
    const row2 = page.getByTestId("audit-row").filter({ has: page.getByTestId("audit-doc-link") }).first();
    const docId = await row2.getAttribute("data-target");
    await row2.getByTestId("audit-doc-link").click();
    await expect(page).toHaveURL(new RegExp(`/documents/${docId}$`));
    await expect(page.getByTestId("doc-title")).toBeVisible();
  });

  test("[FE-14-4] 내보내기를 실행하면 파일이 내려받아지고, 조회 조건과 같은 내용이 들어 있다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/audit?userId=u-emp02&action=DOWNLOAD");
    const total = Number((await page.getByTestId("audit-total").innerText()).replace(/\D/g, ""));
    const shown = await page.getByTestId("audit-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-at")));
    const dl = page.waitForEvent("download");
    await page.getByTestId("audit-export").click();
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(/^감사로그_.*\.csv$/);
    const text = fs.readFileSync((await d.path())!, "utf8").replace(/^﻿/, "");
    const lines = text.trim().split(/\r\n/);
    expect(lines[0]).toBe("일시,사용자,부서,접속 주소,행위,대상,등급,결과,내용");
    expect(lines.length - 1).toBe(total);
    for (const l of lines.slice(1)) {
      expect(l).toContain('"이서연"');
      expect(l).toContain('"다운로드"');
    }
    expect(lines.slice(1).map((l) => l.split(",")[0].replace(/"/g, ""))).toEqual(shown.slice(0, lines.length - 1));
    // 내보내기 자체도 기록됨
    const ex = await api<{ items: { action: string; detail: string }[] }>(page, "GET", "/admin/audit?action=AUDIT_EXPORT");
    expect(ex.body.items[0].detail).toContain(`${total}건`);
  });

  test("[FE-14-5] 화면 어디에도 로그 수정·삭제 기능이 없다", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/audit");
    await expect(page.getByTestId("audit-row").first()).toBeVisible();
    const buttons = await page.locator("main button, main a").allInnerTexts();
    expect(buttons.filter((b) => /수정|삭제|편집|지우기/.test(b))).toEqual([]);
    await expect(page.getByTestId("audit-table").locator("input, textarea, [contenteditable=true]")).toHaveCount(0);
    // API에도 수정·삭제 경로가 없음
    const id = await page.evaluate(async () => (await (await fetch("/api/admin/audit?pageSize=1")).json()).items[0].id);
    for (const m of ["PUT", "PATCH", "DELETE"]) {
      const r = await page.request.fetch(`/api/admin/audit/${id}`, { method: m, data: {} });
      expect(r.status(), m).toBe(404);
    }
  });

  test("[FE-14-6] 직원·부서장 계정으로는 이 화면에 접근할 수 없다", async ({ page }) => {
    for (const who of ["emp01", "mgr01"]) {
      await loginAs(page, who);
      await page.goto("/admin/audit");
      await expect(page.getByTestId("forbidden")).toBeVisible();
      await expect(page.getByTestId("audit-table")).toHaveCount(0);
      await expect(page.getByTestId("admin-nav")).toHaveCount(0);
      const r = await page.request.get("/api/admin/audit");
      expect(r.status()).toBe(403);
    }
  });
});
