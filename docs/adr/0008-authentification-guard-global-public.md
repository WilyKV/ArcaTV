# ADR-0008 — Authentification globale : guard fail-closed et exceptions @Public

- **Statut** : Acceptée
- **Date** : 2026-07-06

## Contexte

Le module `account/auth` livre un `JwtAuthGuard` qui vérifie les access tokens JWT. 
La stratégie d'application du guard sur les routes (enregistrement du guard, définition 
des exceptions) doit être décidée explicitement pour éviter les failles de sécurité 
(routes protégées accessibles par défaut, ou inversement, routes publiques bloquées).

**Question** : Faut-il appliquer le guard route-par-route (fail-open), ou globalement 
avec des exceptions explicites (fail-closed) ?

## Décision

### 1. Guard global en APP_GUARD : fail-closed par défaut

**Choix** : Le `JwtAuthGuard` est enregistré comme `APP_GUARD` global dans 
`apps/api/src/common/auth/jwt-auth.guard.ts`. Toutes les routes sont **protégées par 
défaut** ; seules les routes publiques (health, register, login, etc.) sont explicitement 
exemptées via le décorateur `@Public()`.

```typescript
// apps/api/src/app.module.ts
import { JwtAuthGuard } from './common/auth/jwt-auth.guard';

@Module({
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
```

```typescript
// apps/api/src/common/auth/public.decorator.ts
import { SetMetadata } from '@nestjs/common';

export const Public = () => SetMetadata('isPublic', true);

// Dans le guard, check des métadonnées :
const isPublic = this.reflector.get<boolean>(
  'isPublic',
  context.getHandler(),
);
if (isPublic) return true;
```

**Justification** :

- **Fail-closed par défaut** : un nouveau module (ex. tracking, lists) est protégé 
  automatiquement sans configuration supplémentaire. Il n'y a aucun risque d'oublier 
  d'ajouter un guard et d'exposer accidentellement une donnée personnelle.
- **Explicite pour les exceptions** : les routes publiques sont clairement marquées 
  `@Public()` au niveau de la signature du contrôleur. Un reviewer voit immédiatement 
  que la route n'est pas protégée.
- **Cohérence d'équipe** : la règle est simple — « par défaut, protégé » — et il n'y 
  a aucune ambiguïté.

### 2. Vérification JWT : HS256 seul, secret min 32 caractères

**Choix** : Le guard accepte **uniquement** les tokens signés avec l'algorithme HS256 
(secret symétrique `JWT_ACCESS_SECRET`). Les autres algorithmes (RS256, HS512, etc.) 
sont rejetés.

**Validation du secret** :
```typescript
// apps/api/src/env.schema.ts
export const envSchema = z.object({
  JWT_ACCESS_SECRET: z.string().min(32), // Au minimum 32 octets
  // ...
});
```

**Justification** :

- **HS256 simplifie le déploiement** : un seul secret (pas de paire RSA) à gérer. 
  Pour une architecture monolithique (une seule instance API ou petit cluster), 
  c'est suffisant.
- **Secret min 32** : empêche les secrets trop faibles (ex. « password »). Pour HS256, 
  l'OWASP recommande une entropie suffisante ; 32 caractères aléatoires (base64) est 
  un bon compromis.
- **Rejet strict des autres algos** : sécurité par défaut. Aucune dégradation silencieuse 
  vers RS256 (évite la vulnérabilité CVE-2015-9235 sur certaines libs JWT mal configurées).

### 3. Payload JWT : userId via @CurrentUser()

**Choix** : Le payload JWT contient un seul champ métier : `sub` (subject), mappé à 
`userId`. Aucune donnée personnelle dans le token.

```typescript
// Payload JWT
{
  sub: "550e8400-e29b-41d4-a716-446655440000",  // userId (UUID)
  iat: 1704067200,
  exp: 1704068100  // 15 min après iat
}
```

```typescript
// Dans le guard
const userId = payload.sub;

// Dans le contrôleur
@Get('/my-shows')
@UseGuards(JwtAuthGuard)
getMyShows(
  @CurrentUser() userId: string,  // Injecté par le guard
) {
  // userId vient du JWT, jamais du body/query/param
}
```

**Justification** :

- **Aucune PII dans le token** : l'email, le nom, les préférences ne doivent **jamais** 
  figurer en clair dans le JWT (il est encodé en base64, pas chiffré). Même un token 
  volé ne révèle que l'ID utilisateur.
- **Champ `sub` standard** : c'est la convention JWT (RFC 7519) pour identifier le 
  sujet du token.
- **@CurrentUser() : point d'injection unique** : le guard expose l'userId via un 
  décorateur custom. Aucun contrôleur ne doit parser le JWT lui-même.

