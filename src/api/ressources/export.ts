import { lit } from '../appel'
import { client } from '../client'
import { TropDeDemandes } from '../erreurs'
import type { components } from '../schema'

type IndexDExport = components['schemas']['IndexDExport']
type Element = components['schemas']['PageDExport']['items'][number]

/** Le plus grand nombre d'éléments par page que l'API admet. */
const PAGE = 500

export interface FichierDeMesDonnees {
  nom: string
  contenu: Blob
}

/** Le jour d'un instant à Paris, `AAAA-MM-JJ` : celui que l'API met dans le nom du fichier. */
function jourAParis(instant: string) {
  const parties = new Intl.DateTimeFormat('fr', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant))
  const partie = (type: Intl.DateTimeFormatPartTypes) => parties.find((morceau) => morceau.type === type)?.value
  return `${partie('year')}-${partie('month')}-${partie('day')}`
}

/** Attend `secondes`, ou rejette dès que la lecture est abandonnée. */
function attends(secondes: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abandonne = () => (clearTimeout(minuterie), reject(signal.reason))
    const minuterie = setTimeout(() => (signal.removeEventListener('abort', abandonne), resolve()), secondes * 1000)
    signal.addEventListener('abort', abandonne, { once: true })
  })
}

/**
 * Une lecture de mes données : l'index, puis chaque section, page après page, assemblées en un seul fichier JSON. Chaque page demande une
 * preuve de moins de 5 minutes : une page refusée (preuve échue, panne) arrête la lecture, et la lecture suivante reprend à son curseur,
 * sans relire ce qui l'est déjà (l'API le prévoit : une page se redemande au même curseur, sans effet). Une section vide à l'index ne se
 * lit pas. L'export compte plus de sections qu'une minute n'admet de lectures : une page refusée pour trop de demandes se redemande une
 * fois, le délai de l'API écoulé ; refusée de nouveau, la lecture s'arrête.
 */
export function nouvelleLectureDeMesDonnees() {
  let index: IndexDExport | undefined
  // Le curseur de la page suivante de chaque section commencée ; `null` : lue jusqu'au bout.
  const lues = new Map<string, { elements: Element[]; suivante?: string | null }>()

  return async function lis(signal: AbortSignal): Promise<FichierDeMesDonnees> {
    index ??= await lit(client.GET('/api/v1/me/export', { signal }))
    for (const { name, count } of index.sections) {
      if (count === 0) continue
      let section = lues.get(name)
      if (section === undefined) {
        section = { elements: [] }
        lues.set(name, section)
      }
      while (section.suivante !== null) {
        const cursor = section.suivante
        const lisLaPage = () => lit(client.GET('/api/v1/me/export/{section}', { params: { path: { section: name }, query: { limit: PAGE, cursor } }, signal }))
        const page = await lisLaPage().catch(async (erreur: unknown) => {
          if (!(erreur instanceof TropDeDemandes)) throw erreur
          await attends(erreur.retryApresS, signal)
          return lisLaPage()
        })
        section.elements.push(...page.items)
        section.suivante = page.next_cursor
      }
    }
    const sections = Object.fromEntries(index.sections.map(({ name }) => [name, lues.get(name)?.elements ?? []]))
    const fichier = { format_version: index.format_version, exported_at: index.exported_at, sections }
    return {
      nom: `popote-mes-donnees-${jourAParis(index.exported_at)}.json`,
      contenu: new Blob([JSON.stringify(fichier, null, 2)], { type: 'application/json' }),
    }
  }
}
