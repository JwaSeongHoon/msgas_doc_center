import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// FE 단계 종료 조건: 화면에서 사용한 모든 API의 주소·요청·응답·오류 형식이 API 계약서(docs/API.md)로 정리되었다.
test("[FE 종료] API 계약서가 화면의 API 계층·mock 라우트와 일치한다", async ({ request }) => {
  const gen = await import(pathToFileURL(path.resolve(__dirname, "../scripts/gen-api-doc.mjs")).href);
  const { md, routes, eps, unused } = gen.render();
  // 1) 문서가 최신 코드에서 생성된 그대로다
  const doc = fs.readFileSync(path.resolve(__dirname, "../../docs/API.md"), "utf8");
  expect(doc === md, "docs/API.md가 코드와 다릅니다. npm run docs:api 로 다시 생성하세요").toBeTruthy();
  // 2) 화면이 쓰는 모든 API 함수가 등록된 라우트에 대응한다
  expect(unused).toEqual([]);
  expect(eps.length).toBeGreaterThan(90);
  // 3) 실제 서버 전환 대상(개발용 제외)의 모든 라우트가 문서에 있다
  for (const r of routes.filter((x: { path: string }) => !x.path.startsWith("/dev/"))) {
    expect(doc, `${r.method} ${r.path}`).toContain(`#### \`${r.method} /api${r.path}\``);
  }
  // 4) 문서의 오류 형식이 실제 응답과 같다
  const r = await request.get("/api/documents/doc-hr-salary");
  expect(r.status()).toBe(401);
  const body = await r.json();
  expect(Object.keys(body)).toEqual(["error"]);
  expect(typeof body.error.code).toBe("string");
  expect(typeof body.error.message).toBe("string");
  expect(doc).toContain(`\`${body.error.code}\``);
});
