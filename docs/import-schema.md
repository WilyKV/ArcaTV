# Schéma de l'export GDPR TV Time — Phase 0 (inspection réelle)

> **Ce document décrit le schéma RÉEL constaté lors de l'inspection de l'export GDPR TV Time d'un utilisateur (juillet 2026).** Il reflète la structure, les colonnes, les types et les volumétries observées. Conforme à `InitialPrompt.md` §5 : construit contre les fichiers réels fournis, pas contre un schéma supposé.

**Date d'inspection** : 2026-07-09  
**Dossier analysé** : `./data/export/`  
**Volumétrie** : ~40 fichiers CSV (2,1 Mo total), chacun accompagné d'un artefact Windows `*.csv:Zone.Identifier` (77 octets, à ignorer)

---

## 1. Inventaire des fichiers

### 1.1 Fichiers pertinents pour l'import (suivi utilisateur)

| Fichier | Lignes | Rôle | Statut |
|---------|--------|------|--------|
| `tracking-prod-records-v2.csv` | 7 350 | Historique polymorphe (épisodes vus, séries suivies, statistiques) | ✅ Primaire |
| `tracking-prod-records.csv` | 345 | Films suivis/vus (format hérité) | ✅ Secondaire |
| `followed_tv_show.csv` | 153 | Séries suivies (métadonnées, notifications, dossiers) | ✅ Complémentaire |
| `user_tv_show_data.csv` | 187 | État séries : suivi, **favoris**, compteur d'épisodes | ✅ Critique (favoris) |
| `show_seen_episode_latest.csv` | 20 | Dernier épisode vu par série | ℹ️ Complémentaire |
| `followed_tv_show_source.csv` | 17 | Provenance d'un follow (onboarding, recherche…) | ℹ️ Métadonnée mineure |
| `ratings-3-prod-episode_votes.csv` | 2 | Notes d'épisodes | ℹ️ Rare |
| `ratings-live-votes.csv` | 2 | Notes de films | ℹ️ Rare |
| `lists-prod-lists.csv` | 3 | Listes utilisateur (Go-map sérialisé) | ⚠️ Complexe |
| `recommendations-prod-user-shows.csv` | 1 | Fallback : liste d'ids TVDB séries vues | ℹ️ Fallback |
| `where-to-watch-prod-table.csv` | 4 | Plateformes de streaming (Go-map) | ℹ️ Métadonnée |
| `comments-prod-comments.csv` | 7 | Marqueurs d'accusé de lecture (pas de texte) | ℹ️ Non-pertinent |

### 1.2 Fichiers hors-scope (non importés)

**Principe RGPD appliqué** : minimisation — données sensibles ou techniques non pertinentes pour la reconstruction du suivi utilisateur.

| Catégorie | Fichiers | Raison |
|-----------|----------|--------|
| **Identité/Auth** | `user.csv`, `user_personal_data.csv`, `user_social_data.csv`, `auth-prod-login.csv`, `refresh_token.csv` | PII (noms, emails, mots de passe), données de connexion |
| **Appareils/IP** | `ip_address.csv`, `ad_identifier.csv`, `_appsflyer_ids.csv`, `_user_creation_ip.csv`, `device_data.csv`, `device_token.csv`, `user_device.csv`, `installed_app.csv`, `install_tracking.csv` | Données de tracking technique, adresses IP, identifiants de campagne |
| **Notifications** | `notifications-prod-notifications.csv` | Historique d'alertes push (hors suivi de contenu) |
| **Webhooks/Stats** | `webhook_data.csv`, `stats-prod-cache.csv` | Données systèmes, cachés |
| **Préférences/Badges** | `user_setting.csv`, `user_badge.csv`, `user_statistics.csv`, `user_connection.csv` | Paramètres comptes, réalisations (non-critiques) |
| **Demandes GDPR** | `gdpr_requests.csv` | Historique de demandes de suppression |
| **Autres** | `show_addiction_score.csv`, `show_character_episode_vote.csv`, `recommendations-prod-user-scores.csv` | Données dérivées, scoring propriétaire |

