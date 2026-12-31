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
4. Coolify détecte les 3 services applicatifs : `api`, `web`, `proxy`. **Postgres
   n'est PAS dans ce compose** — voir la section « Base de données » ci-dessous.

### Topologie « domaine unique »

`web` et `api` n'ont **aucun domaine public à eux** : ils restent internes
(`expose: ["3000"]`, joignables uniquement depuis les autres services du compose).
Le **seul** domaine public de l'application pointe vers le service `proxy`
(NGINX, port 80, voir `deploy/proxy/arcatv.conf.template`), qui route :

- `/api/*` → `api:3000` (sans strip de préfixe — l'API écoute déjà sous
  `/api/v1`, la requête lui arrive telle quelle) ;
- tout le reste → `web:3000` (SPA React).

Ça résout le problème classique du serveur statique qui intercepte les requêtes
API avant qu'elles n'atteignent le backend (fallback SPA → 200 HTML au lieu du
JSON attendu) : avec ce routage explicite par préfixe, `/api/v1/...` ne peut
plus tomber sur `web`.

Le service `proxy` est construit avec `Dockerfile.proxy`. Le modèle NGINX et
le script d’amorçage sont intégrés à l’image. Pour Coolify, indique le nom DNS
du proxy d’entrée sur le réseau de l’application, par exemple
`coolify-proxy.<réseau-de-l-application>`. ArcaTV vérifie régulièrement les
adresses de ce nom pour suivre les changements après un redémarrage. Si le
nom ne se résout pas, l’entrée est refusée jusqu’au retour du proxy.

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
> - `CORS_ORIGIN` : URL publique **unique** de l'application (le domaine mappé au
>   service `proxy`, PAS un domaine séparé pour `web`/`api`). **Si absente/vide,
>   l'API refuse de démarrer** (`Invalid environment configuration: CORS_ORIGIN:
>   String must contain at least 1 character(s)`) — c'est un fail-fast **voulu**
>   (voir `apps/api/src/common/config/env.schema.ts`), pas un bug : le compose de
>   prod ne fournit **aucun défaut** pour `CORS_ORIGIN`, elle doit venir de Coolify.
> - `TMDB_API_KEY` : clé API TMDB de production.
> - `AUTH_ALLOWED_EMAILS` contient les adresses autorisées. Les nouveaux comptes exigent aussi un lien d’invitation signé pour leur adresse. Les administrateurs avec la double authentification créent ces liens depuis l’application.
> - `VITE_ARCATV_SOURCE_URL` et `VITE_ARCATV_CONTACT_URL` activent les liens de source et de contact sur la page publique. Utiliser un lien vers la révision du code correspondant au déploiement.
> - `PUBLIC_ORIGIN` détermine l’origine HTTPS de la redirection.
> - `TRUSTED_EDGE_HOSTNAME` contient le nom DNS du proxy d’entrée sur le réseau qui transporte les requêtes vers ArcaTV. Dans Coolify, vérifie le nom de réseau indiqué par le label `traefik.docker.network` du service `proxy`.
> - `TRUSTED_EDGE_ADDRESSES` sert aux installations où les proxys d’entrée utilisent des IP ou plages CIDR fixes. Elle est utilisée quand `TRUSTED_EDGE_HOSTNAME` est vide.
> - Si un tunnel Cloudflare transmet les requêtes à Traefik en HTTP, `CLOUDFLARE_TUNNEL_PEER` indique l’IP source exacte et réservée à ce tunnel. ArcaTV vérifie aussi le proxy d’entrée avant de tenir compte du protocole indiqué par Cloudflare. Laisse la variable vide pour une terminaison TLS qui transmet déjà `X-Forwarded-Proto`.
> - `VITE_API_BASE_URL` : **build arg** du service `web`, figé au build. Vaut
>   `/api/v1` (RELATIF) par défaut — grâce au `proxy` à origine unique, le
>   navigateur résout ce chemin contre le domaine courant, donc plus besoin de
>   rebuild si le domaine change. Voir point (c).

| Variable | Exemple / note |
|---|---|
| `DATABASE_URL` | `postgresql://<user>:<password>@<db-host>:5432/arcatv?schema=public` (host = hostname interne de la resource Postgres Coolify séparée) |
| `CORS_ORIGIN` | domaine public **unique** de l'app (mappé à `proxy`), ex. `https://app.arcatv.example.com` |
| `JWT_ACCESS_SECRET` | secret ≥ 32 caractères, ex. généré via `openssl rand -base64 48` |
| `JWT_ACCESS_TTL` | `15m` |
| `JWT_REFRESH_TTL` | `30d` |
| `TMDB_API_KEY` | clé API TMDB de production |
| `TMDB_API_BASE_URL` | `https://api.themoviedb.org/3` |
| `AUTH_ALLOWED_EMAILS` | Adresse du propriétaire, ou liste CSV des comptes autorisés pour un pilote privé |
| `VITE_API_BASE_URL` | `/api/v1` (RELATIF — même origine, voir point (c)) |
| `SENTRY_DSN` | optionnel, laisser vide si non utilisé |

Ne jamais committer ces valeurs réelles dans le dépôt : `.env.production.example` ne
contient que des placeholders.

## c. ⚠️ `VITE_API_BASE_URL` est figé au build (BUILD ARG)

`apps/web/Dockerfile` reçoit `VITE_API_BASE_URL` comme **build arg** et Vite l'inline
dans le bundle JS statique au moment du `pnpm build` — ce n'est PAS une variable lue
au runtime par le conteneur `web`.

Avec la topologie « domaine unique » (section a, `proxy`), sa valeur par défaut est
**relative** (`/api/v1`, voir `.env.production.example`) : le navigateur la résout
lui-même contre l'origine courante (`window.location.origin`, voir
`apps/web/src/lib/api/client.ts::resolveApiUrl`). Conséquences pratiques :

- Plus besoin de connaître le domaine final avant de builder `web`, et plus de
  **rebuild** nécessaire si le domaine change plus tard — un simple restart suffit.
- N'utiliser une URL **absolue** ici (ex. `https://api.arcatv.example.com/api/v1`)
  que si `web` et `api` sont un jour séparés sur deux origines différentes (retour
  en arrière par rapport à cette topologie) — dans ce cas seulement, un changement
  de domaine de l'API redevient un rebuild obligatoire du service `web`.

## d. Domaines et ports

Dans Coolify, mapper le domaine public **unique** de l'application au service
`proxy` (port interne `80`, voir `deploy/proxy/`) — pas à `web` ni à `api` directement :

- **`proxy`** (port interne `80`) → domaine public de l'app, ex.
  `app.arcatv.example.com`. Route `/api/*` vers `api:3000`, tout le reste vers
  `web:3000` (voir `deploy/proxy/`).
- **`web`** (port interne `3000`) → **interne uniquement**, pas de domaine propre.
  Healthcheck applicatif : `GET /` (défini dans `apps/web/Dockerfile`).
- **`api`** (port interne `3000`) → **interne uniquement**, pas de domaine propre.
  Healthcheck : `GET /api/v1/health` (défini dans `apps/api/Dockerfile`, utilisé
  aussi par Coolify pour le statut de santé du conteneur).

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
