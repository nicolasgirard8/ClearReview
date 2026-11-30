import type { Review } from "@avisclair/core";
import type { Env } from "../src/env.js";

/** KV en mémoire, suffisant pour get/put avec TTL. */
export class MemoryKV {
  store = new Map<string, { value: string; ttl?: number }>();
  async get(key: string, type?: "text" | "json"): Promise<unknown> {
    const entry = this.store.get(key);
    if (!entry) return null;
    return type === "json" ? JSON.parse(entry.value) : entry.value;
  }
  async put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> {
    this.store.set(key, { value, ttl: opts?.expirationTtl });
  }
}

export class CountingLimiter {
  hits = new Map<string, number>();
  constructor(private readonly limitPerKey: number) {}
  async limit({ key }: { key: string }): Promise<{ success: boolean }> {
    const n = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, n);
    return { success: n <= this.limitPerKey };
  }
}

export function makeEnv(overrides: Partial<Env> = {}): Env & { AVISCLAIR_KV: MemoryKV } {
  return {
    AVISCLAIR_KV: new MemoryKV(),
    PROVIDER: "fake",
    DAILY_QUOTA: "3",
    ANALYZE_TIMEOUT_MS: "500",
    ...overrides,
  } as unknown as Env & { AVISCLAIR_KV: MemoryKV };
}

export function makeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    ctx: {
      waitUntil: (p: Promise<unknown>) => pending.push(p),
      passThroughOnException: () => {},
      props: {},
    } as unknown as ExecutionContext,
    flush: () => Promise.all(pending),
  };
}

export const INSTALL_ID = "3f2b8c1e-9a4d-4e2f-8b1a-2c3d4e5f6a7b";

const TEXTS = [
  [5, "Batterie excellente, l'autonomie tient deux jours."],
  [4, "Très bonne qualité de finition, solide."],
  [1, "Trop bruyant, le bruit est insupportable."],
  [2, "Taille trop petite, prenez une taille au-dessus."],
  [5, "Facile à installer, compatible avec mon iPhone."],
  [1, "Tombé en panne au bout d'un an."],
  [4, "Bon rapport qualité prix."],
  [2, "Batterie qui se vide vite, autonomie faible."],
] as const;

export function sampleReviews(n = 40): Review[] {
  return Array.from({ length: n }, (_, i) => {
    const [rating, text] = TEXTS[i % TEXTS.length]!;
    return { id: `fnac-${1000 + i}`, rating, date: "2025-06-01", text: `${text} (#${i})`, verified: i % 3 !== 0 };
  });
}

export function summarizeRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://relay.test/v1/summarize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AvisClair-Install": INSTALL_ID, ...headers },
    body: JSON.stringify(body),
  });
}