---

## 2. Fait structurant : Identifiants et résolution des médias

### 2.1 Séries et épisodes : identifiés par **TheTVDB**

Les séries et leurs épisodes sont chaînés par des **IDs TheTVDB** :
- **Séries** : colonne `s_id` / `tv_show_id` = ID TheTVDB
- **Épisodes** : colonne `ep_id` / `episode_id` = ID TheTVDB

**Exemple (anonymisé)** :
```
s_id=100001, series_name="Série Exemple 1"
episode_id=500001, season=2, episode=13
```

### 2.2 Films : identifiés par **titre + UUID interne TV Time**

Les films ne possèdent **pas** d'ID TVDB/TMDB dans l'export. Identifiants disponibles :
- `movie_name` : titre (ex. "Titre du Film")
- `uuid` : UUID interne TV Time (non réutilisable en dehors)

**Exemple (anonymisé)** :
```
movie_name="Film Exemple", uuid="dddddddd-dddd-dddd-dddd-dddddddddddd"
```

### 2.3 Stratégie de résolution

| Médium | Identifiant source | Résolution | API TMDB |
|--------|-------------------|----------|----------|
| **Série/Épisode** | ID TheTVDB (`s_id`, `ep_id`) | Direct via `/find` (external_id=`tvdb_id`, external_source=`tvdb`) | ✅ Supporté |
| **Film** | Titre + UUID interne | **Par titre uniquement** (sans année=ambiguité) | ⚠️ Fragile |

**Conséquence** : films sont moins fiables à résoudre → rapport de non-résolution requis (§5 `InitialPrompt.md`).

---

## 3. Fichiers pertinents : profil détaillé

### 3.1 `tracking-prod-records-v2.csv` — Historique polymorphe (7 350 lignes)

**Structure** : Ce fichier est polymorphe. Le préfixe de la colonne `key` discrimine le type de ligne.

#### Colonnes (27 colonnes totales)

| Colonne | Type | Présence | Description |
|---------|------|----------|-------------|
| `user_id` | int64 | Toutes | Identifiant utilisateur TV Time |
| `key` | string | Toutes | Discriminant : `watch-episode-*`, `user-series-*`, ou `tracking-stats` |
| `created_at` | timestamp | Toutes | Format : `YYYY-MM-DD HH:MM:SS` (UTC) |
| `updated_at` | timestamp | Toutes | Format : `YYYY-MM-DD HH:MM:SS` (UTC) |
| `movie_watch_count` | int | Stats seulement | Compteur total films vus |
| `ep_watch_count` | int | Stats + séries | Compteur épisodes vus (pour la série / total) |
| `series_follow_count` | int | Stats seulement | Compteur total séries suivies |
| `total_series_runtime` | int | Stats seulement | Runtime cumulatif séries (secondes) |
| `total_movies_runtime` | int | Stats seulement | Runtime cumulatif films (secondes) |
| `s_id` | int | Watch + séries | ID TheTVDB de la série |
| `series_name` | string | Watch + séries | Nom de la série |
| `uuid` | string | Séries seulement | UUID interne TV Time (clé de suivi) |
| `is_followed` | boolean | Séries seulement | `true` = série suivie ; `false` = non pertinent (ici : toutes `true`) |
| `is_archived` | boolean | Séries seulement | `true` = série archivée ; ici toutes `false` |
| `is_for_later` | boolean | Séries seulement | `true` = watchlist ; ici toutes `false` |
| `followed_at` | int64 | Séries seulement | Epoch microsecondes (ex. `1745265434146011`) |
| `most_recent_ep_watched` | string | Séries seulement | **Go-map sérialisé** (format Go-lang) : `map[ep_id:... ep_no:... s_no:... watch_date:...]` |
| `s_no` | int | Watch seulement | Numéro de saison |
| `season_number` | int | Watch seulement | Numéro de saison (alias `s_no`) |
| `ep_no` | int | Watch seulement | Numéro d'épisode |
| `episode_number` | int | Watch seulement | Numéro d'épisode (alias `ep_no`) |
| `ep_id` | int | Watch seulement | ID TheTVDB épisode |
| `episode_id` | int | Watch seulement | ID TheTVDB épisode (alias `ep_id`) |
| `runtime` | int | Watch seulement | Durée épisode (secondes) |
| `is_unitary` | boolean | Watch seulement | `true` = spécial ou format non-standard ; `false` = épisode régulier |
| `bulk_type` | string | Watch seulement | Type d'import/bulk : `fill-previous`, etc. (métadonnée technique) |
| `gsi` | string | Certaines | Clé globale secondaire (DynamoDB) — non utilisé pour l'import |

