import type { EmptyReason } from '../recipes/useRecipeBrowser'
import type { Phrase } from './budget'
import type { Appliance, LineState, RecipeFilter, RecipeSheet, StepNature, ValuesUnknownReason } from '../api/ressources/recipes'

// Les textes de la liste des recettes et de leur fiche (spec du monde Cuisiner, § 7.1 et § 7.2), au mot près.
const plurals = new Intl.PluralRules('fr')
const ingredients = (count: number) => `${count} ${plurals.select(count) === 'one' ? 'ingrédient' : 'ingrédients'}`
const partWord = (count: number) => (plurals.select(count) === 'one' ? 'part' : 'parts')
// « Session du 16 déc. » finit déjà sa phrase.
const sentence = (words: string) => (words.endsWith('.') ? words : `${words}.`)

export const recipes = {
  heading: 'Les recettes',
  backToWorld: 'Retour à Cuisiner',
  search: 'Cherche une recette, un ingrédient',
  filtersLabel: 'Filtres',
  filters: {
    quick: 'Rapide',
    protein: 'Protéiné',
    freezable: 'Se congèle',
    with_fridge: 'Avec mon frigo',
    never_cooked: 'Jamais essayée',
    liked: 'On aime',
    mine: 'Mes recettes',
  } satisfies Record<RecipeFilter, string>,
  clearFilters: 'Tout effacer',
  untitled: 'Sans titre',
  forYou: (duration: string) => `${duration} pour toi`,
  missing: (count: number) => (count === 0 ? 'tout est là' : `il manque ${ingredients(count)}`),
  more: 'Voir la suite',
  offline: 'Je lirai les recettes quand le réseau revient.',
  // Ce que la bulle dit d'une liste vide dépend de ce qui l'a vidée : aucun filtre ni recherche, c'est que le foyer n'a aucune recette.
  nothing: {
    filtered: { strong: 'Rien ne correspond.', after: ' Enlève un filtre, ou demande-moi d’inventer.' },
    searched: { strong: 'Rien ne correspond.', after: ' Cherche autrement, ou demande-moi d’inventer.' },
    none: { strong: 'Pas encore de recette.', after: ' Ajoute la première, ou demande-moi d’en inventer une.' },
  } satisfies Record<EmptyReason, Phrase>,
  // Proposé : au repos (P9), Popote n'invente plus, la bulle ne le propose pas.
  nothingResting: {
    filtered: { strong: 'Rien ne correspond.', after: ' Enlève un filtre.' },
    searched: { strong: 'Rien ne correspond.', after: ' Cherche autrement.' },
    none: { strong: 'Pas encore de recette.', after: ' Ajoute la première.' },
  } satisfies Record<EmptyReason, Phrase>,
  add: 'Ajouter une recette',
  invent: 'Inventer une recette',
} as const

