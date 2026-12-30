# Connecter un assistant à ArcaTV

Le serveur MCP utilise le transport Streamable HTTP. Les outils travaillent sur le compte qui a créé le jeton et sur sa bibliothèque synchronisée.

## Créer un accès

1. Dans ArcaTV, ouvre **Réglages → Assistants IA (MCP)**.
2. Donne un nom à la connexion, par exemple Codex. Choisis **Lecture seule** pour consulter ou **Lecture et modification** pour pouvoir ajouter des titres et gérer les marathons.
3. Copie le jeton affiché et confie-le au gestionnaire de secrets de ton client. Le jeton expire après 30 jours. Tu peux le révoquer dans les mêmes réglages.

Pour une instance auto-hébergée, l’adresse est celle de l’API suivie de `/api/v1/mcp`. Utilise HTTPS en dehors du développement local.

## Configurer Codex

Définis la variable d’environnement `ARCATV_MCP_TOKEN` pour le processus Codex. Ajoute cette configuration à ton fichier `config.toml` en adaptant l’URL si tu héberges ta propre instance.

```toml
[mcp_servers.arcatv]
url = "https://arcatv.wilykv.fr/api/v1/mcp"
bearer_token_env_var = `ARCATV_MCP_TOKEN`
```

Le même endpoint fonctionne avec les clients Streamable HTTP qui acceptent un jeton Bearer fourni manuellement. Les clients qui exigent un flux de connexion OAuth, comme les connecteurs authentifiés du ChatGPT web, nécessitent une intégration OAuth supplémentaire.

## Outils disponibles

| Permission | Outils |
| --- | --- |
| Lecture | Rechercher des films et séries dans le catalogue, consulter les titres suivis et leurs statuts, lister les marathons et lire leur contenu. |
| Modification | Ajouter un titre à la bibliothèque, modifier son statut, créer un marathon, ajouter ou retirer un titre et changer son ordre. |

Tu peux demander à Codex « Cherche Retour vers le futur (1985), puis ajoute-le au marathon Soirées science-fiction ». Le jeton de modification autorise les actions dans la bibliothèque synchronisée et les marathons du compte émetteur. Les données lues par les outils sont transmises à l’assistant que tu as connecté.

Les comptes en stockage local conservent leurs données dans le navigateur. Les recherches catalogue passent par [TMDB](https://www.themoviedb.org/), avec les mêmes conditions d’utilisation que dans ArcaTV.
