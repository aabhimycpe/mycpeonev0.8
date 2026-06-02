type UserLike = {
  role?: string | null;
  allowedModules?: string[] | null;
};

const MODULE_HOME: Record<string, string> = {
  recruitment: "/",
  hr: "/hr",
  ld: "/ld",
  finance: "/finance",
  it: "/modules/it",
};

const MODULE_ORDER = ["recruitment", "hr", "ld", "finance", "it"] as const;

export function homeRouteForUser(user: UserLike | null | undefined): string {
  if (!user) return "/login";
  if (user.role === "superadmin") return "/admin";
  const allowed = new Set(user.allowedModules ?? []);
  for (const m of MODULE_ORDER) {
    if (allowed.has(m) && MODULE_HOME[m]) return MODULE_HOME[m];
  }
  return "/copilot";
}
