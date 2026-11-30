/**
 * Identifiant stable d'un avis quand le site n'en fournit pas :
 * empreinte FNV-1a 32 bits du texte normalisé, de la note et de la date.
 * Stable entre utilisateurs, pour que le cache par produit reste cohérent.
 */
export function reviewFingerprint(text: string, rating: number, date: string | null): string {
  const input = `${rating}|${date ?? ""}|${text.replace(/\s+/g, " ").trim().toLowerCase()}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `h${(h >>> 0).toString(36)}`;
}
