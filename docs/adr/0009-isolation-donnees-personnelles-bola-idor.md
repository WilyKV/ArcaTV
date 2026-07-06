# ADR-0009 — Isolation des données personnelles : BOLA/IDOR et 404 uniforme

- **Statut** : Acceptée
- **Date** : 2026-07-06

## Contexte

Le module `tracking` gère des données personnelles sensibles (statuts de suivi, 
progression, notes). Tout contrôleur doit s'assurer qu'un utilisateur ne peut accéder 
qu'à ses propres données.

**Risques adressés** :
- **BOLA** (Broken Object Level Authorization) : un utilisateur modifie l'ID dans l'URL 
  et accède/modifie les données d'un autre utilisateur.
- **IDOR** (Insecure Direct Object Reference) : même problème, terminologie slightly 
  différente.

**Question** : Qui définit le userId pour scoper les requêtes ? Comment signaler 
que l'accès est refusé (401, 403, 404) ?

## Décision

### 1. userId TOUJOURS depuis @CurrentUser() (JWT), jamais du body/query/param

**Choix** : Tout endpoint personnel récupère le userId **uniquement** depuis 
le JWT injecté par `@CurrentUser()`. Aucune variable d'URL, aucune clé de requête, 
aucun header personnalisé ne peut remplacer le userId.

```typescript
// ❌ JAMAIS :
@Get('/tracking/shows/:userId/status')
getTrackingStatus(@Param('userId') userId: string) { }

// ✅ TOUJOURS :
@Get('/tracking/shows/:showId/status')
getTrackingStatus(
  @Param('showId') showId: string,
  @CurrentUser() userId: string,  // Du JWT uniquement
) { }
```

**Justification** :

- **Intégrité du userId** : le JWT est signé avec un secret server-only. L'attaquant 
  ne peut pas fabriquer un JWT valide. Le userId vient de la source la plus fiable.
- **Impossibilité de contournement** : même si un développeur oublie de filtrer par 
  userId, le système a deux niveaux de protection (JWT + scope applicatif).
- **Cohérence** : un seul chemin de vérité pour l'identité. Pas de confusion entre 
  userId du JWT et userId du paramètre.

### 2. Scoping systématique par userId

**Choix** : Tout repository qui retourne des données personnelles (TrackedItem, 
EpisodeWatch, Rating, List) filtre automatiquement par userId.

#### Pour les repositories :

```typescript
// apps/api/src/tracking/infrastructure/tracked-item.repository.ts
@Injectable()
export class TrackedItemRepository {
  async findById(id: string, userId: string): Promise<TrackedItem | null> {
    return this.prisma.trackedItem.findUnique({
      where: {
        id,
        userId,  // Contrainte explicite
      },
    });
  }

  async findAll(userId: string): Promise<TrackedItem[]> {
    return this.prisma.trackedItem.findMany({
      where: { userId },
    });
  }
}
```

#### Pour les guards applicatifs (ownership) :

Certaines routes doivent vérifier l'ownership au-delà du userId (ex. seul le créateur 
d'une liste peut la modifier) :

```typescript
// apps/api/src/lists/interface/list-owner.guard.ts
@Injectable()
export class ListOwnerGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const listId = request.params.listId;
    const userId = request.user.id; // Depuis @CurrentUser()

    const list = await this.listRepository.findById(listId, userId);
    if (!list) return false;  // Pas trouvé = ownership refusé

    return true;
  }
}

// Usage :
@Patch('/lists/:listId')
@UseGuards(ListOwnerGuard)
updateList(
  @Param('listId') listId: string,
  @CurrentUser() userId: string,
) { }
```

**Justification** :

- **Défense en profondeur** : le repository fait le scoping, le guard fait la vérification 
  d'ownership. Deux couches = moins de risque d'oubli.
- **Cohérence Prisma** : les migrations et le schéma enforceront déjà les clés 
  étrangères (ex. `TrackedItem.userId REFERENCES User.id`). Le repository complète 
  avec la vérification applicative.

### 3. Retour 404 uniforme, jamais 403 ou « Non trouvé »

