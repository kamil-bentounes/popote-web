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

  // « Notre foyer » (§ 8, § 8.1). Ne sont pas dans la spec, choix par défaut à confirmer : le nom du crayon, « Annuler », le refus du nom
  // (repris de l'API), ce qui est annoncé après un renommage, les noms des six couleurs et de la couleur prise, la phrase du prénom.
  ourHousehold: {
    rename: 'Changer le nom',
    nameField: 'Le nom du foyer',
    save: 'Enregistrer',
    clear: 'Effacer le nom',
    invalidName: 'Un nom de 1 à 40 caractères, sans lien ni caractère invisible.',
    renamed: (name: string) => `Le foyer s’appelle maintenant ${name}.`,
    staleName: { strong: 'Le nom vient de changer.', after: 'Regarde, puis recommence.' },
    color: {
      open: (name: string) => `Changer la couleur de ${name}`,
      legend: (name: string) => `La couleur de ${name}`,
      /** Dans l'ordre des places de l'API (`color_slot`, de 1 à 6). */
      names: ['Jaune', 'Menthe', 'Ciel', 'Rose', 'Orange', 'Lilas'],
      takenBy: (color: string, name: string) => `${color}, celle de ${name}`,
      done: 'Ça te va bien !',
      taken: { strong: (name: string) => `${name} vient de prendre cette couleur.`, after: 'Choisis-en une autre.' },
    },
    freeSeat: 'Une place libre',
    invite: 'Inviter quelqu’un',
    full: 'Vous êtes deux, le foyer est complet.',
    alone: 'Tu es seul(e) dans le foyer.',
    leave: 'Quitter le foyer',
    deleteAccount: 'Supprimer mon compte',
    firstName: { before: 'Ton prénom se change dans ', link: 'Mon compte', after: '.' },
  },
} as const
