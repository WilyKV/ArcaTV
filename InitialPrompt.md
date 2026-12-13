# Prompt de construction — Application de suivi de séries & films (type « TV Time »), PWA, import GDPR

> **Comment utiliser ce document.** Colle-le tel quel comme brief initial à un agent de codage (Claude Code, etc.).
> Il est volontairement opinionné pour produire du code propre et cohérent, tout en laissant des points de décision explicites (repérés par `⟨DÉCISION⟩`).
> **N'écris pas de code avant d'avoir exécuté la Phase 0** (inspection de l'export réel + plan d'architecture validé).

---

## 0. Rôle & méthode attendue de l'agent

Tu es un ingénieur logiciel senior full-stack. Tu produis du code **propre, maintenable, sécurisé, testé et documenté**. Tu suis une démarche :

1. **Phase 0 — Cadrage (aucun code applicatif).** Tu inspectes les fichiers d'export fournis, tu proposes l'architecture, le modèle de données et la découpe en tickets, et tu **me poses les questions ouvertes** (voir §17) avant d'implémenter. Tu attends ma validation.
2. **Implémentation incrémentale** par milestones (§16), chaque incrément livrable, testé et fonctionnel.
3. À chaque étape : tu expliques tes choix, tu signales les compromis, et **tu me dis si une de mes demandes est une mauvaise idée** en proposant une meilleure option.

Ne produis jamais un gros dump monolithique. Petits commits atomiques, chacun accompagné de ses tests.

---

## 1. Contexte & objectif

L'application **TV Time** ferme le 15/07/2026 et supprime les données utilisateurs. Je dispose de mon **export GDPR officiel** (voir §5). Objectif : une application **web-first, PWA installable**, qui **importe cet export** et reproduit **les fonctionnalités clés** de TV Time (suivi de séries/films, progression par épisode, watchlist, calendrier des sorties, notes, statistiques, listes/favoris), avec une identité **originale** (pas de reprise de la marque/assets de TV Time), destinée à terme à une publication **sur les stores** (Google Play / App Store) via un empaquetage du PWA.

Priorités, dans l'ordre : **fiabilité de l'import** > sécurité > qualité/maintenabilité > parité fonctionnelle > esthétique.

---

## 2. Décision d'architecture : from scratch (pas de fork)

Construis **à partir de zéro**. Raison : aucun clone open-source de TV Time n'existe en web/PWA (les voisins — SeriesGuide, Showly — sont natifs Android/Kotlin ; Ryot est en Rust). Web-ifier un projet natif coûterait plus cher et serait moins maintenable qu'une base neuve bien structurée. Tu peux **t'inspirer** des patterns UX de ces apps, sans copier leur code ni leurs assets.

---

## 3. Contraintes légales & propriété intellectuelle (bloquantes)

