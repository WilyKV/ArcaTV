# Déploiement production — Coolify

Guide pas-à-pas pour déployer ArcaTV sur [Coolify](https://coolify.io) en mode
« Docker Compose », à partir du dépôt Git et de `docker-compose.prod.yml`.

Ce fichier ne remplace pas `docker-compose.yml` (stack de dev, ports non-standard,
`NODE_ENV=development`) : `docker-compose.prod.yml` est un fichier **séparé**, dédié
à la production.

## a. Créer l'application dans Coolify

1. Dans Coolify : **New Resource → Docker Compose**.
2. Connecter le dépôt Git du projet (branche à déployer, ex. `main`).
3. Renseigner le chemin du fichier compose : `docker-compose.prod.yml` (à la racine
   du repo — PAS `docker-compose.yml`, qui reste réservé au dev local).
4. Coolify détecte les 2 services applicatifs : `api`, `web`. **Postgres n'est PAS
   dans ce compose** — voir la section « Base de données » ci-dessous.

## a-bis. Base de données

`docker-compose.prod.yml` ne contient **aucun service Postgres embarqué**. La base
est une **resource Coolify séparée** :

1. Dans Coolify : **New Resource → Databases → PostgreSQL** (indépendante de
   l'application `arcatv`).
2. Une fois la resource créée/démarrée, récupérer sa **connection string** (onglet
   Connection/Credentials de la resource).
3. Coller cette connection string dans la variable `DATABASE_URL` de l'application
   `arcatv` (host = le hostname interne de **cette resource Postgres**, pas
   forcément `postgres` — ne l'utiliser que si c'est réellement le nom de la
   resource).
4. Les migrations Prisma s'appliquent automatiquement **au boot du conteneur `api`**
   (`apps/api/docker-entrypoint.sh` lance `prisma migrate deploy` avant `node
   dist/main.js`) — aucune étape manuelle supplémentaire.

## b. Variables d'environnement à définir dans Coolify

Dans l'onglet **Environment Variables** de la ressource Coolify, définir (voir aussi
`.env.production.example` à la racine du repo pour le détail et les commentaires) :

> ⚠️ **Variables OBLIGATOIRES** — sans valeur (absente ou vide), le déploiement est
> cassé :
> - `DATABASE_URL` : connection string de la resource Postgres Coolify séparée
>   (section a-bis).
> - `JWT_ACCESS_SECRET` : secret ≥ 32 caractères.
> - `CORS_ORIGIN` : URL publique du service `web`. **Si absente/vide, l'API refuse
>   de démarrer** (`Invalid environment configuration: CORS_ORIGIN: String must
>   contain at least 1 character(s)`) — c'est un fail-fast **voulu** (voir
>   `apps/api/src/common/config/env.schema.ts`), pas un bug : le compose de prod ne
>   fournit **aucun défaut** pour `CORS_ORIGIN`, elle doit venir de Coolify.
> - `TMDB_API_KEY` : clé API TMDB de production.
> - `AUTH_ALLOWED_EMAILS` : verrouille l'inscription à la liste d'emails fournie.
> - `VITE_API_BASE_URL` : **build arg** du service `web`, figé au build — URL
>   publique de l'API. Tout changement nécessite un **rebuild** du service `web`
>   (un simple restart ne suffit pas), voir point (c).

| Variable | Exemple / note |
|---|---|
| `DATABASE_URL` | `postgresql://<user>:<password>@<db-host>:5432/arcatv?schema=public` (host = hostname interne de la resource Postgres Coolify séparée) |
| `CORS_ORIGIN` | URL publique du service `web`, ex. `https://app.arcatv.example.com` |
| `JWT_ACCESS_SECRET` | secret ≥ 32 caractères, ex. généré via `openssl rand -base64 48` |
| `JWT_ACCESS_TTL` | `15m` |
| `JWT_REFRESH_TTL` | `30d` |
| `TMDB_API_KEY` | clé API TMDB de production |
| `TMDB_API_BASE_URL` | `https://api.themoviedb.org/3` |
| `AUTH_ALLOWED_EMAILS` | **`kevin.nicol@hotmail.fr`** pour verrouiller l'accès à ce seul compte tant que le produit n'est pas public (CSV, vide = inscription ouverte à tous) |
| `VITE_API_BASE_URL` | URL publique du service `api` + `/api/v1`, ex. `https://api.arcatv.example.com/api/v1` — voir point (c), CRITIQUE |
| `SENTRY_DSN` | optionnel, laisser vide si non utilisé |

Ne jamais committer ces valeurs réelles dans le dépôt : `.env.production.example` ne
contient que des placeholders.

## c. ⚠️ `VITE_API_BASE_URL` est figé au build (BUILD ARG)

`apps/web/Dockerfile` reçoit `VITE_API_BASE_URL` comme **build arg** et Vite l'inline
dans le bundle JS statique au moment du `pnpm build` — ce n'est PAS une variable lue
au runtime par le conteneur `web`.

Conséquences pratiques :

- La valeur doit être l'URL **publique et définitive** de l'API (le domaine que
  Coolify va mapper au service `api`), **avant** de lancer le build du service `web`.
- Si le domaine de l'API change après coup, il faut **rebuild** le service `web`
  (un simple restart du conteneur ne suffit pas — le vieux bundle contient encore
  l'ancienne URL).
- Vérifier cette variable dans Coolify avant le tout premier déploiement, et à
  chaque changement de domaine de l'API.

## d. Domaines et ports

Dans Coolify, mapper un domaine à chaque service applicatif (le proxy Coolify route
vers le port interne exposé par le conteneur, sans publication de port hôte dans le
compose) :

- **`web`** (port interne `3000`) → domaine public de l'app, ex.
  `app.arcatv.example.com`. Healthcheck applicatif : `GET /` (défini dans
  `apps/web/Dockerfile`).
- **`api`** (port interne `3000`) → domaine public de l'API, ex.
  `api.arcatv.example.com`. Healthcheck : `GET /api/v1/health` (défini dans
  `apps/api/Dockerfile`, utilisé aussi par Coolify pour le statut de santé du
  conteneur).

La base Postgres n'est **pas** un service de ce compose : c'est une resource
Coolify séparée (section a-bis), gérée et exposée (ou non) indépendamment de
l'application `arcatv`.

## e. Migrations Prisma

`apps/api/docker-entrypoint.sh` exécute `prisma migrate deploy` **avant** de démarrer
l'application (`node dist/main.js`), à chaque démarrage du conteneur `api`. Aucune
étape manuelle n'est requise : un déploiement Coolify (rebuild + restart du service
`api`) applique automatiquement les migrations en attente contre la base pointée par
`DATABASE_URL` (la resource Postgres Coolify séparée), avant que l'API ne se mette à
répondre au trafic.

## f. Persistance et sauvegardes de la base

- Les données Postgres sont gérées par la resource Coolify Postgres séparée (section
  a-bis), pas par ce compose : il n'y a pas de volume Postgres à surveiller ici.
- **Backups** : configurer les sauvegardes directement sur la resource Postgres
  Coolify (onglet Backups si disponible sur la version utilisée, ou un `pg_dump`
  planifié vers un stockage externe) avant de considérer le déploiement comme prêt
  pour de la vraie donnée utilisateur.
