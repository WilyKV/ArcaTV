# Déploiement production — Coolify

Guide pas-à-pas pour déployer Bingelog sur [Coolify](https://coolify.io) en mode
« Docker Compose », à partir du dépôt Git et de `docker-compose.prod.yml`.

Ce fichier ne remplace pas `docker-compose.yml` (stack de dev, ports non-standard,
`NODE_ENV=development`) : `docker-compose.prod.yml` est un fichier **séparé**, dédié
à la production.

## a. Créer l'application dans Coolify

1. Dans Coolify : **New Resource → Docker Compose**.
2. Connecter le dépôt Git du projet (branche à déployer, ex. `main`).
3. Renseigner le chemin du fichier compose : `docker-compose.prod.yml` (à la racine
   du repo — PAS `docker-compose.yml`, qui reste réservé au dev local).
4. Coolify détecte les 3 services : `postgres`, `api`, `web`.

## b. Variables d'environnement à définir dans Coolify

Dans l'onglet **Environment Variables** de la ressource Coolify, définir (voir aussi
`.env.production.example` à la racine du repo pour le détail et les commentaires) :

| Variable | Exemple / note |
|---|---|
| `POSTGRES_USER` | `bingelog` |
| `POSTGRES_PASSWORD` | secret fort, ex. généré via `openssl rand -base64 32` |
| `POSTGRES_DB` | `bingelog` |
| `DATABASE_URL` | `postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@postgres:5432/<POSTGRES_DB>?schema=public` (host `postgres` = nom du service Compose, jamais `localhost`) |
| `CORS_ORIGIN` | URL publique du service `web`, ex. `https://app.bingelog.example.com` |
| `JWT_ACCESS_SECRET` | secret ≥ 32 caractères, ex. généré via `openssl rand -base64 48` |
| `JWT_ACCESS_TTL` | `15m` |
| `JWT_REFRESH_TTL` | `30d` |
| `TMDB_API_KEY` | clé API TMDB de production |
| `TMDB_API_BASE_URL` | `https://api.themoviedb.org/3` |
| `AUTH_ALLOWED_EMAILS` | **`kevin.nicol@hotmail.fr`** pour verrouiller l'accès à ce seul compte tant que le produit n'est pas public (CSV, vide = inscription ouverte à tous) |
| `VITE_API_BASE_URL` | URL publique du service `api` + `/api/v1`, ex. `https://api.bingelog.example.com/api/v1` — voir point (c), CRITIQUE |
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
  `app.bingelog.example.com`. Healthcheck applicatif : `GET /` (défini dans
  `apps/web/Dockerfile`).
- **`api`** (port interne `3000`) → domaine public de l'API, ex.
  `api.bingelog.example.com`. Healthcheck : `GET /api/v1/health` (défini dans
  `apps/api/Dockerfile`, utilisé aussi par Coolify pour le statut de santé du
  conteneur).

Le service `postgres` n'est **pas** exposé publiquement : aucun domaine, aucun port
hôte publié — accessible uniquement sur le réseau interne Compose via le nom de
service `postgres:5432`.

## e. Migrations Prisma

`apps/api/docker-entrypoint.sh` exécute `prisma migrate deploy` **avant** de démarrer
l'application (`node dist/main.js`), à chaque démarrage du conteneur `api`. Aucune
étape manuelle n'est requise : un déploiement Coolify (rebuild + restart du service
`api`) applique automatiquement les migrations en attente contre la base `postgres`
définie par `DATABASE_URL`, avant que l'API ne se mette à répondre au trafic.

## f. Persistance et sauvegardes du volume Postgres

- Les données Postgres sont stockées dans le volume Docker nommé
  `bingelog_postgres_data` (déclaré dans `docker-compose.prod.yml`), qui **survit** aux
  redéploiements/rebuilds tant que le volume n'est pas supprimé explicitement.
- Coolify gère ce volume comme un volume Docker standard : vérifier dans son UI
  (onglet Storage/Volumes de la ressource) qu'il est bien listé et persistant.
- **Backups** : ce volume n'est PAS sauvegardé automatiquement par Coolify par
  défaut — configurer une tâche de backup (ex. `pg_dump` planifié vers un stockage
  externe, ou la fonctionnalité de backup Postgres intégrée à Coolify si disponible
  sur la version utilisée) avant de considérer le déploiement comme prêt pour de la
  vraie donnée utilisateur.