- **Nom & marque :** l'app s'appelle `⟨DÉCISION: choisir un nom original, PAS "TV Time"⟩`. Aucune mention de « TV Time » dans l'UI, les stores ou les assets, sauf phrase factuelle « importez votre historique depuis un fichier d'export ».
- **Assets :** aucune image, icône, police ou contenu propriétaire de TV Time. Identité visuelle et iconographie **originales** (ou sous licence libre explicitement citée).
- **Métadonnées séries/films/épisodes & affiches :** via **TMDB API** (respect des conditions d'attribution TMDB) et, en option, **TheTVDB**. Pas de scraping de sites tiers.
- **RGPD by design** (l'app elle-même doit être conforme, cf. §10) : consentement, export utilisateur, suppression de compte, minimisation.
- **Licence du projet :** `⟨DÉCISION: privée / ou open-source (ex. AGPL-3.0)⟩`.

---

## 4. Périmètre fonctionnel

Découpe en versions. **Ne pas** tout mettre en v1.

### v1 — MVP (parité de suivi)

- Import de l'export GDPR (cœur, cf. §5) avec écran de progression et rapport de correspondance.
- Bibliothèque : séries suivies, animes, films ; statuts (en cours / terminé / abandonné / à voir).
- Progression par épisode : marquer vu/non-vu, « prochain épisode à regarder », rattrapage saison entière.
- Watchlist / à voir.
- Fiche série/film : saisons, épisodes, synopsis, affiche, casting (via TMDB).
- Notes personnelles (rating) sur épisodes/films.
- Recherche (TMDB) + ajout manuel d'un titre.
- Calendrier / « à venir » des épisodes des séries suivies.
- Statistiques personnelles (temps de visionnage, genres, réseaux, activité).
- Listes personnalisées & favoris.
- Compte utilisateur, auth, export/suppression de ses données (RGPD).
- PWA installable + mode hors-ligne (lecture de la bibliothèque déjà chargée).

### v2 — Confort

- Notifications (nouveaux épisodes) via push web / notifications natives une fois empaqueté.
- Multi-appareils / synchronisation, thèmes clair-sombre, i18n FR/EN.
- Import/export dans des formats portables (Trakt, Simkl, CSV) pour ne jamais réenfermer l'utilisateur.
- Scrobbling/rattachement optionnel à un hub (Trakt) — `⟨DÉCISION⟩`.

### v3 — Social (optionnel, à évaluer)

- Commentaires par épisode, activité d'amis, discussions.
- **Avertissement à intégrer dans la conception :** les fonctions sociales (contenu généré, GIFs, votes) impliquent modération, stockage, coûts et exposition légale — c'est précisément ce qui a rendu TV Time « non soutenable ». À traiter comme un module isolé et différé, pas comme une dépendance du cœur.

---

## 5. Spécification de l'import GDPR (module critique)

L'export est un dossier/zip (potentiellement protégé par mot de passe). Le format récent consolide les données dans **`tracking-prod-records-v2.csv`** ; d'anciens exports contiennent plusieurs CSV (séries, films, épisodes vus, follows, notes…).

**Exigences :**

1. **Phase 0 découverte :** décompresser, **énumérer tous les fichiers**, profiler les colonnes de chaque CSV, et produire un document `docs/import-schema.md` décrivant le schéma réel constaté. **Ne pas coder l'import contre un schéma supposé** : le construire contre les fichiers réels fournis.
2. **Couche de mapping** documentée et testée : fichiers/colonnes source → modèle interne. Gère à la fois le format `v2` consolidé **et** les exports multi-fichiers hérités.
3. **Résolution des métadonnées** : faire correspondre chaque entrée (IDs TVDB/IMDB, ou titre + saison + épisode) aux identifiants TMDB internes. En cas d'échec de correspondance : **signaler, ne jamais supprimer silencieusement** ; consigner les entrées non résolues dans un rapport téléchargeable et permettre une correction/résolution manuelle ultérieure.
4. **Idempotence** : réimporter le même fichier ne duplique rien ; un import interrompu peut reprendre.
5. **Robustesse** : parsing en streaming (fichiers volumineux), validation stricte, encodage UTF-8, dates normalisées en ISO-8601 UTC, gestion des lignes malformées sans planter.
6. **UX** : upload glisser-déposer, barre de progression réelle, résumé final (X séries, Y épisodes, Z non résolus), le tout **côté serveur** (ne jamais faire confiance au client pour l'intégrité).
7. **Tests** : jeux de données d'exemple (anonymisés) couvrant format v2, format hérité, entrées non-matchables, caractères spéciaux, gros volume.

---

## 6. Stack technique

**Recommandée (défaut opinionné) :**

- **Frontend / PWA :** React 19 + TypeScript (strict) + Vite + Tailwind CSS ; PWA via `vite-plugin-pwa` (Workbox) ; état serveur via TanStack Query ; routing via TanStack Router ou React Router.
- **Backend / API :** `⟨DÉCISION⟩` — **défaut : NestJS + TypeScript + Prisma + PostgreSQL** (typage partagé bout-en-bout avec le front). **Alternative équivalente que je maîtrise : Symfony 7 + API Platform + Doctrine + PostgreSQL** — si tu pars sur celle-ci, respecte les mêmes exigences de sécurité/tests/structure.
- **Auth :** JWT courte durée + refresh token en rotation, stockés en **cookies httpOnly + Secure + SameSite=Lax/Strict** ; hachage mot de passe **argon2id** ; option OAuth (Google/Apple) pour l'usage store.
- **Métadonnées :** client TMDB (clé en variable d'env), cache serveur.
- **Empaquetage store :** **Capacitor** (un seul code web → PWA + iOS + Android) ; alternative Android-only : TWA via Bubblewrap.
- **Monorepo :** pnpm workspaces (ou Nx) avec packages `web`, `api`, `shared` (types/contrats partagés).

Contrainte : **cohérence** avant tout — n'introduis pas de dépendance sans justification, préfère la bibliothèque standard et des dépendances maintenues et auditées.

---

## 7. Architecture & organisation

- **Séparation en couches** (clean architecture allégée) : domaine ⇄ application (use-cases) ⇄ infrastructure (DB, TMDB, fichiers) ⇄ interface (API/UI). Le domaine ne dépend d'aucun framework.
- **Modules par bounded context** : `import`, `catalog` (métadonnées TMDB), `tracking` (progression), `lists`, `ratings`, `stats`, `account/auth`, `notifications`.
- **Contrats d'API partagés** dans `packages/shared` (types + schémas de validation Zod), consommés par front et back — une seule source de vérité.
- Frontend : composants présentiels purs + hooks de données ; pas de logique métier dans l'UI ; design-system de base (tokens, primitives accessibles).

---

## 8. Modèle de données (à affiner en Phase 0)

Entités cœur : `User`, `Show`, `Season`, `Episode`, `Movie`, `TrackedItem` (lien user↔média + statut), `EpisodeWatch` (user, episode, watched_at), `Rating`, `List`, `ListItem`, `Favorite`, `ImportJob` (traçabilité + rapport). IDs externes (`tmdb_id`, `tvdb_id`, `imdb_id`) stockés pour la réconciliation. Migrations versionnées, contraintes d'intégrité, index sur les clés d'accès fréquentes.

---

## 9. Conception de l'API

- REST versionnée (`/api/v1`) **ou** GraphQL `⟨DÉCISION⟩` ; contrats typés + validation d'entrée systématique (Zod/DTO).
- Pagination, tri, filtrage cohérents ; codes HTTP corrects ; erreurs normalisées (RFC 7807 `problem+json`).
- Idempotency-Key sur les opérations sensibles (import, mutations en lot).
- Documentation **OpenAPI** générée.

---

## 10. Sécurité & conformité (non négociable)

Respecte **OWASP Top 10 / ASVS niveau 2** :

- Validation/assainissement de **toutes** les entrées ; requêtes paramétrées (ORM) ; encodage des sorties.
- Auth robuste (cf. §6), rotation des refresh tokens, verrouillage après échecs, réinitialisation sûre.
- **En-têtes de sécurité** : CSP stricte, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy ; CORS explicitement restreint.
- **Rate limiting** + protection anti-brute-force + anti-CSRF (cookies) ; limites de taille d'upload ; scan du contenu importé.
- **Gestion des secrets** : uniquement via variables d'environnement / coffre ; **jamais** de secret en dur ni committé ; `.env` git-ignoré ; **hook pre-commit de détection de secrets** (gitleaks/trufflehog) + `.gitignore` complet dès le premier commit.
- **RGPD by design** : minimisation, base légale/consentement, **export** et **suppression** des données utilisateur, chiffrement en transit (TLS) et au repos pour les données sensibles, politique de rétention, journal d'accès.
- Dépendances : audit automatisé (npm audit / Dependabot), pas de version vulnérable.
- Logs sans données personnelles ni secrets.

---

## 11. PWA & publication store

- Manifest complet (icônes maskables, thème, orientation), **service worker Workbox** : cache des assets (precache) + stratégie runtime (stale-while-revalidate pour métadonnées, network-first pour données perso), **fonctionnement hors-ligne** en lecture, page offline.
- Installabilité vérifiée (Lighthouse PWA ≥ 90), performance (Core Web Vitals), démarrage rapide.
- **Capacitor** pour générer les binaires iOS/Android à partir du même code, avec plugins natifs (notifications push, partage). Documente la procédure de build store et les prérequis (comptes développeur, signatures).

---

## 12. Qualité & standards de code

- **TypeScript strict** partout ; ESLint + Prettier ; conventions de nommage cohérentes ; commits conventionnels.
- **Tests** : unitaires (domaine/use-cases), intégration (API + DB via testcontainers), e2e (Playwright) sur les parcours clés (import, marquage épisode, auth). **Objectif de couverture : ≥ 80 %** sur le domaine et l'import.
- **Accessibilité** : WCAG 2.1 AA (navigation clavier, contrastes, ARIA, focus visibles) ; tests a11y automatisés.
- **i18n** dès le départ (FR par défaut, EN) — pas de chaîne en dur.
- Documentation : `README` (setup, run, test, deploy), `docs/architecture.md`, `docs/import-schema.md`, ADRs pour les décisions structurantes.

---

## 13. CI/CD & déploiement

- **Docker** (multi-stage, image minimale, non-root) pour front et back ; `docker-compose` pour le dev local (app + PostgreSQL).
- Pipeline CI : lint → typecheck → tests → audit dépendances → scan secrets → build ; blocage du merge si échec.
- Déploiement cible : **Clever Cloud** (souveraineté FR, faible ops) `⟨DÉCISION⟩` ; migrations DB automatisées et réversibles ; variables d'env par environnement (dev/staging/prod).

---

## 14. Observabilité

- Logs structurés (JSON) avec niveaux ; corrélation de requêtes ; **suivi d'erreurs** (Sentry ou équivalent) ; métriques de base (santé, latence, taux d'échec d'import) ; endpoint `/health`.

---

## 15. Definition of Done (par ticket)

Code + tests passants + typecheck + lint OK + audit sécurité OK + doc à jour + revue effectuée + fonctionnalité démontrable localement via `docker-compose up`.

---

## 16. Plan de livraison (milestones)

- **M0 — Cadrage** : Phase 0 (inspection export, `import-schema.md`), squelette monorepo, CI, docker-compose, auth de base, schéma DB initial.
- **M1 — Import GDPR fiable** : parsing v2 + hérité, résolution TMDB, rapport de correspondance, idempotence, tests. _(le cœur ; à livrer en premier et à fiabiliser)_
- **M2 — Bibliothèque & progression** : statuts, prochain épisode, fiche média, notes.
- **M3 — Watchlist, listes, favoris, recherche, calendrier, stats.**
- **M4 — PWA offline + polish a11y/i18n + export portable (Trakt/CSV).**
- **M5 — Empaquetage Capacitor + préparation store.**
- **M6 (optionnel) — Notifications / social isolé.**

---

## 17. Ce que tu dois me livrer AVANT de coder (Phase 0)

Un message contenant :

1. Le schéma réel de mon export (après inspection des fichiers) → `docs/import-schema.md`.
2. La proposition d'architecture + modèle de données + découpe en tickets M0-M1.
3. Tes recommandations sur les `⟨DÉCISION⟩` restés ouverts.
4. **Tes questions** (au moins : périmètre social v1 ? backend Nest vs Symfony ? cible de déploiement ? public visé pour le store ?).

Attends ma validation avant M1.
