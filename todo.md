# TODO — Suivi d'avancement Bingelog

> **Source de vérité** : ce fichier synthétise l'état du projet. À tenir à jour après chaque jalon.
> Branche actuelle : `feat/front-m2` | État : Juillet 2026

---

## ✅ Fait

### Modules backend + frontend (MVP complet)

- [x] **Module Auth/Account**
  - [x] register / login / refresh / logout
  - [x] `GET /auth/me`
  - [x] **RGPD** : `DELETE /auth/me` (purge cascade) + `GET /auth/me/export`

- [x] **Module Catalog**
  - [x] Recherche TMDB
  - [x] Fiches show/movie (agrégats)
  - [x] Résolution par titre + ID externe (TVDB/IMDB)
  - [x] get-or-sync + cache

- [x] **Module Tracking**
  - [x] Tracked items + statuts
  - [x] Progression + next-episode
  - [x] Marquage épisode/saison
  - [x] Bibliothèque paginée

- [x] **Module Favorites** (backend + frontend)

- [x] **Module Lists** (backend + frontend)
  - [x] CRUD listes
  - [x] CRUD items
  - [x] Réordonnancement

- [x] **Module Ratings**
  - [x] Upsert / by-target / list / delete
  - [x] 4 cibles polymorphes (Show, Season, Episode, Movie)
  - [x] Gate qualité 2× GO
  - [x] Lot 1 sécurité (throttler catalog + isolation by-target)
  - [x] Lot 2 architecture (`CatalogTargetLocatorPort` extrait, ISP restauré)

### Frontend M2 (Module C complet, T0→T6)

- [x] Socle API (retry-401, token store, guard, splash)
- [x] Inscription / Connexion
- [x] Bibliothèque
- [x] Recherche TMDB
- [x] Fiches (favori ❤️ + note ⭐ + ajout liste 📋)
- [x] Marquage épisode / Saison
- [x] Favoris
- [x] Notes
- [x] Listes (détail + réordonnancement)
- [x] ~576 tests frontend

### Infrastructure & dette technique

- [x] Migration **NestJS 11** (clôt GHSA-36xv)
- [x] Fix boot Swagger (union query)
- [x] Makefile dev (Docker Postgres + API watch + Vite en 1 cmd)
- [x] Zone de dépôt import git-ignorée
- [x] Monorepo typecheck / lint propres

### Bugs corrigés (trouvés en test)

- [x] Cookie `Secure` sur http
- [x] Double-refresh StrictMode
- [x] Crash boot NestJS 11

### État des tests

- [x] Shared : 339 tests ✅
- [x] Web : 576 tests ✅
- [x] API : 604 unit + 333 intégration ✅

---

## 🔄 En cours — M1 : Import GDPR TV Time (LE CŒUR)

**Priorité absolue** : fiabilité de l'import (zéro perte de données, résolution exhaustive)

### Phase 0 ✅ Complete
- [x] Inspection export réel TV Time
- [x] Documentation schéma → `docs/import-schema.md`
  - 7161 épisodes vus (séries = ids TheTVDB)
  - 188 séries suivies
  - Films = titre
  - v2 polymorphe

### Décisions validées ✅
- [x] Upload ZIP + extraction
- [x] Échelle notes conservatrice (1-10)
- [x] `watchedAt` = plus ancien
- [x] Résolution séquentielle
- [x] Statut `COMPLETED_WITH_ERRORS` si non-résolus
- [x] Traitement async (202 + polling) + reprise au boot
- [x] Application idempotent batchée (UNIQUE constraints + upsert, jamais réutilisation use-cases 1-par-1)

### Tranches TDD (Red → Green → Refactor)

- [x] **T-a : Parseurs domaine** — CSV robuste, dates µs/ISO/float, Go-map, parseur v2 polymorphe, union ImportItem (72 tests)
  - [ ] Parser ZIP→fichiers JSON
  - [ ] Domaine Show / Episode / Movie / Rating / UserTracking
  - [ ] Tests unitaires domaine

- [x] **T-b (cœur) : ImportJob + idempotence checksum + upload HTTP + e2e** ✅ **COMPLET** — contrat shared, ports, use-case create-import-job idempotent, hasher SHA-256, repo Prisma (isolation + UNIQUE). Endpoint POST `/import` (multipart ZIP validation), endpoint GET `/import/:id` + GET `/import` (list), isolation IDOR par userId, 404 uniforme. ZipArchiveReader durci (fflate, anti zip-slip POSIX/Windows, anti zip-bomb MAX_DECOMPRESSED_BYTES=500MiB), RFC 7807 ImportErrorFilter (404/413/422).
  - [x] Endpoint POST `/import` (multipart ZIP)
  - [x] Entity ImportJob (status, checksum, error report)
  - [x] Idempotence via checksum
  - [x] Tests intégration + e2e (15 tests : upload, IDOR, 413, 422, zip-slip)

