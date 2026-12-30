# Connecter un assistant à ArcaTV

Le serveur MCP utilise le transport Streamable HTTP. Les outils travaillent sur le compte ArcaTV qui a autorisé la connexion et sur sa bibliothèque synchronisée.

## Autoriser un assistant

1. Dans ton client MCP, ajoute l’adresse du serveur. ArcaTV affiche aussi cette adresse dans **Réglages → Assistants IA (MCP)**.
2. Lance la connexion OAuth. Ton navigateur s’ouvre sur ArcaTV. Si tu as déjà une session, tu arrives directement sur l’écran de confirmation.
3. Vérifie le compte affiché et confirme. La lecture est incluse. Si le client a demandé la modification, tu peux aussi l’autoriser.

Le client renouvelle l’accès automatiquement. ArcaTV ferme les connexions restées inactives 90 jours. Pour déconnecter un assistant, utilise **Révoquer** dans les réglages. Un changement de mot de passe invalide aussi les accès existants.

## Codex

Ajoute ce bloc à la configuration de Codex et connecte le serveur OAuth. Si tu migres une connexion existante, retire son ancien réglage de jeton `bearer_token_env_var`.

```toml
[mcp_servers.arcatv]
url = "https://arcatv.wilykv.fr/api/v1/mcp"
scopes = ["mcp:read", "mcp:write"]
```

Tu peux utiliser `codex mcp login arcatv` pour ouvrir le navigateur. Pour limiter la connexion à la lecture, garde uniquement `mcp:read` dans la configuration ou laisse la modification décochée lors de la confirmation.

## ChatGPT et autres clients MCP

Ajoute l’URL du serveur avec l’authentification OAuth et l’inscription dynamique de client. ArcaTV accepte le retour OAuth de ChatGPT et les retours locaux de clients comme Codex. L’ajout peut dépendre des fonctionnalités et permissions du compte ou de l’espace ChatGPT. Voir [l’authentification OAuth des connecteurs ChatGPT](https://developers.openai.com/plugins/build/auth).

## Auto-hébergement

En production, sers le MCP et les routes de découverte OAuth en HTTPS sur l’origine publique d’ArcaTV. Le proxy fourni le fait automatiquement. Pour une instance de développement dont l’API écoute directement sur une adresse de bouclage, définis au besoin `MCP_PUBLIC_ORIGIN` sur cette origine. L’interface et l’API doivent utiliser le même nom d’hôte pour que le navigateur conserve la demande de connexion.

## Outils disponibles

| Permission | Outils |
| --- | --- |
| Lecture | Rechercher des films et séries dans le catalogue, consulter les titres suivis et leurs statuts, lister les marathons et lire leur contenu. |
| Modification | Ajouter un titre à la bibliothèque, modifier son statut, créer un marathon, ajouter ou retirer un titre et changer son ordre. |

Tu peux demander « Cherche Retour vers le futur (1985), puis ajoute-le au marathon Soirées science-fiction ». Les données lues par les outils sont transmises à l’assistant que tu as connecté.

Les comptes en stockage local conservent leurs données dans le navigateur. Les recherches catalogue passent par [TMDB](https://www.themoviedb.org/), avec les mêmes conditions d’utilisation que dans ArcaTV.
