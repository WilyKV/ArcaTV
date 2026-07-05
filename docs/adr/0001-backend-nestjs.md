# ADR-0001 — Backend : NestJS + TypeScript + Prisma + PostgreSQL

- **Statut** : Acceptée
- **Date** : 2026-07-05

## Contexte

`InitialPrompt.md` §6 laissait le backend ouvert (`⟨DÉCISION⟩`) entre deux options
jugées équivalentes par le commanditaire :

1. NestJS + TypeScript + Prisma + PostgreSQL (défaut opinionné du brief).
2. Symfony 7 + API Platform + Doctrine + PostgreSQL (alternative maîtrisée par le
   commanditaire).

## Décision

**NestJS + TypeScript strict + Prisma + PostgreSQL.**

## Justification

- **Typage bout-en-bout** : `packages/shared` (contrats Zod, enums, DTOs) est
  consommé tel quel par l'API et par le Web sans étape de génération de code ni de
  synchronisation manuelle entre deux langages. Avec Symfony, ce même contrat aurait
  dû être dupliqué (PHP côté API, TypeScript côté Web) ou généré via un outil tiers
  (ex. schéma OpenAPI → client TS), ce qui ajoute une étape de build et un risque de
  dérive.
- **Une seule stack de langage** sur l'ensemble du produit (TypeScript partout,
  y compris l'outillage : ESLint, Prettier, scripts). Réduit la charge cognitive pour
  un projet mené par un agent de codage et facilite la revue de code humaine.
- **Prisma** : migrations versionnées et réversibles, client généré typé, modèle
  déclaratif proche de ce qu'on écrirait avec Doctrine, sans la verbosité des
  annotations/attributs PHP.
- **NestJS** structure nativement les modules par bounded context (`@Module`), ce qui
  correspond directement au découpage `import` / `catalog` / `tracking` / `lists` /
  `stats` / `account-auth` prévu en §7 — pas besoin de réinventer une organisation de
  dossiers.
- **Écosystème PWA/TMDB** : les bibliothèques utilisées (TMDB clients non-officiels,
  Workbox, TanStack) sont toutes JS/TS ; rester dans un seul écosystème de paquets
  simplifie l'audit de sécurité et les mises à jour de dépendances (un seul
  `pnpm audit`, une seule chaîne de CI).

## Compromis acceptés

- L'équipe (agent + relecteur humain) doit maîtriser NestJS spécifiquement (decorators,
  injection de dépendances, cycle de vie des modules) plutôt que Symfony, potentiellement
  déjà mieux connu du commanditaire — ce coût d'apprentissage est jugé inférieur au
  bénéfice du typage partagé.
- Prisma impose un détour manuel (SQL ajouté à la main dans les migrations) pour les
  contraintes `CHECK` arbitraires (voir `docs/architecture.md` §4) — accepté comme un
  détail d'implémentation mineur, documenté à chaque occurrence.

## Alternatives rejetées

- **Symfony + API Platform + Doctrine** : viable et maîtrisée par le commanditaire,
  mais casse le typage bout-en-bout et duplique la maintenance d'outillage
  (linters, CI, Docker) sur deux écosystèmes de langage pour un seul produit.
