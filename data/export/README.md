# Zone de dépôt de l'export GDPR TV Time

Dépose ici ton export GDPR officiel TV Time (le .zip, le dossier décompressé,
ou les CSV) pour lancer la **Phase 0** du module d'import (M1).

- Formats attendus : `tracking-prod-records-v2.csv` (export récent consolidé)
  et/ou les CSV hérités multi-fichiers (séries, films, épisodes vus, follows, notes…).
- Anonymisé ou non, peu importe pour le profilage.
- ⚠️ Le contenu de ce dossier est **git-ignoré** (données personnelles) —
  seul ce README est versionné. Rien ne sera commité.

Une fois les fichiers déposés : profilage des colonnes réelles →
`docs/import-schema.md` → proposition d'archi/tickets → validation → implémentation M1 (TDD).
