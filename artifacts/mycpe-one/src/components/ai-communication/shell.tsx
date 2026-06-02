import { Link, useLocation } from "wouter";
import { ListChecks, MessageCircle, UserCircle } from "lucide-react";

type Section = {
  key: string;
  label: string;
  href: string;
  icon: React.ElementType;
};

const SECTIONS: Section[] = [
  { key: "triage", label: "Triage", href: "/ai-communication/triage", icon: ListChecks },
  { key: "conversation", label: "Conversation", href: "/ai-communication/conversation", icon: MessageCircle },
  { key: "profiling", label: "Profiling", href: "/ai-communication/profiling", icon: UserCircle },
];

export function AiCommunicationShell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          AI Communication
        </h1>
      </div>
      <nav
        className="flex flex-wrap gap-1 border-b -mx-1 px-1"
        data-testid="ai-communication-tabs"
      >
        {SECTIONS.map((s) => {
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
                data-testid={`ai-communication-tab-${s.key}`}
              >
                <Icon className="h-4 w-4" />
                {s.label}
              </div>
            </Link>
          );
        })}
      </nav>
      <div>{children}</div>
    </div>
  );
}
