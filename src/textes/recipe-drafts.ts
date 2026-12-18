import type { CheckCode, Container, DraftChange, DraftFailure, DraftSource, Scope } from '../api/ressources/recipe-drafts'
import { dayLimitReached } from './cooking'

// Les textes d'« Ajouter une recette » et de son récapitulatif (spec du monde Cuisiner, § 8), au mot près ; les marqués « Proposé »
// n'ont pas de texte dans la spec.
const plurals = new Intl.PluralRules('fr')
const things = (count: number) => `${count} ${plurals.select(count) === 'one' ? 'chose' : 'choses'}`
// Un texte contient au plus vingt recettes (l'API) ; au-delà de dix, Popote compte en chiffres.
const COUNT_WORDS: Readonly<Record<number, string>> = {
  2: 'deux',
  3: 'trois',
  4: 'quatre',
  5: 'cinq',
  6: 'six',
  7: 'sept',
  8: 'huit',
  9: 'neuf',
  10: 'dix',
}

/** Une phrase de Popote : le début en gras, la suite en clair. */
export interface Said {
  strong: string
  after: string
}

const unavailable: Said = { strong: 'Je n’ai pas réussi à lire.', after: ' Réessaie dans un instant.' }

// Au repos, « Coller un texte » est fermé : Popote ne renvoie qu'à ce qui reste ouvert.
const linkRefused = (resting: boolean): Said => ({
  strong: 'Je ne peux pas lire cette adresse.',
  after: resting ? ' Tu peux l’écrire toi-même.' : ' Colle plutôt le texte.',
})

/** Un `429` qui dit combien attendre, comme la lecture d'une étiquette dans « Aujourd'hui ». */
export const tooFast = (wait: string): Said => ({ strong: 'Trop de demandes.', after: ` Réessaie dans ${wait}.` })

