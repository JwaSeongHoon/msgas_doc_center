import { expect, test, request as pwRequest } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PW, api, loginAs, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

const txt = (name: string, content: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(content, "utf8") });

test.describe("FE-04 문서 업로드", () => {
  test("[FE-04-1] 파일 10개를 끌어다 놓으면 각 파일의 진행률이 표시되고 완료 후 목록에 나타난다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-report");
    await page.getByTestId("open-upload").click();
    const dt = await page.evaluateHandle(() => {
      const d = new DataTransfer();
      for (let i = 1; i <= 10; i++) d.items.add(new File([`드롭 업로드 테스트 ${i}\n`.repeat(2000 * i)], `드롭파일_${String(i).padStart(2, "0")}.txt`, { type: "text/plain" }));
      return d;
    });
    await page.getByTestId("dropzone").dispatchEvent("drop", { dataTransfer: dt });
    await expect(page.getByTestId("picked-item")).toHaveCount(10);
    await page.getByTestId("upload-start").click();
    const items = page.getByTestId("upload-item");
    await expect(items).toHaveCount(10);
    for (let i = 0; i < 10; i++) await expect(items.nth(i).getByRole("progressbar")).toBeVisible();
    // 진행 중인 상태가 실제로 관찰되는지 (진행률 % 표시)
    await expect(page.getByTestId("upload-panel")).toContainText(/%|대기/);
    await expect(page.locator('[data-testid="upload-item"][data-status="done"]')).toHaveCount(10, { timeout: 30_000 });
    for (let i = 1; i <= 10; i++) await expect(page.locator(`[data-doc-name="드롭파일_${String(i).padStart(2, "0")}.txt"]`)).toBeVisible();
  });

  test("[FE-04-2] 하위 폴더가 있는 폴더를 올리면 같은 구조로 만들어진다", async ({ page }) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "msdc-"));
    const top = path.join(root, "현장점검");
    fs.mkdirSync(path.join(top, "1월", "A동"), { recursive: true });
    fs.mkdirSync(path.join(top, "2월"), { recursive: true });
    fs.writeFileSync(path.join(top, "개요.txt"), "점검 개요");
    fs.writeFileSync(path.join(top, "1월", "점검표.txt"), "1월 점검표");
    fs.writeFileSync(path.join(top, "1월", "A동", "사진설명.txt"), "A동 사진 설명");
    fs.writeFileSync(path.join(top, "2월", "점검표.txt"), "2월 점검표");
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-report");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("dir-input").setInputFiles(top);
    await expect(page.getByTestId("picked-item")).toHaveCount(4);
    await page.getByTestId("upload-start").click();
    await expect(page.locator('[data-testid="upload-item"][data-status="done"]')).toHaveCount(4, { timeout: 20_000 });
    await page.getByTestId("folder-row").filter({ hasText: "현장점검" }).getByTestId("folder-link").click();
    await expect(page.locator('[data-doc-name="개요.txt"]')).toBeVisible();
    await expect(page.getByTestId("folder-row").filter({ hasText: "1월" })).toBeVisible();
    await expect(page.getByTestId("folder-row").filter({ hasText: "2월" })).toBeVisible();
    await page.getByTestId("folder-row").filter({ hasText: "1월" }).getByTestId("folder-link").click();
    await expect(page.locator('[data-doc-name="점검표.txt"]')).toBeVisible();
    await page.getByTestId("folder-row").filter({ hasText: "A동" }).getByTestId("folder-link").click();
    await expect(page.locator('[data-doc-name="사진설명.txt"]')).toBeVisible();
    await expect(page.getByTestId("breadcrumb")).toContainText("영업 보고");
    await expect(page.getByTestId("breadcrumb")).toContainText("현장점검");
    await expect(page.getByTestId("breadcrumb")).toContainText("1월");
    await expect(page.getByTestId("breadcrumb")).toContainText("A동");
  });

  test("[FE-04-3] 등급을 지정하지 않은 상태에서는 업로드 시작 버튼이 비활성이다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/my?folder=f-my-u-emp01-work"); // 기본 등급이 없는 폴더
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([txt("등급미지정.txt", "내용")]);
    await expect(page.getByTestId("picked-item")).toHaveCount(1);
    await expect(page.locator("#up-grade")).toHaveValue("");
    await expect(page.getByTestId("upload-start")).toBeDisabled();
    await page.locator("#up-cat").selectOption({ label: "영업·거래처" });
    await expect(page.getByTestId("upload-start")).toBeDisabled(); // 분류만으로는 불가
    await page.locator("#up-grade").selectOption({ label: "사내한" });
    await expect(page.getByTestId("upload-start")).toBeEnabled();
  });

  test("[FE-04-4] 업로드 중 다른 메뉴로 이동해도 진행 상태 표시가 유지된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-report");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([{ name: "대용량자료.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(5 * 1024 * 1024, 7) }]);
    await page.getByTestId("upload-start").click();
    const item = page.locator('[data-testid="upload-item"][data-name="대용량자료.pdf"]');
    await expect(item).toHaveAttribute("data-status", "uploading");
    await page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "홈" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("upload-panel")).toBeVisible();
    await expect(item).toHaveAttribute("data-status", "uploading");
    await page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "전사 문서" }).click();
    await expect(page.getByTestId("upload-panel")).toBeVisible();
    await expect(item).toHaveAttribute("data-status", "done", { timeout: 30_000 });
  });

  test("[FE-04-5] 실패한 항목(mock으로 재현)에 실패 사유와 재시도 버튼이 표시되고, 재시도하면 성공 처리된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-report");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([txt("fail_보고서.txt", "실패 재현용")]);
    await page.getByTestId("upload-start").click();
    const item = page.locator('[data-testid="upload-item"][data-name="fail_보고서.txt"]');
    await expect(item).toHaveAttribute("data-status", "error");
    await expect(item.getByTestId("upload-error")).toContainText("저장소 쓰기에 실패");
    await item.getByRole("button", { name: "재시도" }).click();
    await expect(item).toHaveAttribute("data-status", "done");
    await expect(page.locator('[data-doc-name="fail_보고서.txt"]')).toBeVisible();
  });

  test("[FE-04-6] 같은 이름의 파일을 올리면 세 가지 선택지가 나오고, '새 버전'을 고르면 버전 번호가 1 올라간다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-sales-memo");
    await expect(page.getByTestId("doc-title")).toHaveText("거래처 통화 메모.txt");
    await expect(page.getByText("v1", { exact: true })).toBeVisible();
    await page.goto("/docs/my?folder=f-my-u-emp01-work");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([txt("거래처 통화 메모.txt", "수정된 통화 메모\n- 한빛산업: 공급량 확정")]);
    await page.locator("#up-grade").selectOption({ label: "사내한" });
    await page.locator("#up-cat").selectOption({ label: "영업·거래처" });
    await page.getByTestId("upload-start").click();
    const conflict = page.getByTestId("conflict-item");
    await expect(conflict).toBeVisible();
    await expect(conflict.getByRole("radio")).toHaveCount(3);
    await expect(conflict.getByLabel("새 버전으로 올리기")).toBeVisible();
    await expect(conflict.getByLabel("다른 이름으로 올리기")).toBeVisible();
    await expect(conflict.getByLabel("건너뛰기")).toBeVisible();
    await conflict.getByLabel("새 버전으로 올리기").check();
    await page.getByTestId("upload-continue").click();
    await expect(page.locator('[data-testid="upload-item"][data-name="거래처 통화 메모.txt"]')).toHaveAttribute("data-status", "done");
    await expect(page.getByTestId("upload-panel")).toContainText("새 버전 v2 등록");
    await page.goto("/documents/doc-sales-memo");
    await expect(page.getByText("v2", { exact: true })).toBeVisible();
  });

  test("[FE-04 요구] 내용이 같은 파일이 이미 있으면 중복임을 알려 준다", async ({ page }) => {
    await loginAs(page, "emp01");
    // 먼저 하나 올리고, 같은 내용을 다른 이름으로 다시 올림
    await page.goto("/docs/dept?folder=f-s1-report");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([txt("원본.txt", "중복 확인용 동일 내용 12345")]);
    await page.getByTestId("upload-start").click();
    await expect(page.locator('[data-testid="upload-item"][data-name="원본.txt"]')).toHaveAttribute("data-status", "done");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([txt("사본.txt", "중복 확인용 동일 내용 12345")]);
    await page.getByTestId("upload-start").click();
    await expect(page.getByTestId("duplicate-warning")).toContainText("원본.txt");
  });

  test("[FE-04-7] 허용되지 않은 확장자와 크기 초과 파일은 목록에 넣는 시점에 거부 사유가 표시된다", async ({ page, baseURL }) => {
    // 관리자 정책: 최대 크기 1MB로 낮춤 (mock 정책 API)
    const admin = await pwRequest.newContext({ baseURL });
    await admin.post("/api/auth/login", { data: { loginId: "admin", password: PW } });
    const pol = await (await admin.get("/api/admin/policy")).json();
    const r = await admin.put("/api/admin/policy", { data: { policy: { ...pol, maxFileSizeMB: 1 }, reason: "테스트: 크기 제한" } });
    expect(r.ok()).toBeTruthy();
    await loginAs(page, "emp01");
    await page.goto("/docs/dept?folder=f-s1-report");
    await page.getByTestId("open-upload").click();
    await page.getByTestId("file-input").setInputFiles([
      { name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ....") },
      { name: "큰파일.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(2 * 1024 * 1024, 1) },
      txt("정상.txt", "정상 파일"),
    ]);
    const rejected = page.locator('[data-testid="picked-item"][data-rejected="true"]');
    await expect(rejected).toHaveCount(2);
    await expect(rejected.filter({ hasText: "setup.exe" }).getByTestId("reject-reason")).toContainText("허용되지 않은 확장자");
    await expect(rejected.filter({ hasText: "큰파일.pdf" }).getByTestId("reject-reason")).toContainText("최대 크기");
    await expect(page.getByTestId("upload-start")).toHaveText(/업로드 시작 \(1\)/);
    await admin.dispose();
  });
});

