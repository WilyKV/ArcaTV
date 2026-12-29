# ArcaTV

ArcaTV permet de suivre tes films et séries, tes épisodes vus, tes listes et tes statistiques. Tu peux aussi importer un fichier d’historique et sauvegarder ta bibliothèque. La page de présentation est publique et l’instance de l’équipe est privée, gratuite et sur invitation. Le code est disponible sous [GNU AGPL 3.0 uniquement](LICENSE).

## Installer ArcaTV en local

Prérequis contenus dans [Docker avec Compose](https://docs.docker.com/compose/install/) et [Git](https://git-scm.com/downloads).

```bash
git clone https://github.com/WilyKV/ArcaTV.git
cd ArcaTV
cp .env.example .env
```

Avec PowerShell, remplace la dernière commande par `Copy-Item .env.example .env`.

1. Dans `.env`, donne à `POSTGRES_PASSWORD` un mot de passe réservé à cette base et à `JWT_ACCESS_SECRET` une valeur aléatoire d’au moins 32 caractères. Pour générer 64 caractères hexadécimaux avec Docker, lance `docker run --rm node:24-alpine node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
2. Crée [ta clé API TMDB v3](https://www.themoviedb.org/settings/api) pour la recherche et les fiches, puis renseigne `TMDB_API_KEY` dans `.env`.
3. Lance les conteneurs et ouvre [localhost:5181](http://localhost:5181). La création du compte se fait depuis la page de connexion. Sur une installation neuve strictement locale, tu peux laisser `AUTH_ALLOWED_EMAILS` vide pour créer ton premier compte.

```bash
docker compose up -d --build
```

Les migrations PostgreSQL sont appliquées au démarrage. La base est conservée dans un volume Docker. `docker compose down` arrête les conteneurs en conservant ce volume. `docker compose logs -f api` permet de consulter les journaux de l’API. Les ports locaux de l’application et de la base écoutent uniquement sur l’adresse de bouclage.

## Héberger une instance privée

1. Sur ta propre instance, crée un premier compte local puis accorde-lui le rôle administrateur avec `docker compose exec api node dist/scripts/set-admin.js ton-adresse@example.test`. Active la double authentification dans les réglages de ce compte.
2. Renseigne `AUTH_ALLOWED_EMAILS` avec les adresses que tu autorises, séparées par des virgules. En production, la liste est obligatoire. La [configuration de production](docs/deploy-coolify.md) maintient PostgreSQL sur le réseau interne et sert l’application via HTTPS.
3. Dans **Administration → Inviter un proche**, saisis son adresse, génère son lien et transmets-le en privé. Le lien expire après 48 heures et ne fonctionne qu’avec l’adresse choisie. Pour retirer l’accès à une personne, retire son adresse de la configuration et applique celle-ci à l’API.

Pour créer le premier compte directement sur une instance déjà privée, génère une invitation depuis le conteneur avec `docker compose exec api node dist/scripts/invite.js ton-adresse@example.test`. Ajoute le chemin affiché à ton domaine HTTPS et ouvre ce lien. Garde ce lien privé. Tu peux ensuite accorder le rôle administrateur au compte créé et y activer la double authentification.

La page `/` présente l’application avec des données fictives. Sur une instance privée, la recherche de catalogue, les bibliothèques et les fonctions d’administration exigent une session autorisée. Configure `VITE_ARCATV_SOURCE_URL` avec le lien vers le code correspondant à la version déployée et, si souhaité, `VITE_ARCATV_CONTACT_URL` avec ton canal de contact public. Ces deux variables sont lues lors de la construction de l’interface.

## Assistant IA

[Connecter Codex ou un client MCP à ArcaTV](docs/mcp.md) pour consulter la médiathèque et gérer les marathons d’un compte synchronisé.

## Licences et crédits

1. **ArcaTV** est distribué sous [GNU AGPL 3.0 uniquement](LICENSE). Si tu héberges une version modifiée, mets à disposition de ses utilisateurs le code source correspondant selon les termes de cette licence.
2. **Avataaars** est inclus sous [licence MIT](apps/web/public/third-party-licenses.txt). Conserve sa notice de droits d’auteur et de licence si tu redistribues cette partie.
3. **TMDB** fournit les données et affiches au moment de la consultation. Utilise ta propre clé, respecte les mentions d’attribution et les [conditions de TMDB](https://developer.themoviedb.org/docs/faq). Les logos, métadonnées et visuels de tiers gardent leurs propres conditions. La licence du code d’ArcaTV ne couvre aucun de ces contenus.

## Développer et contribuer

Pour travailler sur le code hors conteneur, utilise Node.js 24 et le gestionnaire pnpm déclaré dans `package.json`. Lance `corepack enable`, puis `pnpm install --frozen-lockfile`. Démarre PostgreSQL via `docker compose up -d postgres`, applique les migrations avec `pnpm --filter @arcatv/api prisma:migrate:deploy`, puis lance `pnpm dev`. La valeur de `DATABASE_URL` dans `.env` doit correspondre au mot de passe choisi et au port PostgreSQL local.

Valide tes changements avec `pnpm lint`, `pnpm typecheck`, `pnpm test` et, pour les changements d’API, `pnpm test:integration` avec Docker actif. Les [issues GitHub](https://github.com/WilyKV/ArcaTV/issues) accueillent les suggestions. Les problèmes de sécurité suivent la [procédure de signalement privé](SECURITY.md).

Le monorepo contient [l’API NestJS et Prisma](apps/api), [l’interface React](apps/web) et les [contrats partagés](packages/shared). Voir aussi [l’architecture](docs/architecture.md) et le [format d’import](docs/import-schema.md).