export const addRecipe = {
  heading: 'Ajouter une recette',
  back: 'Retour aux recettes',
  // Le texte du prototype (captures 15 à 23).
  hello: { strong: 'Ta recette, comme tu veux.', after: ' Je m’occupe du reste.' },
  // Proposé : au repos (P9), seules une page qui publie sa recette (lue sans modèle) et « L’écrire moi-même » se passent de Popote.
  resting: { strong: 'Je me repose.', after: ' Je lis encore une page qui publie sa recette\u202f; sinon, tu peux l’écrire toi-même.' },
  reading: 'Je lis…',
  tiles: { text: 'Coller un texte', photo: 'Prendre en photo', link: 'Un lien', dictation: 'La dicter' },
  invent: 'Invente-moi une recette',
  manual: 'L’écrire moi-même',
  text: {
    title: 'Coller un texte',
    label: 'Ta recette',
    help: 'Ses ingrédients et ses étapes, d’un seul tenant.',
    read: 'Lire',
    // Proposé.
    tooShort: 'C’est un peu court pour une recette\u202f: colle-la en entier.',
    // Proposé.
    tooLong: 'C’est trop long pour une seule recette\u202f: colle-la seule.',
  },
  // Proposé, sauf « C’est tout », « Micro ouvert » (§ 11.5) et « Je t’écoute… » (le mode vocal d’« Aujourd’hui ») : la spec ne dit
  // que la coupure.
  dictation: {
    title: 'La dicter',
    help: 'Dis ta recette\u202f: ses ingrédients, puis ses étapes.',
    listening: 'Je t’écoute…',
    open: 'Micro ouvert',
    paused: 'En pause. Touche le micro pour reprendre.',
    timeUp: '3 minutes, c’est le plus long que j’écoute. Touche «\u00a0C’est tout\u00a0».',
    refused: 'Le micro est refusé. Autorise-le dans les réglages du navigateur, ou colle le texte.',
    failed: 'Je n’ai pas pu écouter. Réessaie, ou colle le texte.',
    unsupported: 'Ton navigateur ne sait pas écouter une dictée. Colle plutôt le texte.',
    cut: 'Couper le micro',
    resume: 'Reprendre l’écoute',
    restart: 'Recommencer',
    paste: 'Coller un texte',
    done: 'C’est tout',
    tooShort: 'C’est un peu court pour une recette\u202f: dis-la en entier.',
    tooLong: 'C’est trop long pour une seule recette\u202f: dis-la seule.',
  },
  // Les deux lignes d'avant l'envoi (`mask` et `where`) sont celles du § 8.1 ; le reste est proposé.
  photo: {
    title: 'Prendre en photo',
    mask: { strong: 'Masque ta carte bancaire et ta carte de fidélité', after: ' avant de photographier.' },
    where: 'Ta photo part chez un service installé aux États-Unis, qui la lit\u202f; elle est supprimée dès que la lecture est finie.',
    help: 'Une à trois photos de la même recette\u202f: une page, une capture d’écran.',
    add: 'Ajouter une photo',
    page: (count: number) => `Page ${count}`,
    remove: (count: number) => `Retirer la page ${count}`,
    preparing: 'Je prépare la photo…',
    tooMany: 'Trois photos au plus\u202f: retires-en une pour en ajouter une autre.',
    kept: (count: number) => `Trois photos au plus\u202f: j’ai gardé ${count === 1 ? 'la première' : `les ${count} premières`}.`,
    unreadable: 'Je ne sais pas ouvrir cette photo. Choisis-en une autre.',
    tooHeavy: 'Cette photo est trop lourde, même réduite. Choisis-en une autre.',
    tooHeavyTogether: 'Ces photos sont trop lourdes ensemble\u202f: retires-en une.',
    read: 'Lire',
  },
  link: {
    title: 'Un lien',
    label: 'L’adresse de la page',
    read: 'Lire',
    refused: (resting: boolean) => {
      const { strong, after } = linkRefused(resting)
      return strong + after
    },
  },
  // Pourquoi une lecture n'a pas abouti, selon la raison que l'API en donne.
  failure: (reason: DraftFailure, source: DraftSource, resting: boolean): Said => {
    switch (reason) {
      case 'illegible':
        // Proposé, hors photo.
        if (source === 'photo') return { strong: 'Je n’arrive pas à lire.', after: ' Reprends la photo, bien à plat.' }
        if (source === 'dictation')
          return { strong: 'Je n’arrive pas à lire.', after: ' Redis la recette\u202f: ses ingrédients et ses étapes.' }
        return { strong: 'Je n’arrive pas à lire.', after: ' Colle la recette elle-même\u202f: ses ingrédients et ses étapes.' }
      case 'too_large':
        // Proposé : une page ne se coupe pas en deux. Trop longue sans recette publiée, ou recette publiée trop grande : l'API ne les
        // distingue pas, ces mots valent pour les deux.
        if (source === 'link')
          return {
            strong: 'Cette page est trop longue pour un brouillon.',
            after: resting ? ' Tu peux l’écrire toi-même.' : ' Colle plutôt la recette elle-même.',
          }
        // Proposé : les mots de l'API.
        return { strong: 'C’est trop long pour un brouillon.', after: ' Coupe la recette en deux.' }
      case 'link_refused':
        return linkRefused(resting)
      case 'quota_exhausted':
        return { strong: 'Plus de lecture ce mois-ci\u202f:', after: ' ça repart le 1er. Tu peux l’écrire toi-même.' }
      // Proposé, pour un lien : une page qui publie sa recette se lit sans modèle ; seule une page qui ne la publie pas l'attend.
      case 'assistant_limited':
        if (source === 'link')
          return { strong: 'Cette page ne publie pas sa recette\u202f:', after: ' je la lirai à mon retour. Tu peux aussi l’écrire toi-même.' }
        return dayLimitReached
      // Aucun modèle n'est admis pour cette lecture : réessayer n'y change rien.
      case 'not_yet':
        if (source === 'link')
          return { strong: 'Cette page ne publie pas sa recette\u202f:', after: ' je ne sais pas encore la lire. Tu peux l’écrire toi-même.' }
        return { strong: 'Je ne sais pas encore lire ça.', after: ' Tu peux l’écrire toi-même.' }
      // Les raisons d'une invention (`not_held`, `declined`) ont leurs mots dans `invention.failure`.
      case 'not_held':
      case 'declined':
      case 'unavailable':
        return unavailable
    }
  },
  unavailable,
  again: 'Reprendre',
} as const

