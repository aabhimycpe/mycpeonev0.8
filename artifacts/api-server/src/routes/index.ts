import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import meRouter from "./me";
import modulesRouter from "./modules";
import adminRouter from "./admin";
import usersRouter from "./users";
import jobsRouter from "./jobs";
import candidatesRouter from "./candidates";
import applicationsRouter from "./applications";
import dashboardRouter from "./dashboard";
import chatRouter from "./chat";
import agentsRouter from "./agents";
import integrationsRouter from "./integrations";
import messageTemplatesRouter from "./messageTemplates";
import workflowsRouter from "./workflows";
import aiCommunicationRouter from "./aiCommunication";
import { requireModule } from "../lib/auth";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(meRouter);
router.use(modulesRouter);
router.use(adminRouter);
router.use(usersRouter);
router.use(agentsRouter);
router.use(integrationsRouter);
router.use(messageTemplatesRouter);
router.use(workflowsRouter);
router.use(aiCommunicationRouter);

// Chat is shared by the (recruitment) dashboard and the AI Agents
// Conversations page. Per-thread access is enforced inside the handlers
// (thread.businessId / thread.userId) and module gating for the legacy
// recruitment dashboard prompt is handled there as well.
router.use(chatRouter);

// All recruitment endpoints require the user to have the recruitment module
const recruitmentGate = requireModule("recruitment");
router.use(recruitmentGate, jobsRouter);
router.use(recruitmentGate, candidatesRouter);
router.use(recruitmentGate, applicationsRouter);
router.use(recruitmentGate, dashboardRouter);

export default router;
