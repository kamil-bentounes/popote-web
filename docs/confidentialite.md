# Confidentialité : textes proposés

**Proposé, à relire par Kamil.** L'appli n'a pas encore de page de confidentialité ; ce fichier garde les paragraphes qu'elle
reprendra, écrits pour la personne qui utilise Popote. Le registre des sous-traitants est tenu dans l'API (`docs/securite.md`
§ 7.7 de `popote-api`).

## Le suivi des erreurs (Sentry)

Quand Popote plante, l'appli et son serveur envoient un rapport d'erreur à **Sentry** (Functional Software, Inc.), pour que
le défaut soit vu et corrigé. Ce rapport dit **où** le code a échoué, jamais **ce que tu faisais** :

- le type de l'erreur et l'endroit du code (fichier, fonction, ligne) ;
- l'écran concerné, par son modèle (« une recette »), jamais l'adresse exacte ni ce qu'elle contient ;
- la référence affichée sur l'écran d'erreur, la version de l'appli et l'environnement (essai ou production).

Il ne contient **jamais** le message de l'erreur, ce que tu as écrit ou dit à Popote, tes recettes, tes montants ou tes
libellés bancaires, ton nom, ton adresse mail, ton identifiant ou celui de ton foyer, ni les cookies. Pas d'enregistrement
de l'écran, pas de suivi de tes gestes. Au plus 5 rapports par onglet ouvert.

En envoyant le rapport, ton navigateur donne à Sentry, comme à tout site, son adresse IP et son type (navigateur et système) :
Sentry masque l'adresse IP, et Popote ne lui demande pas de la garder.

Les rapports sont gardés **30 jours**, dans la région européenne de Sentry (Francfort, Allemagne). Sentry, société
américaine, garde aux États-Unis des données de compte (les nôtres, pas les tiennes) et peut accéder aux données de la région
européenne ; le cadre de ce transfert (clauses contractuelles types de son avenant) est **à qualifier**.

Sources, relues le 14/12/2026 : https://docs.sentry.io/organization/data-storage-location/,
https://docs.sentry.io/security-legal-pii/security/data-retention-periods/, https://sentry.io/pricing/.
