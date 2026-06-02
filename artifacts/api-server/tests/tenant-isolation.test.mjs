#!/usr/bin/env node
/**
 * Tenant-isolation integration test for semantic candidate search.
 *
 * Two businesses (A and B) are created via the superadmin API. Each gets
 * an admin user and a candidate whose resume contains overlapping skills
 * PLUS a token unique to that business. We then assert:
 *
 *   1. Searching from A for B's unique token returns ZERO B candidates.
 *   2. Searching from B for A's unique token returns ZERO A candidates.
 *   3. Each business's own search for the overlapping skill returns ONLY
 *      its own candidate, never the other tenant's.
 *
 * Exits non-zero if any assertion fails. Safe to run repeatedly — uses
 * unique suffixes per run so reruns don't collide.
 *
 * Usage:
 *   node artifacts/api-server/tests/tenant-isolation.test.mjs
 *   (requires the api-server workflow to be running)
 */

const BASE_URL = process.env.API_BASE_URL ?? "http://localhost:8080";
const SUPER_EMAIL = "super@my-cpe.com";
const SUPER_PASSWORD = "super123";

const suffix = Math.random().toString(36).slice(2, 8);

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("  ✗ FAIL:", msg);
    failures += 1;
  } else {
    console.log("  ✓", msg);
  }
}

