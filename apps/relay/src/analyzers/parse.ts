import { RawAnalysisSchema, type RawAnalysis } from "@avisclair/core";
import { AnalyzerError } from "./types.js";

/** Valide le JSON renvoyé par un fournisseur. Toute sortie non conforme est rejetée. */
export function parseRawAnalysis(text: string): RawAnalysis {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AnalyzerError("Le modèle n'a pas renvoyé de JSON valide", "invalid_output");
  }
  const parsed = RawAnalysisSchema.safeParse(data);
  if (!parsed.success) throw new AnalyzerError("JSON du modèle non conforme au schéma", "invalid_output");
  return parsed.data;
}
