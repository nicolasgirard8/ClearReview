# AvisClair — Cahier des charges

Extension de navigateur « AvisClair » et son serveur relais.

## Objectif
Sur une fiche produit, résumer les avis en 10 secondes : points forts, défauts qui reviennent, avis suspects.

## Technique
- Extension : Manifest V3, TypeScript, WXT, panneau latéral (chrome.sidePanel) en Preact
- Serveur relais : Cloudflare Worker en TypeScript, cache KV de 7 jours par produit. Il garde la clé d'API secrète et applique des limites d'usage.
- IA : un modèle rapide et peu coûteux, réponse en JSON structuré. Prévoir une interface pour pouvoir changer de fournisseur (Anthropic ou OpenAI).
- Tests : Vitest pour l'extraction et les fréquences, Playwright pour l'extension
- Seul le texte public des avis est envoyé. Jamais d'historique ni de données de compte.

## Sites (un adaptateur par site)
Amazon.fr, Fnac, Darty, Cdiscount, Decathlon. Extraire la note, la date, le texte et l'achat vérifié, jusqu'à 200 avis.

## Fonctionnalités du MVP
1. Bouton « Résumer les avis » sur la fiche. L'analyse ne se lance qu'au clic.
2. Panneau : 3 à 5 points forts et 3 à 5 défauts, chacun avec sa fréquence (« cité dans 18 % des avis »)
3. Encart « À savoir » : taille, compatibilité, durée de vie
4. Chaque point renvoie à 2 ou 3 avis d'origine

## Règles anti-hallucination
- Le modèle renvoie les identifiants des avis qui justifient chaque point
- Les fréquences sont calculées par le code, jamais par le modèle
- Un point sans avis cité est rejeté

## Plus tard (ne pas coder maintenant)
- V2 : indice de faux avis (pics de 5 étoiles, textes quasi identiques, avis non vérifiés), question libre, comparaison de deux produits.
- V3 : Booking, TripAdvisor.

## Critères de réussite
- Résumé en moins de 8 secondes pour 200 avis
- Chaque point relié à au moins un avis réel

## Ordre de travail
1. Serveur relais (avec un faux modèle pour les tests)
2. Adaptateur Fnac
3. Panneau latéral
