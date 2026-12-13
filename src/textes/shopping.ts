import type { Aisle } from '../api/ressources/shopping'
import { ofName } from '../shopping/written'
import type { Phrase } from './budget'

// Les textes de la liste de courses (spec du monde Cuisiner, § 9), au mot près. Les quantités et l'estimation arrivent déjà écrites
// (`src/shopping/written.ts`). Les phrases marquées « proposé » manquent à la spec : elles sont demandées au propriétaire.
const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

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
    /** § 9.2 dit « Le riz est déjà utilisé : je ne retire que 0 g. » ; la liste ne donne pas l'article du nom (question posée). */
    used: (removed: string, name: string): Phrase => ({ strong: 'Déjà utilisé.', after: ` Je ne retire que ${removed} ${ofName(name)}.` }),
    /** Proposé, sur le modèle de « Pas sûr que ce soit noté. » d'« Aujourd'hui ». */
    unsure: { strong: 'Pas sûr que ce soit fait.', after: ' Réessaie.' } satisfies Phrase,
    refused: { strong: 'Oups, ça n’a pas marché.', after: ' Réessaie.' } satisfies Phrase,
  },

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
    /** La spec dit « ajouté par Léa » : la liste ne nomme pas qui l'a ajouté (question posée). */
    manual: 'ajouté à la main',
    atHome: (quantity: string) => `tu en as ${quantity}`,
    atHomeUnknown: 'tu en as, quantité inconnue',
    toResume: 'à reprendre',
    /** § 19 : « En attente. » sur la ligne, avec son icône. */
    pending: 'En attente.',
  },

  /** § 19 : sans réseau, ce que dit la page (proposé pour la liste de la dernière lecture). */
  offline: {
    lastRead: 'La liste affichée est celle de la dernière lecture.',
    stay: 'Reste sur cette page jusqu’au retour du réseau.',
  },

  /** § 9.2 : la carte « Déjà chez toi ». */
  atHome: {
    count: (count: number) => `${count} ${isOne(count) ? 'ingrédient' : 'ingrédients'} déjà chez toi`,
    see: 'Voir',
    outOf: 'Je n’en ai plus',
    title: (name: string) => `Plus ${ofName(name)} ?`,
    explain: 'Je les retire de ton placard et je les mets sur la liste.',
    confirm: 'D’accord',
  },
}
