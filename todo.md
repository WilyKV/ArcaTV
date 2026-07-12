# TODO — Suivi d'avancement Bingelog

> **Source de vérité** : ce fichier synthétise l'état du projet. À tenir à jour après chaque jalon.
> Branche actuelle : `main` | État : Juillet 2026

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

- [x] Shared : 396 tests ✅ (+ schéma liste import)
- [x] Web : ~727 tests ✅ (était 576 ; +T-g UI import)
- [x] API : ~1109 unit + ~438 intégration ✅ (inchangé depuis T-f ; T-e : +76 unit, +38 intégration ; T-f : import-async e2e 3/3)

---

## ✅ TERMINÉE — M1 : Import GDPR TV Time (LE CŒUR)

> **Milestone COMPLÈTE de bout en bout (backend + frontend)** — le cœur fonctionnel du projet est atteint : upload ZIP → résolution séries / épisodes / films / favoris / notes / listes → progression async (202 + polling) → reprise au boot → UI de suivi et rapport. Toutes les tranches T-a → T-g livrées et review GO.

**Priorité absolue tenue** : fiabilité de l'import (zéro perte de données, résolution exhaustive)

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

- [x] **T-c : Résolution séries + épisodes vus** ✅ **COMPLET** (cœur)
  - [x] T-c1 : Migration Prisma — enum `ImportRecordStatus {PENDING,RESOLVED,UNRESOLVED,IGNORED}` + index `(importJobId,status)`, extensions repository
  - [x] T-c2 : `ResolveSeriesUseCase` — ACL catalog, map showTvdbId → showId, mémoïsation par run
  - [x] T-c3 : `mapTvTimeStatusToTrackStatus` + `EpisodeLocatorPort` + `ImportWatchWriterPort` (Prisma markManyWatched, upsertTrackedShow)
  - [x] T-c4 : `ProcessImportJobUseCase` orchestrateur — statuts record, finalize gated, reprise via curseur
  - [x] 📌 Durcissement post-review : flush-avant-marquage, ownership guard IDOR, idempotence re-run, cache résolveur par run (anti-fuite mémoire)
  - [x] Tests intégration Postgres (ResolveSeriesUseCase + ProcessImportJob : ~100 tests)

- [x] **T-d : Films + favoris** ✅ **COMPLET**
  - [x] T-d1 : Parseurs films (`tracking-prod-records.csv` → watched-movie) et favoris (`user_tv_show_data.csv` → favorited-series), mapping statut film (`mapTvTimeMovieToTrackStatus`), `assertNever`
  - [x] T-d2 : `ResolveMovieUseCase` — ACL catalog, résolution par titre+année, mémoïsation par run
  - [x] T-d3 : Writers idempotents — `upsertTrackedMovie` + `upsertFavoriteShow` (catch P2002)
  - [x] T-d4 : Orchestrateur étendu — dispatch multi-fileTag, branches watched-movie/favorited-series, assertNever, wiring DI
  - [x] 📌 Durcissement post-review : borne movie_name, défense-en-profondeur résolveur, cache non-ambigüe, borne parsePositiveIntegerColumn
  - [x] Tests intégration Postgres (~85 tests supplémentaires, total API ~929)

- [x] **T-e : Notes + listes** ✅ **COMPLÈTE** — Notes films + épisodes (UNRESOLVED, choix produit) + Listes (parsing, résolution multi-mediaType, items). Refactor Blue `resolveThenPersist` template method + `markResolved` helper.
  - [x] T-e0 : fichiers complémentaires (followed_tv_show.csv, show_seen_episode_latest.csv, followed_tv_show_source.csv) dispatched en IGNORED → débloque `finalize`
  - [x] T-e1 : `convertTvTimeScore` (pur, échelle 1-10 confirmée sur export réel) + `extractScoreFromVoteKey` (dernier segment uuid-safe)
  - [x] T-e2/T-e3 (notes) : parseurs films (`ratings-live-votes.csv`) + épisodes (`ratings-3-prod-episode_votes.csv`), writers idempotents (catch P2002), kinds `rated-movie`/`rated-episode`, orchestration DI câblée. **Notes épisodes** : sans show-id ni chemin résolution M1 → UNRESOLVED (accepté, documenté)
  - [x] T-e4 (listes) : Parsing (`parseGoMapArray` bracket-aware, extraction TVDB depuis artwork URLs), `ResolveListItemUseCase` (ACL, catalog mediaType-aware), writers idempotents (findOrCreateListByName + upsert), orchestration best-effort. **Items films** : uuid interne non-résolvable (documenté). Ajout `mediaType` à MatchedResult.

