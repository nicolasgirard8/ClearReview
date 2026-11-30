import { describe, expect, it } from "vitest";
import { FakeAnalyzer } from "../src/analyzers/index.js";
import { cacheKey, CACHE_TTL_SECONDS, createApp, type SummarizeResponse } from "../src/app.js";
import { CountingLimiter, makeCtx, makeEnv, sampleReviews, summarizeRequest } from "./helpers.js";

const body = (n = 40, productId = "p123") => ({ site: "fnac", productId, reviews: sampleReviews(n) });

async function call(app: ReturnType<typeof createApp>, req: Request, env = makeEnv()) {
  const { ctx, flush } = makeCtx();
  const res = await app.fetch(req, env, ctx);
  await flush();
  return { res, env, json: (await res.json()) as any };
}

describe("POST /v1/summarize", () => {
  it("renvoie un résumé ancré dans les avis, fréquences calculées par le code", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const { res, json } = await call(app, summarizeRequest(body(40)));
    expect(res.status).toBe(200);
    const { summary, cached } = json as SummarizeResponse;
    expect(cached).toBe(false);
    expect(summary.reviewCount).toBe(40);
    expect(summary.strengths.length).toBeGreaterThanOrEqual(3);
    expect(summary.weaknesses.length).toBeGreaterThanOrEqual(3);

    const ids = new Set(sampleReviews(40).map((r) => r.id));
    for (const p of [...summary.strengths, ...summary.weaknesses, ...summary.goodToKnow]) {
      expect(p.frequency).toBeCloseTo(p.mentionCount / 40);
      expect(p.evidence.length).toBeGreaterThanOrEqual(1);
      expect(p.evidence.length).toBeLessThanOrEqual(3);
      for (const e of p.evidence) expect(ids.has(e.id)).toBe(true); // les alias r1… sont bien retraduits
    }
    // Batterie : 5 avis positifs sur 40 (i % 8 === 0)
    expect(summary.strengths.find((p) => p.label === "Bonne autonomie")?.frequency).toBeCloseTo(5 / 40);
  });

  it("rejette les points hallucinés du modèle", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer({ hallucinate: true }) });
    const { json } = await call(app, summarizeRequest(body()));
    const labels = [...json.summary.strengths, ...json.summary.weaknesses].map((p: any) => p.label);
    expect(labels).not.toContain("Point inventé");
    expect(labels).not.toContain("Point sans preuve");
    expect(json.summary.rejectedPoints).toBeGreaterThanOrEqual(2);
  });

  it("met en cache 7 jours par produit et ne rappelle pas le modèle", async () => {
    const fake = new FakeAnalyzer();
    const app = createApp({ makeAnalyzer: () => fake });
    const env = makeEnv();
    await call(app, summarizeRequest(body()), env);
    const entry = env.AVISCLAIR_KV.store.get(cacheKey({ site: "fnac", productId: "p123" }));
    expect(entry?.ttl).toBe(CACHE_TTL_SECONDS);

    const second = await call(app, summarizeRequest(body()), env);
    expect(second.json.cached).toBe(true);
    expect(fake.calls).toBe(1);
  });

  it("une réponse en cache ne consomme pas de quota", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const env = makeEnv({ DAILY_QUOTA: "1" });
    expect((await call(app, summarizeRequest(body()), env)).res.status).toBe(200);
    expect((await call(app, summarizeRequest(body()), env)).res.status).toBe(200); // cache
    const other = await call(app, summarizeRequest(body(40, "autre")), env);
    expect(other.res.status).toBe(429);
    expect(other.json.error).toBe("quota_exceeded");
    expect(other.res.headers.get("Retry-After")).toBeTruthy();
  });

  it("applique la limite par IP", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const env = makeEnv({ IP_LIMITER: new CountingLimiter(2) as unknown as RateLimit, DAILY_QUOTA: "100" });
    const h = { "CF-Connecting-IP": "203.0.113.5" };
    expect((await call(app, summarizeRequest(body(), h), env)).res.status).toBe(200);
    expect((await call(app, summarizeRequest(body(), h), env)).res.status).toBe(200);
    expect((await call(app, summarizeRequest(body(), h), env)).res.status).toBe(429);
  });

  it("exige un identifiant d'installation", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const { res } = await call(app, summarizeRequest(body(), { "X-AvisClair-Install": "pas-un-uuid" }));
    expect(res.status).toBe(401);
  });

  it("refuse les données non prévues (auteur, compte) et plus de 200 avis", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const withAuthor = body(3);
    (withAuthor.reviews[0] as any).author = "Jean Dupont";
    expect((await call(app, summarizeRequest(withAuthor))).res.status).toBe(400);
    expect((await call(app, summarizeRequest(body(201)))).res.status).toBe(400);
    const bad = new Request("https://relay.test/v1/summarize", {
      method: "POST",
      headers: { "X-AvisClair-Install": "3f2b8c1e-9a4d-4e2f-8b1a-2c3d4e5f6a7b" },
      body: "{oups",
    });
    expect((await call(app, bad)).res.status).toBe(400);
  });

  it("renvoie 504 si le modèle dépasse le budget de temps, sans mettre en cache", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer({ delayMs: 2000 }) });
    const env = makeEnv({ ANALYZE_TIMEOUT_MS: "50" });
    const { res } = await call(app, summarizeRequest(body()), env);
    expect(res.status).toBe(504);
    expect(env.AVISCLAIR_KV.store.has(cacheKey({ site: "fnac", productId: "p123" }))).toBe(false);
  });

  it("renvoie 502 si le fournisseur échoue", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer({ fail: "upstream" }) });
    const { res, json } = await call(app, summarizeRequest(body()));
    expect(res.status).toBe(502);
    expect(json.error).toBe("analyzer_upstream");
  });

  it("refuse les origines non autorisées quand une liste est configurée", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const env = makeEnv({ ALLOWED_ORIGINS: "chrome-extension://abc" });
    const bad = await call(app, summarizeRequest(body(), { Origin: "https://evil.example" }), env);
    expect(bad.res.status).toBe(403);
    const ok = await call(app, summarizeRequest(body(), { Origin: "chrome-extension://abc" }), env);
    expect(ok.res.status).toBe(200);
    expect(ok.res.headers.get("Access-Control-Allow-Origin")).toBe("chrome-extension://abc");
  });

  it("traite 200 avis rapidement avec le faux modèle", async () => {
    const app = createApp({ makeAnalyzer: () => new FakeAnalyzer() });
    const t0 = performance.now();
    const { res, json } = await call(app, summarizeRequest(body(200)));
    expect(res.status).toBe(200);
    expect(json.summary.reviewCount).toBe(200);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe("routes annexes", () => {
  const app = createApp();
  it("GET /health", async () => {
    const { res } = await call(app, new Request("https://relay.test/health"));
    expect(res.status).toBe(200);
  });
  it("404 et 405", async () => {
    expect((await call(app, new Request("https://relay.test/x"))).res.status).toBe(404);
    expect((await call(app, new Request("https://relay.test/v1/summarize"))).res.status).toBe(405);
  });
});
