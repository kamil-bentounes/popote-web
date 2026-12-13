const RECIPE_COLORS = ['bg-jaune-pale', 'bg-menthe-pale', 'bg-rose-pale', 'bg-lilas-pale', 'bg-ciel-clair'] as const

/** La couleur d'une recette, d'après son rang dans le menu : la frise du plan et les jetons du rangement la partagent. */
export const recipeColor = (recipeIds: readonly string[], recipeId: string) =>
  RECIPE_COLORS[Math.max(0, recipeIds.indexOf(recipeId)) % RECIPE_COLORS.length]!
