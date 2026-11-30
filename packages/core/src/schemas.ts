import { z } from "zod";

/** Sites pris en charge par le MVP (un adaptateur par site). */
export const SITES = ["amazon_fr", "fnac", "darty", "cdiscount", "decathlon"] as const;
export const SiteSchema = z.enum(SITES);
export type Site = z.infer<typeof SiteSchema>;

export const MAX_REVIEWS = 200;
export const MAX_REVIEW_CHARS = 4000;

/**
 * Un avis tel qu'envoyé au relais. Uniquement du contenu public :
 * pas d'auteur, pas d'URL, pas de données de compte. `.strict()` rejette
 * tout champ supplémentaire, pour éviter les fuites par inadvertance.
 */
export const ReviewSchema = z
  .object({
    /** Identifiant stable : id natif du site, ou empreinte du texte. */
    id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    rating: z.number().min(1).max(5),
    /** Date ISO (AAAA-MM-JJ) ou null si introuvable. */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    text: z.string().trim().min(1).max(MAX_REVIEW_CHARS),
    verified: z.boolean(),
  })
  .strict();
export type Review = z.infer<typeof ReviewSchema>;

export const AnalyzeRequestSchema = z
  .object({
    site: SiteSchema,
    productId: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
    reviews: z
      .array(ReviewSchema)
      .min(1)
      .max(MAX_REVIEWS)
      .refine((rs) => new Set(rs.map((r) => r.id)).size === rs.length, {
        message: "Identifiants d'avis en double",
      }),
  })
  .strict();
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

/* ---------- Sortie brute du modèle (non fiable) ---------- */

export const GOOD_TO_KNOW_TOPICS = ["taille", "compatibilite", "duree_de_vie"] as const;
export const GoodToKnowTopicSchema = z.enum(GOOD_TO_KNOW_TOPICS);
export type GoodToKnowTopic = z.infer<typeof GoodToKnowTopicSchema>;

export const RawPointSchema = z.object({
  label: z.string(),
  reviewIds: z.array(z.string()),
});
export type RawPoint = z.infer<typeof RawPointSchema>;

export const RawGoodToKnowSchema = RawPointSchema.extend({
  topic: GoodToKnowTopicSchema,
});
export type RawGoodToKnow = z.infer<typeof RawGoodToKnowSchema>;

/** Ce que le modèle doit renvoyer : des libellés et des identifiants. Aucun chiffre. */
export const RawAnalysisSchema = z.object({
  strengths: z.array(RawPointSchema),
  weaknesses: z.array(RawPointSchema),
  goodToKnow: z.array(RawGoodToKnowSchema),
});
export type RawAnalysis = z.infer<typeof RawAnalysisSchema>;

/* ---------- Résumé validé, renvoyé à l'extension ---------- */

export const EvidenceSchema = z.object({
  id: z.string(),
  rating: z.number(),
  date: z.string().nullable(),
  verified: z.boolean(),
  /** Extrait recopié par le code depuis l'avis d'origine, jamais par le modèle. */
  excerpt: z.string(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const PointSchema = z.object({
  label: z.string(),
  /** Nombre d'avis distincts et existants qui évoquent ce point. */
  mentionCount: z.number().int().positive(),
  /** mentionCount / reviewCount, entre 0 et 1. Calculé par le code. */
  frequency: z.number().min(0).max(1),
  /** 2 ou 3 avis d'origine (1 seul si c'est tout ce qui existe). */
  evidence: z.array(EvidenceSchema).min(1).max(3),
});
export type Point = z.infer<typeof PointSchema>;

export const GoodToKnowSchema = PointSchema.extend({ topic: GoodToKnowTopicSchema });
export type GoodToKnow = z.infer<typeof GoodToKnowSchema>;

export const SummarySchema = z.object({
  site: SiteSchema,
  productId: z.string(),
  reviewCount: z.number().int().positive(),
  strengths: z.array(PointSchema).max(5),
  weaknesses: z.array(PointSchema).max(5),
  goodToKnow: z.array(GoodToKnowSchema).max(3),
  /** Nombre de points rejetés faute d'avis cités valides (diagnostic). */
  rejectedPoints: z.number().int().nonnegative(),
  model: z.string(),
  generatedAt: z.string(),
});
export type Summary = z.infer<typeof SummarySchema>;
