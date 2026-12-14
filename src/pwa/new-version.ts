/**
 * Une nouvelle version de l'appli, vue de la page. Le service worker (`src/sw/sw.ts`) prend la main dès qu'il est installé (sa passerelle) : la page
 * ouverte avant lui tourne encore sur l'ancienne version (ses morceaux de code ont disparu, ses pages nouvelles lui sont inconnues),
 * et c'est à elle de le voir pour se recharger (`MiseAJour`).
 */

/** Le service worker du navigateur, ou `undefined` quand il n'y en a pas : absent, ou refusé (Firefox lève à la simple lecture). */
export function serviceWorkerContainer(): ServiceWorkerContainer | undefined {
  try {
    return navigator.serviceWorker
  } catch {
    return undefined
  }
}

/** La prise de main d'un nouveau service worker sur cette page, lue par `useSyncExternalStore`. */
export interface Takeover {
  subscribe: (listener: () => void) => () => void
  happened: () => boolean
}

/**
 * Suit, depuis le démarrage, la prise de main d'un nouveau service worker sur une page qu'un autre contrôlait déjà : la page tourne
 * alors sur la version d'avant. Le premier service worker d'une page chargée sans lui n'en est pas une : il sert la même version.
 * À appeler avant tout le reste (`main.tsx`) : une prise de main faite avant l'écoute passerait inaperçue.
 */
export function watchTakeover(container: Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'> | undefined): Takeover {
  let controller = container?.controller ?? null
  let happened = false
  const listeners = new Set<() => void>()
  container?.addEventListener('controllerchange', () => {
    if (controller !== null && !happened) {
      happened = true
      listeners.forEach((listener) => listener())
    }
    controller = container.controller
  })
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    happened: () => happened,
  }
}

/** Une inscription de service worker, réduite à ce qu'on lui demande. */
type Updatable = { update: () => Promise<unknown> }

/**
 * Demande au serveur s'il a un service worker plus récent ; installé, il prend la main et `watchTakeover` le voit. Hors ligne, refusé
 * ou sans inscription, rien ne se passe : la vérification suivante réessaiera, et ce n'est pas une erreur de la page.
 */
async function update(registration: Updatable | undefined): Promise<void> {
  try {
    await registration?.update()
  } catch {
    // Rien à dire à la personne : sa page reste la même, elle fonctionne.
  }
}

/** Une page que l'appli ne connaît pas : peut-être une page qu'un déploiement a ajoutée depuis l'ouverture de celle-ci. */
export async function checkForNewVersion(container = serviceWorkerContainer()): Promise<void> {
  try {
    await update(await container?.getRegistration())
  } catch {
    // `getRegistration` refusé (navigation privée, service worker interdit) : la page reste telle quelle.
  }
}

const CHECK_INTERVAL_MS = 60 * 60_000

/**
 * Le navigateur ne cherche une nouvelle version qu'à une navigation : une appli gardée ouverte (sur le téléphone, elle ne fait que
 * passer en arrière-plan) n'en ferait jamais. Elle redemande quand elle revient à l'écran, et toutes les heures tant qu'on la voit.
 * Pour la vie de la page : pas de retrait.
 */
export function keepCheckingForNewVersion(registration: Updatable, page: Document = document): void {
  const checkIfSeen = () => {
    if (page.visibilityState === 'visible') void update(registration)
  }
  page.addEventListener('visibilitychange', checkIfSeen)
  setInterval(checkIfSeen, CHECK_INTERVAL_MS)
}
