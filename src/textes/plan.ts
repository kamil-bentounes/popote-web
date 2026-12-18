import type { Phrase } from './budget'

// Les textes du plan d'une session (spec du monde Cuisiner, § 10), au mot près. L'API ne rend que des codes et des nombres : les
// durées et les heures arrivent déjà écrites (`src/recipes/format.ts`, `src/cooking/phrases.ts`), les titres des recettes aussi. Les
// phrases marquées « proposé » manquent à la spec.
const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const counted = (count: number, one: string, many: string) => `${count} ${isOne(count) ? one : many}`

/** Un titre de recette dans une phrase. Proposé : les guillemets le détachent, quel que soit son genre ou son nombre. */
const quoted = (title: string) => `«\u00a0${title}\u00a0»`

/** « a », « a et b », « a, b et c ». */
export function listed(all: readonly string[]): string {
  return all.length <= 1 ? all.join('') : `${all.slice(0, -1).join(', ')} et ${all.at(-1)}`
}

/** « « Curry » », « « Curry » et « Gratin » », « « Curry », « Gratin » et « Tarte » ». */
const quotedList = (titles: readonly string[]) => listed(titles.map(quoted))
/** « je l’enlève » pour une recette, « je les enlève » pour plusieurs. */
const removing = (count: number) => (count === 1 ? 'l’enlève' : 'les enlève')

interface ApplianceName {
  /** Sur sa pastille. */
  name: string
  /** Dans une phrase, avec son article. */
  the: string
  /** Ce qu'il prend à la fois, quand il en prend plusieurs (« Four · 2 plats ») ; des places, sinon. */
  unit?: readonly [one: string, many: string]
  plural?: boolean
  feminine?: boolean
}

// Le catalogue de l'API (`appliance_catalog`) ne rend que des codes. Proposé : les noms autres que le four, les plaques et
// l'autocuiseur, que la spec nomme.
const APPLIANCES: Readonly<Record<string, ApplianceName>> = {
  four: { name: 'Four', the: 'le four', unit: ['plat', 'plats'] },
  plaques: { name: 'Plaques', the: 'les plaques', unit: ['feu', 'feux'], plural: true, feminine: true },
  autocuiseur: { name: 'Autocuiseur', the: 'l’autocuiseur' },
  air_fryer: { name: 'Friteuse à air', the: 'la friteuse à air', feminine: true },
  micro_ondes: { name: 'Micro-ondes', the: 'le micro-ondes' },
  robot_cuiseur: { name: 'Robot cuiseur', the: 'le robot cuiseur' },
  blender: { name: 'Blender', the: 'le blender' },
  batteur: { name: 'Batteur', the: 'le batteur' },
}
// Un appareil qu'un catalogue plus récent apporterait : nommé sans être deviné.
const UNKNOWN_APPLIANCE: ApplianceName = { name: 'Appareil', the: 'l’appareil' }

export const applianceName = (code: string): ApplianceName => APPLIANCES[code] ?? UNKNOWN_APPLIANCE

/** Un adjectif accordé à l'appareil : « chaud », « chaudes », « chaude ». */
export const agreedWith = (code: string, adjective: string) => {
  const { plural, feminine } = applianceName(code)
  return `${adjective}${feminine ? 'e' : ''}${plural ? 's' : ''}`
}

export const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1)
const placesOf = (code: string, count: number) => {
  const [one, many] = applianceName(code).unit ?? ['place', 'places']
  return counted(count, one, many)
}

/** Après le temps du plan à plusieurs : « 1 h 50 à deux », « 1 h 30 à 4 ». */
/** Le numéro d'une brique de la frise dans l'ordre du plan : seul, il les distingue toutes quand elles sont trop étroites pour leur nom. */
const brickRank = (number: number) => `${number}.`
const together = (cooks: number) => (cooks === 2 ? 'à deux' : `à ${cooks}`)

