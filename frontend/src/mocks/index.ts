/** mock API 진입점. 등록 순서가 중요합니다(고정 경로를 :id 경로보다 먼저). */
import "./handlers/auth";
import "./handlers/uploads";
import "./handlers/documents";
import "./handlers/collab";
import "./handlers/approvals";
import "./handlers/admin";
export { dispatch, routes } from "./core";