#### Sous-type 1 : Épisodes vus (`key` = `watch-episode-{showUuid}-{episodeUuid}`)

**Volumétrie** : 7 161 lignes  
**Sens** : Historique des épisodes vus par l'utilisateur.

**Colonnes utiles** :
- `created_at` : date/heure de visionnage (UTC)
- `s_id`, `series_name` : référence série
- `season_number`, `episode_number` : position dans la série
- `episode_id` : ID TheTVDB épisode
- `runtime` : durée (secondes)
- `is_unitary` : format spécial ?
- `bulk_type` : source/contexte du suivi

**Exemple (anonymisé)** :
```
user_id=99999999
key=watch-episode-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb
created_at=2022-08-15 13:48:53
s_id=100002
series_name=Série Exemple A
season_number=2
episode_number=13
episode_id=500001
runtime=3360
is_unitary=false
bulk_type=fill-previous
```

#### Sous-type 2 : Séries suivies (`key` = `user-series-{uuid}`)

**Volumétrie** : 188 lignes  
**Sens** : État de suivi des séries (suivie, archivée, watchlist).

**Colonnes utiles** :
- `s_id`, `series_name` : référence série
- `uuid` : clé de suivi interne
- `is_followed` : `true` (ici toutes suivies)
- `is_archived` : `false` (ici aucune archivée)
- `is_for_later` : `false` (ici aucune en watchlist)
- `followed_at` : epoch microsecondes (quand suivi)
- `ep_watch_count` : nombre d'épisodes vus de cette série
- `most_recent_ep_watched` : **Go-map** (voir cas limites)

**Exemple (anonymisé)** :
```
user_id=99999999
key=user-series-cccccccc-cccc-cccc-cccc-cccccccccccc
s_id=100001
series_name=Série Exemple B
uuid=cccccccc-cccc-cccc-cccc-cccccccccccc
is_followed=true
is_archived=false
is_for_later=false
followed_at=1745265434146011
ep_watch_count=42
```

#### Sous-type 3 : Statistiques globales (`key` = `tracking-stats`)

**Volumétrie** : 1 ligne  
**Sens** : Agrégats globaux (NON importé — données statistiques, pas du contenu).

---

### 3.2 `tracking-prod-records.csv` — Films (format hérité, 345 lignes)

**Structure** : CSV plat des films suivis/vus. Première ligne est un agrégat (`watch_count`=volume total).

#### Colonnes principales

| Colonne | Type | Description |
|---------|------|-------------|
| `watch_count` | int | Nombre de visionnages de ce film |
| `watches` | string | **Liste d'UUIDs** (séparés par espaces) : UUIDs de chaque visionnage |
| `user_id` | int64 | Identifiant utilisateur |
| `movie_name` | string | Titre du film |
| `uuid` | string | UUID interne TV Time (clé de suivi) |
| `rewatch_count` | int | Nombre de revoir (redondant avec `watch_count`?) |
| `runtime` | int | Durée (secondes) |
| `type` | string | Type : `follow`, `list`, etc. |
| `release_date` | date | Date de sortie (si disponible) |
| `country` | string | Pays de production (si disponible) |
| `created_at` | timestamp | Date de création de l'enregistrement |
| `updated_at` | timestamp | Dernière mise à jour |
| (+ 8 colonnes de métadonnées / clés de partitionnement DynamoDB) | | Hors-scope |

