import { Router, type IRouter } from "express";
import {
  db,
  applicationsTable,
  candidatesTable,
  jobsTable,
  activityTable,
} from "@workspace/db";
import { eq, and, inArray } from "drizzle-orm";
import {
  ListApplicationsResponse,
  ListApplicationsQueryParams,
  CreateApplicationBody,
  UpdateApplicationStageBody,
  UpdateApplicationStageResponse,
} from "@workspace/api-zod";
import { asyncHandler } from "../lib/asyncHandler";
import { computeMatchScore } from "../lib/mockAI";

const router: IRouter = Router();

function scope(req: import("express").Request) {
  return req.user!.businessId!;
}

router.get(
  "/applications",
  asyncHandler(async (req, res) => {
    const params = ListApplicationsQueryParams.parse(req.query);
    const businessId = scope(req);
    const conds = [eq(applicationsTable.businessId, businessId)];
    if (params.jobId) conds.push(eq(applicationsTable.jobId, params.jobId));
    const apps = await db.select().from(applicationsTable).where(and(...conds));

    if (apps.length === 0) {
      res.json([]);
      return;
    }
    const candIds = [...new Set(apps.map((a) => a.candidateId))];
    const jobIds = [...new Set(apps.map((a) => a.jobId))];
    const candidates = await db
      .select()
      .from(candidatesTable)
      .where(inArray(candidatesTable.id, candIds));
    const jobs = await db
      .select()
      .from(jobsTable)
      .where(inArray(jobsTable.id, jobIds));

    const data = ListApplicationsResponse.parse(
      apps.map((a) => {
        const cand = candidates.find((c) => c.id === a.candidateId)!;
        const job = jobs.find((j) => j.id === a.jobId)!;
        return {
          application: {
            id: a.id,
            candidateId: a.candidateId,
            jobId: a.jobId,
            stage: a.stage,
            score: a.score,
            appliedAt: a.appliedAt.toISOString(),
            updatedAt: a.updatedAt.toISOString(),
          },
          candidate: {
            id: cand.id,
            name: cand.name,
            email: cand.email,
            phone: cand.phone,
            currentTitle: cand.currentTitle,
            currentCompany: cand.currentCompany,
            location: cand.location,
            source: cand.source,
            avatarUrl: cand.avatarUrl,
            resumeFileName: cand.resumeFileName,
          },
          job: {
            id: job.id,
            title: job.title,
            department: job.department,
            location: job.location,
            employmentType: job.employmentType,
            experienceMin: job.experienceMin,
            experienceMax: job.experienceMax,
            salaryMin: job.salaryMin,
            salaryMax: job.salaryMax,
            description: job.description,
            skills: job.skills,
            status: job.status,
            shareableLink: job.shareableLink,
            publishedAt: job.publishedAt?.toISOString() ?? null,
            candidateCount: 0,
          },
        };
      }),
    );
    res.json(data);
  }),
);

router.post(
  "/applications",
  asyncHandler(async (req, res) => {
    const body = CreateApplicationBody.parse(req.body);
    const businessId = scope(req);
    const [cand] = await db
      .select()
      .from(candidatesTable)
      .where(and(eq(candidatesTable.id, body.candidateId), eq(candidatesTable.businessId, businessId)));
    const [job] = await db
      .select()
      .from(jobsTable)
      .where(and(eq(jobsTable.id, body.jobId), eq(jobsTable.businessId, businessId)));
    if (!cand || !job) {
      res.status(404).json({ message: "Candidate or job not found" });
      return;
    }
    const score = computeMatchScore(
      cand.parsedResume?.skills ?? [],
      job.skills,
      cand.yearsOfExperience,
      job.experienceMin,
    );
    const [app] = await db
      .insert(applicationsTable)
      .values({
        businessId,
        candidateId: body.candidateId,
        jobId: body.jobId,
        stage: "applied",
        score,
      })
      .returning();
    await db.insert(activityTable).values({
      businessId,
      type: "application_received",
      actor: req.user!.name,
      message: `${cand.name} applied to ${job.title}`,
      relatedJobId: job.id,
      relatedCandidateId: cand.id,
    });
    res.status(201).json({
      id: app.id,
      candidateId: app.candidateId,
      jobId: app.jobId,
      stage: app.stage,
      score: app.score,
      appliedAt: app.appliedAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
    });
  }),
);

router.patch(
  "/applications/:id/stage",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const businessId = scope(req);
    const body = UpdateApplicationStageBody.parse(req.body);
    const [app] = await db
      .update(applicationsTable)
      .set({ stage: body.stage })
      .where(and(eq(applicationsTable.id, id), eq(applicationsTable.businessId, businessId)))
      .returning();
    if (!app) {
      res.status(404).json({ message: "Application not found" });
      return;
    }
    const [cand] = await db
      .select()
      .from(candidatesTable)
      .where(eq(candidatesTable.id, app.candidateId));
    const [job] = await db.select().from(jobsTable).where(eq(jobsTable.id, app.jobId));
    if (cand && job) {
      await db.insert(activityTable).values({
        businessId,
        type: "stage_changed",
        actor: req.user!.name,
        message: `Moved ${cand.name} to ${body.stage} for ${job.title}`,
        relatedJobId: job.id,
        relatedCandidateId: cand.id,
      });
    }
    const data = UpdateApplicationStageResponse.parse({
      id: app.id,
      candidateId: app.candidateId,
      jobId: app.jobId,
      stage: app.stage,
      score: app.score,
      appliedAt: app.appliedAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
    });
    res.json(data);
  }),
);

export default router;
