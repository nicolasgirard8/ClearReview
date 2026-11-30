import { describe, expect, it } from "vitest";
import {
  AnalyzeRequestSchema,
  computeFrequency,
  excerpt,
  formatFrequency,
  groundAnalysis,
  reviewFingerprint,
  type RawAnalysis,
  type Review,
} from "../src/index.js";

function makeReviews(n: number): Review[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `r${i + 1}`,
    rating: (i % 5) + 1,
    date: "2025-03-12",
    text: `Avis numéro ${i + 1}. ${"bla ".repeat(i % 7)}`,
    verified: i % 2 === 0,
  }));
}

const ctx = (reviews: Review[]) => ({
  site: "fnac" as const,
  productId: "a123",
  reviews,
  model: "test",
  now: new Date("2026-01-01T00:00:00Z"),
});

const empty: RawAnalysis = { strengths: [], weaknesses: [], goodToKnow: [] };

describe("computeFrequency", () => {
  it("divise les mentions par le total", () => {
    expect(computeFrequency(18, 100)).toBe(0.18);
    expect(computeFrequency(1, 3)).toBeCloseTo(0.3333);
  });
  it("gère les cas limites", () => {
    expect(computeFrequency(0, 10)).toBe(0);
    expect(computeFrequency(5, 0)).toBe(0);
    expect(computeFrequency(12, 10)).toBe(1);
  });
});

describe("formatFrequency", () => {
  it("formate en pourcentage arrondi, typographie française", () => {
    expect(formatFrequency(0.18)).toBe("cité dans 18 % des avis");
    expect(formatFrequency(0.004)).toBe("cité dans moins de 1 % des avis");
    expect(formatFrequency(1)).toBe("cité dans 100 % des avis");
  });
});

describe("groundAnalysis", () => {
  const reviews = makeReviews(50);

  it("calcule la fréquence par le code, à partir des identifiants distincts", () => {
    const ids = reviews.slice(0, 9).map((r) => r.id);
    const s = groundAnalysis(
      { ...empty, strengths: [{ label: "Bonne autonomie", reviewIds: [...ids, ids[0]!] }] },
      ctx(reviews),
    );
    expect(s.strengths).toHaveLength(1);
    expect(s.strengths[0]!.mentionCount).toBe(9);
    expect(s.strengths[0]!.frequency).toBeCloseTo(0.18);
    expect(s.reviewCount).toBe(50);
  });

  it("retire les identifiants inventés", () => {
    const s = groundAnalysis(
      { ...empty, weaknesses: [{ label: "Bruyant", reviewIds: ["r1", "r999", "fake"] }] },
      ctx(reviews),
    );
    expect(s.weaknesses[0]!.mentionCount).toBe(1);
    expect(s.weaknesses[0]!.evidence.map((e) => e.id)).toEqual(["r1"]);
  });

  it("rejette un point sans avis cité, ou dont tous les avis sont inventés", () => {
    const s = groundAnalysis(
      {
        strengths: [
          { label: "Sans preuve", reviewIds: [] },
          { label: "Preuves inventées", reviewIds: ["x1", "x2"] },
          { label: "Valide", reviewIds: ["r2"] },
        ],
        weaknesses: [{ label: "  ", reviewIds: ["r3"] }],
        goodToKnow: [{ topic: "taille", label: "Taille petit", reviewIds: ["nope"] }],
      },
      ctx(reviews),
    );
    expect(s.strengths.map((p) => p.label)).toEqual(["Valide"]);
    expect(s.weaknesses).toEqual([]);
    expect(s.goodToKnow).toEqual([]);
    expect(s.rejectedPoints).toBe(4);
  });

  it("chaque point conservé est relié à au moins un avis réel", () => {
    const s = groundAnalysis(
      {
        strengths: Array.from({ length: 8 }, (_, i) => ({
          label: `Point ${i}`,
          reviewIds: i % 3 === 0 ? ["zzz"] : [`r${i + 1}`, `r${i + 10}`],
        })),
        weaknesses: [],
        goodToKnow: [],
      },
      ctx(reviews),
    );
    const known = new Set(reviews.map((r) => r.id));
    for (const p of s.strengths) {
      expect(p.evidence.length).toBeGreaterThanOrEqual(1);
      for (const e of p.evidence) expect(known.has(e.id)).toBe(true);
    }
  });

  it("garde au plus 5 points, triés par fréquence décroissante", () => {
    const s = groundAnalysis(
      {
        ...empty,
        strengths: Array.from({ length: 7 }, (_, i) => ({
          label: `P${i}`,
          reviewIds: reviews.slice(0, i + 1).map((r) => r.id),
        })),
      },
      ctx(reviews),
    );
    expect(s.strengths.map((p) => p.label)).toEqual(["P6", "P5", "P4", "P3", "P2"]);
  });

  it("fusionne les libellés identiques (casse, accents)", () => {
    const s = groundAnalysis(
      {
        ...empty,
        strengths: [
          { label: "Très léger", reviewIds: ["r1", "r2"] },
          { label: "tres leger", reviewIds: ["r2", "r3"] },
        ],
      },
      ctx(reviews),
    );
    expect(s.strengths).toHaveLength(1);
    expect(s.strengths[0]!.mentionCount).toBe(3);
  });

  it("limite les preuves à 3, achats vérifiés en premier, extraits recopiés", () => {
    const s = groundAnalysis(
      { ...empty, strengths: [{ label: "X", reviewIds: ["r2", "r4", "r1", "r3", "r5"] }] },
      ctx(reviews),
    );
    const ev = s.strengths[0]!.evidence;
    expect(ev).toHaveLength(3);
    expect(ev.every((e) => e.verified)).toBe(true); // r1, r3, r5 sont vérifiés
    for (const e of ev) {
      const src = reviews.find((r) => r.id === e.id)!;
      expect(src.text.replace(/\s+/g, " ").trim().startsWith(e.excerpt.replace(/…$/, ""))).toBe(true);
    }
  });

  it("garde un seul « À savoir » par thème, le plus cité", () => {
    const s = groundAnalysis(
      {
        ...empty,
        goodToKnow: [
          { topic: "taille", label: "Taille petit", reviewIds: ["r1", "r2", "r3"] },
          { topic: "taille", label: "Taille normalement", reviewIds: ["r4"] },
          { topic: "compatibilite", label: "Compatible iPhone", reviewIds: ["r5"] },
        ],
      },
      ctx(reviews),
    );
    expect(s.goodToKnow.map((g) => [g.topic, g.label])).toEqual([
      ["taille", "Taille petit"],
      ["compatibilite", "Compatible iPhone"],
    ]);
  });
});

