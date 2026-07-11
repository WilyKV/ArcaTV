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
| Tests partagés | ✅ ~435 | Zod contracts (importJobResponseSchema, importJobListResponseSchema, importJobIdParamSchema, importRecord* via A livraison B) |
| Tests web | ✅ ~820 | React + TanStack (T-g UI import + hooks A/B : useImportRecords, useRetryImport, Pagination, UnresolvedRecordsList) |
| Tests API (unit) | ✅ ~1165 | Jest + Prisma (+ unit A/B : deriveEffectiveStatus, retry logic, pagination query) |
| Tests API (intégration) | ✅ ~110 | Testcontainers + TMDB mocké (import-repositories 54, import-http 23, tracking-http 33) |
| Typecheck (monorepo) | ✅ Propre | `pnpm -w typecheck` |
| Lint (monorepo) | ✅ Propre | ESLint + Prettier |
| Build web (dont PWA) | ✅ Propre | Vite + vite-plugin-pwa |
| Commits (feat/library-import-followups) | ~12–15 | Tous atomiques, green |
| Tech debt | Minimal (post-M1 tracée) | NestJS 11, Prisma up-to-date ; durcissements prod (BullMQ, retryCount) déportés post-M1 |
| Sécurité | Pre-commit gitleaks ✅ | 0 secret exposé ; ownership guard IDOR, idempotence, pagination keyset |

---

## 📝 Dettes techniques mineurs

Identifiées en review (sécurité/code), non bloquantes :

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
- **Vite port hardcodé** (`apps/web/vite.config.ts`) : `port: 5180` non lié à `WEB_PORT` env → collision fréquente, fallback 5181 ; CORS doit inclure port réel. **Améliorer** : lier à env ou dynamiser détection collision.

---

## 🚨 Dettes assumées (ADR-0011 : Scheduler mono-instance)

Tracées pour post-M1 (avant production) :

- **Mono-instance requis** : mutex Set mémoire insuffisant pour cluster → remplacer par BullMQ ou redis LOCK après M1
- **Risque boot-loop** : job exception inattendue → reste PROCESSING, repris infiniment au boot → borner via `retryCount` (capacité prévue, non implémentée)
- **Perte dédup oldest-watchedAt inter-chunk** : chunking keyset peut laisser doublons en watchedAt si passe rejetée → cosmétique (deduplicated par UNIQUE constraint Prisma)
- **Isolation erreur par-record** : exception parsing/resolution non-isolée → tout le chunk rejoint ; isolation implémentée en T-f4 (try-catch par record, resolutionNote accumulée)

Voir `docs/adr/0011-import-scheduler-fire-forget.md` pour détails.

---

## Références

- **CLAUDE.md** : mémoire projet (stack, conventions, priorités)
- **docs/import-schema.md** : schéma export GDPR TV Time
- **docs/adr/** : Architecture Decision Records (ADR-0001 à 0011)
- **InitialPrompt.md** : contexte historique

---

**Dernière mise à jour** : 11 juillet 2026 | **État** : M1 COMPLÈTE + **Améliorations post-M1 ✅ livrées** (pagination, voir/réessayer imports échoués, statut dérivé) | **Prochaines étapes** : [brainstorming produit] accueil « Continuer à regarder » (nom « Séance »), PWA offline, calendrier+push, stats « Wrapped », UI RGPD ; + production-hardening BullMQ+retryCount