const list = new Intl.ListFormat('fr', { type: 'conjunction' })
const counted = (count: number, [one, many]: readonly [string, string]) => `${count} ${plurals.select(count) === 'one' ? one : many}`

const LINES = { ingredient: ['ingrédient', 'ingrédients'], step: ['étape', 'étapes'] } as const
const DONE = { changed: 'changé', added: 'ajouté', removed: 'retiré' } as const

/**
 * Ce qu'une phrase a changé, compté par sorte de ligne (« j'ai changé le titre et retiré 1 ingrédient ») : les lignes changées ou
 * ajoutées s'éclairent, mais les retirées ne se voient plus ; `null` quand rien n'a changé.
 */
function madeChanges(changes: readonly DraftChange[]): string | null {
  const clauses = (['changed', 'added', 'removed'] as const).flatMap((change) => {
    const objects: string[] = change === 'changed' && changes.some(({ part }) => part === 'title') ? ['le titre'] : []
    for (const part of ['ingredient', 'step'] as const) {
      const count = changes.filter((line) => line.part === part && line.change === change).length
      if (count > 0) objects.push(counted(count, LINES[part]))
    }
    return objects.length === 0 ? [] : [`${DONE[change]} ${list.format(objects)}`]
  })
  return clauses.length === 0 ? null : `j’ai ${list.format(clauses)}`
}

/** Les mots du champ qui réécrit une recette en une phrase : l'ajuster quand elle est inventée, dire ce qui ne va pas sinon. */
export interface AdjustWords {
  label: string
  help: string
  send: string
  refused: { empty: string; tooLong: string }
  /** Ce qui se dit sous le champ éteint quand Popote se repose (P9) : l'API refuserait la réécriture. */
  resting: string
}

const notHeld: Said = { strong: 'Je n’ai pas trouvé de recette qui tienne\u202f:', after: ' essaie une autre envie.' }
const notInvented: Said = { strong: 'Je n’ai pas réussi à inventer.', after: ' Réessaie dans un instant.' }

/**
 * Inventer une recette (spec § 8.5). Les phrases d'un refus le disent au mot près quand la spec l'écrit (le frigo seul, le quota du
 * mois) ; les autres reprennent les mots de l'API, ou sont « Proposé ». Un aliment refusé est cité tel que la table le nomme, sans
 * article : son genre n'est pas connu. Ce qu'il manque se dit par le nom court que l'API donne avec son article (« la courgette »,
 * « des œufs ») ; deux crèmes de lait n'en font qu'une à acheter.
 */
