import {
  AnalyzeRequestSchema,
  groundAnalysis,
  SummarySchema,
  type AnalyzeRequest,
  type Summary,
} from "@avisclair/core";
import { AnalyzerError, createAnalyzer, type ReviewAnalyzer } from "./analyzers/index.js";
import type { Env } from "./env.js";
import { PROMPT_VERSION, resolveAliases, toPromptReviews } from "./prompt.js";

export type { Env } from "./env.js";

export const CACHE_TTL_SECONDS = 7 * 24 * 3600;
const QUOTA_TTL_SECONDS = 2 * 24 * 3600;
const MAX_BODY_BYTES = 1_200_000;
const INSTALL_HEADER = "X-AvisClair-Install";
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SummarizeResponse {
  summary: Summary;
  cached: boolean;
}

export interface ErrorResponse {
  error: string;
  message: string;
}

export function cacheKey(req: Pick<AnalyzeRequest, "site" | "productId">): string {
  return `summary:v${PROMPT_VERSION}:${req.site}:${req.productId}`;
}

export function quotaKey(installId: string, now: Date): string {
  return `quota:${now.toISOString().slice(0, 10)}:${installId.toLowerCase()}`;
}

export interface AppDeps {
  makeAnalyzer?: (env: Env) => ReviewAnalyzer;
  now?: () => Date;
}

export function createApp(deps: AppDeps = {}) {
  const makeAnalyzer = deps.makeAnalyzer ?? createAnalyzer;
  const now = deps.now ?? (() => new Date());

  return {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      const cors = corsHeaders(request, env);
      if (cors === null) return json({ error: "forbidden_origin", message: "Origine non autorisée" }, 403);

      const url = new URL(request.url);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (url.pathname === "/health" && request.method === "GET") return json({ ok: true }, 200, cors);
      if (url.pathname !== "/v1/summarize") return json({ error: "not_found", message: "Route inconnue" }, 404, cors);
      if (request.method !== "POST") return json({ error: "method_not_allowed", message: "POST attendu" }, 405, cors);

      const respond = (body: SummarizeResponse | ErrorResponse, status: number, extra: HeadersInit = {}) =>
        json(body, status, { ...cors, ...extra });

      // Identifiant d'installation aléatoire (pas une donnée de compte) : sert au quota.
      const installId = request.headers.get(INSTALL_HEADER) ?? "";
      if (!INSTALL_ID.test(installId)) {
        return respond({ error: "missing_install_id", message: "Identifiant d'installation manquant" }, 401);
      }

      const length = Number(request.headers.get("Content-Length") ?? "0");
      if (length > MAX_BODY_BYTES) return respond({ error: "too_large", message: "Requête trop volumineuse" }, 413);

      let body: unknown;
      try {
        const text = await request.text();
        if (text.length > MAX_BODY_BYTES) return respond({ error: "too_large", message: "Requête trop volumineuse" }, 413);
        body = JSON.parse(text);
      } catch {
        return respond({ error: "invalid_json", message: "JSON invalide" }, 400);
      }
      const parsed = AnalyzeRequestSchema.safeParse(body);
      if (!parsed.success) {
        return respond({ error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Requête invalide" }, 400);
      }
      const req = parsed.data;

      // Limite par IP (sans stockage de l'IP) : protège aussi le cache contre l'aspiration.
      if (env.IP_LIMITER) {
        const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
        const { success } = await env.IP_LIMITER.limit({ key: ip });
        if (!success) {
          return respond({ error: "rate_limited", message: "Trop de requêtes, réessayez dans une minute" }, 429, {
            "Retry-After": "60",
          });
        }
      }

      // 1. Cache par produit : une réponse en cache ne consomme pas de quota.
      const key = cacheKey(req);
      const cachedRaw = await env.AVISCLAIR_KV.get(key, "json");
      const cached = SummarySchema.safeParse(cachedRaw);
      if (cachedRaw && cached.success) return respond({ summary: cached.data, cached: true }, 200);

      // 2. Quota quotidien par installation.
      const today = now();
      const qKey = quotaKey(installId, today);
      const used = Number((await env.AVISCLAIR_KV.get(qKey)) ?? "0");
      const quota = Number(env.DAILY_QUOTA ?? "30");
      if (used >= quota) {
        return respond({ error: "quota_exceeded", message: "Limite quotidienne d'analyses atteinte" }, 429, {
          "Retry-After": String(secondsUntilMidnightUtc(today)),
        });
      }
      // Comptée avant l'appel : une requête qui échoue consomme quand même le quota, contre les abus.
      await env.AVISCLAIR_KV.put(qKey, String(used + 1), { expirationTtl: QUOTA_TTL_SECONDS });

      // 3. Appel au modèle, borné dans le temps.
      const timeoutMs = Number(env.ANALYZE_TIMEOUT_MS ?? "7500");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
      let summary: Summary;
      try {
        const analyzer = makeAnalyzer(env);
        const { input, aliasToId } = toPromptReviews(req.reviews);
        const raw = await analyzer.analyze(input, controller.signal);
        summary = groundAnalysis(resolveAliases(raw, aliasToId), {
          site: req.site,
          productId: req.productId,
          reviews: req.reviews,
          model: analyzer.model,
          now: today,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          return respond({ error: "timeout", message: "L'analyse a pris trop de temps, réessayez" }, 504);
        }
        if (err instanceof AnalyzerError) {
          console.error(JSON.stringify({ event: "analyzer_error", kind: err.kind, message: err.message }));
          const status = err.kind === "config" ? 500 : 502;
          return respond({ error: `analyzer_${err.kind}`, message: "L'analyse a échoué, réessayez plus tard" }, status);
        }
        console.error(JSON.stringify({ event: "unexpected_error", message: String(err) }));
        return respond({ error: "internal", message: "Erreur interne" }, 500);
      } finally {
        clearTimeout(timer);
      }

      // Un résumé vide signale probablement un problème : on ne le met pas en cache.
      if (summary.strengths.length + summary.weaknesses.length > 0) {
        ctx.waitUntil(env.AVISCLAIR_KV.put(key, JSON.stringify(summary), { expirationTtl: CACHE_TTL_SECONDS }));
      }
      console.log(
        JSON.stringify({
          event: "summarized",
          site: req.site,
          reviews: req.reviews.length,
          rejected: summary.rejectedPoints,
          model: summary.model,
        }),
      );
      return respond({ summary, cached: false }, 200);
    },
  };
}

function corsHeaders(request: Request, env: Env): Record<string, string> | null {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (origin && allowed.length > 0 && !allowed.includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin && allowed.length > 0 ? origin : "*",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": `Content-Type, ${INSTALL_HEADER}`,
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function secondsUntilMidnightUtc(d: Date): number {
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - d.getTime()) / 1000));
}


