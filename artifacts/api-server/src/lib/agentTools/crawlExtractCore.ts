import type { ToolContext, ToolResult } from "./types";
import type { OutputPreset } from "./outputPresets";
import { logger } from "../logger";

const CRAWLER_SERVICE_URL =
  process.env.CRAWLER_SERVICE_URL || "http://127.0.0.1:8000";

type CrawledPage = { url: string; markdown: string };
type CrawlResponse = {
  rootUrl: string;
  pages: CrawledPage[];
  error?: string | null;
};

export type ExtractRow = Record<string, unknown>;
export type ExtractFn = (
  businessId: number | null,
  page: CrawledPage,
) => Promise<ExtractRow[] | null>;

// Shared crawl-and-extract engine. Crawls a site via the crawler microservice,
// runs the supplied (schema-driven) extractor per page, dedupes per the preset,
// and shapes both the lightweight model payload and the ui_block. WHAT is
// pulled out + HOW it renders comes entirely from the OutputPreset.
export async function runCrawlExtract(
  ctx: ToolContext,
  args: Record<string, unknown>,
  preset: OutputPreset,
  extract: ExtractFn,
): Promise<ToolResult> {
  const url = String(args.url ?? "").trim();
  if (!url) {
    return { modelJson: { error: "No URL was provided to crawl." } };
  }
  const requestedPages = Number(args.maxPages ?? 8);
  const maxPages = Number.isFinite(requestedPages)
    ? Math.min(20, Math.max(1, Math.floor(requestedPages)))
    : 8;

  let crawl: CrawlResponse;
  try {
    const res = await fetch(`${CRAWLER_SERVICE_URL}/crawl`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, maxPages, maxDepth: 1 }),
      signal: ctx.signal,
    });
    if (!res.ok) throw new Error(`crawler service responded ${res.status}`);
    crawl = (await res.json()) as CrawlResponse;
  } catch (err) {
    logger.warn(
      { err: String(err), url, preset: preset.key },
      "crawl-extract: crawler service request failed",
    );
    return {
      modelJson: {
        url,
        count: 0,
        [preset.arrayKey]: [],
        error: preset.crawlerUnavailableMessage,
      },
    };
  }

  const pages = Array.isArray(crawl.pages) ? crawl.pages : [];
  if (crawl.error || pages.length === 0) {
    return {
      modelJson: {
        url,
        count: 0,
        [preset.arrayKey]: [],
        note: crawl.error
          ? `The crawl could not be completed: ${crawl.error}`
          : "No readable pages were found at that URL.",
      },
    };
  }

  const perPage = await Promise.all(pages.map((p) => extract(ctx.businessId, p)));

  // null === no AI credential configured for this business (so extraction could
  // not run at all). [] === ran but found nothing on that page.
  const aiRan = perPage.some((r) => r !== null);
  if (!aiRan) {
    return {
      modelJson: {
        url,
        count: 0,
        [preset.arrayKey]: [],
        note: `No AI credential is configured for this business, so ${preset.noun} could not be extracted from the crawled pages.`,
      },
    };
  }

  const all: ExtractRow[] = perPage
    .filter((r): r is ExtractRow[] => Array.isArray(r))
    .flat();

  // Dedupe across pages by the preset's dedupe keys.
  const caseSensitive = new Set(preset.dedupeCaseSensitiveKeys ?? []);
  const seen = new Set<string>();
  const deduped: ExtractRow[] = [];
  for (const row of all) {
    const key = preset.dedupeKeys
      .map((k) => {
        const v = String(row[k] ?? "");
        return caseSensitive.has(k) ? v : v.toLowerCase();
      })
      .join("::");
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(row);
  }
  const items: Array<Record<string, unknown>> = deduped
    .slice(0, 20)
    .map((row, i) => ({ id: i, ...row }));

  // Lightweight model payload: omit long free-text fields to keep context small.
  const lightKeys = preset.fields.filter((f) => !f.long).map((f) => f.key);
  const modelRows = items.map((row) => {
    const out: Record<string, unknown> = {};
    for (const k of lightKeys) out[k] = row[k] ?? null;
    out.sourceUrl = row.sourceUrl ?? null;
    return out;
  });

  const modelJson = {
    url,
    pagesCrawled: pages.length,
    count: items.length,
    [preset.arrayKey]: modelRows,
  };

  if (preset.uiKind === "job_postings") {
    return {
      modelJson,
      uiBlock: {
        kind: "job_postings",
        payload: { sourceUrl: url, count: items.length, items },
      },
    };
  }

  return {
    modelJson,
    uiBlock: {
      kind: "extraction",
      payload: {
        sourceUrl: url,
        noun: preset.noun,
        count: items.length,
        columns: preset.fields.map((f) => ({ key: f.key, label: f.label })),
        items,
      },
    },
  };
}