**Exemple (anonymisé)** :
```
movie_name=Film Exemple 1
uuid=dddddddd-dddd-dddd-dddd-dddddddddddd
watch_count=3
rewatch_count=3
type=follow
runtime=7200
release_date=2022-01-15
```

---

### 3.3 `followed_tv_show.csv` — Séries suivies (153 lignes)

**Rôle** : Complément/validation des `user-series` de v2. Métadonnées de suivi (notifications, dossiers).

#### Colonnes principales

| Colonne | Type | Description |
|---------|------|-------------|
| `tv_show_id` | int | ID TheTVDB |
| `tv_show_name` | string | Nom série |
| `user_id` | int64 | Utilisateur |
| `created_at` | timestamp | Date de suivi |
| `updated_at` | timestamp | Dernière mise à jour |
| `active` | int | `1` = actif, `0` = inactif |
| `archived` | int | `1` = archivée, `0` = active |
| `diffusion` | string | Type diffusion : `original`, `repeat`, etc. |
| `folder_id` | int | Clé dossier utilisateur (optionnel) |
| `notification_type` | int | Type notification : 1, 2, 3 (signification TV Time) |
| `notification_offset` | int | Décalage notification (minutes?) |

**Exemple (anonymisé)** :
```
tv_show_id=100003
tv_show_name=Série Exemple C
active=1
archived=0
diffusion=original
notification_type=2
notification_offset=1440
```

---

### 3.4 `user_tv_show_data.csv` — État séries (187 lignes)

**Rôle** : **Source des favoris séries + compteur d'épisodes**. Critique pour la migration.

#### Colonnes

| Colonne | Type | Description |
|---------|------|-------------|
| `user_id` | int64 | Utilisateur |
| `tv_show_id` | int | ID TheTVDB |
| `tv_show_name` | string | Nom série |
| `is_followed` | int | `1` = suivi, `0` = non suivi |
| **`is_favorited`** | int | **`1` = favori, `0` = non favori** → **Source des Favorites** |
| `nb_episodes_seen` | int | Nombre d'épisodes vus (compteur) |

**Exemple (anonymisé)** :
```
tv_show_id=100003
tv_show_name=Série Exemple C
is_followed=1
is_favorited=1
nb_episodes_seen=42
```

---

### 3.5 `show_seen_episode_latest.csv` — Dernier épisode par série (20 lignes)

**Rôle** : Complémentaire. Identifie le dernier épisode vu de chaque série.

#### Colonnes

| Colonne | Type | Description |
|--------|------|-------------|
| `user_id` | int64 | Utilisateur |
| `tv_show_id` | int | ID TheTVDB |
| `tv_show_name` | string | Nom série |
| `episode_id` | int | ID TheTVDB dernier épisode |
| `created_at` | timestamp | Date |
| `updated_at` | timestamp | Dernière mise à jour |

**Remarque** : Pas l'historique complet (qui est dans `tracking-prod-records-v2.csv`), juste le dernier.

---

### 3.6 `followed_tv_show_source.csv` — Provenance des follows (17 lignes)

**Rôle** : Métadonnée mineure. D'où venait le follow (onboarding, recherche, etc.).

#### Colonnes

| Colonne | Type | Description |
|--------|------|-------------|
| `user_id` | int64 | Utilisateur |
| `tv_show_id` | int | ID TheTVDB |
| `tv_show_name` | string | Nom série |
| `source` | string | Source : `onboarding`, `search`, `recommendation`, etc. |
| `created_at` | timestamp | Date du follow |
| `updated_at` | timestamp | Dernière mise à jour |

---

