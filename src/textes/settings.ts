// Les phrases des réglages (spec « Foyer et réglages », § 3 et § 4), au mot près. Ne sont pas dans la spec, à confirmer : les noms que lit un
// lecteur d'écran (`topics`, `more`), « Sans prénom » (repris de « Notre foyer » d'« Entrer ») et la phrase d'un sujet encore à venir (`soon`).
export const settings = {
  title: 'Réglages',
  back: 'Retour',
  household: (name: string) => `Foyer ${name}`,
  unnamed: 'Sans prénom',
  bubble: { strong: 'Tout se règle ici.', after: 'Ou dis-le-moi, je le fais.' },

  topics: 'Ce qui se règle',
  cards: {
    goals: 'Mes objectifs',
    notifications: 'Notifications',
    kitchen: 'La cuisine',
    household: 'Notre foyer',
    popote: 'Popote et moi',
    help: 'Aide et bugs',
  },
  more: 'Ton compte, tes données',
  lines: { account: 'Mon compte', data: 'Mes données', about: 'À propos' },

  soon: 'Bientôt ici.',

  // « La cuisine » (§ 7). Ne sont pas dans la spec, à confirmer : ce qui est annoncé après une écriture (`on`, `off`, `chosen…`), la
  // question de « … », le refus du nombre, « C'est bon », la feuille du complément sans produit, et la cuisine changée entre-temps
  // (reprise du § 8).
  kitchen: {
    confirm: 'C’est bon',
    appliances: {
      title: 'Mes appareils',
      /** Les appareils du catalogue de l'API, dans l'ordre de la spec ; un code inconnu du front se montre tel quel, après eux. */
      names: {
        four: 'Four',
        plaques: 'Plaques',
        micro_ondes: 'Micro-ondes',
        autocuiseur: 'Autocuiseur',
        robot_cuiseur: 'Robot cuiseur',
        blender: 'Blender',
        batteur: 'Batteur',
        air_fryer: 'Friteuse à air',
      } as Readonly<Record<string, string>>,
      /** Ce que prend à la fois un appareil qui se compte : « Four · 2 plats ». Les autres disent « 2 à la fois », et rien à 1. */
      units: { four: ['plat', 'plats'], plaques: ['feu', 'feux'] } as Readonly<Record<string, readonly [string, string]>>,
      atOnce: 'à la fois',
      labelled: (name: string, count: string) => `${name} · ${count}`,
      capacityOf: (name: string) => `${name} : combien à la fois ?`,
      capacityRange: 'Entre 1 et 8.',
      on: (label: string) => `Noté : ${label}.`,
      off: (name: string) => `Noté : sans ${name.toLocaleLowerCase('fr')}.`,
    },
    supplement: {
      title: 'Le complément',
      protein: (grams: number) => `${new Intl.NumberFormat('fr-FR').format(grams)} g de protéines pour 100 g`,
      none: 'Aucun',
      change: 'Changer',
      noFood: 'Aucun de vos produits n’a de protéines connues.',
      noProtein: 'Ce produit n’a pas de protéines connues.',
      chosen: (name: string) => `Noté : ${name} comme complément.`,
      chosenNone: 'Noté : aucun complément.',
    },
    meals: {
      title: 'Les repas à remplir',
      dinner: 'Les soirs',
      lunch: 'Les midis',
      chosen: ({ lunch, dinner }: { lunch: boolean; dinner: boolean }) =>
        `Noté : ${lunch && dinner ? 'les soirs et les midis' : dinner ? 'les soirs' : lunch ? 'les midis' : 'aucun repas'}.`,
    },
    stale: { strong: 'La cuisine vient de changer.', after: 'Regarde, puis recommence.' },
  },

  // « Popote et moi » (§ 9). « Ma voix » est le titre du prototype ; « Bonjour ! », sans prénom, n'est pas dans la spec.
  popote: {
    voice: {
      title: 'Ma voix',
      speaks: 'Popote parle',
      listen: 'Écouter',
      hello: (name: string | null) => (name === null ? 'Bonjour !' : `Bonjour ${name} !`),
      unavailable: 'Pas disponible sur cet appareil.',
    },
  },
} as const
