import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { RawAnalysisSchema, type RawAnalysis } from "@avisclair/core";
import { parseRawAnalysis } from "./parse.js";
import { buildUserMessage, SYSTEM_PROMPT } from "../prompt.js";
import { AnalyzerError, type AnalyzerInput, type ReviewAnalyzer } from "./types.js";

export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";

export class AnthropicAnalyzer implements ReviewAnalyzer {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string = DEFAULT_ANTHROPIC_MODEL,
    client?: Anthropic,
  ) {
    // Pas de nouvelle tentative automatique : le budget total est de 8 secondes.
    this.client = client ?? new Anthropic({ apiKey, maxRetries: 0 });
  }

  async analyze(input: AnalyzerInput, signal: AbortSignal): Promise<RawAnalysis> {
    let response;
    try {
      response = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: 4000,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildUserMessage(input) }],
          // Effort bas : tâche d'extraction simple, la latence prime.
          output_config: { effort: "low", format: zodOutputFormat(RawAnalysisSchema) },
        },
        { signal },
      );
    } catch (err) {
      if (err instanceof Anthropic.APIUserAbortError) throw err;
      if (err instanceof Anthropic.AuthenticationError) {
        throw new AnalyzerError("Clé d'API Anthropic invalide", "config");
      }
      if (err instanceof Anthropic.APIError) {
        throw new AnalyzerError(`Erreur Anthropic ${err.status ?? ""}`.trim(), "upstream");
      }
      throw err;
    }

    if (response.stop_reason === "refusal") {
      throw new AnalyzerError("Le modèle a refusé la requête", "refusal");
    }
    if (response.stop_reason === "max_tokens") {
      throw new AnalyzerError("Réponse du modèle tronquée", "invalid_output");
    }
    // On vérifie nous-mêmes stop_reason avant de lire le JSON (parse() lèverait une erreur générique).
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return parseRawAnalysis(text);
  }
}