- [ ] **T-c : Résolution séries + épisodes vus** (cœur)
  - [ ] Call TMDB getShowByTheTVDBId (cache)
  - [ ] Résolution tous épisodes vus par numéro
  - [ ] Gestion erreurs (non-trouvé → `UNRESOLVED`, log)
  - [ ] Tests intégration TMDB + Postgres

- [ ] **T-d : Films + favoris**
  - [ ] Résolution films par titre (TMDB)
  - [ ] Import favoris séries/films
  - [ ] Tests

- [ ] **T-e : Notes + listes**
  - [ ] Conversion échelle notes TV Time → 1-10
  - [ ] Upsert ratings
  - [ ] Import listes + items
  - [ ] Tests

- [ ] **T-f : Rapport non-résolus + progression**
  - [ ] Rapport détail (séries non trouvées, épisodes non-résolus, etc.)
  - [ ] Progression polling frontend
  - [ ] Tests

- [ ] **T-g : UI upload + suivi**
  - [ ] Écran upload ZIP
  - [ ] Progression en temps réel
  - [ ] Affichage rapport erreurs
  - [ ] Tests frontend

---

## 📋 Backlog — « App ultra complète » (post-M1)

### Expérience utilisateur

- [ ] **Accueil riche**
  - Suggestions / recommandations
  - Reprendre « continuer à regarder »

- [ ] **Calendrier des sorties**
  - Prochains épisodes des séries suivies
  - Notifications

- [ ] **Statistiques de visionnage**
  - Temps total, séries/films, distributions par genre, etc.

### RGPD & UX

- [ ] **UI export / suppression de compte**
  - Endpoints backend existent (`GET /auth/me/export`, `DELETE /auth/me`)
  - Manque UI frontend

### Durcissements production

- [ ] **Job broker durable** (BullMQ)
  - Remplacer async traitement import par queue robuste
  - Reprise après crash

- [ ] **Cache runtime PWA** (offline-first)
  - Vite plugin PWA configuration avancée

- [ ] **Notifications push**
  - Nouveaux épisodes des séries suivies

- [ ] **E2E Playwright**
  - Import workflow complet
  - CRUDL couvert

### Broutilles

- [ ] **Fix warning lint** `react-refresh`
  - Déplacer `useAuth` hook dans fichier dédié (remédier `AuthContext`)

---

## Métriques & Santé

| Élément | État | Notes |
|---------|------|-------|
| Tests partagés | ✅ 386 | Zod contracts (importJobResponseSchema, importJobIdParamSchema) |
| Tests web | ✅ 576 | React + TanStack |
| Tests API (unit) | ✅ 764 | Jest + Prisma (ZipArchiveReader, importJob ports/use-cases) |
| Tests API (intégration) | ✅ 362 | Testcontainers + TMDB mocké (import-http.e2e-spec.ts : 15 tests) |
| Typecheck (monorepo) | ✅ Propre | `pnpm -w typecheck` |
| Lint (monorepo) | ✅ Propre | ESLint + Prettier |
| Commits (feat/front-m2) | ~25 | Tous atomiques, vert |
| Tech debt | Minimal | NestJS 11, Prisma up-to-date |
| Sécurité | Pre-commit gitleaks | 0 secret exposé |

---

## 📝 Dettes techniques mineurs (T-b2 — volontairement différées)

Identifiées en review sécurité/code, non bloquantes, impactées lors de T-c+ :

- **Plafond CSV massif** : `createMany()` sans pagination préventive avant inflation mémoire (seuil décidé en T-c)
- **Sanitization fileName** : longueur/charset du champ `importJob.fileName` (actuellement string brut)
- **Tokens DI Symbol inutilisés** : `IMPORT_ARCHIVE_READER`, `IMPORT_JOB_REPOSITORY` redondants avec inférence type NestJS (cleanup optionnel)
- **Throttler helper factorisation** : `skipAllExcept()` pour réduire duplication buckets `import-mutation` (amélioration cosmétique)

---

## Références

- **CLAUDE.md** : mémoire projet (stack, conventions, priorités)
- **docs/import-schema.md** : schéma export GDPR TV Time
- **docs/adr/** : Architecture Decision Records
- **InitialPrompt.md** : contexte historique

---

**Dernière mise à jour** : 9 juillet 2026 (T-b2 ✅ merge) | Prochaine tranche : T-c (Résolution séries + épisodes vus)
