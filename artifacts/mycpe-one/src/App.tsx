import { useEffect } from "react";
import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { homeRouteForUser } from "@/lib/home-route";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CandidateQuickViewProvider } from "@/components/candidate-quick-view-dialog";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

import { Layout, AdminLayout } from "@/components/layout";
import { AuthProvider } from "@/lib/auth-context";
import { AuthGate, ModuleGate, RoleGate } from "@/components/auth-gate";

import LoginPage from "@/pages/login";
import Dashboard from "@/pages/dashboard";
import JobsList from "@/pages/jobs";
import NewJob from "@/pages/jobs-new";
import EditJob from "@/pages/jobs-edit";
import JobDetail from "@/pages/job-detail";
import CandidatesList from "@/pages/candidates";
import NewCandidate from "@/pages/candidates-new";
import CandidateDetail from "@/pages/candidate-detail";
import Pipeline from "@/pages/pipeline";
import ModuleComingSoon from "@/pages/module-coming-soon";
import {
  HrDashboard,
  LdDashboard,
  FinanceDashboard,
} from "@/pages/department-dashboard";
import Settings from "@/pages/settings";
import UsersPage from "@/pages/users";
import AgentsPage from "@/pages/agents";
import AgentsLibraryPage from "@/pages/agents-library";
import AgentsIntegrationsPage from "@/pages/agents-integrations";
import AgentsMessageTemplatesPage from "@/pages/agents-message-templates";
import AgentConversationsPage from "@/pages/agent-conversations";
import WorkflowsPage from "@/pages/workflows";
import WorkflowBuilderPage from "@/pages/workflow-builder";
import WorkflowRunsPage from "@/pages/workflow-runs";
import { AgentSettingsShell } from "@/pages/agent-settings";
import AdminConsole from "@/pages/admin-console";
import AdminApiKeys from "@/pages/admin-api-keys";
import AdminDatabase from "@/pages/admin-database";
import ActivityPage from "@/pages/activity";
import AiCommunicationConversationPage from "@/pages/ai-communication-conversation";
import AiCommunicationProfilingPage from "@/pages/ai-communication-profiling";
import AiCommunicationProfileDetailPage from "@/pages/ai-communication-profile-detail";
import AiCommunicationTriagePage from "@/pages/ai-communication-triage";
import { AiCommunicationShell } from "@/components/ai-communication/shell";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

// "/" historically rendered the recruitment dashboard. For members whose
// admin granted them a non-recruitment module (HR, L&D, Finance), that
// produced a "Module not enabled" page on every fresh load. Send them to
// their actual home module instead; recruitment users still land on /.
function RootRoute() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const allowed = user?.allowedModules ?? [];
  const hasRecruitment = allowed.includes("recruitment");
  useEffect(() => {
    if (user && !hasRecruitment) {
      const target = homeRouteForUser(user);
      if (target !== "/") setLocation(target, { replace: true });
    }
  }, [user, hasRecruitment, setLocation]);
  if (user && !hasRecruitment) return null;
  return (
    <ModuleGate moduleKey="recruitment">
      <Dashboard />
    </ModuleGate>
  );
}

// Redirect helper that preserves the current query string. Used for legacy
// /agents/* URLs (including the Microsoft 365 OAuth callback which redirects
// to /agents/integrations?ms365=...).
function RedirectTo({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    setLocation(to + search, { replace: true });
  }, [to, setLocation]);
  return null;
}

// Role-aware default landing for /agent-settings: admins see My Agents,
// members see Workflows (which is open to all roles).
function AgentSettingsIndexRedirect() {
  const { user } = useAuth();
  const target =
    user?.role === "business_admin"
      ? "/agent-settings/agents"
      : "/agent-settings/workflows";
  return <RedirectTo to={target} />;
}

