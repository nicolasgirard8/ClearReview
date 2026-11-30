import type {
  Evidence,
  GoodToKnow,
  GoodToKnowTopic,
  Point,
  RawAnalysis,
  RawPoint,
  Review,
  Site,
  Summary,
} from "./schemas.js";

export const MAX_POINTS = 5;
export const MAX_EVIDENCE = 3;
export const EXCERPT_CHARS = 280;

export interface GroundingContext {
  site: Site;
  productId: string;
  reviews: Review[];
  model: string;
  now?: Date;
}

/**
 * Applique les règles anti-hallucination à la sortie brute du modèle :
 *  - les identifiants inconnus ou en double sont retirés ;
 *  - un point sans aucun avis valide est rejeté ;
 *  - la fréquence est calculée ici, jamais par le modèle ;
 *  - les extraits sont recopiés depuis les avis d'origine.
 */
export function groundAnalysis(raw: RawAnalysis, ctx: GroundingContext): Summary {
  const byId = new Map(ctx.reviews.map((r) => [r.id, r]));
  const total = ctx.reviews.length;
  if (total === 0) throw new Error("Aucun avis à analyser");

  let rejected = 0;

  const groundList = (points: RawPoint[]): Point[] => {
    const merged = mergeByLabel(points);
    const out: Point[] = [];
    for (const p of merged) {
      const point = groundPoint(p, byId, total);
      if (point) out.push(point);
      else rejected++;
    }
    return sortAndCap(out, MAX_POINTS);
  };

  const strengths = groundList(raw.strengths);
  const weaknesses = groundList(raw.weaknesses);

  // « À savoir » : au plus un point par thème, le plus fréquent.
  const bestByTopic = new Map<GoodToKnowTopic, GoodToKnow>();
  for (const p of raw.goodToKnow) {
    const point = groundPoint(p, byId, total);
    if (!point) {
      rejected++;
      continue;
    }
    const current = bestByTopic.get(p.topic);
    if (!current || point.mentionCount > current.mentionCount) {
      bestByTopic.set(p.topic, { ...point, topic: p.topic });
    }
  }
  const goodToKnow = sortAndCap([...bestByTopic.values()], 3);

  return {
    site: ctx.site,
    productId: ctx.productId,
    reviewCount: total,
    strengths,
    weaknesses,
    goodToKnow,
    rejectedPoints: rejected,
    model: ctx.model,
    generatedAt: (ctx.now ?? new Date()).toISOString(),
  };
}

function groundPoint(p: RawPoint, byId: Map<string, Review>, total: number): Point | null {
  const label = p.label.trim();
  if (!label) return null;
  const ids = [...new Set(p.reviewIds)].filter((id) => byId.has(id));
  if (ids.length === 0) return null;
  const cited = ids.map((id) => byId.get(id)!);
  return {
    label,
    mentionCount: cited.length,
    frequency: computeFrequency(cited.length, total),
    evidence: pickEvidence(cited),
  };
}

/** Fréquence = avis distincts cités / avis analysés, bornée à [0, 1]. */
export function computeFrequency(mentions: number, total: number): number {
  if (total <= 0 || mentions <= 0) return 0;
  return Math.min(1, mentions / total);
}

/** Fusionne les points au libellé identique (casse et accents ignorés). */
function mergeByLabel(points: RawPoint[]): RawPoint[] {
  const map = new Map<string, RawPoint>();
  for (const p of points) {
    const key = normalizeLabel(p.label);
    const existing = map.get(key);
    if (existing) existing.reviewIds = [...existing.reviewIds, ...p.reviewIds];
    else map.set(key, { label: p.label, reviewIds: [...p.reviewIds] });
  }
  return [...map.values()];
}

export function normalizeLabel(label: string): string {
  return label
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function sortAndCap<T extends Point>(points: T[], max: number): T[] {
  // Tri stable : à fréquence égale, l'ordre du modèle est conservé.
  return [...points].sort((a, b) => b.mentionCount - a.mentionCount).slice(0, max);
}

/** Choisit 2 ou 3 avis représentatifs : achats vérifiés d'abord, puis textes les plus riches. */
export function pickEvidence(cited: Review[]): Evidence[] {
  return [...cited]
    .map((r, i) => ({ r, i }))
    .sort(
      (a, b) =>
        Number(b.r.verified) - Number(a.r.verified) ||
        Math.min(b.r.text.length, EXCERPT_CHARS) - Math.min(a.r.text.length, EXCERPT_CHARS) ||
        a.i - b.i,
    )
    .slice(0, MAX_EVIDENCE)
    .map(({ r }) => ({
      id: r.id,
      rating: r.rating,
      date: r.date,
      verified: r.verified,
      excerpt: excerpt(r.text),
    }));
}

export function excerpt(text: string, max = EXCERPT_CHARS): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** « cité dans 18 % des avis » (espace insécable avant %, typographie française). */
export function formatFrequency(frequency: number): string {
  const pct = Math.round(frequency * 100);
  if (pct === 0) return "cité dans moins de 1 % des avis";
  return `cité dans ${pct} % des avis`;
}