export const invention = {
  heading: 'Inventer une recette',
  back: 'Retour à l’ajout',
  backToRecipes: 'Retour aux recettes',
  hello: { strong: 'Une envie\u202f?', after: ' Dis-moi, je t’invente une recette.' },
  // Proposé : au repos (P9), l'invention échouerait, et « Réessaie dans un instant » échouerait encore.
  resting: { strong: 'Je me repose.', after: ' Je n’invente plus pour l’instant\u202f: tout le reste de l’appli marche.' },
  // Proposé : la spec ne dit pas la question des pastilles, que la bulle pose déjà.
  scopes: 'Avec quoi\u202f?',
  scope: { fridge: 'Avec mon frigo', plus3: '+ 3 courses', free: 'Libre' } satisfies Record<Scope, string>,
  // Proposé.
  wish: 'Ton envie',
  wishHelp: 'Par exemple\u202f: un truc réconfortant avec mes épinards et le jambon.',
  wishRefused: { empty: 'Dis-moi ton envie.', tooLong: 'Ton envie en 300 caractères au plus.' },
  invent: 'Inventer',
  inventing: 'J’invente…',
  untested: 'Inventée, jamais testée',
  toBuy: 'à acheter',
  /** La bulle d'une recette inventée : ce qu'il manque, quand l'invention vient d'avoir lieu ; sinon, une invitation (Proposé). */
  made: (title: string, toBuy: readonly string[] | null): Said => {
    if (toBuy === null) return { strong: `${title}.`, after: ' Dis-moi ce que tu changes, ou garde-la.' }
    // Proposé : rien à acheter.
    if (toBuy.length === 0) return { strong: `${title}.`, after: ' Tu as tout ce qu’il faut.' }
    return { strong: `${title}.`, after: ` Il te manque ${list.format(new Set(toBuy))}.` }
  },
  allergiesUnknown: 'Je ne connais pas tes allergies\u202f: cette recette n’en tient pas compte.',
  // Proposé : l'API dit quelles lignes ont changé, pas comment (« je mets du skyr ») ; l'écran les éclaire, la bulle les compte.
  adjusting: {
    label: 'Ce que tu changes',
    help: 'Par exemple\u202f: sans crème.',
    send: 'Ajuster',
    refused: { empty: 'Dis-moi ce que tu changes.', tooLong: 'Ce que tu changes en 300 caractères au plus.' },
    // Proposé.
    resting: 'Je me repose\u202f: je n’ajuste plus la recette pour l’instant. Tu peux déjà la garder.',
  } satisfies AdjustWords,
  adjusted: (phrase: string, changes: readonly DraftChange[]): Said => {
    const made = madeChanges(changes)
    return { strong: `${phrase}\u202f:`, after: made === null ? ' rien n’a changé, dis-le autrement\u202f?' : ` ${made}.` }
  },
  changed: 'changée',
  changedTitle: 'changé',
  another: 'Autre idée',
  /** Pourquoi une invention n'a pas abouti, selon la raison qu'en donne l'API ou son brouillon `failed`. */
  failure: (reason: DraftFailure): Said => {
    switch (reason) {
      case 'quota_exhausted':
        return { strong: 'Plus d’invention ce mois-ci\u202f:', after: ' ça repart le 1er.' }
      case 'declined':
        return { strong: 'Je ne peux pas inventer pour cette envie\u202f:', after: ' dis-la autrement.' }
      case 'assistant_limited':
        return dayLimitReached
      case 'not_yet':
        return { strong: 'Je ne sais pas encore inventer de recette.', after: ' Choisis plutôt une des tiennes.' }
      case 'not_held':
      case 'too_large':
        return notHeld
      case 'illegible':
      case 'link_refused':
      case 'unavailable':
        return notInvented
    }
  },
  /**
   * Ce qui ne tient pas, et l'aliment en cause : « avec ton frigo seul » est de la spec ; le reste est proposé. Sans le périmètre
   * (une recette rouverte par son adresse), l'ingrédient manquant se dit sans lui.
   */
  notHeld: (why: string | undefined, food: string | undefined, scope: Scope | null): Said => {
    if (food !== undefined && why === 'needs_ingredient') {
      if (scope === 'fridge') return { strong: 'Je n’y arrive pas avec ton frigo seul\u202f:', after: ` il faut «\u00a0${food}\u00a0».` }
      if (scope === 'plus3') return { strong: 'Je n’y arrive pas avec trois courses\u202f:', after: ` il faudrait aussi «\u00a0${food}\u00a0».` }
      return { strong: 'Je n’y arrive pas avec ce que tu as\u202f:', after: ` il faut «\u00a0${food}\u00a0».` }
    }
    if (food !== undefined && why === 'allergen')
      return { strong: 'Je n’y arrive pas sans risque pour vos allergies\u202f:', after: ` «\u00a0${food}\u00a0» pourrait en contenir.` }
    if (food !== undefined && why === 'diet')
      return { strong: 'Je n’y arrive pas sans viande ni poisson\u202f:', after: ` il faudrait «\u00a0${food}\u00a0».` }
    return notHeld
  },
} as const

/** Pourquoi une recette lue ou écrite n'a pas été corrigée en une phrase. */
export type FixFailure = 'declined' | 'empty' | 'quota_exhausted' | 'assistant_limited' | 'unavailable'

/**
 * « Dire ce qui ne va pas » dans une recette lue ou écrite (spec § 8.4) : Popote corrige et récapitule ce qu'elle a changé. Proposé,
 * sauf le nom et l'exemple ; un refus reprend les mots de l'API.
 */