function BusinessApp() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={RootRoute} />
        <Route path="/jobs">
          <ModuleGate moduleKey="recruitment">
            <JobsList />
          </ModuleGate>
        </Route>
        <Route path="/jobs/new">
          <ModuleGate moduleKey="recruitment">
            <NewJob />
          </ModuleGate>
        </Route>
        <Route path="/jobs/:id/edit">
          <ModuleGate moduleKey="recruitment">
            <EditJob />
          </ModuleGate>
        </Route>
        <Route path="/jobs/:id">
          <ModuleGate moduleKey="recruitment">
            <JobDetail />
          </ModuleGate>
        </Route>
        <Route path="/candidates">
          <ModuleGate moduleKey="recruitment">
            <CandidatesList />
          </ModuleGate>
        </Route>
        <Route path="/candidates/new">
          <ModuleGate moduleKey="recruitment">
            <NewCandidate />
          </ModuleGate>
        </Route>
        <Route path="/candidates/:id">
          <ModuleGate moduleKey="recruitment">
            <CandidateDetail />
          </ModuleGate>
        </Route>
        <Route path="/pipeline">
          <ModuleGate moduleKey="recruitment">
            <Pipeline />
          </ModuleGate>
        </Route>
        <Route path="/activity">
          <ModuleGate moduleKey="recruitment">
            <ActivityPage />
          </ModuleGate>
        </Route>

        <Route path="/hr">
          <ModuleGate moduleKey="hr">
            <HrDashboard />
          </ModuleGate>
        </Route>
        <Route path="/ld">
          <ModuleGate moduleKey="ld">
            <LdDashboard />
          </ModuleGate>
        </Route>
        <Route path="/finance">
          <ModuleGate moduleKey="finance">
            <FinanceDashboard />
          </ModuleGate>
        </Route>
        {/* Legacy per-module conversations URLs now redirect to the module
            dashboard, which hosts the inline chat composer. Query string
            (e.g. ?agent=Onboarding+Agent) is preserved by RedirectTo. */}
        <Route path="/hr/conversations">
          <RedirectTo to="/hr" />
        </Route>
        <Route path="/ld/conversations">
          <RedirectTo to="/ld" />
        </Route>
        <Route path="/finance/conversations">
          <RedirectTo to="/finance" />
        </Route>
        <Route path="/hr/workflows">
          <ModuleGate moduleKey="hr">
            <WorkflowsPage />
          </ModuleGate>
        </Route>
        <Route path="/ld/workflows">
          <ModuleGate moduleKey="ld">
            <WorkflowsPage />
          </ModuleGate>
        </Route>
        <Route path="/finance/workflows">
          <ModuleGate moduleKey="finance">
            <WorkflowsPage />
          </ModuleGate>
        </Route>
        {/* HR is now a real module at /hr; keep IT as a coming-soon placeholder. */}
        <Route path="/modules/it" component={ModuleComingSoon} />

        <Route path="/users">
          <RoleGate role="business_admin">
            <UsersPage />
          </RoleGate>
        </Route>

        {/* Copilot — promoted out of the AI Agents module into a global tool */}
        <Route path="/copilot" component={AgentConversationsPage} />

        {/* Agent Settings — admin/operator surface for agents, workflows,
            templates and integrations. */}
        <Route path="/agent-settings">
          <AgentSettingsIndexRedirect />
        </Route>
        <Route path="/agent-settings/agents">
          <AgentSettingsShell>
            <RoleGate role="business_admin">
              <AgentsPage />
            </RoleGate>
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/library">
          <AgentSettingsShell>
            <RoleGate role="business_admin">
              <AgentsLibraryPage />
            </RoleGate>
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/workflows">
          <AgentSettingsShell>
            <WorkflowsPage />
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/workflows/new">
          <AgentSettingsShell>
            <RoleGate role="business_admin">
              <WorkflowBuilderPage />
            </RoleGate>
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/workflows/:id/runs">
          <AgentSettingsShell>
            <WorkflowRunsPage />
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/workflows/:id">
          <AgentSettingsShell>
            <RoleGate role="business_admin">
              <WorkflowBuilderPage />
            </RoleGate>
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/templates">
          <AgentSettingsShell>
            <RoleGate role="business_admin">
              <AgentsMessageTemplatesPage />
            </RoleGate>
          </AgentSettingsShell>
        </Route>
        <Route path="/agent-settings/integrations">
          <AgentSettingsShell>
            <AgentsIntegrationsPage />
          </AgentSettingsShell>
        </Route>

        {/* Legacy /agents/* redirects. The Microsoft 365 OAuth callback on
            the API server still redirects to /agents/integrations?ms365=...,
            so these must preserve the query string. */}
        <Route path="/agents/conversations">
          <RedirectTo to="/copilot" />
        </Route>
        <Route path="/agents/integrations">
          <RedirectTo to="/agent-settings/integrations" />
        </Route>
        <Route path="/agents/message-templates">
          <RedirectTo to="/agent-settings/templates" />
        </Route>
        <Route path="/agents/workflows/new">
          <RedirectTo to="/agent-settings/workflows/new" />
        </Route>
        <Route path="/agents/workflows/:id/runs">
          {(params) => (
            <RedirectTo to={`/agent-settings/workflows/${params.id}/runs`} />
          )}
        </Route>
        <Route path="/agents/workflows/:id">
          {(params) => (
            <RedirectTo to={`/agent-settings/workflows/${params.id}`} />
          )}
        </Route>
        <Route path="/agents/workflows">
          <RedirectTo to="/agent-settings/workflows" />
        </Route>
        <Route path="/agents">
          <RedirectTo to="/agent-settings/agents" />
        </Route>

        {/* AI Communication — cross-module, not gated on any single module */}
        <Route path="/ai-communication">
          <RedirectTo to="/ai-communication/triage" />
        </Route>
        <Route path="/ai-communication/triage">
          <AiCommunicationShell>
            <AiCommunicationTriagePage />
          </AiCommunicationShell>
        </Route>
        <Route path="/ai-communication/conversation">
          <AiCommunicationShell>
            <AiCommunicationConversationPage />
          </AiCommunicationShell>
        </Route>
        <Route path="/ai-communication/profiling/:contactId">
          <AiCommunicationShell>
            <AiCommunicationProfileDetailPage />
          </AiCommunicationShell>
        </Route>
        <Route path="/ai-communication/profiling">
          <AiCommunicationShell>
            <AiCommunicationProfilingPage />
          </AiCommunicationShell>
        </Route>

        <Route path="/settings" component={Settings} />

        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={LoginPage} />

      <Route path="/admin/api-keys">
        <AuthGate require="superadmin">
          <AdminLayout>
            <AdminApiKeys />
          </AdminLayout>
        </AuthGate>
      </Route>

      <Route path="/admin/database">
        <AuthGate require="superadmin">
          <AdminLayout>
            <AdminDatabase />
          </AdminLayout>
        </AuthGate>
      </Route>

      <Route path="/admin">
        <AuthGate require="superadmin">
          <AdminLayout>
            <AdminConsole />
          </AdminLayout>
        </AuthGate>
      </Route>

      <Route>
        <AuthGate require="business">
          <BusinessApp />
        </AuthGate>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AuthProvider>
            <CandidateQuickViewProvider>
              <Router />
            </CandidateQuickViewProvider>
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
