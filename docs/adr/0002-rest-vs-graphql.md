# ADR-0002 — API : REST versionnée plutôt que GraphQL

- **Statut** : Acceptée
- **Date** : 2026-07-05

## Contexte

`InitialPrompt.md` §9 laissait le style d'API ouvert (`⟨DÉCISION⟩`) entre REST
versionnée et GraphQL.

## Décision

**REST versionnée (`/api/v1`)**, contrats typés et validés via Zod, erreurs
normalisées RFC 7807 (`application/problem+json`), documentation OpenAPI générée.

## Justification

- **Forme des données stable et prévisible** : le domaine (bibliothèque, progression,
  listes, stats) a des formes de ressources assez fixes ; on ne cherche pas à
  résoudre un problème de sur/sous-fetching complexe qui justifierait GraphQL. Le
  premier vrai risque de sur-fetching (fiches série avec saisons/épisodes imbriqués)
  se traite très bien avec des endpoints REST dédiés et de la pagination.
- **Outillage plus simple pour la priorité n°1 du projet (l'import GDPR)** : l'upload
  de fichier, le suivi de progression et l'Idempotency-Key sur les opérations de
  mutation en lot sont des patterns REST/HTTP standards (multipart, en-têtes
  personnalisés, codes de statut). Les reproduire proprement en GraphQL (upload,
  souscriptions de progression) demande plus de plomberie que le bénéfice n'en
  justifie ici.
- **RFC 7807 s'applique nativement à REST** (codes de statut HTTP + corps
  `problem+json`) ; GraphQL a son propre modèle d'erreurs (toujours HTTP 200 + tableau
  `errors`), moins aligné avec l'exigence explicite du brief.
- **Cache HTTP standard** (ETag déjà en place sur `/health`, voir la vérification
  manuelle de M0) directement exploitable par le Service Worker Workbox du PWA
  (stratégies stale-while-revalidate / network-first) — un des axes clés du cahier
  des charges PWA (§11).
- **Moins de surface d'attaque** pour un projet mené par un agent de codage : pas de
  requêtes arbitraires côté client à valider/limiter (profondeur de requête, coût de
  résolveur), qui est une source connue de vulnérabilités GraphQL mal configurées.

## Compromis acceptés

- Pas de sélection de champs à la carte côté client : si un écran a besoin d'un
  sous-ensemble de champs très spécifique, il faudra soit accepter le sur-fetching
  raisonnable, soit créer un endpoint dédié.
- Agrégations multi-ressources (ex. tableau de bord) demanderont des endpoints
  composites explicites plutôt qu'une requête GraphQL unique.

## Alternatives rejetées

- **GraphQL** : pertinent si de multiples clients hétérogènes (mobile natif, TV,
  extensions tierces) avaient des besoins de données très différents dès le départ ;
  ce n'est pas le cas ici (un seul client web/PWA, packagé plus tard via Capacitor
  avec les mêmes besoins de données).
