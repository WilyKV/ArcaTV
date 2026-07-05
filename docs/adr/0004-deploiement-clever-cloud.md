# ADR-0004 — Déploiement cible : Clever Cloud

- **Statut** : Acceptée
- **Date** : 2026-07-05

## Contexte

`InitialPrompt.md` §13 propose Clever Cloud comme cible de déploiement
(« souveraineté FR, faible ops ») marquée `⟨DÉCISION⟩`, à confirmer.

## Décision

**Clever Cloud** comme cible de déploiement pour les environnements staging/production,
avec Docker (images déjà multi-stage, non-root — voir `apps/api/Dockerfile` et
`apps/web/Dockerfile`) et migrations Prisma automatisées et réversibles comme étape de
release explicite.

## Justification

- **Souveraineté des données** : hébergeur français, pertinent pour un produit qui
  traite des données personnelles d'utilisateurs européens (historique de visionnage)
  et vise la conformité RGPD by design (§10) — simplifie les réponses aux questions de
  localisation des données.
- **Faible charge opérationnelle** : PaaS avec PostgreSQL managé, scaling basique et
  déploiement Git/Docker natif — cohérent avec un projet mené en solo/petite équipe où
  le temps d'ops doit rester minimal comparé à une plateforme Kubernetes auto-gérée.
- **Compatibilité directe avec les artefacts déjà produits** : les Dockerfiles
  multi-stage écrits pour le développement local (`docker-compose.yml`) sont du
  Docker standard, réutilisables tels quels sur Clever Cloud (déploiement par image
  Docker), sans réécriture spécifique à la plateforme.
- **Coût prévisible** pour un produit encore sans revenu confirmé au stade M0.

## Compromis acceptés

- Moins de contrôle fin que sur une infrastructure auto-gérée (Kubernetes, VMs
  brutes) — accepté en échange de la réduction d'ops.
- Migration future vers un autre hébergeur (auto-hébergement, autre PaaS) reste
  possible sans réécriture applicative grâce à Docker standard, mais demandera de
  revalider les specifics de la plateforme cible (variables d'env, health checks,
  volumes).

## Alternatives rejetées

- **VPS auto-géré** : plus de contrôle mais toute la charge d'ops (sécurité OS,
  mises à jour, monitoring bas niveau) retombe sur l'équipe — disproportionné pour ce
  stade du projet.
- **Hyperscalers (AWS/GCP/Azure)** : puissants mais complexité et coût d'entrée plus
  élevés que nécessaire pour ce produit à ce stade ; question de souveraineté des
  données moins immédiate à trancher.

## Notes de suivi

Cet ADR fixe l'intention de déploiement ; la configuration effective (variables
d'environnement par environnement, pipeline de déploiement Clever Cloud, stratégie de
migration en production) sera détaillée quand le projet atteindra un stade
déployable (au-delà de M0 — voir `InitialPrompt.md` §16).
