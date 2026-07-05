# ADR-0006 — Politique RGPD soft-delete & unicité email

- **Statut** : Recommandée (implémentation prévue ultérieurement)
- **Date** : 2026-07-05

## Contexte

La table `User` implémente un soft-delete via la colonne `deletedAt : DateTime | null`.
Cependant, l'email est défini avec une contrainte `@unique` au niveau du schéma Prisma,
et la méthode `findByEmail` filtre explicitement `WHERE deletedAt IS NULL`.

**Problème** : Si un utilisateur supprime son compte (soft-delete, `deletedAt != null`),
et souhaite se réinscrire ultérieurement avec le même email, la contrainte unique
bloque la création d'un nouveau compte — Prisma retourne une erreur `EmailAlreadyExistsError`
(code `P2002`).

Cette situation viole le **droit à l'oubli** (RGPD Art. 17) : bien que les données
historiques (import audit trail) soient conservées pour la traçabilité, l'email personnel
ne doit pas « persister » après suppression de compte. L'utilisateur a le droit de
réutiliser son email pour un nouveau compte.

## Décision

### 1. Anonymiser l'email au soft-delete (solution cible)

**Choix** : Lors de la suppression d'un compte (soft-delete), l'email doit être
anonymisé. Au lieu de persister l'adresse email réelle, elle est remplacée par une
valeur anonyme : `deleted-<UUID>@anonymized.local`.

**Justification** :

- **Droit à l'oubli** : l'email réel disparaît du système (remplacé par une valeur
  anonyme). Aucun futur client ne peut deviner l'email réel en fouillant la base.
- **Déverrouille la réinscription** : l'email réel est libéré. Le même utilisateur (ou
  un autre) peut créer un nouveau compte avec ce mail.
- **Traçabilité historique préservée** : les références historiques (import jobs,
  logs) pointent toujours vers l'User supprimé (via son UUID primaire), mais l'identité
  personnelle (email) n'est plus stockée.
- **Minimisation RGPD** : on applique le principe de minimisation des données
  (stocker le minimum nécessaire). Après suppression, seule la métadonnée structurelle
  (userId, timestamps) est conservée ; le PII (email) disparaît.

### 2. Implémentation prévue

**Approche** :
- Lors du logout ou de l'appel à une future route `/auth/delete-account`, remplacer
  `user.email` par `deleted-<user.id>@anonymized.local` avant de poser `deletedAt`.
- La contrainte `@unique` reste inchangée au schéma Prisma (appliquée à l'attribut
  `email` global).
- La requête `findByEmail(email)` continue de filtrer `deletedAt: null` — elle ne
  trouvera jamais les comptes supprimés (qui ont un email anonyme différent).

**Migration** :
- Pour les comptes supprimés dans le passé (avant implémentation de cette ADR), une
  migration de données unique remplacera rétroactivement les emails non-anonymisés par
  des valeurs anonymes.

### 3. Cas limites

**Doublons temporaires** : Entre la suppression d'un compte (email → anonyme) et la
création d'un nouveau, il n'y a pas de conflit puisque le nouvel email est différent
(l'email réel est libre).

**Vérification du compte existant** : La route `POST /auth/register` continue à
valider via `findByEmail(email, { where: { deletedAt: null } })` — elle ne verra
jamais les comptes supprimés (qui ont un email anonymisé).

## Alternatives rejetées

### Indice unique partiel (WHERE deleted_at IS NULL)

```sql
CREATE UNIQUE INDEX idx_user_email_not_deleted 
  ON users(email) WHERE deleted_at IS NULL;
```

**Avantage** : plus simple à implémenter (une seule ligne SQL ; pas de migration de
données passées).

**Désavantage** : l'email réel reste stocké en base dans les lignes soft-deleted.
Cela viole le droit à l'oubli RGPD : bien que le compte ne soit plus « actif », la
PII demeure accessible (audit de la table, snapshots, exports). Un responsable de
traitement ne peut pas affirmer que l'email personnel a été effacé.

**Verdict** : Rejeté. Bien que techniquement viable, cela compromet la conformité RGPD.

### Soft-delete dur (suppression physique)

**Avantage** : l'email disparaît immédiatement.

**Désavantage** : la traçabilité historique (import jobs, logs structurés) devient
orpheline ou doit être dénormalisée. Cela complique l'audit. De plus, les imports
futurs du même utilisateur (nouveau compte, même email) seraient déconnecter des
imports passés.

**Verdict** : Rejeté. Compromet la traçabilité métier.

### Conservation de l'email + lookup via userId uniquement

**Avantage** : aucune migration de données ; très simple.

**Désavantage** : toujours une violation RGPD. L'utilisateur a le droit d'oublier
son email ; on ne peut pas le conserver.

**Verdict** : Rejeté.

## Impact

- **Code métier** : les use-cases de suppression doivent appeler une nouvelle fonction
  `anonymizeEmail()` ou `deleteAccount()` qui gère l'anonymisation.
- **Migration Prisma** : une nouvelle migration va créer la colonne anonymisée dans les
  registres passés.
- **Tests** : vérifier qu'un email anonyme ne peut pas être utilisé pour login/register.

## Dépendances

- Cette ADR s'applique dès qu'une route de suppression de compte est implémentée
  (prévue post-M0, détail à confirmer dans le plan d'itération).