export const fix = {
  adjusting: {
    label: 'Dire ce qui ne va pas',
    help: 'Par exemple\u202f: tu as coupé l’étape 3 en deux.',
    send: 'Corriger',
    refused: { empty: 'Dis-moi ce qui ne va pas.', tooLong: 'Ce qui ne va pas en 300 caractères au plus.' },
    // Proposé.
    resting: 'Je me repose\u202f: je ne corrige plus la recette pour l’instant. Tu peux la corriger toi-même, ligne par ligne.',
  } satisfies AdjustWords,
  fixing: 'Je corrige…',
  recap: (changes: readonly DraftChange[]): Said => {
    const made = madeChanges(changes)
    return made === null ? { strong: 'Rien n’a changé\u202f:', after: ' dis-le autrement\u202f?' } : { strong: 'C’est corrigé\u202f:', after: ` ${made}.` }
  },
  failure: (reason: FixFailure): Said => {
    switch (reason) {
      case 'declined':
        return { strong: 'Je n’ai pas su corriger la recette ainsi\u202f:', after: ' dis-le autrement.' }
      case 'empty':
        return { strong: 'Il n’y a encore rien à corriger\u202f:', after: ' écris d’abord la recette.' }
      case 'quota_exhausted':
        return { strong: 'Plus de lecture ce mois-ci\u202f:', after: ' ça repart le 1er. Corrige-la toi-même, ligne à ligne.' }
      case 'assistant_limited':
        return dayLimitReached
      case 'unavailable':
        return { strong: 'Je n’ai pas réussi à corriger.', after: ' Réessaie dans un instant.' }
    }
  },
} as const

export const recipeDraft = {
  back: 'Retour à l’ajout',
  backToRecipes: 'Retour aux recettes',
  // Proposé : un brouillon que l'API ne trouve pas.
  gone: {
    title: 'Brouillon introuvable',
    help: 'Il a expiré, ou c’est le brouillon d’un autre membre.',
  },
  reading: 'Je lis…',
  read: { strong: 'J’ai lu ta recette.', after: ' Regarde si j’ai bon.' },
  written: { strong: 'À toi d’écrire.', after: ' Le titre, les parts, les ingrédients, les étapes.' },
  // Proposé : la correction d'une recette gardée (spec § 8.4) ; « Retour » revient à sa fiche.
  correction: { strong: 'Corrige ce qui ne va pas.', after: ' Je recalcule le reste.' },
  backFromCorrection: 'Retour',
  ticket: 'Le récapitulatif',
  untitled: 'Sans titre',
  servings: (count: number) => `Pour ${count} ${plurals.select(count) === 'one' ? 'part' : 'parts'}`,
  // Proposé : la spec ne dit pas la ligne des parts quand elles manquent.
  noServings: 'Pour combien de parts\u202f?',
  recognized: 'reconnu',
  ingredients: 'Ingrédients',
  steps: 'Étapes',
  howLong: 'combien de temps\u202f?',
  values: 'Les valeurs par part',
  toCompute: 'à calculer',
  missing: (count: number) => `Il me manque ${things(count)}`,
  keep: 'Garder la recette',
  keepAnyway: 'Garder quand même',
  allThere: (kcal: string | null): Said => ({
    strong: 'Tout y est.',
    after: kcal === null ? ' Tu la gardes\u202f?' : ` ${kcal} par part. Tu la gardes\u202f?`,
  }),
  // Proposé : l'écran montrait une version ou une question que l'API n'a plus.
  moved: { strong: 'Ça a bougé entre-temps.', after: ' Voici où on en est.' },
  // Proposé : les refus de garder une correction.
  correctionRefused: {
    recipeChanged: 'La recette a changé depuis que tu la corriges. Rouvre-la depuis sa fiche pour repartir de la version à jour.',
    cooking: 'Elle est en cuisine en ce moment. Garde ta correction une fois la session finie.',
    // Sans sujet : l'autre membre du foyer a pu la corriger.
    replaced: 'Elle a déjà été corrigée\u202f: corrige plutôt votre version.',
    seeCopy: 'Voir votre version',
    // L'autre membre l'a supprimée pendant la correction : la correction reste, à garder à part.
    deleted: 'Cette recette a été supprimée entre-temps. Ta correction peut devenir une nouvelle recette.',
    keepAsNew: 'La garder comme nouvelle recette',
  },
  // Proposé.
  toVerify: { strong: 'Une étape est à vérifier', after: ' avant de garder.' },
  // Spec § 8.4 : un texte qui contient plusieurs recettes, à garder ensemble ou séparées avant tout le reste.
  parts: {
    seen: (titles: readonly string[]): Said => ({
      strong: `J’en vois ${COUNT_WORDS[titles.length] ?? titles.length}\u202f:`,
      after: ` ${titles.slice(0, -1).join(', ')}, et ${titles.at(-1)}. Je les garde ensemble, ou séparées\u202f?`,
    }),
    together: 'Ensemble',
    apart: 'Séparées',
    // Proposés.
    heading: 'Les recettes du texte',
    separated: (kept: string, others: readonly string[]) =>
      `C’est séparé. ${kept} reste ici, ${others.length === 1 ? `${others[0]} a son brouillon` : 'les autres ont chacune leur brouillon'}.`,
    open: (title: string) => `Ouvrir ${title}`,
  },
  kept: {
    stamp: 'Gardée',
    said: 'C’est rangé dans tes recettes.',
    // Proposé.
    see: 'Voir la recette',
    session: {
      ask: 'Je l’ajoute à la session\u202f?',
      yes: (servings: number) => `Oui, ${servings} ${plurals.select(servings) === 'one' ? 'part' : 'parts'}`,
      no: 'Pas cette fois',
      // Proposés.
      added: 'C’est au menu.',
      see: 'Voir le menu',
    },
  },
  dishPhoto: {
    keep: 'Garder cette photo pour le plat',
    // Proposés.
    picture: 'Ta première photo',
    sending: 'J’ajoute la photo…',
    failed: { strong: 'Je n’ai pas pu ajouter la photo.', after: ' La recette, elle, est gardée.' },
    again: 'Réessayer',
  },
} as const

