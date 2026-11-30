import type { GoodToKnowTopic, RawAnalysis, RawGoodToKnow, RawPoint } from "@avisclair/core";
import { AnalyzerError, type AnalyzerInput, type ReviewAnalyzer } from "./types.js";

interface Theme {
  pattern: RegExp;
  strength: string;
  weakness: string;
  topic?: GoodToKnowTopic;
}

/** Thèmes reconnus par mots-clés. La polarité vient de la note de l'avis. */
const THEMES: Theme[] = [
  { pattern: /batterie|autonomie|charge/i, strength: "Bonne autonomie", weakness: "Autonomie décevante" },
  { pattern: /son|audio|bruit|bruyant/i, strength: "Bonne qualité sonore", weakness: "Trop bruyant" },
  { pattern: /qualit[ée]|finition|solide|robuste/i, strength: "Bonne finition", weakness: "Finition médiocre" },
  { pattern: /prix|rapport qualit|cher/i, strength: "Bon rapport qualité-prix", weakness: "Trop cher" },
  { pattern: /livraison|livr[ée]|colis/i, strength: "Livraison rapide", weakness: "Problèmes de livraison" },
  { pattern: /facile|simple|intuiti/i, strength: "Facile à utiliser", weakness: "Prise en main compliquée" },
  { pattern: /taille|grand|petit|dimension/i, strength: "Taille adaptée", weakness: "Taille mal calibrée", topic: "taille" },
  { pattern: /compatib|iphone|android|bluetooth/i, strength: "Bonne compatibilité", weakness: "Compatibilité limitée", topic: "compatibilite" },
  { pattern: /panne|cass[ée]|tenu|dur[ée]e|an(s|n[ée]e)/i, strength: "Bonne durabilité", weakness: "Pannes dans le temps", topic: "duree_de_vie" },
];

export interface FakeAnalyzerOptions {
  /** Latence simulée, en millisecondes. */
  delayMs?: number;
  /** Ajoute des points invalides (id inventés, aucun avis) pour tester les règles anti-hallucination. */
  hallucinate?: boolean;
  /** Fait échouer l'analyse. */
  fail?: AnalyzerError["kind"];
}

/** Faux modèle déterministe, sans réseau, pour les tests et le développement local. */
export class FakeAnalyzer implements ReviewAnalyzer {
  readonly model = "fake";
  calls = 0;

  constructor(private readonly opts: FakeAnalyzerOptions = {}) {}

  async analyze(input: AnalyzerInput, signal: AbortSignal): Promise<RawAnalysis> {
    this.calls++;
    if (this.opts.delayMs) await sleep(this.opts.delayMs, signal);
    if (this.opts.fail) throw new AnalyzerError("Échec simulé", this.opts.fail);

    const strengths: RawPoint[] = [];
    const weaknesses: RawPoint[] = [];
    const goodToKnow: RawGoodToKnow[] = [];

    for (const theme of THEMES) {
      const matching = input.reviews.filter((r) => theme.pattern.test(r.text));
      const pos = matching.filter((r) => r.rating >= 4).map((r) => r.alias);
      const neg = matching.filter((r) => r.rating <= 2).map((r) => r.alias);
      if (pos.length) strengths.push({ label: theme.strength, reviewIds: pos });
      if (neg.length) weaknesses.push({ label: theme.weakness, reviewIds: neg });
      if (theme.topic && matching.length) {
        const label = neg.length > pos.length ? theme.weakness : theme.strength;
        goodToKnow.push({ topic: theme.topic, label, reviewIds: matching.map((r) => r.alias) });
      }
    }

    if (this.opts.hallucinate) {
      strengths.push({ label: "Point inventé", reviewIds: ["r9999", "inexistant"] });
      weaknesses.push({ label: "Point sans preuve", reviewIds: [] });
    }

    return { strengths, weaknesses, goodToKnow };
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });
}
