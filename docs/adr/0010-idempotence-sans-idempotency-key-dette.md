# ADR-0010 — Idempotence sans mécanisme Idempotency-Key générique (dette assumée)

- **Statut** : Acceptée (compromis temporaire)
- **Date** : 2026-07-06

## Contexte

Le module `tracking` implémente des mutations qui doivent être **idempotentes** : 
appeler deux fois la même requête doit produire le même état, sans double-création.

**Question** : Faut-il implémenter un store Idempotency-Key HTTP générique 
(table `IdempotencyKey` + interceptor) pour toutes les mutations ? Ou s'appuyer sur 
les contraintes métier (uniqueness) pour l'idempotence ?

**Contexte de dette** : M1 implémente l'import de fichiers volumineux (mutation en lot). 
L'idempotence sera critique. Décider maintenant si M1 en hérite ou si une solution 
générique doit être prête en amont.

## Décision

### 1. M0/M2 : idempotence via contraintes métier (pas de store Idempotency-Key)

**Choix** : Les mutations du module `tracking` (créer/mettre à jour un statut de suivi, 
une progression épisode) reposent sur des **contraintes UNIQUE au niveau base de données** 
et des patterns de base (`upsert`, `createMany skipDuplicates`) pour garantir 
l'idempotence.

#### Exemple 1 : Marquer un épisode comme regardé (idempotent)

```typescript
// apps/api/src/tracking/infrastructure/episode-watch.repository.ts
async markAsWatched(
  userId: string,
  episodeId: string,
  watchedAt: Date,
): Promise<EpisodeWatch> {
  // Contrainte UNIQUE(userId, episodeId) en base
  // Appeler deux fois : première crée, deuxième met à jour (ou retourne déjà existant)
  return this.prisma.episodeWatch.upsert({
    where: {
      userId_episodeId: { userId, episodeId },
    },
    create: {
      userId,
      episodeId,
      watchedAt,
    },
    update: {
      watchedAt,  // Mise à jour du timestamp si l'appel est répété
    },
  });
}
```

**Contrainte en Prisma** :
```prisma
model EpisodeWatch {
  id        String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  userId    String    @db.Uuid
  episodeId String    @db.Uuid
  watchedAt DateTime  @default(now()) @db.Timestamptz
  
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  episode   Episode   @relation(fields: [episodeId], references: [id], onDelete: Cascade)

  @@unique([userId, episodeId])  // ← Clé unique composite
}
```

#### Exemple 2 : Ajouter une série à ses favoris (idempotent via contrainte unique)

```typescript
// Contrainte UNIQUE(userId, showId)
// POST /tracking/shows/show-123/favorite deux fois :
// - 1ère tentative : création → 201 Created
// - 2ème tentative : conflit UNIQUE → traiter comme succès (200 OK, même statut)

async addToFavorites(userId: string, showId: string): Promise<Favorite> {
  try {
    return await this.prisma.favorite.create({
      data: { userId, showId },
    });
  } catch (error) {
    if (error.code === 'P2002') {  // UNIQUE constraint
      // Duplet existe déjà = idempotent
      return this.prisma.favorite.findUnique({
        where: { userId_showId: { userId, showId } },
      });
    }
    throw error;
  }
}
```

**Justification** :

- **Simple, décentralisée** : chaque use-case définit ses propres contraintes.
  Pas de table globale `IdempotencyKey` à maintenir.
- **Soutenabilité pour M0/M2** : les mutations du tracking sont **peu nombreuses** 
  et **bien structurées** (favorite, statut, progression). Les contraintes métier 
  suffisent.
- **Performances** : pas d'interceptor global sur chaque requête. Les contraintes 
  UNIQUE sont natives à PostgreSQL.

### 2. M1 : import en lot (dette assumée → solution générique requise)

**Choix** : L'import M1 (ingestion d'un fichier export GDPR contenant 1000+ items) 
crée des mutations en lot. L'idempotence fine devient critique :

- Re-télécharger le même fichier ne doit **pas** dédupliquer les items importés 
  (le fichier entier est atomique).
- Une connexion réseau défaillante mid-import doit permettre un retry sans doublon.

**Approche M1** : Un store Idempotency-Key générique sera implémenté :

```typescript
// apps/api/src/common/idempotency/idempotency-key.entity.ts
model IdempotencyKey {
  id             String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  userId         String    @db.Uuid
  idempotencyKey String    // Valeur du header Idempotency-Key
  method         String    // GET, POST, PATCH, etc.
  path           String    // /api/v1/import/upload, etc.
  status         Int       // Statut HTTP de la première réponse
  body           Json      // Réponse complète (sérialisée)
  createdAt      DateTime  @default(now()) @db.Timestamptz

  user           User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, idempotencyKey, method, path])  // Clé unique composite
}
```

