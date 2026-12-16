import type { Me } from "@/lib/api/types";
import { audit, fail, getDb, json, nextId, resetDb, route, SCENARIO_COOKIE, SESSION_COOKIE, toUser } from "../core";
import type { Db, DbUser } from "../seed";

function canApprove(db: Db, u: DbUser) {
  if (u.role !== "EMPLOYEE") return true;
  return db.depts.some((d) => d.delegate?.userId === u.id);
}

function sessionCookie(id: string, maxAge?: number) {
  return `${SESSION_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${maxAge !== undefined ? `; Max-Age=${maxAge}` : ""}`;
}

function startSession(db: Db, u: DbUser) {
  const id = nextId(db, "s") + Math.random().toString(36).slice(2);
  db.sessions[id] = { userId: u.id, lastActive: Date.now() };
  return id;
}

route(
  "POST",
  "/auth/login",
  async (ctx) => {
    const { loginId, password } = await ctx.body();
    const generic = "아이디 또는 비밀번호가 올바르지 않습니다";
    const u = ctx.db.users.find((x) => x.loginId === loginId || x.empNo === loginId);
    if (!u) {
      audit(ctx, "LOGIN_FAIL", { targetType: "SESSION", targetName: String(loginId ?? ""), result: "DENIED", detail: "존재하지 않는 아이디" });
      fail(401, "INVALID_CREDENTIALS", generic);
    }
    const user = u!;
    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      audit(ctx, "LOGIN_FAIL", { actor: user, targetType: "SESSION", targetName: user.loginId, result: "DENIED", detail: "잠긴 계정" });
      fail(401, "INVALID_CREDENTIALS", generic);
    }
    if (!user.active || user.password !== password) {
      user.failedLogins += 1;
      if (user.failedLogins >= 5) user.lockedUntil = new Date(Date.now() + 10 * 60000).toISOString();
      audit(ctx, "LOGIN_FAIL", {
        actor: user,
        targetType: "SESSION",
        targetName: user.loginId,
        result: "DENIED",
        detail: !user.active ? "비활성 계정" : `비밀번호 불일치 (${user.failedLogins}회)`,
      });
      fail(401, "INVALID_CREDENTIALS", generic);
    }
    user.failedLogins = 0;
    user.lockedUntil = null;
    const sid = startSession(ctx.db, user);
    audit(ctx, "LOGIN", { actor: user, targetType: "SESSION", targetName: user.loginId });
    return json({ user: toUser(ctx.db, user), mustChangePassword: user.mustChangePassword }, 200, { "Set-Cookie": sessionCookie(sid) });
  },
  { auth: false },
);

route(
  "POST",
  "/auth/logout",
  (ctx) => {
    if (ctx.sessionId) {
      const s = ctx.db.sessions[ctx.sessionId];
      if (s) {
        const u = ctx.db.users.find((x) => x.id === s.userId);
        audit(ctx, "LOGOUT", { actor: u, targetType: "SESSION", targetName: u?.loginId ?? "" });
      }
      delete ctx.db.sessions[ctx.sessionId];
    }
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  },
  { auth: false },
);

route(
  "GET",
  "/auth/me",
  (ctx): Me => ({
    user: toUser(ctx.db, ctx.user),
    sessionTimeoutMin: ctx.db.policy.sessionTimeoutMin,
    mockMode: true,
    canApprove: canApprove(ctx.db, ctx.user),
  }),
  { allowPasswordChange: true },
);

route(
  "POST",
  "/auth/change-password",
  async (ctx) => {
    const { currentPassword, newPassword } = await ctx.body();
    if (ctx.user.password !== currentPassword) fail(400, "VALIDATION", "현재 비밀번호가 올바르지 않습니다", { field: "currentPassword" });
    const p = String(newPassword ?? "");
    if (p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p) || !/[^A-Za-z0-9]/.test(p))
      fail(400, "VALIDATION", "비밀번호는 8자 이상이며 영문, 숫자, 특수문자를 모두 포함해야 합니다", { field: "newPassword" });
    if (p === currentPassword) fail(400, "VALIDATION", "현재 비밀번호와 다른 비밀번호를 사용해 주세요", { field: "newPassword" });
    ctx.user.password = p;
    ctx.user.mustChangePassword = false;
    audit(ctx, "USER_ADMIN", { targetType: "USER", targetId: ctx.user.id, targetName: ctx.user.name, detail: "본인 비밀번호 변경" });
    return { ok: true };
  },
  { allowPasswordChange: true },
);

// ---------- 개발·시연 전용 (mock 모드에서만 존재) ----------
route("POST", "/dev/reset", () => {
  resetDb();
  return { ok: true };
}, { auth: false });

route("GET", "/dev/users", (ctx) => ({
  items: ctx.db.users.filter((u) => u.active).map((u) => toUser(ctx.db, u)),
  scenario: ctx.scenario,
}), { auth: false });

route(
  "POST",
  "/dev/switch-user",
  async (ctx) => {
    const { userId } = await ctx.body();
    const u = ctx.db.users.find((x) => x.id === userId || x.loginId === userId);
    if (!u || !u.active) fail(404, "NOT_FOUND", "사용자를 찾을 수 없습니다");
    if (ctx.sessionId) delete ctx.db.sessions[ctx.sessionId];
    const sid = startSession(ctx.db, u!);
    audit(ctx, "LOGIN", { actor: u, targetType: "SESSION", targetName: u!.loginId, detail: "mock 사용자 전환" });
    return json({ user: toUser(ctx.db, u!) }, 200, { "Set-Cookie": sessionCookie(sid) });
  },
  { auth: false },
);

route(
  "POST",
  "/dev/expire-session",
  (ctx) => {
    if (ctx.sessionId && ctx.db.sessions[ctx.sessionId]) ctx.db.sessions[ctx.sessionId].expired = true;
    return { ok: true };
  },
  { auth: false },
);

route(
  "POST",
  "/dev/scenario",
  async (ctx) => {
    const { scenario } = await ctx.body();
    const v = ["normal", "empty", "error", "slow"].includes(scenario) ? scenario : "normal";
    return json({ scenario: v }, 200, { "Set-Cookie": `${SCENARIO_COOKIE}=${v}; Path=/; SameSite=Lax` });
  },
  { auth: false },
);

route(
  "POST",
  "/dev/storage",
  async (ctx) => {
    const { capacityBytes } = await ctx.body();
    ctx.db.storageCapacityBytes = Number(capacityBytes) || 8 * 1024 ** 4;
    return { ok: true, capacityBytes: ctx.db.storageCapacityBytes };
  },
  { auth: false },
);

route(
  "POST",
  "/dev/time-travel",
  async (ctx) => {
    // 공유·반출 만료를 재현하기 위해 해당 항목의 기한을 과거로 돌립니다.
    const { kind, id } = await ctx.body();
    const past = new Date(Date.now() - 60000).toISOString();
    if (kind === "share") {
      const s = ctx.db.shares.find((x) => x.id === id);
      if (s) s.expiresAt = past;
    } else if (kind === "export") {
      const e = ctx.db.exports.find((x) => x.id === id);
      if (e) e.downloadExpiresAt = past;
    }
    return { ok: true };
  },
  { auth: false },
);

export const _db = getDb;
