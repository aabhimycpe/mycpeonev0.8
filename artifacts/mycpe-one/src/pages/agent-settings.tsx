import { Link, useLocation } from "wouter";
import { Bot, Workflow, MessagesSquare, Plug, Library } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Section = {
  key: string;
  label: string;
  href: string;
  icon: React.ElementType;
  adminOnly?: boolean;
};

const SECTIONS: Section[] = [
  { key: "agents", label: "My Agents", href: "/agent-settings/agents", icon: Bot, adminOnly: true },
  { key: "library", label: "Library", href: "/agent-settings/library", icon: Library, adminOnly: true },
  { key: "workflows", label: "Workflows", href: "/agent-settings/workflows", icon: Workflow },
  { key: "templates", label: "Message Templates", href: "/agent-settings/templates", icon: MessagesSquare, adminOnly: true },
  { key: "integrations", label: "Integrations", href: "/agent-settings/integrations", icon: Plug },
];

export function AgentSettingsShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user } = useAuth();
  const isAdmin = user?.role === "business_admin";
  const visible = SECTIONS.filter((s) => !s.adminOnly || isAdmin);

  // Hide the section nav inside the workflow builder for a focused canvas.
  const inWorkflowBuilder =
    /^\/agent-settings\/workflows\/(?:new|\d+)(?:$|\/)/.test(location) &&
    !/\/runs$/.test(location);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          AI Agentic World
        </h1>
      </div>
      {!inWorkflowBuilder && (
        <nav
          className="flex flex-wrap gap-1 border-b -mx-1 px-1"
          data-testid="agent-settings-tabs"
        >
          {visible.map((s) => {
            const Icon = s.icon;
            const isActive =
              location === s.href || location.startsWith(s.href + "/");
            return (
              <Link key={s.key} href={s.href}>
                <div
                  className={`inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-t-md cursor-pointer border-b-2 -mb-px transition-colors ${
                    isActive
                      ? "border-primary text-primary bg-primary/5"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  }`}
                  data-testid={`agent-settings-tab-${s.key}`}
                >
                  <Icon className="h-4 w-4" />
                  {s.label}
                </div>
              </Link>
            );
          })}
        </nav>
      )}
      <div>{children}</div>
    </div>
  );
}