### 3.7 `ratings-3-prod-episode_votes.csv` — Notes d'épisodes (2 lignes)

**Rôle** : Notes d'épisodes. Format sérialisé.

#### Colonnes

| Colonne | Type | Description |
|--------|------|-------------|
| `user_id` | int64 | Utilisateur |
| `episode_id` | int | ID TheTVDB |
| `series_name` | string | Nom série |
| `season_number` | int | Numéro saison |
| `episode_number` | int | Numéro épisode |
| `vote_key` | string | Format : `{episode_id}-{user_id}-{score}` → **score = dernier segment** |

**Exemple (anonymisé)** :
```
episode_id=700001
vote_key=700001-99999999-3
→ score=3 (sur échelle à confirmer)
```

---

### 3.8 `ratings-live-votes.csv` — Notes de films (2 lignes)

**Rôle** : Notes de films. Format sérialisé identique.

#### Colonnes

| Colonne | Type | Description |
|--------|------|-------------|
| `user_id` | int64 | Utilisateur |
| `uuid` | string | UUID interne TV Time (film) |
| `movie_name` | string | Titre film |
| `episode_id` | int | Toujours `0` pour les films |
| `vote_key` | string | Format : `{uuid}-{user_id}-{score}` → **score = dernier segment** |

---

### 3.9 `lists-prod-lists.csv` — Listes utilisateur (3 lignes)

**Rôle** : Listes personnalisées. **Format Go-map sérialisé** (complexe/fragile).

#### Structure

Colonne `lists` : array de Go-maps sérialisés.

**Exemple (anonymisé)**:
```
map[
  created_at:1.658801606e+09
  name:Liste Exemple
  type:list
  posters:[
    https://artworks.thetvdb.com/banners/v4/movie/100004/posters/...
    https://artworks.thetvdb.com/banners/v4/movie/100005/posters/...
  ]
  fanart:[...]
  is_public:false
  updated_at:1.658801606e+09
]
```

**Cas limites** :
- Format non-CSV standard (chaîne sérialisée Go) → parsing fragile
- Référence aux items via URLs d'artwork (extraction d'IDs TVDB depuis URLs) → parsing supplémentaire
- Non critique pour M1 → best-effort, ne pas faire échouer l'import

---

### 3.10 `recommendations-prod-user-shows.csv` — Fallback séries (1 ligne)

**Rôle** : Fallback/validation. Liste d'IDs TVDB séries vues.

#### Structure

Colonne `watched_show_ids` : array d'IDs TVDB séries, format `[100006 100007 100008 ...]` (space-separated).

**Utilité** : Validation ou fallback si `tracking-prod-records-v2.csv` incomplète.

---

### 3.11 `where-to-watch-prod-table.csv` — Plateformes streaming (4 lignes)

**Rôle** : Métadonnée technique. Préférences de plateforme (Netflix, etc.). Format **Go-map complexe**.

**Utilité pour l'import** : Aucune (données d'affichage UI).

---

### 3.12 `comments-prod-comments.csv` — Accusés de lecture (7 lignes)

**Rôle** : Marqueurs techniques, pas des notes textuelles.

#### Colonnes

| Colonne | Type | Description |
|--------|------|-------------|
| `user_id` | int64 | Utilisateur |
| `entity_uuid` | string | UUID film/série |
| `movie_name` | string | Titre entité |
| `sort_key` | string | Format : `user-read-{user_id}` → marqueur d'accusé de lecture |
| `last_read` | int64 | Epoch microsecondes (quand vu) |
| `expires_at` | int64 | Epoch expiration (TTL) |

**Utilité pour l'import** : Aucune (métadonnée système).

---

## 4. Table de correspondance : source → modèle interne

Mapping vers le schéma Prisma (`apps/api/prisma/schema.prisma`).

