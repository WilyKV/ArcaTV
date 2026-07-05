# ADR-0005 — Stratégie d'authentification & anti-CSRF

- **Statut** : Acceptée
- **Date** : 2026-07-05

## Contexte

Le module `account/auth` implémente l'authentification par email/mot de passe avec tokens
de session courte. La gestion des tokens (access et refresh) et la protection contre les
attaques CSRF doivent être documentées explicitement pour justifier les choix de design
et leurs contraintes opérationnelles.

## Décision

### 1. Access tokens : JWT signé, courte durée, renvoyé en JSON

**Choix** : L'access token est un JWT signé avec un TTL de 15 minutes, renvoyé en JSON
dans le corps de réponse (jamais en cookie).

**Justification** :
- Un JWT court (15 min) limite l'impact d'une fuite : l'attaquant dispose d'une fenêtre
  d'exploitation réduite.
- L'envoi en JSON (au lieu de cookie) place le token sous le contrôle applicatif du
  client (JavaScript) : le client doit l'inclure explicitement dans chaque requête
  (header `Authorization: Bearer <token>`).
- Ce placement « explicite » est un élément clé de la défense CSRF (voir §3 ci-dessous).

### 2. Refresh tokens : opaques, hashés SHA-256, jamais JWT

**Choix** : Le refresh token est une valeur aléatoire opaque (32 bytes, base64url),
dont seul le hash SHA-256 est persiste en base. Le refresh token n'est jamais un JWT signé.

**Justification** :
- **Révocation immédiate** : un hash est une fonction unidirectionnelle. Une fois le token
  révoqué en base (`revokedAt` ou suppression), il devient instantanément inutilisable.
  Un JWT signé, même révoqué, resterait techniquement valide jusqu'à son expiration
  (puisqu'on ne peut pas invalider une signature sans distribuer une liste de révocation
  mondiale, coûteuse et non scalable pour un accès applicatif court).
- **Pas de secret de signature refresh** : aucun secret ne doit signer le refresh token,
  car il ne doit jamais traverser un réseau signé ou chiffré. Stocker le hash suffit.
- **Volume de rotation** : si le refresh token est compromis, il peut être remplacé
  atomiquement en base sans reconfigurer des secrets.

**Note** : La variable d'environnement `JWT_REFRESH_SECRET` était définie dans
`env.schema.ts` mais n'était jamais utilisée — un vestige d'une phase de design où l'on
aurait pu signer les refresh tokens en JWT. Décision actée : elle a été **retirée**
de `env.schema.ts`, `.env.example` et `docker-compose.yml` (phase de refactoring qualité,
2026-07-05), puisque les refresh tokens opaques hashés SHA-256 (voir ci-dessus) n'en ont
et n'en auront jamais besoin.

### 3. Refresh token en cookie httpOnly + Secure + SameSite=Lax

**Choix** : Le refresh token est stocké dans un cookie HTTP-only, secure, SameSite=Lax,
délivré uniquement par les routes de login/refresh/logout. Le cookie n'est jamais
accessible à JavaScript (`httpOnly` empêche `document.cookie`).

**Justification** :
- `httpOnly` : empêche tout accès JavaScript au token, réduisant la surface d'attaque
  pour les injections XSS.
- `Secure` : le cookie n'est envoyé que sur HTTPS, empêchant les interceptions réseau
  (HTTP → HTTPS downgrade, man-in-the-middle).
- `SameSite=Lax` : le cookie n'est envoyé que sur les requêtes « same-site » ou les
  navigations de haut niveau (GET/HEAD vers le même site). Pour les requêtes POST
  cross-site, le cookie n'est **pas** envoyé (voir §4 ci-dessous).

### 4. Défense CSRF : SameSite=Lax + POST-only + access token hors cookie

**Choix** : L'anti-CSRF est assuré par la combinaison de trois éléments :

1. **SameSite=Lax sur le refresh token** : empêche l'envoi automatique du cookie sur les
   requêtes POST cross-site.
2. **Routes de mutation POST-only** : toutes les routes qui consomment le refresh token
   (`login`, `refresh`, `logout`) sont des POST. Aucune requête GET n'effectue une
   mutation.
