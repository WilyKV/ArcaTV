# ADR-0007 — Shared Kernel & couplage du domaine

- **Statut** : Acceptée
- **Date** : 2026-07-05

## Contexte

L'architecture « clean architecture » idéale prescrit une indépendance totale du domaine :
aucune dépendance externe, ni framework, ni autre module. Cependant, le projet Bingelog
maintient un package `@bingelog/shared` contenant des types, enums, et contrats de
validation partagés entre l'API et le Web. Le module `account/auth` importe ce package
dans sa couche domaine.

**Question** : Cette dépendance constitue-t-elle une violation architecturale ?

## Décision

### 1. @bingelog/shared est un Shared Kernel autorisé

**Choix** : `@bingelog/shared` est traité comme un **Shared Kernel** (Domain-Driven
Design, pattern de Bounded Contexts). La dépendance du domaine vers ce package est
**autorisée et assumée**.

**Justification** :

- **Objectif du projet** : Bingelog vise un monorepo avec une source de vérité unique
  pour les contrats (enums, DTOs, schémas de validation). Dupliquer ces contrats dans
  deux domaines différents (API et Web) creérait un risque de dérive et compliquerait
  la maintenance.
- **Package pur, sans framework** : `@bingelog/shared` contient **uniquement** :
  - Enums métier (`TrackStatus`, `ImportStatus`, `AuthErrorCode`, `MediaType`)
  - Schémas Zod pour la validation
  - Types TypeScript (interfaces, DTOs)
  - Modèle d'erreur RFC 7807
  
  Aucune dépendance à NestJS, Prisma, React, ou tout autre framework/infrastructure.
  C'est un package **purement applicatif**, pas un couplage à une pile technologique.

- **Domaine du domaine** : les énums et les types dans ce kernel ne sont **pas**
  des « détails d'implémentation » (comme une classe Prisma ou un décorateur NestJS) ;
  ce sont des **définitions métier** (ex. `AuthErrorCode` est un énumération de domaine
  qui documente les résultats possibles d'une authentification).

### 2. Règle : le domaine ne dépend QUE de Shared

**Choix** : La couche domaine (`account/domain`) peut importer depuis `@bingelog/shared`
et de la stdlib Node.js. Elle ne peut **jamais** importer de :

- NestJS (`@nestjs/*`)
- Prisma (`@prisma/client`)
- Express/HTTP (`express`, `node:http`)
- Frameworks tierces (axios, etc.)

Cette règle fait partie des conventions du projet et doit être appliquée lors de la
code review.

**Justification** :

- **Portabilité du domaine** : si demain on remplace NestJS par Hono ou Express, ou
  Prisma par TypeORM, le code métier ne doit pas casser.
- **Testabilité** : le domaine peut être testé en isolation, sans bootstrapper un
  conteneur NestJS ou une base PostgreSQL.
- **Réutilisabilité** : la logique métier peut être partagée avec d'autres applications
  sans frictions (ex. CLI, cron job, autre serveur).

### 3. Couches supérieures : dépendances croissantes

```
┌─────────────────────────────────────────────────────────────┐
│ Interface (Controllers, HTTP handlers)                       │
│  ↓ peut dépendre de NestJS, Express, Zod, libs tierces      │
├─────────────────────────────────────────────────────────────┤
│ Application (Use-cases, orchestration)                       │
│  ↓ peut dépendre de domaine, shared, PrismaService, etc.    │
├─────────────────────────────────────────────────────────────┤
│ Infrastructure (Repositories, services externes)             │
│  ↓ peut dépendre de tout (Prisma, clients HTTP, caches)     │
├─────────────────────────────────────────────────────────────┤
│ Domain (Entities, value objects, rules)                      │
│  ↓ dépend UNIQUEMENT de shared + stdlib                      │
└─────────────────────────────────────────────────────────────┘
```

Les dépendances vont du **bas vers le haut** (domaine → application → interface).
Le haut peut dépendre du bas, jamais l'inverse.

## Exemple concret : AuthErrorCode

```typescript
// packages/shared/src/enums/auth-error-code.enum.ts
export enum AuthErrorCode {
  EMAIL_ALREADY_EXISTS = 'EMAIL_ALREADY_EXISTS',
  INVALID_CREDENTIALS = 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED = 'ACCOUNT_LOCKED',
  REFRESH_TOKEN_INVALID = 'REFRESH_TOKEN_INVALID',
  REFRESH_TOKEN_REUSED = 'REFRESH_TOKEN_REUSED',
}
```

```typescript
// apps/api/src/account/domain/errors.ts
import { AuthErrorCode } from '@bingelog/shared';

export class EmailAlreadyExistsError extends Error {
  readonly code = AuthErrorCode.EMAIL_ALREADY_EXISTS; // ← legal
}
```

```typescript
// apps/api/src/account/interface/account-error.filter.ts
import { AuthErrorCode } from '@bingelog/shared';
import { ExceptionFilter } from '@nestjs/common'; // ← aussi legal ici (couche interface)

// Mappe l'erreur de domaine vers une réponse HTTP
```

`AuthErrorCode` est une **définition métier** que le domaine, l'application et
l'interface utilisent ensemble. C'est la source de vérité ; aucune autre couche ne
redéfinit cet enum.

## Compromis acceptés

- Le domaine n'est **pas isolé à 100%** d'une pile technologique ; il dépend d'une
  définition métier externe (`@bingelog/shared`).
- Si on veut utiliser le domaine dans un projet différent (ex. CLI), il faudra
  toujours ajouter `@bingelog/shared` comme dépendance.

**Justification du compromis** : Pour un monorepo simple (3 paquets max), avoir une
source de vérité unique pour les enums est plus important que d'avoir un domaine
« pur » qui duplique ces définitions localement.

## Alternatives rejetées

### Domain pur sans Shared Kernel

**Approche** : le domaine définit ses propres enums localement ; `@bingelog/shared`
importe du domaine pour les ré-exporter.

**Désavantage** : inversion de dépendances. Le shared ne peut plus être une source
de vérité unique ; il dépend du domaine. Cela rend les dépendances plus complexes
et moins claires.

**Verdict** : Rejeté.

### Monorepo sans Shared Kernel

**Approche** : chaque paquet (API, Web) redéfinit les enums et DTOs localement.

**Désavantage** : risque de dérive (deux versions de `AuthErrorCode` qui divergent),
maintenance dupliquée, perte de la source de vérité unique. Cela va à l'encontre
de l'objectif principal du monorepo (typage bout-en-bout).

**Verdict** : Rejeté. Démonté par l'expérience du projet initial.

## Impact sur la codebase

- Lors de l'ajout d'un nouveau module domaine (ex. `import`, `catalog`), veiller à
  enrichir `@bingelog/shared` si nécessaire (nouveaux enums, types métier).
- Code review : s'assurer que `account/domain/**/*.ts` n'importe **jamais** de
  NestJS, Prisma, Express, ou frameworks.
- Documentation : ce pattern doit être rappelé dans l'onboarding des contributeurs.
