// Le démarrage de l'appli n'a pas pu se charger : son entrée (`/assets/index-….js`) ou un morceau qu'elle importe manque, juste après
// un déploiement, ou le réseau a lâché. Aucun module ne tourne alors, rien ne s'affiche : sans ce script, la page resterait blanche.
// Un script classique, hors du build, servi par le site (la CSP refuse tout script en ligne) et lancé avant les modules.
// Il recharge la page une fois, puis montre « Popote n'a pas pu se charger » et « Recharger » (`#startup-failure` de `index.html`).
// Sa marque de rechargement est celle de l'écran d'erreur des routes (`src/etats/reload-after-deployment.ts`, même nom, même écart) :
// à eux deux, une seule fois par déploiement, jamais en boucle. Testé par `src/startup-failure.test.ts`.
;(() => {
  const RELOAD_MARK = 'popote:rechargement-apres-deploiement'
  const MIN_GAP_BETWEEN_RELOADS_MS = 5 * 60_000

  const mayReloadAlone = () => {
    try {
      const now = Date.now()
      const last = Number(sessionStorage.getItem(RELOAD_MARK))
      sessionStorage.setItem(RELOAD_MARK, String(now))
      return !(now - last < MIN_GAP_BETWEEN_RELOADS_MS)
    } catch {
      return false
    }
  }

  const showFailure = () => {
    const failure = document.getElementById('startup-failure')
    if (failure === null || !failure.hidden) return
    failure.hidden = false
    failure.querySelector('button')?.addEventListener('click', () => location.reload())
  }

  addEventListener(
    'error',
    (event) => {
      const element = event.target
      if (!(element instanceof HTMLScriptElement) || element.type !== 'module') return
      // L'appli a démarré : un morceau chargé ensuite est l'affaire de l'écran d'erreur des routes.
      if (document.getElementById('root')?.hasChildNodes()) return
      if (mayReloadAlone()) location.reload()
      else showFailure()
    },
    true,
  )
})()
