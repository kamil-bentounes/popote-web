import type { DraftFailure, DraftSource } from '../api/ressources/recipe-drafts'

// Les textes d'« Ajouter une recette » et de son récapitulatif (spec du monde Cuisiner, § 8), au mot près ; les marqués « Proposé »
// n'ont pas de texte dans la spec.
const plurals = new Intl.PluralRules('fr')

/** Une phrase de Popote : le début en gras, la suite en clair. */
export interface Said {
  strong: string
  after: string
}

const unavailable: Said = { strong: 'Je n’ai pas réussi à lire.', after: ' Réessaie dans un instant.' }

export const addRecipe = {
  heading: 'Ajouter une recette',
  back: 'Retour aux recettes',
  // Le texte du prototype (captures 15 à 23).
  hello: { strong: 'Ta recette, comme tu veux.', after: ' Je m’occupe du reste.' },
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
    tooShort: 'C’est un peu court pour une recette : colle-la en entier.',
    // Proposé.
    tooLong: 'C’est trop long pour une seule recette : colle-la seule.',
  },
  link: {
    title: 'Un lien',
    label: 'L’adresse de la page',
    read: 'Lire',
    refused: 'Je ne peux pas lire cette adresse. Colle plutôt le texte.',
  },
  // Pourquoi une lecture n'a pas abouti, selon la raison que l'API en donne.
  failure: (reason: DraftFailure, source: DraftSource): Said => {
    switch (reason) {
      case 'illegible':
        // Proposé, hors photo.
        return source === 'photo'
          ? { strong: 'Je n’arrive pas à lire.', after: ' Reprends la photo, bien à plat.' }
          : { strong: 'Je n’arrive pas à lire.', after: ' Colle la recette elle-même : ses ingrédients et ses étapes.' }
      case 'too_large':
        // Proposé : les mots de l'API.
        return { strong: 'C’est trop long pour un brouillon.', after: ' Coupe la recette en deux.' }
      case 'link_refused':
        return { strong: 'Je ne peux pas lire cette adresse.', after: ' Colle plutôt le texte.' }
      case 'quota_exhausted':
        return source === 'invented'
          ? { strong: 'Plus d’invention ce mois-ci :', after: ' ça repart le 1er.' }
          : { strong: 'Plus de lecture ce mois-ci :', after: ' ça repart le 1er. Tu peux l’écrire toi-même.' }
      case 'not_held':
        // Proposé : la raison précise vient avec l'invention.
        return { strong: 'Je n’y arrive pas avec ce que tu as.', after: ' Redis-moi ton envie autrement.' }
      case 'declined':
        // Proposé.
        return { strong: 'Je ne peux pas inventer ça.', after: ' Demande-moi autre chose.' }
      case 'assistant_limited':
      case 'unavailable':
        return unavailable
    }
  },
  unavailable,
  again: 'Reprendre',
} as const

export const recipeDraft = {
  back: 'Retour à l’ajout',
  reading: 'Je lis…',
  read: { strong: 'J’ai lu ta recette.', after: ' Regarde si j’ai bon.' },
  written: { strong: 'À toi d’écrire.', after: ' Le titre, les parts, les ingrédients, les étapes.' },
  ticket: 'Le récapitulatif',
  untitled: 'Sans titre',
  servings: (count: number) => `Pour ${count} ${plurals.select(count) === 'one' ? 'part' : 'parts'}`,
  // Proposé : la spec ne dit pas la ligne des parts quand elles manquent.
  noServings: 'Pour combien de parts ?',
  recognized: 'reconnu',
  ingredients: 'Ingrédients',
  steps: 'Étapes',
  howLong: 'combien de temps ?',
  values: 'Les valeurs par part',
  toCompute: 'à calculer',
} as const