3. **Access token en JSON (hors cookie)** : le client doit récupérer l'access token en
   JSON, l'inclure explicitement dans le header `Authorization`, et l'envoyer. Un
   attaquant ne peut pas forcer un navigateur à envoyer ce header cross-site
   (CORS le bloquerait).

**Conséquence** : Un attaquant qui redirige la victime vers son site malveillant :
- **Peut** lancer une requête POST vers `/auth/login`, `/auth/refresh`, `/auth/logout`
  via un formulaire hidden (si `SameSite=Lax` était absent, le cookie partirait).
- **Ne peut pas** connaître l'access token JSON retourné (le navigateur bloque
  l'accès cross-site au corps de la réponse via CORS).
- **Ne peut pas** forcer l'inclusion de l'access token dans d'autres requêtes (il est
  hors cookie et doit être ajouté manuellement par JavaScript).

**Limitation et contrainte de déploiement** :
- Cette défense suppose que **web et API partagent le même eTLD+1 en production**.
  Par exemple, `web.example.com` et `api.example.com` partagent le eTLD+1 `example.com`,
  donc un cookie SameSite=Lax posé par `example.com` **partira** sur un POST cross-site
  vers `api.example.com` (c'est accepté, car c'est « same-site »).
- Cependant, si web et API sont sur des domaines totalement indépendants en prod
  (ex. `web.example.com` et `api.autre-domaine.com`), le cookie n'enverra pas automatiquement,
  et la défense CSRF reste valide mais plus stricte. Cette configuration doit être
  documentée lors du déploiement.

**Conformité de sécurité** : Cette stratégie satisfait les exigences **ASVS L2** pour
la protection CSRF, à condition que web et API demeurent co-localisés (même eTLD+1).
Pour une séparation de domaines complète, une protection CSRF plus explicite (token CSRF
stateful) serait nécessaire.

### 5. Non-révocation des access tokens avant leur expiration

**Choix** : Un access token JWT reste valide jusqu'à son expiration (15 min) même après
la révocation de sa famille refresh token (logout, renouvellement forcé, etc.).

**Justification** :
- **Compromis de sécurité / opérationnel** : invalider un JWT exige une liste globale
  des tokens révoqués (blacklist), consultée à chaque requête. Pour une courte durée
  (15 min), le bénéfice de sécurité est marginal comparé au coût opérationnel.
- **TTL court compense** : au pire, l'attaquant dispose de 15 minutes ; après, le token
  expire naturellement.
- **Cas de réutilisation de refresh token** : si un utilisateur réutilise un token
  refresh déjà consumé, l'**ensemble de la famille** est révoqué (voir `RefreshTokenReusedError`
  et la logique de rotation). Cela empêche un attaquant d'utiliser un token refresh volé
  indéfiniment — l'accès est restauré rapidement, mais les nouveaux access tokens émis
  après révocation ne seront valides que pour les 15 prochaines minutes.

## Compromis acceptés

- **Pas de CSRF token stateful** : la défense repose sur SameSite + POST-only, pas sur
  un token anti-CSRF à double-submission. Cette approche est simplifiée mais dépend du
  comportement de SameSite en production.
- **Access tokens non révocables avant expiration** : une fuite d'access token pendant
  < 15 min ne peut pas être mitigée immédiatement. L'utilisateur doit attendre que le
  token expire pour être certain que l'attaquant ne peut plus l'utiliser.

## Alternatives rejetées

- **JWT signés pour les refresh tokens** : aurait permis la révocation via une liste
  globale (blacklist), mais au prix d'une complexité opérationnelle (maintenance de la
  blacklist, synchronisation entre instances) et d'une révocation plus lente (délai de
  propagation du blacklist). Avec un refresh token opaque, la révocation est
  instantanée.
- **Access token en cookie** : aurait facilité la transmission, mais aurait neutralisé
  la protection CSRF (le navigateur enverrait le cookie cross-site, et l'attaquant
  pourrait fabriquer une requête POST forceée sans connaître le token).
- **CSRF token stateful (double-submission)** : aurait offert une défense plus explicite,
  mais complexifie l'API (chaque mutation doit consommer le token CSRF, gérer son
  cycle de vie). SameSite=Lax est plus moderne et demande moins de coordination.