const CONTAINER: Record<Container, string> = {
  pot: 'Un pot',
  box: 'Une boîte',
  can: 'Une conserve',
  bag: 'Un sachet',
  pack: 'Un paquet',
  bottle: 'Une bouteille',
  jar: 'Un bocal',
}

// Proposé : ce qui sort des bornes du § 8.6, dit en clair.
const CHECK: Record<CheckCode, string> = {
  oven_temperature: 'Un four sous 50 °C ou au-dessus de 300 °C\u202f?',
  step_too_long: 'Plus de 12 heures pour une étape\u202f?',
  undercooked: 'Une cuisson bien courte pour ce qu’elle cuit.',
  energy_per_serving: 'Une part bien riche, ou bien maigre.',
  mass_per_serving: 'Une part bien lourde, ou bien légère.',
  salt_per_serving: 'Plus de 5 g de sel par part.',
}

/**
 * Les questions de Popote, une à la fois (§ 8.3), au mot près pour celles que la spec écrit ; les autres sont « Proposé ». La
 * ligne, l'étape ou l'aliment est cité tel que la recette l'écrit.
 */
export const draftQuestions = {
  servings: { strong: 'Pour combien de parts\u202f?', after: ' Ce n’était pas écrit.' },
  // Proposé : une recette qu'on écrit soi-même n'a rien eu à lire.
  servingsToWrite: { strong: 'Pour combien de parts\u202f?', after: '' },
  // Proposé : la spec dit « La crème : laquelle ? », mais la ligne n'a pas de genre.
  confirmFood: (line: string): Said => ({ strong: `«\u00a0${line}\u00a0»\u202f: lequel de ces aliments\u202f?`, after: '' }),
  // Proposé : sans aucun aliment à proposer, on cherche d'emblée.
  confirmFoodSearch: (line: string): Said => ({ strong: `«\u00a0${line}\u00a0»\u202f: c’est quel aliment\u202f?`, after: ' Cherche-le.' }),
  containerWeight: (container: Container, food: string): Said => ({
    strong: `${CONTAINER[container]}, c’est combien\u202f?`,
    after: ` (${food})`,
  }),
  // Proposé.
  pieceWeight: (food: string): Said => ({ strong: `«\u00a0${food}\u00a0»\u202f: une pièce, c’est combien\u202f?`, after: '' }),
  // Proposé.
  measureWeight: (line: string): Said => ({ strong: `«\u00a0${line}\u00a0»\u202f: ça pèse combien\u202f?`, after: '' }),
  quantity: (line: string): Said => ({ strong: `«\u00a0${line}\u00a0»\u202f: quelle quantité\u202f?`, after: '' }),
  duration: (step: string): Said => ({ strong: `«\u00a0${step}\u00a0»\u202f: combien de temps\u202f?`, after: '' }),
  // Proposé.
  verifyStep: (step: string, checks: readonly CheckCode[]): Said => ({
    strong: `«\u00a0${step}\u00a0»\u202f: à vérifier.`,
    after: checks.map((check) => ` ${CHECK[check]}`).join(''),
  }),
  choices: 'Les réponses',
  other: 'Autre',
  notCounted: 'Un filet (pas compté)',
  /** À côté de grammes ou de pièces : « un filet » de lentilles ou de jaunes d'œufs ne veut rien dire. */
  notCountedWeighed: 'Pas compté',
  keepStep: 'Je la garde telle quelle',
  answer: 'Répondre',
  servingsLabel: 'Combien de parts\u202f?',
  gramsLabel: 'Combien de grammes\u202f?',
  minutesLabel: 'Combien de minutes\u202f?',
  quantityLabel: 'Quelle quantité\u202f?',
  unitLabel: 'Quelle unité\u202f? (facultatif)',
  searchLabel: 'Chercher un aliment',
  // Proposé.
  noFood: 'Aucun aliment à ce nom.',
  // Proposé : les bornes de l'API, dites en clair.
  bounds: {
    servings: 'Un nombre entier de parts, de 1 à 20.',
    grams: 'Plus de 0 g, et 5 000 g au plus.',
    minutes: 'Un nombre entier de minutes, de 1 à 2\u202f880 (48 heures)\u202f: 90 pour 1\u00a0h\u00a030.',
    quantity: 'Plus de 0, et 100 000 au plus.',
  },
} as const