export const recipeSheet = {
  back: 'Retour',
  provenance: {
    catalogue: 'Du catalogue de Popote',
    added: 'Ajoutée par vous',
    invented: 'Inventée par Popote',
  } satisfies Record<RecipeSheet['provenance'], string>,
  forYou: 'pour toi',
  inAll: 'en tout',
  summary: 'En bref',
  // La tuile des parts : « pour 4 » en grand, « parts » dessous.
  servings: { value: (count: number) => `pour ${count}`, label: partWord },
  assumed: 'supposé',
  values: 'Les valeurs',
  perServing: 'par part',
  protein: (amount: string) => `${amount} de protéines`,
  valuesDetail: 'Le détail des valeurs',
  detail: { fiber: 'Fibres', carb: 'Glucides', fat: 'Lipides' },
  unknown: 'Valeurs inconnues\u202f:',
  // La raison la plus fréquente parmi les lignes qui empêchent le calcul (spec § 4.4) : « 2 ingrédients sans quantité ».
  unknownReason: (reason: ValuesUnknownReason, count: number): string => {
    if (reason === 'no_servings') return 'la recette n’écrit pas ses parts'
    const said: Record<LineState, string> = {
      to_confirm: 'à confirmer',
      how_much: 'sans poids connu',
      no_quantity: 'sans quantité',
      not_recognized: plurals.select(count) === 'one' ? 'pas reconnu' : 'pas reconnus',
      // L'API ne les donne pas pour raison : un ingrédient reconnu ou un assaisonnement n'empêchent pas le calcul.
      recognized: 'à revoir',
      seasoning: 'à revoir',
    }
    return `${ingredients(count)} ${said[reason]}`
  },
  appliances: 'Appareils',
  /** Les appareils du catalogue, dans l'ordre de la spec (celui de « Mes appareils »). */
  appliance: {
    four: 'Four',
    plaques: 'Plaques',
    micro_ondes: 'Micro-ondes',
    autocuiseur: 'Autocuiseur',
    robot_cuiseur: 'Robot cuiseur',
    blender: 'Blender',
    batteur: 'Batteur',
    air_fryer: 'Friteuse à air',
  } satisfies Record<Appliance, string>,
  temperatures: (degrees: readonly number[]) => degrees.map((celsius) => `${celsius}\u00a0°C`).join(' puis '),
  ingredients: 'Ingrédients',
  // L'étiquette d'une ligne dont l'aliment ou la quantité manque (spec § 8.2).
  lineState: {
    to_confirm: 'laquelle\u202f?',
    how_much: 'combien\u202f?',
    seasoning: 'pas compté',
    no_quantity: 'quelle quantité\u202f?',
    not_recognized: 'pas reconnu',
  } satisfies Record<Exclude<LineState, 'recognized'>, string>,
  steps: 'Étapes',
  // Proposé : des recettes du catalogue n'ont que leurs ingrédients.
  noSteps: 'Cette recette n’écrit pas ses étapes.',
  nature: { hands: 'tes gestes', watch: 'à surveiller', alone: 'sans toi' } satisfies Record<StepNature, string>,
  // Avant la pastille « sans toi » et son attente : « 5 min de gestes, puis sans toi 40 min ».
  handsBefore: 'de gestes, puis',
  estimated: 'estimé',
  toCheck: 'à vérifier',
  servingsLabel: 'Parts',
  fewer: 'Une part de moins',
  more: 'Une part de plus',
  tooMany: 'C’est plus de 3 fois la recette.',
  add: (count: number) => `Ajouter\u202f: ${count} ${partWord(count)}`,
  // Proposé : un menu ne prend que 1 à 20 parts ; la fiche d'une recette écrite pour plus s'ouvre à 20 et dit pourquoi.
  menuMax: (written: number, max: number) => `Écrite pour ${written} parts\u202f; un menu en prend ${max} au plus.`,
  // Proposés : la spec dit le geste (§ 7.2), pas les phrases qui suivent.
  toMenu: {
    which: 'Dans quel menu\u202f?',
    added: (session: string) => sentence(`C’est au menu\u202f: ${session}`),
    already: (session: string) => sentence(`Elle est déjà au menu\u202f: ${session}`),
    see: 'Voir le menu',
    noMenu: 'Aucun menu n’est ouvert.',
    open: 'Ouvrir un menu',
    closed: 'Ce menu n’est plus ouvert.',
  },
  like: 'On aime',
  never: 'Plus jamais',
  fix: 'Corriger',
  // Proposé : la spec ne dit pas les refus de « Corriger ».
  fixRefused: {
    stale: 'Elle a changé entre-temps. Regarde-la, puis redis-le.',
    tooLarge: 'Elle est trop longue pour que je la corrige ici.',
    // Sans sujet : l'autre membre du foyer a pu la corriger.
    replaced: 'Elle a déjà été corrigée\u202f: corrige plutôt votre version.',
    seeCopy: 'Voir votre version',
  },
  remove: 'Supprimer',
  offline: 'Je la lirai quand le réseau revient.',
  // Proposé : supprimée par l'autre membre, ou un lien vers une recette d'un autre foyer.
  gone: {
    title: 'Cette recette n’existe plus',
    help: 'Elle a été supprimée, ou n’est pas dans votre foyer.',
    back: 'Retour aux recettes',
  },
  said: {
    like: 'Popote la reproposera.',
    never: 'Elle n’est plus proposée ni listée, sauf par «\u00a0Mes recettes\u00a0».',
    undone: 'C’est défait.',
    stale: 'Quelqu’un l’a changé entre-temps\u202f: voici ce qui est posé.',
  },
  removal: {
    title: 'Supprimer cette recette\u202f?',
    warning: 'Elle disparaît de vos recettes. Ça ne se défait pas.',
    confirm: 'Supprimer',
    keep: 'Garder',
    close: 'Fermer',
    cooked: 'Elle a déjà été cuisinée\u202f: elle ne se supprime plus. «\u00a0Plus jamais\u00a0» la retire de la liste.',
    // Proposée : la spec dit seulement « jamais cuisinée » (§ 7.2).
    onMenu: 'Elle est au menu\u202f: retire-la du menu, puis supprime-la.',
    catalogue: 'Une recette du catalogue ne se supprime pas. «\u00a0Plus jamais\u00a0» la retire de la liste.',
    stale: 'Elle a changé entre-temps. Regarde-la, puis redis-le.',
  },
} as const