**Choix** : Quand un utilisateur tente d'accéder à une ressource qui existe mais 
n'est pas la sienne, retourner **404 Not Found** (« la ressource n'existe pas »), 
**jamais 403 Forbidden** (« vous n'avez pas accès »).

```typescript
// ✅ CORRECT
@Get('/tracking/shows/:showId')
async getShowTracking(
  @Param('showId') showId: string,
  @CurrentUser() userId: string,
) {
  const tracking = await this.trackedItemRepository.findById(showId, userId);
  if (!tracking) {
    throw new NotFoundException('Show not found');  // 404, pas 403
  }
  return tracking;
}
```

**Justification** :

- **Anti-énumération** : un attaquant qui reçoit 403 sait que la ressource existe et 
  qu'il n'a pas accès. Avec 404, il ne peut pas savoir si la ressource existe ou est 
  protégée. Cela complique les attaques par énumération d'IDs.
- **Simplification applicative** : « non trouvé » est une réalité pour l'utilisateur 
  (ses données, pas celles d'autrui). Pas de différence conceptuelle entre « n'existe 
  pas » et « n'est pas à vous ».
- **Conformité OWASP** : A01:2021 – Broken Access Control recommande de ne pas 
  divulguer l'existence de ressources protégées.

## Preuve par test e2e : tracking-isolation

**Scénario** : Deux utilisateurs avec des comptes séparés tentent d'accéder aux 
données de l'autre.

```typescript
// test/e2e/tracking-isolation.e2e.test.ts
describe('Tracking - isolation de données (BOLA/IDOR)', () => {
  let userAToken: string;
  let userBToken: string;
  let trackingItemIdA: string;

  beforeAll(async () => {
    // Créer User A, User B, et un TrackedItem pour User A
    userAToken = await createUserAndLogin('user-a@test.local', 'password');
    userBToken = await createUserAndLogin('user-b@test.local', 'password');
    trackingItemIdA = await createTrackingItem(userAToken, { showId: 'show-1' });
  });

  it('User B ne peut pas voir le TrackedItem de User A', async () => {
    const res = await request(app.getHttpServer())
      .get(`/tracking/shows/${trackingItemIdA}`)
      .set('Authorization', `Bearer ${userBToken}`);

    expect(res.status).toBe(404);  // Not Found, pas 403
    expect(res.body.detail).toContain('not found');  // Message générique
  });

  it('User B ne peut pas modifier le TrackedItem de User A', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/tracking/shows/${trackingItemIdA}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ status: 'COMPLETED' });

    expect(res.status).toBe(404);  // Not Found, pas 403
  });

  it('User B ne peut pas supprimer le TrackedItem de User A', async () => {
    const res = await request(app.getHttpServer())
      .delete(`/tracking/shows/${trackingItemIdA}`)
      .set('Authorization', `Bearer ${userBToken}`);

    expect(res.status).toBe(404);  // Not Found, pas 403
  });
});
```

## Composantes de protection

### Couche 1 : Guard global (ADR-0008)
- Tout endpoint personnel est protégé par JWT (guard fail-closed).

### Couche 2 : @CurrentUser() (ADR-0008)
- Le userId vient du JWT, pas des paramètres utilisateur.

### Couche 3 : Scoping repository
- Toute requête de lecture/écriture filtre explicitement par userId.

### Couche 4 : Guard applicatif (optionnel)
- Vérification d'ownership supplémentaire (ex. ListOwnerGuard pour les listes).

### Couche 5 : 404 uniforme
- Aucune fuite d'existence de ressource cross-user.

## Convenants et conventions d'équipe

**À respecter obligatoirement** :

1. Aucune requête n'accepte le userId en paramètre (URL, query, body).
2. Tout repository filtre par userId via `where: { userId, ... }`.
3. Tout endpoint personnel retourne 404, jamais 403.
4. Code review : vérifier explicitement que chaque endpoint données personnelles 
   respecte ces trois règles.

## Alternatives rejetées

### 403 Forbidden pour les accès refusés

**Approche** : retourner 403 au lieu de 404 quand un utilisateur accède à la donnée 
d'un autre.

**Désavantage** : énumération triviale d'IDs. L'attaquant peut crawler tous les IDs 
et savoir lesquels existent et lesquels sont protégés.

**Verdict** : Rejeté. Compromet la sécurité.

### userId en paramètre avec vérification applicative

**Approche** : `GET /tracking/:userId/shows` et vérifier côté contrôleur que userId 
== @CurrentUser().

**Désavantage** : source d'oubli. Un nouveau contrôleur peut oublier la vérification 
et accepter n'importe quel userId.

**Verdict** : Rejeté. Moins défensif que d'extraire le userId uniquement du JWT.

## Impact

- Tous les modules données personnelles (tracking, lists, ratings, stats, etc.) doivent 
  respecter ces trois couches.
- Pattern attendu pour tout nouveau endpoint utilisateur (à copier-coller, jamais 
  à inventer).
- Tests e2e de BOLA obligatoires dès le M2 (tracking).

## Dépendances

- ADR-0008 (authentification globale) : fournit le guard et `@CurrentUser()`.

## Prochaines étapes

- Répliquer ce pattern pour lists (M3) et stats (M3).
- Audit de sécurité post-implémentation tracking (outil OWASP ZAP ou audit manuel).
