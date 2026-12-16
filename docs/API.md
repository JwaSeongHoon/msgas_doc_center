# MS GAS 문서 센터 API 계약서

> 이 문서는 `frontend/scripts/gen-api-doc.mjs`가 코드에서 생성합니다(`npm run docs:api`). 손으로 고치지 마세요.
> 주소·방식·권한·오류는 mock 라우트 등록부(`src/mocks/handlers/*.ts`), 요청·응답 형식은 화면이 쓰는 단일 API 계층(`src/lib/api/endpoints.ts`)과 타입(`src/lib/api/types.ts`, 아래 부록)에서 읽습니다.
> `e2e/api-contract.spec.ts`가 이 문서와 코드가 일치하는지 검사합니다. 백엔드(Part B)는 이 계약을 그대로 구현합니다.

## 1. 공통 규칙

- **기본 주소**: `/api`. 화면은 같은 출처의 `/api/*`만 호출합니다. 실제 서버 전환은 `NEXT_PUBLIC_API_MODE=real`, `API_ORIGIN=<백엔드 주소>` 설정만으로 이루어집니다(Next.js rewrites가 `/api/*`를 백엔드로 넘김).
- **형식**: 요청·응답 본문은 JSON(UTF-8). 예외: 업로드 조각(`PUT /uploads/:id/chunks/:index`, `application/octet-stream`), 파일 내려받기(`GET /files/:token`), 미리보기 쪽 그림(`.../pages/:n`, `image/svg+xml`), 감사 로그 내보내기(`text/csv`).
- **인증**: 로그인 성공 시 `msdc_session` 쿠키(HttpOnly, SameSite=Lax)를 발급합니다. 아래 표의 권한이 `공개`가 아닌 API는 모두 이 쿠키가 필요합니다.
- **세션 만료**: 마지막 요청 후 정책의 `sessionTimeoutMin`(기본 30분)이 지나면 `401 SESSION_EXPIRED`. 쿠키가 없거나 무효면 `401 UNAUTHENTICATED`.
- **최초 비밀번호 변경**: 변경 전 계정은 `allowPasswordChange` 표시된 API 외에는 `403 PASSWORD_CHANGE_REQUIRED`.
- **권한 판정**: 최종 판정은 서버가 합니다. 볼 권한이 없는 문서·폴더는 **존재 여부를 드러내지 않도록 `404 NOT_FOUND`** 로 응답합니다. 관리 API를 관리자가 아닌 계정이 부르면 `403 FORBIDDEN`.
- **목록 API**: 권한 열의 `목록` 표시는 목록 API입니다(개발용 mock 시나리오 '빈 목록·오류·지연'이 적용되는 대상). 쪽 단위 응답은 `Page<T> = { items, total, page, pageSize }`.
- **날짜**: ISO 8601 문자열(UTC). 요청의 날짜 조건은 `YYYY-MM-DD`.

### 오류 형식

```json
{ "error": { "code": "VALIDATION", "message": "입력값을 확인해 주세요", "details": { "errors": [{ "field": "empNo", "message": "이미 등록된 사번입니다" }] } } }
```

- `message`는 사용자에게 그대로 보여 줄 수 있는 한국어 문장입니다.
- 칸별 오류는 `details.field`(한 칸) 또는 `details.errors[]`(여러 칸)로 줍니다. 화면은 이것으로 해당 입력칸에 오류를 표시합니다.

| 상태 | code | 뜻 |
|---|---|---|
| 400 | `VALIDATION` | 입력값 오류(칸별 오류 포함) |
| 401 | `UNAUTHENTICATED` | 로그인 필요 |
| 401 | `SESSION_EXPIRED` | 세션 만료(유휴 시간 초과) |
| 401 | `INVALID_CREDENTIALS` | 아이디 또는 비밀번호 불일치(원인 구분 없음) |
| 403 | `PASSWORD_CHANGE_REQUIRED` | 최초 비밀번호 변경 필요 |
| 403 | `FORBIDDEN` | 권한 없음(관리 API 등) |
| 403 | `POLICY_DENIED` | 등급 정책상 불가(공유·다운로드·반출 자격 등). `details`에 사유 |
| 404 | `NOT_FOUND` | 없음 또는 볼 권한 없음(존재 여부 비노출) |
| 409 | `CONFLICT` | 같은 이름, 중복, 상태 충돌 |
| 409 | `LOCKED` | 다른 사람이 편집 중(잠금) |
| 409 | `RETENTION` | 보존 기한이 남아 완전 삭제·폐기 불가. `details.retentionUntil` |
| 409 | `LEGAL_HOLD` | 법정 보존 대상이라 삭제 불가 |
| 500 | `INTERNAL` | 서버 오류 |

## 2. 엔드포인트

권한: `공개`(로그인 불필요) · `로그인` · `관리자` · `목록`(목록 API) · `비번변경 전 허용`. 요청·응답의 타입 이름은 부록(타입 정의)을 보세요.

### 2.1 인증·세션

#### `POST /api/auth/login`

- 권한: 공개
- 화면 함수: `api.auth.login(loginId: string, password: string)`
- 요청 본문: `{ loginId, password }, silentAuth: true`
- 응답 200: `{ user: User; mustChangePassword: boolean }`

#### `POST /api/auth/logout`

- 권한: 공개
- 화면 함수: `api.auth.logout()`
- 응답 200: `{ ok: true }`

#### `GET /api/auth/me`

- 권한: 로그인 · 비번변경 전 허용
- 화면 함수: `api.auth.me()`
- 응답 200: `Me`

#### `POST /api/auth/change-password`

- 권한: 로그인 · 비번변경 전 허용
- 화면 함수: `api.auth.changePassword(currentPassword: string, newPassword: string)`
- 요청 본문: `{ currentPassword, newPassword }`
- 응답 200: `{ ok: true }`
- 오류: `400 VALIDATION` 현재 비밀번호가 올바르지 않습니다

### 2.2 업로드

#### `GET /api/policy/upload`

- 권한: 로그인
- 화면 함수: `api.uploads.policy()`
- 응답 200: `UploadPolicy`

#### `POST /api/uploads/check`