class Session {
  constructor(label) {
    this.label = label;
    this.cookie = null;
  }
  async post(path, body) {
    const res = await fetch(`${BASE_URL}/api${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      throw new Error(
        `[${this.label}] POST ${path} -> ${res.status}: ${
          typeof data === "string" ? data : JSON.stringify(data)
        }`,
      );
    }
    return data;
  }
  async put(path, body) {
    const res = await fetch(`${BASE_URL}/api${path}`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`[${this.label}] PUT ${path} -> ${res.status}`);
    }
    return res.json();
  }
  async login(email, password) {
    await this.post("/auth/login", { email, password });
  }
}

async function setupBusiness(superSession, name, adminEmail, distinctiveToken) {
  // Create business + admin via superadmin endpoint (modules required up front).
  const created = await superSession.post("/admin/businesses", {
    name,
    modules: ["recruitment"],
    adminName: `${name} Admin`,
    adminEmail,
    adminPassword: "test1234",
  });
  const businessId = created.business.id;

  // Login as the new admin.
  const adminSession = new Session(name);
  await adminSession.login(adminEmail, "test1234");

  // Create a candidate whose resume contains overlap (React/Node) plus the
  // distinctive token unique to this business.
  const candidate = await adminSession.post("/candidates", {
    name: `${distinctiveToken} Tester`,
    email: `${distinctiveToken.toLowerCase()}-${suffix}@example.test`,
    phone: "+1-555-0100",
    currentTitle: "Senior Engineer",
    currentCompany: name,
    location: "Remote",
    source: "manual",
    resumeText: `Senior software engineer with React, Node.js and TypeScript expertise. Distinctive identifier: ${distinctiveToken}. Has built large-scale web applications.`,
  });

  return { businessId, adminSession, candidateId: candidate.candidate.id };
}

async function ensureBackfilled(superSession) {
  // Kick off the backfill once (POST = trigger). Then poll GET — using GET
  // for polling avoids accidentally retriggering the job each tick.
  await superSession.post("/admin/embeddings/backfill", {});
  for (let i = 0; i < 60; i++) {
    const res = await fetch(`${BASE_URL}/api/admin/embeddings/backfill`, {
      headers: { cookie: superSession.cookie },
    });
    if (!res.ok) throw new Error(`GET backfill -> ${res.status}`);
    const status = await res.json();
    if (!status.running) return status;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Backfill did not finish within 30s");
}

async function search(adminSession, query) {
  return adminSession.post("/candidates/search", { query, limit: 50 });
}

async function main() {
  console.log(`Tenant-isolation test (suffix=${suffix}) → ${BASE_URL}`);

  const superSession = new Session("super");
  await superSession.login(SUPER_EMAIL, SUPER_PASSWORD);

  console.log("Setting up Business A...");
  const a = await setupBusiness(
    superSession,
    `IsoTestA-${suffix}`,
    `iso-a-${suffix}@example.test`,
    `AlphaPenguinTokenA${suffix}`,
  );
  console.log("Setting up Business B...");
  const b = await setupBusiness(
    superSession,
    `IsoTestB-${suffix}`,
    `iso-b-${suffix}@example.test`,
    `BetaWalrusTokenB${suffix}`,
  );

  console.log("Backfilling embeddings...");
  await ensureBackfilled(superSession);

  console.log("\n--- Assertions ---");

  // 1. A searching for B's unique token must NOT see B's candidate.
  const aSearchB = await search(a.adminSession, `BetaWalrusTokenB${suffix}`);
  assert(
    aSearchB.results.every((r) => r.candidate.id !== b.candidateId),
    "Business A search for B's distinctive token excludes B's candidate",
  );

  // 2. B searching for A's unique token must NOT see A's candidate.
  const bSearchA = await search(b.adminSession, `AlphaPenguinTokenA${suffix}`);
  assert(
    bSearchA.results.every((r) => r.candidate.id !== a.candidateId),
    "Business B search for A's distinctive token excludes A's candidate",
  );

  // 3. A searching for the SHARED skill ("react node typescript") must NOT
  //    return any of B's candidates.
  const aShared = await search(
    a.adminSession,
    "react node typescript senior engineer",
  );
  assert(
    aShared.results.every((r) => r.candidate.id !== b.candidateId),
    "Business A semantic search on shared skills never returns B's candidate",
  );
  // And A SHOULD see its own candidate.
  assert(
    aShared.results.some((r) => r.candidate.id === a.candidateId),
    "Business A semantic search on shared skills returns A's own candidate",
  );

  // 4. B searching for the SHARED skill must NOT return any of A's candidates.
  const bShared = await search(
    b.adminSession,
    "react node typescript senior engineer",
  );
  assert(
    bShared.results.every((r) => r.candidate.id !== a.candidateId),
    "Business B semantic search on shared skills never returns A's candidate",
  );
  assert(
    bShared.results.some((r) => r.candidate.id === b.candidateId),
    "Business B semantic search on shared skills returns B's own candidate",
  );

  // 5. Stale-model recovery: directly poison every embedding row for B's
  //    candidate by overwriting embedding_model to a fake value. Searching
  //    afterward must NOT find the candidate (model gating is correct).
  //    Then re-running backfill must re-embed under the active model and
  //    the candidate must reappear in search results — proving backfill
  //    handles model mismatch, not just missing rows.
  const { Client } = await import("pg");
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  try {
    const upd = await pg.query(
      `UPDATE candidate_embeddings
         SET embedding_model = 'stale-fake-model-v0'
       WHERE candidate_id = $1 AND business_id = $2`,
      [b.candidateId, b.businessId],
    );
    assert(
      upd.rowCount > 0,
      "Stale-model setup: poisoned B's embedding rows with a fake model",
    );

    const bSearchPoisoned = await search(
      b.adminSession,
      "react node typescript senior engineer",
    );
    assert(
      bSearchPoisoned.results.every((r) => r.candidate.id !== b.candidateId),
      "Model gating: candidate with stale-model rows is NOT returned by search",
    );

    await ensureBackfilled(superSession);

    const bSearchRecovered = await search(
      b.adminSession,
      "react node typescript senior engineer",
    );
    assert(
      bSearchRecovered.results.some((r) => r.candidate.id === b.candidateId),
      "Backfill recovery: re-embedded under active model, candidate is searchable again",
    );
  } finally {
    await pg.end();
  }

  // 6. Authorization: a non-superadmin (regular tenant admin) must not
  //    be able to trigger or read backfill state. Both endpoints should
  //    return 403.
  for (const method of ["GET", "POST"]) {
    const res = await fetch(`${BASE_URL}/api/admin/embeddings/backfill`, {
      method,
      headers: {
        "content-type": "application/json",
        cookie: a.adminSession.cookie,
      },
      body: method === "POST" ? "{}" : undefined,
    });
    assert(
      res.status === 403,
      `Backfill ${method} returns 403 for non-superadmin tenant admin`,
    );
  }

  console.log(
    `\n${failures === 0 ? "✓ ALL ASSERTIONS PASSED" : `✗ ${failures} assertion(s) failed`}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Test crashed:", err);
  process.exit(2);
});
