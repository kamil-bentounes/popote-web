import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components, paths as ExportPaths } from '../export-schema'

type IndexDExport = components['schemas']['IndexDExport']
type Element = components['schemas']['PageDExport']['items'][number]

/**
 * L'export (`GET /api/v1/me/export`) n'est pas encore dans le contrat épinglé : ses types viennent de `export-schema.d.ts`, et ce
 * transtypage disparaît au `contrat:sync` qui l'apporte.
 */
const exportClient = client as unknown as Client<ExportPaths>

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

/**
 * Une lecture de mes données : l'index, puis chaque section, page après page, assemblées en un seul fichier JSON. Chaque page demande une
 * preuve de moins de 5 minutes : une page refusée (preuve échue, panne) arrête la lecture, et la lecture suivante reprend à son curseur,
 * sans relire ce qui l'est déjà (l'API le prévoit : une page se redemande au même curseur, sans effet).
 */
export function nouvelleLectureDeMesDonnees() {
  let index: IndexDExport | undefined
  // Le curseur de la page suivante de chaque section commencée ; `null` : lue jusqu'au bout.
  const lues = new Map<string, { elements: Element[]; suivante?: string | null }>()

  return async function lis(signal: AbortSignal): Promise<FichierDeMesDonnees> {
    index ??= await lit(exportClient.GET('/api/v1/me/export', { signal }))
    for (const { name } of index.sections) {
      let section = lues.get(name)
      if (section === undefined) {
        section = { elements: [] }
        lues.set(name, section)
      }
      while (section.suivante !== null) {
        const page = await lit(
          exportClient.GET('/api/v1/me/export/{section}', { params: { path: { section: name }, query: { limit: PAGE, cursor: section.suivante } }, signal }),
        )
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