/**
 * Corriger le récapitulatif (§ 8.4) : toucher une ligne l'ouvre. « Retirer », « Ajouter un ingrédient » et « Ajouter une étape »
 * sont de la spec ; le reste est proposé. La ligne citée l'est telle que la recette l'écrit.
 */
export const draftEdits = {
  line: (text: string) => `Corriger «\u00a0${text}\u00a0»`,
  step: (rank: number) => `Corriger l’étape ${rank}`,
  title: 'Le titre',
  lineLabel: 'La ligne',
  quantity: 'Quantité (facultatif)',
  unit: 'Unité (facultatif)',
  // Proposé : « reconnu » quand Popote en est sûre, « proposé » sur une ligne « laquelle ? », « choisi » une fois changé à la main.
  food: { recognized: 'Aliment reconnu\u202f:', proposed: 'Aliment proposé\u202f:', chosen: 'Aliment choisi\u202f:' },
  noFood: 'aucun',
  changeFood: 'Changer l’aliment',
  notCounted: 'Pas compté (le sel, un filet d’huile)',
  stepLabel: 'L’étape',
  minutes: 'Durée en minutes (facultatif)',
  nature: 'Sa nature',
  unknownNature: 'je ne sais pas',
  appliance: 'L’appareil',
  noAppliance: 'Aucun',
  temperature: 'Température en °C (facultatif)',
  save: 'Enregistrer',
  remove: 'Retirer',
  cancel: 'Annuler',
  addIngredient: 'Ajouter un ingrédient',
  addStep: 'Ajouter une étape',
  move: (rank: number) => `Déplacer l’étape ${rank}`,
  moveHelp: 'Glisse-la, ou flèches haut et bas.',
  write: { line: 'Écris la ligne.', step: 'Écris l’étape.', title: 'Écris le titre.' },
  lineDisagrees: (written: string) => `La ligne commence par ${written}\u202f: mets la même quantité, ou corrige la ligne.`,
  temperatureBounds: 'Entre 0 et 1 000 °C.',
  full: { ingredients: '60 ingrédients au plus.', steps: '40 étapes au plus.' },
  /** La ligne ouverte où l'on a écrit, quand on en touche une autre. */
  unsaved: { strong: 'Pas encore enregistré.', after: ' Je jette ce que tu as écrit\u202f?' },
  keepWriting: 'Continuer d’écrire',
  discard: 'Jeter',
} as const
