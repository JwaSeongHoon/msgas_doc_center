import { expect, test, type Browser, type Page } from "@playwright/test";
import { newUserPage, resetDb } from "./helpers";

test.beforeEach(async ({ request }) => resetDb(request));

type Flow = { role: string; who: string; folder: string; category: string; shareTo: string; approver: string; approverName: string };
const FLOWS: Flow[] = [
  { role: "직원", who: "emp02", folder: "/docs/dept?folder=f-s1-report", category: "영업·거래처", shareTo: "김민준", approver: "mgr01", approverName: "최영호" },
  { role: "부서장", who: "mgr01", folder: "/docs/dept?folder=f-s1-report", category: "영업·거래처", shareTo: "이서연", approver: "saleshead", approverName: "강태식" },
  { role: "관리자", who: "admin", folder: "/docs/dept?folder=f-dept-d-sec", category: "일반 행정", shareTo: "오정민", approver: "mgmthead", approverName: "서경훈" },
];

async function run(browser: Browser, f: Flow) {
  const p = await newUserPage(browser, f.who);
  const word = `흐름검증${f.who}${Date.now() % 100000}`;
  const name = `${f.role} 시연 문서.txt`;
  // 1) 업로드
  await p.goto(f.folder);
  await p.getByTestId("open-upload").click();
  await p.getByTestId("file-input").setInputFiles([{ name, mimeType: "text/plain", buffer: Buffer.from(`${f.role} 흐름 시연 문서\n고유어 ${word}\n공급 조건 정리`, "utf8") }]);
  await p.locator("#up-grade").selectOption("INTERNAL");
  await p.locator("#up-cat").selectOption({ label: f.category });
  await p.getByTestId("upload-start").click();
  await expect(p.locator(`[data-testid="upload-item"][data-name="${name}"]`)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
  const row = p.locator(`[data-testid="doc-row"][data-doc-name="${name}"]`);
  await expect(row).toBeVisible();
  const docId = (await row.getAttribute("data-doc-id"))!;
  // 2) 등급 지정 (사내한 → 대외비)
  await p.goto(`/documents/${docId}`);
  await p.getByTestId("btn-classify").click();
  await p.locator("#cls-grade").selectOption("CONFIDENTIAL");
  await p.getByTestId("classify-submit").click();
  await expect(p.getByTestId("doc-title").locator("..").locator('[data-grade="CONFIDENTIAL"]')).toBeVisible();
  // 3) 검색 (본문의 고유어)
  await p.locator("#global-search").fill(word);
  await p.locator("#global-search").press("Enter");
  const hit = p.locator(`[data-testid="result-item"][data-doc-id="${docId}"]`);
  await expect(hit).toBeVisible();
  await expect(hit.getByTestId("snippet").getByTestId("hit")).toHaveText(word);
  await hit.getByRole("link").click();
  await expect(p).toHaveURL(new RegExp(`/documents/${docId}$`));
  // 4) 공유 (같은 부서 동료에게 열람)
  await p.getByTestId("btn-share").click();
  await p.locator("#share-user").fill(f.shareTo);
  await p.getByTestId("user-results").getByRole("button", { name: new RegExp(f.shareTo) }).first().click();
  await p.getByTestId("share-submit").click();
  await expect(p.getByTestId("current-shares")).toContainText(f.shareTo);
  await p.keyboard.press("Escape");
  // 5) 반출 신청
  await p.getByTestId("btn-export").click();
  await expect(p).toHaveURL(new RegExp(`/approvals/new\\?docs=${docId}`));
  await expect(p.getByTestId("approver")).toContainText(f.approverName);
  await p.locator("#ex-recipient").fill("거래처 담당자");
  await p.locator("#ex-method").selectOption("이메일 첨부");
  await p.locator("#ex-purpose").fill("시연");
  await p.locator("#ex-reason").fill("전체 흐름 시연");
  await p.getByTestId("export-submit").click();
  await expect(p).toHaveURL(/\/approvals\/ex-[\w-]+$/);
  const exId = p.url().split("/").pop()!;
  await expect(p.getByTestId("export-status")).toHaveText("부서장 승인 대기");
  // 6) 승인
  const a = await newUserPage(browser, f.approver);
  await a.goto("/approvals?tab=todo");
  await a.locator(`[data-testid="export-row"][data-id="${exId}"]`).click();
  await a.getByTestId("btn-approve").click();
  await expect(a.getByTestId("export-status")).toHaveText("승인");
  await p.reload();
  await expect(p.getByTestId("export-status")).toHaveText("승인");
  const dl = p.waitForEvent("download");
  await p.getByTestId("export-download").first().click();
  expect((await dl).suggestedFilename()).toBe(name);
  // 7) 감사 로그 확인 (관리자)
  const adm: Page = f.who === "admin" ? p : await newUserPage(browser, "admin");
  await adm.goto(`/admin/audit?docId=${docId}`);
  await expect(adm.getByTestId("audit-table")).toHaveAttribute("aria-busy", "false");
  const acts = await adm.getByTestId("audit-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-action")));
  for (const need of ["UPLOAD", "GRADE_CHANGE", "VIEW", "SHARE", "EXPORT_REQUEST", "EXPORT_APPROVE", "EXPORT_DOWNLOAD"]) expect(acts, `${f.role}: ${need}`).toContain(need);
  await adm.locator('[data-testid="audit-row"][data-action="EXPORT_APPROVE"]').getByTestId("audit-export-link").click();
  await expect(adm).toHaveURL(new RegExp(`/approvals/${exId}$`));
  for (const x of new Set([p, a, adm])) await x.context().close();
}

for (const f of FLOWS) {
  test(`[FE 종료] ${f.role}(${f.who}) 업로드 → 등급 지정 → 검색 → 공유 → 반출 신청 → 승인 → 감사 로그 확인`, async ({ browser }) => {
    await run(browser, f);
  });
}