test.describe("FE-05 문서 상세, 미리보기, 버전", () => {
  test("[FE-05-1] PDF, HWP, DOCX, XLSX, PPTX, 이미지 mock 문서가 각각 미리보기로 열린다", async ({ page }) => {
    await loginAs(page, "emp01");
    const docs = {
      PDF: "doc-contract-hanbit",
      HWP: "doc-hwp-plan",
      DOCX: "doc-docx",
      XLSX: "doc-sales-pipeline",
      PPTX: "doc-sales-pt",
      PNG: "doc-site-photo",
      JPG: "doc-jpg",
    };
    for (const [kind, id] of Object.entries(docs)) {
      await page.goto(`/documents/${id}`);
      const img = page.getByTestId("preview-page").first();
      await expect(img, kind).toBeVisible();
      await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth), { message: `${kind} 이미지 로드` }).toBeGreaterThan(0);
    }
  });

  test("[FE-05-2] 미리보기를 지원하지 않는 형식은 안내 문구와 다운로드 버튼(권한이 있을 때)이 표시된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-unsupported");
    await expect(page.getByTestId("preview-unsupported")).toContainText("미리보기를 지원하지 않는 형식");
    await expect(page.getByTestId("preview-download")).toBeVisible();
    const dl = page.waitForEvent("download");
    await page.getByTestId("preview-download").click();
    expect((await dl).suggestedFilename()).toBe("충전소 배관 도면.dwg");
  });

  test("[FE-05-3] 버전 3개가 있는 문서에서 2번 버전으로 되돌리면 4번 버전이 새로 생기고 내용은 2번과 같다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-contract-hanbit");
    await page.getByRole("tab", { name: "버전" }).click();
    await expect(page.getByTestId("version-row")).toHaveCount(3);
    await page.getByTestId("restore-2").click();
    await page.getByTestId("confirm-ok").click();
    await expect(page.getByTestId("version-row")).toHaveCount(4);
    await expect(page.locator('[data-testid="version-row"][data-version="4"]')).toContainText("2번 버전으로 되돌림");
    const { body } = await api<{ no: number; contentHash: string }[]>(page, "GET", "/documents/doc-contract-hanbit/versions");
    const v = Object.fromEntries(body.map((x) => [x.no, x.contentHash]));
    expect(v[4]).toBe(v[2]);
    expect(v[4]).not.toBe(v[3]);
    // 내려받은 내용도 같음
    const t2 = await api<{ url: string }>(page, "POST", "/documents/doc-contract-hanbit/download", { version: 2 });
    const t4 = await api<{ url: string }>(page, "POST", "/documents/doc-contract-hanbit/download", { version: 4 });
    expect(await (await page.request.get(t4.body.url)).text()).toBe(await (await page.request.get(t2.body.url)).text());
  });

  test("[FE-05-4] 다운로드 권한이 없는 계정에서는 다운로드 버튼이 보이지 않고 미리보기만 된다", async ({ page }) => {
    await loginAs(page, "emp04"); // 영업2팀: 영업 대외비 '열람'만 가능
    await page.goto("/documents/doc-contract-hanbit");
    await expect(page.getByTestId("doc-title")).toBeVisible();
    await expect(page.getByTestId("preview-page").first()).toBeVisible();
    await expect(page.getByTestId("btn-download")).toHaveCount(0);
    await expect(page.getByTestId("restrictions")).toContainText("미리보기만 가능");
    await page.getByRole("tab", { name: "버전" }).click();
    await expect(page.getByTestId("version-row").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "내려받기" })).toHaveCount(0);
  });

  test("[FE-05-5] 문서 상세 주소를 복사해 권한 없는 계정으로 열면 '문서를 찾을 수 없음'이 표시된다(존재 여부 비노출)", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-hr-salary"); // 존재하지만 권한 없음
    await expect(page.getByTestId("doc-not-found")).toContainText("문서를 찾을 수 없습니다");
    const noPerm = await page.getByTestId("doc-not-found").innerText();
    await page.goto("/documents/doc-does-not-exist"); // 존재하지 않음
    await expect(page.getByTestId("doc-not-found")).toBeVisible();
    expect(await page.getByTestId("doc-not-found").innerText()).toBe(noPerm);
  });

  test("[FE-05-6] 활동 내역에 mock 기록이 시간 역순으로 표시된다", async ({ page }) => {
    await loginAs(page, "emp01");
    await page.goto("/documents/doc-contract-hanbit");
    await page.getByRole("tab", { name: "활동 내역" }).click();
    const rows = page.getByTestId("activity-row");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(4);
    const ats = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-at")!));
    expect(ats).toEqual([...ats].sort().reverse());
  });
});
