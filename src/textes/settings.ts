const number = new Intl.NumberFormat('fr-FR')
const kcal = (value: number) => `${number.format(value)} kcal`
const grams = (value: number) => `${number.format(value)} g`

// Les phrases des réglages (spec « Foyer et réglages », § 3 à § 5), au mot près. Ne sont pas dans la spec, à confirmer : les noms que lit un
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

  /** § 5. Choix par défaut : la première fois, la bulle ne dit pas « Les jours passés gardent l'ancien objectif. » (il n'y en a pas). */
  goals: {
    bubble: { strong: 'Tes objectifs.', after: 'Rien d’autre à suivre : l’énergie et les protéines.' },
    perDay: 'par jour',
    energy: { name: 'Énergie', unit: 'kcal', spokenUnit: 'kilocalories par jour', between: (min: number, max: number) => `Entre ${number.format(min)} et ${kcal(max)}.` },
    protein: { name: 'Protéines', unit: 'g', spokenUnit: 'grammes par jour', between: (min: number, max: number) => `Entre ${number.format(min)} et ${grams(max)}.` },
    perMeal: { before: 'Un repas : environ ', energy: kcal, and: ' et ', protein: grams, after: '.' },
    notSet: 'Pas encore réglés',
    helpMe: 'Aide-moi à choisir',
    asBefore: 'Comme avant',
    seeOther: (name: string) => `Voir ceux de ${name}`,
    save: 'Enregistrer',
    confirm: {
      question: (energy: number, protein: number, firstTime: boolean) =>
        `${kcal(energy)} et ${grams(protein)}, ${firstTime ? 'dès aujourd’hui' : 'à partir de demain'} ?`,
      after: 'Les jours passés gardent l’ancien objectif.',
      yes: 'Oui',
      no: 'Non',
    },
    done: { bubble: 'Réglé !', stamp: 'Réglé' },
    /**
     * § 5.1. Choix par défaut, révisables : le bouton qui mène du poids à la proposition (« Proposer ») et les noms lus des boutons du
     * compteur, que la spec ne donne pas.
     */
    help: {
      bubble: { strong: 'Trois questions, et je propose.', after: 'Je ne garde pas tes réponses. Ce calcul est fait pour les adultes.' },
      aim: { question: 'Tu veux…', keep: 'Tenir mon poids', lose: 'Perdre un peu', muscle: 'Prendre du muscle' },
      activity: { question: 'Tu bouges…', low: 'Peu', some: 'Un peu', high: 'Beaucoup' },
      weight: {
        question: 'Ton poids, à peu près ?',
        unit: 'kg',
        less: 'Un kilo de moins',
        more: 'Un kilo de plus',
        between: (min: number, max: number) => `Entre ${min} et ${max} kg.`,
        propose: 'Proposer',
      },
      proposal: {
        strong: (energy: number, protein: number) => `Je propose ${kcal(energy)} et ${grams(protein)}.`,
        after: 'C’est un repère pour un adulte, pas un avis médical.',
        minimum: 'C’est le minimum que je propose.',
        maximum: 'C’est le maximum que je propose.',
        take: 'Je prends',
        myself: 'Je règle moi-même',
      },
    },
    other: {
      title: (name: string) => `Les objectifs de ${name}`,
      goal: (energy: number, protein: number) => `${kcal(energy)} · ${grams(protein)}`,
      pending: (energy: number, protein: number) => `${kcal(energy)} · ${grams(protein)} dès demain`,
      notSet: (name: string) => `${name} n’a pas encore réglé les siens.`,
      today: {
        energy: (value: number, goal: number) => `Aujourd’hui : ${number.format(value)} / ${kcal(goal)}`,
        protein: (value: number, goal: number) => `Aujourd’hui : ${number.format(value)} / ${grams(goal)}`,
      },
    },
  },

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

  // « Ce que j'ai retenu » (§ 7), la partie du foyer. Ne sont pas dans la spec, à confirmer : les titres des genres, la forme des lignes
  // (l'API rend les champs, pas la phrase), le retour, « Voir plus », « C'est remis. » et ce que disent les refus de l'oubli et de son
  // annulation.
  remembered: {
    title: 'Ce que j’ai retenu',
    count: (total: number) => (total === 1 ? '1 chose' : `${new Intl.NumberFormat('fr-FR').format(total)} choses`),
    see: 'Voir',
    seeAll: 'Voir ce que j’ai retenu',
    back: 'Retour à la cuisine',
    nothing: 'Je n’ai encore rien retenu.',
    readFailed: 'Je n’arrive pas à relire ce que j’ai retenu.',
    retry: 'Réessayer',
    household: 'De vous',
    intro: { strong: 'Voilà ce que j’ai appris de vous.', after: 'Retire ce qui est faux.' },
    genres: { unit_weight: 'Les poids', aisle_order: 'L’ordre des rayons' },
    unitWeight: (food: string, unit: string, grams: number) =>
      `${food} : 1 ${unit}, c’est ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(grams)} g`,
    aisleOrder: (store: string, aisles: readonly string[]) => (aisles.length === 0 ? store : `${store} : ${aisles.join(', puis ')}`),
    stepDurations: 'Vos durées en cuisine',
    forget: (line: string) => `Oublier « ${line} »`,
    forgetAll: 'Tout oublier',
    forgetAllOf: (what: string) => `Tout oublier : ${what}`,
    more: 'Voir plus',
    forgotten: { strong: 'Oublié.', after: 'Je te le redemanderai.' },
    undone: 'C’est remis.',
    alreadyForgotten: 'C’était déjà oublié.',
    tooLate: 'Trop tard pour annuler : c’est oublié.',
    relearned: 'Je l’ai déjà réappris entre-temps.',
    gone: 'Ce que j’avais retenu n’existe plus.',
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
