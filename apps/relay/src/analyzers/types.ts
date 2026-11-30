import type { RawAnalysis } from "@avisclair/core";

/** Avis tel que présenté au modèle : alias court (r1, r2…) pour économiser des tokens. */
export interface PromptReview {
  alias: string;
  rating: number;
  verified: boolean;
  text: string;
}

export interface AnalyzerInput {
  reviews: PromptReview[];
}

/**
 * Interface commune aux fournisseurs d'IA. Une implémentation ne renvoie que
 * des libellés et des alias d'avis : la validation et les fréquences sont
 * faites ensuite par `groundAnalysis`, quel que soit le fournisseur.
 */
export interface ReviewAnalyzer {
  readonly model: string;
  analyze(input: AnalyzerInput, signal: AbortSignal): Promise<RawAnalysis>;
}

export class AnalyzerError extends Error {
  constructor(
    message: string,
    readonly kind: "refusal" | "invalid_output" | "upstream" | "config",
  ) {
    super(message);
    this.name = "AnalyzerError";
  }
}
