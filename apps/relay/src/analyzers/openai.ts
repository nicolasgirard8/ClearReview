import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { RawAnalysisSchema, type RawAnalysis } from "@avisclair/core";
import { buildUserMessage, SYSTEM_PROMPT } from "../prompt.js";
import { AnalyzerError, type AnalyzerInput, type ReviewAnalyzer } from "./types.js";

/**
 * Fournisseur OpenAI (API Responses, sortie JSON structurée).
 * Le modèle n'a pas de valeur par défaut : il doit être fixé par la variable MODEL.
 */
export class OpenAIAnalyzer implements ReviewAnalyzer {
  private readonly client: OpenAI;

  constructor(
    apiKey: string,
    readonly model: string,
    client?: OpenAI,
  ) {
    this.client = client ?? new OpenAI({ apiKey, maxRetries: 0 });
  }

  async analyze(input: AnalyzerInput, signal: AbortSignal): Promise<RawAnalysis> {
    let response;
    try {
      response = await this.client.responses.parse(
        {
          model: this.model,
          instructions: SYSTEM_PROMPT,
          input: buildUserMessage(input),
          max_output_tokens: 4000,
          text: { format: zodTextFormat(RawAnalysisSchema, "analyse_avis") },
        },
        { signal },
      );
    } catch (err) {
      if (err instanceof OpenAI.APIUserAbortError) throw err;
      if (err instanceof OpenAI.AuthenticationError) {
        throw new AnalyzerError("Clé d'API OpenAI invalide", "config");
      }
      if (err instanceof OpenAI.APIError) {
        throw new AnalyzerError(`Erreur OpenAI ${err.status ?? ""}`.trim(), "upstream");
      }
      throw err;
    }
    if (!response.output_parsed) {
      throw new AnalyzerError("Réponse du modèle incomplète ou invalide", "invalid_output");
    }
    return response.output_parsed;
  }
}
