import { Router, type IRouter } from "express";
import bcrypt from "bcryptjs";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { LoginBody, LoginResponse } from "@workspace/api-zod";
import { asyncHandler } from "../lib/asyncHandler";
import { createSession, deleteSession, loadUserById, SESSION_COOKIE, SESSION_TTL_MS } from "../lib/auth";

const router: IRouter = Router();

router.post(
  "/auth/login",
  asyncHandler(async (req, res) => {
    const body = LoginBody.parse(req.body);
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, body.email.toLowerCase().trim()))
      .limit(1);

    if (!user || !user.isActive) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const ok = await bcrypt.compare(body.password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const sid = await createSession(user.id);
    res.cookie(SESSION_COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: SESSION_TTL_MS,
      path: "/",
    });

    const authUser = await loadUserById(user.id);
    if (!authUser) {
      res.status(500).json({ error: "Failed to load user" });
      return;
    }
    res.json(LoginResponse.parse(authUser));
  }),
);

router.post(
  "/auth/logout",
  asyncHandler(async (req, res) => {
    const sid = (req as typeof req & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE];
    if (sid) {
      await deleteSession(sid);
    }
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.status(204).end();
  }),
);

export default router;