| Entité interne | Fichier source | Colonnes source | Logique |
|---|---|---|---|
| **TrackedItem** (show, WATCHING) | `tracking-prod-records-v2.csv` key=`user-series-*` | `s_id`, `series_name`, `uuid`, `is_followed`, `followed_at` | Résoudre `s_id` (TVDB) → TMDB via `/find` |
| **TrackedItem** (show, WATCHING) | `followed_tv_show.csv` | `tv_show_id`, `tv_show_name`, `created_at` | Validation/complément |
| **TrackedItem** (show, PLANNED) | `tracking-prod-records-v2.csv` key=`user-series-*` si `is_for_later=true` | `s_id`, `is_for_later=true` | ⚠️ Pas observé dans cet export |
| **TrackedItem** (show, ARCHIVED) | `followed_tv_show.csv` ou v2 si `archived=true` | `is_archived=true` | ⚠️ Pas observé dans cet export |
| **TrackedItem** (movie) | `tracking-prod-records.csv` type=`follow` | `movie_name`, `uuid`, `release_date` | Résoudre par **titre seul** (sans année) via TMDB /search |
| **EpisodeWatch** | `tracking-prod-records-v2.csv` key=`watch-episode-*` | `user_id`, `created_at` (watchedAt), `s_id` (resolve→TMDB), `season_number`, `episode_number` | Résoudre série TVDB→TMDB, puis ep par (s, e) |
| **Favorite** (show) | `user_tv_show_data.csv` | `tv_show_id`, `is_favorited=1` | Créer Favorite si `is_favorited=1` |
| **Rating** (episode) | `ratings-3-prod-episode_votes.csv` | `episode_id`, `vote_key` (extract score) | Mapper score TV Time → 1-10 interne |
| **Rating** (movie) | `ratings-live-votes.csv` | `uuid`, `vote_key` (extract score) | Mapper score TV Time → 1-10 interne |
| **List** + **ListItem** | `lists-prod-lists.csv` | Colonnes `lists` (Go-map), extraction des items | Best-effort parsing Go-map ; items par titre/TVDB |

---

## 5. Cas limites et décisions ouvertes

### 5.1 Champs Go-map sérialisés

**Fichiers concernés** :
- `tracking-prod-records-v2.csv` colonne `most_recent_ep_watched` (séries)
- `lists-prod-lists.csv` colonne `lists`
- `where-to-watch-prod-table.csv` colonnes de plateforme

**Format** : String sérialisé en notation Go-map (ex. `map[key1:val1 key2:val2 ...]`)

**Problème** : Format non-standard, parsing fragile face aux variantes de sérialisation.

