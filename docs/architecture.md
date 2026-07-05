# Architecture — Bingelog

> Statut : socle M0 (voir `InitialPrompt.md` §16 pour le plan de livraison complet).
> Ce document décrit l'architecture telle que posée par M0 et la trajectoire prévue
> pour les milestones suivants — il ne décrit pas des fonctionnalités déjà livrées
> au-delà de ce périmètre.

## 1. Vue d'ensemble

Bingelog est un monorepo pnpm workspaces + Turborepo composé de trois paquets :

```
apps/
  api/       NestJS + TypeScript strict + Prisma + PostgreSQL — API REST /api/v1
  web/       React 19 + Vite + TypeScript strict — PWA installable
packages/
  shared/    Contrats Zod, enums de domaine, format d'erreur RFC 7807
```

`packages/shared` est la source de vérité unique pour tout ce qui doit être identique
côté API et côté Web (enums métier, schémas de validation, forme des erreurs). Ni
l'API ni le Web ne redéfinissent ces contrats localement.

## 2. Architecture en couches (cible)

Le back-end vise une architecture en couches allégée (« clean architecture »
pragmatique, pas dogmatique) :

- **Domaine** : entités et règles métier, sans dépendance à un framework.
- **Application (use-cases)** : orchestration du domaine, ports vers l'infrastructure.
- **Infrastructure** : Prisma/PostgreSQL, client TMDB, stockage de fichiers d'import.
- **Interface** : contrôleurs NestJS, DTOs/validation Zod, présentation HTTP.

À l'issue de M0, seule la coquille transverse existe (`apps/api/src/main.ts`,
`app.module.ts`, filtre d'exceptions, `/health`) : il n'y a pas encore de module
métier, donc pas encore de séparation domaine/use-cases à proprement parler. Cette
séparation sera introduite au fil des modules (M1 import, M2 tracking, etc.), pas
imposée prématurément sur du code qui n'existe pas encore.

## 3. Bounded contexts prévus

Conformément à `InitialPrompt.md` §7, le découpage en modules suit les bounded
contexts suivants (chacun deviendra un module NestJS + un slice de `packages/shared`
au fur et à mesure de son implémentation) :

| Contexte        | Rôle                                                      | Milestone |
| --------------- | --------------------------------------------------------- | --------- |
| `account/auth`  | Comptes, authentification, RGPD (export/suppression)      | post-M0   |
| `import`        | Ingestion de l'export GDPR, résolution TMDB, rapport      | M1        |
| `catalog`       | Métadonnées séries/films/épisodes via TMDB, cache serveur | M2        |
| `tracking`      | Statuts de suivi, progression par épisode, notes          | M2        |
| `lists`         | Listes personnalisées, favoris                            | M3        |
| `stats`         | Statistiques personnelles                                 | M3        |
| `notifications` | Notifications nouveaux épisodes (optionnel)               | M6        |

## 4. Modèle de données (M0)

Le schéma Prisma (`apps/api/prisma/schema.prisma`) pose les entités cœur validées en
Phase 0 : `User`, `RefreshToken`, `Show`/`Season`/`Episode`, `Movie`, `TrackedItem`,
`EpisodeWatch`, `Rating`, `List`/`ListItem`, `Favorite`, `ImportJob`/`ImportRecord`.

Points structurants :

- **UUID v7** en clé primaire partout (triable par temps de création, contrairement à
  UUID v4), `timestamptz` pour tous les horodatages.
- **Colonnes cibles polymorphes exclusives** : `TrackedItem`, `Rating`, `ListItem` et
  `Favorite` pointent vers un show OU un film (et, pour `Rating`, éventuellement une
  saison ou un épisode) via des colonnes nullables + une contrainte `CHECK
num_nonnulls(...) = 1`. Prisma n'a pas de support déclaratif pour les contraintes
  CHECK arbitraires : elles sont ajoutées à la main dans le SQL de la migration
  initiale (voir les commentaires dans `schema.prisma` et le fichier de migration).
- **Idempotence de l'import** : `ImportJob.fileChecksum` + contrainte unique
  `(userId, fileChecksum)` — réimporter le même fichier ne recrée pas de job. Le détail
  du pipeline d'import (M1) n'est pas encore implémenté ; seule la traçabilité est en
  place.
- **Soft-delete** sur `User.deletedAt` : la suppression de compte ne supprime pas
  physiquement la ligne (l'historique d'import doit pouvoir être audité) ; toute
  requête applicative doit filtrer `deletedAt: null`.
- **Rotation des refresh tokens** : `RefreshToken.familyId` regroupe tous les tokens
  issus d'une même connexion initiale ; la réutilisation d'un token déjà révoqué doit
  invalider toute la famille (à implémenter avec le module `account/auth`).