- [x] **T-f : Déclenchement async + reprise au boot + progression** ✅ **COMPLET**
  - [x] T-f1/f2/f3 (préconditions fiabilité repo) : `markProcessing` conditionnel (garde concurrence, préserve `startedAt` au resume) ; `refreshCounters` (compteurs dérivés authorités) ; `findByJobAndStatus` pagination keyset ; `findAllRunnable` sweep boot ; `markManyWatched` chunké (WATCH_INSERT_BATCH_SIZE) ; position race-free (FOR UPDATE).
  - [x] T-f4 (boucle use-case) : `execute()` en boucle keyset chunkée (RESOLUTION_CHUNK_SIZE=1000), flush + `refreshCounters` par chunk, isolation d'erreur par-record (PII-safe resolutionNote = classe).
  - [x] T-f5 (scheduler + câblage) : `ImportJobScheduler` (interface), fire-and-forget après 202, mutex Set mémoire (mono-instance), `OnApplicationBootstrap` reprend PENDING/PROCESSING ; sur erreur inattendue job reste PROCESSING (repris au boot). ADR-0011 rédigée.
  - [x] T-f6 (e2e) : `import-async.e2e-spec` (upload→traitement→polling ; reprise au boot via 2e app ; isolation 404). Bug intégration découvert & corrigé : `upsertByTmdbId` tamponnait metadataSyncedAt (court-circuitait getOrSyncShow) → fix : `markMetadataSynced=false` identité-seule.
  - 📌 **Progression polling + rapport détaillé non-résolus** : progression live via `refreshCounters` ✅ ; endpoint/vue rapport détaillé (lister séries non trouvées, épisodes UNRESOLVED par record) optionnel—peut être couvert par ImportRecord UNRESOLVED + resolutionNote consultables (préciser UI T-g si needed).

