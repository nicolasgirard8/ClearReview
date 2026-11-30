/** Liaisons et variables du Worker (voir wrangler.toml). */
export interface Env {
  /** Cache des résumés (7 jours) et compteurs de quota. */
  AVISCLAIR_KV: KVNamespace;
  /** Limiteur par IP (binding « ratelimit » de Cloudflare). Facultatif en local. */
  IP_LIMITER?: RateLimit;

  /** "anthropic" (par défaut), "openai" ou "fake". */
  PROVIDER?: string;
  /** Modèle du fournisseur. Défaut Anthropic : claude-haiku-5-5. Obligatoire pour OpenAI. */
  MODEL?: string;
  /** Secrets (wrangler secret put). */
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;

  /** Analyses non mises en cache autorisées par installation et par jour (défaut 30). */
  DAILY_QUOTA?: string;
  /** Budget de temps du modèle en millisecondes (défaut 7500). */
  ANALYZE_TIMEOUT_MS?: string;
  /** Origines autorisées, séparées par des virgules (ex. chrome-extension://abc…). Vide = toutes. */
  ALLOWED_ORIGINS?: string;
}
