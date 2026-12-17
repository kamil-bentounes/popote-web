import type { DataCategory } from '../api/ressources/popote-knows'

const number = new Intl.NumberFormat('fr-FR')
// Insécable avant l'unité : « g. » ne passe pas seul à la ligne.
const kcal = (value: number) => `${number.format(value)}\u00a0kcal`
const grams = (value: number) => `${number.format(value)}\u00a0g`

// Les phrases des réglages (spec « Foyer et réglages », § 3 à § 5), au mot près. Ne sont pas dans la spec, à confirmer : les noms que lit un
// lecteur d'écran (`topics`, `more`), « Sans prénom » (repris de « Notre foyer » d'« Entrer ») et la phrase d'un sujet encore à venir (`soon`).
type Agreement = '' | 'e' | 's' | 'es'
const count = (value: number) => new Intl.NumberFormat('fr-FR').format(value)
const plurals = new Intl.PluralRules('fr')
const inDays = (days: number) => `${count(days)} jour${days > 1 ? 's' : ''}`

export const settings = {
  title: 'Réglages',
  back: 'Retour',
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
  /**
   * § 4 : la ligne d'état de chaque carte, d'après ce que rend l'API (R1). Choix par défaut, révisables, que la spec ne donne pas :
   * « Sans appareil », les phrases de « Popote et moi » et le pluriel d'« Aide et bugs ».
   */
  states: {
    toSet: 'À régler',
    goals: (energy: number, protein: number) => `${kcal(energy)} · ${grams(protein)}`,
    goalsPending: (energy: number, protein: number) => `${kcal(energy)} · ${grams(protein)} dès demain`,
    notifications: { this_device: 'Sur cet appareil', other_device: 'À réactiver', off: 'Coupées' },
    noAppliance: 'Sans appareil',
    /** Au-delà de trois appareils (toujours deux autres au moins) : « Four, plaques et 6 autres ». */
    appliancesAndOthers: (shown: string, others: number) => `${shown} et ${count(others)} autres`,
    kitchen: (appliances: string, supplement: string) => `${appliances} · ${supplement}`,
    household: { two: 'Vous êtes deux', alone: 'Une place libre' },
    popote: {
      remaining: (percent: number) => `Il reste ${count(percent)}\u202f%`,
      full: { day: 'Limite du jour atteinte', month: 'Limite du mois atteinte', global: 'Limite atteinte' },
      resting: 'Au repos',
    },
    help: {
      fine: 'Tout va bien',
      open: (reports: number) => `${count(reports)} ${plurals.select(reports) === 'one' ? 'signalement' : 'signalements'} en cours`,
      fixed: (bugs: number) => `${count(bugs)} ${plurals.select(bugs) === 'one' ? 'bug réparé' : 'bugs réparés'}`,
      both: (open: string, fixed: string) => `${open}\u202f; ${fixed}`,
    },
  },
  more: 'Ton compte, tes données',
  lines: { account: 'Mon compte', data: 'Mes données', about: 'À propos' },

  /** § 5. Choix par défaut : la première fois, la bulle ne dit pas « Les jours passés gardent l'ancien objectif. » (il n'y en a pas). */
  goals: {
    bubble: { strong: 'Tes objectifs.', after: 'Rien d’autre à suivre\u202f: l’énergie et les protéines.' },
    perDay: 'par jour',
    energy: { name: 'Énergie', unit: 'kcal', spokenUnit: 'kilocalories par jour', between: (min: number, max: number) => `Entre ${number.format(min)} et ${kcal(max)}.` },
    protein: { name: 'Protéines', unit: 'g', spokenUnit: 'grammes par jour', between: (min: number, max: number) => `Entre ${number.format(min)} et ${grams(max)}.` },
    perMeal: { before: 'Un repas\u202f: environ ', energy: kcal, and: ' et ', protein: grams, after: '.' },
    notSet: 'Pas encore réglés',
    helpMe: 'Aide-moi à choisir',
    asBefore: 'Comme avant',
    seeOther: (name: string) => `Voir ceux de ${name}`,
    save: 'Enregistrer',
    confirm: {
      question: (energy: number, protein: number, firstTime: boolean) =>
        `${kcal(energy)} et ${grams(protein)}, ${firstTime ? 'dès aujourd’hui' : 'à partir de demain'}\u202f?`,
      after: 'Les jours passés gardent l’ancien objectif.',
      yes: 'Oui',
      no: 'Non',
    },
    done: { bubble: 'Réglé\u202f!', stamp: 'Réglé' },
    /**
     * § 5.1. Choix par défaut, révisables : le bouton qui mène du poids à la proposition (« Proposer ») et les noms lus des boutons du
     * compteur, que la spec ne donne pas.
     */
    help: {
      bubble: { strong: 'Trois questions, et je propose.', after: 'Je ne garde pas tes réponses. Ce calcul est fait pour les adultes.' },
      aim: { question: 'Tu veux…', keep: 'Tenir mon poids', lose: 'Perdre un peu', muscle: 'Prendre du muscle' },
      activity: { question: 'Tu bouges…', low: 'Peu', some: 'Un peu', high: 'Beaucoup' },
      weight: {
        question: 'Ton poids, à peu près\u202f?',
        unit: 'kg',
        less: 'Un kilo de moins',
        more: 'Un kilo de plus',
        between: (min: number, max: number) => `Entre ${min} et ${max}\u00a0kg.`,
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
        energy: (value: number, goal: number) => `Aujourd’hui\u202f: ${number.format(value)} / ${kcal(goal)}`,
        protein: (value: number, goal: number) => `Aujourd’hui\u202f: ${number.format(value)} / ${grams(goal)}`,
      },
    },
  },

  /**
   * « Ce que je mange » : décision du propriétaire du 14/11 (amendement 14), absente de la spec. Choix par défaut, révisables : la page
   * s'ouvre depuis « Mes objectifs » ; le régime est « Végétarien » ; les allergies sont les quatorze allergènes à déclarer, que le filtre
   * de « Cuisiner » sait vérifier ; tous les textes ci-dessous.
   */
  food: {
    title: 'Ce que je mange',
    open: 'Ce que je mange',
    back: 'Retour à «\u202fMes objectifs\u202f»',
    bubble: { strong: 'Ce que tu me dis ici, je m’en sers pour choisir les recettes.', after: 'L’autre le voit aussi, pour cuisiner pour vous deux.' },
    tastes: {
      title: 'Mes goûts',
      vegetarian: 'Végétarien',
      vegetarianHint: 'Ni viande ni poisson dans ce que je te propose.',
      moreProtein: 'Plus protéiné',
      moreProteinHint: 'Je mets en avant les recettes riches en protéines.',
    },
    allergies: {
      title: 'Mes allergies',
      unknown: 'Je ne connais pas tes allergies.',
      tell: 'Dire mes allergies',
      consent: {
        strong: 'Tes allergies sont une donnée de santé.',
        after:
          'Je m’en sers pour écarter des recettes, et elles partent au service qui me fait réfléchir quand il choisit pour toi. Tu peux les retirer quand tu veux\u202f: elles sont alors effacées.',
        accept: 'J’accepte',
        decline: 'Pas maintenant',
      },
      pick: 'Ce qui m’est interdit',
      none: 'Aucune allergie',
      save: 'Enregistrer',
      saved: 'C’est noté.',
      withdraw: 'Retirer mes allergies',
      withdrawQuestion: 'Retirer et effacer tes allergies\u202f? Je ne pourrai plus les écarter de ce que je propose.',
      withdrawYes: 'Retirer',
      withdrawNo: 'Garder',
      withdrawn: 'Tes allergies sont effacées.',
    },
    allergens: {
      peanut: 'Arachides',
      tree_nut: 'Fruits à coque',
      milk: 'Lait',
      egg: 'Œufs',
      gluten: 'Gluten',
      fish: 'Poisson',
      shellfish: 'Crustacés',
      soy: 'Soja',
      sesame: 'Sésame',
      mustard: 'Moutarde',
      celery: 'Céleri',
      lupin: 'Lupin',
      mollusc: 'Mollusques',
      sulphite: 'Sulfites',
    },
    other: {
      title: (name: string) => `Ce que mange ${name}`,
      vegetarian: 'Végétarien',
      moreProtein: 'Plus protéiné',
      // Au milieu de la phrase, les noms des allergènes perdent leur majuscule : « Allergies : arachides, lait. »
      allergies: (names: readonly string[]) => `Allergies\u202f: ${names.map((name) => name.toLocaleLowerCase('fr-FR')).join(', ')}.`,
      noAllergy: 'Aucune allergie.',
      unknownAllergies: 'Allergies pas encore dites.',
    },
  },

  // « La cuisine » (§ 7). Ne sont pas dans la spec, à confirmer : ce qui est annoncé après une écriture (`on`, `off`, `chosen…`), la
  // question de « … », le refus du nombre, « C'est bon », la feuille du complément sans produit, et la cuisine changée entre-temps
  // (reprise du § 8).
  kitchen: {
    bubble: { strong: 'La cuisine du foyer.', after: 'Je m’en sers pour choisir les recettes et préparer les sessions.' },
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
      capacityOf: (name: string) => `${name}\u202f: combien à la fois\u202f?`,
      capacityRange: 'Entre 1 et 8.',
      on: (label: string) => `Noté\u202f: ${label}.`,
      off: (name: string) => `Noté\u202f: sans ${name.toLocaleLowerCase('fr')}.`,
    },
    supplement: {
      title: 'Le complément',
      protein: (grams: number) => `${new Intl.NumberFormat('fr-FR').format(grams)} g de protéines pour 100 g`,
      none: 'Aucun',
      change: 'Changer',
      noFood: 'Aucun de vos produits n’a de protéines connues.',
      noProtein: 'Ce produit n’a pas de protéines connues.',
      chosen: (name: string) => `Noté\u202f: ${name} comme complément.`,
      chosenNone: 'Noté\u202f: aucun complément.',
    },
    meals: {
      title: 'Les repas à remplir',
      dinner: 'Les soirs',
      lunch: 'Les midis',
      chosen: ({ lunch, dinner }: { lunch: boolean; dinner: boolean }) =>
        `Noté\u202f: ${lunch && dinner ? 'les soirs et les midis' : dinner ? 'les soirs' : lunch ? 'les midis' : 'aucun repas'}.`,
    },
    stale: { strong: 'La cuisine vient de changer.', after: 'Regarde, puis recommence.' },
    // « Nos produits » (§ 7). Ne sont pas dans la spec, choix par défaut : la forme d'une ligne, les champs de la feuille et leurs
    // bornes dites, la question avant de retirer, et les phrases des refus autres que celui du complément.
    products: {
      title: 'Nos produits',
      values: (kcal: number, protein: number) => {
        const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
        return `${number.format(kcal)} kcal · ${number.format(protein)} g de protéines pour 100 g`
      },
      perGram: 'Au gramme',
      perUnit: (unit: string, grams: number) => `1 ${unit}, c’est ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(grams)} g`,
      empty: { strong: 'Rien d’appris pour l’instant.', after: 'Ça viendra en cuisinant.' },
      fields: {
        name: 'Le nom',
        kcal: 'Calories pour 100 g',
        protein: 'Protéines pour 100 g, en g',
        unit: 'L’unité',
        unitHelp: '«\u202fg\u202f» pour le compter au gramme, sinon «\u202fpot\u202f», «\u202ftranche\u202f»…',
        weight: 'Le poids d’une unité, en g',
      },
      invalid: {
        name: 'Un nom de 1 à 80 caractères.',
        kcal: 'Un nombre entre 0 et 900.',
        protein: 'Un nombre entre 0 et 100.',
        unit: 'Une unité de 1 à 20 caractères.',
        weight: 'Un poids entre 1 et 5 000 g.',
      },
      save: 'Enregistrer',
      remove: 'Retirer ce produit',
      confirm: {
        question: (name: string) => `Retirer ${name}\u202f?`,
        after: 'Ce qui est déjà noté ne change pas.',
        yes: 'Retirer',
        keep: 'Garder',
      },
      nameTaken: 'Un autre produit porte déjà ce nom.',
      needsProtein: 'C’est ton complément\u202f: il lui faut des protéines.',
      isSupplement: { strong: 'C’est ton complément.', after: 'Choisis-en un autre d’abord.' },
      stale: { strong: 'Ce produit vient de changer.', after: 'Regarde, puis recommence.' },
      gone: 'Ce produit a déjà été retiré.',
      corrected: (name: string) => `Noté\u202f: ${name} corrigé.`,
      removed: (name: string) => `${name} retiré.`,
    },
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
    genres: { unit_weight: 'Les poids', ingredient_word: 'Les mots des recettes', aisle_order: 'L’ordre des rayons' },
    unitWeight: (food: string, unit: string, grams: number) =>
      `${food}\u202f: 1 ${unit}, c’est ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(grams)} g`,
    ingredientWord: (word: string, food: string) => `${word}, c’est ${food}`,
    aisleOrder: (store: string, aisles: readonly string[]) => (aisles.length === 0 ? store : `${store}\u202f: ${aisles.join(', puis ')}`),
    stepDurations: 'Vos durées en cuisine',
    forget: (line: string) => `Oublier «\u202f${line}\u202f»`,
    forgetAll: 'Tout oublier',
    forgetAllOf: (what: string) => `Tout oublier\u202f: ${what}`,
    more: 'Voir plus',
    forgotten: { strong: 'Oublié.', after: 'Je te le redemanderai.' },
    undone: 'C’est remis.',
    alreadyForgotten: 'C’était déjà oublié.',
    tooLate: 'Trop tard pour annuler\u202f: c’est oublié.',
    relearned: 'Je l’ai déjà réappris entre-temps.',
    gone: 'Ce que j’avais retenu n’existe plus.',
    // « De toi » (§ 7) : la bulle, le vide et « Tout oublier de moi » sont de la spec ; le reste est choisi par défaut, à relire.
    aboutYou: {
      title: 'De toi',
      intro: { strong: 'Voilà ce que je sais de toi.', after: 'Corrige ou retire ce qui est faux.' },
      empty: 'Rien d’appris pour l’instant.',
      readFailed: 'Je n’arrive pas à relire ce que je sais de toi.',
      facts: 'Ce que tu m’as dit',
      householdFacts: 'Ce que vous m’avez dit',
      habits: 'Tes habitudes',
      habitItems: (items: readonly { name: string; usual_quantity: number; unit: string }[]) =>
        items.map(({ name, usual_quantity: quantity, unit }) => `${name} ${quantity} ${unit}`).join(' · '),
      review: { question: 'Toujours vrai\u202f?', yes: 'Oui, toujours' },
      scope: { legend: 'Pour qui\u202f?', moi: 'Pour moi', foyer: 'Pour le foyer' },
      value: 'Ce que c’est',
      values: {
        saute_le_petit_dejeuner: 'Pas de petit-déjeuner',
        petit_dejeuner_sucre: 'Petit-déjeuner sucré',
        petit_dejeuner_sale: 'Petit-déjeuner salé',
        dejeuner_hors_de_la_maison: 'Le midi dehors',
        diner_leger: 'Dîner léger',
        gouter: 'Un goûter',
        four: 'Four',
        micro_ondes: 'Micro-ondes',
        plaques: 'Plaques',
        robot_cuiseur: 'Robot cuiseur',
        friteuse_sans_huile: 'Friteuse à air',
        mixeur: 'Mixeur',
        cuiseur_vapeur: 'Cuiseur vapeur',
        autocuiseur: 'Autocuiseur',
        barbecue: 'Barbecue',
        cuisine_chaque_soir: 'Cuisine chaque soir',
        cuisine_le_week_end: 'Cuisine le week-end',
        cuisine_en_avance: 'Cuisine en avance',
        repas_rapides_en_semaine: 'Repas rapides en semaine',
      },
      name: 'Le nom',
      nameInvalid: 'De 1 à 80 caractères.',
      nameTaken: 'Tu as déjà une habitude de ce nom.',
      quantity: (food: string, unit: string) => `${food}, en ${unit}`,
      quantityRange: (step: number) => (step === 5 ? 'De 5 à 200, de 5 en 5.' : 'De 1 à 20.'),
      outdated: 'Un aliment a changé depuis\u202f: seul le nom se corrige.',
      factTaken: 'Je le sais déjà pour le foyer.',
      factsFull: 'J’en sais déjà beaucoup pour le foyer\u202f: retires-en un d’abord.',
      stale: { strong: 'Ça vient de changer.', after: 'Regarde, puis recommence.' },
      save: 'Enregistrer',
      forgetFact: 'Oublier ce fait',
      forgetHabit: 'Oublier cette habitude',
      confirm: {
        question: (line: string) => `Oublier «\u202f${line}\u202f»\u202f?`,
        fact: 'Je te le redemanderai.',
        habit: 'Les repas déjà notés ne changent pas.',
        yes: 'Oublier',
        keep: 'Garder',
      },
      corrected: 'C’est corrigé.',
      forgotten: 'Oublié.',
      alreadyGone: 'C’était déjà oublié.',
      forgetMe: 'Tout oublier de moi',
      forgetMeConfirm: { question: 'Tout oublier de toi\u202f?', after: 'Tes faits et tes habitudes s’effacent. Je te les redemanderai.', yes: 'Tout oublier' },
      forgotMe: 'J’ai tout oublié de toi.',
      forgetMeStopped: 'Je n’ai rien oublié. Réessaie.',
    },
  },

  // « Mes données » (§ 11). Les choses et les colonnes sont celles du tableau de la spec ; l'API rend des codes, l'écran n'écrit aucune
  // durée. Ne sont pas dans la spec, à confirmer : « Les images de tes signalements », « Ce que tu fais oublier à Popote… », la forme des
  // durées et des suites (« 12 mois » se dit « 1 an »), et ce que dit une lecture en échec.
  // `\u00a0` : un guillemet ne passe pas seul à la ligne.
  data: {
    intro: { strong: 'Tes données sont à toi.', after: 'Les voilà.' },
    kept: 'Ce que Popote garde',
    columns: { thing: 'La chose', duration: 'Combien de temps', onDeletion: 'Si tu supprimes ton compte' },
    // `agreement` : la fin que prend un participe accordé au nom (« effacés », « effacée »).
    things: {
      meals_and_settings: { name: 'Tes repas notés, tes réglages', agreement: 's' },
      goals_and_history: { name: 'Tes objectifs et leur historique daté', agreement: 's' },
      facts_and_habits: { name: 'Tes faits et tes habitudes', agreement: 's' },
      popote_thread: { name: 'Le fil de ta conversation avec Popote', agreement: '' },
      words_to_popote: { name: 'Ce que tu as écrit ou dit à Popote, mot à mot', agreement: '' },
      usage_counter: { name: 'Le compteur de ce que tu as demandé à Popote', agreement: '' },
      bug_report_images: { name: 'Les images de tes signalements', agreement: 'es' },
      closed_bug_report_texts: { name: 'Le texte de tes signalements fermés', agreement: '' },
      household_data: { name: 'Les recettes, le frigo, le budget du foyer', agreement: 's' },
      bank_operations: { name: 'Les opérations de la banque', agreement: 'es' },
      photos_read: { name: 'Les photos lues pour une recette ou un ticket', agreement: 'es' },
      capture_photos: { name: 'Les photos de saisie (frigo, étiquette)', agreement: 'es' },
      signed_in_device: { name: 'Ton appareil connecté (session)', agreement: '' },
      sent_notifications: { name: 'Les notifications envoyées', agreement: 'es' },
      abandoned_notifications: { name: 'Les notifications abandonnées', agreement: 'es' },
      model_call_log: { name: 'Le journal des appels au modèle', agreement: '' },
      popote_feedback: { name: 'Tes «\u00a0Ce n’est pas ça\u00a0», sans ta phrase', agreement: 's' },
      kept_phrases: { name: 'Les phrases que tu m’as laissé garder pour me corriger', agreement: 'es' },
      private_set_phrases: { name: 'Les phrases gardées, sorties de l’appli vers mes essais privés', agreement: 'es' },
      account_after_departure: { name: 'Ton compte, après un départ du foyer', agreement: '' },
      forgotten_snapshot: { name: 'Ce que tu fais oublier à Popote, le temps d’«\u00a0Annuler\u00a0»', agreement: '' },
    },
    untilAccountDeletion: 'jusqu’à la suppression de ton compte',
    whileHouseholdExists: 'tant que le foyer existe',
    days: inDays,
    months: (months: number) => (months > 0 && months % 12 === 0 ? `${count(months / 12)} an${months > 12 ? 's' : ''}` : `${count(months)} mois`),
    untilReadEnd: (agreement: Agreement) => `effacé${agreement} à la fin de la lecture`,
    untilClosed: 'jusqu’à «\u00a0Réparé\u00a0» ou «\u00a0Fermé\u00a0»',
    afterClosure: (days: number) => `${inDays(days)} après la clôture`,
    erasedNow: (agreement: Agreement, backupDays: number | null) =>
      `effacé${agreement} tout de suite${backupDays === null ? '' : `, puis des sauvegardes sous ${inDays(backupDays)}`}`,
    anonymised: (agreement: Agreement) => `rendu${agreement} anonyme${agreement.endsWith('s') ? 's' : ''} tout de suite`,
    staysWithHousehold: (agreement: Agreement) => (agreement.endsWith('s') ? 'restent au foyer' : 'reste au foyer'),
    notApplicable: 'sans objet',
    readFailed: 'Je n’arrive pas à relire ce que je garde.',
    retry: 'Réessayer',
    download: {
      title: 'Télécharger mes données',
      button: 'Télécharger',
      // La liste fermée de ce que le fichier contient (spec § 11) ; sans foyer, la première seule.
      contents: {
        mine: 'À toi\u202f: ton profil (prénom, adresse mail, couleur), tes objectifs et leur historique, tes repas notés, tes réglages, tes faits, tes habitudes et le fil de ta conversation avec Popote, tes signalements (texte, état, réponse).',
        household:
          'Ce que tu lis dans l’appli, du foyer et de l’autre\u202f: les recettes, le frigo, les sessions de cuisine, le budget commun et tout ce qui y est lisible (revenus, charges, avances, parts, saisies), la semaine, ses repas et ses objectifs.',
        never: 'Jamais ce qui n’est lisible que par l’autre\u202f: ses signalements, son adresse, ses faits, ses habitudes et le fil de sa conversation avec Popote.',
      },
    },
    eraseAll: 'Tout effacer',
    deleteAccount: 'Supprimer mon compte',
  },

  // « À propos » (§ 11). Ne sont pas dans la spec, à confirmer : « Rien de neuf pour l'instant. », ce que dit une lecture en échec et les
  // phrases des licences, et « Version inconnue. ».
  about: {
    version: (version: string | null) => (version === null ? 'Version inconnue.' : `Version ${version}`),
    news: 'Quoi de neuf',
    nothingNew: 'Rien de neuf pour l’instant.',
    readFailed: 'Je n’arrive pas à relire les nouveautés.',
    retry: 'Réessayer',
    licences: 'Licences',
    fonts: 'Les polices Fredoka et Nunito sont sous licence SIL Open Font License 1.1.',
    fontLicence: (font: string) => `La licence de ${font}`,
    drawings: 'La marmite, le soleil et les icônes sont dessinés pour Popote.',
  },

  // « Popote et moi » (§ 9). « Ma voix » est le titre du prototype ; « Bonjour ! », sans prénom, n'est pas dans la spec.
  popote: {
    /**
     * § 9.1 : aucun chiffre ici, tous viennent de l'API. Choix par défaut, révisables, que la spec ne donne pas : le titre du bloc, le nom
     * lu des jauges, « Ça repart à 6 h. » tant que le jour n'est pas plein, les deux phrases du partage, celle d'un compteur vide et
     * celle du repos pour une autre cause que le jour ou le mois.
     */
    usage: {
      title: 'Ce qu’on m’a demandé',
      bubble: 'Voilà ce que tu m’as demandé.',
      day: 'Aujourd’hui',
      month: 'Ce mois-ci',
      used: { day: 'Pris aujourd’hui', month: 'Pris ce mois-ci' },
      remaining: (percent: number) => `Il reste ${count(percent)}\u202f%`,
      reached: { day: 'Limite du jour atteinte', month: 'Limite du mois atteinte' },
      dayBack: { open: (time: string) => `Ça repart à ${time}.`, full: (time: string) => `Je reviens à ${time}.` },
      monthBack: (day: number) => `Ça repart le ${day === 1 ? '1er' : day}.`,
      shared: 'Vous le partagez à deux\u202f: c’est le compteur du foyer.',
      alone: 'Ce compteur est à toi seul.',
      uncounted: 'Je ne compte rien pour l’instant.',
      resting: {
        day: 'J’ai atteint ma limite pour aujourd’hui.',
        month: 'J’ai atteint ma limite du mois.',
        // « pas », non « plus » : sans cause connue (aucun modèle admis, une panne), Popote n'a peut-être jamais répondu.
        other: 'Je ne peux pas répondre pour l’instant.',
        after: 'Les réglages restent à l’écran.',
      },
      readFailed: 'Je n’arrive pas à lire mon compteur.',
    },
    voice: {
      title: 'Ma voix',
      speaks: 'Popote parle',
      listen: 'Écouter',
      hello: (name: string | null) => (name === null ? 'Bonjour\u202f!' : `Bonjour ${name}\u202f!`),
      unavailable: 'Pas disponible sur cet appareil.',
    },
    /**
     * § 9.3, les deux listes de la spec, sans élément commun. Choix par défaut, révisables : le service est dit avec ce que l'API en
     * rend (son nom, où il tourne, ce qu'il garde, l'entraînement et la relecture humaine), et la voix, celle de l'appareil (R-A1).
     */
    knowledge: {
      title: 'Ce que je sais de toi',
      see: 'Voir',
      back: 'Retour à «\u202fPopote et moi\u202f»',
      // Les listes sont celles que rend l'API ; chaque code a ses mots, la même ligne d'une liste à l'autre. Hors spec, à relire : les mots de
      // ce que la spec ne nommait pas (la journée de l'autre, les courses, les goûts du foyer, les photos, la dictée), la troisième liste et la lecture en échec.
      read: { title: 'Ce que je lis dans l’appli pour te répondre' },
      sent: { title: 'Ce qui part au service qui me fait réfléchir', freeText: 'Toute phrase que tu m’écris ou me dis, les prénoms du foyer masqués' },
      never: { title: 'Ce qui ne part jamais' },
      categories: {
        first_name: 'Ton prénom',
        email_address: 'Ton adresse mail',
        household_name: 'Le nom du foyer',
        other_member_day: 'La journée de l’autre\u202f: ses objectifs, ses jauges, ses repas',
        weight: 'Ton poids\u202f: il ne quitte pas ton téléphone (si tu me l’écris, c’est une phrase comme une autre)',
        my_goals: 'Tes objectifs',
        my_meals: 'Ce que tu notes avoir mangé',
        week: 'La semaine du foyer',
        fridge: 'Le frigo',
        shopping: 'Les courses',
        recipes: 'Vos recettes',
        facts: 'Ce que j’ai retenu de toi et du foyer',
        allergies: 'Les allergies, pour juger une recette que j’invente',
        tastes: 'Les goûts du foyer\u202f: végétarien, plus de protéines',
        photos: 'Les photos que tu me montres\u202f: ticket, étiquette, prix',
        voice: 'Ce que tu me dictes',
      } satisfies Record<DataCategory, string>,
      readFailed: 'Je n’arrive pas à relire ce que je sais de toi.',
      services: {
        title: (count: number) => (count > 1 ? 'Ces services sont extérieurs à Popote.' : 'Ce service est extérieur à Popote.'),
        where: (location: string) => `Où il tourne\u202f: ${location}.`,
        kept: (kept: string) => `Ce qu’il en garde\u202f: ${kept}.`,
        trains: 'Il peut s’en servir pour entraîner ses modèles.',
        humanReview: 'Une personne peut les relire.',
      },
      voice: 'Ma voix est celle de ton appareil\u202f: rien ne part pour me faire parler.',
      remembered: 'Ce que j’ai retenu',
      data: 'Mes données',
    },
  },

  // « Notre foyer » (§ 8, § 8.1). Ne sont pas dans la spec, choix par défaut à confirmer : le nom du crayon, « Annuler », le refus du nom
  // (repris de l'API), ce qui est annoncé après un renommage, les noms des six couleurs et de la couleur prise, la phrase du prénom,
  // le lien vers les membres à deux.
  ourHousehold: {
    bubble: { strong: 'Le foyer, son nom et ses couleurs.', after: 'Tout se change ici.' },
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
      done: { mine: 'Ça te va bien\u202f!', theirs: 'Ça lui va bien\u202f!' },
      taken: {
        strong: (name: string) => `${name} vient de prendre cette couleur.`,
        /** La couleur choisie pour l'autre vient d'être donnée à qui lit : elle ne se dit pas à la troisième personne. */
        mine: 'C’est maintenant ta couleur.',
        after: 'Choisis-en une autre.',
      },
      changed: {
        mine: 'Ta couleur vient de changer.',
        theirs: (name: string) => `La couleur de ${name} vient de changer.`,
        after: 'Regarde, puis recommence.',
      },
    },
    freeSeat: 'Une place libre',
    invite: 'Inviter quelqu’un',
    full: 'Vous êtes deux, le foyer est complet.',
    members: 'Les membres du foyer',
    alone: 'Tu es seul(e) dans le foyer.',
    leave: 'Quitter le foyer',
    deleteAccount: 'Supprimer mon compte',
    firstName: { before: 'Ton prénom se change dans ', link: 'Mon compte', after: '.' },
  },
} as const
