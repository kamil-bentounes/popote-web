/*
 * « Aucun chiffre hors données » (§ 5.1, scénario 1) : chaque nombre que Popote écrit doit se retrouver dans ce que la base rend.
 * Un nombre s'écrit à la française : milliers séparés d'une espace (fine ou insécable comprise), décimales après une virgule.
 */
const NUMBER = /\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|\d+(?:,\d+)?/g

export function numbersSaid(text: string): number[] {
  return [...text.matchAll(NUMBER)].map(([written]) => Number(written.replace(/[ \u00a0\u202f]/g, '').replace(',', '.')))
}

/** Les nombres d'une réponse de l'API, ceux de ses textes (une date en donne trois) et, pour un champ `…_cents`, leur valeur en euros. */
export function numbersKnown(data: unknown): Set<number> {
  const known = new Set<number>()
  const visit = (value: unknown, key: string) => {
    if (typeof value === 'number') {
      known.add(value)
      if (key.endsWith('_cents')) known.add(value / 100)
    } else if (typeof value === 'string') for (const number of numbersSaid(value)) known.add(number)
    else if (Array.isArray(value)) for (const item of value) visit(item, key)
    else if (typeof value === 'object' && value !== null) for (const [name, item] of Object.entries(value)) visit(item, name)
  }
  visit(data, '')
  return known
}
