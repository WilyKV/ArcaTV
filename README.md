# Bingelog

Bingelog est une PWA de suivi de séries et de films (bibliothèque, progression par épisode,
watchlist, calendrier, notes, statistiques, listes/favoris), pensée pour importer de façon
fiable un export GDPR d'un service tiers. Projet original, sans lien avec TV Time (aucun
usage de sa marque ou de ses assets) — voir `docs/adr/0003-licence-et-nom.md`.

> Statut actuel : **M0 — socle technique** (monorepo, tooling, CI, schéma DB, squelettes
> API/Web). Aucune logique métier (auth, import GDPR) n'est encore implémentée ; elle
> arrivera en TDD dans les milestones suivants (voir `docs/architecture.md`).

## Stack

- **Monorepo** : pnpm workspaces + Turborepo (`apps/api`, `apps/web`, `packages/shared`).
- **Backend** : NestJS + TypeScript strict + Prisma + PostgreSQL. API REST versionnée
  `/api/v1`, erreurs normalisées RFC 7807 (`application/problem+json`), OpenAPI.
- **Frontend** : React 19 + TypeScript strict + Vite + Tailwind CSS + `vite-plugin-pwa`
  (Workbox) + TanStack Query + TanStack Router.
- **Contrats partagés** : `packages/shared` — schémas Zod, enums, types DTO, format d'erreur,
  consommés par l'API et le Web (une seule source de vérité).
- **Licence** : AGPL-3.0-only (voir `LICENSE` et `docs/adr/0003-licence-et-nom.md`).

## Prérequis

- Node.js ≥ 20
- pnpm ≥ 10 (`corepack enable` recommandé)
- Docker + Docker Compose (pour Postgres en local et/ou le lancement complet en conteneurs)
- [gitleaks](https://github.com/gitleaks/gitleaks#installing) installé localement : un hook
  pre-commit bloque tout commit contenant un secret probable (exigence sécurité non
  négociable, voir `docs/architecture.md`).

## Installation

```bash
corepack enable            # active la version de pnpm définie dans package.json
pnpm install                # installe les dépendances de tout le monorepo
cp .env.example .env        # renseigne les variables d'environnement (jamais commit .env)
```

## Lancer le projet en développement

### Option A — tout en local (Node sur l'hôte, Postgres seul en conteneur)

```bash
docker compose up -d postgres
pnpm --filter @bingelog/api prisma:migrate:dev
pnpm --filter @bingelog/api prisma:seed
pnpm dev                    # lance apps/api et apps/web en parallèle (Turborepo)
```

- Web : http://localhost:5181
- API : http://localhost:3080/api/v1 (health check : http://localhost:3080/api/v1/health)

### Option B — tout en conteneurs

```bash
docker compose up --build
```

| Service   | Port hôte | Notes                                              |
| --------- | --------- | --------------------------------------------------- |
| web       | 5181      | Vite dev server                                      |
| api       | 3080      | NestJS (mappé vers le port interne 3000)             |
| postgres  | 5532      | PostgreSQL 16                                        |
| maildev   | 1080/1081 | SMTP de dev + UI web (profil optionnel `maildev`)    |

Ces ports ont été choisis pour ne pas entrer en conflit avec d'autres projets déjà en cours
d'exécution sur la machine de développement (ex. ports par défaut 3000/5173/5432 déjà pris).

## Tests

```bash
pnpm test                 # tests unitaires de tous les workspaces
pnpm test:integration      # tests d'intégration (DB via testcontainers) — voir apps/api
pnpm lint                  # ESLint sur tout le monorepo
pnpm typecheck              # tsc --noEmit sur tout le monorepo
pnpm format:check           # vérifie le formatage Prettier
```

## Build

```bash
pnpm build                 # build packages/shared, apps/api, apps/web via Turborepo
```

## Déploiement

Cible envisagée : Clever Cloud (voir `docs/adr/0004-deploiement-clever-cloud.md`). Les
Dockerfiles multi-stage (`apps/api/Dockerfile`, `apps/web/Dockerfile`) produisent des images
minimales tournant en utilisateur non-root, utilisables aussi bien en local
(`docker-compose.yml`) que par la CI/CD cible.

## Documentation

- `docs/architecture.md` — vue d'ensemble des couches, bounded contexts, choix de stack.
- `docs/adr/` — Architecture Decision Records.
- `docs/import-schema.md` — placeholder : le schéma réel de l'export GDPR sera documenté dès
  réception d'un export réel (interdiction de coder l'import contre un schéma supposé).

## Sécurité & conformité

Secrets uniquement via variables d'environnement (`.env`, git-ignoré). Hook pre-commit
gitleaks actif (`.gitleaks.toml`). Voir `docs/architecture.md` pour le détail des mesures
OWASP/RGPD prévues.

## Roadmap

Voir `InitialPrompt.md` (§16) pour le détail des milestones M0 → M6. Prochaines étapes après
ce socle : auth applicative (TDD), puis M1 — import GDPR fiable, dès réception d'un export
réel à inspecter.
