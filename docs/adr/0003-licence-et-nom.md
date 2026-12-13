# ADR-0003 — Licence AGPL-3.0 et nom du projet « ArcaTV »

- **Statut** : Acceptée
- **Date** : 2026-07-05

## Contexte

`InitialPrompt.md` §3 pose deux contraintes bloquantes et laisse deux décisions
ouvertes :

1. Le nom de l'application doit être original — **aucune mention de « TV Time »**
   dans l'UI, les stores ou les assets, sauf la phrase factuelle autorisée
   (« importez votre historique depuis un fichier d'export »).
2. La licence du projet est ouverte (`⟨DÉCISION: privée / ou open-source
(ex. AGPL-3.0)⟩`).

## Décision

- **Nom** : **ArcaTV** (du latin *arca* — arche, coffre, sanctuaire — et de « TV » :
  l'arche qui préserve tes données de visionnage). Nom de code utilisé de bout en bout
  dans le dépôt : paquets `@arcatv/*`, projet `docker-compose` `arcatv`, manifest
  PWA (`name`/`short_name`).
- **Licence** : **AGPL-3.0-only** (voir `LICENSE` à la racine).

## Justification

### Nom

- Ne réutilise ni le nom, ni la marque, ni aucun terme distinctif de « TV Time » —
  satisfait la contrainte légale bloquante du §3.
- *Arca* (arche/coffre/sanctuaire en latin) évoque le refuge où sont mises à l'abri
  les données de visionnage, sauvées du naufrage de la fermeture de TV Time —
  une proposition de valeur explicite sans dépendre d'une référence à un
  concurrent ou à une propriété intellectuelle tierce.
- Disponible comme préfixe de paquet npm (`@arcatv/*`) sans collision apparente au
  moment de la rédaction de cet ADR.
- Nom court, prononçable, transposable tel quel en anglais et en français — cohérent
  avec l'exigence i18n FR/EN dès le départ (§12).

### Licence AGPL-3.0

- Le projet n'a, à ce stade, aucune contrainte commerciale ou d'investisseur qui
  imposerait une licence propriétaire ; un choix open-source est donc possible sans
  compromis business identifié.
- **AGPL-3.0** ferme spécifiquement la faille de la GPL classique pour les services
  web (le « SaaS loophole ») : quiconque fait tourner une version modifiée de
  ArcaTV comme service réseau doit republier ses modifications. Pertinent ici car
  l'application est justement pensée comme un service hébergé (PWA + API), pas
  seulement comme un binaire distribué.
- Cohérent avec l'esprit du projet : reconstruire, en original, une fonctionnalité
  qu'un service propriétaire a cessé de maintenir/fermé (TV Time) — l'AGPL garantit
  que ArcaTV (ou ses forks) ne pourra pas se refermer de la même façon sans que la
  communauté puisse reprendre le code.
- N'empêche pas une exploitation commerciale ultérieure du service hébergé par ses
  auteurs (l'AGPL contraint la redistribution du code modifié, pas l'exploitation
  commerciale du service lui-même).

## Compromis acceptés

- L'AGPL-3.0 décourage certaines intégrations par des tiers qui ne veulent pas
  publier leurs modifications (ex. un hébergeur commercial tiers forkant le projet) —
  jugé acceptable, voire souhaitable, pour un projet de cette nature.
- Toute dépendance tierce ajoutée au projet doit rester compatible AGPL-3.0 (vérifier
  la licence de chaque nouvelle dépendance avant ajout, en particulier pour les
  bibliothèques clientes TMDB/TheTVDB et les futurs plugins Capacitor).

## Alternatives rejetées

- **Licence privée/propriétaire** : pas de raison business identifiée à ce stade pour
  fermer le code ; réévaluable plus tard si un modèle commercial l'exigeait
  (changement de licence toujours possible pour du code dont on détient les droits).
- **MIT/Apache-2.0** : plus permissives, mais n'empêchent pas un tiers de fermer un
  fork hébergé en SaaS sans reverser ses modifications — moins aligné avec l'intention
  du projet.