describe("excerpt", () => {
  it("coupe sur un mot et ajoute une ellipse", () => {
    const long = "mot ".repeat(200);
    const e = excerpt(long, 50);
    expect(e.length).toBeLessThanOrEqual(51);
    expect(e.endsWith("mot…")).toBe(true);
  });
});

describe("AnalyzeRequestSchema", () => {
  const base = { site: "fnac", productId: "a1", reviews: makeReviews(3) };
  it("accepte une requête valide", () => {
    expect(AnalyzeRequestSchema.safeParse(base).success).toBe(true);
  });
  it("refuse les champs non prévus (pas de données de compte)", () => {
    const withAuthor = { ...base, reviews: [{ ...base.reviews[0], author: "Jean" }] };
    expect(AnalyzeRequestSchema.safeParse(withAuthor).success).toBe(false);
    expect(AnalyzeRequestSchema.safeParse({ ...base, userId: "u" }).success).toBe(false);
  });
  it("refuse plus de 200 avis et les identifiants en double", () => {
    expect(AnalyzeRequestSchema.safeParse({ ...base, reviews: makeReviews(201) }).success).toBe(false);
    const dup = makeReviews(2).map((r) => ({ ...r, id: "same" }));
    expect(AnalyzeRequestSchema.safeParse({ ...base, reviews: dup }).success).toBe(false);
  });
});

describe("reviewFingerprint", () => {
  it("est stable et insensible aux espaces et à la casse", () => {
    expect(reviewFingerprint("Super  produit", 5, "2025-01-01")).toBe(
      reviewFingerprint("super produit ", 5, "2025-01-01"),
    );
    expect(reviewFingerprint("Super produit", 4, "2025-01-01")).not.toBe(
      reviewFingerprint("Super produit", 5, "2025-01-01"),
    );
  });
});
