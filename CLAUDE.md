# CLAUDE.md — Mémoire Bingelog

## Vue d'ensemble

**Bingelog** est une application web-first de suivi de séries et films, du type « TV Time », conçue comme une PWA installable. Son **cœur fonctionnel** est l'import fiable de l'export GDPR de TV Time (plateforme fermant le 15/07/2026).

- **Licence** : AGPL-3.0-only
- **Marque** : identité originale (assets propres, aucune mention « TV Time » en UI sauf phrase factuelle d'import)
- **Stack** : NestJS 11 backend + React 19 + Vite + TanStack, PostgreSQL, pnpm workspaces 10.33.4 + Turborepo

## Priorités (ordre décroissant)

1. **Fiabilité de l'import** : garantir que l'export GDPR TV Time s'intègre sans perte de données
2. **Sécurité** : auth robuste, isolation IDOR, secrets en env uniquement
3. **Qualité / Maintenabilité** : TDD Red→Green→Refactor, clean architecture, convention over configuration
4. **Parité fonctionnelle** : tous les champs de suivi TV Time couverts
5. **Esthétique** : UI/UX polis (last priority)

## Structure monorepo

```
TVTimeRenew/
├── apps/
│   ├── api/              (NestJS 11 backend)
│   └── web/              (React 19 + Vite frontend)
├── packages/
│   └── shared/           (contrats Zod : @bingelog/shared)
├── docs/
│   ├── adr/              (Architecture Decision Records)
│   └── import-schema.md  (export GDPR TV Time réel)
└── [CLAUDE.md, todo.md]  (mémoire projet et suivi)
```

**Package manager** : pnpm 10.33.4 workspaces + Turborepo orchestration

## Stack technique

### Backend (`apps/api`)
- **Framework** : NestJS 11 (clean architecture 4 couches : domain → application → infrastructure → interface)
- **ORM** : Prisma 5.22 + PostgreSQL
- **Tests** : Jest ESM (`NODE_OPTIONS=--experimental-vm-modules`)
  - Unit/specs colocalisées : `src/**/*.spec.ts`
  - Intégration/e2e : `test/**/*.spec.ts` (Postgres via testcontainers, TMDB toujours mocké)
- **Auth** : argon2id + JWT (HS256, access 15 min + refresh opaque)
- **Sécurité** : gitleaks pre-commit, helmet, pino redact, rate limiting nestjs/throttler
- **Ports locaux** : API **3080** (`.env`, git-ignoré)

### Frontend (`apps/web`)
- **Framework** : React 19 + Vite dev server
- **Routing** : TanStack Router (code-based)
- **State/Queries** : TanStack Query + Zod
- **Styling** : Tailwind v4 (CSS-first)
- **i18n** : i18next (fr/en)
- **PWA** : vite-plugin-pwa (installable)
- **Tests** : Vitest + React Testing Library
- **Ports locaux** : web **5180** (`.env`, git-ignoré)

### Shared (`packages/shared`)
- **Contrats** : schémas Zod `.strict()`, source de vérité API↔front
- **Tests** : Vitest
- **Exports** : `@bingelog/shared` (npm)

## Commandes clés

```bash
# Développement
make dev                                    # Docker Postgres + API watch + Vite (fait tout)
make db/api/web/migrate/seed/stop          # Tâches individuelles

# Checks globaux (tout le workspace)
pnpm -w typecheck
pnpm -w lint

# Par package
pnpm --filter @bingelog/{api,web,shared} test
pnpm --filter @bingelog/{api,web,shared} build
pnpm --filter @bingelog/{api,web,shared} lint
```

**DB** : Postgres sur port **5533** (`.env`)

## Conventions d'architecture

### Ports et Injection de dépendances
- Ports = interfaces structurelles + tokens DI (`Symbol`)
- Use-cases dans `application/use-cases`
- Ports dans `application/ports`
- Adapters/repositories dans `infrastructure`
- Controllers/DTO/module/filtres dans `interface`

### DTOs & Validation
- DTOs via `nestjs-zod` : `createZodDto(schema)`
- Schémas Zod toujours dans `@bingelog/shared` (jamais redéclarés côté front)
- `.strict()` obligatoire

### Isolation IDOR/BOLA (ADR-0009)
- `userId` UNIQUEMENT via `@CurrentUser()` (JWT), JAMAIS du body/query/param
- Repositories systématiquement scoperés par userId
- Réponse uniforme 404 (jamais 403, anti-énumération)

### Idempotence (ADR-0010)
- Contraintes UNIQUE + upsert / catch `P2002` Prisma
- Les opérations import doivent idempotentes (checksums, batching appliqué sans réutilisation use-cases 1-par-1)

### Gestion d'erreurs
- RFC 7807 (`application/problem+json`)
- Filtres **per-module** (`@UseFilters`) + repli global `ProblemDetailsFilter`

### Authentification & Sécurité
- **Hash** : argon2id
- **Access token** : JWT HS256, 15 min, header Bearer
- **Refresh token** : opaque (SHA-256), rotation, réutilisation détectée → révocation
  - Cookie httpOnly `refresh_token`
  - `Secure` : off en `development` (http), on ailleurs
  - `SameSite=Lax`
- **Guard JWT** : fail-closed global, `@Public()` par route explicite
- **Secrets** : env uniquement, jamais hardcodés

### Rate limiting
- `@nestjs/throttler` + `THROTTLER_CONFIG` partagé
- Buckets nommés : `@Throttle`/`@SkipThrottle` exhaustifs par route

### Frontend
- Imports ESM : `.js` obligatoires (bundle Vite)
- Access token : mémoire uniquement (jamais localStorage)
- `apiRequest` : `credentials:'include'` + retry-on-401 dédupliqué
- Bootstrap auth : idempotent, compatible StrictMode

### TDD & Commits
- **Cycle** : Red (tdd-writer) → Green (developer) → Refactor (refactorer)
- **Commits** : Conventional Commits, petits & atomiques
- **Pre-commit** : gitleaks
- **Logs** : pino + redact PII/secrets

### Sécurité générale
- Validation Zod partout (input)
- CSP/HSTS/Permissions-Policy (helmet)
- CORS credentialed restreint
- Client TMDB anti-SSRF
- Pas de PII/secret en logs

## Architecture Decision Records (ADRs)

Voir `docs/adr/` :

| ADR | Titre | Résumé |
|-----|-------|--------|
| 0001 | Backend NestJS | NestJS 11 + Prisma clean archi |
| 0002 | REST vs GraphQL | REST (RFC 7807, plus simple) |
| 0003 | Licence & Nom | AGPL-3.0-only, marque originale |
| 0006 | Soft-delete email RGPD | Colonne tombstone pour RGPD Article 17 |
| 0007 | Shared Kernel | Zod en `@bingelog/shared` |
| 0008 | Auth Guard global | Guard JWT fail-closed, `@Public()` explicite |
| 0009 | Isolation BOLA/IDOR | userId via `@CurrentUser()`, 404 uniforme |
| 0010 | Idempotence | Contraintes UNIQUE + upsert, catch P2002 |
| 0011 | Déclenchement async | Fire-and-forget + reprise au boot, mono-instance |

## Import GDPR TV Time

**Phase 0 complete** : inspection de l'export réel → `docs/import-schema.md` (source de vérité)

Tranches TDD en cours (`feat/front-m2`) :
- **T-a** : Parseurs domaine
- **T-b** → **T-g** : Upload, résolution (series+episodes), films+favoris, notes+listes, rapport+progression, UI

Voir `todo.md` pour l'avancement détaillé et `docs/import-schema.md` pour le schéma d'export.

## Références

- **TODO** : `todo.md` (source de vérité avancement)
- **Import schema** : `docs/import-schema.md`
- **ADRs** : `docs/adr/`
- **InitialPrompt** : `InitialPrompt.md` (contexte historique)

---

**Dernière mise à jour** : juillet 2026 | Branche : `feat/front-m2`
