# Schéma de l'export GDPR — placeholder

> **Ce document est volontairement vide de tout schéma.** `InitialPrompt.md` §5 est
> explicite : _« Ne pas coder l'import contre un schéma supposé : le construire contre
> les fichiers réels fournis. »_ Aucun export GDPR réel n'a encore été fourni ni
> inspecté à ce stade (M0). Documenter ici un schéma inventé serait exactement l'erreur
> que cette clause interdit.

## Ce qui est déjà su (sans inspection de fichier)

Uniquement ce que `InitialPrompt.md` §5 décrit du format, en tant que contexte, pas
comme schéma de colonnes :

- L'export est un dossier/zip, potentiellement protégé par mot de passe.
- Le format récent consolide les données dans un fichier
  `tracking-prod-records-v2.csv`.
- D'anciens exports contiennent plusieurs CSV séparés (séries, films, épisodes vus,
  follows, notes…).

Rien de plus n'est présumé : ni noms de colonnes, ni encodage, ni volumétrie, ni règles
de correspondance TMDB/TVDB/IMDB.

## Ce que ce document contiendra une fois l'export réel disponible (M1 — Phase 0)

1. **Inventaire des fichiers** : liste exhaustive des fichiers du dossier/zip fourni.
2. **Profil de chaque CSV** : colonnes réelles, types observés, exemples de valeurs,
   taux de remplissage/valeurs manquantes, encodage constaté.
3. **Table de correspondance** fichier/colonne source → modèle interne
   (`apps/api/prisma/schema.prisma`), pour le format v2 consolidé **et** pour les
   formats hérités multi-fichiers.
4. **Cas limites observés** : caractères spéciaux, lignes malformées, doublons,
   entrées non résolvables en métadonnées TMDB.

## Comment déclencher la mise à jour de ce document

Dès réception d'un export GDPR réel (anonymisé ou non), l'étape _Phase 0_ de M1
(`InitialPrompt.md` §16) consiste à décompresser et profiler ces fichiers, puis à
remplacer ce placeholder par le schéma réellement constaté — avant d'écrire la moindre
ligne de code de mapping/import.
