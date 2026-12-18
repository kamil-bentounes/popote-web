import type { Aisle, Quantity } from '../api/ressources/shopping'
import { lowerFirst, ofName } from '../shopping/written'
import type { Phrase } from './budget'
import { allergiesUnknown, dayLimitReached } from './cooking'

// Les textes de la liste de courses (spec du monde Cuisiner, § 9), au mot près. Les quantités et l'estimation arrivent déjà écrites
// (`src/shopping/written.ts`). Les phrases marquées « proposé » manquent à la spec : elles sont demandées au propriétaire.
const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
/** « Oignons », « Pommes de terre » : le premier mot du nom porte la marque du pluriel. */
const PLURAL_NAME = /^\S+[sx](?:\s|$)/i

const IN_AISLE = {
  produce: 'aux fruits et légumes',
  butcher_fish: 'à la boucherie',
  chilled: 'au rayon frais',
  frozen: 'aux surgelés',
  dry_savory: 'à l’épicerie salée',
  dry_sweet: 'à l’épicerie sucrée',
  drinks: 'aux boissons',
  cleaning: 'au rayon entretien',
  hygiene: 'au rayon hygiène',
  other: 'dans les autres rayons',
} satisfies Record<Aisle, string>

export const shopping = {
  heading: 'Les courses',
  backHome: 'Retour à l’accueil',
  /** Proposé, sur le modèle de « Je regarde où on en est… ». */
  loading: 'Je regarde la liste…',

  /** § 9.2 : la bulle. */
  bubble: {
    summary: (count: number, estimate: string | null): Phrase => ({
      strong: `${count} ${isOne(count) ? 'article' : 'articles'}${estimate === null ? '' : `, environ ${estimate}`}.`,
      after: ' Rangés dans l’ordre de ton magasin.',
    }),
    /** Proposé : la spec ne dit pas la liste vide. */
    empty: { strong: 'Rien à acheter pour l’instant.' } satisfies Phrase,
    /** § 9.2 : « Léa vient de la changer. » ; proposé quand la liste ne dit pas qui (un menu l'a changée). */
    changedBy: (name: string): Phrase => ({ strong: `${name} vient de la changer.` }),
    changed: { strong: 'Cette ligne vient de changer.', after: ' Regarde, et réessaie.' } satisfies Phrase,
    /** Proposé : « Non, j'en ai » ou « Non, je le fais sans » sur une ligne qu'entre-temps plus aucune recette ne demande (`409 pas_une_recette`). */
    notForARecipe: { strong: 'Plus aucune recette ne demande cette ligne.', after: ' Retire-la si tu n’en veux plus.' } satisfies Phrase,
    /** § 9.2 dit « Le riz est déjà utilisé : je ne retire que 0 g. » ; la liste ne donne pas l'article du nom (question posée). */
    used: (removed: string, name: string): Phrase => ({ strong: 'Déjà utilisé.', after: ` Je ne retire que ${removed} ${ofName(name)}.` }),
    /** Proposé, sur le modèle de « Pas sûr que ce soit noté. » d'« Aujourd'hui ». */
    unsure: { strong: 'Pas sûr que ce soit fait.', after: ' Réessaie.' } satisfies Phrase,
    refused: { strong: 'Oups, ça n’a pas marché.', after: ' Réessaie.' } satisfies Phrase,
    /** Proposé : ce que dit la bulle d'un article ajouté, ou déjà à acheter. */
    added: (name: string): Phrase => ({ strong: `${name} est sur la liste.` }),
    alreadyOnList: { strong: 'C’est déjà sur la liste.' } satisfies Phrase,
    /** § 9.5 : une session est prête. */
    ready: { strong: 'Tout est là\u202f!', after: ' On cuisine quand tu veux.' } satisfies Phrase,
    /** § 9.5 : « On peut cuisiner ! La muscade reste sur ta liste. » ; la liste ne donne pas l'article du nom : le compte est proposé. */
    finished: (left: number): Phrase => ({
      strong: 'On peut cuisiner\u202f!',
      after: left === 0 ? '' : ` ${left} ${isOne(left) ? 'article reste' : 'articles restent'} sur ta liste.`,
    }),
    /** Proposé : « Je repasserai » quand des ingrédients qui comptent restent ; la session attend (§ 9.4). */
    kept: (left: number): Phrase => ({
      strong: 'Noté, tu repasseras.',
      after: ` ${left} ${isOne(left) ? 'article reste' : 'articles restent'} à reprendre.`,
    }),
    /** Proposé, sur le modèle de « Cette ligne vient de changer. » : le remplaçant n'est plus sûr (une allergie dite entre-temps). */
    substituteRefused: { strong: 'Ce remplaçant ne va plus.', after: ' Regarde, et réessaie.' } satisfies Phrase,
    /** « Remplacer » quand Popote a atteint sa limite du jour (§ 4.7). */
    dayLimit: dayLimitReached,
  },

  /** § 9.2 : « Léa est à la boucherie », le rayon de son dernier cochage. Hors la boucherie, les rayons sont proposés. */
  otherIn: (name: string, aisle: Aisle) => `${name} est ${IN_AISLE[aisle]}`,

  /** « 2 / 23 », et ce qu'un lecteur d'écran en lit (proposé). */
  counter: {
    shown: (done: number, total: number) => `${done} / ${total}`,
    read: (done: number, total: number) => `${done} ${isOne(done) ? 'article pris' : 'articles pris'} sur ${total}`,
  },

  /** § 9.2 : les rayons, dans l'ordre du magasin que rend l'API. */
  aisles: {
    produce: 'Fruits et légumes',
    butcher_fish: 'Boucherie, poissonnerie',
    chilled: 'Frais',
    frozen: 'Surgelés',
    dry_savory: 'Épicerie salée',
    dry_sweet: 'Épicerie sucrée',
    drinks: 'Boissons',
    cleaning: 'Entretien',
    hygiene: 'Hygiène',
    other: 'Autre',
  } satisfies Record<Aisle, string>,

  line: {
    /** « Riz : 300 g pris » (§ 9.2) : la quantité d'une ligne cochée. */
    taken: (quantity: string) => `${quantity} pris`,
    /** « curry + gratin » */
    recipes: (titles: string[]) => titles.join(' + '),
    /** « ajouté par Léa », « ajouté par toi » (§ 9.1) ; sans nom connu, « ajouté à la main ». */
    addedBy: (name: string | null) => (name === null ? 'ajouté à la main' : `ajouté par ${name}`),
    addedByMe: 'ajouté par toi',
    atHome: (quantity: string) => `tu en as ${quantity}`,
    atHomeUnknown: 'tu en as, quantité inconnue',
    toResume: 'à reprendre',
    /** Proposé : ce que le lecteur d'écran dit de l'initiale posée sur une ligne que l'autre a cochée (§ 9.2). */
    checkedBy: (name: string) => `coché par ${name}`,
    /** Proposé : un article « Le remettre à chaque fois ». */
    recurring: 'à chaque fois',
    /** Proposé, sur le modèle du « … » d'une session. */
    more: (name: string) => `Plus d’actions pour ${name}`,
    /** Sous la ligne qu'on glisse vers la droite (§ 9.3). */
    swipeRemove: 'Retirer',
    /** Sous la ligne qu'on glisse vers la gauche (§ 9.4). */
    swipeNotFound: 'Pas trouvé',
    /** § 19 : « En attente. » sur la ligne, avec son icône. */
    pending: 'En attente.',
  },

  /** § 19 : sans réseau, ce que dit la page (proposé pour la liste de la dernière lecture). */
  offline: {
    lastRead: 'La liste affichée est celle de la dernière lecture.',
    stay: 'Reste sur cette page jusqu’au retour du réseau.',
    /** Proposé : un article ajouté sans réseau, qu'aucune ligne ne montre encore. */
    addWaiting: (name: string) => `${name} ira sur la liste au retour du réseau.`,
  },

  /** § 9.2 : la carte « Déjà chez toi ». */
  atHome: {
    count: (count: number) => `${count} ${isOne(count) ? 'ingrédient' : 'ingrédients'} déjà chez toi`,
    see: 'Voir',
    /** § 9.1 : « Oignons : il t'en faut 3, tu en as 5 ». */
    needed: (quantity: string) => `il t’en faut ${quantity}`,
    outOf: 'Je n’en ai plus',
    title: (name: string) => `Plus ${ofName(name)}\u202f?`,
    /**
     * § 9.2 dit « Plus d'oignons ? Je les retire… » ; un nom au singulier (proposé) se dit par « l' », qui vaut au masculin comme au
     * féminin : la liste ne donne pas le genre du nom.
     */
    explain: (name: string) =>
      PLURAL_NAME.test(name) ? 'Je les retire de ton placard et je les mets sur la liste.' : 'Je l’enlève de ton placard et je l’ajoute à la liste.',
    confirm: 'D’accord',
  },

  /** § 9.3 : « Ajouter un article » ; les libellés, les erreurs et les unités sont proposés. */
  add: {
    open: 'Ajouter un article',
    name: 'L’article',
    quantity: 'Combien\u202f? (facultatif)',
    unit: 'Unité',
    units: { g: 'g', cl: 'cl', piece: 'pièces' } satisfies Partial<Record<Quantity['unit'], string>>,
    submit: 'Ajouter',
    noName: 'Dis-moi quoi acheter.',
    badQuantity: 'Une quantité en chiffres, plus grande que zéro, ou rien.',
    wholePieces: 'Un nombre entier de pièces.',
    /** « Au dixième près, à partir de 0,1 g. » : ce que la liste écrit, et l'API prend, au plus fin. */
    tooFine: (unit: string) => `Au dixième près, à partir de 0,1 ${unit}.`,
    /** « Au plus 100 000 g. » : le plafond de l'API, pour une unité. */
    tooMuch: (limit: string) => `Au plus ${limit}.`,
  },

  /** § 9.3, § 9.4 : le « … » d'une ligne. « Changer de rayon », « Ne plus le remettre » et le titre du choix du rayon sont proposés. */
  lineSheet: {
    remove: 'Retirer',
    notFound: 'Pas trouvé',
    move: 'Changer de rayon',
    recurringOn: 'Le remettre à chaque fois',
    recurringOff: 'Ne plus le remettre',
    close: 'Fermer',
    whichAisle: 'Dans quel rayon\u202f?',
  },

  /**
   * § 9.4 : « Pas d'épinards frais ? » et ses trois choix. La spec dit le remplaçant avec son article (« Des épinards surgelés ») : la
   * liste ne le donne pas, le nom est écrit tel quel.
   */
  notFound: {
    title: (name: string) => `Pas ${ofName(name)}\u202f?`,
    replace: 'Remplacer',
    later: 'Je repasserai',
    without: 'On fait sans',
    proposal: (quantities: string) => `${quantities === '' ? '' : `, ${quantities}`}\u202f: ça marche pareil.`,
    /**
     * § 9.4 : le remplaçant prend tout le besoin de la recette, pas seulement ce que la ligne achetait ; ce que le placard a de l'aliment
     * remplacé y reste. Sans cette phrase, « Oignon surgelé, 6 » pour une ligne « Oignon 3 · tu en as 3 » semble oublier les 3.
     */
    keptAtHome: (quantity: string | null) =>
      `C’est pour tout ce qu’il en faut\u202f: ce que tu en as déjà${quantity === null ? '' : ` (${quantity})`} reste au placard.`,
    accept: 'D’accord',
    noProposal: 'Je n’ai pas de remplaçant sûr.',
    /** Proposé : la question au modèle n'a pas abouti (réseau, refus) ; rien n'a été écrit. */
    searchFailed: { strong: 'Je n’ai pas réussi à chercher.', after: ' Réessaie.' } satisfies Phrase,
    allergiesUnknown,
  },

  /**
   * § 9.5 : « J'ai fini », toujours actif. « Il en reste 1 : muscade. » sans l'article du nom (la liste ne le donne pas) ; pour la
   * même raison, un seul article se dit par « l' », qui vaut au masculin comme au féminin.
   */
  finish: {
    open: 'J’ai fini',
    title: (names: string[]) => {
      const [only] = names
      return names.length === 1 && only !== undefined ? `Il en reste 1\u202f: ${lowerFirst(only)}.` : `Il en reste ${names.length}.`
    },
    question: 'On en fait quoi\u202f?',
    haveThem: (count: number) => (count === 1 ? 'Je l’ai déjà' : 'Je les ai déjà'),
    keepThem: 'Je repasserai',
    remove: (count: number) => (count === 1 ? 'On l’enlève' : 'Enlève-les'),
  },

  /** § 9.3 : retirer un ingrédient qui compte demande pour ses recettes. « cette recette » (titre inconnu) est proposé. */
  removeRecipe: {
    title: (name: string, titles: (string | null)[]) =>
      `Sans ${lowerFirst(name)}, pas ${titles.map((title) => ofName(title ?? 'cette recette')).join(' ni ')}.`,
    question: (count: number) => (count === 1 ? 'Je l’enlève du menu\u202f?' : 'Je les enlève du menu\u202f?'),
    yes: 'Oui',
    no: 'Non, j’en ai',
    /** Proposé : après « Pas trouvé › On fait sans », la recette se fait sans l'ingrédient qu'on n'a pas trouvé. */
    without: 'Non, je le fais sans',
  },
}
