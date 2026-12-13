// À part de la liste des écrans (`screens.ts`) : l'écran d'erreur, au démarrage, n'a besoin que du code, et la liste reste dans le parcours.
/** Le code de l'écran d'une route : son adresse en minuscules, sans `/` autour ni `$` devant ses paramètres (`/recettes/$id` : `recettes/id`). */
export const screenCode = (fullPath: string) => fullPath.replaceAll('$', '').replace(/^\/|\/$/g, '').toLowerCase() || 'accueil'
