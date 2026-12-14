import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mayReloadAlone, MIN_GAP_BETWEEN_RELOADS_MS } from './etats/reload-after-deployment'

// Le script classique du démarrage (`public/startup-failure.js`) et la page qui le charge (`index.html`), tels qu'ils sont livrés.
const script = readFileSync(resolve(process.cwd(), 'public/startup-failure.js'), 'utf8')
const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html')
const NOW = Date.parse('2026-12-14T20:30:00+01:00')

/** Joue le script sur le corps de `index.html` ; l'écouteur qu'il pose et le rechargement sont relevés, sans toucher à la fenêtre. */
function startPage() {
  document.body.replaceChildren(...[...page.body.children].filter((element) => element.tagName !== 'SCRIPT').map((element) => document.importNode(element, true)))
  const listeners: Array<{ type: string; listener: (event: Event) => void; capture: unknown }> = []
  const reload = vi.fn<() => void>()
  const addEventListener = (type: string, listener: (event: Event) => void, capture: unknown) => listeners.push({ type, listener, capture })
  // oxlint-disable-next-line no-new-func -- le script est livré tel quel, hors du build : on l'exécute tel quel.
  new Function('addEventListener', 'location', script)(addEventListener, { reload })
  // L'élément n'est pas ajouté à la page : happy-dom essaierait de le charger. Le script ne lit que la cible de l'erreur.
  const failToLoad = (element: Element) => {
    for (const { type, listener } of listeners) if (type === 'error') listener({ type: 'error', target: element } as unknown as Event)
  }
  const moduleScript = () => Object.assign(document.createElement('script'), { type: 'module', src: '/assets/index-ancien.js' })
  return { listeners, reload, failToLoad, moduleScript }
}

const message = () => document.getElementById('startup-failure')

beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(NOW))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('le script du démarrage', () => {
  it('écoute les échecs de chargement en capture : l’erreur d’un <script> ne remonte pas jusqu’à la fenêtre', () => {
    const { listeners } = startPage()
    expect(listeners).toEqual([expect.objectContaining({ type: 'error', capture: true })])
  })

  it('sans rien d’autre, la page de démarrage ne montre pas le message', () => {
    startPage()
    expect(message()).not.toBeNull()
    expect(message()).toHaveAttribute('hidden')
  })

  it('l’entrée de l’appli manque (un déploiement l’a retirée) : la page se recharge seule, une fois', () => {
    const { reload, failToLoad, moduleScript } = startPage()
    failToLoad(moduleScript())
    expect(reload).toHaveBeenCalledOnce()
    expect(message()).toHaveAttribute('hidden')
  })

  it('elle manque encore juste après : plus de rechargement seul, la page dit l’échec et « Recharger » recharge', () => {
    const first = startPage()
    first.failToLoad(first.moduleScript())
    vi.spyOn(Date, 'now').mockReturnValue(NOW + 2_000)
    const second = startPage()
    second.failToLoad(second.moduleScript())
    second.failToLoad(second.moduleScript())
    expect(second.reload).not.toHaveBeenCalled()
    expect(message()).not.toHaveAttribute('hidden')
    expect(message()).toHaveTextContent('Popote n’a pas pu se charger.')
    const buttons = message()?.querySelectorAll('button') ?? []
    expect(buttons).toHaveLength(1)
    buttons[0]?.click()
    expect(second.reload).toHaveBeenCalledOnce()
  })

  it('partage sa marque avec l’écran d’erreur : un rechargement que celui-ci vient de faire n’est pas refait au démarrage', () => {
    expect(mayReloadAlone(NOW - 60_000)).toBe(true)
    const { reload, failToLoad, moduleScript } = startPage()
    failToLoad(moduleScript())
    expect(reload).not.toHaveBeenCalled()
    expect(message()).not.toHaveAttribute('hidden')
  })

  it('un déploiement plus tardif, dans le même onglet, recharge de nouveau', () => {
    const first = startPage()
    first.failToLoad(first.moduleScript())
    vi.spyOn(Date, 'now').mockReturnValue(NOW + MIN_GAP_BETWEEN_RELOADS_MS)
    const later = startPage()
    later.failToLoad(later.moduleScript())
    expect(later.reload).toHaveBeenCalledOnce()
  })

  it('sans stockage de session lisible, jamais de rechargement seul (rien n’empêcherait une boucle) : le message, tout de suite', () => {
    const refused = () => {
      throw new DOMException('refusé', 'SecurityError')
    }
    vi.stubGlobal('sessionStorage', { getItem: refused, setItem: refused })
    const { reload, failToLoad, moduleScript } = startPage()
    failToLoad(moduleScript())
    expect(reload).not.toHaveBeenCalled()
    expect(message()).not.toHaveAttribute('hidden')
  })

  it('ne s’occupe ni d’une image, ni d’une appli déjà démarrée (l’écran d’erreur des routes prend la suite)', () => {
    const { reload, failToLoad, moduleScript } = startPage()
    failToLoad(Object.assign(document.createElement('img'), { src: '/absente.png' }))
    document.getElementById('root')?.append(document.createElement('div'))
    failToLoad(moduleScript())
    expect(reload).not.toHaveBeenCalled()
    expect(message()).toHaveAttribute('hidden')
  })
})