- 권한: 로그인
- 화면 함수: `api.uploads.check(folderId: string, items: UploadCheckItem[])`
- 요청 본문: `{ folderId, items }`
- 응답 200: `UploadCheckResult[]`
- 오류: `403 FORBIDDEN` 이 폴더에 올릴 권한이 없습니다

#### `POST /api/uploads`

- 권한: 로그인
- 화면 함수: `api.uploads.init(input: UploadInitRequest)`
- 요청 본문: `input`
- 응답 200: `UploadSession`
- 오류: `400 VALIDATION` 등급을 지정해야 올릴 수 있습니다 / `404 NOT_FOUND` 문서를 찾을 수 없습니다 / `403 FORBIDDEN` 편집 권한이 없습니다 / `409 CONFLICT` 같은 이름의 문서가 있습니다 / `409 LOCKED` … 님이 편집 중이라 새 버전을 올릴 수 없습니다

#### `GET /api/uploads/:id`

- 권한: 로그인
- 화면 함수: `api.uploads.status(uploadId: string)`
- 응답 200: `UploadSession`

#### `PUT /api/uploads/:id/chunks/:n`

- 권한: 로그인
- 화면 함수: `api.uploads.chunk(uploadId: string, n: number, data: Blob, signal?: AbortSignal)`
- 응답 200: `{ receivedChunks: number }`
- 오류: `409 CONFLICT` 다음 조각 번호는 …입니다 / `500 INTERNAL` 저장소 쓰기에 실패했습니다 (mock 실패 재현: 파일 이름에 'fail' 포함 시 첫 시도 실패)

#### `POST /api/uploads/:id/complete`

- 권한: 로그인
- 화면 함수: `api.uploads.complete(uploadId: string)`
- 응답 200: `UploadCompleteResult`
- 오류: `409 CONFLICT` 아직 모든 조각이 올라오지 않았습니다 / `400 VALIDATION` 파일 내용이 확장자와 맞지 않습니다 (실행 파일로 확인됨)

### 2.3 문서·폴더·버전·잠금·미리보기

#### `GET /api/categories`

- 권한: 로그인
- 화면 함수: `api.dev.timeTravel(kind: "share" | "export", id: string)`
- 응답 200: `Category[]`

#### `GET /api/directory/users`

- 권한: 로그인
- 화면 함수: `api.directory.users(q?: string)`
- 쿼리: `{ q }`
- 응답 200: `DirectoryUser[]`

#### `GET /api/directory/depts`

- 권한: 로그인
- 화면 함수: `api.directory.depts()`
- 응답 200: `Department[]`

#### `GET /api/folders/tree`

- 권한: 로그인
- 화면 함수: `api.folders.tree(space: Space)`
- 쿼리: `{ space }`
- 응답 200: `Folder[]`

#### `GET /api/folders/contents`

- 권한: 로그인 · 목록
- 화면 함수: `api.folders.contents(space: Space, folderId: string | null, sort: string, order: string)`
- 쿼리: `{ space, folderId, sort, order }`
- 응답 200: `FolderContents`
- 오류: `404 NOT_FOUND` 폴더를 찾을 수 없습니다

#### `POST /api/folders`

- 권한: 로그인
- 화면 함수: `api.folders.create(input: { parentId: string | null; name: string; space: Space })`
- 요청 본문: `input`
- 응답 200: `Folder`
- 오류: `400 VALIDATION` 폴더 이름을 입력해 주세요 / `403 FORBIDDEN` 최상위 폴더는 관리자만 만들 수 있습니다 / `409 CONFLICT` 같은 이름의 폴더가 이미 있습니다

#### `PATCH /api/folders/:id`

- 권한: 로그인
- 화면 함수: `api.folders.update(id: string, input: Partial<Pick<Folder, "name" | "parentId" | "defaultGrade" | "defaultCategoryId">>)`
- 요청 본문: `input`
- 응답 200: `Folder`
- 오류: `404 NOT_FOUND` 폴더를 찾을 수 없습니다 / `403 FORBIDDEN` 이 폴더를 바꿀 권한이 없습니다 / `400 VALIDATION` 폴더 이름을 입력해 주세요

#### `DELETE /api/folders/:id`