## 5. API

- REST versionnée `/api/v1` (`VersioningType.URI`, préfixe global `api`).
- Erreurs normalisées **RFC 7807** (`application/problem+json`) via un filtre
  d'exception global (`ProblemDetailsFilter`) — toute erreur, gérée ou non, ressort
  sous la même forme.
- Validation d'entrée via Zod (`nestjs-zod`), pas `class-validator`.
- Documentation **OpenAPI** générée et servie sur `/api/docs`.
- Idempotency-Key sur les opérations sensibles (import, mutations en lot) : prévu
  pour M1, pas encore implémenté (aucune route sensible n'existe encore).

## 6. Sécurité

### Posture M0 (établie)

- **En-têtes de sécurité** via Helmet : CSP stricte, HSTS, `X-Content-Type-Options`,
  `Referrer-Policy`, etc.
- **CORS** explicitement restreint à l'origine du front (`CORS_ORIGIN`, `credentials: true`).
- **Secrets** uniquement via variables d'environnement (`.env`, git-ignoré) ; hook
  pre-commit **gitleaks** actif dès le tout premier commit du dépôt.
- **Logs structurés JSON** (pino / `nestjs-pino`), sans secrets ni données personnelles.
- **Authentification applicative** (email/password, JWT courte durée + refresh tokens
  en rotation, argon2id) — voir `docs/adr/0005-strategie-auth-csrf.md`.
- **Anti-CSRF** : SameSite=Lax + endpoints POST-only + access tokens en JSON
  (défense ASVS L2) — voir `docs/adr/0005-strategie-auth-csrf.md`.
- **Gestion RGPD** : soft-delete avec anonymisation d'email, droit à l'oubli
  — voir `docs/adr/0006-soft-delete-email-rgpd.md`.

### En cours d'ajout (durcissements)

- **Rate limiting** : protection contre les attaques par force brute sur les routes
  sensibles (`/auth/login`, `/auth/register`). À venir.
- **Permissions-Policy** : directive HTTP pour déclarer les permissions du navigateur
  (caméra, micro, localisation, etc.). À venir.
- **Chiffrement au repos** : données sensibles chiffrées en base. Hors périmètre M0,
  évaluation préalable requise (impact sur les requêtes, clés de chiffrement).

## 7. Choix de stack — justification résumée

| Choix                        | Justification                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| pnpm workspaces + Turborepo  | Monorepo léger, cache de build/test incrémental, pas de lock-in à un outil plus lourd (Nx) pour 3 paquets. |
| NestJS + Prisma + PostgreSQL | Voir `docs/adr/0001-backend-nestjs.md`.                                                                    |
| REST + Zod (vs GraphQL)      | Voir `docs/adr/0002-rest-vs-graphql.md`.                                                                   |
| React 19 + Vite + TanStack   | Écosystème mature, typé bout-en-bout avec `packages/shared`, PWA de premier ordre via `vite-plugin-pwa`.   |
| AGPL-3.0 + nom « Bingelog »  | Voir `docs/adr/0003-licence-et-nom.md`.                                                                    |
| Clever Cloud                 | Voir `docs/adr/0004-deploiement-clever-cloud.md`.                                                          |
| Shared Kernel (`@bingelog/shared`) | Source de vérité unique pour les enums métier, DTOs, schémas Zod. Voir `docs/adr/0007-shared-kernel.md`. |

### Pattern : monolithe modulaire Prisma

Le schéma Prisma (`apps/api/prisma/schema.prisma`) est **unique et partagé** par tous
les modules (contextes métier). Il n'y a pas de schéma par module. Cette approche
accepte un couplage léger au niveau données, tout en maintenant une séparation stricte
au niveau code (chaque module NestJS gère ses propres entités, repositories, use-cases).

**Justification** : Pour un petit monorepo (3-4 contextes), un seul schéma permet :
- Une source de vérité unique pour la structure de données
- Des migrations versionnées et coordonnées
- Une maintenabilité simplifiée

À mesure que le projet grandit (M4+), cette approche sera réévaluée ; une séparation
par schéma partiel (ex. `account` + `content`) sera possible si des équipes indépendantes
requièrent une autonomie de déploiement.

## 8. Ce qui reste à faire après M0

- **Durcissements sécurité** : rate limiting, Permissions-Policy. Voir §6 ci-dessus.
- **Suppression RGPD** : anonymisation d'email à l'effacement de compte (fin de
  l'implémentation du soft-delete). Voir `docs/adr/0006-soft-delete-email-rgpd.md`.
- **M1** — Import GDPR fiable : en attente de l'export réel à inspecter (voir
  `docs/import-schema.md`).
- **M2 à M6** : voir `InitialPrompt.md` §16.
