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
    help: 'Aide-moi à choisir',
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
} as const