```typescript
// apps/api/src/common/idempotency/idempotency-key.interceptor.ts
@Injectable()
export class IdempotencyKeyInterceptor implements NestInterceptor {
  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const idempotencyKey = request.get('Idempotency-Key');

    // Si présent et mutation (POST/PATCH/DELETE)
    if (idempotencyKey && ['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      const userId = request.user?.id;
      const key = await this.findExisting(userId, idempotencyKey, request.method, request.path);

      if (key) {
        // Retourner la réponse en cache
        return of({ status: key.status, data: key.body });
      }

      // Sinon, exécuter la requête et la mettre en cache
      return next.handle().pipe(
        tap(async (response) => {
          await this.store(userId, idempotencyKey, request.method, request.path, response);
        }),
      );
    }

    return next.handle();
  }
}
```

**Avantage** : Une seule implémentation réutilisable pour tous les imports (M1, M2+).

**Coût** : 2-3 jours d'implémentation + 1 jour de test et intégration.

### 3. Intégration M0/M2 → M1 : pas de bloquant

**Choix** : L'implémentation M0/M2 (contraintes métier) ne crée **aucun bloquant** 
pour M1. Lors de M1, on ajoute simplement l'interceptor Idempotency-Key global ; 
les endpoints tracking l'hériteront automatiquement.

```typescript
// apps/api/src/app.module.ts
@Module({
  providers: [
    // ... guards, filters ...
    {
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyKeyInterceptor,  // ← À ajouter en M1
    },
  ],
})
export class AppModule {}
```

## Dette tracée explicitement

La table `IdempotencyKey` et l'interceptor sont **listés comme dette future** dans 
le fichier `.md` de planification (voir InitialPrompt.md §16 « M1 — Import ») :

- **Titre** : « Implémenter store Idempotency-Key HTTP générique »
- **Description** : « Ajouter une table PostgreSQL + interceptor global pour supporter 
  l'idempotence des mutations en lot (import M1). Réutilisable par tous les modules. »
- **Effort** : ~3 jours
- **Dépendances** : Aucune (peut être implémenté indépendamment avant/après M1)

## Compromis acceptés

- **Pas d'idempotence fine en M0/M2** : si une mutation échoue partiellement 
  (ex. 500 réseau avant réponse), une retry créera potentiellement un doublon. 
  Acceptable car les mutations du tracking sont rapides et peu nombreuses. 
  Le client (Web) doit vérifier le doublon après une erreur.
- **Unique Constraint != Idempotency** : une contrainte UNIQUE empêche le doublon 
  mais ne « rejette pas silencieusement » — elle lève une exception. Le contrôleur 
  doit la catcher et l'interpréter comme succès (idempotent). Oubli possible = dette 
  technique.
- **Devinette d'un doublon** : il n'y a aucun moyen de savoir si un doublon venait 
  d'une vraie tentative d'ajout ou d'une retry. Acceptable pour le tracking, critique 
  pour l'import.

## Alternatives rejetées

### Idempotency-Key depuis M0 (sur-ingénierie)

**Approche** : implémenter le store + interceptor dès M0.

**Désavantage** : complexité prématurée. Le tracking n'a besoin que de contraintes 
métier simples. Cela fait 3 jours de travail pour un cas d'usage (l'import) qui 
n'arrive qu'en M1.

**Verdict** : Rejeté. La dette est acceptable et tracée.

### Sans idempotence du tout (risque)

**Approche** : accepter les doublons lors d'une retry.

**Désavantage** : données incohérentes. Deux entrées `EpisodeWatch` pour le même 
épisode utilisateur. Casse les requêtes métier (« combien d'épisodes regardés ? »).

**Verdict** : Rejeté. Impossible.

## Impact

- **M0 (post-tracking)** : Les repositories tracking implémentent les contraintes 
  UNIQUE et la logique upsert/create-skipDuplicates. Tests unitaires pour les 
  retry.
- **M1 (import)** : Ajouter la table IdempotencyKey, l'interceptor, et l'intégrer 
  au pipeline d'import.
- **M2+ (autres modules)** : Tirer parti de l'interceptor automatiquement.

## Dépendances

- ADR-0007 (shared kernel) : les enums/erreurs peuvent être partagés.
- Schéma Prisma : ajout de la table IdempotencyKey en M1.

## Prochaines étapes (ordre de priorité)

1. **Fin M2 (avant M1)** : Créer une issue « Impl. Idempotency-Key store » et l'estimer.
2. **M1 sprint 1** : Implémenter et tester l'interceptor.
3. **M1 sprint 2** : Intégrer au pipeline d'import et faire tourner en stress-test.
