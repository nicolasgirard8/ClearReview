# Serveur relais AvisClair

Cloudflare Worker entre l'extension et le fournisseur d'IA. Il :

- garde la clé d'API secrète (jamais présente dans l'extension) ;
- met en cache chaque résumé 7 jours par produit (KV `summary:v<prompt>:<site>:<productId>`) ;
- applique deux limites : 10 requêtes/minute par IP (binding Rate Limiting, l'IP n'est pas stockée) et un quota quotidien par installation (`DAILY_QUOTA`, 30 par défaut) — une réponse en cache ne consomme pas de quota ;
- applique les règles anti-hallucination (`@avisclair/core`) : identifiants vérifiés, points sans avis rejetés, fréquences calculées par le code.

## API

`POST /v1/summarize`, en-tête `X-AvisClair-Install: <uuid v4>` :

```json
{ "site": "fnac", "productId": "a17542", "reviews": [
  { "id": "fnac-123", "rating": 4, "date": "2025-03-12", "text": "…", "verified": true }
] }
```

Réponse : `{ "summary": Summary, "cached": boolean }` (voir `packages/core/src/schemas.ts`).
Erreurs : 400 requête invalide, 401 identifiant d'installation absent, 403 origine refusée,
413 trop volumineux, 429 limite atteinte (`Retry-After`), 502 fournisseur en erreur, 504 délai dépassé.

## Fournisseurs

| `PROVIDER` | `MODEL` | Secret |
|---|---|---|
| `anthropic` (défaut) | `claude-haiku-5-5` par défaut | `ANTHROPIC_API_KEY` |
| `openai` | obligatoire | `OPENAI_API_KEY` |
| `fake` | — | aucun (tests, développement) |

Pour ajouter un fournisseur : implémenter `ReviewAnalyzer` (`src/analyzers/types.ts`) et l'enregistrer dans `createAnalyzer`.

## Développement

```bash
pnpm test                                   # tests Vitest (faux modèle, aucun appel réseau)
pnpm dev -- --var PROVIDER:fake             # Worker local sans clé
cp .dev.vars.example .dev.vars              # puis renseigner ANTHROPIC_API_KEY pour le vrai modèle
```

## Déploiement

```bash
npx wrangler kv namespace create AVISCLAIR_KV   # reporter l'id dans wrangler.toml
npx wrangler secret put ANTHROPIC_API_KEY
pnpm deploy
```

Une fois l'extension publiée, renseigner `ALLOWED_ORIGINS = "chrome-extension://<id>"`.
