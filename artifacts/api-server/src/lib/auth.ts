import type { Request, Response, NextFunction } from "express";
import { db, sessionsTable, usersTable, businessesTable, userModulesTable, businessModulesTable } from "@workspace/db";
import { eq, and, gt } from "drizzle-orm";
import crypto from "node:crypto";

export const SESSION_COOKIE = "mycpe_sid";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export type AuthUser = {
  id: number;
  name: string;
  email: string;
  role: "superadmin" | "business_admin" | "member";
  avatarUrl: string | null;
  businessId: number | null;
  businessName: string | null;
  allowedModules: string[];
};

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

export async function createSession(userId: number): Promise<string> {
  const id = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessionsTable).values({ id, userId, expiresAt });
  return id;
}

export async function deleteSession(id: string): Promise<void> {
  await db.delete(sessionsTable).where(eq(sessionsTable.id, id));
}

async function loadUserById(userId: number): Promise<AuthUser | null> {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user || !user.isActive) return null;

  let businessName: string | null = null;
  let allowedModules: string[] = [];

  if (user.role === "superadmin") {
    allowedModules = [];
  } else if (user.businessId != null) {
    const [biz] = await db
      .select()
      .from(businessesTable)
      .where(eq(businessesTable.id, user.businessId))
      .limit(1);
    businessName = biz?.name ?? null;

    // intersection of business entitlements and per-user grants
    const [bizMods, userMods] = await Promise.all([
      db.select().from(businessModulesTable).where(eq(businessModulesTable.businessId, user.businessId)),
      db.select().from(userModulesTable).where(eq(userModulesTable.userId, user.id)),
    ]);
    const bizSet = new Set(bizMods.map((m) => m.moduleKey));
    allowedModules = userMods.map((m) => m.moduleKey).filter((k) => bizSet.has(k));
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as AuthUser["role"],
    avatarUrl: user.avatarUrl,
    businessId: user.businessId,
    businessName,
    allowedModules,
  };
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  try {
    const sid = (req as Request & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE];
    if (!sid) return next();
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(and(eq(sessionsTable.id, sid), gt(sessionsTable.expiresAt, new Date())))
      .limit(1);
    if (!session) return next();
    const user = await loadUserById(session.userId);
    if (user) req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

export function requireSuperadmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.role !== "superadmin") {
    res.status(403).json({ error: "Superadmin access required" });
    return;
  }
  next();
}

export function requireBusinessAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.role !== "business_admin") {
    res.status(403).json({ error: "Business admin access required" });
    return;
  }
  if (!req.user.businessId) {
    res.status(403).json({ error: "No business assigned" });
    return;
  }
  next();
}

export function requireModule(moduleKey: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    if (req.user.role === "superadmin") {
      // superadmin shouldn't hit business module endpoints, but block them cleanly
      res.status(403).json({ error: "Use the Superadmin Console" });
      return;
    }
    if (!req.user.allowedModules.includes(moduleKey)) {
      res.status(403).json({ error: `Access to "${moduleKey}" module required` });
      return;
    }
    if (!req.user.businessId) {
      res.status(403).json({ error: "No business assigned" });
      return;
    }
    next();
  };
}

export { loadUserById };
