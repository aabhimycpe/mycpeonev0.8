import { db, businessAiCredentialsTable, type BusinessAiCredential } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import type { ParsedResumeData } from "@workspace/db";
import { decryptSecret } from "./crypto";
import { logger } from "./logger";

export type AiProvider = "openai" | "anthropic" | "gemini";

export const PROVIDER_DEFAULT_MODELS: Record<AiProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  gemini: "gemini-2.0-flash",
};

export const PROVIDER_MODEL_OPTIONS: Record<AiProvider, string[]> = {
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4.1-mini"],
  anthropic: ["claude-3-5-sonnet-latest", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"],
  gemini: ["gemini-2.0-flash", "gemini-1.5-pro", "gemini-1.5-flash"],
};

export async function getActiveCredential(
  businessId: number,
): Promise<BusinessAiCredential | null> {
  const rows = await db
    .select()
    .from(businessAiCredentialsTable)
    .where(
      and(
        eq(businessAiCredentialsTable.businessId, businessId),
        eq(businessAiCredentialsTable.isActive, true),
      ),
    );
  if (rows.length === 0) return null;
  const def = rows.find((r) => r.isDefault);
  return def ?? rows[0];
}

async function callProviderText(
  provider: AiProvider,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  options?: { json?: boolean; maxTokens?: number },
): Promise<string> {
  const maxTokens = options?.maxTokens ?? 1500;
  const json = options?.json ?? false;

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`OpenAI ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const out = data.choices?.[0]?.message?.content ?? "";
    if (!out) throw new Error("OpenAI returned empty content");
    return out;
  }

  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Anthropic ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const out = data.content?.find((c) => c.type === "text")?.text ?? "";
    if (!out) throw new Error("Anthropic returned empty content");
    return out;
  }

  if (provider === "gemini") {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            maxOutputTokens: maxTokens,
            ...(json ? { responseMimeType: "application/json" } : {}),
          },
        }),
      },
    );
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Gemini ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!out) throw new Error("Gemini returned empty content");
    return out;
  }

  throw new Error(`Unsupported provider: ${provider}`);
}

export async function runProviderText(
  cred: BusinessAiCredential,
  systemPrompt: string,
  userPrompt: string,
  options?: { json?: boolean; maxTokens?: number },
): Promise<string> {
  const apiKey = decryptSecret(cred.encryptedApiKey);
  return callProviderText(
    cred.provider as AiProvider,
    apiKey,
    cred.model,
    systemPrompt,
    userPrompt,
    options,
  );
}

/**
 * Vision models for OCR on image-based resumes.
 * gpt-4o-mini supports vision and is cost-effective.
 */
const VISION_MODELS: Record<AiProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  gemini: "gemini-2.0-flash",
};

/**
 * Send an image (or PDF for Gemini) to the provider's vision model and
 * return the extracted text. `imageBuffer` is the raw file bytes.
 * `mimeType` should be e.g. "image/png", "image/jpeg", or "application/pdf"
 * (PDF only supported by Gemini).
 */
export async function callProviderVision(
  provider: AiProvider,
  apiKey: string,
  imageBuffer: Buffer,
  mimeType: string,
): Promise<string> {
  const b64 = imageBuffer.toString("base64");
  const model = VISION_MODELS[provider];
  const prompt = "Extract all text from this resume image exactly as written. Return only the raw text, no commentary.";

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "image_url",
                image_url: { url: `data:${mimeType};base64,${b64}`, detail: "high" },
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`OpenAI vision ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? "";
  }

  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: { type: "base64", media_type: mimeType, data: b64 },
              },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Anthropic vision ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    return data.content?.find((c) => c.type === "text")?.text ?? "";
  }

  if (provider === "gemini") {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inline_data: { mime_type: mimeType, data: b64 } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: { maxOutputTokens: 4096 },
        }),
      },
    );
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Gemini vision ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  }

  throw new Error(`Unsupported provider for vision: ${provider}`);
}

export async function runProviderVision(
  cred: BusinessAiCredential,
  imageBuffer: Buffer,
  mimeType: string,
): Promise<string> {
  const apiKey = decryptSecret(cred.encryptedApiKey);
  return callProviderVision(cred.provider as AiProvider, apiKey, imageBuffer, mimeType);
}

