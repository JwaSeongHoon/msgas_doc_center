// API 계약서(docs/API.md) 생성기
// - 주소·방식·권한·오류: mock 라우트 등록부(src/mocks/handlers/*.ts)에서 읽습니다.
// - 요청·응답 형식: 화면이 쓰는 단일 API 계층(src/lib/api/endpoints.ts)과 타입(src/lib/api/types.ts)에서 읽습니다.
// 실행: npm run docs:api   (계약서와 코드가 어긋나면 e2e/api-contract.spec.ts가 실패합니다)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

// ---------- 1) 라우트 등록부 ----------
const HANDLERS = ["auth", "uploads", "documents", "collab", "approvals", "admin"];
export function parseRoutes() {
  const out = [];
  for (const h of HANDLERS) {
    const src = read(`src/mocks/handlers/${h}.ts`);
    const re = /route\(\s*"(\w+)",\s*"([^"]+)"/g;
    const hits = [...src.matchAll(re)];
    hits.forEach((m, i) => {
      const seg = src.slice(m.index, i + 1 < hits.length ? hits[i + 1].index : src.length);
      const optM = seg.match(/\{\s*((?:auth|list|admin|allowPasswordChange):\s*(?:true|false)(?:,\s*(?:auth|list|admin|allowPasswordChange):\s*(?:true|false))*)\s*\}\s*,?\s*\)\s*;/);
      const opts = {};
      if (optM) for (const kv of optM[1].split(",")) {
        const [k, v] = kv.split(":").map((s) => s.trim());
        opts[k] = v === "true";
      }
      const errors = new Map();
      for (const e of seg.matchAll(/fail\(\s*(\d{3}),\s*"(\w+)",\s*[`"]([^`"]*)[`"]/g)) {
        const key = `${e[1]} ${e[2]}`;
        if (!errors.has(key)) errors.set(key, e[3].replace(/\$\{[^}]*\}/g, "…"));
      }
      if (/requireDoc\(|notFound\(|requireFolder\(|requireExport\(/.test(seg) && ![...errors.keys()].some((k) => k.startsWith("404"))) errors.set("404 NOT_FOUND", "대상이 없거나 볼 권한이 없음 (존재 여부 비노출)");
      out.push({ handler: h, method: m[1], path: m[2], opts, errors: [...errors.entries()] });
    });
  }
  return out;
}

// ---------- 2) API 계층 ----------
function balanced(src, start, open, close) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close && --depth === 0) return i;
  }
  return -1;
}
export function parseEndpoints() {
  const src = read("src/lib/api/endpoints.ts");
  const out = [];
  let idx = 0;
  while ((idx = src.indexOf("request", idx)) !== -1) {
    const after = src.slice(idx + 7);
    if (!/^\s*[<(]/.test(after) || /\bfunction\s*$|import \{\s*$/.test(src.slice(Math.max(0, idx - 20), idx))) {
      idx += 7;
      continue;
    }
    let p = idx + 7;
    let type = "";
    if (src[p] === "<") {
      const end = balanced(src, p, "<", ">");
      type = src.slice(p + 1, end).replace(/\s+/g, " ").trim();
      p = end + 1;
    }
    if (src[p] !== "(") {
      idx = p;
      continue;
    }
    const end = balanced(src, p, "(", ")");
    const args = src.slice(p + 1, end);
    const am = args.match(/^\s*"(\w+)",\s*([`"])([^`"]+)\2\s*(?:,\s*([\s\S]*))?$/);
    if (!am) {
      idx = end;
      continue;
    }
    const before = src.slice(0, idx);
    const fn = [...before.matchAll(/\n {4}(\w+):/g)].pop()?.[1];
    const group = [...before.matchAll(/\n {2}(\w+): \{/g)].pop()?.[1];
    const sig = [...before.matchAll(/\n {4}\w+: (\([^\n]*?\))(?::[^\n]*)? =>/g)].pop()?.[1] ?? "()";
    const extra = (am[4] ?? "").replace(/\s+/g, " ").trim();
    const body = extra.match(/body:\s*(.+?)(?:,\s*query:|\s*\}$)/)?.[1]?.trim();
    const query = extra.match(/query:\s*(.+?)\s*\}$/)?.[1]?.trim();
    out.push({
      name: `${group}.${fn}`,
      method: am[1],
      path: am[3].replace(/\$\{([^}]+)\}/g, (_, v) => `:${v.replace(/\W.*$/, "")}`),
      response: type || "{ ok: true }",
      body,
      query,
      args: sig,
    });
    idx = end;
  }
  return out;
}

/** 라우트 패턴(:param)이 화면 함수의 주소와 맞는지: 함수 주소의 변수는 아무 값으로 보고, 라우트의 변수는 아무 한 구간과 맞춥니다 */
export function matches(route, ep) {
  if (route.method !== ep.method) return false;
  const re = new RegExp("^" + route.path.replace(/:\w+/g, "[^/]+") + "$");
  return re.test(ep.path.replace(/:\w+/g, "x"));
}

// ---------- 3) 문서 ----------
const GROUP_TITLE = {
  auth: "인증·세션",
  uploads: "업로드",
  documents: "문서·폴더·버전·잠금·미리보기",
  collab: "공유·검색·홈·알림",
  approvals: "반출 결재·등급 변경 승인·대리 승인",
  admin: "관리(사용자·조직·정책·감사·자산·폐기)·휴지통·검토",
};

const RAW = {
  "/documents/:id/preview/pages/:n": "`image/svg+xml` 미리보기 한 쪽 그림(워터마크 포함). `PreviewResponse.pages[]`의 주소로 엽니다",
  "/exports/:id/preview/:docId/pages/:n": "`image/svg+xml` 반출 승인 대상(신청 시점 스냅샷) 문서의 한 쪽 그림",
  "/files/:token": "파일 본문(`Content-Disposition: attachment`). 토큰은 다운로드 표(`DownloadTicket.url`)로만 얻으며 짧은 시간 1회용",
  "/admin/audit/export": "`text/csv; charset=utf-8`(BOM 포함). 쿼리 조건은 `GET /admin/audit`과 같고 쪽 구분 없이 전체. 내보내기 자체가 `AUDIT_EXPORT`로 기록됨",
};

export function render() {
  const routes = parseRoutes();
  const eps = parseEndpoints();
  const types = read("src/lib/api/types.ts");
  const L = [];
  L.push("# MS GAS 문서 센터 API 계약서");
  L.push("");
  L.push("> 이 문서는 `frontend/scripts/gen-api-doc.mjs`가 코드에서 생성합니다(`npm run docs:api`). 손으로 고치지 마세요.");
  L.push("> 주소·방식·권한·오류는 mock 라우트 등록부(`src/mocks/handlers/*.ts`), 요청·응답 형식은 화면이 쓰는 단일 API 계층(`src/lib/api/endpoints.ts`)과 타입(`src/lib/api/types.ts`, 아래 부록)에서 읽습니다.");
  L.push("> `e2e/api-contract.spec.ts`가 이 문서와 코드가 일치하는지 검사합니다. 백엔드(Part B)는 이 계약을 그대로 구현합니다.");
  L.push("");
  L.push("## 1. 공통 규칙");
  L.push("");
  L.push("- **기본 주소**: `/api`. 화면은 같은 출처의 `/api/*`만 호출합니다. 실제 서버 전환은 `NEXT_PUBLIC_API_MODE=real`, `API_ORIGIN=<백엔드 주소>` 설정만으로 이루어집니다(Next.js rewrites가 `/api/*`를 백엔드로 넘김).");
  L.push("- **형식**: 요청·응답 본문은 JSON(UTF-8). 예외: 업로드 조각(`PUT /uploads/:id/chunks/:index`, `application/octet-stream`), 파일 내려받기(`GET /files/:token`), 미리보기 쪽 그림(`.../pages/:n`, `image/svg+xml`), 감사 로그 내보내기(`text/csv`).");
  L.push("- **인증**: 로그인 성공 시 `msdc_session` 쿠키(HttpOnly, SameSite=Lax)를 발급합니다. 아래 표의 권한이 `공개`가 아닌 API는 모두 이 쿠키가 필요합니다.");
  L.push("- **세션 만료**: 마지막 요청 후 정책의 `sessionTimeoutMin`(기본 30분)이 지나면 `401 SESSION_EXPIRED`. 쿠키가 없거나 무효면 `401 UNAUTHENTICATED`.");
  L.push("- **최초 비밀번호 변경**: 변경 전 계정은 `allowPasswordChange` 표시된 API 외에는 `403 PASSWORD_CHANGE_REQUIRED`.");
  L.push("- **권한 판정**: 최종 판정은 서버가 합니다. 볼 권한이 없는 문서·폴더는 **존재 여부를 드러내지 않도록 `404 NOT_FOUND`** 로 응답합니다. 관리 API를 관리자가 아닌 계정이 부르면 `403 FORBIDDEN`.");
  L.push("- **목록 API**: 권한 열의 `목록` 표시는 목록 API입니다(개발용 mock 시나리오 '빈 목록·오류·지연'이 적용되는 대상). 쪽 단위 응답은 `Page<T> = { items, total, page, pageSize }`.");
  L.push("- **날짜**: ISO 8601 문자열(UTC). 요청의 날짜 조건은 `YYYY-MM-DD`.");
  L.push("");
  L.push("### 오류 형식");
  L.push("");
  L.push("```json");
  L.push('{ "error": { "code": "VALIDATION", "message": "입력값을 확인해 주세요", "details": { "errors": [{ "field": "empNo", "message": "이미 등록된 사번입니다" }] } } }');
  L.push("```");
  L.push("");
  L.push("- `message`는 사용자에게 그대로 보여 줄 수 있는 한국어 문장입니다.");
  L.push("- 칸별 오류는 `details.field`(한 칸) 또는 `details.errors[]`(여러 칸)로 줍니다. 화면은 이것으로 해당 입력칸에 오류를 표시합니다.");
  L.push("");
  L.push("| 상태 | code | 뜻 |");
  L.push("|---|---|---|");
  for (const [s, c, d] of [
    [400, "VALIDATION", "입력값 오류(칸별 오류 포함)"],
    [401, "UNAUTHENTICATED", "로그인 필요"],
    [401, "SESSION_EXPIRED", "세션 만료(유휴 시간 초과)"],
    [401, "INVALID_CREDENTIALS", "아이디 또는 비밀번호 불일치(원인 구분 없음)"],
    [403, "PASSWORD_CHANGE_REQUIRED", "최초 비밀번호 변경 필요"],
    [403, "FORBIDDEN", "권한 없음(관리 API 등)"],
    [403, "POLICY_DENIED", "등급 정책상 불가(공유·다운로드·반출 자격 등). `details`에 사유"],
    [404, "NOT_FOUND", "없음 또는 볼 권한 없음(존재 여부 비노출)"],
    [409, "CONFLICT", "같은 이름, 중복, 상태 충돌"],
    [409, "LOCKED", "다른 사람이 편집 중(잠금)"],
    [409, "RETENTION", "보존 기한이 남아 완전 삭제·폐기 불가. `details.retentionUntil`"],
    [409, "LEGAL_HOLD", "법정 보존 대상이라 삭제 불가"],
    [500, "INTERNAL", "서버 오류"],
  ])
    L.push(`| ${s} | \`${c}\` | ${d} |`);
  L.push("");
  L.push("## 2. 엔드포인트");
  L.push("");
  L.push("권한: `공개`(로그인 불필요) · `로그인` · `관리자` · `목록`(목록 API) · `비번변경 전 허용`. 요청·응답의 타입 이름은 부록(타입 정의)을 보세요.");
  L.push("");
  const used = new Set();
  for (const h of HANDLERS) {
    L.push(`### 2.${HANDLERS.indexOf(h) + 1} ${GROUP_TITLE[h]}`);
    L.push("");
    for (const r of routes.filter((x) => x.handler === h && !x.path.startsWith("/dev/"))) {
      const list = eps.filter((e) => matches(r, e));
      list.forEach((e) => used.add(e.name));
      const perm = [r.opts.auth === false ? "공개" : r.opts.admin ? "관리자" : "로그인", r.opts.list && "목록", r.opts.allowPasswordChange && "비번변경 전 허용"].filter(Boolean).join(" · ");
      L.push(`#### \`${r.method} /api${r.path}\``);
      L.push("");
      L.push(`- 권한: ${perm}`);
      for (const ep of list) {
        L.push(`- 화면 함수: \`api.${ep.name}${ep.args}\`${list.length > 1 ? ` (\`${ep.path}\`)` : ""}`);
        if (ep.query) L.push(`- 쿼리: \`${ep.query}\``);
        if (ep.body) L.push(`- 요청 본문: \`${ep.body}\``);
        L.push(`- 응답 200: \`${ep.response}\``);
      }
      if (!list.length) {
        L.push(`- 화면 함수: 없음 (브라우저가 직접 여는 주소)`);
        if (RAW[r.path]) L.push(`- 응답 200: ${RAW[r.path]}`);
      }
      if (r.errors.length) L.push(`- 오류: ${r.errors.map(([k, m]) => `\`${k}\` ${m}`).join(" / ")}`);
      L.push("");
    }
  }
  const devRoutes = routes.filter((x) => x.path.startsWith("/dev/"));
  L.push("### 2.7 개발·시연 전용 (mock에서만 제공, 실제 서버에서는 구현하지 않음)");
  L.push("");
  L.push("| 방식 | 주소 | 용도 |");
  L.push("|---|---|---|");
  const DEV = {
    "/dev/reset": "mock 데이터 초기화",
    "/dev/users": "전환 가능한 mock 사용자 목록",
    "/dev/switch-user": "mock 사용자 전환",
    "/dev/expire-session": "세션 만료 재현",
    "/dev/scenario": "목록 API 응답 시나리오(normal·empty·error·slow)",
    "/dev/storage": "스토리지 용량 변경(사용률 경고 재현)",
    "/dev/time-travel": "공유·반출 기한을 과거로(만료 재현)",
  };
  for (const r of devRoutes) L.push(`| ${r.method} | \`/api${r.path}\` | ${DEV[r.path] ?? ""} |`);
  L.push("");
  const unused = eps.filter((e) => !used.has(e.name) && !e.path.startsWith("/dev/"));
  if (unused.length) {
    L.push("> 경고: 등록부에 없는 화면 함수: " + unused.map((e) => `${e.name} ${e.method} ${e.path}`).join(", "));
    L.push("");
  }
  L.push("## 부록. 타입 정의 (`src/lib/api/types.ts` 원문)");
  L.push("");
  L.push("```ts");
  L.push(types.trimEnd());
  L.push("```");
  L.push("");
  return { md: L.join("\n"), routes, eps, unused };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { md, routes, eps, unused } = render();
  const out = path.resolve(root, "../docs/API.md");
  fs.writeFileSync(out, md);
  console.log(`routes=${routes.length} endpoints=${eps.length} unused=${unused.length} → ${out}`);
  if (unused.length) console.log(unused);
}