- 권한: 로그인
- 화면 함수: `api.folders.remove(id: string)`
- 응답 200: `{ ok: true; documents: number }`
- 오류: `404 NOT_FOUND` 폴더를 찾을 수 없습니다 / `403 FORBIDDEN` 이 폴더를 삭제할 권한이 없습니다 / `409 CONFLICT` 삭제할 수 없는 문서가 있어 폴더를 지울 수 없습니다: ${dec.allowed.VIEW ? d.name : 

#### `GET /api/documents/:id`

- 권한: 로그인
- 화면 함수: `api.documents.get(id: string)`
- 응답 200: `DocumentDetail`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/documents/:id/view`

- 권한: 로그인
- 화면 함수: `api.documents.recordView(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `PATCH /api/documents/:id`

- 권한: 로그인
- 화면 함수: `api.documents.update(id: string, input: { name?: string; folderId?: string; legalHold?: boolean })`
- 요청 본문: `input`
- 응답 200: `DocumentDetail`
- 오류: `403 FORBIDDEN` 법정 보존 지정은 관리자만 할 수 있습니다 / `400 VALIDATION` 이름을 입력해 주세요 / `409 CONFLICT` 같은 이름의 문서가 이미 있습니다 / `409 LOCKED` 편집 중인 문서는 옮길 수 없습니다: … / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `DELETE /api/documents/:id`

- 권한: 로그인
- 화면 함수: `api.documents.remove(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `409 LEGAL_HOLD` 법정 보존 대상 문서는 삭제할 수 없습니다 / `409 LOCKED` 다른 사람이 편집 중인 문서는 삭제할 수 없습니다 / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/documents/bulk`

- 권한: 로그인
- 화면 함수: `api.documents.bulk(input: { action: "move" | "delete" | "classify"; ids: string[]; folderId?: string; grade?: Grade; categoryId?: string; reason?: string })`
- 요청 본문: `input`
- 응답 200: `{ ok: true; count: number; pending?: number }`
- 오류: `400 VALIDATION` 문서를 선택해 주세요 / `409 LOCKED` 편집 중인 문서가 있습니다: … / `409 CONFLICT` 이미 승인 대기 중인 등급 변경이 있습니다: … / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/documents/:id/classification`

- 권한: 로그인
- 화면 함수: `api.documents.classify(id: string, input: { grade?: Grade; categoryId?: string; reason?: string })`
- 요청 본문: `input`
- 응답 200: `{ status: "APPLIED" | "PENDING" | "NONE"; document: DocumentDetail }`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `GET /api/documents/:id/grade-history`

- 권한: 로그인
- 화면 함수: `api.documents.gradeHistory(id: string)`
- 응답 200: `GradeChange[]`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `GET /api/documents/:id/versions`

- 권한: 로그인
- 화면 함수: `api.documents.versions(id: string)`
- 응답 200: `Version[]`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/documents/:id/versions/:no/restore`

- 권한: 로그인
- 화면 함수: `api.documents.restoreVersion(id: string, no: number)`
- 응답 200: `DocumentDetail`
- 오류: `409 LOCKED` … 님이 편집 중이라 되돌릴 수 없습니다 / `404 NOT_FOUND` 버전을 찾을 수 없습니다

#### `GET /api/documents/:id/activities`

- 권한: 로그인
- 화면 함수: `api.documents.activities(id: string)`
- 응답 200: `Activity[]`
- 오류: `403 FORBIDDEN` 활동 내역은 편집 권한자만 볼 수 있습니다 / `404 NOT_FOUND` 버전을 찾을 수 없습니다

#### `GET /api/documents/:id/preview`

- 권한: 로그인
- 화면 함수: `api.documents.preview(id: string, version?: number)`
- 쿼리: `{ version }`
- 응답 200: `PreviewResponse`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `GET /api/documents/:id/preview/pages/:n`

- 권한: 로그인
- 화면 함수: 없음 (브라우저가 직접 여는 주소)
- 응답 200: `image/svg+xml` 미리보기 한 쪽 그림(워터마크 포함). `PreviewResponse.pages[]`의 주소로 엽니다
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/documents/:id/download`

- 권한: 로그인
- 화면 함수: `api.documents.download(id: string, version?: number)`
- 요청 본문: `{ version }`
- 응답 200: `DownloadTicket`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `GET /api/files/:token`

- 권한: 로그인
- 화면 함수: 없음 (브라우저가 직접 여는 주소)
- 응답 200: 파일 본문(`Content-Disposition: attachment`). 토큰은 다운로드 표(`DownloadTicket.url`)로만 얻으며 짧은 시간 1회용
- 오류: `404 NOT_FOUND` 다운로드 경로가 만료되었거나 올바르지 않습니다

#### `POST /api/documents/:id/lock`

- 권한: 로그인
- 화면 함수: `api.documents.lock(id: string)`
- 응답 200: `{ document: DocumentDetail; download: DownloadTicket }`
- 오류: `409 LOCKED` … 님이 편집 중입니다 / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `DELETE /api/documents/:id/lock`

- 권한: 로그인
- 화면 함수: `api.documents.unlock(id: string, reason?: string)`
- 요청 본문: `{ reason }`
- 응답 200: `DocumentDetail`
- 오류: `403 FORBIDDEN` 잠근 사람만 편집을 취소할 수 있습니다 / `400 VALIDATION` 강제 해제 사유를 입력해 주세요 / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/documents/:id/edit-request`

- 권한: 로그인
- 화면 함수: `api.documents.editRequest(id: string, message?: string)`
- 요청 본문: `{ message }`
- 응답 200: `{ ok: true }`
- 오류: `409 CONFLICT` 편집 중인 사람이 없습니다 / `400 VALIDATION` 본인이 편집 중인 문서입니다 / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

### 2.4 공유·검색·홈·알림

#### `GET /api/documents/:id/shares`

- 권한: 로그인
- 화면 함수: `api.documents.shares(id: string)`
- 응답 200: `Share[]`
- 오류: `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/shares`

- 권한: 로그인
- 화면 함수: `api.shares.create(input: { docId?: string; folderId?: string; targets: { kind: "USER" | "DEPT"; id: string }[]; perm: "VIEW" | "EDIT"; expiresAt?: string | null })`
- 요청 본문: `input`
- 응답 200: `Share[]`
- 오류: `400 VALIDATION` 공유 대상을 선택해 주세요 / `403 POLICY_DENIED` 본인이 가진 권한보다 넓은 권한을 줄 수 없습니다 / `404 NOT_FOUND` 폴더를 찾을 수 없습니다

#### `DELETE /api/shares/:id`

- 권한: 로그인
- 화면 함수: `api.shares.revoke(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `404 NOT_FOUND` 공유를 찾을 수 없습니다 / `403 FORBIDDEN` 공유를 회수할 권한이 없습니다

#### `GET /api/shares/received`

- 권한: 로그인 · 목록
- 화면 함수: `api.shares.received()`
- 응답 200: `Share[]`

#### `GET /api/shares/sent`

- 권한: 로그인 · 목록
- 화면 함수: `api.shares.sent()`
- 응답 200: `Share[]`

#### `GET /api/search`

- 권한: 로그인 · 목록
- 화면 함수: `api.search.query(q: SearchQuery)`
- 쿼리: `q as Record<string, string>`
- 응답 200: `Page<SearchHit>`

#### `GET /api/search/recent`

- 권한: 로그인
- 화면 함수: `api.search.recent()`
- 응답 200: `string[]`

#### `DELETE /api/search/recent`

- 권한: 로그인
- 화면 함수: `api.search.clearRecent()`
- 응답 200: `{ ok: true }`

#### `GET /api/home`

- 권한: 로그인 · 목록
- 화면 함수: `api.dev.timeTravel(kind: "share" | "export", id: string)`
- 응답 200: `HomeData`

#### `GET /api/notifications`

- 권한: 로그인 · 목록
- 화면 함수: `api.notifications.list()`
- 응답 200: `{ items: Notification[]; unread: number }`

#### `GET /api/notifications/unread-count`

- 권한: 로그인
- 화면 함수: `api.notifications.unreadCount()`
- 응답 200: `{ unread: number }`

#### `POST /api/notifications/:id/read`

- 권한: 로그인
- 화면 함수: `api.notifications.read(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `404 NOT_FOUND` 알림을 찾을 수 없습니다

#### `POST /api/notifications/read-all`

- 권한: 로그인
- 화면 함수: `api.notifications.readAll()`
- 응답 200: `{ ok: true }`

#### `GET /api/notifications/settings`

- 권한: 로그인
- 화면 함수: `api.notifications.settings()`
- 응답 200: `NotificationSettings`

#### `PUT /api/notifications/settings`

- 권한: 로그인
- 화면 함수: `api.notifications.saveSettings(s: NotificationSettings)`
- 요청 본문: `s`
- 응답 200: `NotificationSettings`

#### `GET /api/exports/approver`

- 권한: 로그인
- 화면 함수: `api.exports.approver()`
- 응답 200: `{ id: string; name: string; deptName: string; title: string } | null`

### 2.5 반출 결재·등급 변경 승인·대리 승인

#### `GET /api/exports`

- 권한: 로그인 · 목록
- 화면 함수: `api.exports.list(box: "mine" | "todo" | "done" | "all")`
- 쿼리: `{ box }`
- 응답 200: `ExportRequest[]`
- 오류: `403 FORBIDDEN` 관리자만 볼 수 있습니다

#### `GET /api/exports/:id`

- 권한: 로그인
- 화면 함수: `api.exports.get(id: string)` (`/exports/:id`)
- 응답 200: `ExportDetail`
- 화면 함수: `api.exports.approver()` (`/exports/approver`)
- 응답 200: `{ id: string; name: string; deptName: string; title: string } | null`

#### `POST /api/exports`

- 권한: 로그인
- 화면 함수: `api.exports.create(input: { docIds: string[]; recipient: string; purpose: string; method: string; reason: string })`
- 요청 본문: `input`
- 응답 200: `ExportRequest`
- 오류: `400 VALIDATION` 반출할 문서를 선택해 주세요 / `409 CONFLICT` 승인자를 찾을 수 없습니다. 관리자에게 문의해 주세요 / `404 NOT_FOUND` 대상이 없거나 볼 권한이 없음 (존재 여부 비노출)

#### `POST /api/exports/:id/approve`

- 권한: 로그인
- 화면 함수: `api.exports.approve(id: string, comment?: string)`
- 요청 본문: `{ comment }`
- 응답 200: `ExportRequest`
- 오류: `403 FORBIDDEN` 본인이 신청한 건은 승인할 수 없습니다 / `409 CONFLICT` 승인 대기 상태가 아닙니다

#### `POST /api/exports/:id/reject`

- 권한: 로그인
- 화면 함수: `api.exports.reject(id: string, reason: string)`
- 요청 본문: `{ reason }`
- 응답 200: `ExportRequest`
- 오류: `400 VALIDATION` 반려 사유를 입력해 주세요 / `403 FORBIDDEN` 본인이 신청한 건은 처리할 수 없습니다

#### `POST /api/exports/:id/download`

- 권한: 로그인
- 화면 함수: `api.exports.download(id: string, docId: string)`
- 요청 본문: `{ docId }`
- 응답 200: `DownloadTicket`
- 오류: `403 FORBIDDEN` 신청자만 반출용 파일을 내려받을 수 있습니다

#### `GET /api/exports/:id/preview/:docId`

- 권한: 로그인
- 화면 함수: `api.exports.preview(id: string, docId: string)`
- 응답 200: `PreviewResponse`
- 오류: `404 NOT_FOUND` 문서를 찾을 수 없습니다

#### `GET /api/exports/:id/preview/:docId/pages/:n`

- 권한: 로그인
- 화면 함수: 없음 (브라우저가 직접 여는 주소)
- 응답 200: `image/svg+xml` 반출 승인 대상(신청 시점 스냅샷) 문서의 한 쪽 그림
- 오류: `404 NOT_FOUND` 문서를 찾을 수 없습니다

#### `GET /api/me/delegation`

- 권한: 로그인
- 화면 함수: `api.delegation.get()`
- 응답 200: `{ isHead: boolean; deptName?: string; delegate: { userId: string; userName: string; from: string; to: string } | null }`

#### `PUT /api/me/delegation`

- 권한: 로그인
- 화면 함수: `api.delegation.set(input: { userId: string; from: string; to: string } | null)`
- 요청 본문: `input ?? {}`
- 응답 200: `{ ok: true }`
- 오류: `403 FORBIDDEN` 부서장만 대리인을 지정할 수 있습니다 / `400 VALIDATION` 본인을 대리인으로 지정할 수 없습니다

#### `GET /api/grade-requests`

- 권한: 로그인 · 목록
- 화면 함수: `api.gradeRequests.list(box: "todo" | "mine")`
- 쿼리: `{ box }`
- 응답 200: `GradeChangeRequest[]`

#### `POST /api/grade-requests/:id/:decision`

- 권한: 로그인
- 화면 함수: `api.gradeRequests.approve(id: string)` (`/grade-requests/:id/approve`)
- 응답 200: `GradeChangeRequest`
- 화면 함수: `api.gradeRequests.reject(id: string, reason: string)` (`/grade-requests/:id/reject`)
- 요청 본문: `{ reason }`
- 응답 200: `GradeChangeRequest`
- 오류: `404 NOT_FOUND` 요청을 찾을 수 없습니다 / `403 FORBIDDEN` 본인 요청은 처리할 수 없습니다 / `400 VALIDATION` 반려 사유를 입력해 주세요

### 2.6 관리(사용자·조직·정책·감사·자산·폐기)·휴지통·검토

#### `GET /api/admin/users`

- 권한: 관리자 · 목록
- 화면 함수: `api.admin.users(q?: { q?: string; deptId?: string; status?: string })`
- 쿼리: `q`
- 응답 200: `User[]`

#### `POST /api/admin/users`

- 권한: 관리자
- 화면 함수: `api.admin.createUser(input: UserInput)`
- 요청 본문: `input`
- 응답 200: `{ user: User; tempPassword: string }`
- 오류: `400 VALIDATION` 입력값을 확인해 주세요

#### `PATCH /api/admin/users/:id`

- 권한: 관리자
- 화면 함수: `api.admin.updateUser(id: string, input: Partial<UserInput>)`
- 요청 본문: `input`
- 응답 200: `User`
- 오류: `404 NOT_FOUND` 사용자를 찾을 수 없습니다 / `400 VALIDATION` 입력값을 확인해 주세요

#### `POST /api/admin/users/:id/deactivate`

- 권한: 관리자
- 화면 함수: `api.admin.deactivateUser(id: string, handoverTo: string)`
- 요청 본문: `{ handoverTo }`
- 응답 200: `{ user: User; transferred: number }`
- 오류: `404 NOT_FOUND` 사용자를 찾을 수 없습니다 / `400 VALIDATION` 문서를 넘겨받을 사용자를 지정해 주세요

#### `POST /api/admin/users/:id/reset-password`

- 권한: 관리자
- 화면 함수: `api.admin.resetPassword(id: string)`
- 응답 200: `{ tempPassword: string }`
- 오류: `404 NOT_FOUND` 사용자를 찾을 수 없습니다

#### `POST /api/admin/users/bulk`

- 권한: 관리자
- 화면 함수: `api.admin.bulkUsers(csv: string, commit: boolean)`
- 요청 본문: `{ csv, commit }`
- 응답 200: `BulkUserResult`
- 오류: `400 VALIDATION` 머리글과 1행 이상의 데이터가 필요합니다

#### `GET /api/admin/depts`

- 권한: 관리자
- 화면 함수: `api.admin.depts()`
- 응답 200: `Department[]`

#### `POST /api/admin/depts`

- 권한: 관리자
- 화면 함수: `api.admin.createDept(input: { name: string; parentId: string })`
- 요청 본문: `input`
- 응답 200: `Department`
- 오류: `400 VALIDATION` 부서 이름을 입력해 주세요

#### `PATCH /api/admin/depts/:id`

- 권한: 관리자
- 화면 함수: `api.admin.updateDept(id: string, input: { name?: string; headId?: string | null })`
- 요청 본문: `input`
- 응답 200: `Department`
- 오류: `404 NOT_FOUND` 부서를 찾을 수 없습니다 / `400 VALIDATION` 부서장을 찾을 수 없습니다

#### `DELETE /api/admin/depts/:id`

- 권한: 관리자
- 화면 함수: `api.admin.deleteDept(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `404 NOT_FOUND` 부서를 찾을 수 없습니다 / `409 CONFLICT` 하위 부서가 있는 부서는 삭제할 수 없습니다

#### `GET /api/admin/policy`

- 권한: 관리자
- 화면 함수: `api.admin.policy()`
- 응답 200: `Policy`

#### `POST /api/admin/policy/diff`

- 권한: 관리자
- 화면 함수: `api.admin.policyDiff(policy: Policy)`
- 요청 본문: `{ policy }`
- 응답 200: `PolicyChange[]`

#### `PUT /api/admin/policy`

- 권한: 관리자
- 화면 함수: `api.admin.savePolicy(policy: Policy, reason: string)`
- 요청 본문: `{ policy, reason }`
- 응답 200: `{ policy: Policy; changes: PolicyChange[] }`
- 오류: `400 VALIDATION` 변경 사유를 입력해 주세요

#### `GET /api/admin/categories`

- 권한: 관리자
- 화면 함수: `api.admin.categories()`
- 응답 200: `Category[]`

#### `POST /api/admin/categories`

- 권한: 관리자
- 화면 함수: `api.admin.createCategory(name: string)`
- 요청 본문: `{ name }`
- 응답 200: `Category`
- 오류: `400 VALIDATION` 분류 이름을 입력해 주세요 / `409 CONFLICT` 같은 이름의 분류가 있습니다

#### `PATCH /api/admin/categories/:id`

- 권한: 관리자
- 화면 함수: `api.admin.updateCategory(id: string, input: { name?: string; active?: boolean })`
- 요청 본문: `input`
- 응답 200: `Category`
- 오류: `404 NOT_FOUND` 분류를 찾을 수 없습니다 / `400 VALIDATION` 분류 이름을 입력해 주세요

#### `DELETE /api/admin/categories/:id`

- 권한: 관리자
- 화면 함수: `api.admin.deleteCategory(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `404 NOT_FOUND` 분류를 찾을 수 없습니다 / `409 CONFLICT` 문서 …건이 이 분류를 쓰고 있어 삭제할 수 없습니다. '사용 중지'만 가능합니다

#### `GET /api/admin/explain`

- 권한: 관리자
- 화면 함수: `api.admin.explain(userId: string, docId: string)`
- 쿼리: `{ userId, docId }`
- 응답 200: `PermissionExplain`
- 오류: `404 NOT_FOUND` 사용자를 찾을 수 없습니다

#### `GET /api/admin/documents/lookup`

- 권한: 관리자
- 화면 함수: `api.admin.lookupDocs(q: string)`
- 쿼리: `{ q }`
- 응답 200: `{ id: string; name: string; grade: Grade; path: string }[]`

#### `GET /api/admin/audit`

- 권한: 관리자 · 목록
- 화면 함수: `api.admin.audit(q: Record<string, string | string[] | number | undefined>)`
- 쿼리: `q`
- 응답 200: `Page<AuditLog>`

#### `GET /api/admin/audit/export`

- 권한: 관리자
- 화면 함수: 없음 (브라우저가 직접 여는 주소)
- 응답 200: `text/csv; charset=utf-8`(BOM 포함). 쿼리 조건은 `GET /admin/audit`과 같고 쪽 구분 없이 전체. 내보내기 자체가 `AUDIT_EXPORT`로 기록됨

#### `GET /api/admin/assets/stats`

- 권한: 관리자
- 화면 함수: `api.admin.assetStats()`
- 응답 200: `AssetStats`

#### `GET /api/admin/assets/duplicates`

- 권한: 관리자 · 목록
- 화면 함수: `api.admin.duplicates()`
- 응답 200: `DuplicateGroup[]`

#### `GET /api/admin/assets/rot`

- 권한: 관리자 · 목록
- 화면 함수: `api.admin.rot(reason: RotReason)`
- 쿼리: `{ reason }`
- 응답 200: `RotItem[]`

#### `POST /api/admin/assets/review-requests`

- 권한: 관리자
- 화면 함수: `api.admin.requestReview(docIds: string[], reason: RotReason)`
- 요청 본문: `{ docIds, reason }`
- 응답 200: `{ created: number }`
- 오류: `400 VALIDATION` 문서를 선택해 주세요

#### `GET /api/reviews`

- 권한: 로그인 · 목록
- 화면 함수: `api.reviews.mine()`
- 응답 200: `ReviewRequest[]`

#### `POST /api/reviews/:id`

- 권한: 로그인
- 화면 함수: `api.reviews.respond(id: string, decision: "KEEP" | "DELETE")`
- 요청 본문: `{ decision }`
- 응답 200: `{ ok: true }`
- 오류: `404 NOT_FOUND` 검토 요청을 찾을 수 없습니다 / `409 LEGAL_HOLD` 법정 보존 대상 문서는 삭제할 수 없습니다 / `400 VALIDATION` 유지 또는 삭제를 선택해 주세요

#### `GET /api/trash`

- 권한: 로그인 · 목록
- 화면 함수: `api.trash.list(all?: boolean)`
- 쿼리: `{ all: all ? 1 : undefined }`
- 응답 200: `TrashItem[]`
- 오류: `404 NOT_FOUND` 휴지통에서 문서를 찾을 수 없습니다

#### `POST /api/trash/:id/restore`

- 권한: 로그인
- 화면 함수: `api.trash.restore(id: string)`
- 응답 200: `DocumentSummary`

#### `DELETE /api/trash/:id`

- 권한: 로그인
- 화면 함수: `api.trash.purge(id: string)`
- 응답 200: `{ ok: true }`
- 오류: `409 LEGAL_HOLD` 법정 보존 대상 문서는 완전 삭제할 수 없습니다 / `409 RETENTION` 보존 기한(…)이 남아 있어 완전 삭제할 수 없습니다

#### `GET /api/admin/disposal`

- 권한: 관리자 · 목록
- 화면 함수: `api.admin.disposal()`
- 응답 200: `(DisposalItem & { inTrash: boolean })[]`

#### `POST /api/admin/disposal`

- 권한: 관리자
- 화면 함수: `api.admin.dispose(docIds: string[], reason: string)`
- 요청 본문: `{ docIds, reason }`
- 응답 200: `{ disposed: number }`
- 오류: `400 VALIDATION` 폐기할 문서를 선택해 주세요 / `404 NOT_FOUND` 문서를 찾을 수 없습니다 / `409 LEGAL_HOLD` 법정 보존 대상입니다: … / `409 RETENTION` 보존 기한이 남아 있습니다: …

### 2.7 개발·시연 전용 (mock에서만 제공, 실제 서버에서는 구현하지 않음)

| 방식 | 주소 | 용도 |
|---|---|---|
| POST | `/api/dev/reset` | mock 데이터 초기화 |
| GET | `/api/dev/users` | 전환 가능한 mock 사용자 목록 |
| POST | `/api/dev/switch-user` | mock 사용자 전환 |
| POST | `/api/dev/expire-session` | 세션 만료 재현 |
| POST | `/api/dev/scenario` | 목록 API 응답 시나리오(normal·empty·error·slow) |
| POST | `/api/dev/storage` | 스토리지 용량 변경(사용률 경고 재현) |
| POST | `/api/dev/time-travel` | 공유·반출 기한을 과거로(만료 재현) |

## 부록. 타입 정의 (`src/lib/api/types.ts` 원문)

```ts
/**
 * API 계약 타입 (요청·응답 형식)
 * mock API와 실제 백엔드가 모두 이 형식을 따릅니다. docs/API.md 와 함께 계약서 역할을 합니다.
 * 날짜는 모두 ISO 8601 문자열입니다.
 */

export type Role = "EMPLOYEE" | "MANAGER" | "ADMIN";
export const ROLE_LABEL: Record<Role, string> = { EMPLOYEE: "직원", MANAGER: "부서장", ADMIN: "관리자" };

export type Grade = "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "SECRET";
export const GRADES: Grade[] = ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "SECRET"];
export const GRADE_LABEL: Record<Grade, string> = {
  PUBLIC: "공개",
  INTERNAL: "사내한",
  CONFIDENTIAL: "대외비",
  SECRET: "기밀",
};
export const GRADE_RANK: Record<Grade, number> = { PUBLIC: 0, INTERNAL: 1, CONFIDENTIAL: 2, SECRET: 3 };

export type Space = "MY" | "DEPT" | "COMPANY";
export const SPACE_LABEL: Record<Space, string> = { MY: "내 문서", DEPT: "부서 문서", COMPANY: "전사 문서" };

export type Action = "LIST" | "VIEW" | "DOWNLOAD" | "EDIT" | "SHARE" | "EXPORT" | "DELETE";

/** 공통 오류 응답: HTTP 상태 코드 + 본문 { error } */
export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; details?: Record<string, unknown> };
}
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "SESSION_EXPIRED"
  | "PASSWORD_CHANGE_REQUIRED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "LOCKED"
  | "POLICY_DENIED"
  | "RETENTION"
  | "LEGAL_HOLD"
  | "INTERNAL";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UserSummary {
  id: string;
  name: string;
  deptId: string;
  deptName: string;
}

export interface User extends UserSummary {
  empNo: string;
  loginId: string;
  role: Role;
  title: string;
  email: string;
  phone?: string;
  active: boolean;
  exportEligible: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

export interface Me {
  user: User;
  sessionTimeoutMin: number;
  mockMode: boolean;
  /** 이 사용자가 처리할 결재가 있을 수 있는 역할인지 (부서장·관리자 또는 대리인) */
  canApprove: boolean;
}

export interface Department {
  id: string;
  name: string;
  parentId: string | null;
  headId: string | null;
  headName?: string | null;
  delegate?: { userId: string; userName: string; from: string; to: string } | null;
  memberCount?: number;
}

export interface Category {
  id: string;
  name: string;
  active: boolean;
  docCount?: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  space: Space;
  ownerId?: string | null;
  deptId?: string | null;
  defaultGrade?: Grade | null;
  defaultCategoryId?: string | null;
  hasChildren?: boolean;
}

export interface LockInfo {
  userId: string;
  userName: string;
  since: string;
}

export interface DocumentSummary {
  id: string;
  name: string;
  ext: string;
  folderId: string;
  path: string;
  space: Space;
  grade: Grade;
  categoryId: string;
  categoryName: string;
  ownerId: string;
  ownerName: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
  size: number;
  version: number;
  lock: LockInfo | null;
  legalHold: boolean;
  retentionUntil: string | null;
  pendingGradeChange?: { id: string; to: Grade } | null;
}

export interface DocumentDetail extends DocumentSummary {
  deptId: string | null;
  deptName: string | null;
  lastViewedAt: string | null;
  permissions: Record<Action, boolean>;
  /** 버튼이 비활성일 때 화면에 보여 줄 이유 */
  denyReasons: Partial<Record<Action, string>>;
  contentHash: string;
}

export interface FolderContents {
  folder: Folder | null;
  breadcrumb: { id: string; name: string }[];
  space: Space;
  folders: Folder[];
  documents: DocumentSummary[];
  total: number;
  canWrite: boolean;
}

export interface Version {
  no: number;
  size: number;
  updatedBy: string;
  updatedByName: string;
  at: string;
  memo: string;
  contentHash: string;
}

export type ActivityType =
  | "VIEW"
  | "DOWNLOAD"
  | "UPLOAD"
  | "UPDATE"
  | "SHARE"
  | "EXPORT"
  | "GRADE_CHANGE"
  | "LOCK"
  | "UNLOCK"
  | "RENAME"
  | "MOVE"
  | "DELETE"
  | "RESTORE";

export interface Activity {
  id: string;
  at: string;
  userName: string;
  type: ActivityType;
  detail: string;
}

export interface GradeChange {
  id: string;
  at: string;
  byName: string;
  fromGrade: Grade;
  toGrade: Grade;
  fromCategory?: string;
  toCategory?: string;
  reason: string;
  status: "APPLIED" | "PENDING" | "APPROVED" | "REJECTED";
}

export type PreviewResponse =
  | { status: "READY"; kind: "PAGES"; pageCount: number; pageUrls: string[] }
  | { status: "PROCESSING" }
  | { status: "UNSUPPORTED"; message: string };

export interface DownloadTicket {
  url: string;
  expiresAt: string;
}

// ---------- 업로드 ----------
export interface UploadPolicy {
  allowedExtensions: string[];
  maxFileSizeMB: number;
}
export interface UploadCheckItem {
  key: string;
  name: string;
  size: number;
  hash: string;
  relativePath?: string;
}
export interface UploadCheckResult {
  key: string;
  rejected?: string;
  nameConflict?: { docId: string; version: number; locked: boolean } | null;
  duplicates: { docId: string; name: string; path: string }[];
}
export type ConflictMode = "NEW_VERSION" | "RENAME" | "SKIP";
export interface UploadInitRequest {
  folderId: string;
  name: string;
  size: number;
  hash: string;
  relativePath?: string;
  grade: Grade;
  categoryId: string;
  conflict?: ConflictMode;
  /** 편집 완료 시: 해당 문서의 새 버전으로 올림 */
  targetDocId?: string;
  memo?: string;
}
export interface UploadSession {
  uploadId: string;
  chunkSize: number;
  receivedChunks: number;
}
export interface UploadCompleteResult {
  document: DocumentSummary;
  duplicates: { docId: string; name: string; path: string }[];
  newVersion: boolean;
}

// ---------- 공유 ----------
export interface Share {
  id: string;
  docId: string | null;
  folderId: string | null;
  targetName: string;
  targetKind: "USER" | "DEPT";
  targetId: string;
  perm: "VIEW" | "EDIT";
  expiresAt: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  expired: boolean;
  itemName: string;
  itemGrade?: Grade;
}

// ---------- 반출 ----------
export type ExportStatus = "PENDING_MANAGER" | "PENDING_ADMIN" | "APPROVED" | "REJECTED" | "EXPIRED";
export const EXPORT_STATUS_LABEL: Record<ExportStatus, string> = {
  PENDING_MANAGER: "부서장 승인 대기",
  PENDING_ADMIN: "관리자 승인 대기",
  APPROVED: "승인",
  REJECTED: "반려",
  EXPIRED: "만료",
};
export interface ExportRequest {
  id: string;
  requesterId: string;
  requesterName: string;
  requesterDept: string;
  documents: { docId: string; name: string; ext: string; grade: Grade; version: number }[];
  recipient: string;
  purpose: string;
  method: string;
  reason: string;
  status: ExportStatus;
  approverId: string | null;
  approverName: string | null;
  createdAt: string;
  history: { at: string; byName: string; action: string; comment?: string }[];
  rejectReason?: string | null;
  downloadExpiresAt?: string | null;
  maxDownloads: number;
  downloadCount: number;
  needsAdmin: boolean;
}

// ---------- 등급 변경 ----------
export interface GradeChangeRequest {
  id: string;
  docId: string;
  docName: string;
  fromGrade: Grade;
  toGrade: Grade;
  reason: string;
  requesterName: string;
  approverId: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
}

// ---------- 알림 ----------
export type NotificationType =
  | "APPROVAL_REQUEST"
  | "APPROVAL_RESULT"
  | "EDIT_REQUEST"
  | "SHARED"
  | "NEW_VERSION"
  | "GRADE_APPROVAL_REQUEST"
  | "RETENTION_DUE"
  | "REVIEW_REQUEST";
export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  APPROVAL_REQUEST: "결재 요청",
  APPROVAL_RESULT: "결재 결과",
  EDIT_REQUEST: "편집 요청",
  SHARED: "문서 공유받음",
  NEW_VERSION: "내 문서의 새 버전",
  GRADE_APPROVAL_REQUEST: "등급 변경 승인 요청",
  RETENTION_DUE: "보존 기한 임박",
  REVIEW_REQUEST: "정리 대상 검토 요청",
};
export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}
export type NotificationSettings = Record<NotificationType, { inApp: boolean; email: boolean }>;

// ---------- 홈 ----------
export interface HomeData {
  recentViewed: DocumentSummary[];
  recentUploaded: DocumentSummary[];
  sharedWithMe: Share[];
  pendingApprovals: { exports: ExportRequest[]; gradeChanges: GradeChangeRequest[] } | null;
  myExports: ExportRequest[];
  unreadNotifications: Notification[];
}

// ---------- 검색 ----------
export interface SearchQuery {
  q?: string;
  grade?: Grade[];
  category?: string[];
  ext?: string[];
  author?: string;
  dept?: string;
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  updatedTo?: string;
  folderId?: string;
  page?: number;
}
export interface SearchHit extends DocumentSummary {
  /** 일치 부분은 [[ ]] 로 감싸서 내려줍니다. 화면은 이를 강조로 바꿉니다. */
  snippet: string;
  nameMatch: boolean;
}

// ---------- 관리: 정책 ----------
export type PermLevel = "NONE" | "VIEW" | "EDIT";
export type DownloadRule = "ALL_VIEWERS" | "EDITORS" | "OWNER_ONLY";
export type ShareRule = "ALL" | "PERMITTED_ONLY" | "NONE";
export type ExportRule = "APPROVAL" | "ELIGIBLE_APPROVAL" | "ELIGIBLE_ADMIN_APPROVAL";
export interface GradePolicy {
  download: DownloadRule;
  share: ShareRule;
  export: ExportRule;
}
export interface MatrixRow {
  key: string; // dept:<id> | role:<ROLE>
  label: string;
}
export interface Policy {
  gradePolicies: Record<Grade, GradePolicy>;
  matrixRows: MatrixRow[];
  /** matrix[rowKey][categoryId][grade] */
  matrix: Record<string, Record<string, Partial<Record<Grade, PermLevel>>>>;
  allowedExtensions: string[];
  maxFileSizeMB: number;
  retentionYearsByCategory: Record<string, number>;
  trashRetentionDays: number;
  exportDownloadDays: number;
  exportMaxDownloads: number;
  sessionTimeoutMin: number;
  staleDays: number;
  storageWarnPercent: number;
}
export interface PolicyChange {
  path: string;
  label: string;
  from: string;
  to: string;
}
export interface PermissionExplain {
  allowed: Record<Action, boolean>;
  reasons: string[];
  user: UserSummary & { role: Role };
  document: { id: string; name: string; grade: Grade; categoryName: string; path: string };
}

// ---------- 관리: 감사 ----------
export type AuditAction =
  | "LOGIN"
  | "LOGIN_FAIL"
  | "LOGOUT"
  | "VIEW"
  | "DOWNLOAD"
  | "UPLOAD"
  | "UPDATE"
  | "DELETE"
  | "GRADE_CHANGE"
  | "SHARE"
  | "EXPORT_REQUEST"
  | "EXPORT_APPROVE"
  | "EXPORT_REJECT"
  | "EXPORT_DOWNLOAD"
  | "POLICY_CHANGE"
  | "USER_ADMIN"
  | "LOCK_FORCE_RELEASE"
  | "AUDIT_EXPORT"
  | "DISPOSE"
  | "RESTORE";
export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  LOGIN: "로그인 성공",
  LOGIN_FAIL: "로그인 실패",
  LOGOUT: "로그아웃",
  VIEW: "열람",
  DOWNLOAD: "다운로드",
  UPLOAD: "업로드",
  UPDATE: "수정",
  DELETE: "삭제",
  GRADE_CHANGE: "등급 변경",
  SHARE: "공유",
  EXPORT_REQUEST: "반출 신청",
  EXPORT_APPROVE: "반출 승인",
  EXPORT_REJECT: "반출 반려",
  EXPORT_DOWNLOAD: "반출 다운로드",
  POLICY_CHANGE: "정책 변경",
  USER_ADMIN: "사용자 관리",
  LOCK_FORCE_RELEASE: "잠금 강제 해제",
  AUDIT_EXPORT: "감사 로그 내보내기",
  DISPOSE: "폐기",
  RESTORE: "복원",
};
export interface AuditLog {
  id: string;
  at: string;
  userId: string;
  userName: string;
  deptId: string;
  deptName: string;
  ip: string;
  action: AuditAction;
  targetType: "DOCUMENT" | "USER" | "POLICY" | "EXPORT" | "SESSION" | "AUDIT" | "FOLDER";
  targetId: string | null;
  targetName: string;
  grade: Grade | null;
  result: "SUCCESS" | "DENIED";
  detail: string;
  exportId?: string | null;
}

// ---------- 관리: 현황 ----------
export interface AssetStats {
  totalDocs: number;
  totalBytes: number;
  byGrade: { key: string; label: string; count: number }[];
  byCategory: { key: string; label: string; count: number }[];
  byDept: { key: string; label: string; count: number }[];
  monthly: { month: string; count: number }[];
  storage: { usedBytes: number; capacityBytes: number; percent: number; warnPercent: number };
  ungradedPercent: number;
  participation: { deptId: string; deptName: string; uploaders: number; members: number; percent: number }[];
}
export type RotReason = "DUPLICATE" | "STALE" | "EXPIRED";
export interface DuplicateGroup {
  hash: string;
  count: number;
  size: number;
  documents: { docId: string; name: string; path: string; ownerName: string; updatedAt: string }[];
}
export interface RotItem {
  docId: string;
  name: string;
  path: string;
  ownerId: string;
  ownerName: string;
  reason: RotReason;
  lastViewedAt: string | null;
  retentionUntil: string | null;
  size: number;
  reviewStatus: "NONE" | "REQUESTED";
}
export interface ReviewRequest {
  id: string;
  docId: string;
  docName: string;
  path: string;
  reason: RotReason;
  status: "PENDING" | "KEEP" | "DELETE";
  createdAt: string;
}

// ---------- 휴지통·폐기 ----------
export interface TrashItem extends DocumentSummary {
  deletedAt: string;
  deletedByName: string;
  purgeAt: string;
  originalPath: string;
}
export interface DisposalItem extends DocumentSummary {
  retentionUntil: string;
}

// ---------- 관리: 사용자 ----------
export interface UserInput {
  empNo: string;
  loginId: string;
  name: string;
  deptId: string;
  role: Role;
  title: string;
  email: string;
  phone?: string;
  exportEligible: boolean;
}
export interface BulkUserResult {
  total: number;
  valid: number;
  errors: { row: number; field: string; message: string }[];
  created?: number;
}
```