export const plan = {
  who: { strong: 'Qui cuisine\u202f?' } satisfies Phrase,
  withWhat: 'Avec quoi\u202f?',
  cooks: 'Les cuisiniers',
  /** Proposé : un membre du foyer sans prénom, toi ou l'autre. */
  me: 'Moi',
  otherPerson: 'L’autre personne',
  someoneElse: 'Quelqu’un d’autre',
  /** Proposé : la pastille d'un invité, qui le retire. */
  removeGuest: (name: string) => `Retirer ${name}`,
  /** Proposé : la feuille de « + Quelqu'un d'autre ». */
  guest: {
    title: 'Quelqu’un d’autre',
    label: 'Son prénom',
    empty: 'Écris son prénom.',
    taken: 'Ce prénom est déjà là.',
    add: 'Ajouter',
  },
  /** Proposé : quatre cuisiniers au plus (§ 10.1). */
  fourAtMost: 'Quatre cuisiniers au plus.',
  appliances: 'Les appareils',
  appliance: (code: string, places: number) => {
    const { name, unit } = applianceName(code)
    return places > 1 || unit !== undefined ? `${name} · ${placesOf(code, places)}` : name
  },
  /** Proposé : le « … » d'un appareil et sa feuille (§ 10.1, « son bouton … change le nombre »). */
  placesOf: (code: string) => `Les places\u202f: ${applianceName(code).name.toLocaleLowerCase('fr')}`,
  places: {
    title: (code: string) => applianceName(code).name,
    count: (code: string, places: number) => placesOf(code, places),
    fewer: 'Une de moins',
    more: 'Une de plus',
    done: 'C’est noté',
  },

  prepare: 'Préparer le plan',
  preparing: 'Je prépare le plan…',

  /** Les refus d'avant le calcul (§ 10.1, § 10.3). */
  refusal: {
    missingAppliance: (code: string, titles: readonly string[]): Phrase => ({
      strong: `Sans ${applianceName(code).name.toLocaleLowerCase('fr')}, pas de ${quotedList(titles)}.`,
      after: ` Je rallume ${applianceName(code).the}, ou je ${removing(titles.length)}\u202f?`,
    }),
    turnOn: (code: string) => `Je rallume ${applianceName(code).the}`,
    removeThem: (count: number) => `Je ${removing(count)}`,
    /** La phrase de la spec (§ 10.3, critère 54) compte en places, même pour le four dont le réglage compte en plats. */
    tooSmall: (code: string, places: number, needed: number): Phrase => {
      const { the, plural } = applianceName(code)
      return {
        strong: `${capitalized(the)} ${plural ? 'n’ont' : 'n’a'} que ${counted(places, 'place', 'places')}, il en faut ${needed}.`,
        after: ' Réduis les parts, ou ajoute un appareil.',
      }
    },
    reduceServings: 'Réduire les parts',
    tooBig: { strong: 'Il y a trop de recettes pour un seul plan.', after: ' Retires-en une.' } satisfies Phrase,
    seeMenu: 'Voir le menu',
    /**
     * La spec dit « L'étape 4 du curry attend l'étape 6, qui attend la 4. » : l'API rend les étapes de la boucle, pas l'ordre où elles
     * s'attendent. Proposé : leurs rangs, sans dire laquelle attend laquelle.
     */
    loop: (title: string, ranks: readonly number[]): Phrase => ({
      strong:
        ranks.length === 0
          ? `Des étapes de ${quoted(title)} s’attendent en boucle.`
          : `Les étapes ${ranks.slice(0, -1).join(', ')} et ${ranks.at(-1)} de ${quoted(title)} s’attendent en boucle.`,
      after: ' Corrige la recette.',
    }),
    fixRecipe: (title: string) => `Corriger ${quoted(title)}`,
    missingDurations: (count: number): Phrase => ({ strong: `${counted(count, 'étape', 'étapes')} sans durée.` }),
    /** Proposé : la question du § 8.3 n'a pas encore de route ; la fiche de la recette dit où la durée manque. */
    missingDuration: (title: string, rank: number) => `${quoted(title)}, étape ${rank}`,
    /** Proposé : une recette du menu n'existe plus. */
    gone: { strong: 'Une recette du menu n’existe plus.', after: ' Retire-la du menu.' } satisfies Phrase,
  },
  /** Proposé : le calcul n'a pas abouti (trop long, abandonné). */
  failed: { strong: 'Je n’ai pas réussi à préparer le plan.', after: ' Réessaie.' } satisfies Phrase,
  /** Proposé : le menu ou l'équipage a changé pendant la demande, ou depuis la lecture. */
  stale: 'Le menu ou les cuisiniers viennent de changer\u202f: voici ce qui est posé.',
  /** Proposé : « Je l'enlève » a retiré du menu les recettes sans leur appareil (§ 10.1). */
  removed: (titles: readonly string[]): Phrase => ({ strong: `${quotedList(titles)} ${titles.length === 1 ? 'n’est' : 'ne sont'} plus au menu.` }),
  /** Proposé : une personne cochée n'est plus du foyer. */
  cookLeft: 'Une personne cochée n’est plus du foyer\u202f: voici qui reste.',
  /** Proposé : un équipage que l'API refuse (un prénom blanc, une personne deux fois). */
  invalid: 'Ces cuisiniers ne vont pas\u202f: un prénom manque, ou quelqu’un est là deux fois.',

  /**
   * Ce que le plan montre (§ 10.2) : « **1 h 50 à deux**, au lieu de 3 h 05 l'une après l'autre. », « **Seul : 2 h 35**. » ; la
   * comparaison, si l'API la donne.
   */
  headline: (duration: string, cooks: number, sequential: string | null): Phrase => ({
    strong: cooks === 1 ? `Seul\u202f: ${duration}` : `${duration} ${together(cooks)}`,
    after: sequential === null ? '.' : `, au lieu de ${sequential} l’une après l’autre.`,
  }),
  finish: (time: string): Phrase => ({ before: 'Si on commence maintenant\u202f: fini à ', strong: time, after: '.' }),

  /** Proposé : ce que le plan a gagné (§ 10.2) ; l'API donne des codes et des identifiants, pas l'aliment d'une fusion. */
  gained: {
    label: 'Ce que le plan a gagné',
    merged: (gesture: string, titles: readonly string[]) => `${quoted(capitalized(gesture))}, une seule fois pour ${quotedList(titles)}.`,
    ovenChain: (titles: readonly string[]) => `Le four enchaîne\u202f: ${titles.map(quoted).join(', puis ')}.`,
    duringCooking: (cooking: string, working: string) => `Pendant que ${quoted(cooking)} cuit, on prépare ${quoted(working)}.`,
    /** « 52 min de gestes pour toi, 49 pour Léa. » : la première durée écrite en entier, les suivantes en minutes nues sous l'heure. */
    sharedWork: (shares: readonly { duration: string; who: string }[]) =>
      `${shares.map(({ duration, who }, rank) => `${duration}${rank === 0 ? ' de gestes' : ''} pour ${who}`).join(', ')}.`,
    you: 'toi',
    longestFirst: (title: string) => `On commence par ${quoted(title)}\u202f: c’est le plus long.`,
  },
  /** Le goulot (§ 10.2) : « **Le four te ralentit.** Avec 3 plats à la fois : 12 min de moins. » */
  bottleneck: (code: string, places: number, gain: string): Phrase => {
    const { the, plural } = applianceName(code)
    return {
      strong: `${capitalized(the)} ${plural ? 'te ralentissent' : 'te ralentit'}.`,
      after: ` Avec ${placesOf(code, places)} à la fois\u202f: ${gain} de moins.`,
    }
  },
  /** Aucun plan (§ 10.3) ; proposé : la phrase de la spec nomme les deux étapes, que l'API ne rend pas. */
  noPlan: (alone: boolean): Phrase => ({
    strong: alone ? 'Je n’y arrive pas seul\u202f:' : 'Je n’y arrive pas\u202f:',
    after: ' deux étapes enchaînées tombent en même temps.',
  }),
  /** Proposé : la recherche n'a pas trouvé de plan, sans prouver qu'il n'y en a pas. */
  planNotFound: { strong: 'Je ne trouve pas de plan', after: ' avec ces cuisiniers et ces appareils.' } satisfies Phrase,
  addCook: 'Ajouter quelqu’un',

  /** La frise (§ 10.2). Proposé : le nom de ses lignes et de ses briques, et ce qu'on lit d'une brique. */
  timeline: {
    label: 'La frise',
    steps: 'Les étapes, dans l’ordre',
    appliance: (code: string) => applianceName(code).name,
    /** La ligne des étapes qui ne prennent ni personne ni appareil (un repos). */
    byItself: 'Seul',
    someone: 'Quelqu’un',
    /** Les étapes que le plan ajoute aux recettes. */
    added: {
      light_oven: 'Allumer le four',
      preheat: 'Préchauffer',
      exit_take_out: 'Sortir',
      exit_turn_off: 'Couper le feu',
    },
    name: (added: string | null, titles: readonly string[]) => [added, titles.join(' + ')].filter((part) => part !== null && part !== '').join('\u202f: '),
    rank: brickRank,
    numbered: (number: number, name: string) => `${brickRank(number)} ${name}`,
    nature: { hands: 'tes gestes', watch: 'à surveiller', alone: 'sans toi' },
    with: (code: string) => `avec ${applianceName(code).the}`,
    temperature: (degrees: number) => `${degrees}\u00a0°C`,
    from: (start: string | null) => (start === null ? 'dès le début' : `à ${start}`),
    during: (duration: string) => `pendant ${duration}`,
    /** Le geste écrit de l'étape, lu au fil de la brique : « enfourner jusqu'à ce que le dessus dore ». */
    gesture: (text: string) => {
      const said = text.trim().replace(/\.+$/, '')
      return said.charAt(0).toLocaleLowerCase('fr') + said.slice(1)
    },
    capitalized,
    close: 'Fermer',
  },

  start: 'C’est parti\u202f!',
  /** Proposé : « C'est parti ! » refusé parce qu'une autre session du foyer est en cuisine. */
  elsewhere: 'Une autre session est déjà en cuisine.',
  goThere: 'Y aller',
} as const
