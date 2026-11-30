import type { Env } from "../env.js";
import { AnthropicAnalyzer, DEFAULT_ANTHROPIC_MODEL } from "./anthropic.js";
import { FakeAnalyzer } from "./fake.js";
import { OpenAIAnalyzer } from "./openai.js";
import { AnalyzerError, type ReviewAnalyzer } from "./types.js";

export { AnalyzerError, type ReviewAnalyzer } from "./types.js";
export { FakeAnalyzer } from "./fake.js";

/** Choisit le fournisseur d'après la configuration du Worker. */
export function createAnalyzer(env: Env): ReviewAnalyzer {
  const provider = (env.PROVIDER ?? "anthropic").toLowerCase();
  switch (provider) {
    case "anthropic":
      if (!env.ANTHROPIC_API_KEY) throw new AnalyzerError("ANTHROPIC_API_KEY manquante", "config");
      return new AnthropicAnalyzer(env.ANTHROPIC_API_KEY, env.MODEL || DEFAULT_ANTHROPIC_MODEL);
    case "openai":
      if (!env.OPENAI_API_KEY) throw new AnalyzerError("OPENAI_API_KEY manquante", "config");
      if (!env.MODEL) throw new AnalyzerError("MODEL obligatoire avec PROVIDER=openai", "config");
      return new OpenAIAnalyzer(env.OPENAI_API_KEY, env.MODEL);
    case "fake":
      return new FakeAnalyzer();
    default:
      throw new AnalyzerError(`Fournisseur inconnu : ${provider}`, "config");
  }
}