export async function testProviderCredential(
  cred: BusinessAiCredential,
): Promise<{ ok: true; sample: string } | { ok: false; error: string }> {
  try {
    const out = await runProviderText(
      cred,
      "You are a connectivity test. Reply with one short sentence.",
      "Reply with: OK",
      { maxTokens: 32 },
    );
    return { ok: true, sample: out.trim().slice(0, 200) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function tryParseJson<T>(s: string): T | null {
  const trimmed = s.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

export async function aiGenerateJobDescription(
  businessId: number | null,
  input: { title: string; seniority?: string | null; skills: string[] },
): Promise<{
  description: string;
  skills: string[];
  experienceMin: number;
  experienceMax: number;
} | null> {
  if (businessId == null) return null;
  const cred = await getActiveCredential(businessId);
  if (!cred) return null;
  try {
    const sys =
      "You write concise, well-structured job descriptions for hiring managers. Always respond with valid JSON only, no markdown.";
    const user = `Write a job description for this role and return strict JSON:\n\nTitle: ${input.title}\nSeniority: ${input.seniority ?? "mid"}\nKey skills: ${input.skills.join(", ") || "n/a"}\n\nReturn JSON with this exact shape:\n{\n  "description": "Markdown-style multi-paragraph job description (about role, responsibilities, requirements, why join us)",\n  "skills": ["array", "of", "10-15", "key technical skills"],\n  "experienceMin": <integer years>,\n  "experienceMax": <integer years>\n}`;
    const out = await runProviderText(cred, sys, user, { json: true, maxTokens: 1500 });
    const parsed = tryParseJson<{
      description?: string;
      skills?: string[];
      experienceMin?: number;
      experienceMax?: number;
    }>(out);
    if (!parsed?.description || !Array.isArray(parsed.skills)) return null;
    return {
      description: parsed.description,
      skills: parsed.skills.filter((s) => typeof s === "string").slice(0, 25),
      experienceMin: Math.max(0, Math.min(40, Number(parsed.experienceMin ?? 3))),
      experienceMax: Math.max(0, Math.min(40, Number(parsed.experienceMax ?? 7))),
    };
  } catch (err) {
    logger.warn({ err: String(err), businessId }, "aiGenerateJobDescription failed; falling back to mock");
    return null;
  }
}

export type BulkCandidateProfile = {
  name: string;
  email: string;
  phone: string;
  currentTitle: string | null;
  currentCompany: string | null;
  location: string | null;
};

/**
 * Extract the candidate's top-level profile fields (name, email, phone, title,
 * company, location) from raw resume text. Used in bulk import so each file gets
 * a properly named profile rather than the filename as a placeholder.
 */
export async function aiExtractCandidateProfile(
  businessId: number | null,
  resumeText: string,
): Promise<BulkCandidateProfile | null> {
  if (businessId == null) return null;
  if (!resumeText || resumeText.trim().length < 20) return null;
  const cred = await getActiveCredential(businessId);
  if (!cred) return null;
  try {
    const sys =
      "You extract candidate contact information from resumes. Respond with valid JSON only, no markdown.";
    const user = `Extract the candidate's personal details from this resume text and return strict JSON:\n\n${resumeText.slice(0, 3000)}\n\nReturn JSON with this exact shape:\n{\n  "name": "Full Name",\n  "email": "email@example.com",\n  "phone": "+1 555 000 0000",\n  "currentTitle": "Job Title or null",\n  "currentCompany": "Company or null",\n  "location": "City, Country or null"\n}\n\nIf a field is not found, use null for optional fields or an empty string for required fields.`;
    const out = await runProviderText(cred, sys, user, { json: true, maxTokens: 400 });
    const parsed = tryParseJson<Partial<BulkCandidateProfile>>(out);
    if (!parsed || typeof parsed.name !== "string") return null;
    return {
      name: parsed.name || "",
      email: typeof parsed.email === "string" ? parsed.email.toLowerCase() : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      currentTitle: parsed.currentTitle ?? null,
      currentCompany: parsed.currentCompany ?? null,
      location: parsed.location ?? null,
    };
  } catch (err) {
    logger.warn({ err: String(err), businessId }, "aiExtractCandidateProfile failed");
    return null;
  }
}

export type ExtractedJobPosting = {
  title: string;
  location: string | null;
  employmentType: string | null;
  summary: string;
  sourceUrl: string;
};

/**
 * Extract job postings from the markdown of a single crawled web page using the
 * business's configured AI credential. A page may be a single job-detail page or
 * a listing of several roles, so this returns an array. Returns null when no AI
 * credential is configured (so the caller can tell the user), or [] when the
 * page contains no recognisable job postings.
 */
export async function aiExtractJobPostings(
  businessId: number | null,
  page: { url: string; markdown: string },
): Promise<ExtractedJobPosting[] | null> {
  if (businessId == null) return null;
  const content = (page.markdown ?? "").trim();
  if (content.length < 60) return [];
  const cred = await getActiveCredential(businessId);
  if (!cred) return null;
  try {
    const sys =
      "You extract structured job postings from raw web page text. Respond with valid JSON only, no markdown. Only include genuine job/role openings — ignore navigation, blog posts, and marketing copy.";
    const user = `From the following web page content, extract every distinct job posting you can find and return strict JSON.\n\nPAGE URL: ${page.url}\n\nPAGE CONTENT:\n${content.slice(0, 6000)}\n\nReturn JSON with this exact shape:\n{\n  "postings": [\n    {\n      "title": "Job title",\n      "location": "City, Country or Remote, or null if unknown",\n      "employmentType": "Full-time | Part-time | Contract | Internship | Temporary, or null if unknown",\n      "summary": "2-4 sentence plain-text summary of the role and key requirements"\n    }\n  ]\n}\n\nIf the page contains no job postings, return {"postings": []}.`;
    const out = await runProviderText(cred, sys, user, { json: true, maxTokens: 1200 });
    const parsed = tryParseJson<{ postings?: Array<Record<string, unknown>> }>(out);
    if (!parsed || !Array.isArray(parsed.postings)) return [];
    return parsed.postings
      .map((p): ExtractedJobPosting | null => {
        const title = typeof p.title === "string" ? p.title.trim() : "";
        if (!title) return null;
        const summary = typeof p.summary === "string" ? p.summary.trim() : "";
        return {
          title: title.slice(0, 200),
          location:
            typeof p.location === "string" && p.location.trim()
              ? p.location.trim().slice(0, 160)
              : null,
          employmentType:
            typeof p.employmentType === "string" && p.employmentType.trim()
              ? p.employmentType.trim().slice(0, 60)
              : null,
          summary: summary.slice(0, 1500),
          sourceUrl: page.url,
        };
      })
      .filter((p): p is ExtractedJobPosting => p !== null);
  } catch (err) {
    logger.warn(
      { err: String(err), businessId, url: page.url },
      "aiExtractJobPostings failed",
    );
    return [];
  }
}

export type StructuredExtractField = {
  key: string;
  description: string;
  maxLen?: number;
};

export type StructuredExtractSchema = {
  /** Plural noun describing the rows ("contact details"). */
  noun: string;
  /** JSON array key the model returns. */
  arrayKey: string;
  fields: StructuredExtractField[];
  /** A row is kept only if at least one of these field keys is non-empty. */
  requiredAnyOf: string[];
};

/**
 * Generic, schema-driven sibling of `aiExtractJobPostings`. Extracts arbitrary
 * structured rows from the markdown of a single crawled page using the
 * business's configured AI credential — the fields to pull come from `schema`,
 * so new output types need no new extraction code. Returns null when no AI
 * credential is configured (so the caller can tell the user), or [] when the
 * page contains nothing matching the schema. Each row includes `sourceUrl`.
 */
export async function aiExtractStructured(
  businessId: number | null,
  page: { url: string; markdown: string },
  schema: StructuredExtractSchema,
): Promise<Record<string, string | null>[] | null> {
  if (businessId == null) return null;
  const content = (page.markdown ?? "").trim();
  if (content.length < 60) return [];
  const cred = await getActiveCredential(businessId);
  if (!cred) return null;
  try {
    const fieldLines = schema.fields
      .map((f) => `      ${JSON.stringify(f.key)}: ${JSON.stringify(f.description)}`)
      .join(",\n");
    const sys = `You extract structured ${schema.noun} from raw web page text. Respond with valid JSON only, no markdown. Only include genuine ${schema.noun} actually present on the page — ignore navigation, boilerplate, and marketing copy. Use null for any field you cannot find.`;
    const user = `From the following web page content, extract every distinct entry of ${schema.noun} you can find and return strict JSON.\n\nPAGE URL: ${page.url}\n\nPAGE CONTENT:\n${content.slice(0, 6000)}\n\nReturn JSON with this exact shape:\n{\n  ${JSON.stringify(schema.arrayKey)}: [\n    {\n${fieldLines}\n    }\n  ]\n}\n\nIf the page contains none, return {${JSON.stringify(schema.arrayKey)}: []}.`;
    const out = await runProviderText(cred, sys, user, {
      json: true,
      maxTokens: 1500,
    });
    const parsed = tryParseJson<Record<string, unknown>>(out);
    const arr =
      parsed && Array.isArray(parsed[schema.arrayKey])
        ? (parsed[schema.arrayKey] as Array<Record<string, unknown>>)
        : null;
    if (!arr) return [];
    const rows: Record<string, string | null>[] = [];
    for (const raw of arr) {
      const row: Record<string, string | null> = {};
      for (const f of schema.fields) {
        const v = raw[f.key];
        const s =
          typeof v === "string"
            ? v.trim()
            : typeof v === "number"
              ? String(v)
              : "";
        row[f.key] = s ? s.slice(0, f.maxLen ?? 500) : null;
      }
      const hasRequired = schema.requiredAnyOf.some(
        (k) => row[k] && String(row[k]).length > 0,
      );
      if (!hasRequired) continue;
      row.sourceUrl = page.url;
      rows.push(row);
    }
    return rows;
  } catch (err) {
    logger.warn(
      { err: String(err), businessId, url: page.url },
      "aiExtractStructured failed",
    );
    return [];
  }
}

export async function aiParseResume(
  businessId: number | null,
  input: { resumeText?: string | null; currentTitle?: string | null; currentCompany?: string | null },
): Promise<ParsedResumeData | null> {
  if (businessId == null) return null;
  if (!input.resumeText || input.resumeText.trim().length < 30) return null;
  const cred = await getActiveCredential(businessId);
  if (!cred) return null;
  try {
    const sys =
      "You are a resume parser. Extract structured data and respond with valid JSON only, no markdown.";
    const user = `Parse this resume and return strict JSON:\n\n${input.resumeText.slice(0, 6000)}\n\nReturn JSON with this exact shape:\n{\n  "skills": ["array of technical skills"],\n  "yearsOfExperience": <integer>,\n  "education": [{ "degree": "string", "institution": "string", "year": <integer> }],\n  "workHistory": [{ "title": "string", "company": "string", "startYear": <integer>, "endYear": <integer or null> }]\n}`;
    const out = await runProviderText(cred, sys, user, { json: true, maxTokens: 1500 });
    const parsed = tryParseJson<ParsedResumeData>(out);
    if (!parsed || !Array.isArray(parsed.skills)) return null;
    return {
      skills: parsed.skills.filter((s) => typeof s === "string").slice(0, 30),
      yearsOfExperience: Math.max(0, Math.min(50, Number(parsed.yearsOfExperience ?? 3))),
      education: Array.isArray(parsed.education) ? parsed.education.slice(0, 6) : [],
      workHistory: Array.isArray(parsed.workHistory) ? parsed.workHistory.slice(0, 10) : [],
    };
  } catch (err) {
    logger.warn({ err: String(err), businessId }, "aiParseResume failed; falling back to mock");
    return null;
  }
}

export async function aiSummarizeCall(
  businessId: number | null,
  input: { title: string; transcript?: string | null },
): Promise<{ summary: string; keyPoints: string[]; sentiment: "positive" | "neutral" | "negative" } | null> {
  if (businessId == null) return null;
  if (!input.transcript || input.transcript.trim().length < 30) return null;
  const cred = await getActiveCredential(businessId);
  if (!cred) return null;
  try {
    const sys =
      "You summarize recruiter call transcripts. Respond with valid JSON only, no markdown.";
    const user = `Summarize this call titled "${input.title}" and return strict JSON:\n\n${input.transcript.slice(0, 6000)}\n\nReturn JSON with this exact shape:\n{\n  "summary": "1-3 sentence summary",\n  "keyPoints": ["3-5 short bullet points"],\n  "sentiment": "positive" | "neutral" | "negative"\n}`;
    const out = await runProviderText(cred, sys, user, { json: true, maxTokens: 600 });
    const parsed = tryParseJson<{
      summary?: string;
      keyPoints?: string[];
      sentiment?: string;
    }>(out);
    if (!parsed?.summary || !Array.isArray(parsed.keyPoints)) return null;
    const s = parsed.sentiment;
    const sentiment: "positive" | "neutral" | "negative" =
      s === "positive" || s === "negative" || s === "neutral" ? s : "neutral";
    return {
      summary: parsed.summary,
      keyPoints: parsed.keyPoints.filter((k) => typeof k === "string").slice(0, 8),
      sentiment,
    };
  } catch (err) {
    logger.warn({ err: String(err), businessId }, "aiSummarizeCall failed; falling back to mock");
    return null;
  }
}