- [x] **T-g : UI upload + suivi** ✅ **COMPLÈTE** (tranche frontend intégrale, review GO — clôt M1)
  - [x] Écran upload ZIP (multipart form) — `ImportUploadForm`, validation client `.zip` + taille (miroir `MAX_IMPORT_FILE_SIZE_BYTES`), upload bloqué si job actif
  - [x] Progression en temps réel (polling `/import/:id`) — `useImportJob` (`refetchInterval` piloté par le statut : poll tant qu'actif, stop sur terminal/erreur), `ImportProgress`, `ProgressBar` (a11y `role=progressbar`, mode indéterminé si total inconnu)
  - [x] Affichage rapport erreurs (ImportRecord UNRESOLVED) — `ImportReport` (message par statut terminal, bloc summary conditionnel), `StatusBadge` (5 statuts)
  - [x] Tests frontend (~727 tests, était 576)
  - [x] Socle : schéma liste shared (`importJobListResponseSchema`) + patch client multipart (`buildInit` gère FormData sans casser le chemin JSON/auth/retry-401) ; endpoints (`uploadImport`, `getImportJob`, `listImportJobs`) + constantes (`isImportTerminal`, `ZIP_EXTENSION_PATTERN`)
  - [x] Hooks TanStack Query : `useImportJobs`, `useUploadImport` (amorce le cache + invalide la liste)
  - [x] Page `ImportPage` : upload → suivi live → rapport ; historique (tri client createdAt desc) ; `ErrorBanner` ; historique rafraîchi quand le job devient terminal
  - [x] Câblage : route `/import` (protégée), lien nav, i18n fr/en symétrique
  - [x] 📌 Polish post-review : historique live, i18n du bloc summary, nom accessible de la barre, texte progression sans « / 0 »

---

## ✨ Améliorations post-M1 livrées (feat/library-import-followups)

> Trois follow-up optimisations après M1, prêtes à merger dans `main`.

### A — Pagination bibliothèque ✅
- Ajout composant générique `Pagination` (prev/next + indicateur, a11y)
- État page (currentPage) dans LibraryPage, reset au changement filtre
- `keepPreviousData` TanStack Query pour UX fluide
- i18n `common.pagination` fr/en
- **Résout** : affichage limité à ~15/20 titres de 185 sans navigation

### B — Voir / extraire / retenter les imports échoués ✅
**Backend** :
- `GET /import/:id/records?status=UNRESOLVED` — liste paginée keyset (id, rowNumber, resolutionNote, fileTag), scopée userId, 404 uniforme
- `POST /import/:id/retry` — reset UNRESOLVED→PENDING + ré-enqueue ; 409 si PROCESSING ; 202 idempotent si 0 non-résolu
- Migration : colonne `resolutionNote` sur ImportRecordRow
- Contrats shared `importRecord*` mis à jour

**Frontend** :
- Hooks `useImportRecords` / `useRetryImport`
- Composant `UnresolvedRecordsList` (table accessible + CSV export client-side)
- Intégré à `ImportReport` quand `COMPLETED_WITH_ERRORS`
- i18n fr/en

**Résout** : dette « détail des non-résolus » ; utilisateurs peuvent maintenant voir exactement quels items ont échoué et réessayer

### C — Statut « Terminé » dérivé ✅
- Policy domaine pure `deriveEffectiveStatus` — série WATCHING 100% vue → « Terminé »
- `effectiveStatus` exposé par bibliothèque (contrat shared, list-library use-case, controller)
- Repasse automatiquement « En cours » si resync catalog ajoute épisodes — **sans muter le statut persisté**
- Badge LibraryCard lit `effectiveStatus` ; aucune migration
- Prouvé par test d'intégration

### Post-M1 bug corrigé en amont
- **Création ImportJob atomique** : transactions Prisma — plus de job orphelin bloquant re-upload par checksum

---
---

## 🔧 Correctif fiabilité import — matching de titre exact-wins (feat/library-v2)

> **Investigation sur 557 UNRESOLVED** — diagnostic complet + correctif délivré. Prêt au retry d'import post-déploiement.

### Diagnostic (données réelles, 557 records UNRESOLVED)

- **Répartition par type** : ~345 films (62%) + ~208 séries/épisodes (37%)
  - Infirme l'hypothèse initiale « tous des films »
- **Ventilation des causes** :
  | Cause | Compte | % |
  |-------|--------|-----|
  | Film : titre ambigu (N≥2 candidats au titre exact) | 308 | 55% |
  | Série : TVDB id sans match TMDB (chemin find-by-external-id bloqué) | 151 | 27% |
  | Épisode absent du catalogue (S0E0 / spéciales) | 57 | 10% |
  | Film : titre sans match TMDB | 37 | 7% |
  | Divers (incohérences parseur) | 4 | 1% |

- **Cas représentatifs films « ambigus »** : A Minecraft Movie (2025), Ant-Man (2015), A Quiet Place Part II (2021), Hunger (2009), etc.
  - **Observation clé** : 307/308 films avaient **pourtant une année** + titres évidents → pas un vrai problème de titre
  - **Root cause** : algorithme matching trop conservateur

### Root cause — Sémantique matching imprécise

Fichier concerné : `apps/api/src/catalog/domain/title-matching-policy.ts`

**Logique antérieure** : `decide()` n'auto-matchait que s'il existait EXACTEMENT UN candidat au score ≥ `matchScoreThreshold` (0.9).

Avec formule `score = titleScore × yearFactor` et tolérance ±1 an :

1. **Cas A (ambigüité factice)** : même titre à ±1 an créait 2 « gagnants »
   - Ex. « Ant-Man » 2015 : score 0.95 × 0.90 = 0.855 (≥0.9 ✗) ET « Ant-Man » 2014 : score 0.95 × 0.90 = 0.855 → ambiguous ✗
2. **Cas B (hit rejeté)** : titre exact mais année manquante/décalée ≥2 ans
   - Ex. export a année vide : score 0.95 × 0.65 = 0.617 (< 0.9) → ambiguous ✗

**Verdict** : l'année n'était qu'un filtre « bruiteur » ; elle ne devrait départager que parmi titres exacts multiples.

### Correctif — TDD pure, policy domaine

**Nouvelle sémantique** : le titre exact prime ; l'année ne départage qu'entre plusieurs candidats au titre exact

- **1 seul candidat au titre exact** → matched (quelle que soit l'année, même nulle ou décalée)
- **Plusieurs candidats au titre exact** → le plus proche en année si strictement unique (et franchissant `matchScoreThreshold`), sinon ambiguous
- **Aucun candidat au titre exact** → conservateur inchangé (jamais matcher sur substring/partiel)
- **Titre générique court sans année** → conservé (pas de régression)
- **Invariants de sécurité** :
  - Jamais matcher un titre non-exact
  - Jamais élire parmi titres exacts indépartageables
  - Jamais baisser le seuil global

**Implémentation** :
- Refactoring `decide()` : groupe candidats par similarité titre, applique logique dépendance-année
- Tests : nouveau describe `exact-title resolution` (cas A/B/C + garde-fous)
- 3 tests préexistants réconciliés (aucune régression)
- 📊 **Résultats** :
  - title-matching : 33/33 ✅
  - resolve-media-by-title : 8/8 ✅
  - resolve-movie : 25/25 ✅
  - Suite API : 1195/1195 ✅
  - typecheck + lint : OK ✅

**Impact estimé** : récupère **~300 films** au prochain retry d'import (`POST /import/:id/retry`)

### Reste à traiter (hors périmètre ce correctif, backlog)

- **151 séries « TVDB id sans match TMDB »** : chemin `find-by-external-id` bloqué ; les records v2 ont souvent `series_name` vide → pas de fallback par nom possible. Gap partiellement légitime ; à investiguer séparément en tranche dédiée.
- **57 épisodes « S0E0 / spéciales »** : edge case acceptable (catalogue TMDB souvent élagué sur contenu spécial)
- **37 films « no title match »** : à re-vérifier après le correctif (une partie basculera peut-être en résolu)
- **Action** : relancer l'import via `POST /import/:id/retry` pour reconvertir les UNRESOLVED une fois le correctif déployé


## ✅ TERMINÉE — Library overhaul v2 (feat/library-v2)

> **Milestone COMPLÈTE de bout en bout** — enrichissement bibliothèque avec recherche, filtres, tri, et affichage note utilisateur (rating 1–10). Trois tranches TDD livrées ; **L1 statut dérivé 3 buckets ✅ VERT, L2 contrat étendu ✅ VERT, L3 câblage SQL ✅ VERT, tests de bout en bout ✅, review GO**.

### L1 — Statut dérivé « 3 buckets progress-driven » ✅ COMPLET

- [x] Policy domaine pure `deriveEffectiveStatus` — pour un show à total connu et statut ∈ {PLANNED, WATCHING, COMPLETED}, recalcul automatique du statut effectif depuis la progression :
  - watched === 0 → PLANNED
  - watched >= total → COMPLETED
  - sinon → WATCHING
- [x] PAUSED / DROPPED / films / totalEpisodes === 0 (total inconnu) : toujours passthrough
- [x] 43/43 tests unit API ✅ (GREEN)
- [x] Révision fichier : `apps/api/src/tracking/domain/derive-effective-status.policy.ts`

### L2 — Extension contrat partagé bibliothèque ✅ COMPLET

**État** : Schémas Zod implémentés et vert (472/472 tests shared)

- [x] Fichiers : `packages/shared/src/contracts/tracking.contract.ts` + `packages/shared/tests/tracking.contract.spec.ts`
- [x] Nouveaux schémas Zod :
  - `librarySortSchema` : 'title' | 'rating' | 'progress' | 'updatedAt' | 'addedAt'
  - `librarySortOrderSchema` : 'asc' | 'desc'
- [x] Extension `libraryQuerySchema` :
  - Nouveaux champs : `search` (trim, 1–100 chars), `mediaType`, `ratingMin` (int coercé 1–10), `sort`, `order`
  - `status` réinterprété comme statut EFFECTIF (dérivé, pas persisté)
- [x] Extension `libraryItemSchema` :
  - Nouveau champ requis-nullable : `rating: number | null` (1..10 ou null)
- [x] Schémas `.strict()` + validations complètes ✅

### L3 — Câblage use-case / repository + parité SQL ✅ COMPLET

**État** : Implémentation livrée, tests verts de bout en bout

- [x] Fichiers : `apps/api/src/tracking/application/use-cases/list-library.use-case.ts` + `apps/api/src/tracking/infrastructure/prisma-tracking.repository.ts`
- [x] Implémentation :
  - Champ `rating` dérivé par LEFT JOIN sur `Rating` (source unique vérité, aucune colonne dénormalisée, pas de migration Prisma)
  - Filtres : `search`, `mediaType`, `ratingMin`, propagés depuis le use-case
  - Tri/ordre : `sort`, `order` avec liste blanche fermée, NULLS LAST, tie-breaker stable
  - Repository `findLibraryPage` : SQL brut paramétré (CTE, 2 requêtes bornées), filtres et tri appliqués en parité exacte avec `deriveEffectiveStatus`
  - Défauts appliqués : sort=updatedAt / order=desc
  - Controller : forward des query params, `rating` en passthrough dans réponse
- [x] Isolation IDOR/BOLA (ADR-0009) préservée — userId via @CurrentUser, JOIN ratings scopé r.user_id = ti.user_id
- [x] Tests : 26/26 unit use-case, +4 tests intégration parité statut effectif (SQL ≡ policy), 1186/1186 unit API, suite intégration ✅
- [x] Review code : verdict GO
- [x] Décision d'archi : rating dérivé par jointure (pas de dénormalisation)


### L4 — UI bibliothèque (frontend) ✅ COMPLET

**État** : Frontend TDD livré, 854/854 tests verts de bout en bout

- [x] Affichage note utilisateur sur `LibraryCard` — champ `rating` 1–10 affiché en étoile (★ n), masqué si non noté
- [x] Extension API client et hooks TanStack Query :
  - `buildLibraryQuery` étendu : `search`, `mediaType`, `ratingMin`, `sort`, `order` propagés
  - Hook `useLibrary` étendu : `queryKey` sensible à chaque param (invalidation granulaire)
- [x] Contrôles interactifs sur `LibraryPage` :
  - Barre de recherche debouncée (hook `useDebouncedValue` extrait dans `apps/web/src/lib/hooks/use-debounced-value.ts`, réutilisé par `SearchPage`)
  - Filtre type de média : all / show / movie
  - Filtre note minimale : ratingMin (select 1–10 ou vide)
  - Sélecteurs tri : title / rating / progress / updatedAt / addedAt + ordre asc / desc
  - Chaque changement reset page à 1
  - `sort`/`order` omis du query tant que non choisis (défauts backend préservés)
- [x] i18n fr/en symétrique :
  - Clés `library.mediaType*` (all/show/movie)
  - Clés `library.rating*` (label, min)
  - Clés `library.sort.*` (title/rating/progress/updatedAt/addedAt)
  - Clés `library.order.*` (asc/desc)
  - Clé `library.searchLabel`
- [x] Tests frontend : 854/854 suite web complète ✅ (accessibilité rôles/labels, debounce fake timers)
- [x] Typecheck + lint monorepo : OK
- [x] **Tranche « URL-sync des filtres » volontairement différée** — l'état recherche/filtres/tri/page en state local (pas de `validateSearch` sur `libraryRoute`) → vue non partageable/rechargeable via URL (pattern nouveau pour l'app). Tracée en dette technique (voir ci-dessous)
---

## 📋 Backlog — « App ultra complète » (post-M1)

> **M1 (import GDPR) étant clôturée**, prochaines étapes possibles (à prioriser au prochain jalon) :
> 1. **Accueil riche** — reprendre « continuer à regarder », suggestions
> 2. **Calendrier des sorties** — prochains épisodes des séries suivies
> 3. **Statistiques de visionnage** — temps total, distributions par genre
> 4. **UI RGPD** — écrans export / suppression de compte (endpoints backend déjà présents)
> 5. **Durcissements prod** — BullMQ (broker durable) + `retryCount`, cache runtime PWA, E2E Playwright
>
> Solder en parallèle la dette post-M1 consolidée (voir « Dettes techniques mineurs »).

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
| Tests partagés | ✅ ~472 | Zod contracts (importJobResponseSchema, importJobListResponseSchema, importJobIdParamSchema, importRecord*, librarySortSchema, libraryQuerySchema, libraryItemSchema, et al.) |
| Tests web | ✅ ~854 | React + TanStack (T-g UI import + hooks A/B : useImportRecords, useRetryImport, Pagination, UnresolvedRecordsList + Library v2 : search debouncée, filtres type/note, tri/ordre, affichage note) |
| Tests API (unit) | ✅ ~1186 | Jest + Prisma (+ unit A/B : deriveEffectiveStatus, retry logic, pagination query + list-library 26 tests) |
| Tests API (intégration) | ✅ ~485 | Testcontainers + TMDB mocké (import-repositories 54, import-http 23, tracking-http 33, +4 parité statut effectif, +4 escape LIKE) |
| Typecheck (monorepo) | ✅ Propre | `pnpm -w typecheck` (1 warning react-refresh connu/tracé) |
| Lint (monorepo) | ✅ Propre | ESLint + Prettier |
| Build web (dont PWA) | ✅ Propre | Vite + vite-plugin-pwa |
| Commits (feat/library-import-followups) | ~12–15 | Tous atomiques, green |
| Tech debt | Minimal (post-M1 tracée) | NestJS 11, Prisma up-to-date ; durcissements prod (BullMQ, retryCount) déportés post-M1 |
| Sécurité | Pre-commit gitleaks ✅ | 0 secret exposé ; ownership guard IDOR, idempotence, pagination keyset |
| Library v2 (L1+L2+L3) | ✅ VERT | Statut dérivé 3 buckets, contrat étendu search/filtres/tri/note, câblage SQL parité, tests de bout en bout GO |

---

## 📝 Dettes techniques mineurs

Identifiées en review (sécurité/code), non bloquantes :


### Correctif fiabilité import (post-feat/library-v2)

- **Résolution séries par TVDB id : 151 non-résolus** — records v2 ont souvent `series_name` vide, bloquant fallback par nom. Gap partiellement légitime ; envisager mapping alternatif ou find-by-external-id amélioré en tranche dédiée (backlog).

### Library v2 (post-review — non bloquantes, verdict GO)

- **Wildcards LIKE non échappés** ✅ RÉSOLU : corrigé via micro-cycle TDD : helper `escapeLike` + ESCAPE, 4 tests d'intégration — le filtre `search` de la bibliothèque échappe correctement `\` puis `%` puis `_` sur la clause `ILIKE` avec `ESCAPE '\'`, résultats attendus retrouvés. Réf. `prisma-tracking.repository.ts`.

- **Garde parité policy↔SQL bidirectionnelle** : la CASE ladder SQL et `progressPercent` SQL dupliquent `deriveEffectiveStatus` / `calculateShowProgress` ; ajouter un commentaire de garde bidirectionnel pointant vers la policy ET le test de parité, et documenter que `progressPercent` SQL n'est qu'une clé de tri (jamais la source d'affichage).

- **(nits)** Pagination OFFSET (ok tant que volume/user borné, pageSize≤100), `SELECT *` depuis la CTE base (colonnes explicites au prochain refactor), throttle dédié optionnel sur GET /library (ILIKE scan).

### T-b2 (volontairement différées)

- **Plafond CSV massif** : `createMany()` sans pagination préventive avant inflation mémoire (seuil décidé en T-c)
- **Sanitization fileName** : longueur/charset du champ `importJob.fileName` (actuellement string brut)
- **Tokens DI Symbol inutilisés** : `IMPORT_ARCHIVE_READER`, `IMPORT_JOB_REPOSITORY` redondants avec inférence type NestJS (cleanup optionnel)
- **Throttler helper factorisation** : `skipAllExcept()` pour réduire duplication buckets `import-mutation` (amélioration cosmétique)

### T-c (post-review — à adresser avant async/HTTP en T-d+)

- **Compteurs PassState non-cumulatifs** : `processedRecords`/`unresolvedRecords` reset à chaque passe (n'accumulent pas sur multi-passes) → correction logique quand reprise/retry câblée
- **Absence garde concurrence** : aucun verrou/état conditionnel ne prévient deux `ProcessImportJobUseCase` parallèles du même job → risque d'écrasement/duplication si déclenchement async
- **Chunking paramètres Postgres** : `markManyWatched` et `findByJobAndStatus` non-paginés sur 200k max → limite paramètres Postgres (max ~50k par requête), test charge >30k watches requis
- **Pas de garde dispatch extension** : switch `kind` dans orchestrateur sans `assertNever` → silencieux si T-d+ oublie branche (cosmétique mais lisibilité)

### T-e (post-review — dettes techniques identifiées, non bloquantes)

- **Précondition async du pipeline** : `markProcessing` non-conditionnel (toujours UPDATE) et `nextPositionFor`+create non-atomiques → risque race si `execute()` appelé deux fois. À corriger avant câblage async HTTP (T-f/trigger). Ajouter `where status=PENDING` + vérifier 1 ligne affectée + rendre position atomique.
- **Notes épisodes UNRESOLVED** : sans show-id dans l'export ni chemin de résolution M1 → resteront non-résolus. Choix produit assumé et documenté (vérification T-e, pas de régresssion post-review).
- **Listes potentiellement vides** : items films pointent uuid interne non-résolvable en M1 (aucun TVDB-movie resolver) → best-effort, items "orphelins" mais liste créée. Documenté, accepté.
- **Agrégation items listes** : ventilation par liste du message d'agrégation peut être affinée en T-f (granularité actuelle : total items + total listes créées).

### T-g (post-review frontend — dettes non bloquantes)

- **Messages d'erreur dédiés 413/429** : l'upload affiche un message générique ; distinguer fichier trop lourd (413) et rate-limit (429) pour guider l'utilisateur
- **Pluralisation i18n** : compteurs (records, non-résolus, listes) sans forme plurielle dédiée fr/en → utiliser le plural i18next
- **Lignes d'historique cliquables** : `ImportPage` liste les jobs mais chaque ligne n'est pas cliquable pour rouvrir le détail/rapport d'un job passé
- **Peupler `summary` dans `mapToResponse`** : bloc summary ImportReport actuellement conditionnel côté UI, souvent vide — à enrichir avec contage par statut depuis backend (amélioration post-A livraison)


### Library v2 (post-review — non bloquantes, feedback frontend)

- **URL-sync des filtres bibliothèque différé** : l'état recherche/filtres/tri/page est en state local (pas de `validateSearch` sur `libraryRoute`) → vue non partageable/rechargeable via URL. Pattern nouveau pour l'app (aucun précédent sauf le param `redirect` du login). À traiter en tranche dédiée. Réf. `apps/web/src/router.tsx`, `LibraryPage.tsx`.
### Dette post-M1 consolidée (déjà tracée — rappel)

- **Backend durcissement prod** : BullMQ multi-instance (remplacer scheduler mono-instance / mutex Set) + `retryCount` anti boot-loop (cf. ADR-0011 ci-dessous, Backlog « Durcissements production »)
- **Frontend** : 413/429 dédiés, pluralisation i18n, historique cliquable, peupler `summary` détail non-résolus (cf. T-g ci-dessus ; endpoint backend via A livraison B)
- **Config** : aligner `.env.example` (API 3080, Postgres 5533) + `envFilePath` hiérarchique (cf. « Config dev locale » ci-dessous)

### T-d (post-review — à valider / à refactorer)

- **Détection agrégat film non confirmée** : hypothèse que `movie_name` vide = ligne d'agrégat (`tracking-prod-records.csv`) → nécessite validation sur export réel (cas d'usage rare)
- **Favoris films hors périmètre** : aucune source dans l'export GDPR → documenté dans parseur, pas de chemin mort
- **Pattern resolve→write dupliqué** : logique itérative présente dans `processFollowedSeries`, `processWatchedMovie`, `processFavoritedSeries` → à extraire après T-e (extraction paramètrique de l'orchestrateur)
- **Isolation d'erreur par-record absente** : un record malformé bloque toute la passe → à renforcer lors du câblage async (wrapper try-catch par record + accumulateur erreurs)
- **Champ `movieTmdbId` non consommé** : retourné par `ResolveMovieUseCase` mais inutilisé dans `WriterPort.upsertTrackedMovie` → conserver pour symétrie ou nettoyer

---

## ⚙️ Config dev locale (problèmes détectés)

Problèmes en debugging environnement local → à corriger pour robustesse :

- **ConfigModule.forRoot() sans envFilePath** (`apps/api/src/app.module.ts`) : `.env` racine chargé QUE via `make` (source .env), pas via `pnpm dev`/`nest start` direct → API bind 3000 au lieu de 3080. **Remédier** : ajouter `envFilePath: ['.env', '../../.env']` pour charge hiérarchique.
- **`.env.example` incohérent** : `API_PORT_INTERNAL=3000` (doc/VITE ciblent 3080 mode hôte), `POSTGRES_PORT=5532` (stack tourne sur 5533). **À aligner** : 3080 et 5533.
- ✅ **Port web migré 5180→5181** — collision locale résolue. Fichiers alignés : `.env.example`, `CLAUDE.md`, `README.md`, `env.schema.ts`, `main.ts`, `package.json`, `vite.config.ts`, `docker-compose.yml`. *(Liaison à l'env pour Vite reste une amélioration future)*

---

## 🚨 Dettes assumées (ADR-0011 : Scheduler mono-instance)

Tracées pour post-M1 (avant production) :

- **Mono-instance requis** : mutex Set mémoire insuffisant pour cluster → remplacer par BullMQ ou redis LOCK après M1
- **Risque boot-loop** : job exception inattendue → reste PROCESSING, repris infiniment au boot → borner via `retryCount` (capacité prévue, non implémentée)
- **Perte dédup oldest-watchedAt inter-chunk** : chunking keyset peut laisser doublons en watchedAt si passe rejetée → cosmétique (deduplicated par UNIQUE constraint Prisma)
- **Isolation erreur par-record** : exception parsing/resolution non-isolée → tout le chunk rejoint ; isolation implémentée en T-f4 (try-catch par record, resolutionNote accumulée)

Voir `docs/adr/0011-import-scheduler-fire-forget.md` pour détails.

---

## 🔒 Accès restreint (bêta fermée)

**Commit e890faa** — Inscription ET connexion restreintes par allowlist d'emails via env `AUTH_ALLOWED_EMAILS` (CSV ; vide = ouvert).

- **Policy domaine** : `EmailAllowlistPolicy` pur (zéro logique métier)
- **Inscription refusée** → 403 `EMAIL_NOT_ALLOWED`
- **Connexion non-autorisée** → réponse `InvalidCredentials` (anti-énumération, aucune fuite de l'allowlist)
- **Déploiement** : `AUTH_ALLOWED_EMAILS=kevin.nicol@hotmail.fr` verrouille l'accès à ce seul compte
- **Tests** : API 1276 verts, typecheck + lint ✅

---

## 🚀 Déploiement Coolify (production)

**Commit 41e2408** — Stack production Docker-composée, prête pour Coolify.

### Infrastructure
- **docker-compose.prod.yml** : Postgres + API + web (NODE_ENV=production, secrets via env Coolify, volume postgres persistant, healthchecks)
- Dev `docker-compose.yml` inchangé
- Migrations Prisma appliquées au boot de l'API (`migrate deploy` via entrypoint)

### Configuration
- **.env.production.example** : template placeholders, **zéro secret**
- **docs/deploy-coolify.md** : guide pas-à-pas

### Points d'attention
- **VITE_API_BASE_URL** : BUILD ARG (figé dans bundle web) → doit valoir l'URL publique de l'API *avant* le build
- **Secrets requis** : `JWT_ACCESS_SECRET` (≥32), `POSTGRES_PASSWORD` → générer dans Coolify
- **AUTH_ALLOWED_EMAILS** : définir selon politique d'accès (vide = ouvert)
- **Tests** : setup production ✅

---

## Références

- **CLAUDE.md** : mémoire projet (stack, conventions, priorités)
- **docs/import-schema.md** : schéma export GDPR TV Time
- **docs/adr/** : Architecture Decision Records (ADR-0001 à 0011)
- **InitialPrompt.md** : contexte historique

---

**Dernière mise à jour** : juillet 2026 — E3 toggle grille/liste & E1 accueil Séance (héro + carrousels) livrés | Branche : main

## 📋 Backlog inspiré des screenshots TV Time

**État UX** : 4 épics livrés / **E4 seul épic restant** — calendrier en attente (RED partiel abandonné/reverté sur main ; faisable : `Episode.airDate` stocké, ~25 épisodes futurs en base).

- [x] **E1 Accueil « Séance »** ✅ LIVRÉ — `MediaCarousel` réutilisable (heading + lien « voir plus ») + `HomePage` (`/home`) : héro du 1er show WATCHING, carrousels Séries/Favoris/Films, états charge/erreur/vide, navigation. i18n fr/en. Tests web 972 ✅.
- [x] **E3 Toggle grille/liste bibliothèque** ✅ LIVRÉ — composant `LibraryList`/`LibraryListItem` (vue lignes : poster + titre + statut + progression + note), toggle accessible (`role=group`, `aria-pressed`) sur `LibraryPage`, état local, pagination/filtres non resettés. i18n fr/en (`library.viewGrid/viewList/viewToggleLabel`). Tests web ✅.
- [ ] **E4** calendrier « À venir » (prochains épisodes, compte à rebours, plateforme) — **SEUL ÉPIC NON FAIT**
- [x] **E5** « Où regarder » (watch providers TMDB) ✅ LIVRÉ — Backend : endpoints `GET /catalog/{shows,movies}/:tmdbId/watch-providers?region=FR` (défaut FR), fournisseurs flatrate/rent/buy (nom, logo), triés par display_priority, région absente → listes vides. Schémas `watchProviderSchema`/`watchProvidersResponseSchema`/`watchProvidersQuerySchema`. Client TMDB `getWatchProviders` (mapping région, 404→not_found, down→503). Tests contrat/client/use-case/e2e ✅. Frontend : client + hook `useWatchProviders` + composant `WhereToWatch` (streaming/location/achat avec logos, état « indisponible ») intégré sur `ShowFichePage` et `MovieFichePage`. i18n fr/en (`media.whereToWatch.*`). Tests web 1014 ✅.
- [x] **E6 — Statistiques** ✅ LIVRÉ — Backend : endpoint `GET /tracking/stats` (userId-scoped), agrégation CTE (pas de N+1) → `watchedEpisodeCount`, `watchedShowCount` (shows distincts avec ≥1 épisode vu), `watchedMovieCount` (COMPLETED), `episodesRuntimeMinutes`, `moviesRuntimeMinutes`, `totalRuntimeMinutes`. Schéma shared `statsResponseSchema`. Use-case + port + méthode repo `readStats`. Tests contrat/use-case/intégration ✅. Frontend : client `getStats` + hook `useStats` + helper pur `formatWatchDuration` (minutes → mois/jours/heures) + page `StatsPage` (`/stats`, carte « temps de visionnage » façon TV Time + compteurs épisodes/séries/films, états charge/erreur, a11y `role=group`). i18n fr/en. Tests web 1045 ✅. Limite connue : genres non persistés (TMDB genres non stockés).
- (écarté: Explorer/communauté social — hors ADN tracker perso)

**Dettes associées** :
- **URL-sync filtres + mode d'affichage bibliothèque** : état actuellement local (recherche, filtres, tri, page, grille/liste) → non partageable/rechargeable via URL. Pattern nouveau pour l'app ; à traiter en tranche dédiée.


---
**Dernière mise à jour** : juillet 2026 — accès restreint (allowlist email, bêta fermée) & déploiement Coolify prêt ; E4 calendrier = seul épic restant | Branche : main