**Stratégie** :
- ✅ Obligatoire : Parser `most_recent_ep_watched` pour valider le dernier épisode vu (fallback)
- ⚠️ Best-effort : Parser `lists` pour recréer les listes (ne pas faire échouer tout l'import)
- ⚠️ Ignorer : Plateforme streaming (non critique pour M1)

### 5.2 Résolution des films par titre

**Problème** : Aucun ID TMDB/TVDB dans l'export → résolution par titre uniquement.

**Risques** :
- Homonymes (ex. "Titre Commun 1999" vs "Titre Commun 2023")
- Pas d'année en colonne séparée → titre peut être ambigu
- TMDB `/search/movie` retourne un array → choisir le meilleur match (heuristique de score)

**Stratégie** :
- Utiliser TMDB `/search/movie?query={title}` + popularité/vote_average pour choix du meilleur match
- Signaler chaque film non-résolu dans un rapport (conforme à §5 `InitialPrompt.md`)
- NE JAMAIS supprimer silencieusement un film non-résolu

### 5.3 Échelle de notation TV Time

**Observation** : Colonnes `vote_key` contiennent des scores (dernier segment), ex. `...-3` = score 3.

**Inconnues** :
- Échelle : 0-5 ? 1-10 ? 1-5 ?
- Valeurs observées : 3 (data limité)

**Action requise** : Confirmer l'échelle de notation TV Time avant implémentation du mapping vers l'échelle interne (1-10 supposée).

### 5.4 Dates et formats temporels

| Colonne | Format | Remarque |
|---------|--------|---------|
| `created_at`, `updated_at` (v2, followed_tv_show, etc.) | `YYYY-MM-DD HH:MM:SS` | UTC |
| `followed_at` (séries, v2) | Epoch **microsecondes** | Ex. `1745265434146011` |
| `watch_date` dans `most_recent_ep_watched` | Epoch float (scientifique) | Intra-Go-map, variable |
| `last_read` (comments) | Epoch microsecondes | Idem `followed_at` |

**Parsing** : Gérer les trois formats (String ISO, epoch, epoch micro) + conversion en `DateTime` interne.

### 5.5 Champs optionnels et valeurs manquantes

**Observations** :
- Beaucoup de colonnes vides selon le type de ligne (ex. `runtime` absent dans `user-series-*`)
- `folder_id` optionnel dans `followed_tv_show.csv`
- `most_recent_ep_watched` : peut être absent ou malformé

**Stratégie** : Ne jamais supposer qu'un champ est peuplé ; vérifier `NULL` / vide avant utilisation.

### 5.6 Statuts non observés dans cet export

Cet export provient d'un **seul utilisateur** et reflète son état de suivi. D'autres exports pourraient contenir :
- Séries **archivées** (`is_archived=true`)
- Séries en **watchlist** (`is_for_later=true`)
- Autres statuts ou types de lignes inconnus

**Stratégie** : Le parseur doit rester **tolérant** et ne pas échouer sur des types ou colonnes non observées ici. Signaler les types inconnus.

---

## 6. Ce qui reste à confirmer avant implémentation

1. **Échelle de notation TV Time** : Confirmer l'intervalle de scores (0-5 ? 1-10 ?) et le mapping vers l'échelle interne.

2. **Séries archivées / watchlist** : Vérifier si d'autres exports contiennent ces statuts et comment les modéliser.

3. **Go-map parsing** : Définir une stratégie stricte (regex, lib Go, best-effort) pour extraire les champs des Go-maps sérialisés.

4. **Film par titre : heuristique de match** : Préciser les critères de sélection du meilleur match TMDB (popularité vs. vote_average vs. date de sortie).

5. **Rapports de non-résolution** : Définir le format du rapport des films/séries non-résolubles.

6. **Volume total** : Vérifier avec d'autres exports si les volumétries observées ici (7 350 watch-episodes, 188 séries, 97 films) sont représentatives.

7. **Colonne `bulk_type`** : Clarifier la sémantique des valeurs (ex. `fill-previous`) et l'impact sur la reconstruction du suivi.

8. **Zone.Identifier** : Confirmer que les fichiers `*.csv:Zone.Identifier` (77 octets) peuvent toujours être ignorés.

---

## Annexe : Structure du répertoire

```
./data/export/
├── tracking-prod-records-v2.csv     ← Cœur (7 350 lignes)
├── tracking-prod-records.csv        ← Films (345)
├── followed_tv_show.csv             ← Séries (153)
├── user_tv_show_data.csv            ← État séries + favoris (187)
├── show_seen_episode_latest.csv     ← Dernier ep par série (20)
├── ratings-3-prod-episode_votes.csv ← Notes episodes (2)
├── ratings-live-votes.csv           ← Notes films (2)
├── lists-prod-lists.csv             ← Listes (3)
├── recommendations-prod-user-shows.csv ← Fallback (1)
├── followed_tv_show_source.csv      ← Source follow (17)
├── where-to-watch-prod-table.csv    ← Plateforme (4)
├── comments-prod-comments.csv       ← Accusés lecture (7)
└── [32 fichiers hors-scope + Zone.Identifier]
```

---

**Version du document** : Phase 0 (2026-07-09)  
**Base de vérité** : Inspection réelle du dossier `./data/export/`  
**Prochaine étape** : Implémentation des parseurs (Phase 1), en s'appuyant sur ce schéma.
