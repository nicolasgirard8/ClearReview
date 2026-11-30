# AvisClair

Extension de navigateur qui résume les avis d'une fiche produit en 10 secondes, et son serveur relais.
Cahier des charges : [SPEC.md](SPEC.md).

| Paquet | Rôle | État |
|---|---|---|
| `packages/core` | Schémas partagés, règles anti-hallucination, calcul des fréquences | ✅ |
| `apps/relay` | Cloudflare Worker : cache KV 7 jours, limites d'usage, fournisseurs d'IA | ✅ ([README](apps/relay/README.md)) |
| `apps/extension` | WXT + Preact : adaptateurs par site, panneau latéral | à venir (Fnac d'abord) |

```bash
pnpm install
pnpm test        # tous les tests
pnpm typecheck
```

## Confidentialité

Seuls la note, la date, le texte et la mention « achat vérifié » des avis publics sont envoyés.
Le relais refuse tout autre champ (schéma strict). Aucun historique, compte ou cookie n'est transmis ;
le quota s'appuie sur un identifiant aléatoire généré à l'installation, et l'IP n'est pas conservée.