### 4. Durée de vie : 15 minutes

**Choix** : L'access token expire 15 minutes après émission. Toute tentative d'utiliser 
un token expiré retourne 401.

**Justification** :

- **TTL court limite l'impact** : si le token est volé, la fenêtre d'exploitation est 
  réduite (15 min max).
- **Refresh tokens récupèrent l'accès** : après expiration, le client utilise le refresh 
  token (cookie httpOnly) pour obtenir un nouvel access token. L'utilisateur ne perd 
  pas l'accès.
- **Compromis sécurité/UX** : 15 min est assez long pour l'UX (pas de re-login toutes 
  les minutes) et assez court pour la sécurité (pas de fenêtre d'une heure).

### 5. Erreur 401 générique, pas de fuite de cause

**Choix** : Toute erreur d'authentification (token absent, expiré, invalide, signature 
mauvaise) retourne **401 Unauthorized** avec un message générique 
(ex. `{ error: 'Unauthorized' }`). Aucun détail (« token expiré », « signature invalide ») 
n'est exposé.

**Justification** :

- **Anti-énumération** : un attaquant ne peut pas savoir si un token est expiré ou jamais 
  valide. Cela réduit la surface d'attaque pour des tentatives de brute-force ou 
  d'information disclosure.
- **Standard HTTP** : 401 est le code standard pour l'authentification manquante/invalide.
- **Logs structurés** : les détails (cause réelle) sont loggés côté serveur (logs 
  structurés, jamais exposés à l'utilisateur).

## Routes publiques par défaut (exceptions @Public)

Les routes suivantes sont marquées `@Public()` par défaut :

**Santé** :
- `GET /health` — liveness probe

**Gestion de compte** :
- `POST /auth/register` — création de compte
- `POST /auth/login` — authentification
- `POST /auth/refresh` — renouvellement du token (utilise refresh token en cookie)
- `POST /auth/logout` — révocation du refresh token

**Catalogue (lecture seule)** :
- `GET /catalog/search` — recherche séries/films
- `GET /catalog/shows/:id` — détails d'une série
- `GET /catalog/movies/:id` — détails d'un film

**Raison** : Ces routes ne manipulent pas de données personnelles ou sont destinées aux 
nouveaux utilisateurs. Toute autre route (ex. `/tracking/**`, `/lists/**`, `/account/me`) 
sera protégée par défaut.

## Compromis acceptés

- **Dépendance APP_GUARD exclusive** : le guard est global et ne peut pas être désactivé 
  sélectivement pour une route. Si une route doit vraiment contourner l'auth, il faut 
  une solution explicite (ex. un decorator custom `@BypassAuth()`, clairement rejeté 
  par la codebase).
- **Secret en variable d'environnement** : pas de rotation automatique. Les secrets 
  doivent être rotatés manuellement et déployés.

## Alternatives rejetées

### Route-par-route (fail-open)

**Approche** : chaque contrôleur/route déclare explicitement `@UseGuards(JwtAuthGuard)`.

**Désavantage** : oublis faciles. Un développeur crée une nouvelle route (ex. `/tracking/shows`) 
et oublie `@UseGuards`. Résultat : la route est publique par accident, exposant les 
données personnelles.

**Verdict** : Rejeté. Trop risqué pour un contexte données personnelles.

### Whitelist de routes publiques au niveau du guard

**Approche** : le guard contient une liste hardcodée de patterns (ex. `/health`, `/auth/**`) 
qui sont toujours publiques.

**Désavantage** : la liste grandit avec chaque nouveau module. Elle devient une source 
de confusion (où est-elle définie ? quelqu'un l'a-t-il mise à jour lors du refactoring ?). 
Le pattern regex peut être contourné par des variantes (ex. `/api/v1/health` vs `/health`).

**Verdict** : Rejeté. Moins clair que le décorateur `@Public()` sur chaque route.

## Impact sur la codebase

- Tous les modules futurs (tracking, lists, stats) seront protégés par défaut.
- Convention d'équipe : **ne jamais ajouter `@Public()` sans justification écrite** 
  (commentaire, ADR, issue).
- Code review : vérifier que les nouvelles routes marquées `@Public()` ont effectivement 
  besoin d'être publiques (pas de PII, pas de données sensibles).

## Dépendances

- ADR-0005 (stratégie auth & anti-CSRF) : le guard HS256 implémente la signature 
  d'access token documentée.
- ADR-0009 (isolation données personnelles) : le guard `@CurrentUser()` empêche 
  l'injection d'userId depuis le body/query, renforçant l'isolation.

## Prochaines étapes

- Rate limiting sur les routes d'auth (POST `/auth/login`, `/auth/register`) — 
  protection contre les attaques par force brute. À venir en durcissement sécurité.
